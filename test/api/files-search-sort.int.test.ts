import { afterAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { MAX_SEARCH_LENGTH } from '../../src/core/shared/limits.ts';
import { APP_ORIGIN } from '../auth/harness.ts';
import { createSecurityFixtures } from '../security/fixtures.ts';
import { createLocalFiles } from '../support/files.ts';

// File storage, part D (spec bestandsopslag, files/AC-34 and files/AC-35): search on file name and the sorts `newest` and
// `name-asc` on GET /api/files, against the real stack (Postgres with RLS, Better Auth) and the real local adapter, as
// test/api/files.int.test.ts. Responses are read with local zod schemas, not with the contract. File names are letters
// only and differ in case or in their first letters, so the order is the same under every database collation
// (`lower(filename)` sorts by the collation of the database).
const LANG = 120_000;
const files = createLocalFiles(APP_ORIGIN);
const t = createSecurityFixtures(undefined, files);
afterAll(async () => {
  await t.close();
});

const PDF = 'application/pdf';
const PDF_SIZE = 2048;
const bytes = new Uint8Array(PDF_SIZE).fill(7);

type Account = Awaited<ReturnType<typeof t.account>>;

const startAnswer = z.looseObject({
  id: z.uuid(),
  upload: z.looseObject({ url: z.string(), method: z.literal('PUT'), headers: z.record(z.string(), z.string()) }),
});
const fileItem = z.looseObject({ id: z.uuid(), filename: z.string() });
const listAnswer = z.looseObject({ items: z.array(fileItem), nextCursor: z.string().nullable() });
const errorBody = z.object({ code: z.string(), requestId: z.string() }).strict();

const call = (who: Account, route: string, body?: unknown) =>
  t.callWith(who.browser, route, body === undefined ? {} : { body });

async function start(who: Account, filename: string) {
  const response = await call(who, 'POST /api/files', { filename, contentType: PDF, sizeBytes: PDF_SIZE });
  expect(response.status, await response.clone().text()).toBe(200);
  return startAnswer.parse(await response.json());
}

// start -> PUT -> complete; returns the id. Files are made one after the other, so created_at differs per file.
async function readyFile(who: Account, filename: string): Promise<string> {
  const { id, upload } = await start(who, filename);
  const put = await t.app.fetch(
    new Request(upload.url, { method: upload.method, headers: upload.headers, body: bytes }),
  );
  expect(put.status).toBe(201);
  const done = await call(who, `POST /api/files/${id}/complete`);
  expect(done.status, await done.clone().text()).toBe(200);
  return id;
}

async function readyFiles(who: Account, names: readonly string[]): Promise<string[]> {
  const ids: string[] = [];
  for (const name of names) ids.push(await readyFile(who, name));
  return ids;
}

function queryString(params: Record<string, string | undefined>): string {
  const parts = Object.entries(params)
    .filter((entry): entry is [string, string] => entry[1] !== undefined)
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`);
  return parts.length === 0 ? '' : `?${parts.join('&')}`;
}

async function list(who: Account, params: Record<string, string | undefined> = {}) {
  const response = await call(who, `GET /api/files${queryString(params)}`);
  expect(response.status, await response.clone().text()).toBe(200);
  return listAnswer.parse(await response.json());
}

// Follows nextCursor to the end; returns the items per page.
async function pages(who: Account, params: Record<string, string | undefined>) {
  const result: z.infer<typeof listAnswer>[] = [];
  let cursor: string | undefined;
  do {
    const page = await list(who, { ...params, cursor });
    result.push(page);
    cursor = page.nextCursor ?? undefined;
  } while (cursor !== undefined && result.length < 20);
  return result;
}

async function expectValidation(who: Account, params: Record<string, string | undefined>): Promise<void> {
  const response = await call(who, `GET /api/files${queryString(params)}`);
  const body = errorBody.parse(await response.json());
  expect({ status: response.status, code: body.code }).toStrictEqual({ status: 400, code: 'VALIDATION' });
}

const names = (items: readonly { filename: string }[]) => items.map((item) => item.filename);

describe('files/AC-34: search on file name', { timeout: LANG }, () => {
  test('files/AC-34: q matches part of the name without regard to case, only own ready files, in both sorts', async () => {
    const [a, b] = [await t.account('user'), await t.account('user')];
    await readyFiles(a, ['factuur-oud.pdf', 'Factuur-nieuw.pdf', 'offerte.pdf']);
    await readyFiles(b, ['factuur-van-b.pdf', 'FACTUUR-b-twee.pdf']);
    // A pending file of A whose name matches: never in the list.
    await start(a, 'factuur-pending.pdf');

    for (const sort of [undefined, 'newest', 'name-asc']) {
      const found = await list(a, { q: 'FACT', sort });
      expect(names(found.items).sort(), `sort ${sort ?? 'default'}`).toStrictEqual([
        'Factuur-nieuw.pdf',
        'factuur-oud.pdf',
      ]);
      expect(found.nextCursor).toBeNull();
    }
    expect(names((await list(b, { q: 'fact' })).items).sort()).toStrictEqual([
      'FACTUUR-b-twee.pdf',
      'factuur-van-b.pdf',
    ]);
    expect((await list(a, { q: 'zzz' })).items).toStrictEqual([]);
  });

  test('files/AC-34: % and _ in q match only themselves', async () => {
    const a = await t.account('user');
    await readyFiles(a, ['rapport_a.pdf', 'rapportxa.pdf', 'korting%.pdf', 'kortingen.pdf']);

    expect(names((await list(a, { q: '_' })).items)).toStrictEqual(['rapport_a.pdf']);
    expect(names((await list(a, { q: 't_a' })).items)).toStrictEqual(['rapport_a.pdf']);
    expect(names((await list(a, { q: '%' })).items)).toStrictEqual(['korting%.pdf']);
    expect(names((await list(a, { q: 'g%' })).items)).toStrictEqual(['korting%.pdf']);
  });

  test('files/AC-34: q above MAX_SEARCH_LENGTH gives VALIDATION; no q, or only spaces, gives all own ready files', async () => {
    const a = await t.account('user');
    await readyFiles(a, ['alpha.pdf', 'bravo.pdf']);
    await start(a, 'charlie.pdf');

    await expectValidation(a, { q: 'a'.repeat(MAX_SEARCH_LENGTH + 1) });
    expect((await list(a, { q: 'a'.repeat(MAX_SEARCH_LENGTH) })).items).toStrictEqual([]);
    for (const q of [undefined, '', '   ']) {
      expect(names((await list(a, { q })).items).sort(), `q ${JSON.stringify(q)}`).toStrictEqual([
        'alpha.pdf',
        'bravo.pdf',
      ]);
    }
  });
});

describe('files/AC-35: sort and cursor', { timeout: LANG }, () => {
  // Created in this order; Bravo twice (the same name), alpha and Echo differ in case from their neighbours.
  const created = ['Delta.pdf', 'alpha.pdf', 'Bravo.pdf', 'charlie.pdf', 'Bravo.pdf', 'Echo.pdf'];

  test('files/AC-35: without sort and with sort=newest the order is newest first, paging gives every file once', async () => {
    const a = await t.account('user');
    const ids = await readyFiles(a, created);
    const expected = [...ids].reverse();

    for (const sort of [undefined, 'newest']) {
      const result = await pages(a, { sort, limit: '2' });
      expect(
        result.map((page) => page.items.length),
        `sort ${sort ?? 'default'}`,
      ).toStrictEqual([2, 2, 2]);
      expect(result.flatMap((page) => page.items.map((item) => item.id))).toStrictEqual(expected);
      expect(result.at(-1)?.nextCursor).toBeNull();
      expect(result.slice(0, -1).every((page) => page.nextCursor !== null)).toBe(true);
    }
  });

  test('files/AC-35: sort=name-asc orders by name without regard to case, equal names newest first, paging gives every file once', async () => {
    const a = await t.account('user');
    const ids = await readyFiles(a, created);
    // Indexes in `created`: 0 Delta, 1 alpha, 2 Bravo (older), 3 charlie, 4 Bravo (newer), 5 Echo.
    const expected = [1, 4, 2, 3, 0, 5].map((index) => ids[index]);

    const result = await pages(a, { sort: 'name-asc', limit: '2' });

    expect(result.map((page) => page.items.length)).toStrictEqual([2, 2, 2]);
    expect(result.flatMap((page) => page.items.map((item) => item.id))).toStrictEqual(expected);
    expect(result.at(-1)?.nextCursor).toBeNull();
    // The equal names straddle a page boundary here (page 1 ends on the newer Bravo): the cursor breaks the tie.
    const unpaged = await list(a, { sort: 'name-asc' });
    expect(unpaged.items.map((item) => item.id)).toStrictEqual(expected);
  });

  test('files/AC-35: paging combined with q follows the sort and the search', async () => {
    const a = await t.account('user');
    const b = await t.account('user');
    await readyFiles(b, ['bravo-van-b.pdf']);
    const ids = await readyFiles(a, ['Delta.pdf', 'bravo-een.pdf', 'Bravo-twee.pdf', 'BRAVO-drie.pdf', 'echo.pdf']);

    const byName = await pages(a, { q: 'bravo', sort: 'name-asc', limit: '2' });
    expect(byName.map((page) => names(page.items))).toStrictEqual([
      ['BRAVO-drie.pdf', 'bravo-een.pdf'],
      ['Bravo-twee.pdf'],
    ]);
    expect(byName.at(-1)?.nextCursor).toBeNull();

    const newest = await pages(a, { q: 'bravo', sort: 'newest', limit: '2' });
    expect(newest.flatMap((page) => page.items.map((item) => item.id))).toStrictEqual([ids[3], ids[2], ids[1]]);
    expect(newest.at(-1)?.nextCursor).toBeNull();
  });

  test('files/AC-35: a cursor of the other sort, an unknown sort (also the old nieuwste) or an unknown field gives VALIDATION', async () => {
    const a = await t.account('user');
    await readyFiles(a, ['alpha.pdf', 'bravo.pdf', 'charlie.pdf']);
    const newestCursor = (await list(a, { sort: 'newest', limit: '1' })).nextCursor;
    const nameCursor = (await list(a, { sort: 'name-asc', limit: '1' })).nextCursor;
    expect(newestCursor).not.toBeNull();
    expect(nameCursor).not.toBeNull();

    await expectValidation(a, { sort: 'name-asc', cursor: newestCursor ?? undefined });
    await expectValidation(a, { sort: 'newest', cursor: nameCursor ?? undefined });
    await expectValidation(a, { cursor: nameCursor ?? undefined });
    await expectValidation(a, { sort: 'nieuwste' });
    await expectValidation(a, { sort: 'oldest' });
    await expectValidation(a, { sort: 'name-desc' });
    await expectValidation(a, { colour: 'red' });
  });
});
