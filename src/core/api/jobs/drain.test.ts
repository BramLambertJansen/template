import { describe, expect, test, vi } from 'vitest';
import { MAX_PURGE_BATCH, MAX_PURGE_BATCHES_PER_ROUND } from '../../shared/limits.ts';
import { drainBatches } from './index.ts';

// Spec achtergrondtaken (namespace jobs), jobs/AC-37 (unit part): one round works in batches of MAX_PURGE_BATCH and
// stops after MAX_PURGE_BATCHES_PER_ROUND batches. Simulated batches, no database.

describe('drainBatches', () => {
  test('jobs/AC-37: the default limits are 1000 rows per batch and 100 batches per round', () => {
    expect(MAX_PURGE_BATCH).toBe(1000);
    expect(MAX_PURGE_BATCHES_PER_ROUND).toBe(100);
  });

  test('jobs/AC-37: 100 full batches × 1000 + 1 row: the round stops after 100 batches with "limit"', async () => {
    let remaining = MAX_PURGE_BATCHES_PER_ROUND * MAX_PURGE_BATCH + 1;
    const batch = vi.fn(() => {
      const deleted = Math.min(MAX_PURGE_BATCH, remaining);
      remaining -= deleted;
      return Promise.resolve(deleted);
    });

    const result = await drainBatches(batch);

    expect(batch).toHaveBeenCalledTimes(100);
    expect(result).toStrictEqual({ deleted: 100_000, batches: 100, stoppedBy: 'limit' });
    expect(remaining).toBe(1);
  });

  test('jobs/AC-37: a short batch (1001 rows: 1000 and 1) gives "drained" after two batches', async () => {
    const sizes = [1000, 1];
    const batch = vi.fn(() => Promise.resolve(sizes.shift() ?? 0));

    const result = await drainBatches(batch);

    expect(batch).toHaveBeenCalledTimes(2);
    expect(result).toStrictEqual({ deleted: 1001, batches: 2, stoppedBy: 'drained' });
  });

  test('jobs/AC-37: an empty table (0 rows) gives "drained" after one batch', async () => {
    const batch = vi.fn(() => Promise.resolve(0));

    const result = await drainBatches(batch);

    expect(batch).toHaveBeenCalledTimes(1);
    expect(result).toStrictEqual({ deleted: 0, batches: 1, stoppedBy: 'drained' });
  });

  test('jobs/AC-37: exactly 1000 rows is a full batch; the second (empty) batch ends with "drained"', async () => {
    const sizes = [1000, 0];
    const batch = vi.fn(() => Promise.resolve(sizes.shift() ?? 0));

    const result = await drainBatches(batch);

    expect(batch).toHaveBeenCalledTimes(2);
    expect(result).toStrictEqual({ deleted: 1000, batches: 2, stoppedBy: 'drained' });
  });

  test('jobs/AC-37: null (lock taken) on the first batch gives "skipped" without further batches', async () => {
    const batch = vi.fn(() => Promise.resolve(null));

    const result = await drainBatches(batch);

    expect(batch).toHaveBeenCalledTimes(1);
    expect(result).toStrictEqual({ deleted: 0, batches: 0, stoppedBy: 'skipped' });
  });

  test('jobs/AC-37: null in the middle of a round stops with "skipped" and counts what was already deleted', async () => {
    const results: (number | null)[] = [1000, 1000, null];
    // Not `?? 0`: that turns the null into an empty batch.
    const batch = vi.fn(() => Promise.resolve(results.length > 0 ? (results.shift() ?? null) : 0));

    const result = await drainBatches(batch);

    expect(batch).toHaveBeenCalledTimes(3);
    expect(result).toMatchObject({ deleted: 2000, stoppedBy: 'skipped' });
  });

  test('jobs/AC-37: batchSize and maxBatches are configurable', async () => {
    const batch = vi.fn(() => Promise.resolve(10));

    const result = await drainBatches(batch, { batchSize: 10, maxBatches: 3 });

    expect(batch).toHaveBeenCalledTimes(3);
    expect(result).toStrictEqual({ deleted: 30, batches: 3, stoppedBy: 'limit' });
  });

  test('jobs/AC-37: batches run one after another, never two at once', async () => {
    let running = 0;
    let peak = 0;
    const sizes = [1000, 1000, 5];
    const batch = vi.fn(async () => {
      running += 1;
      peak = Math.max(peak, running);
      await Promise.resolve();
      running -= 1;
      return sizes.shift() ?? 0;
    });

    await drainBatches(batch);

    expect(peak).toBe(1);
  });

  test('jobs/AC-37: an error in a batch reaches the caller', async () => {
    const batch = vi.fn(() => Promise.reject(new Error('batch fails')));

    await expect(drainBatches(batch)).rejects.toThrow('batch fails');
  });

  test('jobs/AC-37: a signal that was already aborted before the first batch gives "stopped" without a batch', async () => {
    const batch = vi.fn(() => Promise.resolve(1000));

    const result = await drainBatches(batch, { signal: AbortSignal.abort() });

    expect(batch).not.toHaveBeenCalled();
    expect(result).toStrictEqual({ deleted: 0, batches: 0, stoppedBy: 'stopped' });
  });

  test('jobs/AC-37: a signal that is aborted in the middle of a round stops before the next batch', async () => {
    const controller = new AbortController();
    const batch = vi.fn(() => {
      if (batch.mock.calls.length === 2) controller.abort();
      return Promise.resolve(1000);
    });

    const result = await drainBatches(batch, { signal: controller.signal });

    expect(batch).toHaveBeenCalledTimes(2);
    expect(result).toStrictEqual({ deleted: 2000, batches: 2, stoppedBy: 'stopped' });
  });
});
