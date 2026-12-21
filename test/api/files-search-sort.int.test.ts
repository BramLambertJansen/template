import { afterAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { MAX_FILENAME_LENGTH } from '../../src/core/shared/limits.ts';
import { APP_ORIGIN } from '../auth/harness.ts';
import { createSecurityFixtures } from '../security/fixtures.ts';
import { createLocalFiles } from '../support/files.ts';

// File storage, part D (spec bestandsopslag, AC-34 to AC-36): search and sort on GET /api/files against the real stack
// (Postgres with RLS, Better Auth) and the real local adapter. Same harness as files.int.test.ts; responses are read
// with local zod schemas. What a test commits belongs to its own accounts.
const LANG = 120_000;
const files = createLocalFiles(APP_ORIGIN);
const t = createSecurityFixtures(undefined, files);
afterAll(async () => {
  await t.close();
});

const PDF = 'application/pdf';
const PDF_SIZE = 2048;

interface Account {
  readonly userId: string;
  readonly browser: Parameters<typeof t.callWith>[0];
}

const startAnswer = z.looseObject({
  id: z.uuid(),
  upload: z.looseObject({ url: z.string(), method: z.literal('PUT'), headers: z.record(z.string(), z.string()) }),
});
const fileItem = z.looseObject({ id: z.uuid(), filename: z.string() });
const listAnswer = z.looseObject({ items: z.array(fileItem), nextCursor: z.string().nullable() });
const errorBody = z.object({ code: z.string(), requestId: z.string() }).strict();

const newUser = (): Promise<Account> => t.account('user');
const call = (who: Account, route: string, body?: unknown) =>
  t.callWith(who.browser, route, body === undefined ? {} : { body });

// start -> PUT -> complete; the file is then ready and in the list. Sequential, so created_at differs per file.
async function readyFile(who: Account, filename: string): Promise<string> {
  const started = await call(who, 'POST /api/files', { filename, contentType: PDF, sizeBytes: PDF_SIZE });
  expect(started.status, await started.clone().text()).toBe(200);
  const { id, upload } = startAnswer.parse(await started.json());
  const put = await t.app.fetch(
    new Request(upload.url, { method: upload.method, headers: upload.headers, body: new Uint8Array(PDF_SIZE).fill(7) }),
  );
  expect(put.status).toBe(201);
  const done = await call(who, `POST /api/files/${id}/complete`);
  expect(done.status, await done.clone().text()).toBe(200);
  return id;
}

async function readyFiles(who: Account, names: readonly string[]): Promise<{ id: string; filename: string }[]> {
  const created: { id: string; filename: string }[] = [];
  for (const filename of names) created.push({ id: await readyFile(who, filename), filename });
  return created;
}

async function list(who: Account, query: string): Promise<z.infer<typeof listAnswer>> {
  const response = await call(who, `GET /api/files${query}`);
  expect(response.status, await response.clone().text()).toBe(200);
  return listAnswer.parse(await response.json());
}

// All pages with the given query, `limit` rows per page; the ids in the order received.
async function pageThrough(who: Account, query: string, limit: number): Promise<string[]> {
  const seen: string[] = [];
  let cursor: string | null = null;
  for (let pages = 0; pages < 20; pages += 1) {
    const extra: string = cursor === null ? '' : `&cursor=${encodeURIComponent(cursor)}`;
    const page = await list(who, `?${query}&limit=${String(limit)}${extra}`);
    expect(page.items.length).toBeLessThanOrEqual(limit);
    seen.push(...page.items.map((item) => item.id));
    cursor = page.nextCursor;
    if (cursor === null) return seen;
  }
  throw new Error('the list does not end');
}

async function expectValidation(response: Response): Promise<void> {
  const body = errorBody.parse(await response.json());
  expect({ status: response.status, code: body.code }).toStrictEqual({ status: 400, code: 'VALIDATION' });
}

const cursorOf = (...parts: readonly unknown[]) => Buffer.from(JSON.stringify(parts)).toString('base64url');

describe('files/AC-34: search on file name', { timeout: LANG }, () => {
  test('files/AC-34: q=JAARVERSLAG geeft alleen het eigen "Jaarverslag 2025.pdf", nooit een rij van B', async () => {
    const [a, b] = [await newUser(), await newUser()];
    const [jaarverslag] = await readyFiles(a, ['Jaarverslag 2025.pdf', 'notulen.pdf']);
    await readyFiles(b, ['jaarverslag B.pdf']);

    const found = await list(a, '?q=JAARVERSLAG');

    expect(found.items.map((item) => item.id)).toStrictEqual([jaarverslag?.id]);
    expect(found.items.map((item) => item.filename)).toStrictEqual(['Jaarverslag 2025.pdf']);
  });

  test('files/AC-34: q=% en q=_ zoeken letterlijk', async () => {
    const user = await newUser();
    const [procent, streepje] = await readyFiles(user, [
      'korting 5%.pdf',
      'plan_b.pdf',
      'korting 5x.pdf',
      'planxb.pdf',
    ]);

    expect((await list(user, '?q=%25')).items.map((item) => item.id)).toStrictEqual([procent?.id]);
    expect((await list(user, '?q=_')).items.map((item) => item.id)).toStrictEqual([streepje?.id]);
  });
});

describe('files/AC-35: sort by name', { timeout: LANG }, () => {
  // Creation order: later is newer. lower(filename) ascending, equal names newest first.
  const NAMES = ['alpha.pdf', 'Bravo.pdf', 'bravo.pdf', 'Charlie.pdf', 'bravo.pdf'] as const;

  function expectedByName(created: readonly { id: string; filename: string }[]): string[] {
    return created
      .map((file, index) => ({ ...file, index }))
      .sort((x, y) => {
        const left = x.filename.toLowerCase();
        const right = y.filename.toLowerCase();
        if (left !== right) return left < right ? -1 : 1;
        return y.index - x.index;
      })
      .map((file) => file.id);
  }

  test('files/AC-35: sort=name-asc met limit=2 geeft elke rij precies een keer, op lower(naam) en bij gelijke naam nieuwste eerst', async () => {
    const user = await newUser();
    const created = await readyFiles(user, NAMES);

    const seen = await pageThrough(user, 'sort=name-asc', 2);

    expect(seen).toStrictEqual(expectedByName(created));
  });

  test('files/AC-35: sort=name-asc samen met q pagineert alleen de treffers', async () => {
    const user = await newUser();
    const created = await readyFiles(user, NAMES);

    const seen = await pageThrough(user, 'sort=name-asc&q=bravo', 2);

    expect(seen).toStrictEqual(expectedByName(created.filter((file) => file.filename.toLowerCase() === 'bravo.pdf')));
  });

  test('files/AC-35: zonder sort blijft de volgorde nieuwste eerst', async () => {
    const user = await newUser();
    const created = await readyFiles(user, NAMES);

    const seen = await pageThrough(user, 'limit=2', 2);

    expect(seen).toStrictEqual(created.map((file) => file.id).reverse());
  });
});

describe('files/AC-36: cursors per sort', { timeout: LANG }, () => {
  test('files/AC-36: een cursor van nieuwste met sort=name-asc (en andersom) geeft VALIDATION', async () => {
    const user = await newUser();
    await readyFiles(user, ['een.pdf', 'twee.pdf', 'drie.pdf']);
    const nieuwste = (await list(user, '?limit=1')).nextCursor;
    const naam = (await list(user, '?sort=name-asc&limit=1')).nextCursor;
    expect(nieuwste).not.toBeNull();
    expect(naam).not.toBeNull();

    await expectValidation(
      await call(user, `GET /api/files?sort=name-asc&cursor=${encodeURIComponent(nieuwste ?? '')}`),
    );
    await expectValidation(await call(user, `GET /api/files?sort=nieuwste&cursor=${encodeURIComponent(naam ?? '')}`));
  });

  test('files/AC-36: een geknoeide naamcursor geeft VALIDATION', async () => {
    const user = await newUser();
    const uuid = '6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b';
    const time = '2026-11-30T10:00:00.000000+00:00';
    const tampered = [
      'kapot',
      cursorOf('name-asc', '', time, uuid),
      cursorOf('name-asc', 'a'.repeat(MAX_FILENAME_LENGTH + 1), time, uuid),
      cursorOf('name-asc', 'naam', 'geen-tijd', uuid),
      cursorOf('name-asc', 'naam', time, 'geen-uuid'),
      cursorOf('name-asc', 'naam', time),
      cursorOf('name-asc', 'naam', time, uuid, 'extra'),
    ];

    for (const cursor of tampered) {
      await expectValidation(await call(user, `GET /api/files?sort=name-asc&cursor=${encodeURIComponent(cursor)}`));
    }
  });

  test('files/AC-36: een bestandsnaam van MAX_FILENAME_LENGTH tekens pagineert door met name-asc', async () => {
    const user = await newUser();
    const long = `${'m'.repeat(MAX_FILENAME_LENGTH - 4)}.pdf`;
    expect(long).toHaveLength(MAX_FILENAME_LENGTH);
    const created = await readyFiles(user, ['aaa.pdf', long, 'zzz.pdf']);

    const seen = await pageThrough(user, 'sort=name-asc', 1);

    expect(seen).toStrictEqual([created[0]?.id, created[1]?.id, created[2]?.id]);
  });
});
