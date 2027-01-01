import { QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { createQueryClient } from '../../lib/query.ts';
import { ErrorTextsProvider } from '../../ui/error-texts.tsx';
import { accountContracts, errorTexts, TestAccountProvider } from '../testing.tsx';
import { AccountsPage } from './accounts-page.tsx';

// Spec loading-and-messages: the shape of the account list while it loads.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ACCOUNT = {
  id: 'a1',
  name: 'Anna',
  email: 'anna@x.test',
  role: 'user',
  status: 'active',
  createdAt: '2026-10-21T08:00:00Z',
  lastLoginAt: null,
  invitation: null,
  deactivated: false,
  blocked: false,
};
const LIST = { items: [ACCOUNT], page: 1, pageSize: 25, total: { count: 1, more: false } };
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

test('loading-and-messages/AC-25: the skeleton of the account list has as many columns as the table that follows', async () => {
  let release: (response: Response) => void = () => undefined;
  vi.stubGlobal('fetch', (url: string) =>
    url.startsWith('/api/me')
      ? Promise.resolve(json({ id: 'admin-1', name: 'Admin', email: 'admin@x.test', role: 'admin', twoFactor: true }))
      : new Promise<Response>((resolve) => {
          release = resolve;
        }),
  );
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
        <TestAccountProvider>
          <RouterProvider router={router} />
        </TestAccountProvider>
      </QueryClientProvider>
    </ErrorTextsProvider>,
  );
  const status = await screen.findByRole('status');
  const skeleton = status.nextElementSibling;

  expect(skeleton?.getAttribute('aria-hidden')).toBe('true');
  const columns = skeleton?.querySelectorAll('thead th').length;
  await act(async () => {
    release(json(LIST));
    await Promise.resolve();
  });
  await waitFor(() => {
    expect(screen.getByRole('table')).toBeDefined();
  });
  const real = screen.getAllByRole('columnheader').length;
  expect(real).toBeGreaterThan(0);
  expect(columns).toBe(real);
});
