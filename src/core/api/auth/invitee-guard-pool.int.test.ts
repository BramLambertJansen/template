import { afterAll, afterEach, describe, expect, test } from 'vitest';
import { env } from '../env.ts';
import { createAuth, inviteUser, sendCoreMail } from './index.ts';

// Reproduction of issue #1348 (red test, no fix): createInviteeGuard (revoke-invitation.ts) runs database.query on the same
// pool while Better Auth's transaction already holds one connection (databaseHooks.account.create.before, options.ts).
// With N simultaneous acceptances on a pool of N connections every request holds one connection and waits for a second.
// Postgres sees no cycle; the requests only fail when the acquire timeout (10 s, auth.ts) expires.
//
// Faithful to production: createAuth with the real pool (AUTH_POOL_SIZE = 3, connectionTimeoutMillis 10_000), real Better
// Auth, real auth_service role, real Postgres (R-TEST-01, `pnpm test:db`). Accepting an invitation = setting the password
// through the reset-password link (ADR 0043). The invitation link is captured from sendInvitation (no SMTP needed).
const POOL_SIZE = 3;
// Well below the 10 s acquire timeout: a healthy acceptance takes tens of milliseconds.
const BOUND_MS = 4000;
const TEST_TIMEOUT_MS = 30_000;
const PASSWORD = 'ab-'.repeat(6);
const settings = env();
const origin = settings.appOrigin;
const clientIpHeader = settings.clientIpHeader ?? 'x-test-client-ip';
const links = new Map<string, string>();
const auth = createAuth({
  origin,
  secret: settings.authSecret,
  databaseUrl: settings.authDatabaseUrl,
  clientIpHeader,
  sendInvitation: (invitation) => {
    links.set(invitation.email, invitation.url);
    return Promise.resolve();
  },
});
const createdUserIds: string[] = [];
let sequence = 0;

afterAll(async () => {
  const context = await auth.$context;
  await Promise.allSettled(createdUserIds.map((userId) => context.internalAdapter.deleteUser(userId)));
  await auth.closePool();
}, TEST_TIMEOUT_MS);

async function invite(): Promise<{ userId: string; token: string }> {
  sequence += 1;
  const email = `guard-pool-${String(Date.now())}-${String(sequence)}@template.test`;
  const { userId } = await inviteUser(auth, { name: 'Guard Pool', email });
  createdUserIds.push(userId);
  await sendCoreMail(auth, { kind: 'core.invitation', userId });
  const token = new URL(links.get(email) ?? '').searchParams.get('token');
  if (token === null) throw new Error('no token in the invitation link');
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
    const response = await auth.handler(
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

  test(
    'invitee-guard-pool/AC-1: pool size simultaneous acceptances all finish within the bound (no starvation)',
    async () => {
      await expectAllAccepted(POOL_SIZE);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    'invitee-guard-pool/AC-2: pool size + 1 simultaneous acceptances all finish within the bound (no starvation)',
    async () => {
      await expectAllAccepted(POOL_SIZE + 1);
    },
    TEST_TIMEOUT_MS,
  );
});
