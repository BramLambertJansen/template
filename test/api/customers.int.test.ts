import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { UserId } from '../../src/core/shared/ids.ts';
import { createSecurityFixtures } from '../security/fixtures.ts';

// Customers (spec customers, AC-2, 3, 5 to 9, 11, 12 and 15): metadata, routes, the account deletion and the export
// against the real stack (Postgres with RLS, Better Auth, Mailpit); no mocks. Real accounts with real sessions; what a
// test commits belongs to its own account. Responses are read with local zod schemas (no import of the contract): the
// test checks the behaviour, not the implementation. AC-1 is in src/shared/customers-permissions.test.ts, AC-4 in
// src/shared/contracts/customers.test.ts, AC-10 in db/tests/customers.sql, AC-13 in e2e and AC-16 in test/datapad.
const LANG = 120_000;
const t = createSecurityFixtures();
afterAll(async () => {
  await t.close();
});

const UUID = '6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b';

interface Account {
  readonly userId: string;
  readonly browser: Parameters<typeof t.callWith>[0];
}

const iso = z.string().refine((value) => !Number.isNaN(Date.parse(value)), 'not an ISO time');
const customerItem = z.strictObject({
  id: z.uuid(),
  name: z.string(),
  email: z.string().nullable(),
  note: z.string().nullable(),
  createdAt: iso,
  updatedAt: iso,
});
const listAnswer = z.looseObject({ items: z.array(customerItem), nextCursor: z.string().nullable() });
const errorBody = z.object({ code: z.string(), requestId: z.string() }).strict();
const countRow = z.object({ n: z.number() });
const rowSchema = z.object({
  id: z.string(),
  owner_id: z.string(),
  name: z.string(),
  email: z.string().nullable(),
  note: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});

const input = (name: string, extra: { email?: string | null; note?: string | null } = {}) => ({
  name,
  email: null,
  note: null,
  ...extra,
});

const newUser = (): Promise<Account> => t.account('user');
const call = (who: Account, route: string, body?: unknown) =>
  t.callWith(who.browser, route, body === undefined ? {} : { body });

// The error of a response: status and code, and the shape is exactly { code, requestId } (R-SEC-02).
async function expectFailure(response: Response, status: number, code: string): Promise<void> {
  const body = errorBody.parse(await response.json());
  expect({ status: response.status, code: body.code }).toStrictEqual({ status, code });
}

async function create(who: Account, body: Record<string, unknown>) {
  const response = await call(who, 'POST /api/customers', body);
  expect(response.status, await response.clone().text()).toBe(200);
  return customerItem.parse(await response.json());
}

async function listAll(who: Account, query = ''): Promise<z.infer<typeof listAnswer>> {
  const response = await call(who, `GET /api/customers${query}`);
  expect(response.status, await response.clone().text()).toBe(200);
  return listAnswer.parse(await response.json());
}

const actorOf = (userId: string) => ({ userId: UserId.parse(userId), sessionStrength: 'password' as const });

// The rows of this owner (via RLS as themselves): all columns, time as text so "unchanged" is a comparison.
async function rowsOf(who: Account, where = sql`true`) {
  const result = await t.withUser(actorOf(who.userId), (tx) =>
    tx.execute(
      sql`select id::text as id, owner_id, name, email, note, created_at::text as created_at, updated_at::text as updated_at
          from public.customers where ${where} order by created_at, id`,
    ),
  );
  return rowSchema.array().parse(result.rows);
}

// Count rows of an owner under (forced) RLS as owner: inside a transaction that rolls back, FORCE is off for a while.
async function countAsOwner(ownerId: string): Promise<number> {
  const client = await t.migrator.connect();
  try {
    await client.query('begin');
    await client.query('alter table public.customers no force row level security');
    const { rows } = await client.query('select count(*)::int as n from public.customers where owner_id = $1', [
      ownerId,
    ]);
    return countRow.parse(rows[0]).n;
  } finally {
    await client.query('rollback').catch(() => undefined);
    client.release();
  }
}

// An admin with MFA, an admin without MFA and an account without a role, each once per file.
const once = <T>(make: () => Promise<T>) => {
  let promise: Promise<T> | undefined;
  return () => (promise ??= make());
};
const adminMfa = once(async () => {
  const admin = await t.account('admin');
  await t.enableTotp(admin.browser);
  return admin;
});
const adminZonderMfa = once(() => t.account('admin'));
const zonderRol = once(() => t.actor('zonderRol', 'schrijven'));
const geenSessie = once(() => t.actor('geenSessie', 'schrijven'));

// ---------------------------------------------------------------------------------------------------------------------
describe('customers/AC-2: nobody sees or changes the customers of someone else', { timeout: LANG }, () => {
  test('customers/AC-2: B lists none of the rows of A', async () => {
    const [a, b] = [await newUser(), await newUser()];
    await create(a, input('Of A one'));
    await create(a, input('Of A two'));
    await create(b, input('Of B'));

    expect((await listAll(a)).items.map((item) => item.name).sort()).toStrictEqual(['Of A one', 'Of A two']);
    expect((await listAll(b)).items.map((item) => item.name)).toStrictEqual(['Of B']);
  });

  test('customers/AC-2: PATCH and DELETE of the id of A by B give NOT_FOUND, the same as for an unknown id, and the row of A is unchanged', async () => {
    const [a, b] = [await newUser(), await newUser()];
    const { id } = await create(a, input('Mine', { email: 'mine@example.com', note: 'private' }));
    const before = await rowsOf(a);

    for (const [route, body] of [
      [`PATCH /api/customers/${id}`, input('Hijacked')],
      [`DELETE /api/customers/${id}`, undefined],
      [`PATCH /api/customers/${UUID}`, input('Hijacked')],
      [`DELETE /api/customers/${UUID}`, undefined],
    ] as const) {
      await expectFailure(await call(b, route, body), 404, 'NOT_FOUND');
    }

    expect(await rowsOf(a)).toStrictEqual(before);
    expect(await rowsOf(b)).toStrictEqual([]);
  });

  test('customers/AC-2: an admin with MFA sees and touches no customer of a user either (NOT_FOUND), but does their own', async () => {
    const user = await newUser();
    const admin = await adminMfa();
    const { id } = await create(user, input('Of the user'));
    const before = await rowsOf(user);

    await expectFailure(await call(admin, `PATCH /api/customers/${id}`, input('By admin')), 404, 'NOT_FOUND');
    await expectFailure(await call(admin, `DELETE /api/customers/${id}`), 404, 'NOT_FOUND');
    expect((await listAll(admin)).items.map((item) => item.id)).not.toContain(id);
    expect(await rowsOf(user)).toStrictEqual(before);

    const own = await create(admin, input('Of the admin'));
    expect((await listAll(admin)).items.map((item) => item.id)).toContain(own.id);
  });
});

describe('customers/AC-3: create', { timeout: LANG }, () => {
  test('customers/AC-3: with only a name, email and note are null and the row belongs to the user', async () => {
    const [a, b] = [await newUser(), await newUser()];

    const item = await create(a, input('Only a name'));

    expect(item).toMatchObject({ name: 'Only a name', email: null, note: null });
    expect(await rowsOf(a)).toMatchObject([
      { id: item.id, owner_id: a.userId, name: 'Only a name', email: null, note: null },
    ]);
    expect(await rowsOf(b)).toStrictEqual([]);
    expect((await listAll(a)).items).toStrictEqual([item]);
  });

  test('customers/AC-3: a valid email and a note are stored as sent, trimmed', async () => {
    const user = await newUser();

    const item = await create(
      user,
      input('  Ada Lovelace  ', { email: '  Ada@Example.COM ', note: '  line one\nline two  ' }),
    );

    expect(item).toMatchObject({ name: 'Ada Lovelace', email: 'Ada@Example.COM', note: 'line one\nline two' });
    expect(await rowsOf(user)).toMatchObject([
      { name: 'Ada Lovelace', email: 'Ada@Example.COM', note: 'line one\nline two' },
    ]);
  });

  test('customers/AC-3: the same name twice is allowed', async () => {
    const user = await newUser();
    const first = await create(user, input('Twin'));
    const second = await create(user, input('Twin'));

    expect(first.id).not.toBe(second.id);
    expect((await listAll(user)).items).toHaveLength(2);
  });
});

describe('customers/AC-5: the list', { timeout: LANG }, () => {
  test('customers/AC-5: newest first, the cursor leads to the next page without gaps or duplicates, the last page has nextCursor null', async () => {
    const user = await newUser();
    const created = [];
    for (const name of ['one', 'two', 'three', 'four', 'five']) created.push(await create(user, input(name)));
    const expected = created.map((item) => item.id).reverse();

    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const page = await listAll(user, cursor === null ? '?limit=2' : `?limit=2&cursor=${encodeURIComponent(cursor)}`);
      expect(page.items.length).toBeLessThanOrEqual(2);
      seen.push(...page.items.map((item) => item.id));
      cursor = page.nextCursor;
      pages += 1;
      if (cursor !== null) expect(page.items).toHaveLength(2);
    } while (cursor !== null && pages < 10);

    expect(pages).toBe(3);
    expect(seen).toStrictEqual(expected);
  });

  test('customers/AC-5: rows with the same created_at come in the order created_at desc, id desc, over pages', async () => {
    const user = await newUser();
    // One statement: every row has the same created_at, so the id decides.
    await t.withUser(actorOf(user.userId), (tx) =>
      tx.execute(sql`insert into public.customers (name) select 'tie-' || g from generate_series(1, 5) g`),
    );
    const expected = (
      await t.withUser(actorOf(user.userId), (tx) =>
        tx.execute(sql`select id::text as id from public.customers order by created_at desc, id desc`),
      )
    ).rows.map((row) => z.object({ id: z.string() }).parse(row).id);

    const first = await listAll(user, '?limit=3');
    const second = await listAll(user, `?limit=3&cursor=${encodeURIComponent(first.nextCursor ?? '')}`);

    expect(first.nextCursor).not.toBeNull();
    expect(second.nextCursor).toBeNull();
    expect([...first.items, ...second.items].map((item) => item.id)).toStrictEqual(expected);
  });

  test('customers/AC-5: without a limit the whole short list comes in one page with nextCursor null', async () => {
    const user = await newUser();
    await create(user, input('solo'));

    const page = await listAll(user);

    expect(page.items).toHaveLength(1);
    expect(page.nextCursor).toBeNull();
  });

  test('customers/AC-5: q filters on name, case-insensitively and by part', async () => {
    const user = await newUser();
    await create(user, input('Alpha Corp'));
    await create(user, input('Beta BV', { email: 'alpha@example.com', note: 'alpha' }));
    await create(user, input('The alphabet'));

    const found = await listAll(user, '?q=alpha');

    expect(found.items.map((item) => item.name).sort()).toStrictEqual(['Alpha Corp', 'The alphabet']);
    expect((await listAll(user, '?q=nomatch')).items).toStrictEqual([]);
  });

  test('customers/AC-5: q takes % and _ literally', async () => {
    const user = await newUser();
    await create(user, input('Discount 100% club'));
    await create(user, input('Under_score'));
    await create(user, input('Plain'));

    expect((await listAll(user, '?q=%25')).items.map((item) => item.name)).toStrictEqual(['Discount 100% club']);
    expect((await listAll(user, '?q=_')).items.map((item) => item.name)).toStrictEqual(['Under_score']);
  });

  test('customers/AC-5: a forged cursor, an unknown sort and an unknown query key give VALIDATION', async () => {
    const user = await newUser();
    await expectFailure(await call(user, 'GET /api/customers?cursor=broken'), 400, 'VALIDATION');
    await expectFailure(await call(user, 'GET /api/customers?sort=nieuwste'), 400, 'VALIDATION');
    await expectFailure(await call(user, 'GET /api/customers?ownerId=x'), 400, 'VALIDATION');
    await expectFailure(await call(user, 'GET /api/customers?limit=0'), 400, 'VALIDATION');
  });
});

describe('customers/AC-6: edit', { timeout: LANG }, () => {
  test('customers/AC-6: the three fields are replaced, updatedAt moves forward and createdAt stays', async () => {
    const user = await newUser();
    const before = await create(user, input('Old name', { email: 'old@example.com', note: 'old note' }));
    await new Promise((resolve) => setTimeout(resolve, 20));

    const response = await call(
      user,
      `PATCH /api/customers/${before.id}`,
      input('New name', { email: 'new@example.com', note: 'new note' }),
    );

    expect(response.status, await response.clone().text()).toBe(200);
    const after = customerItem.parse(await response.json());
    expect(after).toMatchObject({ id: before.id, name: 'New name', email: 'new@example.com', note: 'new note' });
    expect(after.createdAt).toBe(before.createdAt);
    expect(Date.parse(after.updatedAt)).toBeGreaterThan(Date.parse(before.updatedAt));
    expect((await listAll(user)).items).toStrictEqual([after]);
  });

  test('customers/AC-6: null clears email and note', async () => {
    const user = await newUser();
    const before = await create(user, input('Cleared', { email: 'gone@example.com', note: 'gone' }));

    const response = await call(user, `PATCH /api/customers/${before.id}`, input('Cleared'));

    expect(customerItem.parse(await response.json())).toMatchObject({ name: 'Cleared', email: null, note: null });
    expect(await rowsOf(user)).toMatchObject([{ id: before.id, email: null, note: null }]);
  });

  test('customers/AC-6: an invalid edit, a missing key or an unknown key gives VALIDATION and changes nothing', async () => {
    const user = await newUser();
    const { id } = await create(user, input('Stays', { email: 'stays@example.com', note: 'stays' }));
    const before = await rowsOf(user);

    for (const body of [
      input(''),
      input('x'.repeat(201)),
      input('Stays', { email: 'not-an-email' }),
      input('Stays', { email: '' }),
      input('Stays', { note: '' }),
      { name: 'Stays', email: null },
      { ...input('Stays'), ownerId: 'x' },
    ]) {
      await expectFailure(await call(user, `PATCH /api/customers/${id}`, body), 400, 'VALIDATION');
    }

    expect(await rowsOf(user)).toStrictEqual(before);
  });
});

describe('customers/AC-7: delete', { timeout: LANG }, () => {
  test('customers/AC-7: the response is null and the row is gone; a second delete gives NOT_FOUND', async () => {
    const user = await newUser();
    const keep = await create(user, input('Stays'));
    const { id } = await create(user, input('Goes'));

    const response = await call(user, `DELETE /api/customers/${id}`);

    expect([response.status, await response.json()]).toStrictEqual([200, null]);
    expect(await rowsOf(user, sql`id = ${id}`)).toStrictEqual([]);
    expect((await listAll(user)).items.map((item) => item.id)).toStrictEqual([keep.id]);
    await expectFailure(await call(user, `DELETE /api/customers/${id}`), 404, 'NOT_FOUND');
    await expectFailure(await call(user, `PATCH /api/customers/${id}`, input('Late')), 404, 'NOT_FOUND');
  });
});

describe('customers/AC-8: the path id is a uuid', { timeout: LANG }, () => {
  test.each(['abc', '..%2Fx', '%2e%2e%2fetc', `${UUID}x`, '123'])(
    'customers/AC-8: PATCH and DELETE with id %s give VALIDATION',
    async (id) => {
      const user = await newUser();
      const { id: own } = await create(user, input('Safe'));
      const before = await rowsOf(user);

      await expectFailure(await call(user, `PATCH /api/customers/${id}`, input('Changed')), 400, 'VALIDATION');
      await expectFailure(await call(user, `DELETE /api/customers/${id}`), 400, 'VALIDATION');

      expect(await rowsOf(user)).toStrictEqual(before);
      expect(own).toBe(before[0]?.id);
    },
  );

  test('customers/AC-8: a uuid in capitals (z.uuid() accepts that) reaches the own row', async () => {
    const user = await newUser();
    const { id } = await create(user, input('Capitals'));

    const response = await call(user, `PATCH /api/customers/${id.toUpperCase()}`, input('Capitals changed'));

    expect(response.status, await response.clone().text()).toBe(200);
    expect(customerItem.parse(await response.json())).toMatchObject({ id, name: 'Capitals changed' });
  });
});

describe('customers/AC-9: roles, MFA and session', { timeout: LANG }, () => {
  const routes = [
    ['GET /api/customers', undefined],
    ['POST /api/customers', input('Allowed')],
    [`PATCH /api/customers/${UUID}`, input('Allowed')],
    [`DELETE /api/customers/${UUID}`, undefined],
  ] as const;

  const refused = [
    { name: 'without a session', who: geenSessie, status: 401, code: 'UNAUTHENTICATED' },
    { name: 'an account without a role', who: zonderRol, status: 403, code: 'FORBIDDEN' },
    { name: 'an admin without MFA', who: adminZonderMfa, status: 403, code: 'MFA_REQUIRED' },
  ] as const;

  test.each(refused)(
    'customers/AC-9: $name: every customers route gives the fixed code',
    async ({ who, status, code }) => {
      const account = await who();
      for (const [route, body] of routes) {
        const response = await call(account, route, body);
        expect([route, response.status], route).toStrictEqual([route, status]);
        await expectFailure(response, status, code);
      }
    },
  );

  test.each(refused.slice(1))('customers/AC-9: $name: POST writes no row', async ({ who }) => {
    const account = await who();
    await call(account, 'POST /api/customers', input('Refused'));
    if (account.userId !== '') expect(await countAsOwner(account.userId)).toBe(0);
  });

  test('customers/AC-9: a user and an admin with MFA are allowed', async () => {
    const user = await newUser();
    const admin = await adminMfa();
    for (const who of [user, admin]) {
      const item = await create(who, input('Allowed'));
      expect((await listAll(who)).items.map((entry) => entry.id)).toContain(item.id);
      expect((await call(who, `DELETE /api/customers/${item.id}`)).status).toBe(200);
    }
  });
});

describe('customers/AC-11: deleting an account', { timeout: LANG }, () => {
  test('customers/AC-11: the customers of the deleted account are gone, those of other accounts remain', async () => {
    const admin = await adminMfa();
    const [target, other] = [await newUser(), await newUser()];
    await create(target, input('Target one'));
    await create(target, input('Target two', { email: 'target@example.com' }));
    const kept = await create(other, input('Other stays'));
    expect(await countAsOwner(target.userId)).toBe(2);

    const response = await call(admin, `DELETE /api/accounts/${target.userId}`);

    expect([response.status, await response.json()]).toStrictEqual([200, null]);
    expect(await countAsOwner(target.userId)).toBe(0);
    expect(await countAsOwner(other.userId)).toBe(1);
    expect((await listAll(other)).items.map((item) => item.id)).toStrictEqual([kept.id]);
  });
});

describe('customers/AC-12: the export', { timeout: LANG }, () => {
  const exportBody = z.looseObject({ app: z.record(z.string(), z.unknown()) });
  const exportedOf = async (who: Account) => {
    const response = await call(who, 'GET /api/me/export');
    expect(response.status, await response.clone().text()).toBe(200);
    return exportBody.parse(await response.json()).app['customers'];
  };

  test('customers/AC-12: the exporter customers holds exactly the own customers with the five fields, oldest first, and none of another user', async () => {
    const [a, b] = [await newUser(), await newUser()];
    const first = await create(a, input('First', { email: 'first@example.com', note: 'first note' }));
    const second = await create(a, input('Second'));
    const third = await create(a, input('Third', { note: 'third note' }));
    await create(b, input('Of B', { email: 'b@example.com', note: 'secret of b' }));

    const exported = z.array(z.record(z.string(), z.unknown())).parse(await exportedOf(a));

    expect(exported).toStrictEqual(
      [first, second, third].map((item) => ({
        name: item.name,
        email: item.email,
        note: item.note,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
      })),
    );
    for (const row of exported)
      expect(Object.keys(row).sort()).toStrictEqual(['createdAt', 'email', 'name', 'note', 'updatedAt']);
    expect(JSON.stringify(exported)).not.toContain('Of B');
    expect(JSON.stringify(exported)).not.toContain('secret of b');
  });

  test('customers/AC-12: a user without customers has an empty list', async () => {
    const user = await newUser();

    expect(await exportedOf(user)).toStrictEqual([]);
  });
});

describe('customers/AC-15: combined errors follow the kit order', { timeout: LANG }, () => {
  test('customers/AC-15: a user without a role with a non-uuid :id gets VALIDATION, not FORBIDDEN', async () => {
    const account = await zonderRol();

    await expectFailure(await call(account, 'PATCH /api/customers/abc', input('x')), 400, 'VALIDATION');
    await expectFailure(await call(account, 'DELETE /api/customers/abc'), 400, 'VALIDATION');
  });

  test('customers/AC-15: an admin without MFA with an invalid body gets VALIDATION, not MFA_REQUIRED', async () => {
    const account = await adminZonderMfa();

    await expectFailure(await call(account, 'POST /api/customers', input('')), 400, 'VALIDATION');
    await expectFailure(
      await call(account, `PATCH /api/customers/${UUID}`, input('x', { email: 'bad' })),
      400,
      'VALIDATION',
    );
    await expectFailure(await call(account, 'GET /api/customers?limit=0'), 400, 'VALIDATION');
  });

  test('customers/AC-15: a user without a role with valid input gets FORBIDDEN', async () => {
    const account = await zonderRol();

    await expectFailure(await call(account, 'POST /api/customers', input('Valid')), 403, 'FORBIDDEN');
    await expectFailure(await call(account, `PATCH /api/customers/${UUID}`, input('Valid')), 403, 'FORBIDDEN');
    await expectFailure(await call(account, `DELETE /api/customers/${UUID}`), 403, 'FORBIDDEN');
  });

  test('customers/AC-15: user B with a valid uuid of the row of A gets NOT_FOUND, not FORBIDDEN', async () => {
    const [a, b] = [await newUser(), await newUser()];
    const { id } = await create(a, input('Of A'));

    await expectFailure(await call(b, `PATCH /api/customers/${id}`, input('Valid')), 404, 'NOT_FOUND');
    await expectFailure(await call(b, `DELETE /api/customers/${id}`), 404, 'NOT_FOUND');
  });

  test.each([
    ['an empty name', input('')],
    ['a blank name', input('   ')],
    ['a name of 201 characters', input('x'.repeat(201))],
    ['a control character in the name', input('a\u0000b')],
    ['an invalid email', input('Valid', { email: 'not-an-email' })],
    ['an empty email string', input('Valid', { email: '' })],
    ['an empty note string', input('Valid', { note: '' })],
    ['a note of 2001 characters', input('Valid', { note: 'x'.repeat(2001) })],
    ['a missing key', { name: 'Valid', email: null }],
    ['an unknown key ownerId', { ...input('Valid'), ownerId: 'x' }],
    ['an unknown key id', { ...input('Valid'), id: UUID }],
  ])('customers/AC-15: POST with %s gives VALIDATION and writes no row', async (_, body) => {
    const user = await newUser();

    await expectFailure(await call(user, 'POST /api/customers', body), 400, 'VALIDATION');

    expect(await rowsOf(user)).toStrictEqual([]);
  });

  test('customers/AC-15: limits exactly at the boundary are accepted: name 200 and note 2000 characters', async () => {
    const user = await newUser();

    const item = await create(user, input('n'.repeat(200), { note: 'm'.repeat(2000) }));

    expect(item.name).toHaveLength(200);
    expect(item.note).toHaveLength(2000);
  });
});
