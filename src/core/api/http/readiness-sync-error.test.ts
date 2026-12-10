import { expect, test, vi } from 'vitest';
import { createReadiness } from './readiness.ts';

test('a synchronous error is kept as not ready; after the cache time the check can recover', async () => {
  let now = 0;
  const check = vi
    .fn<() => Promise<void>>()
    .mockImplementationOnce(() => {
      throw new Error('connection could not be started');
    })
    .mockResolvedValue(undefined);
  const ready = createReadiness(check, { timeoutMs: 100, cacheMs: 1000, now: () => now });

  await expect(ready()).resolves.toBe(false);
  now = 999;
  await expect(ready()).resolves.toBe(false);
  expect(check).toHaveBeenCalledTimes(1);
  now = 1000;
  await expect(ready()).resolves.toBe(true);
  expect(check).toHaveBeenCalledTimes(2);
});

test('concurrent requests also share a synchronously failing check', async () => {
  const check = vi.fn<() => Promise<void>>(() => {
    throw new Error('check failed');
  });
  const ready = createReadiness(check, { timeoutMs: 100, cacheMs: 0 });

  await expect(Promise.all([ready(), ready(), ready()])).resolves.toEqual([false, false, false]);
  expect(check).toHaveBeenCalledTimes(1);
});

test('a synchronous error after a successful check does not block later checks', async () => {
  const check = vi
    .fn<() => Promise<void>>()
    .mockResolvedValueOnce(undefined)
    .mockImplementationOnce(() => {
      throw new Error('temporary error');
    })
    .mockResolvedValue(undefined);
  const ready = createReadiness(check, { timeoutMs: 100, cacheMs: 0 });

  await expect(ready()).resolves.toBe(true);
  await expect(ready()).resolves.toBe(false);
  await expect(ready()).resolves.toBe(true);
  expect(check).toHaveBeenCalledTimes(3);
});
