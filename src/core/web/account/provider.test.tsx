import { QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { cleanup, render, renderHook, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { createQueryClient } from '../lib/query.ts';
import { ToastProvider } from '../ui/toast.tsx';
import { AccountsPage } from './accounts/accounts-page.tsx';
import { useAccount } from './provider.tsx';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('AccountProvider', () => {
  test('account-module/AC-18: the list screen without a provider throws an error that names AccountProvider', async () => {
    // Everything the screen needs is there (router, query client, toasts), only the provider is not.
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('{}')));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const root = createRootRoute();
    const route = createRoute({
      getParentRoute: () => root,
      path: '/admin/accounts',
      component: AccountsPage,
      errorComponent: ({ error }) => <p role="alert">{String(error)}</p>,
    });
    const router = createRouter({
      routeTree: root.addChildren([route]),
      history: createMemoryHistory({ initialEntries: ['/admin/accounts'] }),
    });

    render(
      <QueryClientProvider client={createQueryClient()}>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </QueryClientProvider>,
    );

    expect((await screen.findByRole('alert')).textContent).toContain('AccountProvider');
  });

  test('account-module/AC-18: useAccount without a provider throws an error that names AccountProvider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(() => renderHook(() => useAccount())).toThrow('AccountProvider');
  });
});
