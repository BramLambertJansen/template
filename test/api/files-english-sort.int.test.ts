import { afterAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { encodeCursor } from '../../src/core/shared/cursor.ts';
import { filesSearch } from '../../src/shared/contracts/files.ts';
import { APP_ORIGIN } from '../auth/harness.ts';
import { createSecurityFixtures } from '../security/fixtures.ts';
import { createLocalFiles } from '../support/files.ts';

// The sort of the file list has the English names of the account list (ADR 0116), against the real stack and the real
// local storage adapter. Every test has its own account, so RLS keeps the list to its own files.
const LONG = 120_000;
const t = createSecurityFixtures(undefined, createLocalFiles(APP_ORIGIN));
afterAll(async () => {
  await t.close();
});

const PDF = 'application/pdf';
const PDF_SIZE = 16;
const startAnswer = z.looseObject({
  id: z.uuid(),
  upload: z.looseObject({ url: z.string(), method: z.literal('PUT'), headers: z.record(z.string(), z.string()) }),
});
const listAnswer = z.looseObject({ items: z.array(z.looseObject({ id: z.uuid(), createdAt: z.string() })) });

type Account = Awaited<ReturnType<typeof t.account>>;

const call = (who: Account, route: string, body?: unknown) =>
  t.callWith(who.browser, route, body === undefined ? {} : { body });

// start -> PUT -> complete: only a ready file is in the list.
async function readyFile(who: Account, filename: string): Promise<string> {
  const started = await call(who, 'POST /api/files', { filename, contentType: PDF, sizeBytes: PDF_SIZE });
  const { id, upload } = startAnswer.parse(await started.json());
  const put = { method: upload.method, headers: upload.headers, body: new Uint8Array(PDF_SIZE) };
  expect((await t.app.fetch(new Request(upload.url, put))).status).toBe(201);
  expect((await call(who, `POST /api/files/${id}/complete`)).status).toBe(200);
  return id;
}

async function listedIds(who: Account, query: string): Promise<string[]> {
  const response = await call(who, `GET /api/files${query}`);
  expect(response.status, await response.clone().text()).toBe(200);
  return listAnswer.parse(await response.json()).items.map((item) => item.id);
}

async function expectValidation(who: Account, query: string): Promise<void> {
  const response = await call(who, `GET /api/files${query}`);
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ code: 'VALIDATION' });
}

describe('GET /api/files: English sort names', { timeout: LONG }, () => {
  test('files-english-sort: GET /api/files sorts newest first without a sort and with sort=newest', async () => {
    const user = await t.account('user');
    const first = await readyFile(user, 'first.pdf');
    const second = await readyFile(user, 'second.pdf');
    const third = await readyFile(user, 'third.pdf');

    expect(await listedIds(user, '')).toStrictEqual([third, second, first]);
    expect(await listedIds(user, '?sort=newest')).toStrictEqual([third, second, first]);
  });

  test('files-english-sort: the old value sort=nieuwste gives 400 VALIDATION', async () => {
    const user = await t.account('user');

    await listedIds(user, '?sort=newest');
    await expectValidation(user, '?sort=nieuwste');
  });

  test('files-english-sort: a cursor made with the old sort name gives 400 VALIDATION and the same cursor with newest gives 200', async () => {
    const user = await t.account('user');
    const key = ['2026-01-01T12:00:00.000Z', '6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b'] as const;

    const old = encodeCursor(['nieuwste', ...key]);
    await expectValidation(user, `?sort=newest&cursor=${encodeURIComponent(old)}`);
    const renamed = filesSearch.encodeCursor('newest', [...key]);
    await listedIds(user, `?sort=newest&cursor=${encodeURIComponent(renamed)}`);
  });
});
