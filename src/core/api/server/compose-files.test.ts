import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test, vi } from 'vitest';
import { defineAccountPaths } from '../../shared/account/paths.ts';
import type { FileLimits } from '../../shared/limits.ts';
import { defineRoles, type RoleOf } from '../../shared/roles.ts';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import type { Auth, CreateAuthConfig } from '../auth/index.ts';
import type { Tx, WithJob, WithUser } from '../db/types.ts';
import type { SeedAccounts } from '../dev/seed-accounts.ts';
import type { Env } from '../env.ts';
import { createApp, type App } from '../http/create-app.ts';
import { parseErrorBody } from '../http/error-body.test-helper.ts';
import type { RunningServer, ServeOptions } from '../http/serve.ts';
import type { SendMail } from '../mail/smtp.ts';
import { composeServer, type ServerAppDeps } from './compose.ts';

// Spec files, AC-2: /api/dev/files/<token> exists only with APP_ENV=local or test; with staging and production 404
// (NOT_FOUND). The same setup as create-server/AC-2 in compose.test.ts: composeServer with faked parts, no database, no
// open port. Choice following the wiring note: ServerConfig.files = { limits, storage?, localDir? }; without storage
// and with local or test composeServer makes the local adapter on localDir with the dev route; buildApp passes
// deps.files to createApp.

interface Fetchable {
  readonly fetch: (request: Request) => Response | Promise<Response>;
}

const roles = defineRoles({ planner: { beheer: false } });
const seedAccounts = {
  user: { email: 'user@files.test', name: 'User' },
  admin: { email: 'admin@files.test', name: 'Admin' },
  planner: { email: 'planner@files.test', name: 'Planner' },
} satisfies SeedAccounts<RoleOf<typeof roles>>;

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

const LIMITS: FileLimits = {
  maxBytes: 1024,
  allowedTypes: ['application/pdf'],
  uploadUrlTtlSeconds: 300,
  downloadUrlTtlSeconds: 60,
  pendingTtlSeconds: 86_400,
  maxPerUser: 100,
  pageSize: 25,
};

const dir = mkdtempSync(path.join(tmpdir(), 'compose-files-'));
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

function harness(appEnv: Env['appEnv']): Fetchable {
  const auth = unsafeCast<Auth>(
    {
      api: { signInEmail: vi.fn(), getSession: vi.fn() },
      handler: vi.fn<(request: Request) => Promise<Response>>(() =>
        Promise.resolve(new Response(null, { status: 204 })),
      ),
      closePool: vi.fn(() => Promise.resolve()),
      purgeExpired: () => Promise.resolve({ session: 0, verification: 0, rateLimit: 0 }),
    },
    'test: only the parts the integration calls, no real Better Auth and no pool',
  );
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
    createAuth: vi.fn<(config: CreateAuthConfig) => Auth>(() => auth),
    createMailer: vi.fn<(smtpUrl: string, from: string) => SendMail>(() => mailer),
    startServer: vi.fn<(app: Fetchable, options: ServeOptions) => Promise<RunningServer>>(() =>
      Promise.resolve({ port: 0, stop: () => Promise.resolve() }),
    ),
  };
  const config = {
    appName: 'Testapp',
    sessionIdleSeconds: 43_200,
    devLogin: { roles, seedAccounts },
    account: { paths: defineAccountPaths({}), mailTexts: {} },
    loginRequiresMfa: () => () => Promise.resolve(true),
    createServices: () => ({}),
    buildApp: (deps: ServerAppDeps<object>): App => createApp<object>({ ...deps, roles }),
    files: { limits: LIMITS, localDir: dir },
  };
  return composeServer(config, { ...ENV, appEnv }, parts).app;
}

// A token that does not match: where the route exists, it gives 403 (FORBIDDEN); where it does not, 404 (NOT_FOUND).
const PATH = '/api/dev/files/unknown-token';

async function status(app: Fetchable, method: 'GET' | 'PUT'): Promise<[number, string]> {
  const response = await app.fetch(
    // With a valid Origin and application/json (the CSRF requirements, ADR 0041; like the dev-login test in
    // compose.test.ts): outside local and test the route should not exist, so the answer is 404, not CSRF_REJECTED first.
    new Request(`http://localhost${PATH}`, {
      method,
      headers: { origin: ENV.appOrigin, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' },
      body: method === 'PUT' ? 'x' : null,
    }),
  );
  return [response.status, parseErrorBody(await response.json()).code];
}

describe('files/AC-2: the dev route exists only with APP_ENV=local or test', () => {
  test.each(['staging', 'production'] as const)(
    'files/AC-2: %s gives 404 NOT_FOUND on GET and PUT /api/dev/files/<token>',
    async (appEnv) => {
      const app = harness(appEnv);

      expect(await status(app, 'GET')).toStrictEqual([404, 'NOT_FOUND']);
      expect(await status(app, 'PUT')).toStrictEqual([404, 'NOT_FOUND']);
    },
  );

  test.each(['local', 'test'] as const)(
    'files/AC-2: %s has the route (an invalid token gives 403 FORBIDDEN, not 404)',
    async (appEnv) => {
      const app = harness(appEnv);

      expect(await status(app, 'GET')).toStrictEqual([403, 'FORBIDDEN']);
      expect(await status(app, 'PUT')).toStrictEqual([403, 'FORBIDDEN']);
    },
  );
});

// create-server/AC-12: with config.files composeServer passes the same file service to createServices and to buildApp.
function composeSpies(withFiles: boolean) {
  const auth = unsafeCast<Auth>(
    {
      api: { signInEmail: vi.fn(), getSession: vi.fn() },
      handler: vi.fn<(request: Request) => Promise<Response>>(() =>
        Promise.resolve(new Response(null, { status: 204 })),
      ),
      closePool: vi.fn(() => Promise.resolve()),
      purgeExpired: () => Promise.resolve({ session: 0, verification: 0, rateLimit: 0 }),
    },
    'test: only the parts the integration calls, no real Better Auth and no pool',
  );
  const fakeTx = unsafeCast<Tx>({}, 'test: the faked withUser does not use the transaction');
  const parts = {
    withUser: vi.fn<WithUser>(async (_actor, work) => work(fakeTx, { role: null })),
    pingDatabase: vi.fn<() => Promise<void>>(() => Promise.resolve()),
    closeDatabase: vi.fn<() => Promise<void>>(() => Promise.resolve()),
    withJob: vi.fn<WithJob>(() => Promise.resolve({ ran: false })),
    purgeAppTables: vi.fn<(withJob: WithJob, signal?: AbortSignal) => Promise<unknown>>(() => Promise.resolve()),
    checkJobsDatabase: vi.fn<() => Promise<void>>(() => Promise.resolve()),
    createAuth: vi.fn<(config: CreateAuthConfig) => Auth>(() => auth),
    createMailer: vi.fn<(smtpUrl: string, from: string) => SendMail>(() => vi.fn<SendMail>(() => Promise.resolve())),
    startServer: vi.fn<(app: Fetchable, options: ServeOptions) => Promise<RunningServer>>(() =>
      Promise.resolve({ port: 0, stop: () => Promise.resolve() }),
    ),
  };
  const createServices = vi.fn<(auth: Auth, extra?: object) => object>(() => ({}));
  const buildApp = vi.fn((deps: ServerAppDeps<object>): App => createApp<object>({ ...deps, roles }));
  const config = {
    appName: 'Testapp',
    sessionIdleSeconds: 43_200,
    devLogin: { roles, seedAccounts },
    account: { paths: defineAccountPaths({}), mailTexts: {} },
    loginRequiresMfa: () => () => Promise.resolve(true),
    createServices,
    buildApp,
    ...(withFiles ? { files: { limits: LIMITS, localDir: dir } } : {}),
  };
  composeServer(config, ENV, parts);
  return { auth, createServices, buildApp };
}

describe('create-server/AC-12: composeServer passes the file service on to createServices', () => {
  test('create-server/AC-12: with config.files one createServices call with the same auth and { files }, the same service as files.service of buildApp', () => {
    const { auth, createServices, buildApp } = composeSpies(true);

    expect(createServices).toHaveBeenCalledTimes(1);
    const [authArg, extra] = createServices.mock.calls[0] ?? [];
    expect(authArg).toBe(auth);
    const service = buildApp.mock.calls[0]?.[0].files?.service;
    expect(service).toBeDefined();
    expect(extra).toBeDefined();
    expect(Object.keys(extra ?? {})).toStrictEqual(['files']);
    expect(extra).toHaveProperty('files', service);
  });

  test('create-server/AC-12: without config.files the key files is missing from the second argument', () => {
    const { auth, createServices } = composeSpies(false);

    expect(createServices).toHaveBeenCalledTimes(1);
    const [authArg, extra] = createServices.mock.calls[0] ?? [];
    expect(authArg).toBe(auth);
    expect(extra).toBeDefined();
    expect(extra === undefined || 'files' in extra).toBe(false);
  });
});
