import { betterAuth } from 'better-auth';
import pg from 'pg';
import { afterAll, afterEach, describe, expect, test } from 'vitest';
import { createInvitationMail } from '../../src/core/api/account/invitation-mail.ts';
import { createInviteePool } from '../../src/core/api/auth/auth.ts';
import { createAuth } from '../../src/core/api/auth/index.ts';
import { type AuthConfig, createAuthOptions } from '../../src/core/api/auth/options.ts';
import { createSmtpMailer } from '../../src/core/api/mail/smtp.ts';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { APP_ORIGIN, inviteAndSend, latestMailTo, required, tokenFrom } from './harness.ts';
import { accountMailTexts, accountPaths } from '../../src/shared/account.ts';
import { APP_NAME } from '../../src/shared/app.ts';

// CHANGED (accounts/AC-28): hold the real guard queries until all three auth connections are in use.
// A fourth request can join only once one transaction completes. The independent pool must make progress
// while every auth connection is occupied. The locked-row case exercises createAuth's production wiring.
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
const sendMail = createSmtpMailer(required('SMTP_URL'), 'no-reply@template.test', { requireTls: false });
const invitationMail = createInvitationMail({ appName: APP_NAME, texts: accountMailTexts });
// No passwordHashing override: production scrypt, as in production.
const authConfig: AuthConfig = {
  origin,
  secret: required('AUTH_SECRET'),
  clientIpHeader,
  paths: accountPaths,
  sendInvitation: (invitation) => sendMail(invitationMail(invitation)),
  // This test is about the invitee guard, not about completed sign-ins, so the policy does not matter.
  loginRequiresMfa: () => Promise.resolve(false),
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

const acceptPool = new pg.Pool({
  connectionString: required('AUTH_DATABASE_URL'),
  max: POOL_SIZE,
  connectionTimeoutMillis: POOL_CONNECT_TIMEOUT_MS,
  keepAlive: true,
  keepAliveInitialDelayMillis: 10_000,
  application_name: 'auth-guard-pool-test',
});

function createInstrumentedPool(): pg.Pool {
  const pool = createInviteePool(required('AUTH_DATABASE_URL'));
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

const guardPool = createInstrumentedPool();
const acceptAuth = betterAuth(createAuthOptions(authConfig, acceptPool, guardPool));

afterAll(async () => {
  barrier.disarm();
  const context = await auth.$context;
  await Promise.allSettled(createdUserIds.map((userId) => context.internalAdapter.deleteUser(userId)));
  await Promise.all([acceptPool.end(), guardPool.end()]);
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
  readonly body?: unknown;
}

async function accept(token: string, ipSuffix: number, server = acceptAuth): Promise<Outcome> {
  const started = Date.now();
  const headers = new Headers({ 'content-type': 'application/json', origin, 'sec-fetch-site': 'same-origin' });
  headers.set(clientIpHeader, `10.77.${String(Date.now() % 250)}.${String(ipSuffix)}`);
  try {
    const response = await server.handler(
      new Request(`${origin}/api/auth/reset-password`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ token, newPassword: PASSWORD }),
      }),
    );
    return { status: response.status, body: await response.json(), ms: Date.now() - started };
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
  expect(barrier.open).toBe(true);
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

  // CHANGED (accounts/AC-28): the former starvation reproduction must now pass.
  test(
    'accounts/AC-28: pool size simultaneous acceptances all finish within the bound (no starvation)',
    async () => {
      await expectAllAccepted(POOL_SIZE);
    },
    TEST_TIMEOUT_MS,
  );

  // CHANGED (accounts/AC-28): the former starvation reproduction must now pass.
  test(
    'accounts/AC-28: pool size + 1 simultaneous acceptances all finish within the bound (no starvation)',
    async () => {
      await expectAllAccepted(POOL_SIZE + 1);
    },
    TEST_TIMEOUT_MS,
  );

  test.each([
    ['statement_timeout', '12000'],
    ['lock_timeout', '500'],
  ] as const)(
    'accounts/AC-28: waiting for a locked user with %s=%s returns AUTH_BUSY and the invitation can be retried',
    async (key, value) => {
      const { token, userId } = await invite();
      const url = new URL(required('AUTH_DATABASE_URL'));
      url.searchParams.set(key, value);
      const server = createAuth({ ...authConfig, databaseUrl: url.href });
      try {
        const lock = await acceptPool.connect();
        try {
          await lock.query('begin');
          const result = await lock.query('select id from better_auth."user" where id = $1 for update', [userId]);
          expect(result.rowCount).toBe(1);
          const busy = await accept(token, 5, server);
          expect(busy).toMatchObject({ status: 503, body: { code: 'AUTH_BUSY' } });
          expect(busy.ms).toBeLessThan(BOUND_MS);
        } finally {
          lock.release(true);
        }
        expect((await accept(token, 6, server)).status).toBe(200);
      } finally {
        await server.closePool();
      }
    },
    TEST_TIMEOUT_MS,
  );

  test(
    'accounts/AC-28: an exhausted guard pool returns AUTH_BUSY and the invitation can be retried',
    async () => {
      const { token } = await invite();
      const first = await guardPool.connect();
      try {
        const second = await guardPool.connect();
        try {
          const busy = await accept(token, 7);
          expect(busy).toMatchObject({ status: 503, body: { code: 'AUTH_BUSY' } });
          expect(busy.ms).toBeLessThan(BOUND_MS);
        } finally {
          second.release();
        }
      } finally {
        first.release();
      }
      expect((await accept(token, 8)).status).toBe(200);
    },
    TEST_TIMEOUT_MS,
  );
});
