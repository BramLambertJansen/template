import { expect, test, vi } from 'vitest';
import { defineRoles } from '../../shared/roles.ts';
import { TEMPLATE_VERSION } from '../../shared/template-version.ts';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import type { Auth, CreateAuthConfig } from '../auth/index.ts';
import type { Tx, WithJob, WithUser } from '../db/types.ts';
import type { Env } from '../env.ts';
import { createApp, type App } from '../http/create-app.ts';
import type { RunningServer, ServeOptions } from '../http/serve.ts';
import type { Mail, SendMail } from '../mail/smtp.ts';
import { composeServer, type ServerAppDeps } from './compose.ts';

// Spec release-versie (docs/template/specs/release-versie.md), AC-8, the core part: composeServer passes `build` in the
// deps to buildApp when env.buildSha is set, and leaves the key out otherwise. Faked parts, no database and no open
// port (the shape of compose.test.ts).
interface Services {
  readonly tag: 'services-of-the-test';
}
interface Fetchable {
  readonly fetch: (request: Request) => Response | Promise<Response>;
}

const roles = defineRoles({});
const seedAccounts = {
  user: { email: 'user@compose.test', name: 'User' },
  admin: { email: 'admin@compose.test', name: 'Admin' },
};

// appEnv 'test': without dev login, so that only `build` is the difference between the cases.
const ENV: Env = {
  appEnv: 'test',
  appOrigin: 'https://app.example.test:8443',
  apiHost: '127.0.0.9',
  apiPort: 18_787,
  shutdownTimeoutMs: 4321,
  databaseUrl: 'postgres://db.example.test/app',
  authDatabaseUrl: 'postgres://db.example.test/auth',
  jobsDatabaseUrl: 'postgres://jobs@db.example.test/app',
  authBaseUrl: 'https://auth.example.test',
  authSecret: 'ab12'.repeat(10),
  smtpUrl: 'smtp://mail.example.test:2525',
  clientIpHeader: 'x-client-ip-of-the-test',
  webDir: undefined,
};

function fakeParts() {
  const auth = unsafeCast<Auth>(
    {
      api: { getSession: () => Promise.resolve({ headers: new Headers(), response: null }) },
      handler: () => Promise.resolve(new Response(null, { status: 204 })),
      closePool: () => Promise.resolve(),
      purgeExpired: () => Promise.resolve({ session: 0, verification: 0, rateLimit: 0 }),
    },
    'test: only the parts the integration calls, no real Better Auth and no pool',
  );
  const fakeTx = unsafeCast<Tx>({}, 'test: the faked withUser does not use the transaction');
  return {
    withUser: vi.fn<WithUser>(async (_actor, work) => work(fakeTx, { role: null })),
    pingDatabase: vi.fn<() => Promise<void>>(() => Promise.resolve()),
    closeDatabase: vi.fn<() => Promise<void>>(() => Promise.resolve()),
    // Background jobs (spec achtergrondtaken): faked, no job runs anything.
    withJob: vi.fn<WithJob>(() => Promise.resolve({ ran: false })),
    purgeAppTables: vi.fn<(withJob: WithJob, signal?: AbortSignal) => Promise<unknown>>(() => Promise.resolve()),
    checkJobsDatabase: vi.fn<() => Promise<void>>(() => Promise.resolve()),
    createAuth: vi.fn<(config: CreateAuthConfig) => Auth>(() => auth),
    createMailer: vi.fn<(smtpUrl: string, from: string) => SendMail>(() => () => Promise.resolve()),
    startServer: vi.fn<(app: Fetchable, options: ServeOptions) => Promise<RunningServer>>(() =>
      Promise.resolve({ port: 0, stop: () => Promise.resolve() }),
    ),
  };
}

// Composes the wiring; `received` are the deps that buildApp gets.
function harness(env: Env) {
  const received: ServerAppDeps<Services>[] = [];
  const services: Services = { tag: 'services-of-the-test' };
  const mail: Mail = { to: 'new@compose.test', subject: 'Invitation of the test', text: 'text' };
  const server = composeServer(
    {
      appName: 'Testapp',
      sessionIdleSeconds: 43_200,
      devLogin: { roles, seedAccounts },
      invitationMail: () => mail,
      loginRequiresMfa: () => () => Promise.resolve(true),
      createServices: () => services,
      buildApp: (deps: ServerAppDeps<Services>): App => {
        received.push(deps);
        return createApp<Services>({ ...deps, roles });
      },
    },
    env,
    fakeParts(),
  );
  const [deps] = received;
  if (deps === undefined || received.length !== 1) throw new Error('buildApp was not called exactly once');
  return { server, deps };
}

async function health(app: Fetchable): Promise<unknown> {
  const response = await app.fetch(new Request('http://localhost/api/health'));
  expect(response.status).toBe(200);
  return response.json();
}

test('release-versie/AC-8: with env.buildSha buildApp gets `build` in the deps and /api/health shows it', async () => {
  const h = harness({ ...ENV, buildSha: 'abc1234' });

  expect(h.deps.build).toBe('abc1234');
  expect(await health(h.server.app)).toStrictEqual({ ok: true, version: TEMPLATE_VERSION, build: 'abc1234' });
});

test.each([
  ['without the field buildSha', ENV],
  ['with buildSha undefined', { ...ENV, buildSha: undefined }],
])('release-versie/AC-8: %s the key build is missing from the deps and from /api/health', async (_case, env) => {
  const h = harness(env);

  expect(Object.keys(h.deps)).not.toContain('build');
  expect(await health(h.server.app)).toStrictEqual({ ok: true, version: TEMPLATE_VERSION });
});

test('release-versie/AC-8: the full forty characters come through unchanged', async () => {
  const sha = '0123456789abcdef'.repeat(2) + '01234567';
  const h = harness({ ...ENV, buildSha: sha });

  expect(h.deps.build).toBe(sha);
  expect(await health(h.server.app)).toMatchObject({ build: sha });
});
