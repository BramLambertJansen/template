import { describe, expect, test, vi } from 'vitest';
import { defineRoles, type RoleOf } from '../../shared/roles.ts';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import type { Auth, CreateAuthConfig, Invitation } from '../auth/index.ts';
import type { WithJob, WithUser } from '../db/types.ts';
import type { Env } from '../env.ts';
import { createApp } from '../http/create-app.ts';
import type { RunningServer, ServeOptions } from '../http/serve.ts';
import type { Mail, SendMail } from '../mail/smtp.ts';
import { composeServer, type ServerConfig } from './compose.ts';

// Spec idle-sign-out: composeServer checks the idle time of the app and passes it to createAuth. Faked parts, as in
// compose.test.ts: no database, no port.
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

function config(sessionIdleSeconds: number): ServerConfig<object, RoleOf<typeof roles>> {
  return {
    appName: 'Testapp',
    sessionIdleSeconds,
    devLogin: {
      roles,
      seedAccounts: {
        user: { email: 'user@idle.test', name: 'User' },
        admin: { email: 'admin@idle.test', name: 'Admin' },
        planner: { email: 'planner@idle.test', name: 'Planner' },
      },
    },
    invitationMail: (invitation: Invitation): Mail => ({ to: invitation.email, subject: 's', text: invitation.url }),
    loginRequiresMfa: () => () => Promise.resolve(false),
    createServices: () => ({}),
    buildApp: (deps) => createApp<object>({ ...deps, roles }),
  };
}

describe('the idle time in composeServer', () => {
  test.each([299, 43_201])(
    'idle-sign-out/AC-4: with sessionIdleSeconds %i composeServer throws the message and createAuth was not called',
    (seconds) => {
      const parts = fakeParts();

      expect(() => composeServer(config(seconds), ENV, parts)).toThrow(
        /^sessionIdleSeconds must be a whole number from 300 to 43200$/,
      );
      expect(parts.createAuth).not.toHaveBeenCalled();
    },
  );

  test('idle-sign-out/AC-5: with 1800 composeServer passes sessionIdleSeconds: 1800 to createAuth', () => {
    const parts = fakeParts();

    composeServer(config(1800), ENV, parts);

    expect(parts.createAuth.mock.calls[0]?.[0]).toMatchObject({ sessionIdleSeconds: 1800 });
  });
});
