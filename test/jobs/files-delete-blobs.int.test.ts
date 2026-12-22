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

// Cleaning up files (spec bestandsopslag, part C: files/AC-24, files/AC-25, files/AC-26, files/AC-28, files/AC-29,
// files/AC-32): the task files.delete-blobs via runJobsOnce, as app_jobs, with the real local adapter (no mock; a wrapper
// only counts the calls of delete). The queue is filled by the trigger of part B or by the test itself as app_migrator (with
// its own queued_at, never the app's clock). Real database (`pnpm test:db`); what these tests commit they clean up
// themselves. The pgTAP side (claim, finish, limits, app.purge_expired) is in db/tests/file_deletions.sql.
//
// Expected of the implementation (contract for the developer): `appJobs({ files })` from src/api/jobs/index.ts returns the
// app's tasks; with an available FileService (`files.available`) exactly one task `files.delete-blobs` (number from 100),
// otherwise none.
const jobsPool = createPool(required('JOBS_DATABASE_URL'), { applicationName: 'files-delete-blobs-test', max: 4 });
const withJob = createWithJob(jobsPool);
const migrator = new pg.Pool({ connectionString: required('MIGRATOR_DATABASE_URL'), max: 2 });
const files: LocalFiles = createLocalFiles('http://localhost:5173');
const TASK = 'files.delete-blobs';
// The wait time of files.delete-blobs: the URL lifetime plus the margin (files/AC-32).
const WAIT = FILE_LIMITS.uploadUrlTtlSeconds + FILE_DELETION_MARGIN_SECONDS;
// A queued_at far enough back: well above WAIT.
const OLD = WAIT + 3600;

// The real adapter of the local storage with a count of delete per key and a short pause, so that two runners really
// meet each other. Without a pause a race cannot be told apart from two rounds one after the other.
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

// An object in the storage and a row in the queue, with queued_at `ageSeconds` ago.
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

describe('files.delete-blobs: delete and finish (files/AC-24)', () => {
  test('files/AC-24: a row in app.file_deletions: the task calls delete, the object is gone and the row disappears', async () => {
    const key = await enqueue(OLD);
    expect(await exists(key)).toBe(true);

    await runTask();

    expect(metered.deleted.filter((deleted) => deleted === key)).toStrictEqual([key]);
    expect(await exists(key)).toBe(false);
    expect(await rowOf(key)).toBeUndefined();
  });

  test('files/AC-24: a row whose object is already missing: delete is idempotent and the row still disappears', async () => {
    const key = await enqueue(OLD);
    await files.storage.delete(key);

    await runTask();

    expect(await rowOf(key)).toBeUndefined();
  });
});

describe('files.delete-blobs: a failing delete (files/AC-25)', () => {
  test('files/AC-25: a hanging first delete leaves its claim and the same round finishes the next key', async () => {
    const batch = [await enqueue(OLD), await enqueue(OLD)];
    const calls: string[] = [];
    const storage = defineFileStorage({
      ...files.storage,
      delete: (key) => {
        if (batch.includes(key)) {
          calls.push(key);
          if (calls.length === 1) return new Promise<never>(() => undefined);
        }
        return files.storage.delete(key);
      },
    });

    await runTask(createFileService(storage, { timeoutMs: 500 }));

    expect([...calls].sort()).toStrictEqual(batch.sort());
    for (const [index, key] of calls.entries()) {
      expect(await exists(key)).toBe(index === 0);
      expect(await rowOf(key)).toStrictEqual(index === 0 ? { attempts: 1, claimed: true } : undefined);
    }
  });

  test('files/AC-25: delete fails: the row stays, attempts rises and a next run picks it up only after claimed_until', async () => {
    const key = await enqueue(OLD);
    files.control.failDelete = true;

    await runTask();

    // The error does not stop the round (runTask throws no exception); the object and the row stay.
    expect(await exists(key)).toBe(true);
    expect(await rowOf(key)).toStrictEqual({ attempts: 1, claimed: true });

    // Right away a next run, the storage is reachable again: the claim is still running, so the row is left alone.
    files.control.failDelete = false;
    const deletedBefore = metered.deleted.length;
    await runTask();
    expect(metered.deleted.slice(deletedBefore).filter((deleted) => deleted === key)).toStrictEqual([]);
    expect(await exists(key)).toBe(true);
    expect(await rowOf(key)).toStrictEqual({ attempts: 1, claimed: true });

    // After claimed_until (the test lets it expire as app_migrator) it is tried again and succeeds.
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

  test('files/AC-25: every failed attempt raises attempts by one', async () => {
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

describe('files.delete-blobs: two runners at once (files/AC-26)', () => {
  test('files/AC-26: two transactions that claim at once: the second gets nothing of what the first holds', async () => {
    const mine = [await enqueue(OLD), await enqueue(OLD), await enqueue(OLD)];
    const claimedFirst = gate();
    const release = gate();
    const claim = (tx: Parameters<Parameters<typeof withJob>[1]>[0]) =>
      tx.execute(sql`select app.claim_file_deletions(100, 0) as key`);
    const keyOf = z.object({ key: z.string() });

    // Different task numbers, so different advisory locks: only the row locks separate the two claims.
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

    if (!firstResult.ran || !second.ran) throw new Error('task skipped');
    expect(firstResult.value).toStrictEqual(expect.arrayContaining(mine));
    expect(second.value.filter((key) => mine.includes(key))).toStrictEqual([]);
    expect(firstResult.value.filter((key) => second.value.includes(key))).toStrictEqual([]);
  });

  test('files/AC-26: two runners at once: every object is deleted by exactly one runner', async () => {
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

describe('files.delete-blobs: the wait time of an upload URL (files/AC-32)', () => {
  test('files/AC-32: a row that has been in the queue for less than uploadUrlTtlSeconds + FILE_DELETION_MARGIN_SECONDS is not claimed and delete is not called; after that it is', async () => {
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

    // Old enough without the margin (uploadUrlTtlSeconds + 5): without the margin it would be picked up now, with it not.
    await ageTo(FILE_LIMITS.uploadUrlTtlSeconds + 5);
    await runTask();
    expect(metered.deleted).not.toContain(key);
    expect(await exists(key)).toBe(true);
    expect(await rowOf(key)).toStrictEqual({ attempts: 0, claimed: false });

    // Just within the lifetime plus margin.
    await ageTo(WAIT - 10);
    await runTask();
    expect(metered.deleted).not.toContain(key);
    expect(await rowOf(key)).toStrictEqual({ attempts: 0, claimed: false });

    // Just after it.
    await ageTo(WAIT + 5);
    await runTask();
    expect(metered.deleted).toContain(key);
    expect(await exists(key)).toBe(false);
    expect(await rowOf(key)).toBeUndefined();
  });

  test('files/AC-32: the limit of app.claim_file_deletions is MAX_FILE_URL_TTL_SECONDS: that value succeeds, one more gives 22023', async () => {
    const sqlstateOf = (error: unknown): string | undefined => {
      const direct = z.object({ code: z.string() }).safeParse(error);
      if (direct.success) return direct.data.code;
      const wrapped = z.object({ cause: z.unknown() }).safeParse(error);
      return wrapped.success ? sqlstateOf(wrapped.data.cause) : undefined;
    };
    const claimWith = (seconds: number) =>
      withJob({ name: 'test.claim-grens', key: 4103 }, async (tx) => {
        await tx.execute(sql`select app.claim_file_deletions(1, ${seconds})`);
        // Roll back: the probe must not claim a row of someone else.
        throw new Error('roll back');
      }).catch((caught: unknown) => caught);

    const atLimit = await claimWith(MAX_FILE_URL_TTL_SECONDS);
    const overLimit = await claimWith(MAX_FILE_URL_TTL_SECONDS + 1);

    expect(atLimit).toMatchObject({ message: 'roll back' });
    expect(sqlstateOf(overLimit)).toBe('22023');
  });
});

describe('files.delete-blobs: account deletion (files/AC-28)', () => {
  test('files/AC-28: on deleting better_auth."user" all its keys are in the queue and after one run the objects no longer exist', async () => {
    const userId = `fdb-${randomUUID()}`;
    userIds.push(userId);
    await migrator.query(
      `insert into better_auth."user" (id, name, email, "emailVerified") values ($1, 'User FDB', $2, true)`,
      [userId, `${userId}@test.local`],
    );
    // As owner, with FORCE temporarily off (like db/tests/schrijfbaarheid.sql): the authorised way is the route, here the
    // point is the cascade.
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
    // The rows were just put in the queue (queued_at now): the wait time of AC-32 applies here too; the test lets it expire.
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

describe('files.delete-blobs: registration (files/AC-29)', () => {
  test('files/AC-29: without an adapter the app does not register the task files.delete-blobs', () => {
    expect(appJobs({ files: undefined }).map((job) => job.name)).not.toContain(TASK);
    expect(appJobs({ files: createFileService(undefined) }).map((job) => job.name)).not.toContain(TASK);
  });

  test('files/AC-29: with an adapter the app registers files.delete-blobs, with a task number from 100', () => {
    const registered = appJobs({ files: metered.service }).filter((job) => job.name === TASK);

    expect(registered).toHaveLength(1);
    expect(registered[0]?.key).toBeGreaterThanOrEqual(MIN_APP_JOB_KEY);
  });

  test('files/AC-29: without an adapter a round does nothing: no delete, the row stays', async () => {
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
