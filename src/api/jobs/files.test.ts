import { describe, expect, test } from 'vitest';
import { MAX_FILE_URL_TTL_SECONDS } from '#core/shared/limits.ts';
import { FILE_DELETION_MARGIN_SECONDS, FILE_LIMITS } from '#shared/limits.ts';
import { deletionMinAgeSeconds } from './files.ts';

// Spec bestandsopslag, part C: files/AC-32. The wait time of files.delete-blobs is the URL lifetime plus a fixed
// margin; the sum may not exceed the hard limit of app.claim_file_deletions (MAX_FILE_URL_TTL_SECONDS).

describe('files/AC-32: deletionMinAgeSeconds', () => {
  test('files/AC-32: the margin is 300 seconds', () => {
    expect(FILE_DELETION_MARGIN_SECONDS).toBe(300);
  });

  test('files/AC-32: gives the sum of the URL lifetime and the margin', () => {
    expect(deletionMinAgeSeconds(300, 300)).toBe(600);
  });

  test('files/AC-32: a sum exactly at MAX_FILE_URL_TTL_SECONDS is allowed', () => {
    expect(MAX_FILE_URL_TTL_SECONDS).toBe(900);
    expect(deletionMinAgeSeconds(600, 300)).toBe(MAX_FILE_URL_TTL_SECONDS);
  });

  test('files/AC-32: a sum one second above MAX_FILE_URL_TTL_SECONDS throws', () => {
    // First prove that the function exists and allows the limit itself, so that "throws" cannot be a missing function.
    expect(deletionMinAgeSeconds(600, 300)).toBe(MAX_FILE_URL_TTL_SECONDS);
    expect(() => deletionMinAgeSeconds(601, 300)).toThrow(Error);
    expect(() => deletionMinAgeSeconds(600, 301)).toThrow(Error);
  });

  test('files/AC-32: with the template default the sum is within the limit', () => {
    const sum = deletionMinAgeSeconds(FILE_LIMITS.uploadUrlTtlSeconds, FILE_DELETION_MARGIN_SECONDS);

    expect(sum).toBe(FILE_LIMITS.uploadUrlTtlSeconds + FILE_DELETION_MARGIN_SECONDS);
    expect(sum).toBeLessThanOrEqual(MAX_FILE_URL_TTL_SECONDS);
  });
});
