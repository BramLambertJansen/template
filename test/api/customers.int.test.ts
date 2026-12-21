import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { UserId } from '../../src/core/shared/ids.ts';
import { createSecurityFixtures } from '../security/fixtures.ts';

// Customers (spec customers, AC-1 to AC-7) against the real stack (Postgres with RLS, Better Auth, Mailpit): real
// accounts with real sessions; what a test commits belongs to its own account. Responses are read with local zod schemas
// (no import of the contract): the test checks the behaviour, not the implementation. Limits are literal here (200,
// 2000, 254); test/datapad/customers-limits.int.test.ts proves the equality with the CHECKs and src/shared/limits.ts.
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
const customerItem = z
  .object({
    id: z.uuid(),
    name: z.string(),
    email: z.string().nullable(),
    note: z.string().nullable(),
    createdAt: iso,
  })
  .strict();
type Customer = z.infer<typeof customerItem>;
const listAnswer = z.looseObject({ items: z.array(customerItem), nextCursor: z.string().nullable() });
const errorBody = z.object({ code: z.string(), requestId: z.string() }).strict();

const call = (who: Account, route: string, body?: unknown) =>
  t.callWith(who.browser, route, body === undefined ? {} : { body });

// The error of a response: status and code, and the shape is exactly { code, requestId } (R-SEC-02).
async function failure(response: Response): Promise<{ status: number; code: string }> {
  const body = errorBody.parse(await response.json());
  return { status: response.status, code: body.code };
}

async function expectFailure(response: Response, status: number, code: string): Promise<void> {
  expect(await failure(response)).toStrictEqual({ status, code });
}

const valid = (extra: Record<string, unknown> = {}) => ({
  name: 'Acme BV',
  email: 'info@acme.example',
  note: 'Pays within 30 days',
  ...extra,
});

async function create(who: Account, body: Record<string, unknown> = valid()): Promise<Customer> {
  const response = await call(who, 'POST /api/customers', body);
  expect(response.status, await response.clone().text()).toBe(200);
  return customerItem.parse(await response.json());
}

async function listAll(who: Account, query = ''): Promise<z.infer<typeof listAnswer>> {
  const response = await call(who, `GET /api/customers${query}`);
  expect(response.status, await response.clone().text()).toBe(200);
  return listAnswer.parse(await response.json());
}

const rowSchema = z.object({
  id: z.string(),
  owner_id: z.string(),
  name: z.string(),
  email: z.string().nullable(),
  note: z.string().nullable(),
  created_at: z.string(),
});
type Row = z.infer<typeof rowSchema>;

const actorOf = (userId: string) => ({ userId: UserId.parse(userId), sessionStrength: 'password' as const });

// The rows of this owner (via RLS as themselves), time as text so "unchanged" is a comparison.
async function rowsOf(who: Account): Promise<Row[]> {
  const result = await t.withUser(actorOf(who.userId), (tx) =>
    tx.execute(
      sql`select id::text as id, owner_id, name, email, note, created_at::text as created_at
          from public.customers order by created_at, id`,
    ),
  );
  return rowSchema.array().parse(result.rows);
}

const once = <T>(make: () => Promise<T>) => {
  let promise: Promise<T> | undefined;
  return () => (promise ??= make());
};
const newUser = (): Promise<Account> => t.account('user');
const adminMfa = once(async () => {
  const admin = await t.account('admin');
  await t.enableTotp(admin.browser);
  return admin;
});
const adminZonderMfa = once(() => t.account('admin'));
const zonderRol = once(() => t.actor('zonderRol', 'lezen'));
const geenSessie = once(() => t.actor('geenSessie', 'lezen'));

// ---------------------------------------------------------------------------------------------------------------------
describe('customers/AC-1: create', { timeout: LANG }, () => {
  test('customers/AC-1: a user creates a customer: the response has the trimmed name, email, note, id and createdAt, and it is the first item of the list', async () => {
    const user = await newUser();
    await create(user, valid({ name: 'Older customer', email: null, note: null }));

    const response = await call(user, 'POST /api/customers', valid({ name: '  Acme BV  ' }));
    expect(response.status, await response.clone().text()).toBe(200);
    const item = customerItem.parse(await response.json());

    expect(item).toMatchObject({ name: 'Acme BV', email: 'info@acme.example', note: 'Pays within 30 days' });
    expect(item.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    const list = await listAll(user);
    expect(list.items[0]).toStrictEqual(item);
    expect(list.items).toHaveLength(2);
    expect((await rowsOf(user)).map((row) => row.owner_id)).toStrictEqual([user.userId, user.userId]);
  });

  test('customers/AC-1: email and note may be null; the keys are still in the response', async () => {
    const user = await newUser();

    const item = await create(user, valid({ email: null, note: null }));

    expect(item).toMatchObject({ name: 'Acme BV', email: null, note: null });
    expect(Object.keys(item).sort()).toStrictEqual(['createdAt', 'email', 'id', 'name', 'note']);
  });

  test('customers/AC-1: two customers with the same name and email are two rows (nothing is unique)', async () => {
    const user = await newUser();

    const [een, twee] = [await create(user), await create(user)];

    expect(een.id).not.toBe(twee.id);
    expect((await listAll(user)).items.map((item) => item.id)).toStrictEqual([twee.id, een.id]);
  });
});

describe('customers/AC-2: input', { timeout: LANG }, () => {
  const longEmail = (total: number) => {
    // local part 64, labels of 63, 63 and the rest: a valid address of exactly `total` characters.
    const rest = total - (64 + 1 + 63 + 1 + 63 + 1);
    return `${'a'.repeat(64)}@${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(rest)}`;
  };

  const slecht: readonly (readonly [string, Record<string, unknown>])[] = [
    ['an empty name', valid({ name: '' })],
    ['a whitespace-only name', valid({ name: '   \t ' })],
    ['a name of 201 characters', valid({ name: 'n'.repeat(201) })],
    ['an invalid email', valid({ email: 'not-an-email' })],
    ['an email of 255 characters', valid({ email: longEmail(255) })],
    ['a note of 2001 characters', valid({ note: 'x'.repeat(2001) })],
    ['an empty note', valid({ note: '' })],
    ['a whitespace-only note', valid({ note: '  \n ' })],
    ['an unknown field ownerId', valid({ ownerId: 'someone-else' })],
    ['an unknown field owner_id', valid({ owner_id: 'someone-else' })],
    ['an unknown field createdAt', valid({ createdAt: '2020-01-01T00:00:00Z' })],
    ['an unknown field extra', valid({ extra: 1 })],
    ['an email that is not a string', valid({ email: 5 })],
  ];

  test.each(slecht)('customers/AC-2: create with %s gives VALIDATION and no row', async (_naam, body) => {
    const user = await newUser();

    await expectFailure(await call(user, 'POST /api/customers', body), 400, 'VALIDATION');

    expect(await rowsOf(user)).toStrictEqual([]);
  });

  test('customers/AC-2: create with an id in the body, or without the key email or note, gives VALIDATION and no row', async () => {
    const user = await newUser();

    await expectFailure(await call(user, 'POST /api/customers', valid({ id: UUID })), 400, 'VALIDATION');
    await expectFailure(await call(user, 'POST /api/customers', { name: 'No email', note: null }), 400, 'VALIDATION');
    await expectFailure(await call(user, 'POST /api/customers', { name: 'No note', email: null }), 400, 'VALIDATION');
    expect(await rowsOf(user)).toStrictEqual([]);
  });

  test.each(slecht)(
    'customers/AC-2: update with %s gives VALIDATION and the row stays unchanged',
    async (_naam, body) => {
      const user = await newUser();
      const own = await create(user);
      const voor = await rowsOf(user);

      await expectFailure(await call(user, `PATCH /api/customers/${own.id}`, body), 400, 'VALIDATION');

      expect(await rowsOf(user)).toStrictEqual(voor);
    },
  );

  test('customers/AC-2: update without the key email or note gives VALIDATION (no partial update)', async () => {
    const user = await newUser();
    const own = await create(user);
    const voor = await rowsOf(user);

    await expectFailure(await call(user, `PATCH /api/customers/${own.id}`, { name: 'New' }), 400, 'VALIDATION');
    await expectFailure(
      await call(user, `PATCH /api/customers/${own.id}`, { name: 'New', email: null }),
      400,
      'VALIDATION',
    );

    expect(await rowsOf(user)).toStrictEqual(voor);
  });

  test('customers/AC-2: exactly 200 characters of name, 2000 of note and 254 of email are allowed, on create and on update', async () => {
    const user = await newUser();
    const body = { name: 'n'.repeat(200), email: longEmail(254), note: 'x'.repeat(2000) };

    const made = await create(user, body);
    expect(made).toMatchObject(body);

    const own = await create(user);
    const response = await call(user, `PATCH /api/customers/${own.id}`, body);
    expect(response.status, await response.clone().text()).toBe(200);
    expect(customerItem.parse(await response.json())).toMatchObject(body);
  });
});

describe('customers/AC-3: list, cursor and search', { timeout: LANG }, () => {
  test('customers/AC-3: with limit 2 the newest two come first and nextCursor gives the third, without duplicates or gaps', async () => {
    const user = await newUser();
    const eerste = await create(user, valid({ name: 'First' }));
    const tweede = await create(user, valid({ name: 'Second' }));
    const derde = await create(user, valid({ name: 'Third' }));

    const een = await listAll(user, '?limit=2');
    expect(een.items.map((item) => item.id)).toStrictEqual([derde.id, tweede.id]);
    expect(een.nextCursor).not.toBeNull();

    const twee = await listAll(user, `?limit=2&cursor=${encodeURIComponent(een.nextCursor ?? '')}`);
    expect(twee.items.map((item) => item.id)).toStrictEqual([eerste.id]);
    expect(twee.nextCursor).toBeNull();
  });

  test('customers/AC-3: without limit the list is complete for a small list and has no nextCursor', async () => {
    const user = await newUser();
    await create(user, valid({ name: 'Only' }));

    const list = await listAll(user);

    expect(list.items).toHaveLength(1);
    expect(list.nextCursor).toBeNull();
  });

  test('customers/AC-3: q finds a customer by part of the name', async () => {
    const user = await newUser();
    await create(user, valid({ name: 'Bakkerij Jansen' }));
    await create(user, valid({ name: 'Slagerij de Vries' }));

    const found = await listAll(user, `?q=${encodeURIComponent('Jans')}`);

    expect(found.items.map((item) => item.name)).toStrictEqual(['Bakkerij Jansen']);
    expect((await listAll(user, `?q=${encodeURIComponent('nothing-like-this')}`)).items).toStrictEqual([]);
  });

  test('customers/AC-3: q treats % and _ literally', async () => {
    const user = await newUser();
    await create(user, valid({ name: '100% real' }));
    await create(user, valid({ name: 'a_b' }));
    await create(user, valid({ name: 'axb' }));
    await create(user, valid({ name: 'plain' }));

    const percent = await listAll(user, `?q=${encodeURIComponent('%')}`);
    const underscore = await listAll(user, `?q=${encodeURIComponent('_')}`);

    expect(percent.items.map((item) => item.name)).toStrictEqual(['100% real']);
    expect(underscore.items.map((item) => item.name)).toStrictEqual(['a_b']);
  });

  test('customers/AC-3: a tampered cursor, an unknown query field and limit 0 give VALIDATION', async () => {
    const user = await newUser();

    await expectFailure(await call(user, 'GET /api/customers?cursor=broken'), 400, 'VALIDATION');
    await expectFailure(await call(user, 'GET /api/customers?ownerId=x'), 400, 'VALIDATION');
    await expectFailure(await call(user, 'GET /api/customers?limit=0'), 400, 'VALIDATION');
  });

  test('customers/AC-3: the cursor of A does not give B the customers of A', async () => {
    const [a, b] = [await newUser(), await newUser()];
    await create(a, valid({ name: 'A one' }));
    await create(a, valid({ name: 'A two' }));
    await create(b, valid({ name: 'B one' }));
    const cursor = (await listAll(a, '?limit=1')).nextCursor;
    expect(cursor).not.toBeNull();

    const page = await listAll(b, `?cursor=${encodeURIComponent(cursor ?? '')}`);

    expect(page.items.map((item) => item.name)).not.toContain('A one');
    expect(page.items.map((item) => item.name)).not.toContain('A two');
  });
});

describe('customers/AC-4: update', { timeout: LANG }, () => {
  test('customers/AC-4: the owner updates with a new name and email null, note null: response and list show it and createdAt is unchanged', async () => {
    const user = await newUser();
    const own = await create(user);

    const response = await call(user, `PATCH /api/customers/${own.id}`, {
      name: '  New name  ',
      email: null,
      note: null,
    });

    expect(response.status, await response.clone().text()).toBe(200);
    const item = customerItem.parse(await response.json());
    expect(item).toStrictEqual({ id: own.id, name: 'New name', email: null, note: null, createdAt: own.createdAt });
    const list = await listAll(user);
    expect(list.items).toStrictEqual([item]);
  });

  test('customers/AC-4: update replaces all three fields: a new email and note come through', async () => {
    const user = await newUser();
    const own = await create(user, valid({ email: null, note: null }));

    const response = await call(user, `PATCH /api/customers/${own.id}`, {
      name: 'Renamed',
      email: 'new@acme.example',
      note: 'New note',
    });

    expect(customerItem.parse(await response.json())).toMatchObject({
      id: own.id,
      name: 'Renamed',
      email: 'new@acme.example',
      note: 'New note',
      createdAt: own.createdAt,
    });
  });
});

describe('customers/AC-5: delete', { timeout: LANG }, () => {
  test('customers/AC-5: the owner deletes a customer: it is no longer in the list and a second DELETE gives NOT_FOUND', async () => {
    const user = await newUser();
    const keep = await create(user, valid({ name: 'Stays' }));
    const gone = await create(user, valid({ name: 'Goes' }));

    const response = await call(user, `DELETE /api/customers/${gone.id}`);

    expect(response.status, await response.clone().text()).toBe(200);
    expect(await response.json()).toBeNull();
    expect((await listAll(user)).items.map((item) => item.id)).toStrictEqual([keep.id]);
    await expectFailure(await call(user, `DELETE /api/customers/${gone.id}`), 404, 'NOT_FOUND');
    await expectFailure(await call(user, `PATCH /api/customers/${gone.id}`, valid()), 404, 'NOT_FOUND');
    expect(await rowsOf(user)).toHaveLength(1);
  });
});

describe('customers/AC-6: the customers of someone else', { timeout: LANG }, () => {
  test('customers/AC-6: for update and delete of a customer of A, B gets the same status and code (NOT_FOUND) as for an unknown uuid; the row of A is unchanged', async () => {
    const [a, b] = [await newUser(), await newUser()];
    const { id } = await create(a);
    const voorA = await rowsOf(a);

    for (const [route, body] of [
      ['PATCH', valid({ name: 'Taken over' })],
      ['DELETE', undefined],
    ] as const) {
      const echt = await call(b, `${route} /api/customers/${id}`, body);
      const leeg = await call(b, `${route} /api/customers/${UUID}`, body);
      expect(await failure(echt), `${route} foreign id`).toStrictEqual({ status: 404, code: 'NOT_FOUND' });
      expect(await failure(leeg), `${route} unknown id`).toStrictEqual({ status: 404, code: 'NOT_FOUND' });
    }

    expect((await listAll(b)).items).toStrictEqual([]);
    expect(await rowsOf(a)).toStrictEqual(voorA);
    expect((await listAll(a)).items.map((item) => item.id)).toStrictEqual([id]);
  });

  test('customers/AC-6: an admin with MFA sees and touches no customers of another (NOT_FOUND), but does an own customer', async () => {
    const user = await newUser();
    const admin = await adminMfa();
    const { id } = await create(user);
    const voor = await rowsOf(user);

    await expectFailure(await call(admin, `PATCH /api/customers/${id}`, valid()), 404, 'NOT_FOUND');
    await expectFailure(await call(admin, `DELETE /api/customers/${id}`), 404, 'NOT_FOUND');
    await expectFailure(await call(admin, `DELETE /api/customers/${UUID}`), 404, 'NOT_FOUND');

    expect((await listAll(admin)).items.map((item) => item.id)).not.toContain(id);
    expect(await rowsOf(user)).toStrictEqual(voor);
    const own = await create(admin, valid({ name: 'Admin own' }));
    expect((await listAll(admin)).items.map((item) => item.id)).toContain(own.id);
    expect((await call(admin, `DELETE /api/customers/${own.id}`)).status).toBe(200);
  });
});

describe('customers/AC-7: roles, MFA, session and the :id', { timeout: LANG }, () => {
  const routes = [
    ['POST /api/customers', valid()],
    ['GET /api/customers', undefined],
    [`PATCH /api/customers/${UUID}`, valid()],
    [`DELETE /api/customers/${UUID}`, undefined],
  ] as const;

  const verboden = [
    { naam: 'without a session', wie: geenSessie, status: 401, code: 'UNAUTHENTICATED' },
    { naam: 'an account without a role', wie: zonderRol, status: 403, code: 'FORBIDDEN' },
    { naam: 'an admin without MFA', wie: adminZonderMfa, status: 403, code: 'MFA_REQUIRED' },
  ] as const;

  test.each(verboden)(
    'customers/AC-7: $naam: all four routes with valid input give the fixed code',
    async ({ wie, status, code }) => {
      const account = await wie();
      for (const [route, body] of routes) {
        expect(await failure(await call(account, route, body)), route).toStrictEqual({ status, code });
      }
    },
  );

  test('customers/AC-7: the forbidden roles created no row', async () => {
    const accounts = [await zonderRol(), await adminZonderMfa()];
    for (const account of accounts) {
      await call(account, 'POST /api/customers', valid());
      expect(await rowsOf(account)).toStrictEqual([]);
    }
  });

  test.each(['abc', '..%2Fx', '%2e%2e%2fetc', `${UUID}x`])(
    'customers/AC-7: a user with the :id %s gets VALIDATION on PATCH and DELETE',
    async (id) => {
      const user = await newUser();
      const own = await create(user);

      await expectFailure(await call(user, `PATCH /api/customers/${id}`, valid()), 400, 'VALIDATION');
      await expectFailure(await call(user, `DELETE /api/customers/${id}`), 400, 'VALIDATION');

      expect((await listAll(user)).items.map((item) => item.id)).toStrictEqual([own.id]);
    },
  );

  test('customers/AC-7: an admin with MFA is allowed on all four routes (own customers)', async () => {
    const admin = await adminMfa();
    const own = await create(admin, valid({ name: 'Admin customer' }));

    expect((await listAll(admin)).items.map((item) => item.id)).toContain(own.id);
    expect((await call(admin, `PATCH /api/customers/${own.id}`, valid({ name: 'Renamed' }))).status).toBe(200);
    expect((await call(admin, `DELETE /api/customers/${own.id}`)).status).toBe(200);
  });
});
