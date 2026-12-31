import { accountTexts } from '../../copy/account.ts';
import { uiTexts } from '../../copy/ui.ts';
import { QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createQueryClient } from '../../lib/query.ts';
import { ErrorTextsProvider } from '../../ui/error-texts.tsx';
import { accountContracts, errorTexts, TestAccountProvider } from '../testing.tsx';
import { AccountsPage } from './accounts-page.tsx';

// Focus on the accounts screen: an action or a next page never takes it away from where the user has it.

// jsdom has no scrollIntoView, which a chosen page calls.
beforeEach(() => {
  Element.prototype.scrollIntoView = () => undefined;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
});

const onePage = (items: readonly unknown[]) => ({
  items,
  page: 1,
  pageSize: 25,
  total: { count: items.length, more: false },
});

function account(id: string, name: string, blocked: boolean) {
  const email = `${name.toLowerCase()}@x.test`;
  const rest = { createdAt: '2026-10-21T08:00:00Z', lastLoginAt: null, invitation: null };
  return { id, name, email, role: 'user', status: 'active', ...rest, deactivated: false, blocked };
}

// A POST (unblock) and a next page stay pending until release() is called.
function show(lists: (call: number) => object, query = '') {
  let calls = 0;
  let release: (response: Response) => void = () => undefined;
  const held = () =>
    new Promise<Response>((resolve) => {
      release = resolve;
    });
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    const json = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));
    if (init.method === 'POST' || url.includes('page=2')) return held();
    if (url.startsWith('/api/me'))
      return json(200, { id: 'admin-1', name: 'Admin', email: 'admin@x.test', role: 'admin', twoFactor: true });
    calls += 1;
    return json(200, lists(calls));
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
    history: createMemoryHistory({ initialEntries: [`/admin/accounts${query}`] }),
  });
  render(
    <ErrorTextsProvider texts={errorTexts}>
      <QueryClientProvider client={createQueryClient()}>
        <TestAccountProvider>
          <RouterProvider router={router} />
        </TestAccountProvider>
      </QueryClientProvider>
    </ErrorTextsProvider>,
  );
  return async (body: unknown) => {
    await act(async () => {
      release(new Response(JSON.stringify(body), { status: 200 }));
      // Longer than a frame: the focus moves in the next one.
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
  };
}

test('someone who moved the focus before unblocking finished keeps it there, also when the row leaves the filtered list', async () => {
  const anna = account('a-1', 'Anna', true);
  const bert = account('b-1', 'Bert', true);
  for (const after of [[{ ...anna, blocked: false }, bert], [bert]]) {
    const release = show((call) => onePage(call === 1 ? [anna, bert] : after), '?status=blocked');
    const trigger = await screen.findByRole('button', { name: accountTexts.accounts.rowActions('Anna') });
    trigger.focus();
    fireEvent.keyDown(trigger, { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: accountTexts.accounts.unblock }));
    await waitFor(() => {
      expect(screen.queryByRole('menu')).toBeNull();
    });
    const elsewhere = screen.getByRole('button', { name: accountTexts.accounts.invite });
    elsewhere.focus();

    await release(null);

    expect(await screen.findByText(accountTexts.accounts.unblocked('Anna'))).toBeDefined();
    expect(screen.queryByText('anna@x.test') === null).toBe(after.length === 1);
    expect(document.activeElement).toBe(elsewhere);
    cleanup();
  }
});

test('a chosen page button keeps the focus while the page loads and after it, as long as it is there', async () => {
  const total = { count: 60, more: false };
  const release = show(() => ({ items: [account('a-1', 'Anna', false)], page: 1, pageSize: 25, total }));
  const next = await screen.findByRole('link', { name: uiTexts.nextPage });
  next.focus();
  fireEvent.click(next);
  await waitFor(() => {
    expect(screen.getByRole('table').getAttribute('aria-busy')).toBe('true');
  });
  expect(document.activeElement).toBe(next);

  await release({ items: [account('b-1', 'Bert', false)], page: 2, pageSize: 25, total });

  expect(await screen.findByText('bert@x.test')).toBeDefined();
  expect(next.getAttribute('aria-disabled')).toBeNull();
  expect(document.activeElement).toBe(next);
});
