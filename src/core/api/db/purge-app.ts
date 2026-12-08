import { sql } from 'drizzle-orm';
import { drainBatches, type DrainResult } from '../jobs/drain.ts';
import { CORE_JOB_KEYS } from '../jobs/lock.ts';
import { MAX_PURGE_BATCH } from '../../shared/limits.ts';
import type { WithJob } from './types.ts';

const JOB = { name: 'core.purge', key: CORE_JOB_KEYS.purge } as const;

// Purging app tables (spec achtergrondtaken, part D), in the database module because only it writes SQL (R-LAYER-05);
// no pool: the job core.purge passes its withJob. The tables come from app.retention_targets(), per table a series of
// batches app.purge_expired, each its own withJob transaction under the same job key. If withJob gives { ran: false }
// (another instance holds the lock), this round skips that table; the next round purges it.
// The table goes back and forth as an oid, not as a name: app_jobs has no usage on schema public, so
// 'public.x'::regclass fails as that role, while a cast from oid to regclass looks nothing up.
// If one table fails, the others go on; the first error comes back afterwards, so the runner logs it.
export async function purgeAppTables(withJob: WithJob, signal?: AbortSignal): Promise<Record<string, DrainResult>> {
  const targets = await withJob(JOB, async (tx) => {
    const result = await tx.execute<{ table_oid: string; table_name: string }>(
      sql`select t::oid::text as table_oid, t::text as table_name from app.retention_targets() as t`,
    );
    return result.rows;
  });
  if (!targets.ran) return {};
  const report: Record<string, DrainResult> = {};
  const failures: unknown[] = [];
  for (const target of targets.value) {
    try {
      report[target.table_name] = await drainBatches(
        () => purgeBatch(withJob, target.table_oid),
        signal === undefined ? {} : { signal },
      );
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length > 0) throw failures[0];
  return report;
}

async function purgeBatch(withJob: WithJob, tableOid: string): Promise<number | null> {
  const batch = await withJob(JOB, async (tx) => {
    const result = await tx.execute<{ deleted: number }>(
      sql`select app.purge_expired(${tableOid}::oid::regclass, ${MAX_PURGE_BATCH}) as deleted`,
    );
    return result.rows[0]?.deleted ?? 0;
  });
  return batch.ran ? batch.value : null;
}
