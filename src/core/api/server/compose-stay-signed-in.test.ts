import { describe, expect, test, vi } from 'vitest';
import { defineAccountPaths } from '../../shared/account/paths.ts';
import { defineRoles, type RoleOf } from '../../shared/roles.ts';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import type { Auth, CreateAuthConfig } from '../auth/index.ts';
import type { WithJob, WithUser } from '../db/types.ts';
import type { Env } from '../env.ts';
import { createApp } from '../http/create-app.ts';
import type { RunningServer, ServeOptions } from '../http/serve.ts';
import type { SendMail } from '../mail/smtp.ts';
import { composeServer, type ServerConfig } from './compose.ts';

// Spec stay-signed-in: composeServer passes the switch to createAuth. Faked parts, as in compose.test.ts.
const roles = defineRoles({ planner: { beheer: false } });

const ENV: Env = {
  appEnv: 'test',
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

function fakeParts() {
  const auth = unsafeCast<Auth>(
    { api: {}, closePool: () => Promise.resolve(), purgeExpired: () => Promise.resolve() },
    'test: only the parts composeServer reads while building',
  );
  return {
    withUser: vi.fn<WithUser>(),
    withJob: vi.fn<WithJob>(),
    pingDatabase: vi.fn<() => Promise<void>>(),
    closeDatabase: vi.fn<() => Promise<void>>(),
    checkJobsDatabase: vi.fn<() => Promise<void>>(),
    purgeAppTables: vi.fn<(withJob: WithJob, signal?: AbortSignal) => Promise<unknown>>(),
    createAuth: vi.fn<(config: CreateAuthConfig) => Auth>(() => auth),
    createMailer: vi.fn<(smtpUrl: string, from: string) => SendMail>(() => () => Promise.resolve()),
    startServer: vi.fn<(app: unknown, options: ServeOptions) => Promise<RunningServer>>(),
  };
}

function config(staySignedIn: boolean): ServerConfig<object, RoleOf<typeof roles>> {
  return {
    appName: 'Testapp',
    sessionIdleSeconds: 1800,
    staySignedIn,
    devLogin: {
      roles,
      seedAccounts: {
        user: { email: 'user@stay.test', name: 'User' },
        admin: { email: 'admin@stay.test', name: 'Admin' },
        planner: { email: 'planner@stay.test', name: 'Planner' },
      },
    },
    account: { paths: defineAccountPaths({}), mailTexts: {} },
    createServices: () => ({}),
    buildApp: (deps) => createApp<object>({ ...deps, roles }),
  };
}

describe('the switch in composeServer', () => {
  test.each([true, false])('stay-signed-in/AC-39: composeServer passes staySignedIn: %s to createAuth', (stays) => {
    const parts = fakeParts();

    composeServer(config(stays), ENV, parts);

    expect(parts.createAuth.mock.calls[0]?.[0]).toMatchObject({ staySignedIn: stays });
  });
});
