import { uiTexts } from '#core/web/copy/ui.ts';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { createQueryClient } from '#core/web/lib/query.ts';
import { ErrorTextsProvider } from '#core/web/ui/error-texts.tsx';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { errorTexts } from '#web/copy/errors.ts';
import { copy } from '#web/copy/ui.ts';
import { createAppRouter } from '#web/lib/router.ts';
import { accountPaths } from '#shared/account.ts';

// typografie-en-layout/AC-9, as spec page-buttons changes it: the status line of the account list is the range of the
// page buttons, a role="status"; the API is mocked as in routes.test.tsx. The source requirement (no more
// text-sm/text-muted-foreground in accounts-page.tsx) is in test/ui/typography-and-layout.test.ts.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const admin = { id: 'a1', name: 'Bea Beheer', email: 'bea@example.test', role: 'admin' };

function account(id: string, name: string) {
  return {
    id,
    name,
    email: `${id}@example.test`,
    role: 'user',
    status: 'active',
    createdAt: '2026-10-21T08:00:00Z',
    lastLoginAt: null,
    deactivated: false,
    blocked: false,
    invitation: null,
  };
}

// A request with another sort order is not answered.
function show() {
  vi.stubGlobal('fetch', (input: string) => {
    if (input.endsWith('/api/me')) return Promise.resolve(new Response(JSON.stringify(admin)));
    if (input.includes('sort=oldest')) return new Promise<Response>(() => undefined);
    const items = [account('u1', 'Anna'), account('u2', 'Bram')];
    const page = { items, page: 1, pageSize: 25, total: { count: 2, more: false } };
    return Promise.resolve(new Response(JSON.stringify(page)));
  });
  const queryClient = createQueryClient();
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: [accountPaths.accounts] }));
  render(
    <ErrorTextsProvider texts={errorTexts}>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </QueryClientProvider>
    </ErrorTextsProvider>,
  );
}

test('typografie-en-layout/AC-9: the range is a role="status" with "1 to 2 of 2", and "Loading…" while busy', async () => {
  show();
  const range = await screen.findByText(uiTexts.pageRange('1', '2', '2'), {}, { timeout: 5000 });
  expect(range.tagName).toBe('P');
  expect(range.getAttribute('role')).toBe('status');
  expect([...range.classList]).toEqual(expect.arrayContaining(['text-sm', 'text-muted-foreground']));

  fireEvent.change(screen.getByLabelText(copy.accounts.sort), { target: { value: 'oldest' } });

  await waitFor(() => {
    expect(range.textContent).toBe(uiTexts.loading);
  });
  expect(screen.getByRole('table').getAttribute('aria-busy')).toBe('true');
}, 10_000);
