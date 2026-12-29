import { QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { createAccountContracts } from '../../shared/account/contracts.ts';
import { defineAccountPaths } from '../../shared/account/paths.ts';
import { definePermissions } from '../../shared/can.ts';
import { defineRoles } from '../../shared/roles.ts';
import { accountTexts } from '../copy/account.ts';
import { coreErrorTexts } from '../copy/errors.ts';
// Loaded up front, so the first load of the client does not run inside a `waitFor`.
import '../lib/auth.ts';
import { createQueryClient } from '../lib/query.ts';
import { ErrorTextsProvider } from '../ui/error-texts.tsx';
import { ToastProvider } from '../ui/toast.tsx';
import { createAccountWeb } from './create-account-web.ts';
import { InvitationPage } from './invitation/invitation-page.tsx';
import { LoginPage } from './login/login-page.tsx';
import { AccountProvider } from './provider.tsx';
import type { AccountRouterContext } from './types.ts';

// Spec account-module, "Login (PR 6)": with another value for every path, the screens of core follow the paths in force.
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

const PATHS = {
  login: '/aanmelden',
  accounts: '/beheer/gebruikers',
  home: '/start',
  adminHome: '/beheer',
  invitation: '/welkom',
  account: '/profiel',
  emailConfirm: '/profiel/e-mail',
};
const PASSWORD = 'ab-'.repeat(5);
const TOTP_KEY = 'JBSW'.repeat(8);
const CODES = ['aaaaa-11111', 'bbbbb-22222'];

type Reply = () => Promise<Response>;

const answer =
  (status: number, body: unknown): Reply =>
  () =>
    Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
const refusal = (status: number, code: string) => answer(status, { code, requestId: 'r1' });
const me = (role: 'user' | 'admin') =>
  answer(200, { id: 'a1', name: 'Bea', email: 'bea@example.test', role, twoFactor: true });

const ME = 'GET /api/me';
const SIGN_IN = 'POST /api/auth/sign-in/email';

function stubServer() {
  const log: string[] = [];
  const replies = new Map<string, Reply>([
    [ME, refusal(401, 'UNAUTHENTICATED')],
    [SIGN_IN, answer(200, { redirect: false, token: 't' })],
    ['POST /api/auth/reset-password', answer(200, { status: true })],
    [
      'POST /api/auth/two-factor/enable',
      answer(200, {
        method: 'totp',
        totpURI: `otpauth://totp/App:bea?secret=${TOTP_KEY}&issuer=App`,
        backupCodes: CODES,
      }),
    ],
  ]);
  vi.stubGlobal('fetch', (input: unknown, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.origin);
    const call = `${(init?.method ?? 'GET').toUpperCase()} ${url.pathname}`;
    log.push(call);
    return (replies.get(call) ?? answer(404, {}))();
  });
  const on = (call: string, reply: Reply) => replies.set(call, reply);
  return {
    log,
    on,
    // The answer of `call` starts a session with this role.
    signsIn(call: string, role: 'user' | 'admin') {
      on(call, () => {
        on(ME, me(role));
        return answer(200, { token: 't' })();
      });
    },
  };
}

type Server = ReturnType<typeof stubServer>;

function show(address: string) {
  const roles = defineRoles({});
  const paths = defineAccountPaths(PATHS);
  const account = createAccountWeb({
    permissions: definePermissions(roles, {}),
    contracts: createAccountContracts(roles),
    paths,
    texts: accountTexts,
    roleLabels: { user: 'User', admin: 'Administrator' },
  });
  const queryClient = createQueryClient();
  const root = createRootRouteWithContext<AccountRouterContext>()();
  const login = createRoute({
    getParentRoute: () => root,
    path: paths.login,
    ...account.routes.login,
    component: LoginPage,
  });
  const invitation = createRoute({
    getParentRoute: () => root,
    path: paths.invitation,
    validateSearch: account.routes.invitation.validateSearch,
    component: InvitationPage,
  });
  const page = (path: string, text: string) =>
    createRoute({ getParentRoute: () => root, path, component: () => <p>{text}</p> });
  const router = createRouter({
    routeTree: root.addChildren([login, invitation, page(paths.home, 'start'), page(paths.adminHome, 'beheerstart')]),
    context: { queryClient },
    history: createMemoryHistory({ initialEntries: [address] }),
    defaultErrorComponent: () => <p>error screen</p>,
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
  return { router };
}

const titled = (title: string) =>
  waitFor(() => {
    expect(screen.queryByRole('heading', { level: 1 })?.textContent).toBe(title);
  });
const lands = (router: { readonly state: { readonly location: { readonly pathname: string } } }, path: string) =>
  waitFor(() => {
    expect(router.state.location.pathname).toBe(path);
  });
const press = (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }));
};
const type = (label: string, value: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
};
const submit = () => {
  const button = document.querySelector('button[type="submit"]');
  expect(button).not.toBeNull();
  if (button !== null) fireEvent.click(button);
};
const field = (label: string) =>
  waitFor(() => {
    expect(screen.queryByLabelText(label), label).not.toBeNull();
  });

async function signIn(): Promise<void> {
  await field(accountTexts.login.email);
  type(accountTexts.login.email, 'bea@example.test');
  type(accountTexts.login.passwordLabel, PASSWORD);
  submit();
}

async function give(label: string, value: string): Promise<void> {
  await field(label);
  type(label, value);
  submit();
}

// An admin with a second step: the password alone gives no session.
function enrolled(): Server {
  const server = stubServer();
  server.on(SIGN_IN, answer(200, { twoFactorRedirect: true }));
  return server;
}

// Records from now on every form that is put in the document, also one that is removed again. Call the result once.
function recordForms(): () => readonly Element[] {
  const seen = new Set<Element>();
  const note = (records: readonly MutationRecord[]) => {
    for (const node of records.flatMap((record) => [...record.addedNodes, ...record.removedNodes])) {
      if (!(node instanceof Element)) continue;
      if (node.matches('form')) seen.add(node);
      for (const form of node.querySelectorAll('form')) seen.add(form);
    }
  };
  const observer = new MutationObserver(note);
  observer.observe(document.body, { childList: true, subtree: true });
  return () => {
    note(observer.takeRecords());
    observer.disconnect();
    return [...seen];
  };
}

describe('the screens of core with another value for every path', () => {
  test('account-module/AC-28: after an invitation the login path in force, after signing in the home in force', async () => {
    const defaults: Readonly<Record<string, string>> = { ...defineAccountPaths({}) };
    expect(Object.keys(PATHS).sort()).toStrictEqual(Object.keys(defaults).sort());
    for (const [name, path] of Object.entries(PATHS)) expect(path, name).not.toBe(defaults[name]);
    const server = stubServer();
    server.signsIn(SIGN_IN, 'user');
    const { router } = show(`${PATHS.invitation}?token=abc`);
    await titled(accountTexts.invitation.title);
    for (const input of document.querySelectorAll('input[type="password"]')) {
      fireEvent.change(input, { target: { value: PASSWORD } });
    }
    submit();

    await lands(router, PATHS.login);
    await titled(accountTexts.login.title);
    await signIn();

    await lands(router, PATHS.home);
    expect(await screen.findByText('start')).toBeDefined();
  });

  test('account-module/AC-74: an admin with password and code lands on the adminHome in force', async () => {
    const server = enrolled();
    server.signsIn('POST /api/auth/two-factor/verify-totp', 'admin');
    const { router } = show(PATHS.login);

    await signIn();
    await titled(accountTexts.totp.title);
    await give(accountTexts.totp.code, '123456');

    await lands(router, PATHS.adminHome);
    expect(await screen.findByText('beheerstart')).toBeDefined();
  });

  test('account-module/AC-75: with a recovery code instead of the code also the adminHome in force', async () => {
    const server = enrolled();
    server.signsIn('POST /api/auth/two-factor/verify-backup-code', 'admin');
    const { router } = show(PATHS.login);

    await signIn();
    await titled(accountTexts.totp.title);
    press(accountTexts.totp.useBackupCode);
    await give(accountTexts.backupCode.code, CODES[0] ?? '');

    await lands(router, PATHS.adminHome);
    expect(await screen.findByText('beheerstart')).toBeDefined();
    expect(server.log).toContain('POST /api/auth/two-factor/verify-backup-code');
  });

  test('account-module/AC-76: enrolment, then the codes, and the adminHome in force only after saving them', async () => {
    const server = stubServer();
    server.on(SIGN_IN, () => {
      server.on(ME, refusal(403, 'MFA_REQUIRED'));
      return answer(200, { redirect: false, token: 't' })();
    });
    server.signsIn('POST /api/auth/two-factor/verify-totp', 'admin');
    const { router } = show(PATHS.login);

    await signIn();
    await titled(accountTexts.totpSetup.title);
    await give(accountTexts.totp.code, '123456');

    await titled(accountTexts.backupCodes.title);
    for (const code of CODES) expect(screen.getByText(code)).toBeDefined();
    expect(router.state.location.pathname).toBe(PATHS.login);

    press(accountTexts.backupCodes.saved);

    await lands(router, PATHS.adminHome);
    expect(await screen.findByText('beheerstart')).toBeDefined();
  });

  test.each([
    ['admin', PATHS.adminHome, 'beheerstart'],
    ['user', PATHS.home, 'start'],
  ] as const)(
    'account-module/AC-77: a signed-in %s who opens the login path lands on %s and sees no form',
    async (role, start, text) => {
      const server = stubServer();
      server.on(ME, me(role));
      const formsSeen = recordForms();

      const { router } = show(PATHS.login);

      await lands(router, start);
      expect(await screen.findByText(text)).toBeDefined();
      // Not only at the end: at no moment on the way was there a form.
      expect(formsSeen()).toStrictEqual([]);
    },
  );

  test('account-module/AC-77: the same recording sees a form that is gone again at the end (control)', async () => {
    const server = stubServer();
    server.signsIn(SIGN_IN, 'user');
    const formsSeen = recordForms();

    const { router } = show(PATHS.login);
    await signIn();

    await lands(router, PATHS.home);
    expect(await screen.findByText('start')).toBeDefined();
    expect(document.querySelector('form')).toBeNull();
    expect(formsSeen()).toHaveLength(1);
  });
});
