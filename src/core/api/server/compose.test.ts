import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import type { AccountMailTexts } from '../../shared/account/mail-texts.ts';
import { defineAccountPaths } from '../../shared/account/paths.ts';
import { defineAuditActions } from '../../shared/audit.ts';
import { definePermissions } from '../../shared/can.ts';
import { createContracts } from '../../shared/contract.ts';
import { UserId } from '../../shared/ids.ts';
import { defineRoles, type RoleOf } from '../../shared/roles.ts';
import { TEMPLATE_VERSION } from '../../shared/template-version.ts';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import type { Auth, CreateAuthConfig, Invitation } from '../auth/index.ts';
import type { Tx, WithJob, WithUser } from '../db/types.ts';
import type { SeedAccounts } from '../dev/seed-accounts.ts';
import type { Env } from '../env.ts';
import { createApp, type App } from '../http/create-app.ts';
import { createRouteKit } from '../route/kit.ts';
import { parseErrorBody } from '../http/error-body.test-helper.ts';
import type { RunningServer, ServeOptions } from '../http/serve.ts';
import type { SendMail } from '../mail/smtp.ts';
import { writeJsonLine } from '../obs/request-log.ts';
import { outboundForbidden } from '../outbound/marker.ts';
import { createInvitationMail } from '../account/invitation-mail.ts';
import { createAccountServices } from '../account/services.ts';
import { composeServer, type ServerAppDeps } from './compose.ts';

// Spec create-server (docs/template/specs/create-server.md), AC-2 to AC-8: composeServer(config, env, parts) with
// faked parts, an env object and a buildApp that uses a core createApp. No database, no open port, no import from the
// app. AC-1 and AC-9 are in test/rails/, AC-11 in test/rails/eslint-server-db.test.ts; AC-10 (existing tests stay
// green, e2e proves the real wiring in runServer) deliberately gets no test of its own.
//
// Choices where the spec fixes no name (the developer follows them):
// - config = { appName, devLogin: { roles, seedAccounts }, account, createServices, buildApp };
// - composeServer is synchronous and builds everything (buildApp too) on the call; the result is { app, start };
// - ServerAppDeps<Services> is exported from ./compose.ts;
// - start() calls parts.startServer(app, options) with the signature of startServer from http/serve.ts: app is an
//   object with fetch, options = { host, port, shutdownTimeoutMs, onStopping, onStopped }; start() has no other fixed
//   return value;
// - parts.createMailer(smtpUrl, from) has the signature of createSmtpMailer, parts.createAuth(config) of createAuth;
// - { app } from the result is used only without WEB_DIR; with WEB_DIR AC-7 tests the app that start() passes on.

interface Services {
  readonly tag: 'services-of-the-test';
}
interface Fetchable {
  readonly fetch: (request: Request) => Response | Promise<Response>;
}

const roles = defineRoles({ planner: { beheer: false } });
const seedAccounts = {
  user: { email: 'user@compose.test', name: 'User' },
  admin: { email: 'admin@compose.test', name: 'Admin' },
  planner: { email: 'planner@compose.test', name: 'Planner' },
} satisfies SeedAccounts<RoleOf<typeof roles>>;

// Every value differs from the others (AUTH_BASE_URL from APP_ORIGIN and the two database URLs too), so that a
// swap in the wiring stands out.
const ENV: Env = {
  appEnv: 'local',
  appOrigin: 'https://app.example.test:8443',
  apiHost: '127.0.0.9',
  apiPort: 18_787,
  shutdownTimeoutMs: 4321,
  databaseUrl: 'postgres://api@db.example.test/app',
  authDatabaseUrl: 'postgres://auth@db.example.test/app',
  jobsDatabaseUrl: 'postgres://jobs@db.example.test/app',
  authBaseUrl: 'https://auth.example.test',
  authSecret: 'auth-secret-for-the-test-0123456789',
  smtpUrl: 'smtp://mail.example.test:2525',
  clientIpHeader: 'x-client-ip-of-the-test',
  webDir: undefined,
};
const envWith = (overrides: Partial<Env>): Env => ({ ...ENV, ...overrides });

const ACTOR = { userId: UserId.parse('u-compose'), sessionStrength: 'password' } as const;
const INVITATION: Invitation = {
  email: 'new@compose.test',
  name: 'New',
  url: 'https://app.example.test/uitnodiging?token=t',
};
const LOGIN = {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
  body: JSON.stringify({ role: 'planner' }),
};

function only<T>(items: readonly T[]): T {
  expect(items).toHaveLength(1);
  const [item] = items;
  if (item === undefined) throw new Error('only: empty list');
  return item;
}

async function call(app: Fetchable, requestPath: string, init?: RequestInit): Promise<Response> {
  return app.fetch(new Request(`http://localhost${requestPath}`, init));
}

// A faked Better Auth with only what the wiring calls: session (gateway), sign-in (dev login) and close.
function fakeAuth() {
  const signInEmail = vi.fn<(options: unknown) => Promise<{ headers: Headers }>>(() =>
    Promise.resolve({ headers: new Headers([['set-cookie', 'session=planner; Path=/']]) }),
  );
  const getSession = vi.fn<(options: unknown) => Promise<{ headers: Headers; response: null }>>(() =>
    Promise.resolve({ headers: new Headers(), response: null }),
  );
  const closePool = vi.fn(() => Promise.resolve());
  const handler = vi.fn<(request: Request) => Promise<Response>>(() =>
    Promise.resolve(new Response(null, { status: 204 })),
  );
  const auth = unsafeCast<Auth>(
    { api: { signInEmail, getSession }, handler, closePool, purgeExpired: () => Promise.resolve() },
    'test: only the parts the integration calls, no real Better Auth and no pool',
  );
  return { auth, signInEmail, getSession, closePool };
}

function fakeParts(fake: ReturnType<typeof fakeAuth>) {
  const mailer = vi.fn<SendMail>(() => Promise.resolve());
  const fakeTx = unsafeCast<Tx>({}, 'test: the faked withUser does not use the transaction');
  const parts = {
    withUser: vi.fn<WithUser>(async (_actor, work) => work(fakeTx, { role: null })),
    pingDatabase: vi.fn<() => Promise<void>>(() => Promise.resolve()),
    closeDatabase: vi.fn<() => Promise<void>>(() => Promise.resolve()),
    // Background jobs (spec achtergrondtaken): faked, no job runs anything.
    withJob: vi.fn<WithJob>(() => Promise.resolve({ ran: false })),
    purgeAppTables: vi.fn<(withJob: WithJob, signal?: AbortSignal) => Promise<unknown>>(() => Promise.resolve()),
    checkJobsDatabase: vi.fn<() => Promise<void>>(() => Promise.resolve()),
    createAuth: vi.fn<(config: CreateAuthConfig) => Auth>(() => fake.auth),
    createMailer: vi.fn<(smtpUrl: string, from: string) => SendMail>(() => mailer),
    startServer: vi.fn<(app: Fetchable, options: ServeOptions) => Promise<RunningServer>>(() =>
      Promise.resolve({ port: 0, stop: () => Promise.resolve() }),
    ),
  };
  return { parts, mailer };
}

// Composes the wiring with faked parts; `received` are the deps that buildApp gets.
function harness(env: Env = ENV, mailTexts: AccountMailTexts = {}) {
  const fake = fakeAuth();
  const { parts, mailer } = fakeParts(fake);
  const received: ServerAppDeps<Services>[] = [];
  const services: Services = { tag: 'services-of-the-test' };
  const config = {
    appName: 'Testapp',
    sessionIdleSeconds: 43_200,
    staySignedIn: false,
    devLogin: { roles, seedAccounts },
    // Another invitation path than the default, so that a default in the wiring stands out.
    account: { paths: defineAccountPaths({ invitation: '/welkom' }), mailTexts },
    createServices: vi.fn<(auth: Auth) => Services>(() => services),
    buildApp: (deps: ServerAppDeps<Services>): App => {
      received.push(deps);
      return createApp<Services>({ ...deps, roles });
    },
  };
  const server = composeServer(config, env, parts);
  return { server, parts, mailer, fake, config, services, received };
}

afterEach(() => {
  vi.useRealTimers();
});

// parts.withUser gives the role of the user; the list gets, per read of that role, whether it was inside the guard.
function rolesByUser(parts: ReturnType<typeof fakeParts>['parts'], byUser: Readonly<Record<string, string | null>>) {
  const guarded: boolean[] = [];
  const tx = unsafeCast<Tx>({}, 'test: the login policy does not use the transaction');
  parts.withUser.mockImplementation(async (actor, work) =>
    work(tx, {
      get role() {
        guarded.push(outboundForbidden());
        return byUser[actor.userId] ?? null;
      },
    }),
  );
  return guarded;
}

describe('create-server/AC-2: the dev login exists only with APP_ENV=local', () => {
  test('create-server/AC-2: local gives buildApp a devLogin and POST /api/dev/login-as is not 404', async () => {
    const h = harness(envWith({ appEnv: 'local' }));

    expect(Object.hasOwn(only(h.received), 'devLogin')).toBe(true);
    const response = await call(h.server.app, '/api/dev/login-as', LOGIN);

    expect(response.status).toBe(204);
    expect(response.headers.getSetCookie()).toStrictEqual(['session=planner; Path=/']);
  });

  test.each(['test', 'staging', 'production'] as const)(
    'create-server/AC-2: %s leaves the key devLogin out of deps and the route gives 404',
    async (appEnv) => {
      const h = harness(envWith({ appEnv }));

      const deps = only(h.received);
      expect(deps).not.toHaveProperty('devLogin');
      expect(Object.keys(deps)).not.toContain('devLogin');
      const response = await call(h.server.app, '/api/dev/login-as', LOGIN);

      expect([response.status, parseErrorBody(await response.json()).code]).toStrictEqual([404, 'NOT_FOUND']);
      expect(h.fake.signInEmail).not.toHaveBeenCalled();
    },
  );
});

describe('create-server/AC-3: what buildApp gets', () => {
  test('create-server/AC-3: appOrigin = APP_ORIGIN, log = writeJsonLine, services from createServices, ready is there', () => {
    const h = harness();
    const deps = only(h.received);

    expect(deps.appOrigin).toBe(ENV.appOrigin);
    expect(deps.log).toBe(writeJsonLine);
    expect(deps.services).toBe(h.services);
    expect(typeof deps.ready).toBe('function');
  });

  test('create-server/AC-3: withUser refuses an outbound call inside the transaction and passes the call on to parts.withUser', async () => {
    const h = harness();
    const { withUser } = only(h.received);
    const options = { requestId: 'r-compose' };

    expect(outboundForbidden()).toBe(false);
    const insideTransaction = await withUser(ACTOR, () => Promise.resolve(outboundForbidden()), options);

    expect(insideTransaction).toBe(true);
    expect(outboundForbidden()).toBe(false);
    expect(h.parts.withUser).toHaveBeenCalledTimes(1);
    expect(h.parts.withUser).toHaveBeenCalledWith(ACTOR, expect.any(Function), options);
  });

  test('create-server/AC-3: GET /api/ready gives 200 when parts.pingDatabase succeeds', async () => {
    const h = harness();

    const response = await call(h.server.app, '/api/ready');

    expect([response.status, await response.json()]).toStrictEqual([200, { ok: true }]);
    expect(h.parts.pingDatabase).toHaveBeenCalledTimes(1);
  });

  test('create-server/AC-3: GET /api/ready gives 503 when parts.pingDatabase fails', async () => {
    const h = harness();
    h.parts.pingDatabase.mockRejectedValue(new Error('database unreachable'));

    const response = await call(h.server.app, '/api/ready');

    expect([response.status, await response.json()]).toStrictEqual([503, { ok: false }]);
  });

  test('create-server/AC-3: the fixed values of readiness stay: an outcome kept 1 s, a probe at most 2 s', async () => {
    const cached = harness();
    await call(cached.server.app, '/api/ready');
    await call(cached.server.app, '/api/ready');
    expect(cached.parts.pingDatabase).toHaveBeenCalledTimes(1);

    vi.useFakeTimers();
    const hanging = harness();
    hanging.parts.pingDatabase.mockImplementation(() => new Promise<void>(() => undefined));
    let status: number | undefined;
    void call(hanging.server.app, '/api/ready').then((response) => {
      status = response.status;
    });
    await vi.advanceTimersByTimeAsync(1999);
    expect(status).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(status).toBe(503);
  });
});

describe('create-server/AC-4: what createAuth gets', () => {
  test('create-server/AC-4: exactly origin, secret, databaseUrl, clientIpHeader, appName, paths, sessionIdleSeconds, staySignedIn, loginRequiresMfa, sendMail and sendInvitation', async () => {
    const h = harness();

    const [authConfig] = only(h.parts.createAuth.mock.calls);
    const { sendInvitation, loginRequiresMfa, ...rest } = authConfig;

    expect(rest).toStrictEqual({
      origin: ENV.authBaseUrl,
      secret: ENV.authSecret,
      databaseUrl: ENV.authDatabaseUrl,
      clientIpHeader: ENV.clientIpHeader,
      appName: 'Testapp',
      paths: h.config.account.paths,
      sessionIdleSeconds: 43_200,
      staySignedIn: false,
      sendMail: h.mailer,
    });
    expect(typeof sendInvitation).toBe('function');
    rolesByUser(h.parts, { 'u-planner': 'planner', 'u-admin': 'admin' });
    const answers = await Promise.all(['u-planner', 'u-admin'].map(async (id) => loginRequiresMfa(id)));
    expect(answers).toStrictEqual([false, true]);
  });

  test('test-password-hashing/AC-6: the config composeServer gives parts.createAuth has no passwordHashing key', () => {
    const h = harness();

    const [authConfig] = only(h.parts.createAuth.mock.calls);

    expect(Object.keys(authConfig)).not.toContain('passwordHashing');
    expect(authConfig).not.toHaveProperty('passwordHashing');
    expect(Object.hasOwn(authConfig, 'passwordHashing')).toBe(false);
  });

  test('create-server/AC-4: loginRequiresMfa gets the guarded withUser', async () => {
    const h = harness();
    const guarded = rolesByUser(h.parts, { 'u-admin': 'admin' });

    const [{ loginRequiresMfa }] = only(h.parts.createAuth.mock.calls);
    await loginRequiresMfa('u-admin');

    expect(guarded).toStrictEqual([true]);
    expect(h.parts.withUser).toHaveBeenCalledTimes(1);
  });

  test('create-server/AC-4: sendInvitation sends invitationMail(invitation) to the same mailer', async () => {
    const h = harness();
    const [{ sendInvitation }] = only(h.parts.createAuth.mock.calls);

    await expect(Promise.resolve().then(() => sendInvitation(INVITATION))).resolves.toBeUndefined();

    const kitMail = createInvitationMail({ appName: 'Testapp', texts: {} })(INVITATION);
    expect(h.mailer).toHaveBeenCalledExactlyOnceWith(kitMail);
  });

  test('account-module/AC-45: the subject of account.mailTexts is the subject of the mail that is sent', async () => {
    const h = harness(ENV, { subject: (appName) => `Welcome to ${appName}` });
    const [{ sendInvitation }] = only(h.parts.createAuth.mock.calls);

    await expect(Promise.resolve().then(() => sendInvitation(INVITATION))).resolves.toBeUndefined();

    expect(h.mailer).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ to: INVITATION.email, subject: 'Welcome to Testapp' }),
    );
  });
});

describe('account-module: a wrong key in the own mail texts', () => {
  test('account-module/AC-54: composeServer throws with that key and does not call createAuth', () => {
    const { config } = harness();
    const withTexts = (mailTexts: AccountMailTexts) => ({ ...config, account: { ...config.account, mailTexts } });
    // Through a variable: the compiler refuses the unknown key in a literal.
    const wrong = { action: 'Open', ondertitel: 'Soon' };
    const refused = fakeParts(fakeAuth()).parts;
    const accepted = fakeParts(fakeAuth()).parts;

    expect(() => composeServer(withTexts(wrong), ENV, refused)).toThrow('ondertitel');
    expect(refused.createAuth).not.toHaveBeenCalled();
    composeServer(withTexts({ action: 'Open' }), ENV, accepted);
    expect(accepted.createAuth).toHaveBeenCalledTimes(1);
  });
});

describe('create-server/AC-5: the mailer', () => {
  test.each([
    ['https://app.example.test:8443', 'no-reply@app.example.test'],
    ['http://localhost:5173', 'no-reply@localhost'],
  ])('create-server/AC-5: createMailer gets SMTP_URL and the sender address for APP_ORIGIN %s', (appOrigin, from) => {
    const h = harness(envWith({ appOrigin }));

    expect(h.parts.createMailer).toHaveBeenCalledExactlyOnceWith(ENV.smtpUrl, from, { requireTls: false });
  });

  test.each([
    ['local', false],
    ['test', false],
    ['staging', true],
    ['production', true],
  ] as const)('create-server/AC-5: with appEnv %s createMailer gets requireTls %s', (appEnv, requireTls) => {
    const h = harness(envWith({ appEnv }));

    expect(h.parts.createMailer).toHaveBeenCalledExactlyOnceWith(ENV.smtpUrl, 'no-reply@app.example.test', {
      requireTls,
    });
  });

  test('create-server/AC-5: MAIL_FROM is the sender address when it is set', () => {
    const h = harness(envWith({ mailFrom: 'sender@compose.test' }));

    expect(h.parts.createMailer).toHaveBeenCalledExactlyOnceWith(ENV.smtpUrl, 'sender@compose.test', {
      requireTls: false,
    });
  });
});

describe('create-server/AC-6: one auth instance', () => {
  test('create-server/AC-6: createServices, the gateway, the dev login and closing use the auth that createAuth gave', async () => {
    const h = harness();
    const deps = only(h.received);
    expect(h.parts.createAuth).toHaveBeenCalledTimes(1);

    expect(only(h.config.createServices.mock.calls)[0]).toBe(h.fake.auth);

    await expect(deps.auth.getSession(new Headers())).resolves.toStrictEqual({ session: null, setCookie: [] });
    expect(h.fake.getSession).toHaveBeenCalledTimes(1);

    await call(h.server.app, '/api/dev/login-as', LOGIN);
    const [signIn] = only(h.fake.signInEmail.mock.calls);
    expect(signIn).toMatchObject({ body: { email: seedAccounts.planner.email } });

    await h.server.start();
    const [, options] = only(h.parts.startServer.mock.calls);
    await options.onStopped();
    expect(h.fake.closePool).toHaveBeenCalledTimes(1);
  });
});

describe('create-server/AC-7: the SPA through WEB_DIR', () => {
  const webDir = mkdtempSync(path.join(tmpdir(), 'compose-web-'));
  writeFileSync(path.join(webDir, 'index.html'), '<!doctype html><title>compose</title>');
  writeFileSync(path.join(webDir, 'robots.txt'), 'User-agent: compose-test');
  afterAll(() => {
    rmSync(webDir, { recursive: true, force: true });
  });

  async function startedApp(env: Env): Promise<Fetchable> {
    const h = harness(env);
    await h.server.start();
    const [app] = only(h.parts.startServer.mock.calls);
    return app;
  }

  test('create-server/AC-7: without WEB_DIR the app that start() passes on is the API', async () => {
    const app = await startedApp(envWith({ webDir: undefined }));

    expect([(await call(app, '/api/health')).status, await (await call(app, '/api/health')).json()]).toStrictEqual([
      200,
      { ok: true, version: TEMPLATE_VERSION },
    ]);
    expect((await call(app, '/robots.txt')).status).toBe(404);
  });

  test('create-server/AC-7: with WEB_DIR it serves a file from the directory and /api/health stays the API', async () => {
    const app = await startedApp(envWith({ webDir }));

    const file = await call(app, '/robots.txt');
    expect([file.status, await file.text()]).toStrictEqual([200, 'User-agent: compose-test']);
    const health = await call(app, '/api/health');
    expect([health.status, await health.json()]).toStrictEqual([200, { ok: true, version: TEMPLATE_VERSION }]);
    const unknown = await call(app, '/api/does-not-exist');
    expect([unknown.status, parseErrorBody(await unknown.json()).code]).toStrictEqual([404, 'NOT_FOUND']);
  });
});

describe('create-server/AC-8: starting and stopping', () => {
  test('create-server/AC-8: composeServer does not listen; start() calls parts.startServer with API_HOST, API_PORT and SHUTDOWN_TIMEOUT_MS', async () => {
    const h = harness();
    expect(h.parts.startServer).not.toHaveBeenCalled();

    await h.server.start();

    const [, options] = only(h.parts.startServer.mock.calls);
    expect(options).toMatchObject({ host: ENV.apiHost, port: ENV.apiPort, shutdownTimeoutMs: ENV.shutdownTimeoutMs });
    expect(typeof options.onStopped).toBe('function');
  });

  test('create-server/AC-8: onStopped() closes parts.closeDatabase and auth.closePool, and nothing earlier', async () => {
    const h = harness();
    await h.server.start();
    const [, options] = only(h.parts.startServer.mock.calls);
    expect(h.parts.closeDatabase).not.toHaveBeenCalled();
    expect(h.fake.closePool).not.toHaveBeenCalled();

    await options.onStopped();

    expect(h.parts.closeDatabase).toHaveBeenCalledTimes(1);
    expect(h.fake.closePool).toHaveBeenCalledTimes(1);
  });

  test('create-server/AC-8: if closeDatabase fails, auth.closePool is still called and the error is not swallowed', async () => {
    const h = harness();
    h.parts.closeDatabase.mockRejectedValue(new Error('closing pool failed'));
    await h.server.start();
    const [, options] = only(h.parts.startServer.mock.calls);

    await expect(options.onStopped()).rejects.toThrow('closing pool failed');

    expect(h.fake.closePool).toHaveBeenCalledTimes(1);
  });
});

// Spec account-module, "Own account service refused (OV-5)".
const GROUPS = ['invitations', 'profile', 'sessions'] as const;
const nothing = () => Promise.resolve();

// The same server with other services; buildApp records what it gets.
function serving<Own>(own: (auth: Auth) => Own) {
  const { config } = harness();
  const fake = fakeAuth();
  const made: Own[] = [];
  const createServices = (auth: Auth): Own => {
    const services = own(auth);
    made.push(services);
    return services;
  };
  const buildApp = vi.fn((deps: ServerAppDeps<Own>): App => createApp<Own>({ ...deps, roles }));
  const { parts } = fakeParts(fake);
  const compose = () => composeServer({ ...config, createServices, buildApp }, ENV, parts);
  return { compose, buildApp, made };
}

// A group of its own, with the same function names as the kit.
const OWN_GROUPS = {
  invitations: { invite: nothing, reinvite: nothing, revoke: nothing, sendResetLink: nothing },
  profile: { rename: nothing, confirmEmail: nothing },
  sessions: { revokeAll: nothing, list: nothing, revoke: nothing, revokeOthers: nothing },
};

describe('account-module: an own account service', () => {
  test.each(GROUPS)('account-module/AC-57: an own group %s is refused by name and buildApp is not called', (name) => {
    const h = serving((auth) => ({ ...createAccountServices(auth), [name]: OWN_GROUPS[name] }));

    expect(h.compose).toThrow(name);
    // The error says what to do instead.
    expect(h.compose).toThrow('createAccountServices');
    expect(h.buildApp).not.toHaveBeenCalled();
  });

  test('account-module/AC-57: an own group behind a getter of a class is refused too', () => {
    class Services {
      get sessions() {
        return OWN_GROUPS.sessions;
      }
    }
    const h = serving(() => new Services());

    expect(h.compose).toThrow('sessions');
    expect(h.buildApp).not.toHaveBeenCalled();
  });

  test('account-module/AC-58: the kit group of sessions spread with an own revokeAll is refused', () => {
    const h = serving((auth) => {
      const account = createAccountServices(auth);
      return { ...account, sessions: { ...account.sessions, revokeAll: nothing } };
    });

    expect(h.compose).toThrow('sessions');
    expect(h.buildApp).not.toHaveBeenCalled();
  });

  test('account-module/AC-73: the kit group of sessions with one function of the app added is refused', () => {
    const h = serving((auth) => {
      const account = createAccountServices(auth);
      return { ...account, sessions: { ...account.sessions, listAll: nothing } };
    });

    expect(h.compose).toThrow('sessions');
    expect(h.buildApp).not.toHaveBeenCalled();
  });

  test('account-module/AC-60: a name with the value undefined counts as present and is refused', () => {
    const h = serving((auth) => ({ ...createAccountServices(auth), sessions: undefined }));

    expect(h.compose).toThrow('sessions');
    expect(h.compose).toThrow('createAccountServices');
    expect(h.buildApp).not.toHaveBeenCalled();
  });

  test('account-module/AC-59: the kit services next to an own group with another name are accepted as they are', () => {
    const h = serving((auth) => ({ ...createAccountServices(auth), ownSessions: { listAll: nothing } }));

    expect(h.compose).not.toThrow();

    expect(h.buildApp).toHaveBeenCalledTimes(1);
    expect(h.buildApp.mock.calls[0]?.[0].services).toBe(only(h.made));
  });

  test.each([
    { which: 'undefined', services: undefined },
    { which: 'an empty object', services: {} },
    { which: 'only other groups', services: { files: {}, ownSessions: { listAll: nothing } } },
  ])('account-module/AC-60: services without the three names are accepted: $which', ({ services }) => {
    const h = serving(() => services);

    expect(h.compose).not.toThrow();

    expect(h.buildApp).toHaveBeenCalledTimes(1);
    expect(h.buildApp.mock.calls[0]?.[0].services).toBe(services);
  });
});

// Spec account-module, "Login (PR 6)": the login policy is made in core from the registry of devLogin.
describe('account-module: the login policy', () => {
  test('account-module/AC-26: every beheer role of devLogin.roles needs MFA, and an own loginRequiresMfa has no effect', async () => {
    const h = harness();
    const own = defineRoles({ planner: { beheer: false }, owner: { beheer: true } });
    const oldPolicy = vi.fn(() => () => Promise.resolve(true));
    // Through a variable: the compiler refuses the field in a literal.
    const config = {
      ...h.config,
      devLogin: {
        roles: own,
        seedAccounts: { ...seedAccounts, owner: { email: 'owner@compose.test', name: 'Owner' } },
      },
      buildApp: (deps: ServerAppDeps<Services>): App => createApp<Services>({ ...deps, roles: own }),
      loginRequiresMfa: oldPolicy,
    };
    const { parts } = fakeParts(fakeAuth());
    const guarded = rolesByUser(parts, { u1: 'admin', u2: 'owner', u3: 'planner', u4: 'user', u5: null });

    composeServer(config, ENV, parts);
    const [{ loginRequiresMfa }] = only(parts.createAuth.mock.calls);
    const answers = await Promise.all(['u1', 'u2', 'u3', 'u4', 'u5'].map(async (id) => loginRequiresMfa(id)));

    expect(answers).toStrictEqual([true, true, false, false, false]);
    expect(guarded).toStrictEqual([true, true, true, true, true]);
    expect(oldPolicy).not.toHaveBeenCalled();
  });
});

// Spec account-module, "Login (PR 6)": one role registry. APP_ENV=test, so there is no dev login in deps.
describe('account-module: a second role registry', () => {
  const APP_MESSAGE =
    'composeServer: the app has another role registry than devLogin; pass the same `roles` to createApp and devLogin';
  // Another object with the same roles: the comparison goes by identity.
  const again = () => defineRoles({ planner: { beheer: false } });

  function routeOf(registry: typeof roles, path: `/${string}` = '/x') {
    const permissions = definePermissions(registry, { 'x:read': { roles: ['user'] } });
    const { defineContract } = createContracts(permissions);
    const { defineRoute } = createRouteKit({ permissions, audit: defineAuditActions({}) });
    const contract = defineContract({
      method: 'GET',
      path,
      input: z.object({}).strict(),
      output: z.object({}).strict(),
      permission: 'x:read',
    });
    return defineRoute(contract, () => ({}));
  }

  function composeWith(buildApp: (deps: ServerAppDeps<Services>) => App) {
    const { config } = harness();
    const { parts } = fakeParts(fakeAuth());
    return () => composeServer({ ...config, buildApp }, envWith({ appEnv: 'test' }), parts);
  }

  test('account-module/AC-31: an app with another registry than devLogin does not start', () => {
    const compose = composeWith((deps) => createApp<Services>({ ...deps, roles: again() }));

    expect(compose).toThrow(new Error(APP_MESSAGE));
  });

  test('account-module/AC-31: an app without a registry does not start', () => {
    const compose = composeWith((deps) => createApp<Services>(deps));

    expect(compose).toThrow(new Error(APP_MESSAGE));
  });

  test('account-module/AC-31: one route of another registry than devLogin does not start', () => {
    // A good route first: every route of the list is looked at, not only the first.
    const compose = composeWith((deps) =>
      createApp<Services>({ ...deps, roles, routes: [routeOf(roles), routeOf(again(), '/y')] }),
    );

    expect(compose).toThrow(new Error('createApp: route GET /y was made with another role registry than `roles`'));
  });

  test('account-module/AC-31: the app and its route with the registry of devLogin start', () => {
    const compose = composeWith((deps) => createApp<Services>({ ...deps, roles, routes: [routeOf(roles)] }));

    expect(compose).not.toThrow();
  });

  test('account-module/AC-31: createApp without roles accepts routes of any registry', () => {
    expect(() => createApp({ routes: [routeOf(again()), routeOf(roles, '/y')] })).not.toThrow();
  });
});
