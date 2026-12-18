import pg from 'pg';
import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { UserId } from '../../src/core/shared/ids.ts';
import {
  CUSTOMERS_PAGE_SIZE,
  MAX_CUSTOMER_NAME_LENGTH,
  MAX_CUSTOMER_NOTE_LENGTH,
  MAX_EMAIL_LENGTH,
  RATE_LIMITS,
} from '../../src/shared/limits.ts';
import { accountsSearch } from '../../src/shared/contracts/accounts.ts';
import { check, permissions } from '../../src/shared/permissions.ts';
import { roles } from '../../src/shared/roles.ts';
import { required } from '../auth/harness.ts';
import { createSecurityFixtures } from '../security/fixtures.ts';

// Customers (spec customers, AC-1 to AC-9 and AC-11 to AC-13) against the real stack: Postgres with RLS, Better Auth and
// Mailpit (`pnpm test:db`), no mocks. Real accounts with real sessions; what a test commits belongs to its own account.
// The table object of src/api/db/schema.ts is not used (generated later): direct database access is raw SQL as the owner
// themselves (withUser) or as the migrator. Responses are read with local zod schemas: the test checks the behaviour, not
// the implementation.
const LANG = 180_000;
const t = createSecurityFixtures();
const limitsPool = new pg.Pool({ connectionString: required('MIGRATOR_DATABASE_URL'), max: 1 });
afterAll(async () => {
  await Promise.all([t.close(), limitsPool.end()]);
});

const UUID = '6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b';

interface Account {
  readonly userId: string;
  readonly browser: Parameters<typeof t.callWith>[0];
}

const customerItem = z
  .object({
    id: z.uuid(),
    name: z.string(),
    email: z.string().nullable(),
    note: z.string().nullable(),
    createdAt: z.string().refine((value) => !Number.isNaN(Date.parse(value)), 'not an ISO time'),
  })
  .strict();
const listAnswer = z.object({ items: z.array(customerItem), nextCursor: z.string().nullable() }).strict();
const createAnswer = z.object({ id: z.uuid() }).strict();
const errorBody = z.object({ code: z.string(), requestId: z.string() }).strict();

const newUser = (): Promise<Account> => t.account('user');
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

const call = (who: Account, route: string, body?: unknown) =>
  t.callWith(who.browser, route, body === undefined ? {} : { body });

// The error of a response: status and code; the shape is exactly { code, requestId } (R-SEC-02).
async function failure(response: Response): Promise<{ status: number; code: string }> {
  const body = errorBody.parse(await response.json());
  return { status: response.status, code: body.code };
}
async function expectFailure(response: Response, status: number, code: string): Promise<void> {
  expect(await failure(response)).toStrictEqual({ status, code });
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
const actorOf = (userId: string) => ({ userId: UserId.parse(userId), sessionStrength: 'password' as const });

// The rows of this owner (via RLS as themselves), in the order of the list; time as text so "unchanged" is a comparison.
async function rowsOf(who: Account) {
  const result = await t.withUser(actorOf(who.userId), (tx) =>
    tx.execute(
      sql`select id::text as id, owner_id, name, email, note, created_at::text as created_at
          from public.customers order by created_at desc, id desc`,
    ),
  );
  return rowSchema.array().parse(result.rows);
}

// Many rows in one statement (one transaction: the same created_at, so the cursor must order on id as well).
async function insertMany(who: Account, count: number, prefix: string): Promise<void> {
  await t.withUser(actorOf(who.userId), (tx) =>
    tx.execute(sql`insert into public.customers (name) select ${prefix} || g from generate_series(1, ${count}) g`),
  );
}

// ---------------------------------------------------------------------------------------------------------------------
describe('customers/AC-1: create', { timeout: LANG }, () => {
  test('customers/AC-1: POST with only a name gives 200 with an id; the list holds the customer with email and note null', async () => {
    const user = await newUser();

    const id = await create(user, { name: 'Acme' });

    const { items } = await list(user);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id, name: 'Acme', email: null, note: null });
    const rows = await rowsOf(user);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id, owner_id: user.userId, name: 'Acme', email: null, note: null });
  });

  test.each([
    ['empty strings', { name: 'Acme', email: '', note: '' }],
    ['nulls', { name: 'Acme', email: null, note: null }],
  ])('customers/AC-1: an email and note of %s are stored as null', async (_, body) => {
    const user = await newUser();

    await create(user, body);

    expect((await list(user)).items[0]).toMatchObject({ name: 'Acme', email: null, note: null });
    expect(await rowsOf(user)).toMatchObject([{ email: null, note: null }]);
  });

  test('customers/AC-1: with an email and a note both are stored and returned', async () => {
    const user = await newUser();

    const id = await create(user, { name: 'Acme', email: 'info@acme.test', note: 'Pays late' });

    expect((await list(user)).items).toMatchObject([{ id, name: 'Acme', email: 'info@acme.test', note: 'Pays late' }]);
  });
});

// A syntactically valid address of MAX_EMAIL_LENGTH + 1 characters (short local part, domain labels of at most 63).
function tooLongEmail(): string {
  const domainLength = MAX_EMAIL_LENGTH + 1 - 'a@'.length;
  const labels: string[] = [];
  let left = domainLength;
  while (left > 0) {
    const size = Math.min(63, left > 64 ? 63 : left);
    labels.push('d'.repeat(size));
    left -= size + 1;
  }
  const email = `a@${labels.join('.')}`;
  if (email.length !== MAX_EMAIL_LENGTH + 1) throw new Error(`test helper: ${String(email.length)} characters`);
  return email;
}

describe('customers/AC-2: input', { timeout: LANG }, () => {
  test.each([
    ['an empty name', { name: '' }],
    ['a name of only spaces', { name: '   ' }],
    ['a name of 201 characters', { name: 'a'.repeat(MAX_CUSTOMER_NAME_LENGTH + 1) }],
    ['an invalid email address', { name: 'Acme', email: 'not-an-email' }],
    ['an email address above MAX_EMAIL_LENGTH', { name: 'Acme', email: tooLongEmail() }],
    ['a note of 2001 characters', { name: 'Acme', note: 'a'.repeat(MAX_CUSTOMER_NOTE_LENGTH + 1) }],
    ['a missing name', { email: 'info@acme.test' }],
    ['an extra key id', { name: 'Acme', id: UUID }],
    ['an extra key ownerId', { name: 'Acme', ownerId: 'someone' }],
    ['an extra key createdAt', { name: 'Acme', createdAt: '2020-01-01T00:00:00.000Z' }],
  ])('customers/AC-2: %s gives VALIDATION and no row is added', async (_, body) => {
    const user = await newUser();

    await expectFailure(await call(user, 'POST /api/customers', body), 400, 'VALIDATION');

    expect(await rowsOf(user)).toStrictEqual([]);
  });

  test('customers/AC-2: a name of exactly 200 characters and a note of exactly 2000 characters are accepted and stored unchanged', async () => {
    const user = await newUser();
    const name = 'n'.repeat(MAX_CUSTOMER_NAME_LENGTH);
    const note = 'x'.repeat(MAX_CUSTOMER_NOTE_LENGTH);

    await create(user, { name, note });

    expect(await rowsOf(user)).toMatchObject([{ name, note }]);
  });

  test('customers/AC-2: a name with spaces around it is stored trimmed; an email too; an email of only spaces becomes null; the note is not trimmed', async () => {
    const user = await newUser();

    await create(user, { name: '  Bakker  ', email: ' bakker@test.local ', note: '  keep my spaces ' });
    await create(user, { name: 'Spaces', email: '   ' });

    const rows = await rowsOf(user);
    expect(rows.find((row) => row.name === 'Bakker')).toMatchObject({
      email: 'bakker@test.local',
      note: '  keep my spaces ',
    });
    expect(rows.find((row) => row.name === 'Spaces')).toMatchObject({ email: null });
  });
});

describe('customers/AC-3: pagination', { timeout: LANG }, () => {
  test('customers/AC-3: with limit and nextCursor every customer appears exactly once, newest first, and the last page has nextCursor null', async () => {
    const user = await newUser();
    for (const name of ['one', 'two', 'three', 'four', 'five']) await create(user, { name });
    const expected = (await rowsOf(user)).map((row) => row.id);

    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const page: z.infer<typeof listAnswer> = await list(
        user,
        cursor === null ? '?limit=2' : `?limit=2&cursor=${encodeURIComponent(cursor)}`,
      );
      expect(page.items.length).toBeLessThanOrEqual(2);
      seen.push(...page.items.map((item) => item.id));
      cursor = page.nextCursor;
      pages += 1;
    } while (cursor !== null && pages < 10);

    expect(pages).toBe(3);
    expect(seen).toStrictEqual(expected);
    expect(new Set(seen).size).toBe(5);
  });

  test('customers/AC-3: the default page is CUSTOMERS_PAGE_SIZE; rows with the same created_at are neither skipped nor repeated', async () => {
    const user = await newUser();
    await insertMany(user, CUSTOMERS_PAGE_SIZE + 1, 'same-time-');
    const rows = await rowsOf(user);
    expect(new Set(rows.map((row) => row.created_at)).size).toBe(1);

    const first = await list(user);
    expect(first.items).toHaveLength(CUSTOMERS_PAGE_SIZE);
    expect(first.nextCursor).not.toBeNull();
    const second = await list(user, `?cursor=${encodeURIComponent(first.nextCursor ?? '')}`);

    expect(second.items).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
    expect([...first.items, ...second.items].map((item) => item.id)).toStrictEqual(rows.map((row) => row.id));
  });

  test('customers/AC-3: a list of exactly one page has nextCursor null', async () => {
    const user = await newUser();
    await insertMany(user, CUSTOMERS_PAGE_SIZE, 'exact-');

    const page = await list(user);

    expect(page.items).toHaveLength(CUSTOMERS_PAGE_SIZE);
    expect(page.nextCursor).toBeNull();
  });

  test.each([
    ['a limit above CUSTOMERS_PAGE_SIZE', `?limit=${String(CUSTOMERS_PAGE_SIZE + 1)}`],
    ['a limit of 0', '?limit=0'],
    ['an unknown sort', '?sort=oudste'],
    ['a cursor that is not a cursor', '?cursor=broken'],
    ['an unknown field', '?ownerId=x'],
  ])('customers/AC-3: %s gives VALIDATION', async (_, query) => {
    const user = await newUser();

    await expectFailure(await call(user, `GET /api/customers${query}`), 400, 'VALIDATION');
  });

  test('customers/AC-3: a cursor from another list (the accounts list) gives VALIDATION', async () => {
    const user = await newUser();
    const foreign = accountsSearch.encodeCursor('newest', ['2026-01-01T00:00:00.000Z', UUID]);

    await expectFailure(
      await call(user, `GET /api/customers?cursor=${encodeURIComponent(foreign)}`),
      400,
      'VALIDATION',
    );
  });
});

describe('customers/AC-4: search', { timeout: LANG }, () => {
  test('customers/AC-4: q=100% returns only "Acme 100%" (the percent sign is literal)', async () => {
    const user = await newUser();
    await create(user, { name: 'Acme 100%' });
    await create(user, { name: 'Acme 1000' });
    await create(user, { name: 'Bakker' });

    const { items } = await list(user, `?q=${encodeURIComponent('100%')}`);

    expect(items.map((item) => item.name)).toStrictEqual(['Acme 100%']);
  });

  test('customers/AC-4: q with an underscore and a backslash matches those characters literally', async () => {
    const user = await newUser();
    await create(user, { name: 'a_b' });
    await create(user, { name: 'axb' });
    await create(user, { name: 'c\\d' });
    await create(user, { name: 'cxd' });

    const underscore = await list(user, `?q=${encodeURIComponent('a_b')}`);
    const backslash = await list(user, `?q=${encodeURIComponent('c\\d')}`);

    expect(underscore.items.map((item) => item.name)).toStrictEqual(['a_b']);
    expect(backslash.items.map((item) => item.name)).toStrictEqual(['c\\d']);
  });

  test('customers/AC-4: q searches in the name, case-insensitive, and only among the own customers', async () => {
    const a = await newUser();
    const b = await newUser();
    await create(a, { name: 'Bakker' });
    await create(a, { name: 'Acme', email: 'bakker@test.local', note: 'bakker' });
    await create(b, { name: 'Bakkerij B' });

    const { items } = await list(a, '?q=BAKK');

    expect(items.map((item) => item.name)).toStrictEqual(['Bakker']);
  });
});

describe('customers/AC-5: update', { timeout: LANG }, () => {
  test('customers/AC-5: PATCH with a new name and without email and note gives 200 and the list shows email and note null', async () => {
    const user = await newUser();
    const id = await create(user, { name: 'Old', email: 'old@test.local', note: 'old note' });

    const response = await call(user, `PATCH /api/customers/${id}`, { name: 'New' });

    expect(response.status).toBe(200);
    expect(await response.json()).toBeNull();
    expect((await list(user)).items).toMatchObject([{ id, name: 'New', email: null, note: null }]);
  });

  test('customers/AC-5: PATCH with all three fields changes all three; the id and the creation time stay', async () => {
    const user = await newUser();
    const id = await create(user, { name: 'Old', email: 'old@test.local', note: 'old note' });
    const before = (await rowsOf(user))[0];

    const response = await call(user, `PATCH /api/customers/${id}`, {
      name: ' New ',
      email: 'new@test.local',
      note: 'new note',
    });

    expect(response.status).toBe(200);
    expect(await rowsOf(user)).toStrictEqual([{ ...before, name: 'New', email: 'new@test.local', note: 'new note' }]);
  });

  test.each([
    ['an empty name', { name: '' }],
    ['a name of 201 characters', { name: 'a'.repeat(MAX_CUSTOMER_NAME_LENGTH + 1) }],
    ['an invalid email', { name: 'New', email: 'nope' }],
    ['a note of 2001 characters', { name: 'New', note: 'a'.repeat(MAX_CUSTOMER_NOTE_LENGTH + 1) }],
    ['no name', { email: 'new@test.local' }],
    ['an extra key ownerId', { name: 'New', ownerId: 'someone' }],
    ['an extra key createdAt', { name: 'New', createdAt: '2020-01-01T00:00:00.000Z' }],
  ])('customers/AC-5: %s gives VALIDATION and the customer is unchanged', async (_, body) => {
    const user = await newUser();
    const id = await create(user, { name: 'Old', email: 'old@test.local' });
    const before = await rowsOf(user);

    await expectFailure(await call(user, `PATCH /api/customers/${id}`, body), 400, 'VALIDATION');

    expect(await rowsOf(user)).toStrictEqual(before);
  });
});

describe('customers/AC-6: delete', { timeout: LANG }, () => {
  test('customers/AC-6: DELETE gives 200, the customer is gone and a second DELETE or a PATCH gives NOT_FOUND', async () => {
    const user = await newUser();
    const id = await create(user, { name: 'Gone' });
    const other = await create(user, { name: 'Stays' });

    const response = await call(user, `DELETE /api/customers/${id}`);

    expect(response.status).toBe(200);
    expect(await response.json()).toBeNull();
    expect((await list(user)).items.map((item) => item.id)).toStrictEqual([other]);
    await expectFailure(await call(user, `DELETE /api/customers/${id}`), 404, 'NOT_FOUND');
    await expectFailure(await call(user, `PATCH /api/customers/${id}`, { name: 'Back' }), 404, 'NOT_FOUND');
    expect((await list(user)).items.map((item) => item.id)).toStrictEqual([other]);
  });

  test('customers/AC-6: PATCH and DELETE on an unknown id give NOT_FOUND', async () => {
    const user = await newUser();

    await expectFailure(await call(user, `PATCH /api/customers/${UUID}`, { name: 'x' }), 404, 'NOT_FOUND');
    await expectFailure(await call(user, `DELETE /api/customers/${UUID}`), 404, 'NOT_FOUND');
  });
});

describe('customers/AC-7: isolation between users', { timeout: LANG }, () => {
  async function expectUntouchable(b: Account, a: Account, id: string): Promise<void> {
    const voorA = await rowsOf(a);
    const patchVreemd = await call(b, `PATCH /api/customers/${id}`, { name: 'hacked', email: 'h@test.local' });
    const patchOnbekend = await call(b, `PATCH /api/customers/${UUID}`, { name: 'hacked', email: 'h@test.local' });
    const deleteVreemd = await call(b, `DELETE /api/customers/${id}`);
    const deleteOnbekend = await call(b, `DELETE /api/customers/${UUID}`);

    expect(await failure(patchVreemd)).toStrictEqual({ status: 404, code: 'NOT_FOUND' });
    expect(await failure(patchOnbekend)).toStrictEqual({ status: 404, code: 'NOT_FOUND' });
    expect(await failure(deleteVreemd)).toStrictEqual({ status: 404, code: 'NOT_FOUND' });
    expect(await failure(deleteOnbekend)).toStrictEqual({ status: 404, code: 'NOT_FOUND' });
    expect(await rowsOf(a)).toStrictEqual(voorA);
  }

  test('customers/AC-7: B lists no customer of A, and PATCH and DELETE on the id of A give the same NOT_FOUND as an unknown id; A is unchanged', async () => {
    const a = await newUser();
    const b = await newUser();
    const id = await create(a, { name: 'Of A', email: 'a@test.local', note: 'private' });
    const mine = await create(b, { name: 'Of B' });

    expect((await list(b)).items.map((item) => item.id)).toStrictEqual([mine]);
    expect((await list(b, `?q=${encodeURIComponent('Of A')}`)).items).toStrictEqual([]);
    await expectUntouchable(b, a, id);
    expect((await list(a)).items).toMatchObject([{ id, name: 'Of A', email: 'a@test.local', note: 'private' }]);
  });

  test('customers/AC-7: an admin with MFA sees and touches no customer of another, but does their own', async () => {
    const a = await newUser();
    const admin = await adminMfa();
    const id = await create(a, { name: 'Of A' });

    expect((await list(admin)).items.map((item) => item.id)).not.toContain(id);
    await expectUntouchable(admin, a, id);
    const own = await create(admin, { name: 'Of the admin' });
    expect((await list(admin)).items.map((item) => item.id)).toContain(own);
    expect((await call(admin, `DELETE /api/customers/${own}`)).status).toBe(200);
  });
});

describe('customers/AC-8: session, role and MFA', { timeout: LANG }, () => {
  const routesFor = (id: string) =>
    [
      ['GET /api/customers', undefined],
      ['POST /api/customers', { name: 'Acme' }],
      [`PATCH /api/customers/${id}`, { name: 'Acme' }],
      [`DELETE /api/customers/${id}`, undefined],
    ] as const;

  test('customers/AC-8: without a session all four routes give UNAUTHENTICATED', async () => {
    const nobody = await geenSessie();
    for (const [route, body] of routesFor(UUID)) {
      expect(await failure(await call(nobody, route, body)), route).toStrictEqual({
        status: 401,
        code: 'UNAUTHENTICATED',
      });
    }
  });

  test('customers/AC-8: an admin without MFA gets MFA_REQUIRED on all four routes, also with a valid id of someone else, and nothing changes', async () => {
    const admin = await adminZonderMfa();
    const user = await newUser();
    const id = await create(user, { name: 'Of the user' });
    const voor = await rowsOf(user);

    for (const [route, body] of routesFor(id)) {
      expect(await failure(await call(admin, route, body)), route).toStrictEqual({
        status: 403,
        code: 'MFA_REQUIRED',
      });
    }
    expect(await rowsOf(user)).toStrictEqual(voor);
  });

  test('customers/AC-8: an account without a role gets FORBIDDEN on all four routes', async () => {
    const nobody = await zonderRol();
    for (const [route, body] of routesFor(UUID)) {
      expect(await failure(await call(nobody, route, body)), route).toStrictEqual({ status: 403, code: 'FORBIDDEN' });
    }
  });

  test('customers/AC-8: customers:read and customers:write belong to exactly user and admin', () => {
    for (const permission of ['customers:read', 'customers:write'] as const) {
      expect([...permissions.names]).toContain(permission);
      const allowed = roles.names.filter((role) => check({ role, sessionStrength: 'mfa' }, permission).ok);
      expect([...allowed].sort()).toStrictEqual(['admin', 'user']);
      expect(check({ role: 'admin', sessionStrength: 'password' }, permission)).toStrictEqual({
        ok: false,
        code: 'MFA_REQUIRED',
      });
      expect(check(null, permission)).toStrictEqual({ ok: false, code: 'UNAUTHENTICATED' });
    }
  });
});

describe('customers/AC-9: error order', { timeout: LANG }, () => {
  test('customers/AC-9: no session and an invalid id gives UNAUTHENTICATED', async () => {
    const nobody = await geenSessie();

    await expectFailure(await call(nobody, 'PATCH /api/customers/abc', { name: 'x' }), 401, 'UNAUTHENTICATED');
    await expectFailure(await call(nobody, 'DELETE /api/customers/abc'), 401, 'UNAUTHENTICATED');
  });

  test.each([['abc'], ['..%2F..%2Fx']])(
    'customers/AC-9: a user with the invalid id %s gives VALIDATION on PATCH and DELETE',
    async (id) => {
      const user = await newUser();

      await expectFailure(await call(user, `PATCH /api/customers/${id}`, { name: 'x' }), 400, 'VALIDATION');
      await expectFailure(await call(user, `DELETE /api/customers/${id}`), 400, 'VALIDATION');
    },
  );

  test('customers/AC-9: a user whose rate limit is exceeded and an invalid id gives RATE_LIMITED', async () => {
    const user = await newUser();
    // Every request counts, also a refused one (spec rate-limit/AC-4): after the write limit the next one is blocked
    // before validation.
    for (let i = 0; i < RATE_LIMITS.schrijven; i += 1) {
      expect((await call(user, 'PATCH /api/customers/abc', { name: 'x' })).status).toBe(400);
    }

    await expectFailure(await call(user, 'PATCH /api/customers/abc', { name: 'x' }), 429, 'RATE_LIMITED');
    await expectFailure(await call(user, 'POST /api/customers', { name: 'x' }), 429, 'RATE_LIMITED');
  });

  test('customers/AC-9: an account without a role and a valid input gives FORBIDDEN', async () => {
    const nobody = await zonderRol();

    await expectFailure(await call(nobody, 'POST /api/customers', { name: 'Acme' }), 403, 'FORBIDDEN');
    await expectFailure(await call(nobody, `PATCH /api/customers/${UUID}`, { name: 'Acme' }), 403, 'FORBIDDEN');
  });

  test('customers/AC-9: an admin without MFA and an invalid body gives VALIDATION (validation before MFA); with a valid body MFA_REQUIRED', async () => {
    const admin = await adminZonderMfa();
    const user = await newUser();
    const id = await create(user, { name: 'Of the user' });

    await expectFailure(await call(admin, 'POST /api/customers', { name: '' }), 400, 'VALIDATION');
    await expectFailure(await call(admin, `PATCH /api/customers/${id}`, { email: 'x@test.local' }), 400, 'VALIDATION');
    await expectFailure(await call(admin, `PATCH /api/customers/${id}`, { name: 'New' }), 403, 'MFA_REQUIRED');
  });

  test('customers/AC-9: a user and the valid id of someone else gives NOT_FOUND', async () => {
    const a = await newUser();
    const b = await newUser();
    const id = await create(a, { name: 'Of A' });

    await expectFailure(await call(b, `PATCH /api/customers/${id}`, { name: 'x' }), 404, 'NOT_FOUND');
    await expectFailure(await call(b, `DELETE /api/customers/${id}`), 404, 'NOT_FOUND');
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe('customers/AC-11: the limits equal the CHECKs', { timeout: LANG }, () => {
  // One insert as the user themselves in a transaction that rolls back; gives 'ok' or the sqlstate.
  async function insertState(columns: { name?: string; email?: string | null; note?: string | null }) {
    const client = await limitsPool.connect();
    try {
      await client.query('begin');
      await client.query(
        `insert into better_auth."user" (id, name, email, "emailVerified") values ('customers-limits', 'Limits', 'customers-limits@test.local', true)`,
      );
      await client.query('set local role app_authenticated');
      await client.query("select set_config('app.user_id', 'customers-limits', true)");
      await client.query('insert into public.customers (name, email, note) values ($1, $2, $3)', [
        columns.name ?? 'n',
        columns.email ?? null,
        columns.note ?? null,
      ]);
      return 'ok';
    } catch (error) {
      const parsed = z.object({ code: z.string() }).safeParse(error);
      return parsed.success ? parsed.data.code : 'unknown';
    } finally {
      await client.query('rollback').catch(() => undefined);
      client.release();
    }
  }

  test('customers/AC-11: the CHECKs on name, email and note name MAX_CUSTOMER_NAME_LENGTH, MAX_EMAIL_LENGTH and MAX_CUSTOMER_NOTE_LENGTH', async () => {
    const { rows } = await limitsPool.query<{ def: string }>(
      "select pg_get_constraintdef(oid) as def from pg_constraint where conrelid = 'public.customers'::regclass and contype = 'c'",
    );
    const defs = rows.map((row) => row.def);

    for (const [column, limit] of [
      ['name', MAX_CUSTOMER_NAME_LENGTH],
      ['email', MAX_EMAIL_LENGTH],
      ['note', MAX_CUSTOMER_NOTE_LENGTH],
    ] as const) {
      expect(
        defs.filter((def) => def.includes(column) && def.includes(`<= ${String(limit)}`)),
        column,
      ).toHaveLength(1);
    }
  });

  test('customers/AC-11: a name of exactly MAX_CUSTOMER_NAME_LENGTH succeeds, one more and an empty name fail with 23514', async () => {
    expect(await insertState({ name: 'a'.repeat(MAX_CUSTOMER_NAME_LENGTH) })).toBe('ok');
    expect(await insertState({ name: 'a'.repeat(MAX_CUSTOMER_NAME_LENGTH + 1) })).toBe('23514');
    expect(await insertState({ name: '' })).toBe('23514');
  });

  test('customers/AC-11: an email of exactly MAX_EMAIL_LENGTH succeeds, one more fails with 23514', async () => {
    expect(await insertState({ email: 'a'.repeat(MAX_EMAIL_LENGTH) })).toBe('ok');
    expect(await insertState({ email: 'a'.repeat(MAX_EMAIL_LENGTH + 1) })).toBe('23514');
  });

  test('customers/AC-11: a note of exactly MAX_CUSTOMER_NOTE_LENGTH succeeds, one more fails with 23514', async () => {
    expect(await insertState({ note: 'a'.repeat(MAX_CUSTOMER_NOTE_LENGTH) })).toBe('ok');
    expect(await insertState({ note: 'a'.repeat(MAX_CUSTOMER_NOTE_LENGTH + 1) })).toBe('23514');
  });
});

describe('customers/AC-12: deleting an account', { timeout: LANG }, () => {
  // Count rows under FORCE RLS as owner: inside a transaction that rolls back, FORCE is off for a while.
  async function countOf(ownerId: string): Promise<number> {
    const client = await t.migrator.connect();
    try {
      await client.query('begin');
      await client.query('alter table public.customers no force row level security');
      const { rows } = await client.query('select count(*)::int as n from public.customers where owner_id = $1', [
        ownerId,
      ]);
      return z.object({ n: z.number() }).parse(rows[0]).n;
    } finally {
      await client.query('rollback').catch(() => undefined);
      client.release();
    }
  }

  test('customers/AC-12: after the admin deletes the account of A no customer of A is left and those of B remain', async () => {
    const a = await newUser();
    const b = await newUser();
    const admin = await adminMfa();
    for (const name of ['a-one', 'a-two', 'a-three']) await create(a, { name });
    for (const name of ['b-one', 'b-two']) await create(b, { name });
    expect(await countOf(a.userId)).toBe(3);

    const response = await call(admin, `DELETE /api/accounts/${a.userId}`);

    expect(response.status, await response.clone().text()).toBe(200);
    expect(await countOf(a.userId)).toBe(0);
    expect(await countOf(b.userId)).toBe(2);
    expect((await list(b)).items.map((item) => item.name).sort()).toStrictEqual(['b-one', 'b-two']);
  });
});

describe('customers/AC-13: the export', { timeout: LANG }, () => {
  const exportBody = z.looseObject({ app: z.record(z.string(), z.unknown()) });
  const exported = z.array(
    z
      .object({ name: z.string(), email: z.string().nullable(), note: z.string().nullable(), createdAt: z.string() })
      .strict(),
  );

  async function exportOf(who: Account) {
    const response = await call(who, 'GET /api/me/export');
    expect(response.status, await response.clone().text()).toBe(200);
    const text = await response.text();
    return { text, customers: exported.parse(exportBody.parse(JSON.parse(text)).app['customers']) };
  }

  test('customers/AC-13: app.customers holds exactly the customers of A with name, email, note and createdAt, and none of B', async () => {
    const a = await newUser();
    const b = await newUser();
    await create(a, { name: 'a-full', email: 'a@test.local', note: 'a note' });
    await create(a, { name: 'a-bare' });
    await create(b, { name: 'b-secret', email: 'b-secret@test.local', note: 'b secret note' });

    const { text, customers } = await exportOf(a);

    expect([...customers].sort((x, y) => x.name.localeCompare(y.name))).toMatchObject([
      { name: 'a-bare', email: null, note: null },
      { name: 'a-full', email: 'a@test.local', note: 'a note' },
    ]);
    for (const customer of customers) expect(Number.isNaN(Date.parse(customer.createdAt))).toBe(false);
    for (const secret of ['b-secret', 'b secret note']) expect(text).not.toContain(secret);
    expect((await exportOf(b)).customers.map((customer) => customer.name)).toStrictEqual(['b-secret']);
  });

  test('customers/AC-13: without customers app.customers is an empty list', async () => {
    const user = await newUser();

    expect((await exportOf(user)).customers).toStrictEqual([]);
  });
});
