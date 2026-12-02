import { sql } from 'drizzle-orm';
import { drainBatches } from '#core/api/jobs/index.ts';
import type { JobDefinition, JobDeps } from '#core/api/jobs/index.ts';
import type { FileService } from '#core/api/storage/index.ts';
import { FILE_DELETION_BATCH, FILE_LIMITS } from '#shared/limits.ts';

// Taaknummer 100: het eerste nummer van de app (MIN_APP_JOB_KEY in src/core/api/jobs/lock.ts).
const JOB = { name: 'files.delete-blobs', key: 100 } as const;

interface Batch {
  readonly claimed: number;
  readonly failures: readonly unknown[];
}

// Eén batch: claimen in een eigen withJob-transactie (try-lock; bezet bij een andere instantie: null), daarna per sleutel
// delete buiten die transactie. Elke geslaagde delete rondt af met app.finish_file_deletion; die wacht op de lock in plaats van
// over te slaan, zodat een gelijktijdige claim van een andere instantie de afronding niet laat vallen. Een falende delete laat
// de rij staan: de claim verloopt na FILE_DELETION_CLAIM_SECONDS (files/AC-25), dus deze ronde probeert hem niet opnieuw.
async function deleteBatch(files: FileService, { withJob }: JobDeps): Promise<Batch | null> {
  const claim = await withJob(JOB, async (tx) => {
    const result = await tx.execute<{ key: string }>(
      sql`select app.claim_file_deletions(${FILE_DELETION_BATCH}, ${FILE_LIMITS.uploadUrlTtlSeconds}) as key`,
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

// De taak files.delete-blobs (spec bestandsopslag, deel C: files/AC-24 t/m AC-28, AC-32): leegt app.file_deletions in
// batches tot er niets meer klaarstaat of de grens van één ronde bereikt is. Een falende delete stopt de ronde niet; de eerste
// fout komt na de ronde terug, zodat de runner zijn foutklasse logt (zoals core.purge).
export function filesDeleteBlobsJob(files: FileService): JobDefinition {
  return {
    ...JOB,
    run: async (deps) => {
      const failures: unknown[] = [];
      await drainBatches(
        async () => {
          const batch = await deleteBatch(files, deps);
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
