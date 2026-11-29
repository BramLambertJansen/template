import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { JOB_LOCK_NAMESPACE } from '../../src/core/api/jobs/index.ts';
import { UserId } from '../../src/core/shared/ids.ts';
import { MAX_FILE_BYTES, MAX_FILENAME_LENGTH } from '../../src/core/shared/limits.ts';
import { FILE_LIMITS } from '../../src/shared/limits.ts';
import { APP_ORIGIN } from '../auth/harness.ts';
import { createSecurityFixtures } from '../security/fixtures.ts';
import { createLocalFiles, filesWithoutAdapter } from '../support/files.ts';
import { createAccountTestApp } from './account-harness.ts';

// Bestandsopslag, deel B (spec bestandsopslag, AC-7 t/m AC-23 en het contractdeel van AC-31): metadata, routes en de volledige
// start -> upload -> complete -> download -> verwijderen tegen de echte stack (Postgres met RLS, Better Auth, Mailpit) en de echte
// lokale adapter (geen mocks). Echte accounts met echte sessies; wat een test committeert, hoort bij zijn eigen account. De
// uploadstap is de PUT naar de signed URL uit het antwoord, door de app zelf (de dev-route, buiten CSRF en login).
// Antwoorden worden met lokale zod-schema's gelezen (geen import van het contract): de test toetst het gedrag, niet de implementatie.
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
  filename: 'rapport.pdf',
  contentType: PDF,
  sizeBytes: PDF_SIZE,
  ...extra,
});

interface Account {
  readonly userId: string;
  readonly browser: Parameters<typeof t.callWith>[0];
}

const iso = z.string().refine((value) => !Number.isNaN(Date.parse(value)), 'geen ISO-tijd');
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
const listAnswer = z.looseObject({ items: z.array(fileItem), nextCursor: z.string().nullable() });
const downloadAnswer = z.looseObject({ url: z.string(), expiresAt: iso });
const errorBody = z.object({ code: z.string(), requestId: z.string() }).strict();

async function newUser(): Promise<Account> {
  return t.account('user');
}

const call = (who: Account, route: string, body?: unknown) =>
  t.callWith(who.browser, route, body === undefined ? {} : { body });

// De fout van een antwoord: status en code, en de vorm is precies { code, requestId } (R-SEC-02).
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

// start -> PUT -> complete; geeft het bestand zoals complete het teruggaf.
async function readyFile(who: Account, filename = 'rapport.pdf', fill = 7) {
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

// De rijen van deze eigenaar (via RLS als hijzelf): alle kolommen, tijd als tekst zodat "ongewijzigd" een vergelijking is.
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

// Een gebruiker met rol en MFA, een admin zonder MFA en een account zonder rol, elk één keer per bestand.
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
const zonderRol = once(() => t.actor('zonderRol', 'lezen'));
const geenSessie = once(() => t.actor('geenSessie', 'lezen'));

// ---------------------------------------------------------------------------------------------------------------------
describe('files/AC-7: de hele flow tegen de echte stack', { timeout: LANG }, () => {
  test('files/AC-7: start, upload, complete, lijst en download: het bestand staat er met naam, grootte en datum en de inhoud klopt', async () => {
    const user = await newUser();
    const { id, upload } = await start(user, startBody({ filename: 'Jaarverslag één.pdf' }));
    expect(upload.headers['Content-Type'] ?? upload.headers['content-type']).toBe(PDF);

    // Zolang er niet is geüpload en afgerond, staat het bestand niet in de lijst (files/AC-14).
    expect((await listAll(user)).items).toStrictEqual([]);
    expect((await putTo(upload, pdfBytes(3))).status).toBe(201);
    const done = await call(user, `POST /api/files/${id}/complete`);
    expect(done.status).toBe(200);

    const item = fileItem.parse(await done.json());
    expect(item).toMatchObject({ id, filename: 'Jaarverslag één.pdf', contentType: PDF, sizeBytes: PDF_SIZE });
    const listed = (await listAll(user)).items;
    expect(listed.map((entry) => entry.id)).toStrictEqual([id]);
    expect(listed[0]).toMatchObject({ filename: 'Jaarverslag één.pdf', sizeBytes: PDF_SIZE });
    expect(Number.isNaN(Date.parse(z.object({ createdAt: iso }).parse(listed[0]).createdAt))).toBe(false);

    const download = downloadAnswer.parse(await (await call(user, `GET /api/files/${id}/download`)).json());
    const content = await t.app.fetch(new Request(download.url));
    expect(content.status).toBe(200);
    expect(new Uint8Array(await content.arrayBuffer())).toStrictEqual(pdfBytes(3));
  });

  test('files/AC-7: de lijst pagineert met een cursor: elke pagina heeft hooguit limit bestanden, geen dubbelen, niets mist', async () => {
    const user = await newUser();
    const ids = [
      (await readyFile(user, 'een.pdf')).id,
      (await readyFile(user, 'twee.pdf')).id,
      (await readyFile(user, 'drie.pdf')).id,
    ];

    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const page = await listAll(user, cursor === null ? '?limit=2' : `?limit=2&cursor=${encodeURIComponent(cursor)}`);
      expect(page.items.length).toBeLessThanOrEqual(2);
      seen.push(...page.items.map((entry) => entry.id));
      cursor = page.nextCursor;
      pages += 1;
    } while (cursor !== null && pages < 10);

    expect(pages).toBe(2);
    expect([...seen].sort()).toStrictEqual([...ids].sort());
  });

  test('files/AC-7: een gemanipuleerde cursor geeft VALIDATION', async () => {
    const user = await newUser();
    await expectFailure(await call(user, 'GET /api/files?cursor=kapot'), 400, 'VALIDATION');
  });
});

describe('files/AC-8 en files/AC-9: type en grootte worden in de handler getoetst', { timeout: LANG }, () => {
  test('files/AC-8: een type buiten allowedTypes geeft FILE_TYPE_NOT_ALLOWED (409) en geen rij', async () => {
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

  test('files/AC-9: boven FILE_LIMITS.maxBytes, boven MAX_FILE_BYTES en boven elke waarde geeft FILE_TOO_LARGE (409), niet VALIDATION, en geen rij', async () => {
    const user = await newUser();
    for (const sizeBytes of [FILE_LIMITS.maxBytes + 1, MAX_FILE_BYTES + 1, Number.MAX_SAFE_INTEGER]) {
      await expectFailure(await call(user, 'POST /api/files', startBody({ sizeBytes })), 409, 'FILE_TOO_LARGE');
    }
    expect(await rowsOf(user)).toStrictEqual([]);
  });

  test('files/AC-9: precies FILE_LIMITS.maxBytes mag; 0, negatief en een breuk zijn VALIDATION', async () => {
    const user = await newUser();
    const ok = await call(user, 'POST /api/files', startBody({ sizeBytes: FILE_LIMITS.maxBytes }));
    expect(ok.status).toBe(200);
    for (const sizeBytes of [0, -1, 1.5, '1024']) {
      await expectFailure(await call(user, 'POST /api/files', startBody({ sizeBytes })), 400, 'VALIDATION');
    }
    expect(await rowsOf(user)).toHaveLength(1);
  });
});

describe('files/AC-10, files/AC-11 en files/AC-12: complete', { timeout: LANG }, () => {
  test('files/AC-10: een object met een andere grootte onder de sleutel geeft FILE_UPLOAD_INCOMPLETE; de rij blijft ongewijzigd pending en staat niet in de lijst', async () => {
    const user = await newUser();
    const { id } = await start(user);
    await files.putObject(id, new Uint8Array(PDF_SIZE - 1).fill(1), PDF);
    const voor = await rowOf(user, id);

    await expectFailure(await call(user, `POST /api/files/${id}/complete`), 409, 'FILE_UPLOAD_INCOMPLETE');

    expect(voor).toMatchObject({ status: 'pending', completed_at: null });
    expect(await rowOf(user, id)).toStrictEqual(voor);
    expect((await listAll(user)).items).toStrictEqual([]);
  });

  test('files/AC-10: een object met de goede grootte maar een ander type is ook onvolledig', async () => {
    const user = await newUser();
    const { id } = await start(user);
    await files.putObject(id, pdfBytes(), 'text/plain');
    const voor = await rowOf(user, id);

    await expectFailure(await call(user, `POST /api/files/${id}/complete`), 409, 'FILE_UPLOAD_INCOMPLETE');

    expect(await rowOf(user, id)).toStrictEqual(voor);
  });

  test('files/AC-11: zonder object onder de sleutel geeft complete FILE_UPLOAD_INCOMPLETE en blijft de rij ongewijzigd pending', async () => {
    const user = await newUser();
    const { id } = await start(user);
    const voor = await rowOf(user, id);

    await expectFailure(await call(user, `POST /api/files/${id}/complete`), 409, 'FILE_UPLOAD_INCOMPLETE');

    expect(voor).toMatchObject({ status: 'pending' });
    expect(await rowOf(user, id)).toStrictEqual(voor);
  });

  test('files/AC-12: complete op een ready-bestand geeft elke keer 200 met hetzelfde bestand en laat completed_at en de rest ongewijzigd', async () => {
    const user = await newUser();
    const { id, file } = await readyFile(user);
    const voor = await rowOf(user, id);
    expect(voor).toMatchObject({ status: 'ready', upload_expires_at: null });

    for (let keer = 0; keer < 2; keer += 1) {
      const again = await call(user, `POST /api/files/${id}/complete`);
      expect(again.status).toBe(200);
      expect(await again.json()).toStrictEqual(file);
    }
    expect(await rowOf(user, id)).toStrictEqual(voor);
  });

  test('files/AC-12: complete met het eigen id in hoofdletters (z.uuid() accepteert dat) geeft 200 en hetzelfde bestand ready, met het id in kleine letters', async () => {
    const user = await newUser();
    const { id, upload } = await start(user);
    expect((await putTo(upload, pdfBytes())).status).toBe(201);

    const response = await call(user, `POST /api/files/${id.toUpperCase()}/complete`);

    expect(response.status, await response.clone().text()).toBe(200);
    expect(fileItem.parse(await response.json())).toMatchObject({ id: id.toLowerCase() });
    expect(await rowOf(user, id)).toMatchObject({ status: 'ready', upload_expires_at: null });
  });

  test('files/AC-12: twee keer tegelijk complete op een ready-bestand geeft twee keer 200 met hetzelfde bestand', async () => {
    const user = await newUser();
    const { id, file } = await readyFile(user);
    const voor = await rowOf(user, id);

    const [een, twee] = await Promise.all([
      call(user, `POST /api/files/${id}/complete`),
      call(user, `POST /api/files/${id}/complete`),
    ]);

    expect([een.status, twee.status]).toStrictEqual([200, 200]);
    expect([await een.json(), await twee.json()]).toStrictEqual([file, file]);
    expect(await rowOf(user, id)).toStrictEqual(voor);
  });

  test('files/AC-12: twee keer tegelijk complete op een pending-bestand met object: één zet ready, de ander raakt 0 rijen en geeft ook 200 met hetzelfde bestand', async () => {
    const user = await newUser();
    const { id, upload } = await start(user);
    expect((await putTo(upload, pdfBytes())).status).toBe(201);

    const [een, twee] = await Promise.all([
      call(user, `POST /api/files/${id}/complete`),
      call(user, `POST /api/files/${id}/complete`),
    ]);

    expect([een.status, twee.status]).toStrictEqual([200, 200]);
    expect(await een.json()).toStrictEqual(await twee.json());
    const na = await rowOf(user, id);
    expect(na).toMatchObject({ status: 'ready', upload_expires_at: null });
    expect(na?.completed_at).not.toBeNull();
    expect(await rowOf(user, id)).toStrictEqual(na);
  });
});

describe('files/AC-13 en files/AC-14: eigenaar en zichtbaarheid', { timeout: LANG }, () => {
  test('files/AC-13: B krijgt voor complete, download en DELETE op een bestand van A hetzelfde antwoord (NOT_FOUND) als voor een onbekend id', async () => {
    const [a, b] = [await newUser(), await newUser()];
    const { id } = await readyFile(a);
    const { id: pendingId } = await start(a);
    const voorA = await rowsOf(a);

    for (const [route, vreemd, onbekend] of [
      ['POST', `/api/files/${id}/complete`, `/api/files/${UUID}/complete`],
      ['POST', `/api/files/${pendingId}/complete`, `/api/files/${UUID}/complete`],
      ['GET', `/api/files/${id}/download`, `/api/files/${UUID}/download`],
      ['DELETE', `/api/files/${id}`, `/api/files/${UUID}`],
    ] as const) {
      const echt = await call(b, `${route} ${vreemd}`);
      const leeg = await call(b, `${route} ${onbekend}`);
      expect(await failure(echt), `${route} ${vreemd}`).toStrictEqual({ status: 404, code: 'NOT_FOUND' });
      expect(await failure(leeg), `${route} ${onbekend}`).toStrictEqual({ status: 404, code: 'NOT_FOUND' });
    }
    expect((await listAll(b)).items).toStrictEqual([]);
    expect(await rowsOf(a)).toStrictEqual(voorA);
  });

  test('files/AC-13: ook een admin met MFA ziet en raakt geen bestanden van een ander (NOT_FOUND, OV-10), en een eigen bestand wel', async () => {
    const user = await newUser();
    const admin = await adminMfa();
    const { id } = await readyFile(user);

    await expectFailure(await call(admin, `GET /api/files/${id}/download`), 404, 'NOT_FOUND');
    await expectFailure(await call(admin, `DELETE /api/files/${id}`), 404, 'NOT_FOUND');
    expect((await listAll(admin)).items.map((entry) => entry.id)).not.toContain(id);
    expect((await readyFile(admin, 'admin.pdf')).file.filename).toBe('admin.pdf');
  });

  test('files/AC-14: pending-bestanden staan niet in GET /api/files en download geeft NOT_FOUND', async () => {
    const user = await newUser();
    const { id } = await start(user);
    const ready = await readyFile(user, 'klaar.pdf');

    expect((await listAll(user)).items.map((entry) => entry.id)).toStrictEqual([ready.id]);
    await expectFailure(await call(user, `GET /api/files/${id}/download`), 404, 'NOT_FOUND');
  });
});

describe('files/AC-15 en files/AC-23: download-URL en write-once', { timeout: LANG }, () => {
  test('files/AC-15: de download-URL geeft attachment met de oorspronkelijke naam en application/octet-stream, en expiresAt ligt niet voorbij downloadUrlTtlSeconds', async () => {
    const user = await newUser();
    const naam = 'Jaarverslag één (def).pdf';
    const { id } = await readyFile(user, naam, 9);

    const voor = Date.now();
    const response = await call(user, `GET /api/files/${id}/download`);
    expect(response.status).toBe(200);
    const download = downloadAnswer.parse(await response.json());
    const expires = Date.parse(download.expiresAt);
    expect(expires).toBeGreaterThan(voor);
    expect(expires).toBeLessThanOrEqual(Date.now() + FILE_LIMITS.downloadUrlTtlSeconds * 1000);

    const content = await t.app.fetch(new Request(download.url));
    expect(content.status).toBe(200);
    const disposition = content.headers.get('content-disposition') ?? '';
    expect(disposition.toLowerCase().startsWith('attachment')).toBe(true);
    expect(disposition).toContain(
      `filename*=UTF-8''${encodeURIComponent(naam).replace(/[()]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`,
    );
    expect(content.headers.get('content-type')).toBe('application/octet-stream');
    expect(content.headers.get('x-content-type-options')).toBe('nosniff');
    expect(new Uint8Array(await content.arrayBuffer())).toStrictEqual(pdfBytes(9));
  });

  test('files/AC-15: de download-URL werkt niet meer na downloadUrlTtlSeconds', async () => {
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

  test('files/AC-23: na complete faalt de oude upload-URL (ALREADY_EXISTS) en blijft de inhoud gelijk', async () => {
    const user = await newUser();
    const { id, upload } = await readyFile(user, 'vast.pdf', 5);

    await expectFailure(await putTo(upload, pdfBytes(6)), 409, 'ALREADY_EXISTS');

    const download = downloadAnswer.parse(await (await call(user, `GET /api/files/${id}/download`)).json());
    const content = await t.app.fetch(new Request(download.url));
    expect(new Uint8Array(await content.arrayBuffer())).toStrictEqual(pdfBytes(5));
  });
});

describe('files/AC-16: het maximum aantal bestanden', { timeout: LANG }, () => {
  // 99 rijen als de gebruiker zelf (pending en ready samen): rechtstreeks, want 99 starts passen niet onder de rate limit.
  async function seed(who: Account, count: number): Promise<void> {
    await t.withUser(actorOf(who.userId), async (tx) => {
      await tx.execute(sql`insert into public.files (filename, content_type, size_bytes, upload_expires_at)
        select 'seed-' || g || '.pdf', 'application/pdf', 1024, now() + interval '1 day' from generate_series(1, ${count}::int) g`);
      await tx.execute(sql`update public.files set status = 'ready', upload_expires_at = null, completed_at = now()
        where filename in (select 'seed-' || g || '.pdf' from generate_series(1, ${Math.floor(count / 2)}::int) g)`);
    });
  }

  test('files/AC-16: bij 99 eigen bestanden slaagt van twee gelijktijdige starts er precies één; de ander geeft FILE_LIMIT_REACHED (409)', async () => {
    const user = await newUser();
    await seed(user, FILE_LIMITS.maxPerUser - 1);
    expect(await rowsOf(user)).toHaveLength(FILE_LIMITS.maxPerUser - 1);

    const antwoorden = await Promise.all([
      call(user, 'POST /api/files', startBody()),
      call(user, 'POST /api/files', startBody()),
    ]);

    const statussen = antwoorden.map((response) => response.status).sort();
    expect(statussen).toStrictEqual([200, 409]);
    const fout = antwoorden.find((response) => response.status === 409);
    if (fout === undefined) throw new Error('geen tweede antwoord');
    await expectFailure(fout, 409, 'FILE_LIMIT_REACHED');
    expect(await rowsOf(user)).toHaveLength(FILE_LIMITS.maxPerUser);
  });

  test('files/AC-16: bij 100 geeft elke start FILE_LIMIT_REACHED en komt er geen rij bij', async () => {
    const user = await newUser();
    await seed(user, FILE_LIMITS.maxPerUser);

    for (let keer = 0; keer < 2; keer += 1) {
      await expectFailure(await call(user, 'POST /api/files', startBody()), 409, 'FILE_LIMIT_REACHED');
    }
    expect(await rowsOf(user)).toHaveLength(FILE_LIMITS.maxPerUser);
  });

  test('files/AC-16: de advisory-lock-namespace van bestanden verschilt van die van de jobs: een job-lock op dezelfde sleutel houdt een start niet op', async () => {
    const user = await newUser();
    const lock = await t.migrator.connect();
    try {
      await lock.query('begin');
      // De sleutel waarmee de bestandsroute per eigenaar lockt (hashtext(owner_id)), in de namespace van de jobs.
      await lock.query('select pg_advisory_xact_lock($1::int, hashtext($2))', [JOB_LOCK_NAMESPACE, user.userId]);
      const request = call(user, 'POST /api/files', startBody());
      const uitkomst = await Promise.race([
        request.then((response) => response.status),
        new Promise<string>((resolve) =>
          setTimeout(() => {
            resolve('geblokkeerd door de job-lock');
          }, 3000),
        ),
      ]);
      expect(uitkomst).toBe(200);
    } finally {
      await lock.query('rollback');
      lock.release();
    }
  });
});

describe('files/AC-17: verwijderen', { timeout: LANG }, () => {
  test('files/AC-17: DELETE haalt het bestand uit de lijst, zet de sleutel in app.file_deletions en download geeft daarna NOT_FOUND; een tweede DELETE ook', async () => {
    const user = await newUser();
    const keep = await readyFile(user, 'blijft.pdf');
    const { id } = await readyFile(user, 'weg.pdf');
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

  test('files/AC-17: een pending-bestand verwijderen werkt ook (de sleutel staat in de wachtrij)', async () => {
    const user = await newUser();
    const { id } = await start(user);

    expect((await call(user, `DELETE /api/files/${id}`)).status).toBe(200);

    expect(await queued(`files/${id}`)).toBe(1);
  });
});

describe('files/AC-18: rollen, MFA en sessie', { timeout: LANG }, () => {
  const routes = [
    ['POST /api/files', startBody()],
    [`POST /api/files/${UUID}/complete`, undefined],
    ['GET /api/files', undefined],
    [`GET /api/files/${UUID}/download`, undefined],
    [`DELETE /api/files/${UUID}`, undefined],
  ] as const;

  const verboden = [
    { naam: 'zonder sessie', wie: geenSessie, status: 401, code: 'UNAUTHENTICATED' },
    { naam: 'een account zonder rol', wie: zonderRol, status: 403, code: 'FORBIDDEN' },
    { naam: 'een admin zonder MFA', wie: adminZonderMfa, status: 403, code: 'MFA_REQUIRED' },
  ] as const;

  test.each(verboden)(
    'files/AC-18: $naam: alle vijf de routes geven de vaste code, ook als prepare faalt',
    async ({ wie, status, code }) => {
      const account = await wie();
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

  test.each(verboden)(
    'files/AC-18: $naam: ook zonder adapter geeft elke route de vaste code, nooit STORAGE_UNAVAILABLE',
    async ({ wie, status, code }) => {
      const zonder = createAccountTestApp({ files: filesWithoutAdapter() });
      try {
        const account = await wie();
        for (const [route, body] of routes) {
          const response = await zonder.callWith(account.browser, route, body === undefined ? {} : { body });
          expect(await failure(response), route).toStrictEqual({ status, code });
        }
      } finally {
        await zonder.close();
      }
    },
  );

  test('files/AC-18: een admin met MFA mag wel (eigen bestanden, geen andere)', async () => {
    const admin = await adminMfa();
    const { id } = await start(admin);
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('files/AC-19 en files/AC-20: input', { timeout: LANG }, () => {
  test.each([
    ['ownerId', 'x'],
    ['owner_id', 'x'],
    ['storageKey', 'files/x'],
    ['status', 'ready'],
    ['id', UUID],
    ['extra', 1],
  ])('files/AC-19: POST /api/files met een onbekend veld %s geeft VALIDATION en geen rij', async (veld, waarde) => {
    const user = await newUser();
    await expectFailure(await call(user, 'POST /api/files', startBody({ [veld]: waarde })), 400, 'VALIDATION');
    expect(await rowsOf(user)).toStrictEqual([]);
  });

  test('files/AC-19: een onbekend veld in de body van complete of in de query van de lijst geeft VALIDATION; complete verandert niets', async () => {
    const user = await newUser();
    const { id } = await start(user);
    const voor = await rowOf(user, id);

    await expectFailure(await call(user, `POST /api/files/${id}/complete`, { status: 'ready' }), 400, 'VALIDATION');
    await expectFailure(await call(user, 'GET /api/files?ownerId=x'), 400, 'VALIDATION');
    expect(await rowOf(user, id)).toStrictEqual(voor);
  });

  test('files/AC-20: een lege naam, stuurtekens en een naam boven MAX_FILENAME_LENGTH geven VALIDATION; precies MAX_FILENAME_LENGTH mag', async () => {
    const user = await newUser();
    const slecht = ['', 'a\u0000b.pdf', 'a\nb.pdf', 'a\tb.pdf', 'a\u007fb.pdf', 'x'.repeat(MAX_FILENAME_LENGTH + 1)];
    for (const filename of slecht) {
      await expectFailure(await call(user, 'POST /api/files', startBody({ filename })), 400, 'VALIDATION');
    }
    expect(await rowsOf(user)).toStrictEqual([]);
    const ok = await call(user, 'POST /api/files', startBody({ filename: 'x'.repeat(MAX_FILENAME_LENGTH) }));
    expect(ok.status).toBe(200);
  });

  test('files/AC-20: elke naam, ook ../x.pdf, komt nooit in storage_key of in het pad op schijf; die is altijd files/<id>', async () => {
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

describe('files/AC-21: geen adapter', { timeout: LANG }, () => {
  test('files/AC-21: met een app zonder adapter geven alle vijf de routes STORAGE_UNAVAILABLE (503), ook voor een id van een ander', async () => {
    const [a, b] = [await newUser(), await newUser()];
    const { id: vreemd } = await readyFile(b);
    const zonder = createAccountTestApp({ files: filesWithoutAdapter() });
    try {
      for (const route of [
        'POST /api/files',
        `POST /api/files/${vreemd}/complete`,
        `POST /api/files/${UUID}/complete`,
        'GET /api/files',
        `GET /api/files/${vreemd}/download`,
        `GET /api/files/${UUID}/download`,
        `DELETE /api/files/${vreemd}`,
        `DELETE /api/files/${UUID}`,
      ]) {
        const response = await zonder.callWith(
          a.browser,
          route,
          route === 'POST /api/files' ? { body: startBody() } : {},
        );
        expect(await failure(response), route).toStrictEqual({ status: 503, code: 'STORAGE_UNAVAILABLE' });
      }
      expect(await rowsOf(a)).toStrictEqual([]);
      expect(await rowsOf(b)).toHaveLength(1);
    } finally {
      await zonder.close();
    }
  });

  test('files/AC-21: een app gebouwd zonder files-config (zonder extra env) geeft ook STORAGE_UNAVAILABLE; de eigen routes werken gewoon', async () => {
    const a = await newUser();
    const kaal = createAccountTestApp();
    try {
      await expectFailure(await kaal.callWith(a.browser, 'GET /api/files'), 503, 'STORAGE_UNAVAILABLE');
      expect((await kaal.callWith(a.browser, 'GET /api/me')).status).toBe(200);
    } finally {
      await kaal.close();
    }
  });
});

describe(
  'files/AC-31 (contract): een :id dat geen uuid is geeft VALIDATION zonder aanroep naar de opslag',
  { timeout: LANG },
  () => {
    test.each(['abc', '..%2Fx', '%2e%2e%2fetc', `${UUID}x`, 'files%2F' + UUID])(
      'files/AC-31: complete, download en DELETE met id %s geven VALIDATION en roepen stat niet aan',
      async (id) => {
        const user = await newUser();
        const voor = files.control.statCalls;
        for (const route of [
          `POST /api/files/${id}/complete`,
          `GET /api/files/${id}/download`,
          `DELETE /api/files/${id}`,
        ]) {
          await expectFailure(await call(user, route), 400, 'VALIDATION');
        }
        expect(files.control.statCalls).toBe(voor);
      },
    );
  },
);

describe('files/AC-30 en de randgevallen: een falende opslag bij complete', { timeout: LANG }, () => {
  test('files/AC-30: bij een onbereikbare opslag geeft complete op een onbekend of vreemd id NOT_FOUND, op een ready-bestand 200 en op een pending-bestand STORAGE_UNAVAILABLE zonder wijziging', async () => {
    const [a, b] = [await newUser(), await newUser()];
    const klaar = await readyFile(a);
    const { id: pending } = await start(a);
    const voor = await rowOf(a, pending);

    files.control.failStat = true;
    try {
      await expectFailure(await call(a, `POST /api/files/${UUID}/complete`), 404, 'NOT_FOUND');
      await expectFailure(await call(b, `POST /api/files/${klaar.id}/complete`), 404, 'NOT_FOUND');
      const again = await call(a, `POST /api/files/${klaar.id}/complete`);
      expect(again.status).toBe(200);
      expect(await again.json()).toStrictEqual(klaar.file);
      await expectFailure(await call(a, `POST /api/files/${pending}/complete`), 503, 'STORAGE_UNAVAILABLE');
    } finally {
      files.control.failStat = false;
    }
    expect(await rowOf(a, pending)).toStrictEqual(voor);
  });
});
