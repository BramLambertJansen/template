import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { routes } from '../../src/api/app.ts';
import { createServices, type AppServices } from '../../src/api/services.ts';
import { authGateway } from '../../src/core/api/auth/index.ts';
import { createApp } from '../../src/core/api/http/create-app.ts';
import { UserId } from '../../src/core/shared/ids.ts';
import { errors } from '../../src/shared/errors.ts';
import { Browser, APP_ORIGIN } from '../auth/harness.ts';
import { createSecurityFixtures } from '../security/fixtures.ts';

// Error order of PATCH and DELETE /api/customers/:id (spec customers, AC-15; docs/gouden-pad.md, "Padparameters en
// foutvolgorde"): session -> rate limit -> contract validation of body and :id -> missing role -> permission -> MFA ->
// handler (own row). Real stack, real accounts. The rate limit case runs on a second app over the same database and auth
// with a lowered limit (like test/api/rate-limit.int.test.ts); the window (60 s) is that of core.
const LANG = 120_000;
const t = createSecurityFixtures();
afterAll(async () => {
  await t.close();
});

const LIMITS = { lezen: 3, schrijven: 2, duur: 2 } as const;
const limited = createApp<AppServices>({
  appOrigin: APP_ORIGIN,
  auth: authGateway(t.auth),
  withUser: t.withUser,
  services: createServices(t.auth),
  routes,
  errors,
  rateLimits: LIMITS,
});

const UUID = '6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b';
const BAD_ID = 'not-a-uuid';
const errorBody = z.object({ code: z.string(), requestId: z.string().min(1) }).strict();
const customerBody = z.looseObject({ id: z.uuid() });
const valid = { name: 'Order test', email: null, note: null };

interface Account {
  readonly userId: string;
  readonly browser: Browser;
}

// A request on the normal app (send) or on the app with the lowered rate limit (sendLimited).
const sender = (app?: typeof limited) => (browser: Browser, method: 'PATCH' | 'DELETE', id: string) =>
  t.callWith(browser, `${method} /api/customers/${id}`, {
    ...(method === 'PATCH' ? { body: valid } : {}),
    ...(app === undefined ? {} : { app }),
  });
const send = sender();
const sendLimited = sender(limited);

async function outcome(response: Response): Promise<[number, string]> {
  return [response.status, errorBody.parse(await response.json()).code];
}

// A customer of this user, made through the real route.
async function customerOf(who: Account): Promise<string> {
  const response = await t.callWith(who.browser, 'POST /api/customers', { body: valid });
  expect(response.status, await response.clone().text()).toBe(200);
  return customerBody.parse(await response.json()).id;
}

async function rowCount(who: Account): Promise<number> {
  const result = await t.withUser({ userId: UserId.parse(who.userId), sessionStrength: 'password' }, (tx) =>
    tx.execute(sql`select count(*)::int as n from public.customers`),
  );
  return z.object({ n: z.number() }).parse(result.rows[0]).n;
}

const methods = ['PATCH', 'DELETE'] as const;

describe.each(methods)('customers/AC-15: %s /api/customers/:id', (method) => {
  test(
    `customers/AC-15: ${method}: no session and an invalid :id gives UNAUTHENTICATED, before the validation`,
    { timeout: LANG },
    async () => {
      expect(await outcome(await send(new Browser(t.app), method, BAD_ID))).toStrictEqual([401, 'UNAUTHENTICATED']);
    },
  );

  test(
    `customers/AC-15: ${method}: rate limit exceeded and an invalid :id gives RATE_LIMITED, before the validation`,
    { timeout: LANG },
    async () => {
      const user = await t.account('user');
      for (let i = 0; i < LIMITS.schrijven; i += 1) {
        // Valid and unknown: the handler runs and answers NOT_FOUND; every call counts in the bucket of the user.
        expect(await outcome(await sendLimited(user.browser, method, UUID))).toStrictEqual([404, 'NOT_FOUND']);
      }

      const blocked = await sendLimited(user.browser, method, BAD_ID);

      expect(await outcome(blocked)).toStrictEqual([429, 'RATE_LIMITED']);
    },
  );

  test(
    `customers/AC-15: ${method}: an account without a role and an invalid :id gives VALIDATION, before the role check`,
    { timeout: LANG },
    async () => {
      const account = await t.actor('zonderRol', 'schrijven');

      expect(await outcome(await send(account.browser, method, BAD_ID))).toStrictEqual([400, 'VALIDATION']);
    },
  );

  test(
    `customers/AC-15: ${method}: an admin without MFA and an invalid :id gives VALIDATION, before the MFA check`,
    { timeout: LANG },
    async () => {
      const admin = await t.account('admin');

      expect(await outcome(await send(admin.browser, method, BAD_ID))).toStrictEqual([400, 'VALIDATION']);
    },
  );

  test(
    `customers/AC-15: ${method}: an account without a role and a valid unknown uuid gives FORBIDDEN`,
    { timeout: LANG },
    async () => {
      const account = await t.actor('zonderRol', 'schrijven');

      expect(await outcome(await send(account.browser, method, UUID))).toStrictEqual([403, 'FORBIDDEN']);
    },
  );

  test(
    `customers/AC-15: ${method}: an admin without MFA and the id of someone else's customer gives MFA_REQUIRED, the row is unchanged`,
    { timeout: LANG },
    async () => {
      const owner = await t.account('user');
      const id = await customerOf(owner);
      const admin = await t.account('admin');

      expect(await outcome(await send(admin.browser, method, id))).toStrictEqual([403, 'MFA_REQUIRED']);

      expect(await rowCount(owner)).toBe(1);
    },
  );

  test(
    `customers/AC-15: ${method}: a user with the id of someone else's customer gives NOT_FOUND, the row is unchanged`,
    { timeout: LANG },
    async () => {
      const owner = await t.account('user');
      const id = await customerOf(owner);
      const other = await t.account('user');

      expect(await outcome(await send(other.browser, method, id))).toStrictEqual([404, 'NOT_FOUND']);

      expect(await rowCount(owner)).toBe(1);
    },
  );
});
