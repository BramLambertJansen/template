import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { encodeCursor } from '../../src/core/shared/cursor.ts';
import { MAX_FILENAME_LENGTH, MAX_SEARCH_LENGTH } from '../../src/core/shared/limits.ts';
import { APP_ORIGIN } from '../auth/harness.ts';
import { createSecurityFixtures } from '../security/fixtures.ts';
import { createLocalFiles } from '../support/files.ts';

// File storage, part D (spec bestandsopslag, files/AC-34 to files/AC-38): search and sort on GET /api/files against the
// real stack. Rows are written directly, because created_at is a column default: only this way are times distinct or
// equal on purpose.
const t = createSecurityFixtures(undefined, createLocalFiles(APP_ORIGIN));
afterAll(async () => {
  await t.close();
});

type Account = Awaited<ReturnType<typeof t.account>>;

const at = (second: number) => `2026-03-01T10:00:${String(second).padStart(2, '0')}.000000+00:00`;

interface Row {
  readonly name: string;
  readonly createdAt: string;
  readonly status?: 'ready' | 'pending';
}

// As owner of the table, with FORCE temporarily off inside one transaction (like test/jobs/files-delete-blobs).
async function insert(who: Account, rows: readonly Row[]): Promise<string[]> {
  const client = await t.migrator.connect();
  try {
    await client.query('begin');
    await client.query('alter table public.files no force row level security');
    const ids: string[] = [];
    for (const row of rows) {
      const ready = (row.status ?? 'ready') === 'ready';
      const result = await client.query(
        `insert into public.files
           (owner_id, filename, content_type, size_bytes, created_at, status, completed_at, upload_expires_at)
         values ($1, $2, 'application/pdf', 3, $3, $4, $5, $6) returning id`,
        [
          who.userId,
          row.name,
          row.createdAt,
          ready ? 'ready' : 'pending',
          ready ? row.createdAt : null,
          ready ? null : '2030-01-01T00:00:00Z',
        ],
      );
      ids.push(z.object({ id: z.uuid() }).parse(result.rows[0]).id);
    }
    await client.query('alter table public.files force row level security');
    await client.query('commit');
    return ids;
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}

const listAnswer = z.object({
  items: z.array(z.looseObject({ id: z.uuid(), filename: z.string() })),
  nextCursor: z.string().nullable(),
});

const get = (who: Account, query: Record<string, string>) =>
  t.callWith(who.browser, `GET /api/files?${new URLSearchParams(query).toString()}`);

async function page(who: Account, query: Record<string, string> = {}) {
  const response = await get(who, query);
  expect(response.status, await response.clone().text()).toBe(200);
  return listAnswer.parse(await response.json());
}

const names = async (who: Account, query: Record<string, string> = {}) =>
  (await page(who, query)).items.map((item) => item.filename);

// All pages in order; bounded, so a cursor that does not advance fails instead of looping.
async function walk(who: Account, query: Record<string, string>) {
  const items: { id: string; filename: string }[] = [];
  let cursor: string | null = null;
  for (let step = 0; step < 20; step += 1) {
    const result: z.infer<typeof listAnswer> = await page(who, cursor === null ? query : { ...query, cursor });
    items.push(...result.items);
    cursor = result.nextCursor;
    if (cursor === null) return items;
  }
  throw new Error('the list did not end');
}

async function expectInvalid(who: Account, query: Record<string, string>): Promise<void> {
  const response = await get(who, query);
  const body = z
    .object({ code: z.string(), requestId: z.string() })
    .strict()
    .parse(await response.json());
  expect([response.status, body.code], JSON.stringify(query)).toStrictEqual([400, 'VALIDATION']);
}

describe.each(['newest', 'name-asc'])('files/AC-34: search with sort=%s', (sort) => {
  test('files/AC-34: q matches part of the name ignoring case, in own ready files only', async () => {
    const who = await t.account('user');
    const other = await t.account('user');
    await insert(who, [
      { name: 'Offerte.pdf', createdAt: at(1) },
      { name: 'factuur.pdf', createdAt: at(2) },
      { name: 'oude offerte.pdf', createdAt: at(3) },
      { name: 'offerte bezig.pdf', createdAt: at(4), status: 'pending' },
    ]);
    await insert(other, [{ name: 'offerte ander.pdf', createdAt: at(5) }]);
    const expected = sort === 'newest' ? ['oude offerte.pdf', 'Offerte.pdf'] : ['Offerte.pdf', 'oude offerte.pdf'];

    expect(await names(who, { q: 'OFFERTE', sort })).toStrictEqual(expected);
  });

  test.each([
    ['%', 'korting 50%.pdf'],
    ['_', 'a_b.pdf'],
    ['\\', 'map\\bestand.pdf'],
  ])('files/AC-34: %s in q matches literally', async (q, expected) => {
    const who = await t.account('user');
    await insert(who, [
      { name: 'korting 50%.pdf', createdAt: at(1) },
      { name: 'a_b.pdf', createdAt: at(2) },
      { name: 'map\\bestand.pdf', createdAt: at(3) },
      { name: 'axb.pdf', createdAt: at(4) },
    ]);

    expect(await names(who, { q, sort })).toStrictEqual([expected]);
  });
});

describe('files/AC-35: newest', () => {
  test('files/AC-35: newest and no sort give newest first', async () => {
    const who = await t.account('user');
    await insert(who, [
      { name: 'b.pdf', createdAt: at(2) },
      { name: 'c.pdf', createdAt: at(1) },
      { name: 'a.pdf', createdAt: at(3) },
    ]);

    expect(await names(who)).toStrictEqual(['a.pdf', 'b.pdf', 'c.pdf']);
    expect(await names(who, { sort: 'newest' })).toStrictEqual(['a.pdf', 'b.pdf', 'c.pdf']);
  });

  test('files/AC-35: the old value nieuwste gives VALIDATION, as sort and in a cursor', async () => {
    const who = await t.account('user');

    await expectInvalid(who, { sort: 'nieuwste' });
    await expectInvalid(who, { cursor: encodeCursor(['nieuwste', at(1), randomUUID()]) });
  });
});

describe('files/AC-36: name order', () => {
  test('files/AC-36: name-asc ignores case; equal names go newest first, then by id descending', async () => {
    const who = await t.account('user');
    const ids = await insert(who, [
      { name: 'Beta.pdf', createdAt: at(1) },
      { name: 'alfa.pdf', createdAt: at(2) },
      { name: 'ALFA.pdf', createdAt: at(3) },
      { name: 'Alfa.pdf', createdAt: at(2) },
    ]);
    const tie = [ids[1] ?? '', ids[3] ?? ''].sort().reverse();

    const result = await page(who, { sort: 'name-asc' });
    expect(result.items.map((item) => item.id)).toStrictEqual([ids[2], ...tie, ids[0]]);
  });
});

describe('files/AC-37: pages', () => {
  // Limit 2: in both orders a page boundary falls on a row named "same", between equal names and between equal times.
  // The OLDER pending file and the older file of another user carry that name: they show up if the next-page condition
  // lets go of the owner or status filter. The "zzzz" file sorts after the boundary in both orders and does not match q.
  test.each([
    ['newest', true],
    ['newest', false],
    ['name-asc', true],
    ['name-asc', false],
  ])('files/AC-37: sort=%s, with q: %s, gives every matching row once, in order', async (sort, withQ) => {
    const who = await t.account('user');
    const other = await t.account('user');
    const stem = randomUUID().slice(0, 8);
    const ids = await insert(who, [
      { name: `${stem} same.pdf`, createdAt: at(10) },
      { name: `${stem} SAME.pdf`, createdAt: at(10) },
      { name: `${stem} Same.pdf`, createdAt: at(10) },
      { name: `${stem} same.pdf`, createdAt: at(20) },
      { name: `${stem} aaa.pdf`, createdAt: at(3) },
      { name: `${stem} zzz.pdf`, createdAt: at(30) },
      { name: 'zzzz.pdf', createdAt: at(4) },
      { name: `${stem} same.pdf`, createdAt: at(1), status: 'pending' },
    ]);
    await insert(other, [{ name: `${stem} same.pdf`, createdAt: at(2) }]);
    const [a = '', b = '', c = '', newer = '', aaa = '', zzz = '', unmatched = ''] = ids;
    const tie = [a, b, c].sort().reverse();
    const rest = withQ ? [] : [unmatched];
    const expected = sort === 'newest' ? [zzz, newer, ...tie, ...rest, aaa] : [aaa, newer, ...tie, zzz, ...rest];

    const walked = await walk(who, { sort, limit: '2', ...(withQ ? { q: stem } : {}) });
    expect(walked.map((item) => item.id)).toStrictEqual(expected);
  });
});

describe('files/AC-38: refused and accepted input', () => {
  test('files/AC-38: unknown, doubled or too long input gives VALIDATION', async () => {
    const who = await t.account('user');
    await insert(who, [
      { name: 'a.pdf', createdAt: at(1) },
      { name: 'b.pdf', createdAt: at(2) },
    ]);
    const cursorOf = async (sort: string) => (await page(who, { sort, limit: '1' })).nextCursor ?? '';
    const newest = await cursorOf('newest');
    const byName = await cursorOf('name-asc');
    const id = randomUUID();

    await expectInvalid(who, { q: 'x'.repeat(MAX_SEARCH_LENGTH + 1) });
    await expectInvalid(who, { colour: 'red' });
    await expectInvalid(who, { sort: 'name-asc', cursor: newest });
    await expectInvalid(who, { sort: 'newest', cursor: byName });
    for (const name of ['', 'x'.repeat(MAX_FILENAME_LENGTH + 1), 'a\u0007b']) {
      await expectInvalid(who, { sort: 'name-asc', cursor: encodeCursor(['name-asc', name, at(1), id]) });
    }
    await expectInvalid(who, { sort: 'name-asc', cursor: encodeCursor(['name-asc', 'a', 'yesterday', id]) });
    await expectInvalid(who, { sort: 'name-asc', cursor: encodeCursor(['name-asc', 'a', at(1), 'no-uuid']) });
  });

  test('files/AC-38: a cursor from the longest file names continues the list', async () => {
    const who = await t.account('user');
    const long = '漢'.repeat(MAX_FILENAME_LENGTH);
    await insert(who, [
      { name: long, createdAt: at(1) },
      { name: long, createdAt: at(2) },
    ]);

    expect(await walk(who, { sort: 'name-asc', limit: '1' })).toHaveLength(2);
  });
});
