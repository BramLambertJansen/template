import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { UserId } from '../../src/core/shared/ids.ts';
import { createAccountTestApp } from './account-harness.ts';

// Customers and privacy (spec customers, AC-12 and AC-13; spec privacy, OV-7): deleting an account takes its customers with
// it (foreign key with cascade, no eraser), and GET /api/me/export holds the own customers under `app.klanten`. Against
// the real database and Better Auth (`pnpm test:db`). The customers are put down as the user themselves (the routes are
// covered by customers.int.test.ts), so these tests prove the privacy part on its own. Responses are read with local zod
// schemas: the test checks the behaviour, not the implementation.
const LANG = 120_000;
const t = createAccountTestApp();
afterAll(async () => {
  await t.close();
});

interface Customer {
  readonly name: string;
  readonly email: string | null;
  readonly note: string | null;
}

const actorOf = (userId: string) => ({ userId: UserId.parse(userId), sessionStrength: 'password' as const });

// One insert per call and per transaction, so the rows have different created_at (the export is oldest first).
async function seed(userId: string, customers: readonly Customer[]): Promise<void> {
  for (const customer of customers) {
    await t.withUser(actorOf(userId), (tx) =>
      tx.execute(
        sql`insert into public.customers (name, email, note) values (${customer.name}, ${customer.email}, ${customer.note})`,
      ),
    );
  }
}

const count = z.object({ n: z.number() });

// Count rows of public.customers under (forced) RLS as owner: inside a transaction that rolls back, FORCE is off for a while.
async function countCustomers(ownerId: string): Promise<number> {
  const client = await t.migrator.connect();
  try {
    await client.query('begin');
    await client.query('alter table public.customers no force row level security');
    const { rows } = await client.query('select count(*)::int as n from public.customers where owner_id = $1', [
      ownerId,
    ]);
    return count.parse(rows[0]).n;
  } finally {
    await client.query('rollback').catch(() => undefined);
    client.release();
  }
}

// The created_at of the own rows as the database prints it for JSON (ISO with time zone), oldest first.
async function createdAtOf(userId: string): Promise<string[]> {
  const result = await t.withUser(actorOf(userId), (tx) =>
    tx.execute(sql`select to_json(created_at) #>> '{}' as created_at from public.customers order by created_at, id`),
  );
  return z
    .array(z.object({ created_at: z.string() }))
    .parse(result.rows)
    .map((row) => row.created_at);
}

const exportBody = z.looseObject({ app: z.record(z.string(), z.unknown()) });
const klant = z.looseObject({
  naam: z.string(),
  email: z.string().nullable(),
  notitie: z.string().nullable(),
  aangemaakt: z.string(),
});

const A_CUSTOMERS: readonly Customer[] = [
  { name: 'Jansen BV', email: 'info@jansen.test', note: 'Belt op maandag' },
  { name: 'De Vries & Zn', email: null, note: null },
  { name: 'Bakker', email: 'bakker@bakker.test', note: null },
];
const B_CUSTOMERS: readonly Customer[] = [
  { name: 'Van B Beheer', email: 'b@b.test', note: 'only B' },
  { name: 'B Tweede', email: null, note: 'also B' },
];

describe('customers/AC-12: deleting an account takes its customers with it', { timeout: LANG }, () => {
  test('customers/AC-12: after DELETE /api/accounts/:id no customer of A remains and the customers of B stay', async () => {
    const admin = await t.account('admin', 'Admin');
    await t.enableTotp(admin.browser);
    const [a, b] = [await t.account('user', 'Customers A'), await t.account('user', 'Customers B')];
    await seed(a.userId, A_CUSTOMERS);
    await seed(b.userId, B_CUSTOMERS);
    expect(await countCustomers(a.userId)).toBe(A_CUSTOMERS.length);
    expect(await countCustomers(b.userId)).toBe(B_CUSTOMERS.length);

    const response = await t.call(admin.browser, `DELETE /api/accounts/${a.userId}`);

    expect([response.status, await response.json()]).toStrictEqual([200, null]);
    expect(await countCustomers(a.userId)).toBe(0);
    expect(await countCustomers(b.userId)).toBe(B_CUSTOMERS.length);
    expect(await createdAtOf(b.userId)).toHaveLength(B_CUSTOMERS.length);
  });
});

describe('customers/AC-13: the export holds the own customers', { timeout: LANG }, () => {
  test('customers/AC-13: app.klanten holds exactly the customers of A with naam, email, notitie and aangemaakt, oldest first', async () => {
    const [a, b] = [await t.account('user', 'Export A'), await t.account('user', 'Export B')];
    await seed(a.userId, A_CUSTOMERS);
    await seed(b.userId, B_CUSTOMERS);
    const createdAt = await createdAtOf(a.userId);
    expect(createdAt).toHaveLength(A_CUSTOMERS.length);

    const response = await t.call(a.browser, 'GET /api/me/export');

    expect(response.status, await response.clone().text()).toBe(200);
    const klanten = z.array(klant).parse(exportBody.parse(await response.json()).app['klanten']);
    expect(klanten.map(({ naam, email, notitie }) => ({ naam, email, notitie }))).toStrictEqual(
      A_CUSTOMERS.map((customer) => ({ naam: customer.name, email: customer.email, notitie: customer.note })),
    );
    // The time is an ISO time of the creation, oldest first: the same moment as created_at (the notation may differ).
    expect(klanten.map((entry) => Date.parse(entry.aangemaakt))).toStrictEqual(
      createdAt.map((value) => Date.parse(value)),
    );
    for (const entry of klanten) expect(Number.isNaN(Date.parse(entry.aangemaakt))).toBe(false);
    expect(Object.keys(klanten[0] ?? {}).sort()).toStrictEqual(['aangemaakt', 'email', 'naam', 'notitie']);
  });

  test('customers/AC-13: no customer of B is in the export of A (not in app.klanten and nowhere else), and B gets only their own', async () => {
    const [a, b] = [await t.account('user', 'Export C'), await t.account('user', 'Export D')];
    await seed(a.userId, A_CUSTOMERS);
    await seed(b.userId, B_CUSTOMERS);

    const exportA = await t.call(a.browser, 'GET /api/me/export');
    const exportB = await t.call(b.browser, 'GET /api/me/export');

    const textA = await exportA.text();
    const textB = await exportB.text();
    expect(exportA.status).toBe(200);
    expect(exportB.status).toBe(200);
    for (const customer of B_CUSTOMERS) expect(textA).not.toContain(customer.name);
    for (const customer of A_CUSTOMERS) expect(textB).not.toContain(customer.name);
    const klantenB = z.array(klant).parse(exportBody.parse(JSON.parse(textB)).app['klanten']);
    expect(klantenB.map((entry) => entry.naam)).toStrictEqual(B_CUSTOMERS.map((customer) => customer.name));
  });

  test('customers/AC-13: a user without customers gets an empty app.klanten', async () => {
    const a = await t.account('user', 'Export E');

    const response = await t.call(a.browser, 'GET /api/me/export');

    expect(response.status).toBe(200);
    expect(exportBody.parse(await response.json()).app['klanten']).toStrictEqual([]);
  });
});
