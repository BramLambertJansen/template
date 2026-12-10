import { describe, expect, test, vi } from 'vitest';
import { createReadiness } from './readiness.ts';

// Readiness (roadmap part 7): result kept briefly, at most one check at a time, a hanging database counts as not ready.

function clock(start = 0) {
  let time = start;
  return {
    now: () => time,
    advance: (ms: number) => {
      time += ms;
    },
  };
}

describe('createReadiness', () => {
  test('reachable database: ready', async () => {
    const ready = createReadiness(() => Promise.resolve(), { timeoutMs: 100, cacheMs: 0 });
    expect(await ready()).toBe(true);
  });

  test('error during the check: not ready', async () => {
    const ready = createReadiness(() => Promise.reject(new Error('ECONNREFUSED')), { timeoutMs: 100, cacheMs: 0 });
    expect(await ready()).toBe(false);
  });

  test('keeps the outcome within cacheMs and checks again afterwards', async () => {
    const time = clock();
    const check = vi.fn(() => Promise.resolve());
    const ready = createReadiness(check, { timeoutMs: 100, cacheMs: 1000, now: time.now });
    await ready();
    time.advance(999);
    await ready();
    expect(check).toHaveBeenCalledTimes(1);
    time.advance(1);
    await ready();
    expect(check).toHaveBeenCalledTimes(2);
  });

  test('concurrent requests share one check', async () => {
    const check = vi.fn(() => Promise.resolve());
    const ready = createReadiness(check, { timeoutMs: 100, cacheMs: 0 });
    const results = await Promise.all([ready(), ready(), ready()]);
    expect(results).toEqual([true, true, true]);
    expect(check).toHaveBeenCalledTimes(1);
  });

  test('hanging check: not ready after the timeout, and no second check while the first one hangs', async () => {
    const hanging = Promise.withResolvers<undefined>();
    const check = vi.fn(() => hanging.promise);
    const ready = createReadiness(check, { timeoutMs: 20, cacheMs: 0 });
    expect(await ready()).toBe(false);
    expect(await ready()).toBe(false);
    expect(check).toHaveBeenCalledTimes(1);
    hanging.resolve(undefined);
    await hanging.promise;
    await Promise.resolve();
    expect(await ready()).toBe(true);
    expect(check).toHaveBeenCalledTimes(2);
  });

  test('hanging check that fails later: then a new check starts', async () => {
    const hanging = Promise.withResolvers<undefined>();
    const check = vi.fn<() => Promise<void>>().mockReturnValueOnce(hanging.promise).mockResolvedValue(undefined);
    const ready = createReadiness(check, { timeoutMs: 20, cacheMs: 0 });
    expect(await ready()).toBe(false);
    hanging.reject(new Error('ETIMEDOUT'));
    await hanging.promise.catch(() => undefined);
    await Promise.resolve();
    expect(await ready()).toBe(true);
    expect(check).toHaveBeenCalledTimes(2);
  });

  test('a timeout is kept within cacheMs just like an ordinary outcome', async () => {
    const time = clock();
    const hanging = Promise.withResolvers<undefined>();
    const check = vi.fn(() => hanging.promise);
    const ready = createReadiness(check, { timeoutMs: 20, cacheMs: 1000, now: time.now });
    expect(await ready()).toBe(false);
    hanging.resolve(undefined);
    await hanging.promise;
    await Promise.resolve();
    time.advance(500);
    expect(await ready()).toBe(false);
    expect(check).toHaveBeenCalledTimes(1);
  });
});
