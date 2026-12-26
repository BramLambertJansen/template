import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { createQueryClient } from '#core/web/lib/query.ts';
import { ErrorTextsProvider } from '#core/web/ui/error-texts.tsx';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { accountPaths } from '#shared/account.ts';
import { errorTexts } from '#web/copy/errors.ts';
import { copy } from '#web/copy/ui.ts';
import { createAppRouter } from '#web/lib/router.ts';

// Spec eigen-account, "When a mail of the email change cannot be sent" (AC-39, AC-40): what the two screens show on a
// 500 INTERNAL_ERROR, with the app's file routes and a mocked API.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const { email: emailTexts, confirmEmail } = copy.account;
// The message after a request names the current address.
const REQUESTED = emailTexts.requested('anna@example.test');

function reply(status: number, body: unknown): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}

const internalError = () => reply(500, { code: 'INTERNAL_ERROR', requestId: 'r1' });

// `changeEmail` answers the requests for an email change in order; every one after the list fails.
function show(path: string, changeEmail: readonly number[] = []) {
  const posts: string[] = [];
  const answers = [...changeEmail];
  vi.stubGlobal('fetch', (input: string | URL | Request, init: RequestInit = {}) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url;
    if (init.method === 'POST') posts.push(url);
    if (url.endsWith('/api/auth/change-email')) {
      return answers.shift() === 200 ? reply(200, { status: true }) : internalError();
    }
    if (url === '/api/me/email/bevestigen') return internalError();
    if (url.startsWith('/api/me/sessions')) return reply(200, { items: [] });
    return reply(200, { id: 'u1', name: 'Anna de Vries', email: 'anna@example.test', role: 'user' });
  });
  const queryClient = createQueryClient();
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: [path] }));
  render(
    <ErrorTextsProvider texts={errorTexts}>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </QueryClientProvider>
    </ErrorTextsProvider>,
  );
  return { posts };
}

const addressField = () => screen.findByRole<HTMLInputElement>('textbox', { name: emailTexts.label });

async function request(address: string): Promise<void> {
  const field = await addressField();
  fireEvent.change(field, { target: { value: address } });
  fireEvent.click(screen.getByRole('button', { name: emailTexts.submit }));
}

test('eigen-account/AC-39: a failed request shows the error, keeps the address and drops the earlier message', async () => {
  show(accountPaths.account, [200, 500]);
  await request('first@example.test');
  expect(await screen.findByText(REQUESTED)).toBeTruthy();

  await request('second@example.test');

  expect((await screen.findByRole('alert')).textContent).toBe(errorTexts.INTERNAL_ERROR);
  expect((await addressField()).value).toBe('second@example.test');
  expect(screen.queryByText(REQUESTED)).toBeNull();
});

test('eigen-account/AC-40: a failed confirmation shows the error, no success text, and the button works again', async () => {
  const { posts } = show(`${accountPaths.emailConfirm}?token=abc`);
  const button = await screen.findByRole<HTMLButtonElement>('button', { name: confirmEmail.submit });

  fireEvent.click(button);

  expect((await screen.findByRole('alert')).textContent).toBe(errorTexts.INTERNAL_ERROR);
  expect(screen.queryByText(confirmEmail.oldDone)).toBeNull();
  expect(screen.queryByText(confirmEmail.newDone)).toBeNull();
  await waitFor(() => {
    expect(button.disabled).toBe(false);
  });
  fireEvent.click(button);
  await waitFor(() => {
    expect(posts.filter((url) => url === '/api/me/email/bevestigen')).toHaveLength(2);
  });
});
