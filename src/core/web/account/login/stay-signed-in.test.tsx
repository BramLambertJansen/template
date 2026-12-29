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

// Spec stay-signed-in, "The sign-in screen": the real page as in login-page.test.tsx; only fetch is stubbed.
afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// Verbatim from the spec.
const BOX = accountTexts.login.staySignedIn;
const HINT = accountTexts.login.staySignedInHint;
const EMAIL = 'bea@example.test';
const PASSWORD = 'ab-'.repeat(5);

type Reply = () => Promise<Response>;

const answer =
  (status: number, body: unknown): Reply =>
  () =>
    Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
const refusal = (status: number, code: string) => answer(status, { code, requestId: 'r1' });

const ME = 'GET /api/me';
const SIGN_IN = 'POST /api/auth/sign-in/email';
const VERIFY = 'POST /api/auth/two-factor/verify-totp';
const RECOVER = 'POST /api/auth/two-factor/verify-backup-code';

function stubServer() {
  const log: { readonly call: string; readonly body: Record<string, unknown> }[] = [];
  const replies = new Map<string, Reply>([
    [ME, refusal(401, 'UNAUTHENTICATED')],
    [SIGN_IN, answer(200, { redirect: false, token: 't' })],
    [VERIFY, answer(200, { token: 't' })],
    [RECOVER, answer(200, { token: 't' })],
  ]);
  vi.stubGlobal('fetch', async (input: unknown, init?: RequestInit) => {
    const request = new Request(new URL(input instanceof Request ? input.url : String(input), window.location.origin), {
      method: init?.method ?? 'GET',
      ...(typeof init?.body === 'string' ? { body: init.body } : {}),
    });
    const text = await request.text();
    const call = `${request.method.toUpperCase()} ${new URL(request.url).pathname}`;
    const parsed: unknown = text === '' ? {} : JSON.parse(text);
    log.push({
      call,
      body: typeof parsed === 'object' && parsed !== null ? Object.fromEntries(Object.entries(parsed)) : {},
    });
    return (replies.get(call) ?? answer(404, {}))();
  });
  return {
    on: (call: string, reply: Reply) => replies.set(call, reply),
    bodies: (call: string) => log.filter((entry) => entry.call === call).map((entry) => entry.body),
  };
}

type Server = ReturnType<typeof stubServer>;

function accountWith(staySignedIn: boolean) {
  const roles = defineRoles({});
  return createAccountWeb({
    permissions: definePermissions(roles, {}),
    contracts: createAccountContracts(roles),
    paths: defineAccountPaths({}),
    texts: accountTexts,
    roleLabels: { user: 'User', admin: 'Administrator' },
    ...(staySignedIn ? { staySignedIn: true } : {}),
  });
}

// staySignedIn false: the app does not pass the option at all.
function show(server: Server = stubServer(), staySignedIn = true) {
  const account = accountWith(staySignedIn);
  const paths = defineAccountPaths({});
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
  const router = createRouter({
    routeTree: root.addChildren([
      login,
      createRoute({ getParentRoute: () => root, path: '/', component: () => <p>start screen</p> }),
    ]),
    context: { queryClient },
    history: createMemoryHistory({ initialEntries: [paths.login] }),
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
  return server;
}

const titled = (title: string) =>
  waitFor(() => {
    expect(screen.queryByRole('heading', { level: 1 })?.textContent).toBe(title);
  });
const box = () => screen.queryByRole<HTMLInputElement>('checkbox', { name: BOX });
const type = (label: string, value: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
};
const submit = () => {
  const button = document.querySelector('button[type="submit"]');
  expect(button).not.toBeNull();
  if (button !== null) fireEvent.click(button);
};
const passwordForm = () =>
  waitFor(() => {
    expect(screen.queryByLabelText(accountTexts.login.email)).not.toBeNull();
  });

function tick(): void {
  const found = box();
  expect(found, `checkbox "${BOX}"`).not.toBeNull();
  if (found !== null) fireEvent.click(found);
  expect(box()?.checked).toBe(true);
}

async function signIn(options: { readonly ticked: boolean }): Promise<void> {
  await passwordForm();
  if (options.ticked) tick();
  type(accountTexts.login.email, EMAIL);
  type(accountTexts.login.passwordLabel, PASSWORD);
  submit();
}

async function giveCode(label: string, code: string): Promise<void> {
  await waitFor(() => {
    expect(screen.queryByLabelText(label)).not.toBeNull();
  });
  type(label, code);
  submit();
}

const sent = async (server: Server, call: string, times = 1) => {
  await waitFor(() => {
    expect(server.bodies(call)).toHaveLength(times);
  });
  return server.bodies(call)[times - 1] ?? {};
};

function secondStepServer(): Server {
  const server = stubServer();
  server.on(SIGN_IN, answer(200, { twoFactorRedirect: true }));
  return server;
}

describe('the sign-in screen', () => {
  test('stay-signed-in/AC-49: the box with its two texts, unticked, with the hint as its description', async () => {
    show();
    await passwordForm();

    const found = box();
    expect(found, `checkbox "${BOX}"`).not.toBeNull();
    expect(found?.checked).toBe(false);
    expect(screen.getByText(HINT)).toBeDefined();
    expect(screen.getByRole('checkbox', { name: BOX, description: HINT })).toBe(found);
  });

  test('stay-signed-in/AC-50: without staySignedIn in createAccountWeb neither the box nor the hint is there', async () => {
    // The same observer sees both with the option.
    show();
    await passwordForm();
    expect(box(), 'the box with the option').not.toBeNull();
    expect(screen.queryByText(HINT)).not.toBeNull();
    cleanup();

    show(stubServer(), false);
    await passwordForm();

    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByText(BOX)).toBeNull();
    expect(screen.queryByText(HINT)).toBeNull();
  });

  test('stay-signed-in/AC-51: ticked, the sign-in request has staySignedIn: true', async () => {
    const server = show();

    await signIn({ ticked: true });

    expect(await sent(server, SIGN_IN)).toMatchObject({ email: EMAIL, password: PASSWORD, staySignedIn: true });
  });

  test('stay-signed-in/AC-51: not ticked, the field is not in the body', async () => {
    const server = show();
    await passwordForm();
    expect(box()?.checked, `checkbox "${BOX}" is there, unticked`).toBe(false);

    await signIn({ ticked: false });

    const body = await sent(server, SIGN_IN);
    expect(body).toMatchObject({ email: EMAIL, password: PASSWORD });
    expect(Object.keys(body)).not.toContain('staySignedIn');
  });

  test('stay-signed-in/AC-52: ticked, then a TOTP code: that request has the field too', async () => {
    const server = show(secondStepServer());
    await signIn({ ticked: true });
    await titled(accountTexts.totp.title);

    await giveCode(accountTexts.totp.code, '123456');

    expect(await sent(server, VERIFY)).toMatchObject({ code: '123456', staySignedIn: true });
  });

  test('stay-signed-in/AC-53: ticked, then from the TOTP code to the recovery code: that request has the field too', async () => {
    const server = show(secondStepServer());
    await signIn({ ticked: true });
    await titled(accountTexts.totp.title);
    fireEvent.click(screen.getByRole('button', { name: accountTexts.totp.useBackupCode }));
    await titled(accountTexts.backupCode.title);

    await giveCode(accountTexts.backupCode.code, 'aaaaa-11111');

    expect(await sent(server, RECOVER)).toMatchObject({ code: 'aaaaa-11111', staySignedIn: true });
  });

  test('stay-signed-in/AC-54: after a lapsed sign-in the box is unticked and the next sign-in does not send the field', async () => {
    const server = secondStepServer();
    server.on(VERIFY, refusal(401, 'INVALID_TWO_FACTOR_COOKIE'));
    show(server);
    await signIn({ ticked: true });
    await titled(accountTexts.totp.title);
    await giveCode(accountTexts.totp.code, '123456');
    await passwordForm();
    expect(screen.getByText(accountTexts.login.sessionExpired)).toBeDefined();

    expect(box()?.checked).toBe(false);
    await signIn({ ticked: false });

    expect(Object.keys(await sent(server, SIGN_IN, 2))).not.toContain('staySignedIn');
    // The choice of the first attempt is gone for the code too.
    await titled(accountTexts.totp.title);
    await giveCode(accountTexts.totp.code, '654321');
    const code = await sent(server, VERIFY, 2);
    expect(code).toMatchObject({ code: '654321' });
    expect(Object.keys(code)).not.toContain('staySignedIn');
  });

  test('stay-signed-in/AC-55: after a wrong password the box is still ticked', async () => {
    const server = stubServer();
    server.on(SIGN_IN, answer(401, { code: 'INVALID_EMAIL_OR_PASSWORD', message: 'no' }));
    show(server);

    await signIn({ ticked: true });

    await waitFor(() => {
      expect(screen.queryAllByRole('alert').map((alert) => alert.textContent)).toContain(
        coreErrorTexts.INVALID_CREDENTIALS,
      );
    });
    expect(box()?.checked).toBe(true);
  });
});
