import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { createQueryClient } from '#core/web/lib/query.ts';
import { ErrorTextsProvider } from '#core/web/ui/error-texts.tsx';
import { ToastProvider } from '#core/web/ui/toast.tsx';
import { accountPaths } from '#shared/account.ts';
import { errorTexts } from '#web/copy/errors.ts';
import { copy } from '#web/copy/ui.ts';
import { createAppRouter } from '#web/lib/router.ts';

// Another tab signs in as an admin who has not enrolled two-step verification yet: /me answers MFA_REQUIRED (#1657).
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ANNA = { id: 'u1', name: 'Anna', email: 'anna@x.test', role: 'admin', twoFactor: true };
const ROW = { id: 'b-1', name: 'Secret Person', email: 'secret@x.test', role: 'user', status: 'active' };
const ROW_REST = { createdAt: '2026-10-21T08:00:00Z', lastLoginAt: null, invitation: null };

async function show(path: string) {
  let switched = false;
  let held: Promise<void> = Promise.resolve();
  let refused = 0;
  vi.stubGlobal('fetch', (url: string) => {
    const json = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));
    if (url.startsWith('/api/health')) return json(200, {});
    if (switched) {
      refused += 1;
      return held.then(() => json(403, { code: 'MFA_REQUIRED', requestId: 'r1' }));
    }
    if (url.startsWith('/api/me/sessions')) return json(200, { items: [] });
    if (url.startsWith('/api/me')) return json(200, ANNA);
    const item = { ...ROW, ...ROW_REST, deactivated: false, blocked: false };
    return json(200, { items: [item], page: 1, pageSize: 25, total: { count: 1, more: false } });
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
  await screen.findByRole('heading', { level: 1 });
  return {
    queryClient,
    router,
    become: () => {
      switched = true;
    },
    // Like become, but every answer waits until release().
    becomeSlowly: () => {
      switched = true;
      let release: () => void = () => undefined;
      held = new Promise((resolve) => {
        release = resolve;
      });
      return { asked: () => refused, release };
    },
    // Makes /me older than the staleTime, so the next guard asks again. First everything settles: a link that rerenders
    // drops its pending preload.
    age: async () => {
      await waitFor(() => {
        expect(queryClient.isFetching()).toBe(0);
      });
      await act(async () => {
        queryClient.setQueryData(['me'], ANNA, { updatedAt: Date.now() - 60_000 });
        await new Promise((resolve) => setTimeout(resolve, 100));
      });
    },
  };
}

async function expectSignIn(tab: Awaited<ReturnType<typeof show>>) {
  await screen.findByRole('button', { name: copy.login.submit });
  await waitFor(() => {
    expect(tab.router.state.location.href).toBe(`${accountPaths.login}?sessie=verlopen`);
  });
  expect(document.body.textContent).not.toContain('Secret');
  expect(document.body.textContent).not.toContain('Anna');
  // build-info is the version in the footer, the same for everyone.
  const kept = tab.queryClient
    .getQueryCache()
    .getAll()
    .filter((query) => query.queryKey[0] !== 'build-info');
  expect(kept.filter((query) => query.state.data !== undefined).map((query) => query.queryKey)).toStrictEqual([]);
  expect(tab.queryClient.getMutationCache().getAll()).toHaveLength(0);
}

test('After a switch to an admin without two-step verification, the tab shows the sign-in screen without data or path of the previous user', async () => {
  const tab = await show(accountPaths.accounts);
  await screen.findByText('Secret Person');

  tab.become();
  await act(() => tab.queryClient.refetchQueries({ queryKey: ['me'], exact: true }));

  await expectSignIn(tab);
});

// A router link (with preload) on the start page of an admin; the sidebar has plain links.
const accountsLink = () => within(screen.getByRole('main')).getByRole('link', { name: copy.dashboard.accounts });

test('Pointing at a link after that switch, and clicking it, also shows the sign-in screen without data or path of the previous user', async () => {
  const pointed = await show('/admin');
  await pointed.age();
  pointed.become();
  // Pointing alone, without a click: the preload asks /me.
  fireEvent.mouseOver(accountsLink());
  await expectSignIn(pointed);
  cleanup();

  const clicked = await show('/admin');
  await clicked.age();
  clicked.become();
  fireEvent.click(accountsLink());
  await expectSignIn(clicked);
  cleanup();

  // The ordinary order with a mouse: the click comes while the preload still waits for /me.
  const both = await show('/admin');
  await both.age();
  const slow = both.becomeSlowly();
  fireEvent.mouseOver(accountsLink());
  await waitFor(() => {
    expect(slow.asked()).toBeGreaterThan(0);
  });
  fireEvent.click(accountsLink());
  slow.release();
  await expectSignIn(both);
});
