import { QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { createAccountContracts } from '../../../shared/account/contracts.ts';
import { defineAccountPaths } from '../../../shared/account/paths.ts';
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
import { LoginPage } from './login-page.tsx';

// Spec stay-signed-in: setting up two-step verification at sign-in is for admins only, so it does not send the choice.
// The real page; only fetch is stubbed.
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

const REPLIES: Readonly<Record<string, readonly [number, unknown]>> = {
  '/api/auth/sign-in/email': [200, { redirect: false, token: 't' }],
  // An admin without two-step verification: signed in, but /me asks for it first.
  '/api/me': [403, { code: 'MFA_REQUIRED', requestId: 'r1' }],
  '/api/auth/two-factor/enable': [
    200,
    { method: 'totp', totpURI: 'otpauth://totp/app?secret=ABCDEFGH', backupCodes: ['aaaaa-11111'] },
  ],
  '/api/auth/two-factor/verify-totp': [200, { token: 't' }],
};

function stubServer(): Map<string, string> {
  const bodies = new Map<string, string>();
  vi.stubGlobal('fetch', (input: unknown, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.origin);
    bodies.set(url.pathname, typeof init?.body === 'string' ? init.body : '');
    const [status, body] = REPLIES[url.pathname] ?? [404, {}];
    return Promise.resolve(
      new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }),
    );
  });
  return bodies;
}

function showLogin(): void {
  const roles = defineRoles({});
  const paths = defineAccountPaths({});
  const account = createAccountWeb({
    permissions: definePermissions(roles, {}),
    contracts: createAccountContracts(roles),
    paths,
    texts: accountTexts,
    roleLabels: { user: 'Gebruiker', admin: 'Beheerder' },
    staySignedIn: true,
  });
  const root = createRootRouteWithContext<AccountRouterContext>()();
  const login = createRoute({
    getParentRoute: () => root,
    path: paths.login,
    ...account.routes.login,
    component: LoginPage,
  });
  const queryClient = createQueryClient();
  const router = createRouter({
    routeTree: root.addChildren([login]),
    context: { queryClient },
    history: createMemoryHistory({ initialEntries: [paths.login] }),
  });
  render(
    <ErrorTextsProvider texts={coreErrorTexts}>
      <AccountProvider account={account}>
        <QueryClientProvider client={queryClient}>
          <ToastProvider>
            <RouterProvider router={router} />
          </ToastProvider>
        </QueryClientProvider>
      </AccountProvider>
    </ErrorTextsProvider>,
  );
}

const submit = () => {
  const button = document.querySelector('button[type="submit"]');
  if (button !== null) fireEvent.click(button);
};

test('stay-signed-in: the code that sets up two-step verification does not send the choice', async () => {
  const bodies = stubServer();
  showLogin();
  await waitFor(() => screen.getByLabelText(accountTexts.login.email));
  fireEvent.click(screen.getByRole('checkbox', { name: accountTexts.login.staySignedIn }));
  fireEvent.change(screen.getByLabelText(accountTexts.login.email), { target: { value: 'ada@example.test' } });
  fireEvent.change(screen.getByLabelText(accountTexts.login.passwordLabel), { target: { value: 'ab-'.repeat(5) } });
  submit();
  await waitFor(() => screen.getByRole('heading', { level: 1, name: accountTexts.totpSetup.title }));
  // Control: the password step did send it.
  expect(bodies.get('/api/auth/sign-in/email')).toContain('"staySignedIn":true');

  fireEvent.change(screen.getByLabelText(accountTexts.totp.code), { target: { value: '123456' } });
  submit();

  await waitFor(() => {
    expect(bodies.get('/api/auth/two-factor/verify-totp')).toBe('{"code":"123456"}');
  });
});
