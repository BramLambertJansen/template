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
import { overrideTexts, type TextOverrides } from '../../copy/override.ts';
// Loaded up front, so the first load of the client does not run inside a `waitFor`.
import '../../lib/auth.ts';
import { createQueryClient } from '../../lib/query.ts';
import { ErrorTextsProvider } from '../../ui/error-texts.tsx';
import { ToastProvider } from '../../ui/toast.tsx';
import { createAccountWeb } from '../create-account-web.ts';
import { AccountProvider } from '../provider.tsx';
import type { AccountRouterContext } from '../types.ts';
import { LoginPage } from './login-page.tsx';

// Spec account-module, "Login (PR 6)": the real page in a memory router, with the options of account.routes.login; only
// fetch is stubbed.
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
const NOTICES = [accountTexts.login.passwordSet, accountTexts.login.passwordChanged, accountTexts.login.sessionExpired];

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
const ENABLE = 'POST /api/auth/two-factor/enable';

function stubServer() {
  const log: string[] = [];
  const replies = new Map<string, Reply>([
    [ME, noSession],
    [SIGN_IN, answer(200, { redirect: false, token: 't' })],
    [VERIFY, answer(200, { token: 't' })],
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
    // From the next request on the user is signed in with this role, as the real server after a session starts.
    signsIn(call: string, role: 'user' | 'admin') {
      const reply = replies.get(call) ?? answer(404, {});
      replies.set(call, () => {
        replies.set(ME, me(role));
        return reply();
      });
    },
  };
}

type Server = ReturnType<typeof stubServer>;

// `search` is the query string of the login address.
function show(search = '', server: Server = stubServer(), texts: TextOverrides<typeof accountTexts> = {}) {
  const roles = defineRoles({});
  const paths = defineAccountPaths({});
  const account = createAccountWeb({
    permissions: definePermissions(roles, {}),
    contracts: createAccountContracts(roles),
    paths,
    texts: overrideTexts(accountTexts, texts),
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
      page('/', 'startscherm'),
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

async function giveCode(): Promise<void> {
  await field(accountTexts.totp.code);
  type(accountTexts.totp.code, '123456');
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

async function toRecoveryCodes(): Promise<void> {
  await signIn();
  await titled(accountTexts.totpSetup.title);
  await giveCode();
  await titled(accountTexts.backupCodes.title);
}

async function formWithoutNotice(): Promise<void> {
  await field(accountTexts.login.email);
  expect(screen.getByLabelText(accountTexts.login.passwordLabel)).toBeDefined();
  expect(heading()).toBe(accountTexts.login.title);
  for (const notice of NOTICES) expect(screen.queryByText(notice)).toBeNull();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByText('error screen')).toBeNull();
}

describe('login screen: where signing in leads', () => {
  test('account-module/AC-78: with a redirect in the address, signing in leads there, with its search', async () => {
    const server = stubServer();
    server.signsIn(SIGN_IN, 'user');
    const { router } = show(`?redirect=${encodeURIComponent('/bestanden?map=1')}`, server);

    await signIn();

    await lands(router, '/bestanden?map=1');
    expect(await screen.findByText('bestandenscherm')).toBeDefined();
  });

  test.each([
    ['to another origin', `?redirect=${encodeURIComponent('//elsewhere.test')}`],
    ['that is no text', '?redirect=1'],
  ])('account-module/AC-79: with a redirect %s, signing in leads to the start of the role', async (_, search) => {
    const server = stubServer();
    server.signsIn(SIGN_IN, 'user');
    const { router } = show(search, server);

    await signIn();

    await lands(router, '/');
    expect(await screen.findByText('startscherm')).toBeDefined();
  });
});

describe('login screen: notices and a failing /me', () => {
  test.each([
    ['?ingesteld=true', accountTexts.login.passwordSet],
    ['?gewijzigd=true', accountTexts.login.passwordChanged],
    ['?sessie=verlopen', accountTexts.login.sessionExpired],
    ['?ingesteld=true&gewijzigd=true&sessie=verlopen', accountTexts.login.passwordSet],
    ['?gewijzigd=true&sessie=verlopen', accountTexts.login.passwordChanged],
  ])('account-module/AC-80: %s shows one notice above the form', async (search, expected) => {
    show(search);

    const email = await field(accountTexts.login.email);
    expect(NOTICES.filter((notice) => screen.queryByText(notice) !== null)).toStrictEqual([expected]);
    expect(screen.getByText(expected).compareDocumentPosition(email) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
  });

  test.each(['?ingesteld=1', '?gewijzigd=ja', '?sessie=x'])(
    'account-module/AC-81: %s shows the form without a notice and without an error screen',
    async (search) => {
      show(search);

      await formWithoutNotice();
    },
  );

  test('account-module/AC-82: sessie=verlopen with a live session shows the form and asks no /me before signing in', async () => {
    const server = stubServer();
    server.on(ME, me('user'));
    const { router } = show('?sessie=verlopen', server);

    await field(accountTexts.login.email);
    expect(server.count(ME)).toBe(0);

    await signIn();
    await lands(router, '/');
    // The same count does see the request.
    expect(server.count(ME)).toBeGreaterThan(0);
  });

  test.each([
    ['a 401', noSession],
    ['a 403 with MFA_REQUIRED', refusal(403, 'MFA_REQUIRED')],
    ['a 500', refusal(500, 'INTERNAL_ERROR')],
    ['a failed connection', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('account-module/AC-83: when /me fails with %s the form shows without a notice', async (_, reply) => {
    const server = stubServer();
    server.on(ME, reply);
    show('', server);

    await formWithoutNotice();
    expect(server.count(ME)).toBeGreaterThan(0);
  });

  test('account-module/AC-86: a 500 of /me after a correct password keeps the form and starts no enrolment', async () => {
    const server = stubServer();
    server.on(SIGN_IN, () => {
      server.on(ME, refusal(500, 'INTERNAL_ERROR'));
      return answer(200, { redirect: false, token: 't' })();
    });
    show('', server);

    await signIn();

    await alertText(INTERNAL);
    expect(heading()).toBe(accountTexts.login.title);
    expect(screen.getByLabelText(accountTexts.login.email)).toBeDefined();
    expect(server.count(SIGN_IN)).toBe(1);
    expect(server.count(ENABLE)).toBe(0);
  });
});

describe('login screen: the second step', () => {
  test('account-module/AC-84: a failing /me after the codes keeps them, and pressing again goes on', async () => {
    const server = unenrolled();
    const { router } = show('', server);
    await toRecoveryCodes();
    server.on(ME, refusal(500, 'INTERNAL_ERROR'));

    press(accountTexts.backupCodes.saved);

    await alertText(INTERNAL);
    for (const code of CODES) expect(screen.getByText(code)).toBeDefined();
    expect(router.state.location.pathname).toBe('/login');

    server.on(ME, me('admin'));
    press(accountTexts.backupCodes.saved);

    await lands(router, '/admin');
    expect(await screen.findByText('beheerscherm')).toBeDefined();
  });

  test('account-module/AC-85: the two buttons switch the form, with the focus in the code field and no request', async () => {
    const server = stubServer();
    server.on(SIGN_IN, answer(200, { twoFactorRedirect: true }));
    show('', server);
    await signIn();
    await titled(accountTexts.totp.title);
    const requests = [...server.log];
    expect(requests).toContain(SIGN_IN);

    press(accountTexts.totp.useBackupCode);

    await titled(accountTexts.backupCode.title);
    expect(document.activeElement).toBe(screen.getByLabelText(accountTexts.backupCode.code));
    expect(screen.queryByLabelText(accountTexts.totp.code)).toBeNull();

    press(accountTexts.backupCode.useTotp);

    await titled(accountTexts.totp.title);
    expect(document.activeElement).toBe(screen.getByLabelText(accountTexts.totp.code));
    expect(screen.queryByLabelText(accountTexts.backupCode.code)).toBeNull();
    expect(server.log).toStrictEqual(requests);
  });

  test('account-module/AC-87: neither the address nor storage ever holds the password, the key or a code', async () => {
    const written: string[] = [];
    // The spy keeps what setItem does and records every write, also one that is removed again.
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const { router } = show('', unenrolled());
    const addresses: string[] = [];
    const observe = () => {
      addresses.push(router.history.location.href, window.location.href);
      for (const storage of [localStorage, sessionStorage]) {
        for (const key of Object.keys(storage)) written.push(`${key}=${storage.getItem(key) ?? ''}`);
      }
    };
    router.history.subscribe(observe);

    await signIn();
    await titled(accountTexts.totpSetup.title);
    observe();
    press(accountTexts.totpSetup.showKey);
    expect(await screen.findByText(TOTP_KEY)).toBeDefined();
    observe();
    await giveCode();
    await titled(accountTexts.backupCodes.title);
    for (const code of CODES) expect(screen.getByText(code)).toBeDefined();
    observe();

    // The observers do see an address and a stored value.
    localStorage.setItem('canary', 'seen');
    observe();
    expect(written).toContain('canary=seen');
    expect(addresses).toContain('/login');
    const stored = setItem.mock.calls.map(([key, value]) => `${key}=${value}`);
    expect(stored).toContain('canary=seen');
    const all = decodeURIComponent([...addresses, ...written, ...stored].join('\n'));
    for (const secret of [PASSWORD, TOTP_KEY, ...CODES]) expect(all).not.toContain(secret);
  });

  test('account-module/AC-88: an overridden login and code title show, with the kit text everywhere else', async () => {
    const run = async (texts: TextOverrides<typeof accountTexts>, titles: readonly [string, string]) => {
      const server = stubServer();
      server.on(SIGN_IN, answer(200, { twoFactorRedirect: true }));
      show('', server, texts);
      await titled(titles[0]);
      const first = document.body.textContent;
      await signIn();
      await titled(titles[1]);
      const second = document.body.textContent;
      cleanup();
      return [first, second] as const;
    };
    const kit = await run({}, [accountTexts.login.title, accountTexts.totp.title]);

    const own = await run({ login: { title: 'Aanmelden' }, totp: { title: 'Second step' } }, [
      'Aanmelden',
      'Second step',
    ]);

    // The first match of each title is the heading; the button "Inloggen" keeps the kit text.
    expect(own).toStrictEqual([
      kit[0].replace(accountTexts.login.title, 'Aanmelden'),
      kit[1].replace(accountTexts.totp.title, 'Second step'),
    ]);
  });
});
