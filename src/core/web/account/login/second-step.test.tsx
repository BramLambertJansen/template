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

// The steps after the password (brief login messages): what the screen says and does when the code was accepted or the
// pending sign-in or session is gone. The real page as in login-page.test.tsx; only fetch is stubbed.
afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// A text in force that differs from the kit, so a screen that ignores the provider fails.
const INTERNAL = 'Something went wrong here.';
const ERRORS: Readonly<Record<string, string>> = { ...coreErrorTexts, INTERNAL_ERROR: INTERNAL };
const EMAIL = 'bea@example.test';
const PASSWORD = 'ab-'.repeat(5);
const TOTP_KEY = 'JBSW'.repeat(8);
const CODES = ['aaaaa-11111', 'bbbbb-22222'];
const ENDED = accountTexts.login.sessionExpired;
const text = (code: string) => ERRORS[code] ?? code;

type Reply = () => Promise<Response>;

const answer =
  (status: number, body: unknown): Reply =>
  () =>
    Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
const refusal = (status: number, code: string) => answer(status, { code, requestId: 'r1' });
const me = (role: 'user' | 'admin') => answer(200, { id: 'a1', name: 'Bea', email: EMAIL, role, twoFactor: true });
const noSession = refusal(401, 'UNAUTHENTICATED');

const ME = 'GET /api/me';
const SIGN_IN = 'POST /api/auth/sign-in/email';
const VERIFY = 'POST /api/auth/two-factor/verify-totp';
const RECOVER = 'POST /api/auth/two-factor/verify-backup-code';
const ENABLE = 'POST /api/auth/two-factor/enable';

function stubServer() {
  const log: string[] = [];
  const replies = new Map<string, Reply>([
    [ME, noSession],
    [SIGN_IN, answer(200, { redirect: false, token: 't' })],
    [VERIFY, answer(200, { token: 't' })],
    [RECOVER, answer(200, { token: 't' })],
    [
      ENABLE,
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
  return {
    log,
    on: (call: string, reply: Reply) => replies.set(call, reply),
    count: (call: string) => log.filter((entry) => entry === call).length,
    // As the real server: the first code uses up the pending sign-in, so a second one is refused.
    acceptsOnce(call: string) {
      replies.set(call, () => {
        replies.set(call, refusal(401, 'INVALID_TWO_FACTOR_COOKIE'));
        return answer(200, { token: 't' })();
      });
    },
  };
}

type Server = ReturnType<typeof stubServer>;

// `search` is the query string of the login address.
function show(search = '', server: Server = stubServer()) {
  const roles = defineRoles({});
  const paths = defineAccountPaths({});
  const account = createAccountWeb({
    permissions: definePermissions(roles, {}),
    contracts: createAccountContracts(roles),
    paths,
    texts: accountTexts,
    roleLabels: { user: 'User', admin: 'Administrator' },
  });
  const queryClient = createQueryClient();
  // The retries stay, without their waiting time.
  queryClient.setDefaultOptions({ queries: { ...queryClient.getDefaultOptions().queries, retryDelay: 0 } });
  const root = createRootRouteWithContext<AccountRouterContext>()();
  const login = createRoute({
    getParentRoute: () => root,
    path: paths.login,
    ...account.routes.login,
    component: LoginPage,
  });
  const page = (path: string, text: string) =>
    createRoute({ getParentRoute: () => root, path, component: () => <p>{text}</p> });
  const router = createRouter({
    routeTree: root.addChildren([
      login,
      page('/', 'start screen'),
      page('/admin', 'beheerscherm'),
      page('/bestanden', 'bestandenscherm'),
    ]),
    context: { queryClient },
    history: createMemoryHistory({ initialEntries: [`${paths.login}${search}`] }),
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
  return { router, server };
}

const heading = () => screen.queryByRole('heading', { level: 1 })?.textContent;
const titled = (title: string) =>
  waitFor(() => {
    expect(heading()).toBe(title);
  });
// Among the alerts: a server error also shows its reference.
const alertText = (text: string) =>
  waitFor(() => {
    expect(screen.queryAllByRole('alert').map((alert) => alert.textContent)).toContain(text);
  });
const lands = (router: { readonly state: { readonly location: { readonly href: string } } }, href: string) =>
  waitFor(() => {
    expect(router.state.location.href).toBe(href);
  });
const press = (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }));
};
const type = (label: string, value: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
};
// Waits on an assertion, so a screen without the field fails as one.
const field = (label: string) =>
  waitFor(() => {
    const found = screen.queryByLabelText(label);
    expect(found, label).not.toBeNull();
    return found ?? document.body;
  });
const submit = () => {
  const button = document.querySelector('button[type="submit"]');
  expect(button).not.toBeNull();
  if (button !== null) fireEvent.click(button);
};

async function signIn(): Promise<void> {
  await field(accountTexts.login.email);
  type(accountTexts.login.email, EMAIL);
  type(accountTexts.login.passwordLabel, PASSWORD);
  submit();
}

// An admin without a second step: /me refuses the new session until enrolment.
function unenrolled(): Server {
  const server = stubServer();
  server.on(SIGN_IN, () => {
    server.on(ME, refusal(403, 'MFA_REQUIRED'));
    return answer(200, { redirect: false, token: 't' })();
  });
  return server;
}

const MODES = {
  totp: {
    call: VERIFY,
    title: accountTexts.totp.title,
    label: accountTexts.totp.code,
    code: '123456',
    other: accountTexts.totp.useBackupCode,
  },
  recovery: {
    call: RECOVER,
    title: accountTexts.backupCode.title,
    label: accountTexts.backupCode.code,
    code: 'aaaaa-11111',
    other: accountTexts.backupCode.useTotp,
  },
} as const;

type Mode = keyof typeof MODES;

async function give(mode: Mode): Promise<void> {
  const { title, label, code } = MODES[mode];
  await titled(title);
  type(label, code);
  submit();
}

// The server asks an admin for a code after the password.
function asksCode(): Server {
  const server = stubServer();
  server.on(SIGN_IN, answer(200, { twoFactorRedirect: true }));
  return server;
}

async function toCode(mode: Mode, server: Server, search = '') {
  const shown = show(search, server);
  await signIn();
  await titled(accountTexts.totp.title);
  if (mode === 'recovery') press(MODES.totp.other);
  await titled(MODES[mode].title);
  return shown;
}

// The password form with the notice of an ended session: once, focused, without an error.
async function endedForm(): Promise<void> {
  await titled(accountTexts.login.title);
  await waitFor(() => {
    expect(screen.queryAllByText(ENDED)).toHaveLength(1);
    expect(document.activeElement).toBe(screen.getByText(ENDED));
  });
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByLabelText<HTMLInputElement>(accountTexts.login.email).value).toBe('');
  expect(screen.getByLabelText<HTMLInputElement>(accountTexts.login.passwordLabel).value).toBe('');
}

async function goesOnWithoutSending(mode: Mode): Promise<void> {
  const server = asksCode();
  server.acceptsOnce(MODES[mode].call);
  server.on(ME, refusal(500, 'INTERNAL_ERROR'));
  const { router } = await toCode(mode, server);

  await give(mode);

  await alertText(INTERNAL);
  expect(server.count(MODES[mode].call)).toBe(1);
  server.on(ME, me('admin'));
  submit();

  await lands(router, '/admin');
  expect(server.count(MODES[mode].call)).toBe(1);
}

describe('login screen: an accepted code', () => {
  test('an accepted TOTP code and then a failed /me: the text of that error shows, and pressing again goes on without sending a code', async () => {
    await goesOnWithoutSending('totp');
  });

  test('an accepted recovery code and then a failed /me: the text of that error shows, and pressing again goes on without sending a code', async () => {
    await goesOnWithoutSending('recovery');
  });

  test('an accepted code and then a failed /me: the other form goes on too, from TOTP to recovery code and back, without sending a code', async () => {
    for (const [first, second] of [
      ['totp', 'recovery'],
      ['recovery', 'totp'],
    ] as const) {
      const server = asksCode();
      server.on(ME, refusal(500, 'INTERNAL_ERROR'));
      const { router } = await toCode(first, server);
      await give(first);
      await alertText(INTERNAL);

      press(MODES[first].other);
      server.on(ME, me('admin'));
      await give(second);

      await lands(router, '/admin');
      expect([server.count(MODES[first].call), server.count(MODES[second].call)]).toStrictEqual([1, 0]);
      cleanup();
    }
  });

  test('a refused code: pressing again sends the code again', async () => {
    for (const [mode, refused] of [
      ['totp', 'INVALID_TOTP'],
      ['recovery', 'INVALID_BACKUP_CODE'],
    ] as const) {
      const server = asksCode();
      server.on(MODES[mode].call, refusal(401, 'INVALID_CODE'));
      await toCode(mode, server);
      await give(mode);
      await alertText(text(refused));

      submit();

      await waitFor(() => {
        expect(server.count(MODES[mode].call)).toBe(2);
      });
      cleanup();
    }
  });
});

describe('login screen: the sign-in or the session is gone', () => {
  test('a TOTP code without a pending sign-in: the password form with the notice of an ended session, once, the focus on it and the redirect kept', async () => {
    const server = asksCode();
    server.on(VERIFY, refusal(401, 'INVALID_TWO_FACTOR_COOKIE'));
    // A notice from the address makes way for this one.
    const search = `?redirect=${encodeURIComponent('/bestanden')}&gewijzigd=true`;
    const { router } = await toCode('totp', server, search);
    const address = router.state.location.href;

    await give('totp');

    await endedForm();
    expect(screen.queryByText(accountTexts.login.passwordChanged)).toBeNull();
    expect(router.state.location.href).toBe(address);
    expect(address).toContain('redirect=');
  });

  test('a recovery code without a pending sign-in: the password form with the notice of an ended session', async () => {
    const server = asksCode();
    server.on(RECOVER, refusal(401, 'INVALID_TWO_FACTOR_COOKIE'));
    await toCode('recovery', server);

    await give('recovery');

    await endedForm();
  });

  test('an enrolment code after the server ended the session: the password form with the notice of an ended session', async () => {
    const server = unenrolled();
    server.on(VERIFY, noSession);
    show('', server);
    await signIn();
    await titled(accountTexts.totpSetup.title);

    await field(accountTexts.totp.code);
    type(accountTexts.totp.code, '123456');
    submit();

    await endedForm();
  });

  test('the session ends after an accepted TOTP code: the password form with the notice, and the next sign-in sends its own code', async () => {
    const server = asksCode();
    const { router } = await toCode('totp', server);

    await give('totp');

    await endedForm();
    expect(server.count(VERIFY)).toBe(1);
    await signIn();
    await titled(accountTexts.totp.title);
    server.on(ME, me('admin'));
    await give('totp');

    await lands(router, '/admin');
    expect(server.count(VERIFY)).toBe(2);
  });

  test('enrolment that does not start: the password form stays with the text of the real error', async () => {
    for (const [reply, expected] of [
      [refusal(400, 'TWO_FACTOR_ALREADY_ENABLED'), INTERNAL],
      [noSession, text('UNAUTHENTICATED')],
    ] as const) {
      const server = unenrolled();
      server.on(ENABLE, reply);
      show('', server);

      await signIn();

      await alertText(expected);
      expect(heading()).toBe(accountTexts.login.title);
      expect(screen.getByLabelText(accountTexts.login.email)).toBeDefined();
      expect(screen.queryByText(text('INVALID_CREDENTIALS'))).toBeNull();
      expect(server.count(ENABLE)).toBe(1);
      cleanup();
    }
  });
});
