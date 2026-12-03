import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, afterEach, beforeEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { appJobs } from '../../src/api/jobs/index.ts';
import { createPool, createWithJob } from '../../src/core/api/db/testing.ts';
import { MIN_APP_JOB_KEY } from '../../src/core/api/jobs/lock.ts';
import { runJobsOnce } from '../../src/core/api/jobs/index.ts';
import { createFileService, defineFileStorage, type FileService } from '../../src/core/api/storage/index.ts';
import { MAX_FILE_URL_TTL_SECONDS } from '../../src/core/shared/limits.ts';
import { FILE_DELETION_MARGIN_SECONDS, FILE_LIMITS } from '../../src/shared/limits.ts';
import { createLocalFiles, type LocalFiles } from '../support/files.ts';
import { gate, required, sleep } from './harness.ts';

// Opruimen van bestanden (spec bestandsopslag, deel C: files/AC-24, files/AC-25, files/AC-26, files/AC-28, files/AC-29,
// files/AC-32): de taak files.delete-blobs via runJobsOnce, als app_jobs, met de echte lokale adapter (geen mock; een omhulling
// telt alleen de aanroepen van delete). De wachtrij vult de trigger van deel B of de test zelf als app_migrator (met een eigen
// queued_at, nooit de klok van de app). Echte database (`pnpm test:db`); wat deze tests committen ruimen ze zelf op. De
// pgTAP-kant (claim, finish, grenzen, app.purge_expired) staat in db/tests/file_deletions.sql.
//
// Verwacht van de implementatie (contract voor de developer): `appJobs({ files })` uit src/api/jobs/index.ts geeft de taken van de
// app; met een beschikbare FileService (`files.available`) precies één taak `files.delete-blobs` (nummer vanaf 100), anders geen.
const jobsPool = createPool(required('JOBS_DATABASE_URL'), { applicationName: 'files-delete-blobs-test', max: 4 });
const withJob = createWithJob(jobsPool);
const migrator = new pg.Pool({ connectionString: required('MIGRATOR_DATABASE_URL'), max: 2 });
const files: LocalFiles = createLocalFiles('http://localhost:5173');
const TASK = 'files.delete-blobs';
// De wachttijd van files.delete-blobs: de URL-termijn plus de marge (files/AC-32).
const WAIT = FILE_LIMITS.uploadUrlTtlSeconds + FILE_DELETION_MARGIN_SECONDS;
// Een queued_at ver genoeg terug: ruim boven WAIT.
const OLD = WAIT + 3600;

// De echte adapter van de lokale opslag met een telling van delete per sleutel en een korte pauze, zodat twee runners elkaar
// werkelijk tegenkomen. Zonder pauze is een race niet te onderscheiden van twee ronden na elkaar.
function meteredService(pauseMs = 0): { readonly service: FileService; readonly deleted: string[] } {
  const deleted: string[] = [];
  const storage = defineFileStorage({
    createUploadUrl: (request) => files.storage.createUploadUrl(request),
    createDownloadUrl: (request) => files.storage.createDownloadUrl(request),
    stat: (key) => files.storage.stat(key),
    delete: async (key) => {
      deleted.push(key);
      if (pauseMs > 0) await sleep(pauseMs);
      await files.storage.delete(key);
    },
    uploadOrigin: files.storage.uploadOrigin,
  });
  return { service: createFileService(storage), deleted };
}

let metered = meteredService();
const keys: string[] = [];
const userIds: string[] = [];

const queueRow = z.object({ attempts: z.number(), claimed: z.boolean() });
async function rowOf(key: string): Promise<z.infer<typeof queueRow> | undefined> {
  const { rows } = await migrator.query(
    'select attempts, claimed_until is not null and claimed_until > now() as claimed from app.file_deletions where storage_key = $1',
    [key],
  );
  return rows[0] === undefined ? undefined : queueRow.parse(rows[0]);
}

async function exists(key: string): Promise<boolean> {
  return (await files.storage.stat(key)) !== null;
}

// Een object in de opslag en een rij in de wachtrij, met queued_at `ageSeconds` geleden.
async function enqueue(ageSeconds: number): Promise<string> {
  const id = randomUUID();
  const key = `files/${id}`;
  await files.putObject(id, new Uint8Array([1, 2, 3]), 'application/pdf');
  await migrator.query(
    `insert into app.file_deletions (storage_key, queued_at) values ($1, pg_catalog.now() - $2 * interval '1 second')`,
    [key, ageSeconds],
  );
  keys.push(key);
  return key;
}

async function runTask(service: FileService | undefined = metered.service): Promise<unknown[]> {
  const logged: unknown[] = [];
  await runJobsOnce({ core: [], app: appJobs({ files: service }), withJob, log: (line) => logged.push(line) });
  return logged;
}

beforeEach(() => {
  metered = meteredService();
  files.control.failDelete = false;
});
afterEach(async () => {
  files.control.failDelete = false;
  if (keys.length > 0)
    await migrator.query('delete from app.file_deletions where storage_key = any($1)', [keys.splice(0)]);
  if (userIds.length > 0)
    await migrator.query('delete from better_auth."user" where id = any($1)', [userIds.splice(0)]);
});
afterAll(async () => {
  await Promise.all([jobsPool.end(), migrator.end(), files.cleanup()]);
});

describe('files.delete-blobs: delete en finish (files/AC-24)', () => {
  test('files/AC-24: een rij in app.file_deletions: de taak roept delete aan, het object is weg en de rij verdwijnt', async () => {
    const key = await enqueue(OLD);
    expect(await exists(key)).toBe(true);

    await runTask();

    expect(metered.deleted.filter((deleted) => deleted === key)).toStrictEqual([key]);
    expect(await exists(key)).toBe(false);
    expect(await rowOf(key)).toBeUndefined();
  });

  test('files/AC-24: een rij waarvan het object al ontbreekt: delete is idempotent en de rij verdwijnt toch', async () => {
    const key = await enqueue(OLD);
    await files.storage.delete(key);

    await runTask();

    expect(await rowOf(key)).toBeUndefined();
  });
});

describe('files.delete-blobs: een falende delete (files/AC-25)', () => {
  test('files/AC-25: delete faalt: de rij blijft, attempts stijgt en een volgende run pakt hem pas na claimed_until op', async () => {
    const key = await enqueue(OLD);
    files.control.failDelete = true;

    await runTask();

    // De fout stopt de ronde niet (runTask geeft geen uitzondering); het object en de rij blijven.
    expect(await exists(key)).toBe(true);
    expect(await rowOf(key)).toStrictEqual({ attempts: 1, claimed: true });

    // Direct een volgende run, de opslag is weer bereikbaar: de claim loopt nog, dus de rij blijft met rust.
    files.control.failDelete = false;
    const deletedBefore = metered.deleted.length;
    await runTask();
    expect(metered.deleted.slice(deletedBefore).filter((deleted) => deleted === key)).toStrictEqual([]);
    expect(await exists(key)).toBe(true);
    expect(await rowOf(key)).toStrictEqual({ attempts: 1, claimed: true });

    // Na claimed_until (de test laat hem verstrijken als app_migrator) wordt hij opnieuw geprobeerd en slaagt het.
    await migrator.query(
      `update app.file_deletions set claimed_until = pg_catalog.now() - interval '1 minute' where storage_key = $1`,
      [key],
    );
    const deletedBeforeRetry = metered.deleted.length;
    await runTask();
    expect(metered.deleted.slice(deletedBeforeRetry).filter((deleted) => deleted === key)).toStrictEqual([key]);
    expect(await exists(key)).toBe(false);
    expect(await rowOf(key)).toBeUndefined();
  });

  test('files/AC-25: elke mislukte poging verhoogt attempts met één', async () => {
    const key = await enqueue(OLD);
    files.control.failDelete = true;
    await runTask();
    await migrator.query(
      `update app.file_deletions set claimed_until = pg_catalog.now() - interval '1 minute' where storage_key = $1`,
      [key],
    );

    await runTask();

    expect(await rowOf(key)).toStrictEqual({ attempts: 2, claimed: true });
  });
});

describe('files.delete-blobs: twee runners tegelijk (files/AC-26)', () => {
  test('files/AC-26: twee transacties die tegelijk claimen: de tweede krijgt niets van wat de eerste vasthoudt', async () => {
    const mine = [await enqueue(OLD), await enqueue(OLD), await enqueue(OLD)];
    const claimedFirst = gate();
    const release = gate();
    const claim = (tx: Parameters<Parameters<typeof withJob>[1]>[0]) =>
      tx.execute(sql`select app.claim_file_deletions(100, 0) as key`);
    const keyOf = z.object({ key: z.string() });

    // Verschillende taaknummers, dus verschillende advisory locks: alleen de rijlocks scheiden de twee claims.
    const first = withJob({ name: 'test.claim-a', key: 4101 }, async (tx) => {
      const claimed = (await claim(tx)).rows.map((row) => keyOf.parse(row).key);
      claimedFirst.open();
      await release.opened;
      return claimed;
    });
    await claimedFirst.opened;
    const second = await withJob({ name: 'test.claim-b', key: 4102 }, async (tx) =>
      (await claim(tx)).rows.map((row) => keyOf.parse(row).key),
    );
    release.open();
    const firstResult = await first;

    if (!firstResult.ran || !second.ran) throw new Error('taak overgeslagen');
    expect(firstResult.value).toStrictEqual(expect.arrayContaining(mine));
    expect(second.value.filter((key) => mine.includes(key))).toStrictEqual([]);
    expect(firstResult.value.filter((key) => second.value.includes(key))).toStrictEqual([]);
  });

  test('files/AC-26: twee runners tegelijk: elk object wordt door precies één runner verwijderd', async () => {
    const mine = [await enqueue(OLD), await enqueue(OLD), await enqueue(OLD), await enqueue(OLD)];
    const slow = meteredService(150);

    await Promise.all([runTask(slow.service), runTask(slow.service)]);

    for (const key of mine) {
      expect(slow.deleted.filter((deleted) => deleted === key)).toStrictEqual([key]);
      expect(await exists(key)).toBe(false);
      expect(await rowOf(key)).toBeUndefined();
    }
  });
});

describe('files.delete-blobs: de wachttijd van een upload-URL (files/AC-32)', () => {
  test('files/AC-32: een rij die korter dan uploadUrlTtlSeconds + FILE_DELETION_MARGIN_SECONDS in de wachtrij staat wordt niet geclaimd en delete niet aangeroepen; daarna wel', async () => {
    const key = await enqueue(0);
    const ageTo = (seconds: number) =>
      migrator.query(
        `update app.file_deletions set queued_at = pg_catalog.now() - $2 * interval '1 second' where storage_key = $1`,
        [key, seconds],
      );

    await runTask();
    expect(metered.deleted).not.toContain(key);
    expect(await exists(key)).toBe(true);
    expect(await rowOf(key)).toStrictEqual({ attempts: 0, claimed: false });

    // Oud genoeg zonder marge (uploadUrlTtlSeconds + 5): zonder de marge zou hij nu opgepakt worden, met de marge niet.
    await ageTo(FILE_LIMITS.uploadUrlTtlSeconds + 5);
    await runTask();
    expect(metered.deleted).not.toContain(key);
    expect(await exists(key)).toBe(true);
    expect(await rowOf(key)).toStrictEqual({ attempts: 0, claimed: false });

    // Net binnen de termijn plus marge.
    await ageTo(WAIT - 10);
    await runTask();
    expect(metered.deleted).not.toContain(key);
    expect(await rowOf(key)).toStrictEqual({ attempts: 0, claimed: false });

    // Net erna.
    await ageTo(WAIT + 5);
    await runTask();
    expect(metered.deleted).toContain(key);
    expect(await exists(key)).toBe(false);
    expect(await rowOf(key)).toBeUndefined();
  });

  test('files/AC-32: de grens van app.claim_file_deletions is MAX_FILE_URL_TTL_SECONDS: die waarde slaagt, één meer geeft 22023', async () => {
    const sqlstateOf = (error: unknown): string | undefined => {
      const direct = z.object({ code: z.string() }).safeParse(error);
      if (direct.success) return direct.data.code;
      const wrapped = z.object({ cause: z.unknown() }).safeParse(error);
      return wrapped.success ? sqlstateOf(wrapped.data.cause) : undefined;
    };
    const claimWith = (seconds: number) =>
      withJob({ name: 'test.claim-grens', key: 4103 }, async (tx) => {
        await tx.execute(sql`select app.claim_file_deletions(1, ${seconds})`);
        // Terugdraaien: de proef mag geen rij van een ander claimen.
        throw new Error('terugdraaien');
      }).catch((caught: unknown) => caught);

    const atLimit = await claimWith(MAX_FILE_URL_TTL_SECONDS);
    const overLimit = await claimWith(MAX_FILE_URL_TTL_SECONDS + 1);

    expect(atLimit).toMatchObject({ message: 'terugdraaien' });
    expect(sqlstateOf(overLimit)).toBe('22023');
  });
});

describe('files.delete-blobs: accountverwijdering (files/AC-28)', () => {
  test('files/AC-28: bij het verwijderen van better_auth."user" staan al zijn sleutels in de wachtrij en na één run bestaan de objecten niet meer', async () => {
    const userId = `fdb-${randomUUID()}`;
    userIds.push(userId);
    await migrator.query(
      `insert into better_auth."user" (id, name, email, "emailVerified") values ($1, 'Gebruiker FDB', $2, true)`,
      [userId, `${userId}@test.local`],
    );
    // Als eigenaar, met FORCE tijdelijk uit (zoals db/tests/schrijfbaarheid.sql): de bevoegde weg is de route, hier gaat het om de cascade.
    const client = await migrator.connect();
    let ownKeys: string[];
    try {
      await client.query('begin');
      await client.query('alter table public.files no force row level security');
      const { rows } = await client.query(
        `insert into public.files (owner_id, filename, content_type, size_bytes, status, completed_at)
         select $1, 'fdb-' || g || '.pdf', 'application/pdf', 3, 'ready', pg_catalog.now() from generate_series(1, 3) g
         returning storage_key`,
        [userId],
      );
      await client.query('alter table public.files force row level security');
      await client.query('commit');
      ownKeys = rows.map((row) => z.object({ storage_key: z.string() }).parse(row).storage_key);
    } catch (error) {
      await client.query('rollback');
      throw error;
    } finally {
      client.release();
    }
    keys.push(...ownKeys);
    for (const key of ownKeys) await files.putObject(key.replace('files/', ''), new Uint8Array([9]), 'application/pdf');
    expect(ownKeys).toHaveLength(3);

    await migrator.query('delete from better_auth."user" where id = $1', [userId]);
    userIds.splice(0);
    // De rijen zijn net in de wachtrij gezet (queued_at nu): de wachttijd van AC-32 geldt ook hier; de test laat hem verstrijken.
    for (const key of ownKeys) expect(await rowOf(key)).toStrictEqual({ attempts: 0, claimed: false });
    await migrator.query(
      `update app.file_deletions set queued_at = pg_catalog.now() - $2 * interval '1 second' where storage_key = any($1)`,
      [ownKeys, OLD],
    );

    await runTask();

    for (const key of ownKeys) {
      expect(await exists(key)).toBe(false);
      expect(await rowOf(key)).toBeUndefined();
    }
    expect(metered.deleted).toStrictEqual(expect.arrayContaining(ownKeys));
  });
});

describe('files.delete-blobs: registratie (files/AC-29)', () => {
  test('files/AC-29: zonder adapter registreert de app de taak files.delete-blobs niet', () => {
    expect(appJobs({ files: undefined }).map((job) => job.name)).not.toContain(TASK);
    expect(appJobs({ files: createFileService(undefined) }).map((job) => job.name)).not.toContain(TASK);
  });

  test('files/AC-29: met een adapter registreert de app files.delete-blobs, met een taaknummer vanaf 100', () => {
    const registered = appJobs({ files: metered.service }).filter((job) => job.name === TASK);

    expect(registered).toHaveLength(1);
    expect(registered[0]?.key).toBeGreaterThanOrEqual(MIN_APP_JOB_KEY);
  });

  test('files/AC-29: zonder adapter doet een ronde niets: geen delete, de rij blijft', async () => {
    const key = await enqueue(OLD);

    await runJobsOnce({
      core: [],
      app: appJobs({ files: createFileService(undefined) }),
      withJob,
      log: () => undefined,
    });

    expect(await exists(key)).toBe(true);
    expect(await rowOf(key)).toStrictEqual({ attempts: 0, claimed: false });
  });
});
