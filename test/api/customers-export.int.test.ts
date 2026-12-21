import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { UserId } from '../../src/core/shared/ids.ts';
import { Browser } from '../auth/harness.ts';
import { createAccountTestApp } from './account-harness.ts';

// The export of one's own customers (spec customers, AC-11) through GET /api/me/export, against the real database and
// Better Auth. The rows go in as the user themselves (RLS forced; app_authenticated may insert only name, email, note), so
// the oldest-first order comes from the clock between the inserts. Responses are read with local zod schemas.
const t = createAccountTestApp();
afterAll(async () => {
  await t.close();
});

const exportBody = z.looseObject({ app: z.record(z.string(), z.unknown()) });
const exported = z.array(
  z
    .object({ name: z.string(), email: z.string().nullable(), note: z.string().nullable(), createdAt: z.string() })
    .strict(),
);

interface Seed {
  readonly name: string;
  readonly email: string | null;
  readonly note: string | null;
}

async function seed(userId: string, rows: readonly Seed[]): Promise<void> {
  // One transaction per row: each gets its own now(), so created_at differs and the order is certain.
  for (const row of rows) {
    await t.withUser({ userId: UserId.parse(userId), sessionStrength: 'password' }, (tx) =>
      tx.execute(sql`insert into public.customers (name, email, note) values (${row.name}, ${row.email}, ${row.note})`),
    );
  }
}

async function exportOf(browser: Browser) {
  const response = await t.call(browser, 'GET /api/me/export');
  expect(response.status).toBe(200);
  const text = await response.text();
  return { text, customers: exported.parse(exportBody.parse(JSON.parse(text)).app['customers']) };
}

describe('customers/AC-11: GET /api/me/export holds the own customers', { timeout: 120_000 }, () => {
  test('customers/AC-11: app.customers holds exactly the customers of A, oldest first, as { name, email, note, createdAt }, and none of B', async () => {
    const a = await t.account('user', 'Export A');
    const b = await t.account('user', 'Export B');
    await seed(a.userId, [
      { name: 'A first', email: 'first@a.example', note: 'a note' },
      { name: 'A second', email: null, note: null },
      { name: 'A third', email: 'third@a.example', note: null },
    ]);
    await seed(b.userId, [{ name: 'B secret customer', email: 'secret@b.example', note: 'b note' }]);

    const exportA = await exportOf(a.browser);
    const exportB = await exportOf(b.browser);

    expect(exportA.customers.map((customer) => customer.name)).toStrictEqual(['A first', 'A second', 'A third']);
    expect(exportA.customers[0]).toMatchObject({ email: 'first@a.example', note: 'a note' });
    expect(exportA.customers[1]).toMatchObject({ email: null, note: null });
    expect(exportA.customers[2]).toMatchObject({ email: 'third@a.example', note: null });
    for (const customer of exportA.customers) {
      expect(Object.keys(customer).sort()).toStrictEqual(['createdAt', 'email', 'name', 'note']);
      expect(customer.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}(:\d{2})?)$/);
      expect(Number.isNaN(Date.parse(customer.createdAt))).toBe(false);
    }
    const times = exportA.customers.map((customer) => Date.parse(customer.createdAt));
    expect([...times].sort((x, y) => x - y)).toStrictEqual(times);
    expect(exportA.text).not.toContain('B secret customer');
    expect(exportA.text).not.toContain('secret@b.example');
    expect(exportB.customers.map((customer) => customer.name)).toStrictEqual(['B secret customer']);
    expect(exportB.text).not.toContain('A first');
  });

  test('customers/AC-11: createdAt is the ISO 8601 value of the row (to_json of the timestamptz)', async () => {
    const a = await t.account('user', 'Export Time');
    await seed(a.userId, [{ name: 'Timed', email: null, note: null }]);
    const result = await t.withUser({ userId: UserId.parse(a.userId), sessionStrength: 'password' }, (tx) =>
      tx.execute(sql`select to_json(created_at) #>> '{}' as created_at from public.customers`),
    );
    const stored = z.object({ created_at: z.string() }).parse(result.rows[0]).created_at;

    const { customers } = await exportOf(a.browser);

    expect(customers).toHaveLength(1);
    expect(customers[0]?.createdAt).toBe(stored);
  });

  test('customers/AC-11: an account without customers has an empty list under app.customers', async () => {
    const a = await t.account('user', 'Export Empty');

    const { customers } = await exportOf(a.browser);

    expect(customers).toStrictEqual([]);
  });
});
