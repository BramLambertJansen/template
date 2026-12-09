import { afterEach, describe, expect, test, vi } from 'vitest';
import { createFileService } from '#core/api/storage/index.ts';
import { FILE_LIMITS } from '#shared/limits.ts';
import { appJobs } from './index.ts';

// Spec bestandsopslag, part C: files/AC-32. appJobs always computes the wait time, also without an (available)
// adapter: a sum that is too large is a startup error. files.test.ts tests only the pure function; this test guards the
// call in appJobs itself. The TTL can be varied here: the mock supplies FILE_LIMITS with a getter on a hoisted value
// (601 + margin 300 > 900).
const ttl = vi.hoisted((): { override: number | undefined } => ({ override: undefined }));

vi.mock('#shared/limits.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('#shared/limits.ts')>();
  return {
    ...original,
    FILE_LIMITS: {
      ...original.FILE_LIMITS,
      get uploadUrlTtlSeconds(): number {
        return ttl.override ?? original.FILE_LIMITS.uploadUrlTtlSeconds;
      },
    },
  };
});

afterEach(() => {
  ttl.override = undefined;
});

describe('files/AC-32: appJobs guards uploadUrlTtlSeconds + margin on registration', () => {
  test('files/AC-32: with the default value appJobs without files gives no tasks and does not throw', () => {
    expect(FILE_LIMITS.uploadUrlTtlSeconds).toBe(300);
    expect(appJobs({ files: undefined })).toEqual([]);
  });

  test('files/AC-32: uploadUrlTtlSeconds 601 throws without files', () => {
    ttl.override = 601;

    expect(FILE_LIMITS.uploadUrlTtlSeconds).toBe(601);
    expect(() => appJobs({ files: undefined })).toThrow(/uploadUrlTtlSeconds/);
  });

  test('files/AC-32: uploadUrlTtlSeconds 601 also throws with an unavailable adapter', () => {
    ttl.override = 601;
    const files = createFileService(undefined);

    expect(files.available).toBe(false);
    expect(() => appJobs({ files })).toThrow(/uploadUrlTtlSeconds/);
  });

  test('files/AC-32: uploadUrlTtlSeconds 600 (sum exactly at the limit) does not throw', () => {
    ttl.override = 600;

    expect(appJobs({ files: undefined })).toEqual([]);
  });
});
