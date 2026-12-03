import { describe, expect, test } from 'vitest';
import { MAX_FILE_URL_TTL_SECONDS } from '#core/shared/limits.ts';
import { FILE_DELETION_MARGIN_SECONDS, FILE_LIMITS } from '#shared/limits.ts';
import { deletionMinAgeSeconds } from './files.ts';

// Spec bestandsopslag, deel C: files/AC-32. De wachttijd van files.delete-blobs is de URL-termijn plus een vaste marge; de som mag
// de harde grens van app.claim_file_deletions (MAX_FILE_URL_TTL_SECONDS) niet overschrijden.

describe('files/AC-32: deletionMinAgeSeconds', () => {
  test('files/AC-32: de marge is 300 seconden', () => {
    expect(FILE_DELETION_MARGIN_SECONDS).toBe(300);
  });

  test('files/AC-32: geeft de som van de URL-termijn en de marge', () => {
    expect(deletionMinAgeSeconds(300, 300)).toBe(600);
  });

  test('files/AC-32: een som precies op MAX_FILE_URL_TTL_SECONDS mag', () => {
    expect(MAX_FILE_URL_TTL_SECONDS).toBe(900);
    expect(deletionMinAgeSeconds(600, 300)).toBe(MAX_FILE_URL_TTL_SECONDS);
  });

  test('files/AC-32: een som één seconde boven MAX_FILE_URL_TTL_SECONDS gooit', () => {
    // Eerst bewijzen dat de functie bestaat en de grens zelf toelaat, zodat "gooit" niet een ontbrekende functie kan zijn.
    expect(deletionMinAgeSeconds(600, 300)).toBe(MAX_FILE_URL_TTL_SECONDS);
    expect(() => deletionMinAgeSeconds(601, 300)).toThrow(Error);
    expect(() => deletionMinAgeSeconds(600, 301)).toThrow(Error);
  });

  test('files/AC-32: met de template-standaard ligt de som binnen de grens', () => {
    const sum = deletionMinAgeSeconds(FILE_LIMITS.uploadUrlTtlSeconds, FILE_DELETION_MARGIN_SECONDS);

    expect(sum).toBe(FILE_LIMITS.uploadUrlTtlSeconds + FILE_DELETION_MARGIN_SECONDS);
    expect(sum).toBeLessThanOrEqual(MAX_FILE_URL_TTL_SECONDS);
  });
});
