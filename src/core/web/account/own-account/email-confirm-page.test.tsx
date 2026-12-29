import { type QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { createAccountContracts } from '../../../shared/account/contracts.ts';
import { defineAccountPaths, type AccountPaths } from '../../../shared/account/paths.ts';
import { definePermissions } from '../../../shared/can.ts';
import { defineRoles } from '../../../shared/roles.ts';
import { accountTexts } from '../../copy/account.ts';
import { coreErrorTexts } from '../../copy/errors.ts';
// Loaded up front, so the first load of the client does not run inside a `waitFor`.
import '../../lib/auth.ts';
import { createQueryClient } from '../../lib/query.ts';
import { ErrorTextsProvider } from '../../ui/error-texts.tsx';
import { ToastProvider } from '../../ui/toast.tsx';
import { createAccountWeb } from '../create-account-web.ts';
import { AccountProvider } from '../provider.tsx';
import type { AccountRouterContext } from '../types.ts';
import { EmailConfirmPage } from './email-confirm-page.tsx';

// Spec account-module, "Own account (PR 5)": the real page in a memory router; only fetch is stubbed.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// A text in force that differs from the kit, so a screen that ignores the provider fails.
const INVALID = 'This confirmation link no longer works here.';
const ERRORS: Readonly<Record<string, string>> = { ...coreErrorTexts, EMAIL_LINK_INVALID: INVALID };
const ME = { id: 'a1', name: 'Bea', email: 'bea@example.test', role: 'user', twoFactor: false };

const answer = (status: number, body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));

interface Options {
  readonly paths?: Partial<AccountPaths>;
  readonly reply?: () => Promise<Response>;
  // With the guard of the screen (account.routes), as in the thin route file.
  readonly guarded?: boolean;
}

// `address` is what follows the path of the confirmation screen.
function show(address: string, { paths: own = {}, reply = () => answer(404, {}), guarded = false }: Options = {}) {
  const server = vi.fn<(input: unknown, init?: RequestInit) => Promise<Response>>(reply);
  vi.stubGlobal('fetch', server);
  const roles = defineRoles({});
  const paths = defineAccountPaths(own);
  const account = createAccountWeb({
    permissions: definePermissions(roles, {}),
    contracts: createAccountContracts(roles),
    paths,
    texts: accountTexts,
    roleLabels: { user: 'User', admin: 'Administrator' },
  });
  const queryClient = createQueryClient();
  const root = createRootRouteWithContext<AccountRouterContext>()();
  const { beforeLoad, validateSearch } = account.routes.emailConfirm;
  const confirm = createRoute({
    getParentRoute: () => root,
    path: paths.emailConfirm,
    validateSearch,
    ...(guarded ? { beforeLoad } : {}),
    component: EmailConfirmPage,
  });
  const login = createRoute({ getParentRoute: () => root, path: paths.login, component: () => <p>login screen</p> });
  const router = createRouter({
    routeTree: root.addChildren([confirm, login]),
    context: { queryClient },
    history: createMemoryHistory({ initialEntries: [`${paths.emailConfirm}${address}`] }),
    defaultErrorComponent: () => <p>error screen</p>,
  });
  render(
    <ErrorTextsProvider texts={ERRORS}>
      <AccountProvider account={account}>
        <QueryClientProvider client={queryClient}>
          <ToastProvider>
            <RouterProvider router={router} />
          </ToastProvider>
        </QueryClientProvider>
      </AccountProvider>
    </ErrorTextsProvider>,
  );
  return { router, server, account, queryClient };
}

// A query that is on screen elsewhere: an invalidation of its key (or a prefix of it) fetches it again.
function watch(queryClient: QueryClient, queryKey: readonly string[]) {
  const queryFn = vi.fn(() => Promise.resolve(null));
  new QueryObserver(queryClient, { queryKey, queryFn }).subscribe(() => undefined);
  return queryFn;
}

async function pressConfirm(): Promise<HTMLButtonElement> {
  const name = accountTexts.account.confirmEmail.submit;
  const button = await screen.findByRole<HTMLButtonElement>('button', { name });
  fireEvent.click(button);
  return button;
}

const { oldDone, newDone, toAccount } = accountTexts.account.confirmEmail;

async function showsInvalidLink(): Promise<void> {
  await waitFor(() => {
    expect(screen.queryByRole('alert')?.textContent).toBe(INVALID);
  });
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(accountTexts.account.confirmEmail.title);
  expect(screen.queryByRole('button')).toBeNull();
}

describe('email confirmation screen', () => {
  test('account-module/AC-64: without a token it shows EMAIL_LINK_INVALID in force and no button', async () => {
    show('');

    await showsInvalidLink();
  });

  test('account-module/AC-65: a token that is no text shows the same and sends no request', async () => {
    const { server } = show('?token=1');

    await showsInvalidLink();
    expect(server).not.toHaveBeenCalled();
  });

  test('account-module/AC-66: with another account path the link after step 2 points to that path', async () => {
    const { server } = show('?token=abc', {
      paths: { account: '/profiel' },
      reply: () => answer(200, { step: 'new' }),
    });

    const button = await screen.findByRole('button', { name: accountTexts.account.confirmEmail.submit });
    fireEvent.click(button);

    const link = await screen.findByRole('link', { name: accountTexts.account.confirmEmail.toAccount });
    expect(link.getAttribute('href')).toBe('/profiel');
    const [input, init] = server.mock.calls[0] ?? [];
    expect(String(input)).toContain('/api/me/email/confirm');
    expect(typeof init?.body === 'string' ? JSON.parse(init.body) : null).toStrictEqual({ token: 'abc' });
  });

  test('account-module/AC-67: a signed-out visitor goes to the login path in force and can come back with the token', async () => {
    let signedIn = false;
    const { router, account } = show('?token=abc', {
      paths: { emailConfirm: '/profiel/e-mail', login: '/aanmelden' },
      guarded: true,
      reply: () => (signedIn ? answer(200, ME) : answer(401, { code: 'UNAUTHENTICATED', requestId: 'r1' })),
    });

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/aanmelden');
    });
    const given: unknown = Reflect.get(router.state.location.search, 'redirect');
    const target = typeof given === 'string' ? given : '';
    expect(target).toBe('/profiel/e-mail?token=abc');
    expect(account.safeRedirect(target)).toBe(target);

    signedIn = true;
    router.history.push(target);

    // Only the accepted screen has the button; the pushed address is there before the guard has decided.
    await screen.findByRole('button', { name: accountTexts.account.confirmEmail.submit });
    expect(router.state.location.pathname).toBe('/profiel/e-mail');
    expect(Reflect.get(router.state.location.search, 'token')).toBe('abc');
  });

  test('eigen-account/AC-53: { step: old } shows the text after step 1, not that of step 2, and no button', async () => {
    show('?token=abc', { reply: () => answer(200, { step: 'old' }) });

    await pressConfirm();

    expect(await screen.findByText(oldDone)).toBeTruthy();
    expect(screen.queryByText(newDone)).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  test('eigen-account/AC-54: { step: new } shows the text after step 2 with the account link and refetches me and accounts', async () => {
    const { queryClient } = show('?token=abc', { reply: () => answer(200, { step: 'new' }) });
    const me = watch(queryClient, ['me']);
    const accounts = watch(queryClient, ['accounts', 'list']);
    await waitFor(() => {
      expect(queryClient.isFetching()).toBe(0);
    });
    expect([me.mock.calls.length, accounts.mock.calls.length]).toStrictEqual([1, 1]);

    await pressConfirm();

    expect(await screen.findByText(newDone)).toBeTruthy();
    expect(screen.getByRole('link', { name: toAccount }).getAttribute('href')).toBe('/account');
    await waitFor(() => {
      expect([me.mock.calls.length, accounts.mock.calls.length]).toStrictEqual([2, 2]);
    });
  });

  // A guard: a tab of before an update meets an API without its path. The link is not used up, so trying again works.
  test('eigen-account/AC-56: 404 NOT_FOUND shows its text as an alert and the button sends the same token again', async () => {
    const { server } = show('?token=abc', { reply: () => answer(404, { code: 'NOT_FOUND', requestId: 'r1' }) });

    const button = await pressConfirm();

    expect((await screen.findByRole('alert')).textContent).toBe(coreErrorTexts.NOT_FOUND);
    expect(screen.queryByText(oldDone)).toBeNull();
    expect(screen.queryByText(newDone)).toBeNull();
    await waitFor(() => {
      expect(button.disabled).toBe(false);
    });
    fireEvent.click(button);
    await waitFor(() => {
      expect(server).toHaveBeenCalledTimes(2);
    });
    const bodies = server.mock.calls.map(([, init]) => init?.body);
    expect(bodies).toStrictEqual(['{"token":"abc"}', '{"token":"abc"}']);
  });
});
