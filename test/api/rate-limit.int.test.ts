import { sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { routes } from '../../src/api/app.ts';
import { defineRoute } from '../../src/api/kit.ts';
import { createServices, type AppServices } from '../../src/api/services.ts';
import { authGateway, type AuthGateway } from '../../src/core/api/auth/index.ts';
import { createPool, createWithUser } from '../../src/core/api/db/testing.ts';
import { createApp } from '../../src/core/api/http/create-app.ts';
import { UserId } from '../../src/core/shared/ids.ts';
import { defineContract } from '../../src/shared/contracts/kit.ts';
import { errors } from '../../src/shared/errors.ts';
import {
  APP_ORIGIN,
  Browser,
  createTestApp,
  inviteAndSend,
  latestMailTo,
  required,
  tokenFrom,
  uniqueEmail,
} from '../auth/harness.ts';

// Rate limit of app routes (spec rate-limit, AC-1 to AC-5) through the whole pipeline: real sessions from Better Auth,
// the real withUser (own transaction for the count, then that of the route) and the real database. The limit is
// lowered via the parameter of createApp (not via env); the window (60 s) is that of core. Runs via `pnpm test:db`.
const LIMITS = { lezen: 3, schrijven: 2, duur: 2 } as const;
const PASSWORD = 'rl-'.repeat(6);

// Two routes only for this test, made like every app route (defineContract + defineRoute from the app).
const writeRoute = defineRoute(
  defineContract({
    method: 'POST',
    path: '/test/rate-limit',
    input: z.object({ fout: z.boolean().optional() }).strict(),
    output: z.null(),
    permission: 'me:read',
  }),
  ({ input }) => {
    if (input.fout === true) throw new Error('rate-limit-test: error in the handler');
    return null;
  },
);
const readOnlyRoute = defineRoute(
  defineContract({
    method: 'GET',
    path: '/test/read-only',
    input: z.object({}).strict(),
    output: z.object({ readOnly: z.string() }).strict(),
    permission: 'me:read',
  }),
  async ({ tx }) => {
    const { rows } = await tx.execute<{ read_only: string }>(
      sql`select current_setting('transaction_read_only') as read_only`,
    );
    return { readOnly: rows[0]?.read_only ?? '' };
  },
);

const { auth, pool, withUser } = createTestApp();
const services = createServices(auth);
const app = createApp<AppServices>({
  appOrigin: APP_ORIGIN,
  auth: authGateway(auth),
  withUser,
  services,
  routes: [...routes, writeRoute, readOnlyRoute],
  errors,
  rateLimits: LIMITS,
});
const migrator = new pg.Pool({ connectionString: required('MIGRATOR_DATABASE_URL'), max: 1 });
afterAll(async () => {
  await Promise.all([pool.end(), migrator.end()]);
});

async function signedIn(role: 'user' | 'admin'): Promise<{ browser: Browser; userId: UserId }> {
  const email = uniqueEmail(`rate-limit-${role}`);
  const { userId } = await inviteAndSend(auth, { name: 'Counter', email });
  await migrator.query('select app.assign_role($1, $2)', [userId, role]);
  const token = tokenFrom((await latestMailTo(email)).text);
  const browser = new Browser(app);
  await browser.post('/api/auth/reset-password', { token, newPassword: PASSWORD });
  await browser.post('/api/auth/sign-in/email', { email, password: PASSWORD });
  return { browser, userId: UserId.parse(userId) };
}

const errorBody = z.object({ code: z.string(), requestId: z.string().min(1) }).strict();

async function outcome(response: Response): Promise<[number, string]> {
  const body: unknown = await response.json();
  return [response.status, response.ok ? 'ok' : errorBody.parse(body).code];
}

// A POST with a raw body (invalid JSON), with the cookies and CSRF headers of the browser.
function rawPost(browser: Browser, path: string, text: string): Promise<Response> {
  const cookie = [...browser.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
  return app.fetch(
    new Request(`${APP_ORIGIN}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', origin: APP_ORIGIN, cookie },
      body: text,
    }),
  );
}

async function hits(key: string): Promise<number | undefined> {
  const { rows } = await migrator.query<{ hits: number }>('select hits from app.rate_limits where key = $1', [key]);
  return rows[0]?.hits;
}

describe('rate limit (spec rate-limit)', () => {
  test('AC-1: after the write maximum the next POST gives 429 with { code, requestId } and Retry-After 1–60', async () => {
    const { browser } = await signedIn('user');
    for (let i = 0; i < LIMITS.schrijven; i += 1) {
      expect(await outcome(await browser.post('/api/test/rate-limit'))).toStrictEqual([200, 'ok']);
    }

    const blocked = await browser.post('/api/test/rate-limit');
    expect(await outcome(blocked)).toStrictEqual([429, 'RATE_LIMITED']);
    const retryAfter = blocked.headers.get('retry-after') ?? '';
    expect(retryAfter).toMatch(/^\d+$/);
    expect(Number(retryAfter)).toBeGreaterThanOrEqual(1);
    expect(Number(retryAfter)).toBeLessThanOrEqual(60);
  });

  test('rate-limit/AC-2: a blocked user does not block another user', async () => {
    const [first, second] = await Promise.all([signedIn('user'), signedIn('user')]);
    for (let i = 0; i <= LIMITS.schrijven; i += 1) await first.browser.post('/api/test/rate-limit');
    expect(await outcome(await first.browser.post('/api/test/rate-limit'))).toStrictEqual([429, 'RATE_LIMITED']);

    expect(await outcome(await second.browser.post('/api/test/rate-limit'))).toStrictEqual([200, 'ok']);
  });

  test('rate-limit/AC-3: after the window a request succeeds again and the count starts at 1', async () => {
    const { browser, userId } = await signedIn('user');
    for (let i = 0; i <= LIMITS.schrijven; i += 1) await browser.post('/api/test/rate-limit');
    expect(await outcome(await browser.post('/api/test/rate-limit'))).toStrictEqual([429, 'RATE_LIMITED']);

    // Let the window expire without waiting 60 s (the database decides the time, not the API).
    await migrator.query(
      "update app.rate_limits set window_start = window_start - interval '60 seconds' where key = $1",
      [`schrijven:${userId}`],
    );
    expect(await outcome(await browser.post('/api/test/rate-limit'))).toStrictEqual([200, 'ok']);
    expect(await hits(`schrijven:${userId}`)).toBe(1);
  });

  test.each([
    ['VALIDATION by zod', { onbekend: 1 }, [400, 'VALIDATION']],
    ['VALIDATION by invalid JSON', '{broken', [400, 'VALIDATION']],
    ['an error in the handler', { fout: true }, [500, 'INTERNAL_ERROR']],
  ] as const)('AC-4: %s counts', async (_, body, expected) => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { browser, userId } = await signedIn('user');
    const send = () =>
      typeof body === 'string'
        ? rawPost(browser, '/api/test/rate-limit', body)
        : browser.post('/api/test/rate-limit', body);
    for (let i = 0; i < LIMITS.schrijven; i += 1) expect(await outcome(await send())).toStrictEqual(expected);

    expect(await hits(`schrijven:${userId}`)).toBe(LIMITS.schrijven);
    expect(await outcome(await browser.post('/api/test/rate-limit'))).toStrictEqual([429, 'RATE_LIMITED']);
    error.mockRestore();
  });

  test('AC-4 and forbidden role: a user on /api/accounts gets FORBIDDEN, then RATE_LIMITED (read)', async () => {
    const { browser } = await signedIn('user');
    for (let i = 0; i < LIMITS.lezen; i += 1) {
      expect(await outcome(await browser.get('/api/accounts'))).toStrictEqual([403, 'FORBIDDEN']);
    }
    expect(await outcome(await browser.get('/api/accounts'))).toStrictEqual([429, 'RATE_LIMITED']);
  });

  test('forbidden role on an expensive route: a user on inviting gets FORBIDDEN, then RATE_LIMITED (expensive)', async () => {
    const { browser } = await signedIn('user');
    const invite = () => browser.post('/api/accounts/invite', { name: 'X', email: uniqueEmail('never'), role: 'user' });
    for (let i = 0; i < LIMITS.duur; i += 1) expect(await outcome(await invite())).toStrictEqual([403, 'FORBIDDEN']);
    expect(await outcome(await invite())).toStrictEqual([429, 'RATE_LIMITED']);
    // Another category has its own counter.
    expect(await outcome(await browser.post('/api/test/rate-limit'))).toStrictEqual([200, 'ok']);
  });

  test('rate-limit/AC-5: a GET runs read only and gets RATE_LIMITED after the read limit', async () => {
    const { browser } = await signedIn('user');
    for (let i = 0; i < LIMITS.lezen; i += 1) {
      const response = await browser.get('/api/test/read-only');
      expect(response.status).toBe(200);
      expect(await response.json()).toStrictEqual({ readOnly: 'on' });
    }
    expect(await outcome(await browser.get('/api/test/read-only'))).toStrictEqual([429, 'RATE_LIMITED']);
    // lezen is one counter per user, across all GET routes.
    expect(await outcome(await browser.get('/api/me'))).toStrictEqual([429, 'RATE_LIMITED']);
  });

  test('race test: of two simultaneous requests for the last free slot exactly one succeeds', async () => {
    const { browser } = await signedIn('user');
    for (let i = 0; i < LIMITS.schrijven - 1; i += 1) await browser.post('/api/test/rate-limit');

    const both = await Promise.all([browser.post('/api/test/rate-limit'), browser.post('/api/test/rate-limit')]);
    const results = await Promise.all(both.map(outcome));
    expect(results.toSorted((a, b) => a[0] - b[0])).toStrictEqual([
      [200, 'ok'],
      [429, 'RATE_LIMITED'],
    ]);
  });
});

test('database unreachable during the count: INTERNAL_ERROR, never let through without a count (fail closed)', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  // The real URL with a port where nothing listens: connecting fails right away.
  const unreachable = new URL(required('DATABASE_URL'));
  unreachable.port = '1';
  const deadPool = createPool(unreachable.toString());
  let handled = false;
  const counted = defineRoute(
    defineContract({
      method: 'POST',
      path: '/test/fail-closed',
      input: z.object({}).strict(),
      output: z.null(),
      permission: 'me:read',
    }),
    () => {
      handled = true;
      return null;
    },
  );
  const session = {
    userId: UserId.parse('u-fail-closed'),
    sessionId: 'session-x',
    sessionStrength: 'password',
    name: 'X',
    email: 'x@test.local',
  } as const;
  const gateway: AuthGateway = {
    handler: () => Promise.resolve(new Response(null, { status: 404 })),
    getSession: () => Promise.resolve({ session, setCookie: [] }),
  };
  const deadApp = createApp<AppServices>({
    appOrigin: APP_ORIGIN,
    auth: gateway,
    withUser: createWithUser(deadPool),
    services,
    routes: [counted],
    errors,
  });

  const response = await new Browser(deadApp).post('/api/test/fail-closed');
  expect(await outcome(response)).toStrictEqual([500, 'INTERNAL_ERROR']);
  expect(handled).toBe(false);
  await deadPool.end();
  error.mockRestore();
});
