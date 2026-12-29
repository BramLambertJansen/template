import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { createQueryClient } from '#core/web/lib/query.ts';
import { ErrorTextsProvider } from '#core/web/ui/error-texts.tsx';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { errorTexts } from '#web/copy/errors.ts';
import { copy } from '#web/copy/ui.ts';
import { createAppRouter } from '#web/lib/router.ts';
import { accountPaths, accountContracts } from '#shared/account.ts';

// Spec eigen-account: /account with the app's file routes; the API is mocked here (the real flows are in
// e2e/eigen-account.spec.ts). The profile menu of the app is in src/web/profile-menu.test.tsx.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

interface Call {
  readonly method: string;
  readonly url: string;
  readonly body: unknown;
}

function show(path: string, me: { name: string } | null) {
  const calls: Call[] = [];
  let naam = me?.name ?? '';
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const body: unknown = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ method, url, body });
    if (me === null) return Promise.resolve(new Response(JSON.stringify({ code: 'UNAUTHENTICATED' }), { status: 401 }));
    // The sessions section (part 2) reads the own sessions; these tests are about name and password.
    if (url.startsWith('/api/me/sessions')) return Promise.resolve(new Response(JSON.stringify({ items: [] })));
    if (method === 'PATCH' && typeof body === 'object' && body !== null && 'name' in body) {
      naam = String(body.name);
      return Promise.resolve(new Response('null'));
    }
    return Promise.resolve(
      new Response(JSON.stringify({ id: 'u1', name: naam, email: 'anna@example.test', role: 'user' })),
    );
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
  return { router, calls };
}

const nameField = () => screen.findByRole<HTMLInputElement>('textbox', { name: copy.account.name.label });

describe('/account (spec eigen-account)', () => {
  test('anoniem: naar /login met de terugweg', async () => {
    const { router } = show(accountPaths.account, null);

    await waitFor(() => {
      expect(router.state.location.pathname).toBe(accountPaths.login);
    });
    expect(router.state.location.search).toEqual({ redirect: accountPaths.account });
  });

  test('de secties staan in de volgorde van de spec; de naam is ingevuld', async () => {
    show(accountPaths.account, { name: 'Anna de Vries' });

    await screen.findByRole('heading', { level: 1, name: copy.account.title });
    // The sections appear once `me` and the sessions have loaded (timing only: the list of sessions was added).
    await nameField();
    const sections = within(screen.getByRole('main')).getAllByRole('heading', { level: 2 });
    expect(sections.map((heading) => heading.textContent).slice(0, 2)).toStrictEqual([
      copy.account.name.title,
      copy.account.password.title,
    ]);
    expect((await nameField()).value).toBe('Anna de Vries');
  });

  test('AC-2: a saved name sends PATCH /api/me and shows the message', async () => {
    const { calls } = show(accountPaths.account, { name: 'Anna de Vries' });

    fireEvent.change(await nameField(), { target: { value: 'Nieuwe Naam' } });
    fireEvent.click(screen.getByRole('button', { name: copy.account.name.submit }));

    expect((await screen.findByRole('status')).textContent).toBe(copy.account.name.saved);
    expect(calls).toContainEqual({ method: 'PATCH', url: '/api/me', body: { name: 'Nieuwe Naam' } });
  });

  test('wachtwoord: herhaling anders geeft de spectekst en geen request', async () => {
    const { calls } = show(accountPaths.account, { name: 'Anna de Vries' });
    const texts = copy.account.password;

    fireEvent.change(await screen.findByLabelText(texts.current), { target: { value: 'oud-wachtwoord' } });
    fireEvent.change(screen.getByLabelText(texts.new), { target: { value: 'nieuw-wachtwoord-1' } });
    fireEvent.change(screen.getByLabelText(texts.repeat), { target: { value: 'nieuw-wachtwoord-2' } });
    fireEvent.click(screen.getByRole('button', { name: texts.submit }));

    expect(await screen.findByText(accountContracts.validationTexts.passwordsDiffer)).toBeTruthy();
    expect(calls.some((call) => call.url.includes('change-password'))).toBe(false);
  });
});
