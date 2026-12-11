import { betterAuth } from 'better-auth';
import pg from 'pg';
import { afterAll, afterEach, describe, expect, test } from 'vitest';
import { invitationMail } from '../../src/api/mail/invitation.ts';
import { createAuth } from '../../src/core/api/auth/index.ts';
import { type AuthConfig, createAuthOptions } from '../../src/core/api/auth/options.ts';
import { createSmtpMailer } from '../../src/core/api/mail/smtp.ts';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { APP_ORIGIN, inviteAndSend, latestMailTo, required, tokenFrom } from './harness.ts';

// Reproduction of issue #1348 (red test, no fix): createInviteeGuard (revoke-invitation.ts) runs database.query on the same
// pool while Better Auth's transaction already holds one connection (databaseHooks.account.create.before, options.ts).
// With N simultaneous acceptances on a pool of N connections every request holds one connection and waits for a second.
// Postgres sees no cycle; the requests only fail when the acquire timeout (10 s, auth.ts) expires.
//
// Faithful to production: createAuth with the real pool (AUTH_POOL_SIZE = 3, connectionTimeoutMillis 10_000), real Better
// Auth, real auth_service role, real Postgres (R-TEST-01, `pnpm test:db`). Accepting an invitation = setting the password
// through the reset-password link (ADR 0043). The invitation is delivered over real SMTP to Mailpit and the token is read
// from the delivered mail, like the other auth integration tests (test/auth/harness.ts).
//
// Deterministic: the invitations are made with createAuth (own pool). The acceptances go through a second Better Auth
// instance built from the same createAuthOptions on an instrumented pool (same options as createAuth) whose query() makes
// every guard call (`for key share`) wait at a barrier until min(N, POOL_SIZE) guard calls have arrived. A guard only runs
// inside Better Auth's transaction, so at that moment that many transactions each hold a pool connection; releasing the
// barrier makes every guard ask for a second connection while the pool is exhausted (N = 3 and N = 4 starve, N = 2 keeps one
// connection free). For N = 4 only 3 transactions can ever hold a connection, so the barrier is sized at the pool size and
// the 4th guard (which arrives later, if at all) finds the barrier already open.
const POOL_SIZE = 3;
const POOL_CONNECT_TIMEOUT_MS = 10_000;
// Safety net, shorter than the test timeout: a wrong barrier size fails the test instead of hanging it.
const BARRIER_TIMEOUT_MS = 15_000;
// Well below the 10 s acquire timeout: a healthy acceptance takes tens of milliseconds.
const BOUND_MS = 4000;
const TEST_TIMEOUT_MS = 30_000;
const PASSWORD = 'ab-'.repeat(6);
const origin = APP_ORIGIN;
const clientIpHeader = required('CLIENT_IP_HEADER');
const sendMail = createSmtpMailer(required('SMTP_URL'), 'no-reply@template.test');
// No passwordHashing override: production scrypt, as in production.
const authConfig: AuthConfig = {
  origin,
  secret: required('AUTH_SECRET'),
  clientIpHeader,
  sendInvitation: (invitation) => sendMail(invitationMail(invitation)),
};
const auth = createAuth({ ...authConfig, databaseUrl: required('AUTH_DATABASE_URL') });
const createdUserIds: string[] = [];
let sequence = 0;

// Holds guard calls until `expected` of them are waiting, then releases all at once; afterwards (open) it lets calls through.
const barrier = {
  expected: 0,
  open: true,
  waiters: new Array<() => void>(),
  arm(expected: number): void {
    this.expected = expected;
    this.open = false;
    this.waiters = [];
  },
  disarm(): void {
    this.open = true;
    this.waiters.splice(0).forEach((release) => {
      release();
    });
  },
  arrive(): Promise<void> {
    if (this.open) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(
          new Error(`guard barrier: only ${String(this.waiters.length)} of ${String(this.expected)} guards arrived`),
        );
      }, BARRIER_TIMEOUT_MS);
      this.waiters.push(() => {
        clearTimeout(timer);
        resolve();
      });
      if (this.waiters.length >= this.expected) this.disarm();
    });
  },
};

// Connections that Postgres ended while a starved transaction was idle; kept only so a failure can be diagnosed.
const killedConnections: Error[] = [];
function swallowKilledConnection(error: Error): void {
  killedConnections.push(error);
}

// Same pool options as createAuth (src/core/api/auth/auth.ts); only query() is wrapped, the query itself is the real one.
function createInstrumentedPool(): pg.Pool {
  const pool = new pg.Pool({
    connectionString: required('AUTH_DATABASE_URL'),
    max: POOL_SIZE,
    connectionTimeoutMillis: POOL_CONNECT_TIMEOUT_MS,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10_000,
    application_name: 'auth-guard-pool-test',
  });
  // The starved transactions sit idle in a transaction until Postgres ends them (idle-in-transaction timeout, 25P03), which
  // is part of the damage this test reproduces. A connection killed that way emits 'error' on its client (checked out) or on
  // the pool (idle); without a listener pg raises an uncaught exception that fails the whole run. createAuth registers the
  // pool listener too (auth.ts); the per-client one is needed because the killed connections are checked out.
  pool.on('error', swallowKilledConnection);
  pool.on('connect', (client) => {
    client.on('error', swallowKilledConnection);
  });
  const original = unsafeCast<(...args: unknown[]) => Promise<unknown>>(
    Reflect.get(pool, 'query'),
    'pg.Pool.query is overloaded; the wrapper forwards its arguments untouched',
  );
  const instrumented = async (...args: unknown[]): Promise<unknown> => {
    const [text] = args;
    if (typeof text === 'string' && text.includes('for key share')) await barrier.arrive();
    return original.apply(pool, args);
  };
  Reflect.set(pool, 'query', instrumented);
  return pool;
}

const acceptPool = createInstrumentedPool();
const acceptAuth = betterAuth(createAuthOptions(authConfig, acceptPool));

afterAll(async () => {
  barrier.disarm();
  const context = await auth.$context;
  await Promise.allSettled(createdUserIds.map((userId) => context.internalAdapter.deleteUser(userId)));
  await acceptPool.end();
  await auth.closePool();
}, TEST_TIMEOUT_MS);

async function invite(): Promise<{ userId: string; token: string }> {
  sequence += 1;
  const email = `guard-pool-${String(Date.now())}-${String(sequence)}@template.test`;
  const { userId } = await inviteAndSend(auth, { name: 'Guard Pool', email });
  createdUserIds.push(userId);
  const token = tokenFrom((await latestMailTo(email)).text);
  return { userId, token };
}

interface Outcome {
  readonly status: number | 'error';
  readonly ms: number;
}

async function accept(token: string, ipSuffix: number): Promise<Outcome> {
  const started = Date.now();
  const headers = new Headers({ 'content-type': 'application/json', origin, 'sec-fetch-site': 'same-origin' });
  headers.set(clientIpHeader, `10.77.${String(Date.now() % 250)}.${String(ipSuffix)}`);
  try {
    const response = await acceptAuth.handler(
      new Request(`${origin}/api/auth/reset-password`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ token, newPassword: PASSWORD }),
      }),
    );
    return { status: response.status, ms: Date.now() - started };
  } catch {
    return { status: 'error', ms: Date.now() - started };
  }
}

// All acceptances at once; each outcome is cut off at BOUND_MS, so a starved pool fails the assertion instead of
// hanging the suite (the stuck requests end on their own at the 10 s acquire timeout, before closePool in afterAll).
async function acceptSimultaneously(count: number): Promise<Outcome[]> {
  const invited = await Promise.all(Array.from({ length: count }, () => invite()));
  const timedOut = (): Promise<Outcome> =>
    new Promise((resolve) => {
      setTimeout(() => {
        resolve({ status: 'error', ms: BOUND_MS });
      }, BOUND_MS);
    });
  barrier.arm(Math.min(count, POOL_SIZE));
  return Promise.all(
    invited.map(({ token }, index) => {
      const request = accept(token, index + 1);
      started.push(request);
      return Promise.race([request, timedOut()]);
    }),
  );
}

// Requests cut off at BOUND_MS keep holding pool connections until the 10 s acquire timeout; awaiting them after each
// test keeps one failing test from starving the next.
const started: Promise<Outcome>[] = [];
afterEach(async () => {
  barrier.disarm();
  await Promise.allSettled(started.splice(0));
});

async function expectAllAccepted(count: number): Promise<void> {
  const outcomes = await acceptSimultaneously(count);
  expect(outcomes.map((outcome) => outcome.status)).toStrictEqual(Array.from({ length: count }, () => 200));
  expect(Math.max(...outcomes.map((outcome) => outcome.ms))).toBeLessThan(BOUND_MS);
}

describe('invitee guard and the auth pool (issue 1348)', () => {
  test(
    'invitee-guard-pool/control: pool size - 1 simultaneous acceptances all finish within the bound',
    async () => {
      await expectAllAccepted(POOL_SIZE - 1);
    },
    TEST_TIMEOUT_MS,
  );

  // AC-1 and AC-2 are expected to fail until the fix for issue 1348 lands; the build PR turns test.fails back into test.
  test.fails(
    'invitee-guard-pool/AC-1: pool size simultaneous acceptances all finish within the bound (no starvation)',
    async () => {
      await expectAllAccepted(POOL_SIZE);
    },
    TEST_TIMEOUT_MS,
  );

  test.fails(
    'invitee-guard-pool/AC-2: pool size + 1 simultaneous acceptances all finish within the bound (no starvation)',
    async () => {
      await expectAllAccepted(POOL_SIZE + 1);
    },
    TEST_TIMEOUT_MS,
  );
});
