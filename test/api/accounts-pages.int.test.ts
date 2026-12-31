import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { buildApp } from '../../src/api/app.ts';
import { createServices } from '../../src/api/services.ts';
import { encodeCursor } from '../../src/core/shared/cursor.ts';
import { RATE_LIMIT_MAX } from '../../src/core/shared/limits.ts';
import { beginTestDb, createPool, type TestDb, type TestUser } from '../../src/core/api/db/testing.ts';
import { APP_ORIGIN, createTestApp, required } from '../auth/harness.ts';
import { createAccountTestApp } from './account-harness.ts';

// Spec page-buttons, AC-22 to AC-25: the account list by page number with a total, against the real database.
const { auth, pool: apiPool } = createTestApp();
const services = createServices(auth);
const pool = createPool(required('MIGRATOR_DATABASE_URL'));
const committed = createAccountTestApp();
afterAll(async () => {
  await Promise.all([pool.end(), apiPool.end(), committed.close()]);
});

let db: TestDb;
beforeEach(async () => {
  db = await beginTestDb(pool);
});
afterEach(async () => {
  await db.rollback();
});

const answerSchema = z
  .object({
    items: z.array(z.object({ id: z.string(), name: z.string(), role: z.string(), status: z.string() })),
    page: z.number(),
    pageSize: z.number(),
    total: z.object({ count: z.number(), more: z.boolean() }).strict(),
  })
  .strict();
type Item = z.output<typeof answerSchema>['items'][number];

function request(user: TestUser, path: string, init: RequestInit = {}): Promise<Response> {
  const app = buildApp({
    appOrigin: APP_ORIGIN,
    auth: user.auth,
    withUser: db.withUser,
    services,
    rateLimits: RATE_LIMIT_MAX,
  });
  return app.fetch(new Request(`${APP_ORIGIN}/api${path}`, init));
}

async function list(user: TestUser, query: string) {
  const response = await request(user, `/accounts?${query}`);
  expect(response.status, query).toBe(200);
  return answerSchema.parse(await response.json());
}

// Every account that matches, page by page, without trusting the total.
async function allFound(user: TestUser, query: string): Promise<Item[]> {
  const found: Item[] = [];
  for (let page = 1; ; page += 1) {
    const answer = await list(user, `${query}&page=${String(page)}`);
    if (answer.page !== page) return found;
    found.push(...answer.items);
    if (answer.items.length < 25) return found;
  }
}

const two = (number: number) => String(number).padStart(2, '0');

// 30 accounts, committed, so that their creation time is chosen here. Account n is made n seconds after noon, with
// these exceptions: 10 and 11 in the same millisecond with 11 first; 24 and 25 at the very same instant. The name of
// account n is "Name (n * 7 mod 30)", except that 25 has the name of 12.
async function thirtyAccounts() {
  const prefix = `pages-${randomUUID()}`;
  const times: Record<number, string> = { 10: '10.000002', 11: '10.000001', 24: '24.5', 25: '24.5' };
  const rows = Array.from({ length: 30 }, (_, n) => ({
    id: `${prefix}-${two(n)}`,
    name: `${prefix} Name ${two(n === 25 ? 24 : (n * 7) % 30)}`,
    created_at: `2026-01-01T12:00:${times[n] ?? two(n)}Z`,
  }));
  await committed.migrator.query(
    `with inserted as (
      insert into better_auth."user" (id, name, email, "emailVerified", "createdAt")
      select id, name, id || '@template.test', true, created_at
      from jsonb_to_recordset($1::jsonb) as r(id text, name text, created_at timestamptz)
      returning id
    ) select app.assign_role(id, 'user') from inserted`,
    [JSON.stringify(rows)],
  );
  return prefix;
}

// Worked out by hand from the description above.
const OLDEST = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 10, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29,
];
const NAME_ASC = [
  0, 13, 26, 9, 22, 5, 18, 1, 14, 27, 10, 23, 6, 19, 2, 15, 28, 11, 24, 7, 20, 3, 16, 29, 12, 25, 8, 21, 4, 17,
];

describe('page-buttons/AC-22: every page of the four sort orders', () => {
  test.each([
    ['newest', OLDEST.toReversed()],
    ['oldest', OLDEST],
    ['name-asc', NAME_ASC],
    ['name-desc', NAME_ASC.toReversed()],
  ])('page-buttons/AC-22: %s gives each account once, in order with the id last', async (sort, order) => {
    const admin = await committed.account('admin');
    await committed.enableTotp(admin.browser);
    const prefix = await thirtyAccounts();
    const page = async (number: number) => {
      const query = `q=${prefix}&sort=${sort}&page=${String(number)}`;
      const response = await committed.call(admin.browser, `GET /api/accounts?${query}`);
      expect(response.status).toBe(200);
      return answerSchema.parse(await response.json());
    };

    const first = await page(1);
    const second = await page(2);

    const expected = order.map((n) => `${prefix}-${two(n)}`);
    expect(first.items.map((item) => item.id)).toStrictEqual(expected.slice(0, 25));
    expect(second.items.map((item) => item.id)).toStrictEqual(expected.slice(25));
    expect([first.page, first.pageSize, first.total]).toStrictEqual([1, 25, { count: 30, more: false }]);
    expect([second.page, second.pageSize, second.total]).toStrictEqual([2, 25, { count: 30, more: false }]);
  });
});

async function block(admin: TestUser, userId: string): Promise<void> {
  const response = await request(admin, `/accounts/${userId}/block`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
    body: '{}',
  });
  expect(response.status).toBe(200);
}

// "keep": 27 users (invited), 3 users who are blocked and 2 admins (invited). "drop": 3 users, one of them blocked.
async function mixedAccounts() {
  const prefix = `total-${randomUUID()}`;
  // Only an account with a password can be blocked (ACCOUNT_INVITED), so these four are made committed, with one.
  const blocked: string[] = [];
  for (const name of ['keep user-00', 'keep user-01', 'keep user-02', 'drop user-00'])
    blocked.push((await committed.account('user', `${prefix} ${name}`)).userId);
  const admin = await db.asUser('admin', { name: 'Test Admin' });
  const make = async (role: 'user' | 'admin', kind: string, [from, to]: readonly [number, number]) => {
    for (let n = from; n < to; n += 1) await db.asUser(role, { name: `${prefix} ${kind} ${role}-${two(n)}` });
  };
  await make('user', 'keep', [3, 30]);
  await make('admin', 'keep', [0, 2]);
  await make('user', 'drop', [1, 3]);
  for (const userId of blocked) await block(admin, userId);
  return { admin, keep: `q=${encodeURIComponent(`${prefix} keep`)}` };
}

describe('page-buttons/AC-23: the total is the number of accounts found', () => {
  test('page-buttons/AC-23: a search, alone and with filters on role and status', async () => {
    const { admin, keep } = await mixedAccounts();

    for (const [query, count] of [
      [keep, 32],
      [`${keep}&role=admin`, 2],
      [`${keep}&status=blocked`, 3],
      [`${keep}&role=user&status=invited`, 27],
    ] as const) {
      const first = await list(admin, query);
      expect(first.total, query).toStrictEqual({ count, more: false });
      expect(await allFound(admin, query), query).toHaveLength(count);
    }
  });

  test.each([
    ['role=admin', (item: Item) => item.role === 'admin'],
    ['status=blocked', (item: Item) => item.status === 'blocked'],
  ])('page-buttons/AC-23: the filter %s alone leaves accounts out of the total', async (query, matches) => {
    const { admin } = await mixedAccounts();

    const found = await allFound(admin, query);
    const filtered = await list(admin, query);
    const unfiltered = await list(admin, 'page=1');

    expect(found.filter((item) => !matches(item))).toStrictEqual([]);
    expect(new Set(found.map((item) => item.id)).size).toBe(found.length);
    expect(filtered.total).toStrictEqual({ count: found.length, more: false });
    expect(filtered.total.count).toBeLessThan(unfiltered.total.count);
  });
});

async function twentySix() {
  const prefix = `limit-${randomUUID()}`;
  const admin = await db.asUser('admin', { name: 'Test Admin' });
  for (let n = 0; n < 26; n += 1) await db.asUser('user', { name: `${prefix} ${two(n)}` });
  return { admin, q: `q=${prefix}` };
}

describe('page-buttons/AC-24: a page or cursor that the list does not take', () => {
  const cursor = encodeCursor(['newest', '2026-01-01T12:00:00.000Z', 'id']);

  test.each([
    'page=0',
    'page=10001',
    'page=1.5',
    'page=abc',
    'limit=0',
    'limit=26',
    `cursor=${cursor}`,
    'cursor=broken',
    'cursor=',
  ])('page-buttons/AC-24: %s gives VALIDATION', async (query) => {
    const admin = await db.asUser('admin');

    const response = await request(admin, `/accounts?${query}`);

    expect([response.status, await response.json()]).toMatchObject([400, { code: 'VALIDATION' }]);
  });

  test('page-buttons/AC-24: page 10,000 gives the last page that exists', async () => {
    const { admin, q } = await twentySix();

    const answer = await list(admin, `${q}&page=10000`);

    expect([answer.page, answer.items.length, answer.total]).toStrictEqual([2, 1, { count: 26, more: false }]);
  });
});

describe('page-buttons/AC-25: who may not see a page or a total', () => {
  const refused = [
    { who: 'a user', role: 'user', sessionStrength: 'mfa', code: 'FORBIDDEN' },
    { who: 'an admin without MFA', role: 'admin', sessionStrength: 'password', code: 'MFA_REQUIRED' },
  ] as const;

  test.each(refused)(
    'page-buttons/AC-25: $who on ?page=2 is refused without a total',
    async ({ role, sessionStrength, code }) => {
      const actor = await db.asUser(role, { sessionStrength });

      const response = await request(actor, '/accounts?page=2');
      const body = z.record(z.string(), z.unknown()).parse(await response.json());

      expect([response.status, body['code']]).toStrictEqual([403, code]);
      expect(Object.keys(body).toSorted()).toStrictEqual(['code', 'requestId']);
    },
  );

  test.each(refused)('page-buttons/AC-25: $who on ?page=0 gets VALIDATION', async ({ role, sessionStrength }) => {
    const actor = await db.asUser(role, { sessionStrength });

    const response = await request(actor, '/accounts?page=0');

    expect([response.status, await response.json()]).toMatchObject([400, { code: 'VALIDATION' }]);
  });
});
