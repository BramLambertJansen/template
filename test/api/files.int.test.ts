import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { JOB_LOCK_NAMESPACE } from '../../src/core/api/jobs/index.ts';
import { encodeCursor } from '../../src/core/shared/cursor.ts';
import { UserId } from '../../src/core/shared/ids.ts';
import { MAX_FILE_BYTES, MAX_FILENAME_LENGTH } from '../../src/core/shared/limits.ts';
import { FILE_LIMITS } from '../../src/shared/limits.ts';
import { APP_ORIGIN } from '../auth/harness.ts';
import { createSecurityFixtures } from '../security/fixtures.ts';
import { createLocalFiles, filesWithoutAdapter } from '../support/files.ts';
import { createAccountTestApp } from './account-harness.ts';

// File storage, part B (spec bestandsopslag, AC-7 to AC-23 and the contract part of AC-31): metadata, routes and the
// full start -> upload -> complete -> download -> delete against the real stack (Postgres with RLS, Better Auth,
// Mailpit) and the real local adapter (no mocks). Real accounts with real sessions; what a test commits belongs to its
// own account. The upload step is the PUT to the signed URL from the response, by the app itself (the dev route,
// outside CSRF and login). Responses are read with local zod schemas (no import of the contract): the test checks the
// behaviour, not the implementation.
const LANG = 120_000;
const files = createLocalFiles(APP_ORIGIN);
const t = createSecurityFixtures(undefined, files);
afterAll(async () => {
  await t.close();
});

const UUID = '6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b';
const PDF = 'application/pdf';
const PDF_SIZE = 2048;
const pdfBytes = (fill = 7) => new Uint8Array(PDF_SIZE).fill(fill);
const startBody = (extra: Record<string, unknown> = {}) => ({
  filename: 'report.pdf',
  contentType: PDF,
  sizeBytes: PDF_SIZE,
  ...extra,
});

interface Account {
  readonly userId: string;
  readonly browser: Parameters<typeof t.callWith>[0];
}

const iso = z.string().refine((value) => !Number.isNaN(Date.parse(value)), 'not an ISO time');
const fileItem = z.looseObject({
  id: z.uuid(),
  filename: z.string(),
  contentType: z.string(),
  sizeBytes: z.number(),
});
const startAnswer = z.looseObject({
  id: z.uuid(),
  upload: z.looseObject({ url: z.string(), method: z.literal('PUT'), headers: z.record(z.string(), z.string()) }),
  expiresAt: iso,
});
type Upload = z.infer<typeof startAnswer>['upload'];
const listAnswer = z.looseObject({ items: z.array(fileItem) });
// The answer of a table (spec page-buttons, design 7): nothing beside these four fields, so no cursor.
const pageAnswer = z
  .object({
    items: z.array(fileItem),
    page: z.number(),
    pageSize: z.number(),
    total: z.object({ count: z.number(), more: z.boolean() }).strict(),
  })
  .strict();
const downloadAnswer = z.looseObject({ url: z.string(), expiresAt: iso });
const errorBody = z.object({ code: z.string(), requestId: z.string() }).strict();

async function newUser(): Promise<Account> {
  return t.account('user');
}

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

async function start(who: Account, body: Record<string, unknown> = startBody()) {
  const response = await call(who, 'POST /api/files', body);
  expect(response.status, await response.clone().text()).toBe(200);
  return startAnswer.parse(await response.json());
}

const putTo = (upload: Upload, bytes: Uint8Array) =>
  t.app.fetch(new Request(upload.url, { method: upload.method, headers: upload.headers, body: bytes }));

// start -> PUT -> complete; returns the file as complete returned it.
async function readyFile(who: Account, filename = 'report.pdf', fill = 7) {
  const { id, upload } = await start(who, startBody({ filename }));
  expect((await putTo(upload, pdfBytes(fill))).status).toBe(201);
  const response = await call(who, `POST /api/files/${id}/complete`);
  expect(response.status, await response.clone().text()).toBe(200);
  return { id, upload, file: fileItem.parse(await response.json()) };
}

const rowSchema = z.object({
  id: z.string(),
  owner_id: z.string(),
  storage_key: z.string(),
  filename: z.string(),
  content_type: z.string(),
  size_bytes: z.number(),
  status: z.string(),
  upload_expires_at: z.string().nullable(),
  completed_at: z.string().nullable(),
  created_at: z.string(),
});
type Row = z.infer<typeof rowSchema>;

const actorOf = (userId: string) => ({ userId: UserId.parse(userId), sessionStrength: 'password' as const });

// The rows of this owner (via RLS as themselves): all columns, time as text so "unchanged" is a comparison.
async function rowsOf(who: Account, where = sql`true`): Promise<Row[]> {
  const result = await t.withUser(actorOf(who.userId), (tx) =>
    tx.execute(
      sql`select id::text as id, owner_id, storage_key, filename, content_type, size_bytes::float8 as size_bytes, status,
          upload_expires_at::text as upload_expires_at, completed_at::text as completed_at, created_at::text as created_at
          from public.files where ${where} order by created_at, id`,
    ),
  );
  return rowSchema.array().parse(result.rows);
}

const rowOf = async (who: Account, id: string): Promise<Row | undefined> => (await rowsOf(who, sql`id = ${id}`))[0];

async function queued(key: string): Promise<number> {
  const { rows } = await t.migrator.query<{ n: number }>(
    'select count(*)::int as n from app.file_deletions where storage_key = $1',
    [key],
  );
  return rows[0]?.n ?? 0;
}

async function listAll(who: Account, query = ''): Promise<z.infer<typeof listAnswer>> {
  const response = await call(who, `GET /api/files${query}`);
  expect(response.status, await response.clone().text()).toBe(200);
  return listAnswer.parse(await response.json());
}

async function pageOfList(who: Account, query: string): Promise<z.infer<typeof pageAnswer>> {
  const response = await call(who, `GET /api/files?${query}`);
  expect(response.status, await response.clone().text()).toBe(200);
  return pageAnswer.parse(await response.json());
}

const idsOf = (answer: z.infer<typeof pageAnswer>) => answer.items.map((entry) => entry.id);

// A user with a role and MFA, an admin without MFA and an account without a role, each once per file.
const once = <T>(make: () => Promise<T>) => {
  let promise: Promise<T> | undefined;
  return () => (promise ??= make());
};
const adminMfa = once(async () => {
  const admin = await t.account('admin');
  await t.enableTotp(admin.browser);
  return admin;
});
const adminWithoutMfa = once(() => t.account('admin'));
const withoutRole = once(() => t.actor('withoutRole', 'read'));
const noSession = once(() => t.actor('noSession', 'read'));

// ---------------------------------------------------------------------------------------------------------------------
describe('files/AC-7: the whole flow against the real stack', { timeout: LANG }, () => {
  test('files/AC-7: start, upload, complete, list and download: the file is there with name, size and date and the content is right', async () => {
    const user = await newUser();
    const { id, upload } = await start(user, startBody({ filename: 'Annual report café.pdf' }));
    expect(upload.headers['Content-Type'] ?? upload.headers['content-type']).toBe(PDF);

    // As long as nothing has been uploaded and completed, the file is not in the list (files/AC-14).
    expect((await listAll(user)).items).toStrictEqual([]);
    expect((await putTo(upload, pdfBytes(3))).status).toBe(201);
    const done = await call(user, `POST /api/files/${id}/complete`);
    expect(done.status).toBe(200);

    const item = fileItem.parse(await done.json());
    expect(item).toMatchObject({ id, filename: 'Annual report café.pdf', contentType: PDF, sizeBytes: PDF_SIZE });
    const listed = (await listAll(user)).items;
    expect(listed.map((entry) => entry.id)).toStrictEqual([id]);
    expect(listed[0]).toMatchObject({ filename: 'Annual report café.pdf', sizeBytes: PDF_SIZE });
    expect(Number.isNaN(Date.parse(z.object({ createdAt: iso }).parse(listed[0]).createdAt))).toBe(false);

    const download = downloadAnswer.parse(await (await call(user, `GET /api/files/${id}/download`)).json());
    const content = await t.app.fetch(new Request(download.url));
    expect(content.status).toBe(200);
    expect(new Uint8Array(await content.arrayBuffer())).toStrictEqual(pdfBytes(3));
  });

  test('files/AC-7: a tampered cursor gives VALIDATION', async () => {
    const user = await newUser();
    await expectFailure(await call(user, 'GET /api/files?cursor=broken'), 400, 'VALIDATION');
  });
});

// It takes the place of the files/AC-7 case that paged with a cursor (spec page-buttons, design 7).
describe('page-buttons/AC-34 and AC-35: the file list by page number with a total', { timeout: LANG }, () => {
  test('page-buttons/AC-34: the five ready files come once each, newest first, two per page, and every page says total 5', async () => {
    const [owner, other] = [await newUser(), await newUser()];
    const made: string[] = [];
    for (const name of ['one.pdf', 'two.pdf', 'three.pdf', 'four.pdf', 'five.pdf']) {
      made.push((await readyFile(owner, name)).id);
    }
    await readyFile(other, 'theirs.pdf');
    // The newest row of the owner, so a list that took it would show it first.
    await start(owner, startBody({ filename: 'pending.pdf' }));
    expect(await rowsOf(owner)).toHaveLength(6);

    const pages = [];
    for (const page of [1, 2, 3]) pages.push(await pageOfList(owner, `limit=2&page=${String(page)}`));

    const [first, second, third, fourth, fifth] = made;
    expect(pages.map(idsOf)).toStrictEqual([[fifth, fourth], [third, second], [first]]);
    expect(pages.map(({ page, pageSize, total }) => [page, pageSize, total])).toStrictEqual([
      [1, 2, { count: 5, more: false }],
      [2, 2, { count: 5, more: false }],
      [3, 2, { count: 5, more: false }],
    ]);
  });

  test('page-buttons/AC-35: with a search in the file name the total is the number of files found', async () => {
    const [owner, other] = [await newUser(), await newUser()];
    const older = (await readyFile(owner, 'quote-one.pdf')).id;
    const newer = (await readyFile(owner, 'Quote-two.pdf')).id;
    await readyFile(owner, 'invoice.pdf');
    await readyFile(other, 'quote-theirs.pdf');
    await start(owner, startBody({ filename: 'quote-pending.pdf' }));

    const first = await pageOfList(owner, 'q=quote&limit=1');
    const second = await pageOfList(owner, 'q=quote&limit=1&page=2');

    expect([idsOf(first), idsOf(second)]).toStrictEqual([[newer], [older]]);
    expect([first.total, second.total]).toStrictEqual([
      { count: 2, more: false },
      { count: 2, more: false },
    ]);
  });

  test.each([
    `cursor=${encodeCursor(['newest', '2026-01-01T12:00:00.000Z', UUID])}`,
    'cursor=broken',
    'cursor=',
    'page=0',
  ])('page-buttons/AC-35: %s gives VALIDATION and page=1 does not', async (query) => {
    const user = await newUser();
    await pageOfList(user, 'page=1');

    await expectFailure(await call(user, `GET /api/files?${query}`), 400, 'VALIDATION');
  });
});

describe('page-buttons/AC-36: a page of the list without a storage adapter', { timeout: LANG }, () => {
  test.each([
    ['page=2', 503, 'STORAGE_UNAVAILABLE'],
    ['page=0', 400, 'VALIDATION'],
  ])('page-buttons/AC-36: ?%s gives %i %s', async (query, status, code) => {
    const user = await newUser();
    const without = createAccountTestApp({ files: filesWithoutAdapter() });
    try {
      await expectFailure(await without.callWith(user.browser, `GET /api/files?${query}`), status, code);
    } finally {
      await without.close();
    }
  });
});

test(
  'the files list answers VALIDATION, not 500, for a NUL in q and for any cursor (lijstpagina/AC-25)',
  { timeout: LANG },
  async () => {
    const user = await newUser();
    const cursor = encodeCursor(['newest', '0000-01-02T03:04:05Z', UUID]);

    for (const query of ['q=%00', `cursor=${cursor}`]) {
      expect.soft(await failure(await call(user, `GET /api/files?${query}`)), query).toStrictEqual({
        status: 400,
        code: 'VALIDATION',
      });
    }
  },
);

describe('files/AC-8 and files/AC-9: type and size are checked in the handler', { timeout: LANG }, () => {
  test('files/AC-8: a type outside allowedTypes gives FILE_TYPE_NOT_ALLOWED (409) and no row', async () => {
    const user = await newUser();
    for (const contentType of ['text/plain', 'image/png', 'application/pdf+evil', 'x']) {
      await expectFailure(
        await call(user, 'POST /api/files', startBody({ contentType })),
        409,
        'FILE_TYPE_NOT_ALLOWED',
      );
    }
    expect(await rowsOf(user)).toStrictEqual([]);
  });

  test('files/AC-9: above FILE_LIMITS.maxBytes, above MAX_FILE_BYTES and above any value gives FILE_TOO_LARGE (409), not VALIDATION, and no row', async () => {
    const user = await newUser();
    for (const sizeBytes of [FILE_LIMITS.maxBytes + 1, MAX_FILE_BYTES + 1, Number.MAX_SAFE_INTEGER]) {
      await expectFailure(await call(user, 'POST /api/files', startBody({ sizeBytes })), 409, 'FILE_TOO_LARGE');
    }
    expect(await rowsOf(user)).toStrictEqual([]);
  });

  test('files/AC-9: exactly FILE_LIMITS.maxBytes is allowed; 0, negative and a fraction are VALIDATION', async () => {
    const user = await newUser();
    const ok = await call(user, 'POST /api/files', startBody({ sizeBytes: FILE_LIMITS.maxBytes }));
    expect(ok.status).toBe(200);
    for (const sizeBytes of [0, -1, 1.5, '1024']) {
      await expectFailure(await call(user, 'POST /api/files', startBody({ sizeBytes })), 400, 'VALIDATION');
    }
    expect(await rowsOf(user)).toHaveLength(1);
  });
});

describe('files/AC-10, files/AC-11 and files/AC-12: complete', { timeout: LANG }, () => {
  test('files/AC-10: an object with another size under the key gives FILE_UPLOAD_INCOMPLETE; the row stays unchanged pending and is not in the list', async () => {
    const user = await newUser();
    const { id } = await start(user);
    await files.putObject(id, new Uint8Array(PDF_SIZE - 1).fill(1), PDF);
    const before = await rowOf(user, id);

    await expectFailure(await call(user, `POST /api/files/${id}/complete`), 409, 'FILE_UPLOAD_INCOMPLETE');

    expect(before).toMatchObject({ status: 'pending', completed_at: null });
    expect(await rowOf(user, id)).toStrictEqual(before);
    expect((await listAll(user)).items).toStrictEqual([]);
  });

  test('files/AC-10: an object with the right size but another type is incomplete too', async () => {
    const user = await newUser();
    const { id } = await start(user);
    await files.putObject(id, pdfBytes(), 'text/plain');
    const before = await rowOf(user, id);

    await expectFailure(await call(user, `POST /api/files/${id}/complete`), 409, 'FILE_UPLOAD_INCOMPLETE');

    expect(await rowOf(user, id)).toStrictEqual(before);
  });

  test('files/AC-11: without an object under the key complete gives FILE_UPLOAD_INCOMPLETE and the row stays unchanged pending', async () => {
    const user = await newUser();
    const { id } = await start(user);
    const before = await rowOf(user, id);

    await expectFailure(await call(user, `POST /api/files/${id}/complete`), 409, 'FILE_UPLOAD_INCOMPLETE');

    expect(before).toMatchObject({ status: 'pending' });
    expect(await rowOf(user, id)).toStrictEqual(before);
  });

  test('files/AC-12: complete on a ready file gives 200 with the same file every time and leaves completed_at and the rest unchanged', async () => {
    const user = await newUser();
    const { id, file } = await readyFile(user);
    const before = await rowOf(user, id);
    expect(before).toMatchObject({ status: 'ready', upload_expires_at: null });

    for (let times = 0; times < 2; times += 1) {
      const again = await call(user, `POST /api/files/${id}/complete`);
      expect(again.status).toBe(200);
      expect(await again.json()).toStrictEqual(file);
    }
    expect(await rowOf(user, id)).toStrictEqual(before);
  });

  test('files/AC-12: complete with the own id in capitals (z.uuid() accepts that) gives 200 and the same file ready, with the id in lower case', async () => {
    const user = await newUser();
    const { id, upload } = await start(user);
    expect((await putTo(upload, pdfBytes())).status).toBe(201);

    const response = await call(user, `POST /api/files/${id.toUpperCase()}/complete`);

    expect(response.status, await response.clone().text()).toBe(200);
    expect(fileItem.parse(await response.json())).toMatchObject({ id: id.toLowerCase() });
    expect(await rowOf(user, id)).toMatchObject({ status: 'ready', upload_expires_at: null });
  });

  test('files/AC-12: complete twice at the same time on a ready file gives 200 twice with the same file', async () => {
    const user = await newUser();
    const { id, file } = await readyFile(user);
    const before = await rowOf(user, id);

    const [one, two] = await Promise.all([
      call(user, `POST /api/files/${id}/complete`),
      call(user, `POST /api/files/${id}/complete`),
    ]);

    expect([one.status, two.status]).toStrictEqual([200, 200]);
    expect([await one.json(), await two.json()]).toStrictEqual([file, file]);
    expect(await rowOf(user, id)).toStrictEqual(before);
  });

  test('files/AC-12: complete twice at the same time on a pending file with an object: one sets ready, the other touches 0 rows and also gives 200 with the same file', async () => {
    const user = await newUser();
    const { id, upload } = await start(user);
    expect((await putTo(upload, pdfBytes())).status).toBe(201);

    const [one, two] = await Promise.all([
      call(user, `POST /api/files/${id}/complete`),
      call(user, `POST /api/files/${id}/complete`),
    ]);

    expect([one.status, two.status]).toStrictEqual([200, 200]);
    expect(await one.json()).toStrictEqual(await two.json());
    const after = await rowOf(user, id);
    expect(after).toMatchObject({ status: 'ready', upload_expires_at: null });
    expect(after?.completed_at).not.toBeNull();
    expect(await rowOf(user, id)).toStrictEqual(after);
  });
});

describe('files/AC-13 and files/AC-14: owner and visibility', { timeout: LANG }, () => {
  test('files/AC-13: for complete, download and DELETE on a file of A, B gets the same answer (NOT_FOUND) as for an unknown id', async () => {
    const [a, b] = [await newUser(), await newUser()];
    const { id } = await readyFile(a);
    const { id: pendingId } = await start(a);
    const forA = await rowsOf(a);

    for (const [route, foreign, unknown] of [
      ['POST', `/api/files/${id}/complete`, `/api/files/${UUID}/complete`],
      ['POST', `/api/files/${pendingId}/complete`, `/api/files/${UUID}/complete`],
      ['GET', `/api/files/${id}/download`, `/api/files/${UUID}/download`],
      ['DELETE', `/api/files/${id}`, `/api/files/${UUID}`],
    ] as const) {
      const real = await call(b, `${route} ${foreign}`);
      const empty = await call(b, `${route} ${unknown}`);
      expect(await failure(real), `${route} ${foreign}`).toStrictEqual({ status: 404, code: 'NOT_FOUND' });
      expect(await failure(empty), `${route} ${unknown}`).toStrictEqual({ status: 404, code: 'NOT_FOUND' });
    }
    expect((await listAll(b)).items).toStrictEqual([]);
    expect(await rowsOf(a)).toStrictEqual(forA);
  });

  test('files/AC-13: an admin with MFA also sees and touches no files of another (NOT_FOUND, OV-10), but does an own file', async () => {
    const user = await newUser();
    const admin = await adminMfa();
    const { id } = await readyFile(user);

    await expectFailure(await call(admin, `GET /api/files/${id}/download`), 404, 'NOT_FOUND');
    await expectFailure(await call(admin, `DELETE /api/files/${id}`), 404, 'NOT_FOUND');
    expect((await listAll(admin)).items.map((entry) => entry.id)).not.toContain(id);
    expect((await readyFile(admin, 'admin.pdf')).file.filename).toBe('admin.pdf');
  });

  test('files/AC-14: pending files are not in GET /api/files and download gives NOT_FOUND', async () => {
    const user = await newUser();
    const { id } = await start(user);
    const ready = await readyFile(user, 'done.pdf');

    expect((await listAll(user)).items.map((entry) => entry.id)).toStrictEqual([ready.id]);
    await expectFailure(await call(user, `GET /api/files/${id}/download`), 404, 'NOT_FOUND');
  });
});

describe('files/AC-15 and files/AC-23: download URL and write-once', { timeout: LANG }, () => {
  test('files/AC-15: the download URL gives attachment with the original name and application/octet-stream, and expiresAt lies not beyond downloadUrlTtlSeconds', async () => {
    const user = await newUser();
    const name = 'Annual report café (final).pdf';
    const { id } = await readyFile(user, name, 9);

    const before = Date.now();
    const response = await call(user, `GET /api/files/${id}/download`);
    expect(response.status).toBe(200);
    const download = downloadAnswer.parse(await response.json());
    const expires = Date.parse(download.expiresAt);
    expect(expires).toBeGreaterThan(before);
    expect(expires).toBeLessThanOrEqual(Date.now() + FILE_LIMITS.downloadUrlTtlSeconds * 1000);

    const content = await t.app.fetch(new Request(download.url));
    expect(content.status).toBe(200);
    const disposition = content.headers.get('content-disposition') ?? '';
    expect(disposition.toLowerCase().startsWith('attachment')).toBe(true);
    expect(disposition).toContain(
      `filename*=UTF-8''${encodeURIComponent(name).replace(/[()]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`,
    );
    expect(content.headers.get('content-type')).toBe('application/octet-stream');
    expect(content.headers.get('x-content-type-options')).toBe('nosniff');
    expect(new Uint8Array(await content.arrayBuffer())).toStrictEqual(pdfBytes(9));
  });

  test('files/AC-15: the download URL no longer works after downloadUrlTtlSeconds', async () => {
    const user = await newUser();
    const { id } = await readyFile(user);
    const download = downloadAnswer.parse(await (await call(user, `GET /api/files/${id}/download`)).json());

    files.clock.offsetMs = (FILE_LIMITS.downloadUrlTtlSeconds + 1) * 1000;
    try {
      await expectFailure(await t.app.fetch(new Request(download.url)), 403, 'FORBIDDEN');
    } finally {
      files.clock.offsetMs = 0;
    }
  });

  test('files/AC-23: after complete the old upload URL fails (ALREADY_EXISTS) and the content stays the same', async () => {
    const user = await newUser();
    const { id, upload } = await readyFile(user, 'fixed.pdf', 5);

    await expectFailure(await putTo(upload, pdfBytes(6)), 409, 'ALREADY_EXISTS');

    const download = downloadAnswer.parse(await (await call(user, `GET /api/files/${id}/download`)).json());
    const content = await t.app.fetch(new Request(download.url));
    expect(new Uint8Array(await content.arrayBuffer())).toStrictEqual(pdfBytes(5));
  });
});

describe('files/AC-16: the maximum number of files', { timeout: LANG }, () => {
  // 99 rows as the user themselves (pending and ready together): directly, as 99 starts do not fit the rate limit.
  async function seed(who: Account, count: number): Promise<void> {
    await t.withUser(actorOf(who.userId), async (tx) => {
      await tx.execute(sql`insert into public.files (filename, content_type, size_bytes, upload_expires_at)
        select 'seed-' || g || '.pdf', 'application/pdf', 1024, now() + interval '1 day' from generate_series(1, ${count}::int) g`);
      await tx.execute(sql`update public.files set status = 'ready', upload_expires_at = null, completed_at = now()
        where filename in (select 'seed-' || g || '.pdf' from generate_series(1, ${Math.floor(count / 2)}::int) g)`);
    });
  }

  test('files/AC-16: at 99 own files exactly one of two simultaneous starts succeeds; the other gives FILE_LIMIT_REACHED (409)', async () => {
    const user = await newUser();
    await seed(user, FILE_LIMITS.maxPerUser - 1);
    expect(await rowsOf(user)).toHaveLength(FILE_LIMITS.maxPerUser - 1);

    const answers = await Promise.all([
      call(user, 'POST /api/files', startBody()),
      call(user, 'POST /api/files', startBody()),
    ]);

    const statuses = answers.map((response) => response.status).sort();
    expect(statuses).toStrictEqual([200, 409]);
    const error = answers.find((response) => response.status === 409);
    if (error === undefined) throw new Error('no second response');
    await expectFailure(error, 409, 'FILE_LIMIT_REACHED');
    expect(await rowsOf(user)).toHaveLength(FILE_LIMITS.maxPerUser);
  });

  test('files/AC-16: at 100 every start gives FILE_LIMIT_REACHED and no row is added', async () => {
    const user = await newUser();
    await seed(user, FILE_LIMITS.maxPerUser);

    for (let times = 0; times < 2; times += 1) {
      await expectFailure(await call(user, 'POST /api/files', startBody()), 409, 'FILE_LIMIT_REACHED');
    }
    expect(await rowsOf(user)).toHaveLength(FILE_LIMITS.maxPerUser);
  });

  test('files/AC-16: the advisory lock namespace of files differs from that of the jobs: a job lock on the same key does not hold up a start', async () => {
    const user = await newUser();
    const lock = await t.migrator.connect();
    try {
      await lock.query('begin');
      // The key with which the file route locks per owner (hashtext(owner_id)), in the namespace of the jobs.
      await lock.query('select pg_advisory_xact_lock($1::int, hashtext($2))', [JOB_LOCK_NAMESPACE, user.userId]);
      const request = call(user, 'POST /api/files', startBody());
      const outcome = await Promise.race([
        request.then((response) => response.status),
        new Promise<string>((resolve) =>
          setTimeout(() => {
            resolve('blocked by the job lock');
          }, 3000),
        ),
      ]);
      expect(outcome).toBe(200);
    } finally {
      await lock.query('rollback');
      lock.release();
    }
  });
});

describe('files/AC-17: deleting', { timeout: LANG }, () => {
  test('files/AC-17: DELETE takes the file out of the list, puts the key in app.file_deletions and download then gives NOT_FOUND; a second DELETE too', async () => {
    const user = await newUser();
    const keep = await readyFile(user, 'stays.pdf');
    const { id } = await readyFile(user, 'gone.pdf');
    const key = `files/${id}`;
    expect(await queued(key)).toBe(0);

    const response = await call(user, `DELETE /api/files/${id}`);
    expect(response.status).toBe(200);

    expect((await listAll(user)).items.map((entry) => entry.id)).toStrictEqual([keep.id]);
    expect(await queued(key)).toBe(1);
    expect(await queued(`files/${keep.id}`)).toBe(0);
    expect(await rowOf(user, id)).toBeUndefined();
    await expectFailure(await call(user, `GET /api/files/${id}/download`), 404, 'NOT_FOUND');
    await expectFailure(await call(user, `DELETE /api/files/${id}`), 404, 'NOT_FOUND');
  });

  test('files/AC-17: deleting a pending file works too (the key is in the queue)', async () => {
    const user = await newUser();
    const { id } = await start(user);

    expect((await call(user, `DELETE /api/files/${id}`)).status).toBe(200);

    expect(await queued(`files/${id}`)).toBe(1);
  });
});

describe('files/AC-18: roles, MFA and session', { timeout: LANG }, () => {
  const routes = [
    ['POST /api/files', startBody()],
    [`POST /api/files/${UUID}/complete`, undefined],
    ['GET /api/files', undefined],
    [`GET /api/files/${UUID}/download`, undefined],
    [`DELETE /api/files/${UUID}`, undefined],
  ] as const;

  const forbidden = [
    { name: 'without a session', who: noSession, status: 401, code: 'UNAUTHENTICATED' },
    { name: 'an account without a role', who: withoutRole, status: 403, code: 'FORBIDDEN' },
    { name: 'an admin without MFA', who: adminWithoutMfa, status: 403, code: 'MFA_REQUIRED' },
  ] as const;

  test.each(forbidden)(
    'files/AC-18: $name: all five routes give the fixed code, also when prepare fails',
    async ({ who, status, code }) => {
      const account = await who();
      files.control.failStat = true;
      try {
        for (const [route, body] of routes) {
          expect(await failure(await call(account, route, body)), route).toStrictEqual({ status, code });
        }
      } finally {
        files.control.failStat = false;
      }
    },
  );

  test.each(forbidden)(
    'files/AC-18: $name: also without an adapter every route gives the fixed code, never STORAGE_UNAVAILABLE',
    async ({ who, status, code }) => {
      const without = createAccountTestApp({ files: filesWithoutAdapter() });
      try {
        const account = await who();
        for (const [route, body] of routes) {
          const response = await without.callWith(account.browser, route, body === undefined ? {} : { body });
          expect(await failure(response), route).toStrictEqual({ status, code });
        }
      } finally {
        await without.close();
      }
    },
  );

  test('files/AC-18: an admin with MFA is allowed (own files, no others)', async () => {
    const admin = await adminMfa();
    const { id } = await start(admin);
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('files/AC-19 and files/AC-20: input', { timeout: LANG }, () => {
  test.each([
    ['ownerId', 'x'],
    ['owner_id', 'x'],
    ['storageKey', 'files/x'],
    ['status', 'ready'],
    ['id', UUID],
    ['extra', 1],
  ])('files/AC-19: POST /api/files with an unknown field %s gives VALIDATION and no row', async (field, value) => {
    const user = await newUser();
    await expectFailure(await call(user, 'POST /api/files', startBody({ [field]: value })), 400, 'VALIDATION');
    expect(await rowsOf(user)).toStrictEqual([]);
  });

  test('files/AC-19: an unknown field in the body of complete or in the query of the list gives VALIDATION; complete changes nothing', async () => {
    const user = await newUser();
    const { id } = await start(user);
    const before = await rowOf(user, id);

    await expectFailure(await call(user, `POST /api/files/${id}/complete`, { status: 'ready' }), 400, 'VALIDATION');
    await expectFailure(await call(user, 'GET /api/files?ownerId=x'), 400, 'VALIDATION');
    expect(await rowOf(user, id)).toStrictEqual(before);
  });

  test('files/AC-20: an empty name, control characters and a name above MAX_FILENAME_LENGTH give VALIDATION; exactly MAX_FILENAME_LENGTH is allowed', async () => {
    const user = await newUser();
    const bad = ['', 'a\u0000b.pdf', 'a\nb.pdf', 'a\tb.pdf', 'a\u007fb.pdf', 'x'.repeat(MAX_FILENAME_LENGTH + 1)];
    for (const filename of bad) {
      await expectFailure(await call(user, 'POST /api/files', startBody({ filename })), 400, 'VALIDATION');
    }
    expect(await rowsOf(user)).toStrictEqual([]);
    const ok = await call(user, 'POST /api/files', startBody({ filename: 'x'.repeat(MAX_FILENAME_LENGTH) }));
    expect(ok.status).toBe(200);
  });

  test('files/AC-20: no name, ../x.pdf included, ever ends up in storage_key or in the path on disk; that is always files/<id>', async () => {
    const user = await newUser();
    const { id, upload } = await start(user, startBody({ filename: '../x.pdf' }));
    expect((await putTo(upload, pdfBytes())).status).toBe(201);
    expect((await call(user, `POST /api/files/${id}/complete`)).status).toBe(200);

    const row = await rowOf(user, id);
    expect(row).toMatchObject({ filename: '../x.pdf', storage_key: `files/${id}` });
    expect(await readdir(path.join(files.dir, 'files'))).toContain(id);
    expect(await readdir(files.dir)).not.toContain('x.pdf');
    expect(upload.url).not.toContain('x.pdf');
  });
});

describe('files/AC-21: no adapter', { timeout: LANG }, () => {
  test('files/AC-21: with an app without an adapter all five routes give STORAGE_UNAVAILABLE (503), also for an id of another', async () => {
    const [a, b] = [await newUser(), await newUser()];
    const { id: foreign } = await readyFile(b);
    const without = createAccountTestApp({ files: filesWithoutAdapter() });
    try {
      for (const route of [
        'POST /api/files',
        `POST /api/files/${foreign}/complete`,
        `POST /api/files/${UUID}/complete`,
        'GET /api/files',
        `GET /api/files/${foreign}/download`,
        `GET /api/files/${UUID}/download`,
        `DELETE /api/files/${foreign}`,
        `DELETE /api/files/${UUID}`,
      ]) {
        const response = await without.callWith(
          a.browser,
          route,
          route === 'POST /api/files' ? { body: startBody() } : {},
        );
        expect(await failure(response), route).toStrictEqual({ status: 503, code: 'STORAGE_UNAVAILABLE' });
      }
      expect(await rowsOf(a)).toStrictEqual([]);
      expect(await rowsOf(b)).toHaveLength(1);
    } finally {
      await without.close();
    }
  });

  test('files/AC-21: an app built without files config (without extra env) gives STORAGE_UNAVAILABLE too; the own routes just work', async () => {
    const a = await newUser();
    const bare = createAccountTestApp();
    try {
      await expectFailure(await bare.callWith(a.browser, 'GET /api/files'), 503, 'STORAGE_UNAVAILABLE');
      expect((await bare.callWith(a.browser, 'GET /api/me')).status).toBe(200);
    } finally {
      await bare.close();
    }
  });
});

describe(
  'files/AC-31 (contract): an :id that is not a uuid gives VALIDATION without a call to the storage',
  { timeout: LANG },
  () => {
    test.each(['abc', '..%2Fx', '%2e%2e%2fetc', `${UUID}x`, 'files%2F' + UUID])(
      'files/AC-31: complete, download and DELETE with id %s give VALIDATION and do not call stat',
      async (id) => {
        const user = await newUser();
        const before = files.control.statCalls;
        for (const route of [
          `POST /api/files/${id}/complete`,
          `GET /api/files/${id}/download`,
          `DELETE /api/files/${id}`,
        ]) {
          await expectFailure(await call(user, route), 400, 'VALIDATION');
        }
        expect(files.control.statCalls).toBe(before);
      },
    );
  },
);

describe('files/AC-30 and the edge cases: a failing storage at complete', { timeout: LANG }, () => {
  test('files/AC-30: with an unreachable storage complete gives NOT_FOUND on an unknown or foreign id, 200 on a ready file and STORAGE_UNAVAILABLE on a pending file without a change', async () => {
    const [a, b] = [await newUser(), await newUser()];
    const done = await readyFile(a);
    const { id: pending } = await start(a);
    const before = await rowOf(a, pending);

    files.control.failStat = true;
    try {
      await expectFailure(await call(a, `POST /api/files/${UUID}/complete`), 404, 'NOT_FOUND');
      await expectFailure(await call(b, `POST /api/files/${done.id}/complete`), 404, 'NOT_FOUND');
      const again = await call(a, `POST /api/files/${done.id}/complete`);
      expect(again.status).toBe(200);
      expect(await again.json()).toStrictEqual(done.file);
      await expectFailure(await call(a, `POST /api/files/${pending}/complete`), 503, 'STORAGE_UNAVAILABLE');
    } finally {
      files.control.failStat = false;
    }
    expect(await rowOf(a, pending)).toStrictEqual(before);
  });
});
