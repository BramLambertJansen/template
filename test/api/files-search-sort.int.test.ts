import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { UserId } from '../../src/core/shared/ids.ts';
import { MAX_FILENAME_LENGTH, MAX_SEARCH_LENGTH } from '../../src/core/shared/limits.ts';
import { APP_ORIGIN } from '../auth/harness.ts';
import { createSecurityFixtures } from '../security/fixtures.ts';
import { createLocalFiles } from '../support/files.ts';

// File storage, part D (spec bestandsopslag, AC-34 and AC-35): search and sort of GET /api/files against the real stack
// (Postgres with RLS, Better Auth) and the real local adapter. Rows are seeded directly as the owner, each in its own
// transaction, so created_at differs per row and "equal names: newest first" is testable. Responses are read with local
// zod schemas (no import of the contract): the test checks behaviour, not implementation.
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

const actorOf = (userId: string) => ({ userId: UserId.parse(userId), sessionStrength: 'password' as const });
const call = (who: Account, route: string) => t.callWith(who.browser, route, {});

// One row as the owner: insert, and for 'ready' the update that completes it (as `complete` does).
async function seed(who: Account, filename: string, status: 'ready' | 'pending' = 'ready'): Promise<string> {
  return t.withUser(actorOf(who.userId), async (tx) => {
    const inserted =
      await tx.execute(sql`insert into public.files (filename, content_type, size_bytes, upload_expires_at)
      values (${filename}, 'application/pdf', 1024, now() + interval '1 day') returning id::text as id`);
    const [row] = z.array(z.object({ id: z.uuid() })).parse(inserted.rows);
    if (row === undefined) throw new Error('insert gaf geen rij');
    if (status === 'ready') {
      await tx.execute(sql`update public.files set status = 'ready', upload_expires_at = null, completed_at = now()
        where id = ${row.id}`);
    }
    return row.id;
  });
}

async function list(who: Account, query = '') {
  const response = await call(who, `GET /api/files${query}`);
  expect(response.status, await response.clone().text()).toBe(200);
  return listAnswer.parse(await response.json());
}

async function expectValidation(response: Response): Promise<void> {
  const body = errorBody.parse(await response.json());
  expect({ status: response.status, code: body.code }).toStrictEqual({ status: 400, code: 'VALIDATION' });
}

const names = async (who: Account, query: string) => (await list(who, query)).items.map((item) => item.filename);

// Every page of a sort with this limit, in the order received.
async function pageThrough(who: Account, sort: string, limit: number) {
  const seen: { id: string; filename: string }[] = [];
  let cursor: string | null = null;
  let pages = 0;
  do {
    const query: string = `?sort=${sort}&limit=${String(limit)}${cursor === null ? '' : `&cursor=${encodeURIComponent(cursor)}`}`;
    const page = await list(who, query);
    expect(page.items.length).toBeLessThanOrEqual(limit);
    seen.push(...page.items);
    cursor = page.nextCursor;
    pages += 1;
    expect(pages).toBeLessThan(50);
  } while (cursor !== null);
  return seen;
}

describe('files/AC-34: search on file name', { timeout: LANG }, () => {
  test('files/AC-34: q matches part of the name without regard to case, only own ready files, and % _ and \\ are literal', async () => {
    const a = await t.account('user');
    const b = await t.account('user');
    // Created in this order, so newest first is the reverse.
    await seed(a, 'Offerte-2026.pdf');
    await seed(a, 'jaarverslag.pdf');
    await seed(a, '50%_korting.pdf');
    await seed(a, 'a\\b.pdf');
    await seed(a, 'offerte-concept.pdf', 'pending');
    await seed(b, 'offerte-b.pdf');

    expect(await names(a, '?q=OFFERTE')).toStrictEqual(['Offerte-2026.pdf']);
    expect(await names(a, `?q=${encodeURIComponent('%_')}`)).toStrictEqual(['50%_korting.pdf']);
    expect(await names(a, `?q=${encodeURIComponent('\\')}`)).toStrictEqual(['a\\b.pdf']);
    expect(await names(a, '?q=')).toStrictEqual(['a\\b.pdf', '50%_korting.pdf', 'jaarverslag.pdf', 'Offerte-2026.pdf']);
  });

  test('files/AC-34: a q longer than MAX_SEARCH_LENGTH gives VALIDATION', async () => {
    const a = await t.account('user');
    await expectValidation(await call(a, `GET /api/files?q=${'x'.repeat(MAX_SEARCH_LENGTH + 1)}`));
    // Control: exactly MAX_SEARCH_LENGTH is fine.
    await list(a, `?q=${'x'.repeat(MAX_SEARCH_LENGTH)}`);
  });
});

describe('files/AC-35: sort by name', { timeout: LANG }, () => {
  // Names of ASCII letters without punctuation, so every collation gives the same order. 'alpine' (user B) sorts between
  // the alpha group and the beta group.
  async function seedSet() {
    const a = await t.account('user');
    const b = await t.account('user');
    const created: string[] = [];
    // Index n in `created` is the n-th created file of A (0 = oldest).
    for (const name of ['beta', 'Alpha', 'alpha', 'Beta', 'alpha', 'Charlie', 'beta'])
      created.push(await seed(a, name));
    await seed(b, 'alpine');
    return { a, b, created };
  }

  // Expected order, written out: name A-Z without regard to case, equal names newest first (a higher creation index is newer).
  const EXPECTED_NAMES = ['alpha', 'alpha', 'Alpha', 'beta', 'Beta', 'beta', 'Charlie'];
  const EXPECTED_CREATION_INDEX = [4, 2, 1, 6, 3, 0, 5];

  test.each([1, 2, 25])(
    'files/AC-35: paging sort=name-asc with limit=%i gives every file of A once, B never, in the expected order',
    async (limit) => {
      const { a, created } = await seedSet();
      const seen = await pageThrough(a, 'name-asc', limit);

      expect(seen.map((item) => item.filename)).toStrictEqual(EXPECTED_NAMES);
      expect(seen.map((item) => item.id)).toStrictEqual(EXPECTED_CREATION_INDEX.map((index) => created[index]));
    },
  );

  test('files/AC-35: one page with the default limit gives the same order, and omitting sort still gives newest first', async () => {
    const { a, created } = await seedSet();

    const one = await list(a, '?sort=name-asc');
    expect(one.nextCursor).toBeNull();
    expect(one.items.map((item) => item.id)).toStrictEqual(EXPECTED_CREATION_INDEX.map((index) => created[index]));

    const newest = await list(a);
    expect(newest.items.map((item) => item.id)).toStrictEqual([6, 5, 4, 3, 2, 1, 0].map((index) => created[index]));
    expect((await list(a, '?sort=newest')).items.map((item) => item.id)).toStrictEqual(
      newest.items.map((item) => item.id),
    );
  });

  test('files/AC-35: q and sort=name-asc together search and sort, also while paging', async () => {
    const { a, created } = await seedSet();

    const found = await list(a, '?q=ALPHA&sort=name-asc');
    expect(found.items.map((item) => item.id)).toStrictEqual([4, 2, 1].map((index) => created[index]));

    const first = await list(a, '?q=eta&sort=name-asc&limit=2');
    expect(first.items.map((item) => item.id)).toStrictEqual([6, 3].map((index) => created[index]));
    expect(first.nextCursor).not.toBeNull();
    const second = await list(a, `?q=eta&sort=name-asc&limit=2&cursor=${encodeURIComponent(first.nextCursor ?? '')}`);
    expect(second.items.map((item) => item.id)).toStrictEqual([created[0]]);
    expect(second.nextCursor).toBeNull();
  });

  test('files/AC-35: sort=nieuwste gives VALIDATION', async () => {
    const a = await t.account('user');
    await expectValidation(await call(a, 'GET /api/files?sort=nieuwste'));
  });

  test('files/AC-35: a cursor of one sort with the other sort gives VALIDATION', async () => {
    const { a } = await seedSet();
    const newest = (await list(a, '?sort=newest&limit=1')).nextCursor;
    const byName = (await list(a, '?sort=name-asc&limit=1')).nextCursor;
    expect(newest).not.toBeNull();
    expect(byName).not.toBeNull();

    await expectValidation(await call(a, `GET /api/files?sort=name-asc&cursor=${encodeURIComponent(newest ?? '')}`));
    await expectValidation(await call(a, `GET /api/files?sort=newest&cursor=${encodeURIComponent(byName ?? '')}`));
    // Control: each cursor works with its own sort.
    await list(a, `?sort=newest&cursor=${encodeURIComponent(newest ?? '')}`);
    await list(a, `?sort=name-asc&cursor=${encodeURIComponent(byName ?? '')}`);
  });

  test('files/AC-35: names of MAX_FILENAME_LENGTH fit in the cursor and page correctly', async () => {
    const a = await t.account('user');
    const first = await seed(a, 'a'.repeat(MAX_FILENAME_LENGTH));
    const second = await seed(a, 'B'.repeat(MAX_FILENAME_LENGTH));

    const seen = await pageThrough(a, 'name-asc', 1);
    expect(seen.map((item) => item.id)).toStrictEqual([first, second]);
  });
});
