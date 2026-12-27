import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { defineAccountPaths } from '../../shared/account/paths.ts';
import { baseRoles } from '../../shared/roles.ts';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import type { Auth } from '../auth/index.ts';
import type { Env } from '../env.ts';
import { createApp } from '../http/create-app.ts';
import type { JobDefinition } from '../jobs/index.ts';
import { composeServer, type ServerParts } from './compose.ts';

// create-server/OV-2: close both pools if startup fails after composition.
const env: Env = {
  appEnv: 'test',
  appOrigin: 'https://app.example.test',
  apiHost: '127.0.0.1',
  apiPort: 8787,
  shutdownTimeoutMs: 1000,
  databaseUrl: 'postgres://api@db.example.test/app',
  authDatabaseUrl: 'postgres://auth@db.example.test/app',
  jobsDatabaseUrl: 'postgres://jobs@db.example.test/app',
  authBaseUrl: 'https://auth.example.test',
  authSecret: 'auth-secret-for-this-test-0123456789',
  smtpUrl: 'smtp://mail.example.test:2525',
  clientIpHeader: 'x-forwarded-for',
  webDir: undefined,
};

function harness() {
  const closePool = vi.fn<Auth['closePool']>().mockResolvedValue(undefined);
  const purgeExpired = vi.fn<Auth['purgeExpired']>().mockResolvedValue({ session: 0, verification: 0, rateLimit: 0 });
  const auth = unsafeCast<Auth>({ closePool, purgeExpired }, 'test only closes the auth pool and observes job startup');
  const parts = {
    withUser: vi.fn<ServerParts['withUser']>(),
    withJob: vi.fn<ServerParts['withJob']>(),
    pingDatabase: vi.fn<ServerParts['pingDatabase']>().mockResolvedValue(undefined),
    purgeAppTables: vi.fn<ServerParts['purgeAppTables']>().mockResolvedValue(undefined),
    checkJobsDatabase: vi.fn<ServerParts['checkJobsDatabase']>().mockResolvedValue(undefined),
    closeDatabase: vi.fn<ServerParts['closeDatabase']>().mockResolvedValue(undefined),
    createAuth: () => auth,
    createMailer: () => () => Promise.resolve(),
    startServer: vi.fn<ServerParts['startServer']>().mockResolvedValue({ port: 0, stop: () => Promise.resolve() }),
  } satisfies ServerParts;
  const runAppJob = vi.fn<JobDefinition['run']>().mockResolvedValue(undefined);
  const server = composeServer(
    {
      appName: 'Test app',
      sessionIdleSeconds: 43_200,
      staySignedIn: false,
      devLogin: {
        roles: baseRoles,
        seedAccounts: {
          user: { email: 'user@example.test', name: 'User' },
          admin: { email: 'admin@example.test', name: 'Admin' },
        },
      },
      account: { paths: defineAccountPaths({}), mailTexts: {} },
      createServices: () => undefined,
      buildApp: (deps) => createApp({ ...deps, roles: baseRoles }),
      jobs: [{ name: 'app.fixture', key: 100, intervalSeconds: 30, run: runAppJob }],
    },
    env,
    parts,
  );
  return { server, parts, closePool, purgeExpired, runAppJob };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test('a failed jobs database check closes both pools and keeps the scrubbed error', async () => {
  const { server, parts, closePool, purgeExpired, runAppJob } = harness();
  const connectionError = new Error('connection refused at db.example.test:5432');
  parts.checkJobsDatabase.mockRejectedValueOnce(connectionError);

  const failure = server.start();
  await expect(failure).rejects.toThrow(/^startup check: no connection as app_jobs \(Error\)/);
  await expect(failure).rejects.not.toThrow(connectionError.message);
  await vi.advanceTimersByTimeAsync(0);

  expect(parts.startServer).not.toHaveBeenCalled();
  expect(purgeExpired).not.toHaveBeenCalled();
  expect(parts.purgeAppTables).not.toHaveBeenCalled();
  expect(runAppJob).not.toHaveBeenCalled();
  expect(parts.closeDatabase).toHaveBeenCalledOnce();
  expect(closePool).toHaveBeenCalledOnce();
});

test('a failed listener bind closes both pools and keeps the original error', async () => {
  const { server, parts, closePool, purgeExpired, runAppJob } = harness();
  const bindError = new Error('address already in use');
  parts.startServer.mockRejectedValueOnce(bindError);

  await expect(server.start()).rejects.toBe(bindError);
  await vi.advanceTimersByTimeAsync(0);

  expect(parts.checkJobsDatabase).toHaveBeenCalledOnce();
  expect(parts.startServer).toHaveBeenCalledOnce();
  expect(purgeExpired).not.toHaveBeenCalled();
  expect(parts.purgeAppTables).not.toHaveBeenCalled();
  expect(runAppJob).not.toHaveBeenCalled();
  expect(parts.closeDatabase).toHaveBeenCalledOnce();
  expect(closePool).toHaveBeenCalledOnce();
});

test.each([
  {
    failing: 'closeDatabase',
    pending: 'closePool',
    label: 'startup: closing database pools failed',
    fail: () => {
      throw new Error('application pool cleanup threw');
    },
  },
  {
    failing: 'closePool',
    pending: 'closeDatabase',
    label: 'startup: closing auth pool failed',
    fail: () => Promise.reject(new Error('auth pool cleanup rejected')),
  },
] as const)(
  'waits for $pending when $failing fails and keeps the listener error',
  async ({ failing, pending, label, fail }) => {
    const { server, parts, closePool } = harness();
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const closures = { closeDatabase: parts.closeDatabase, closePool };
    const bindError = new Error('address already in use');
    const pendingClose = Promise.withResolvers<undefined>();
    parts.startServer.mockRejectedValueOnce(bindError);
    closures[failing].mockImplementationOnce(fail);
    closures[pending].mockReturnValueOnce(pendingClose.promise);

    const onRejected = vi.fn<(error: unknown) => void>();
    const failure = server.start().catch(onRejected);
    await vi.advanceTimersByTimeAsync(0);
    const rejectionsBeforeClose = onRejected.mock.calls.length;
    const attemptsBeforeClose = [parts.closeDatabase.mock.calls.length, closePool.mock.calls.length];
    pendingClose.resolve(undefined);
    await failure;

    expect(attemptsBeforeClose).toStrictEqual([1, 1]);
    expect(rejectionsBeforeClose).toBe(0);
    expect(onRejected.mock.calls[0]?.[0]).toBe(bindError);
    expect(parts.closeDatabase).toHaveBeenCalledOnce();
    expect(closePool).toHaveBeenCalledOnce();
    expect(log.mock.calls).toStrictEqual([['unexpected error', { errorClass: 'Error', label }]]);
  },
);
