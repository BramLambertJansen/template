import { afterEach, describe, expect, test, vi } from 'vitest';
import { createFileService } from '#core/api/storage/index.ts';
import { FILE_LIMITS } from '#shared/limits.ts';
import { appJobs } from './index.ts';

// Spec bestandsopslag, deel C: files/AC-32. appJobs rekent de wachttijd altijd uit, ook zonder (beschikbare) adapter: een te
// grote som is een opstartfout. files.test.ts toetst alleen de pure functie; deze test bewaakt de aanroep in appJobs zelf.
// De TTL is hier te variëren: de mock levert FILE_LIMITS met een getter op een hoisted waarde (601 + marge 300 > 900).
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

describe('files/AC-32: appJobs bewaakt uploadUrlTtlSeconds + marge bij het registreren', () => {
  test('files/AC-32: met de standaardwaarde geeft appJobs zonder files geen taken en gooit niet', () => {
    expect(FILE_LIMITS.uploadUrlTtlSeconds).toBe(300);
    expect(appJobs({ files: undefined })).toEqual([]);
  });

  test('files/AC-32: uploadUrlTtlSeconds 601 gooit zonder files', () => {
    ttl.override = 601;

    expect(FILE_LIMITS.uploadUrlTtlSeconds).toBe(601);
    expect(() => appJobs({ files: undefined })).toThrow(/uploadUrlTtlSeconds/);
  });

  test('files/AC-32: uploadUrlTtlSeconds 601 gooit ook met een niet-beschikbare adapter', () => {
    ttl.override = 601;
    const files = createFileService(undefined);

    expect(files.available).toBe(false);
    expect(() => appJobs({ files })).toThrow(/uploadUrlTtlSeconds/);
  });

  test('files/AC-32: uploadUrlTtlSeconds 600 (som precies op de grens) gooit niet', () => {
    ttl.override = 600;

    expect(appJobs({ files: undefined })).toEqual([]);
  });
});
