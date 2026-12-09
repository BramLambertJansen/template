import { sql } from 'drizzle-orm';
import { drainBatches } from '#core/api/jobs/index.ts';
import type { JobDefinition, JobDeps } from '#core/api/jobs/index.ts';
import type { FileService } from '#core/api/storage/index.ts';
import { MAX_FILE_URL_TTL_SECONDS } from '#core/shared/limits.ts';
import { FILE_DELETION_BATCH } from '#shared/limits.ts';

// Job number 100: the first number of the app (MIN_APP_JOB_KEY in src/core/api/jobs/lock.ts).
const JOB = { name: 'files.delete-blobs', key: 100 } as const;

// The wait time of files.delete-blobs (spec bestandsopslag, part C, files/AC-32): a key is only claimed once it has
// been in the queue for at least uploadUrlTtlSeconds + margin. app.claim_file_deletions refuses anything above
// MAX_FILE_URL_TTL_SECONDS; this function throws earlier, so appJobs refuses a sum that is too large at startup.
export function deletionMinAgeSeconds(uploadUrlTtlSeconds: number, marginSeconds: number): number {
  const sum = uploadUrlTtlSeconds + marginSeconds;
  if (sum > MAX_FILE_URL_TTL_SECONDS) {
    throw new Error(
      `files.delete-blobs: uploadUrlTtlSeconds (${String(uploadUrlTtlSeconds)}) + FILE_DELETION_MARGIN_SECONDS ` +
        `(${String(marginSeconds)}) is ${String(sum)}, meer dan MAX_FILE_URL_TTL_SECONDS ` +
        `(${String(MAX_FILE_URL_TTL_SECONDS)}); verlaag uploadUrlTtlSeconds in src/shared/limits.ts`,
    );
  }
  return sum;
}

interface Batch {
  readonly claimed: number;
  readonly failures: readonly unknown[];
}

// One batch: claim in its own withJob transaction (try-lock; held by another instance: null), then per key a delete
// outside that transaction. Each successful delete finishes with app.finish_file_deletion; that one waits for the lock
// instead of skipping, so a concurrent claim by another instance does not drop the finishing. A failing delete leaves
// the row in place: the claim expires after FILE_DELETION_CLAIM_SECONDS (files/AC-25), so this round does not retry it.
async function deleteBatch(files: FileService, minAgeSeconds: number, { withJob }: JobDeps): Promise<Batch | null> {
  const claim = await withJob(JOB, async (tx) => {
    const result = await tx.execute<{ key: string }>(
      sql`select app.claim_file_deletions(${FILE_DELETION_BATCH}, ${minAgeSeconds}) as key`,
    );
    return result.rows.map((row) => row.key);
  });
  if (!claim.ran) return null;
  const failures: unknown[] = [];
  for (const key of claim.value) {
    try {
      await files.delete(key);
    } catch (error) {
      failures.push(error);
      continue;
    }
    await withJob(JOB, (tx) => tx.execute(sql`select app.finish_file_deletion(${key})`), { wait: true });
  }
  return { claimed: claim.value.length, failures };
}

// The job files.delete-blobs (spec bestandsopslag, part C: files/AC-24 to AC-28, AC-32): empties app.file_deletions in
// batches until nothing is ready anymore or the limit of one round is reached. A failing delete does not stop the
// round; the first error comes back after the round, so the runner logs its error class (like core.purge).
// minAgeSeconds comes from deletionMinAgeSeconds (appJobs).
export function filesDeleteBlobsJob(files: FileService, minAgeSeconds: number): JobDefinition {
  return {
    ...JOB,
    run: async (deps) => {
      const failures: unknown[] = [];
      await drainBatches(
        async () => {
          const batch = await deleteBatch(files, minAgeSeconds, deps);
          if (batch === null) return null;
          failures.push(...batch.failures);
          return batch.claimed;
        },
        { batchSize: FILE_DELETION_BATCH, signal: deps.signal },
      );
      if (failures.length > 0) throw failures[0];
    },
  };
}
