import { MAX_PURGE_BATCH, MAX_PURGE_BATCHES_PER_ROUND } from '../../shared/limits.ts';

// How a series of batches ended: drained (last batch smaller than the batch size), at the limit of one round, skipped
// (lock held by another instance) or stopped (the process stops; no new batch).
export interface DrainResult {
  readonly deleted: number;
  readonly batches: number;
  readonly stoppedBy: 'drained' | 'limit' | 'skipped' | 'stopped';
}

export interface DrainOptions {
  readonly batchSize?: number;
  readonly maxBatches?: number;
  readonly signal?: AbortSignal;
}

// Repeats one batch (its own transaction) until nothing is left, limited per round (spec achtergrondtaken, part D).
// batch returns the number of deleted rows, or null if the lock was held: then the rest waits for the next round.
export async function drainBatches(
  batch: () => Promise<number | null>,
  options: DrainOptions = {},
): Promise<DrainResult> {
  const batchSize = options.batchSize ?? MAX_PURGE_BATCH;
  const maxBatches = options.maxBatches ?? MAX_PURGE_BATCHES_PER_ROUND;
  let deleted = 0;
  let batches = 0;
  while (batches < maxBatches) {
    if (options.signal?.aborted === true) return { deleted, batches, stoppedBy: 'stopped' };
    const count = await batch();
    if (count === null) return { deleted, batches, stoppedBy: 'skipped' };
    batches += 1;
    deleted += count;
    if (count < batchSize) return { deleted, batches, stoppedBy: 'drained' };
  }
  return { deleted, batches, stoppedBy: 'limit' };
}
