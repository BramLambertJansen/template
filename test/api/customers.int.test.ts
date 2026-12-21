import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { UserId } from '../../src/core/shared/ids.ts';
import { MAX_EMAIL_LENGTH } from '../../src/core/shared/limits.ts';
import { CUSTOMER_NAME_MAX_LENGTH, CUSTOMER_NOTE_MAX_LENGTH, CUSTOMERS_PAGE_SIZE } from '../../src/shared/limits.ts';
import { Browser } from '../auth/harness.ts';
import { createAccountTestApp } from './account-harness.ts';

// Customers (spec customers, AC-1 to AC-8): list, create, partial update and delete against the real stack (Postgres with
// RLS, Better Auth). Real accounts with real sessions; what a test commits belongs to its own accounts. Responses are read
// with local zod schemas (no import of the contract): the test checks the behaviour, not the implementation. The rows are
// read back as the owner through withUser (RLS), not through a Drizzle table (src/api/db/schema.ts gets `customers` only
// after pnpm db:generate).
const LANG = 120_000;
const t = createAccountTestApp();
afterAll(async () => {
  await t.close();
});

const UUID = '6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b';

interface Account {
  readonly userId: string;
  readonly browser: Browser;
}

const newUser = (): Promise<Account> => t.account('user');

const call = (who: Account | { readonly browser: Browser }, route: string, body?: unknown) =>
  t.callWith(who.browser, route, body === undefined ? {} : { body });

const iso = z.string().refine((value) => !Number.isNaN(Date.parse(value)) && /(Z|[+-]\d\d:?\d\d)$/.test(value), {
  message: 'not an ISO 8601 time with a time zone',
});
const customerItem = z
  .object({
    id: z.uuid(),
    name: z.string(),
    email: z.string().nullable(),
    note: z.string().nullable(),
    createdAt: iso,
  })
  .strict();
const listAnswer = z.looseObject({ items: z.array(customerItem), nextCursor: z.string().nullable() });
const createAnswer = z.object({ id: z.uuid() }).strict();
const errorBody = z.object({ code: z.string(), requestId: z.string() }).strict();

// The error of a response: status and code; the shape is exactly { code, requestId } (R-SEC-02).
async function expectFailure(response: Response, status: number, code: string): Promise<void> {
  const body = errorBody.parse(await response.json());
  expect({ status: response.status, code: body.code }).toStrictEqual({ status, code });
}

async function expectOkNull(response: Response): Promise<void> {
  expect(response.status, await response.clone().text()).toBe(200);
  expect(await response.json()).toBeNull();
}

async function create(who: Account, body: Record<string, unknown>): Promise<string> {
  const response = await call(who, 'POST /api/customers', body);
  expect(response.status, await response.clone().text()).toBe(200);
  return createAnswer.parse(await response.json()).id;
}

async function list(who: Account, query = ''): Promise<z.infer<typeof listAnswer>> {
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

// The rows of this owner (via RLS as themselves): all columns, time as text so "unchanged" is a comparison.
async function rowsOf(who: Account, where = sql`true`): Promise<Row[]> {
  const result = await t.withUser(actorOf(who.userId), (tx) =>
    tx.execute(
      sql`select id::text as id, owner_id, name, email, note, created_at::text as created_at
          from public.customers where ${where} order by created_at, id`,
    ),
  );
  return rowSchema.array().parse(result.rows);
}

const rowOf = async (who: Account, id: string): Promise<Row | undefined> => (await rowsOf(who, sql`id = ${id}`))[0];

// An admin with MFA, an admin without MFA, once per file.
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

// ---------------------------------------------------------------------------------------------------------------------
describe('customers/AC-1: the list is newest first, paginated and only the own rows', { timeout: LANG }, () => {
  test('customers/AC-1: limit=2 gives the two newest of A with a nextCursor, then the oldest with nextCursor null; no duplicates, nothing of B', async () => {
    const [a, b] = [await newUser(), await newUser()];
    const first = await create(a, { name: 'A first' });
    await create(b, { name: 'B only' });
    const second = await create(a, { name: 'A second' });
    const third = await create(a, { name: 'A third' });

    const page1 = await list(a, '?limit=2');
    expect(page1.items.map((item) => item.id)).toStrictEqual([third, second]);
    expect(page1.nextCursor).not.toBeNull();
    const [newest, middle] = page1.items;
    expect(Date.parse(newest?.createdAt ?? '')).toBeGreaterThanOrEqual(Date.parse(middle?.createdAt ?? ''));

    const page2 = await list(a, `?limit=2&cursor=${encodeURIComponent(page1.nextCursor ?? '')}`);
    expect(page2.items.map((item) => item.id)).toStrictEqual([first]);
    expect(page2.nextCursor).toBeNull();

    const seen = [...page1.items, ...page2.items].map((item) => item.id);
    expect(new Set(seen).size).toBe(3);
    expect([...page1.items, ...page2.items].map((item) => item.name)).not.toContain('B only');
    expect((await list(b)).items.map((item) => item.name)).toStrictEqual(['B only']);
  });

  test('customers/AC-1: without limit the list holds all own rows, newest first, and the items have the item shape', async () => {
    const a = await newUser();
    await create(a, { name: 'One', email: 'one@jansen.test', note: 'n1' });
    await create(a, { name: 'Two' });

    const { items, nextCursor } = await list(a);

    expect(items.map((item) => item.name)).toStrictEqual(['Two', 'One']);
    expect(items[1]).toMatchObject({ email: 'one@jansen.test', note: 'n1' });
    expect(items[0]).toMatchObject({ email: null, note: null });
    expect(nextCursor).toBeNull();
  });

  test('customers/AC-1: a broken or foreign cursor, an unknown sort and a limit outside 1 to CUSTOMERS_PAGE_SIZE give VALIDATION', async () => {
    const a = await newUser();
    await create(a, { name: 'One' });
    for (const query of [
      '?cursor=broken',
      `?cursor=${encodeURIComponent('x'.repeat(40))}`,
      '?sort=oudste',
      '?limit=0',
      `?limit=${String(CUSTOMERS_PAGE_SIZE + 1)}`,
      '?ownerId=x',
    ]) {
      await expectFailure(await call(a, `GET /api/customers${query}`), 400, 'VALIDATION');
    }
    expect((await call(a, `GET /api/customers?limit=${String(CUSTOMERS_PAGE_SIZE)}`)).status).toBe(200);
  });
});

describe('customers/AC-2: create', { timeout: LANG }, () => {
  test('customers/AC-2: name, email and note give { id }, an own row and the list shows it first with these values', async () => {
    const a = await newUser();
    await create(a, { name: 'Older customer' });

    const response = await call(a, 'POST /api/customers', {
      name: 'Jansen BV',
      email: 'info@jansen.test',
      note: 'Belt op maandag',
    });
    expect(response.status, await response.clone().text()).toBe(200);
    const { id } = createAnswer.parse(await response.json());

    expect(await rowOf(a, id)).toMatchObject({
      owner_id: a.userId,
      name: 'Jansen BV',
      email: 'info@jansen.test',
      note: 'Belt op maandag',
    });
    const first = (await list(a)).items[0];
    expect(first).toMatchObject({ id, name: 'Jansen BV', email: 'info@jansen.test', note: 'Belt op maandag' });
  });

  test('customers/AC-2: only { name }, or email and note null, store null for email and note', async () => {
    const a = await newUser();
    const onlyName = await create(a, { name: 'Only name' });
    const explicitNull = await create(a, { name: 'Explicit null', email: null, note: null });

    for (const id of [onlyName, explicitNull]) {
      expect(await rowOf(a, id), id).toMatchObject({ email: null, note: null });
    }
    const items = (await list(a)).items;
    expect(items.find((item) => item.id === onlyName)).toMatchObject({ email: null, note: null });
    expect(items.find((item) => item.id === explicitNull)).toMatchObject({ email: null, note: null });
  });

  test('customers/AC-2: a name of exactly 200 and a note of exactly 2000 characters are accepted', async () => {
    const a = await newUser();
    const name = 'n'.repeat(CUSTOMER_NAME_MAX_LENGTH);
    const note = 'o'.repeat(CUSTOMER_NOTE_MAX_LENGTH);

    const id = await create(a, { name, note });

    expect(await rowOf(a, id)).toMatchObject({ name, note });
  });

  test('customers/AC-2: the spaces around the name are trimmed', async () => {
    const a = await newUser();

    const id = await create(a, { name: '   Jansen BV  ' });

    expect(await rowOf(a, id)).toMatchObject({ name: 'Jansen BV' });
  });
});

describe('customers/AC-3: invalid input on create', { timeout: LANG }, () => {
  const tooLongEmail = `${'a'.repeat(MAX_EMAIL_LENGTH + 1 - '@jansen.test'.length)}@jansen.test`;
  const cases: readonly (readonly [string, Record<string, unknown>])[] = [
    ['an empty name', { name: '' }],
    ['a name of only spaces', { name: '   ' }],
    ['a name of 201 characters', { name: 'n'.repeat(CUSTOMER_NAME_MAX_LENGTH + 1) }],
    ['a name that is not a string', { name: 12 }],
    ['no name', { email: 'info@jansen.test' }],
    ['an email without an address shape', { name: 'x', email: 'geen-adres' }],
    ['an email of 255 characters', { name: 'x', email: tooLongEmail }],
    ['a note of 2001 characters', { name: 'x', note: 'o'.repeat(CUSTOMER_NOTE_MAX_LENGTH + 1) }],
    ['an unknown field', { name: 'x', extra: 1 }],
    ['an owner_id of another', { name: 'x', owner_id: 'someone-else' }],
    ['an ownerId of another', { name: 'x', ownerId: 'someone-else' }],
    ['a chosen id', { name: 'x', id: UUID }],
    ['a chosen createdAt', { name: 'x', createdAt: '2020-01-01T00:00:00Z' }],
  ];

  test('customers/AC-3: the invalid email of 255 characters really has 255 characters', () => {
    expect(tooLongEmail).toHaveLength(MAX_EMAIL_LENGTH + 1);
  });

  test.each(cases)('customers/AC-3: %s gives VALIDATION and no row', async (_naam, body) => {
    const a = await newUser();

    await expectFailure(await call(a, 'POST /api/customers', body), 400, 'VALIDATION');

    expect(await rowsOf(a)).toStrictEqual([]);
  });
});

describe('customers/AC-4: partial update', { timeout: LANG }, () => {
  const full = { name: 'Jansen BV', email: 'info@jansen.test', note: 'Belt op maandag' };

  test('customers/AC-4: patching only { name } changes the name and leaves email and note', async () => {
    const a = await newUser();
    const id = await create(a, full);

    await expectOkNull(await call(a, `PATCH /api/customers/${id}`, { name: 'Jansen Holding' }));

    expect(await rowOf(a, id)).toMatchObject({ name: 'Jansen Holding', email: full.email, note: full.note });
    expect((await list(a)).items[0]).toMatchObject({ id, name: 'Jansen Holding', email: full.email, note: full.note });
  });

  test('customers/AC-4: patching { email: null, note: null } clears both and leaves the name', async () => {
    const a = await newUser();
    const id = await create(a, full);

    await expectOkNull(await call(a, `PATCH /api/customers/${id}`, { email: null, note: null }));

    expect(await rowOf(a, id)).toMatchObject({ name: full.name, email: null, note: null });
  });

  test('customers/AC-4: patching email and note to new values changes them', async () => {
    const a = await newUser();
    const id = await create(a, { name: 'Jansen BV' });

    await expectOkNull(await call(a, `PATCH /api/customers/${id}`, { email: 'nieuw@jansen.test', note: 'Nieuw' }));

    expect(await rowOf(a, id)).toMatchObject({ name: 'Jansen BV', email: 'nieuw@jansen.test', note: 'Nieuw' });
  });

  test.each([
    ['a body without any field', {}],
    ['an empty name', { name: '' }],
    ['a name of only spaces', { name: '   ' }],
    ['a name of 201 characters', { name: 'n'.repeat(CUSTOMER_NAME_MAX_LENGTH + 1) }],
    ['an invalid email', { email: 'geen-adres' }],
    ['a note of 2001 characters', { note: 'o'.repeat(CUSTOMER_NOTE_MAX_LENGTH + 1) }],
    ['an unknown field', { name: 'Changed', extra: 1 }],
    ['an owner_id', { name: 'Changed', owner_id: 'someone-else' }],
    ['a valid field next to an invalid one', { name: 'Changed', email: 'geen-adres' }],
  ])('customers/AC-4: %s gives VALIDATION and the row stays unchanged', async (_naam, body) => {
    const a = await newUser();
    const id = await create(a, full);
    const before = await rowOf(a, id);

    await expectFailure(await call(a, `PATCH /api/customers/${id}`, body), 400, 'VALIDATION');

    expect(await rowOf(a, id)).toStrictEqual(before);
  });
});

describe('customers/AC-5: delete', { timeout: LANG }, () => {
  test('customers/AC-5: deleting gives null and the row is gone; a second delete gives NOT_FOUND; the other rows stay', async () => {
    const a = await newUser();
    const keep = await create(a, { name: 'Stays' });
    const gone = await create(a, { name: 'Goes' });

    await expectOkNull(await call(a, `DELETE /api/customers/${gone}`));

    expect(await rowOf(a, gone)).toBeUndefined();
    expect((await list(a)).items.map((item) => item.id)).toStrictEqual([keep]);
    await expectFailure(await call(a, `DELETE /api/customers/${gone}`), 404, 'NOT_FOUND');
    expect(await rowOf(a, keep)).toMatchObject({ name: 'Stays' });
  });

  test('customers/AC-5: patching a deleted or unknown id gives NOT_FOUND', async () => {
    const a = await newUser();
    const gone = await create(a, { name: 'Goes' });
    await expectOkNull(await call(a, `DELETE /api/customers/${gone}`));

    await expectFailure(await call(a, `PATCH /api/customers/${gone}`, { name: 'Late' }), 404, 'NOT_FOUND');
    await expectFailure(await call(a, `PATCH /api/customers/${UUID}`, { name: 'Late' }), 404, 'NOT_FOUND');
    await expectFailure(await call(a, `DELETE /api/customers/${UUID}`), 404, 'NOT_FOUND');
  });
});

describe('customers/AC-6: the rows of someone else do not exist', { timeout: LANG }, () => {
  test('customers/AC-6: A patches and deletes a customer of B: NOT_FOUND, the same as for an unknown id, and B is unchanged', async () => {
    const [a, b] = [await newUser(), await newUser()];
    const id = await create(b, { name: 'Of B', email: 'b@jansen.test', note: 'secret' });
    const before = await rowsOf(b);

    for (const [route, body] of [
      [`PATCH /api/customers/${id}`, { name: 'Hacked' }],
      [`PATCH /api/customers/${id}`, { email: null, note: null }],
      [`DELETE /api/customers/${id}`, undefined],
      [`PATCH /api/customers/${UUID}`, { name: 'Hacked' }],
      [`DELETE /api/customers/${UUID}`, undefined],
    ] as const) {
      await expectFailure(await call(a, route, body), 404, 'NOT_FOUND');
    }

    expect(await rowsOf(b)).toStrictEqual(before);
    expect((await list(a)).items).toStrictEqual([]);
  });

  test("customers/AC-6: an admin with MFA gets NOT_FOUND too, and the list of the admin holds only the admin's own customers", async () => {
    const [admin, b] = [await adminMfa(), await newUser()];
    const id = await create(b, { name: 'Of B' });
    const before = await rowsOf(b);
    const own = await create(admin, { name: 'Of the admin' });

    await expectFailure(await call(admin, `PATCH /api/customers/${id}`, { name: 'Hacked' }), 404, 'NOT_FOUND');
    await expectFailure(await call(admin, `DELETE /api/customers/${id}`), 404, 'NOT_FOUND');

    expect(await rowsOf(b)).toStrictEqual(before);
    const ids = (await list(admin)).items.map((item) => item.id);
    expect(ids).toContain(own);
    expect(ids).not.toContain(id);
    expect(await rowsOf(admin, sql`owner_id <> ${admin.userId}`)).toStrictEqual([]);
  });
});

describe('customers/AC-7: an :id that is not a uuid', { timeout: LANG }, () => {
  test.each(['abc', '..%2F..%2Fx'])('customers/AC-7: patch and delete of %s give VALIDATION', async (id) => {
    const a = await newUser();
    const own = await create(a, { name: 'Own' });
    const before = await rowsOf(a);

    await expectFailure(await call(a, `PATCH /api/customers/${id}`, { name: 'Valid body' }), 400, 'VALIDATION');
    await expectFailure(await call(a, `DELETE /api/customers/${id}`), 400, 'VALIDATION');

    expect(await rowsOf(a)).toStrictEqual(before);
    expect(await rowOf(a, own)).toBeDefined();
  });
});

describe('customers/AC-8: the order of the checks (session, validation, MFA, owner)', { timeout: LANG }, () => {
  test('customers/AC-8: without a session an invalid :id gives UNAUTHENTICATED, and so does every route with valid input', async () => {
    const nobody = { browser: new Browser(t.app) };

    await expectFailure(await call(nobody, 'PATCH /api/customers/abc', { name: 'x' }), 401, 'UNAUTHENTICATED');
    await expectFailure(await call(nobody, 'DELETE /api/customers/abc'), 401, 'UNAUTHENTICATED');
    for (const [route, body] of [
      ['GET /api/customers', undefined],
      ['POST /api/customers', { name: 'x' }],
      [`PATCH /api/customers/${UUID}`, { name: 'x' }],
      [`DELETE /api/customers/${UUID}`, undefined],
    ] as const) {
      await expectFailure(await call(nobody, route, body), 401, 'UNAUTHENTICATED');
    }
  });

  test('customers/AC-8: an admin without MFA and an invalid :id gives VALIDATION (validation before MFA)', async () => {
    const admin = await adminZonderMfa();

    await expectFailure(await call(admin, 'PATCH /api/customers/abc', { name: 'x' }), 400, 'VALIDATION');
    await expectFailure(await call(admin, 'DELETE /api/customers/abc'), 400, 'VALIDATION');
  });

  test('customers/AC-8: an admin without MFA gets MFA_REQUIRED on every route with valid input, also for a valid :id of someone else', async () => {
    const [admin, b] = [await adminZonderMfa(), await newUser()];
    const id = await create(b, { name: 'Of B' });
    const before = await rowsOf(b);

    for (const [route, body] of [
      ['GET /api/customers', undefined],
      ['POST /api/customers', { name: 'x' }],
      [`PATCH /api/customers/${id}`, { name: 'x' }],
      [`DELETE /api/customers/${id}`, undefined],
      [`PATCH /api/customers/${UUID}`, { name: 'x' }],
      [`DELETE /api/customers/${UUID}`, undefined],
    ] as const) {
      await expectFailure(await call(admin, route, body), 403, 'MFA_REQUIRED');
    }

    expect(await rowsOf(b)).toStrictEqual(before);
    expect(await rowsOf(admin)).toStrictEqual([]);
  });

  test('customers/AC-8: a user with a valid :id of someone else and an invalid body gets VALIDATION, not NOT_FOUND; the row stays unchanged', async () => {
    const [a, b] = [await newUser(), await newUser()];
    const id = await create(b, { name: 'Of B' });
    const before = await rowsOf(b);

    for (const body of [{ name: '' }, {}, { name: 'x', extra: 1 }, { email: 'geen-adres' }]) {
      await expectFailure(await call(a, `PATCH /api/customers/${id}`, body), 400, 'VALIDATION');
    }
    // And with a valid body the same row is NOT_FOUND (the contrast that makes the order visible).
    await expectFailure(await call(a, `PATCH /api/customers/${id}`, { name: 'Valid' }), 404, 'NOT_FOUND');

    expect(await rowsOf(b)).toStrictEqual(before);
  });
});
