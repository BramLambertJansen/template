import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { encodeCursor } from '../../src/core/shared/cursor.ts';
import { UserId } from '../../src/core/shared/ids.ts';
import { MAX_CURSOR_LENGTH, MAX_FILENAME_LENGTH, MAX_SEARCH_LENGTH } from '../../src/core/shared/limits.ts';
import { APP_ORIGIN } from '../auth/harness.ts';
import { createSecurityFixtures } from '../security/fixtures.ts';
import { createLocalFiles } from '../support/files.ts';

// File storage, part D (spec bestandsopslag, AC-34 and AC-35): search on the file name and sort "name-asc" against the
// real stack. Rows are inserted directly as the owner (one transaction per batch, so a batch shares one created_at and
// a later batch is newer); the answers are read with local zod schemas and the expected order is computed in the test
// from the rows in the database, not from the implementation.
const LANG = 120_000;
const files = createLocalFiles(APP_ORIGIN);
const t = createSecurityFixtures(undefined, files);
afterAll(async () => {
  await t.close();
});

interface Account {
  readonly userId: string;
  readonly browser: Parameters<typeof t.callWith>[0];
}

const fileItem = z.looseObject({ id: z.uuid(), filename: z.string() });
const listAnswer = z.looseObject({ items: z.array(fileItem), nextCursor: z.string().nullable() });
const errorBody = z.object({ code: z.string(), requestId: z.string() }).strict();
const rowSchema = z.object({ id: z.string(), filename: z.string(), created_at: z.string() });
type Row = z.infer<typeof rowSchema>;

const actorOf = (userId: string) => ({ userId: UserId.parse(userId), sessionStrength: 'password' as const });
const newUser = (): Promise<Account> => t.account('user');
const call = (who: Account, route: string) => t.callWith(who.browser, route, {});

// One transaction per batch: equal created_at inside the batch. With ready the rows of this owner that are still pending
// become ready, so seed the pending rows last.
async function seed(who: Account, names: readonly string[], ready = true): Promise<void> {
  await t.withUser(actorOf(who.userId), async (tx) => {
    for (const filename of names) {
      await tx.execute(sql`insert into public.files (filename, content_type, size_bytes, upload_expires_at)
        values (${filename}, 'application/pdf', 1024, now() + interval '1 day')`);
    }
    if (ready) {
      await tx.execute(sql`update public.files set status = 'ready', upload_expires_at = null, completed_at = now()
        where status = 'pending'`);
    }
  });
}

async function readyRows(who: Account): Promise<Row[]> {
  const result = await t.withUser(actorOf(who.userId), (tx) =>
    tx.execute(
      sql`select id::text as id, filename, created_at::text as created_at from public.files where status = 'ready'`,
    ),
  );
  return rowSchema.array().parse(result.rows);
}

async function list(who: Account, query = ''): Promise<z.infer<typeof listAnswer>> {
  const response = await call(who, `GET /api/files${query}`);
  expect(response.status, await response.clone().text()).toBe(200);
  return listAnswer.parse(await response.json());
}

async function expectValidation(response: Response): Promise<void> {
  const body = errorBody.parse(await response.json());
  expect({ status: response.status, code: body.code }).toStrictEqual({ status: 400, code: 'VALIDATION' });
}

const names = (page: { items: readonly { filename: string }[] }) => page.items.map((item) => item.filename);

// Every page of a list with limit 2, in order.
async function paged(who: Account, params: string): Promise<z.infer<typeof fileItem>[]> {
  const seen: z.infer<typeof fileItem>[] = [];
  let cursor: string | null = null;
  let pages = 0;
  do {
    const query: string = `?${params}&limit=2${cursor === null ? '' : `&cursor=${encodeURIComponent(cursor)}`}`;
    const page = await list(who, query);
    expect(page.items.length).toBeLessThanOrEqual(2);
    seen.push(...page.items);
    cursor = page.nextCursor;
    pages += 1;
  } while (cursor !== null && pages < 30);
  expect(cursor).toBeNull();
  return seen;
}

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
// name-asc: lower(filename) ascending, then created_at descending, then id descending.
const nameOrder = (a: Row, b: Row) =>
  byText(a.filename.toLowerCase(), b.filename.toLowerCase()) ||
  byText(b.created_at, a.created_at) ||
  byText(b.id, a.id);
const newestOrder = (a: Row, b: Row) => byText(b.created_at, a.created_at) || byText(b.id, a.id);

describe('files/AC-34: search on the file name', { timeout: LANG }, () => {
  test('files/AC-34: q finds a part of the name case-insensitively, only own ready files, and %, _ and \\ match only themselves', async () => {
    const a = await newUser();
    const b = await newUser();
    await seed(a, ['Offerte.pdf', 'factuur.pdf', '100%_korting.pdf', 'a_b.pdf', 'axb.pdf', 'back\\slash.pdf']);
    await seed(b, ['offerte-van-b.pdf', 'a_b-van-b.pdf']);
    // Pending rows last: they must never show up.
    await seed(a, ['offerte-pending.pdf'], false);

    expect(names(await list(a, '?q=OFF'))).toStrictEqual(['Offerte.pdf']);
    expect(names(await list(a, '?q=offerte'))).toStrictEqual(['Offerte.pdf']);
    expect(names(await list(a, `?q=${encodeURIComponent('%')}`))).toStrictEqual(['100%_korting.pdf']);
    expect(names(await list(a, `?q=${encodeURIComponent('_')}`)).sort()).toStrictEqual(['100%_korting.pdf', 'a_b.pdf']);
    expect(names(await list(a, `?q=${encodeURIComponent('a_b')}`))).toStrictEqual(['a_b.pdf']);
    expect(names(await list(a, `?q=${encodeURIComponent('\\')}`))).toStrictEqual(['back\\slash.pdf']);
    expect(names(await list(a, '?q=nothing-like-this'))).toStrictEqual([]);
    expect(names(await list(b, '?q=offerte'))).toStrictEqual(['offerte-van-b.pdf']);
  });

  test('files/AC-34: a q of only spaces gives the whole list and a q above MAX_SEARCH_LENGTH gives VALIDATION', async () => {
    const user = await newUser();
    await seed(user, ['one.pdf', 'two.pdf', 'three.pdf']);

    const all = await list(user);
    expect(all.items).toHaveLength(3);
    expect((await list(user, '?q=%20%20%20')).items.map((item) => item.id)).toStrictEqual(
      all.items.map((item) => item.id),
    );
    await expectValidation(await call(user, `GET /api/files?q=${'a'.repeat(MAX_SEARCH_LENGTH + 1)}`));
  });
});

describe('files/AC-35: sort by name', { timeout: LANG }, () => {
  async function seedMixed(): Promise<Account> {
    const user = await newUser();
    // Names that differ in case, equal names, and equal times inside a batch (the id decides there).
    await seed(user, ['alpha.pdf', 'Alpha.pdf', 'ALPHA.pdf']);
    await seed(user, ['bravo.pdf', 'Bravo.pdf']);
    await seed(user, ['charlie.pdf', 'alpha.pdf', 'Echo.pdf', 'delta.pdf', 'echo.pdf']);
    return user;
  }

  test('files/AC-35: name-asc orders A-Z without regard to case, equal names newest first, then id descending; without sort it is newest first', async () => {
    const user = await seedMixed();
    const rows = await readyRows(user);
    expect(rows).toHaveLength(10);

    const byName = await list(user, '?sort=name-asc');
    expect(byName.items.map((item) => item.id)).toStrictEqual([...rows].sort(nameOrder).map((row) => row.id));
    expect(names(byName).map((name) => name.toLowerCase())).toStrictEqual(
      names(byName)
        .map((name) => name.toLowerCase())
        .sort(byText),
    );

    const expectedNewest = [...rows].sort(newestOrder).map((row) => row.id);
    expect((await list(user)).items.map((item) => item.id)).toStrictEqual(expectedNewest);
    expect((await list(user, '?sort=nieuwste')).items.map((item) => item.id)).toStrictEqual(expectedNewest);
  });

  test('files/AC-35: paging with limit and cursor gives each file once in the order of one long page, for both sorts, with and without q', async () => {
    const user = await seedMixed();
    for (const q of ['', '&q=a']) {
      for (const sort of ['nieuwste', 'name-asc']) {
        const params = `sort=${sort}${q}`;
        const long = (await list(user, `?${params}`)).items.map((item) => item.id);
        const pages = (await paged(user, params)).map((item) => item.id);
        expect(new Set(pages).size, params).toBe(pages.length);
        expect(pages, params).toStrictEqual(long);
        expect(long.length, params).toBeGreaterThan(q === '' ? 9 : 3);
      }
    }
  });

  test('files/AC-35: a cursor of the other sort, a tampered cursor or an unknown sort gives VALIDATION', async () => {
    const user = await seedMixed();
    const newestCursor = (await list(user, '?limit=2')).nextCursor;
    const nameCursor = (await list(user, '?sort=name-asc&limit=2')).nextCursor;
    expect(newestCursor).not.toBeNull();
    expect(nameCursor).not.toBeNull();

    await expectValidation(
      await call(user, `GET /api/files?sort=name-asc&cursor=${encodeURIComponent(newestCursor ?? '')}`),
    );
    await expectValidation(
      await call(user, `GET /api/files?sort=nieuwste&cursor=${encodeURIComponent(nameCursor ?? '')}`),
    );
    await expectValidation(await call(user, 'GET /api/files?sort=name-asc&cursor=broken'));
    await expectValidation(
      await call(
        user,
        `GET /api/files?sort=name-asc&cursor=${encodeURIComponent(encodeCursor(['name-asc', 'alpha.pdf', 'not-a-time', 'not-a-uuid']))}`,
      ),
    );
    await expectValidation(await call(user, 'GET /api/files?sort=oldest'));
  });
});

describe('files/AC-36: a name-asc cursor at the maximum name length', { timeout: LANG }, () => {
  test('files/AC-36: a name of MAX_FILENAME_LENGTH characters that all need JSON escaping pages through the route', async () => {
    const user = await newUser();
    const longest = `${'"'.repeat(MAX_FILENAME_LENGTH - 4)}.pdf`;
    expect(longest).toHaveLength(MAX_FILENAME_LENGTH);
    await seed(user, [longest, 'zulu.pdf']);

    const first = await list(user, '?sort=name-asc&limit=1');
    expect(names(first)).toStrictEqual([longest]);
    expect(first.nextCursor).not.toBeNull();
    expect(first.nextCursor?.length ?? 0).toBeLessThanOrEqual(MAX_CURSOR_LENGTH);

    const second = await list(user, `?sort=name-asc&limit=1&cursor=${encodeURIComponent(first.nextCursor ?? '')}`);
    expect(names(second)).toStrictEqual(['zulu.pdf']);
    expect(second.nextCursor).toBeNull();
  });
});
