import { accountTexts } from '../../copy/account.ts';
import { QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { createQueryClient } from '../../lib/query.ts';
import { ErrorTextsProvider } from '../../ui/error-texts.tsx';
import { accountContracts, errorTexts, TestAccountProvider } from '../testing.tsx';
import { AccountsPage } from './accounts-page.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// Spec tabs-and-row-actions: a row of the account list has the three dots in the place of the button with words.
function show() {
  vi.stubGlobal('fetch', (url: string) => {
    const json = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
    if (url.startsWith('/api/me'))
      return json({ id: 'admin-1', name: 'Admin', email: 'admin@x.test', role: 'admin', twoFactor: true });
    const rest = { createdAt: '2026-10-21T08:00:00Z', lastLoginAt: null, invitation: null };
    const base = { status: 'active', deactivated: false, blocked: false, ...rest };
    const items = [
      { ...base, id: 'admin-1', name: 'Admin', email: 'admin@x.test', role: 'admin' },
      { ...base, id: 'b-1', name: 'Bert', email: 'bert@x.test', role: 'user' },
    ];
    return json({ items, page: 1, pageSize: 25, total: { count: 2, more: false } });
  });
  const root = createRootRoute();
  const route = createRoute({
    getParentRoute: () => root,
    path: '/admin/accounts',
    validateSearch: accountContracts.accountsSearch.web,
    component: AccountsPage,
  });
  const router = createRouter({
    routeTree: root.addChildren([route]),
    history: createMemoryHistory({ initialEntries: ['/admin/accounts'] }),
  });
  render(
    <ErrorTextsProvider texts={errorTexts}>
      <QueryClientProvider client={createQueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </ErrorTextsProvider>,
    { wrapper: TestAccountProvider },
  );
}

const rowOf = async (email: string) => {
  const row = (await screen.findByText(email)).closest('tr');
  if (row === null) throw new Error(`no row for ${email}`);
  return within(row);
};

test('tabs-and-row-actions/AC-34: a row has one icon button named for the account, and the own row has none', async () => {
  show();
  // The actions come once the signed-in account is known.
  const button = await screen.findByRole('button', { name: accountTexts.accounts.rowActions('Bert') });

  expect((await rowOf('bert@x.test')).getAllByRole('button')).toStrictEqual([button]);
  expect(button.textContent).toBe('');
  expect(button.querySelectorAll('svg[aria-hidden="true"]')).toHaveLength(1);
  expect(button.getAttribute('aria-haspopup')).toBe('menu');
  expect((await rowOf('admin@x.test')).queryAllByRole('button')).toStrictEqual([]);

  // The menu of today, in the same order.
  fireEvent.keyDown(button, { key: 'Enter' });
  await screen.findByRole('menu');
  expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toStrictEqual([
    accountTexts.accounts.resetLink,
    accountTexts.accounts.block,
    accountTexts.accounts.deactivate,
    accountTexts.accounts.delete,
  ]);
});
