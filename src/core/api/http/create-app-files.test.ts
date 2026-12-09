import { describe, expect, test } from 'vitest';
import { MAX_FILE_BYTES, MAX_FILE_URL_TTL_SECONDS, MAX_PAGE_SIZE, type FileLimits } from '../../shared/limits.ts';
import { defineFileStorage } from '../storage/port.ts';
import { createFileService } from '../storage/service.ts';
import { createApp } from './create-app.ts';

// Spec files, AC-6: createApp({ files: { service, limits } }) refuses at startup a value above a hard limit,
// pendingTtlSeconds <= uploadUrlTtlSeconds and an empty allowedTypes with a configured adapter, with a message that
// names the key. Without an adapter (service without storage) an empty list is allowed. Startup only: no auth, no
// database.

const GOED: FileLimits = {
  maxBytes: 10_485_760,
  allowedTypes: ['application/pdf'],
  uploadUrlTtlSeconds: 300,
  downloadUrlTtlSeconds: 60,
  pendingTtlSeconds: 86_400,
  maxPerUser: 100,
  pageSize: 25,
};

const adapter = defineFileStorage({
  createUploadUrl: () => ({ url: 'https://opslag.test/up', method: 'PUT', headers: {} }),
  createDownloadUrl: () => ({ url: 'https://opslag.test/down' }),
  stat: () => Promise.resolve(null),
  delete: () => Promise.resolve(),
  uploadOrigin: null,
});

const metAdapter = (limits: FileLimits) => () => createApp({ files: { service: createFileService(adapter), limits } });
const zonderAdapter = (limits: FileLimits) => () =>
  createApp({ files: { service: createFileService(undefined), limits } });

describe('files/AC-6: createApp refuses invalid FILE_LIMITS at startup', () => {
  test('files/AC-6: the default values from the spec start with and without an adapter (check on the test itself)', () => {
    expect(metAdapter(GOED)).not.toThrow();
    expect(zonderAdapter(GOED)).not.toThrow();
  });

  test.each([
    ['maxBytes', { ...GOED, maxBytes: MAX_FILE_BYTES + 1 }],
    ['uploadUrlTtlSeconds', { ...GOED, uploadUrlTtlSeconds: MAX_FILE_URL_TTL_SECONDS + 1 }],
    ['downloadUrlTtlSeconds', { ...GOED, downloadUrlTtlSeconds: MAX_FILE_URL_TTL_SECONDS + 1 }],
    ['pageSize', { ...GOED, pageSize: MAX_PAGE_SIZE + 1 }],
  ])(
    'files/AC-6: %s above the hard limit: createApp throws with that key, with and without an adapter',
    (sleutel, limits) => {
      expect(metAdapter(limits)).toThrow(sleutel);
      expect(zonderAdapter(limits)).toThrow(sleutel);
    },
  );

  test.each([
    ['maxBytes', { ...GOED, maxBytes: MAX_FILE_BYTES }],
    ['uploadUrlTtlSeconds', { ...GOED, uploadUrlTtlSeconds: MAX_FILE_URL_TTL_SECONDS, pendingTtlSeconds: 86_400 }],
    ['downloadUrlTtlSeconds', { ...GOED, downloadUrlTtlSeconds: MAX_FILE_URL_TTL_SECONDS }],
    ['pageSize', { ...GOED, pageSize: MAX_PAGE_SIZE }],
  ])('files/AC-6: %s exactly at the hard limit is allowed', (_, limits) => {
    expect(metAdapter(limits)).not.toThrow();
  });

  test.each([
    ['equal to uploadUrlTtlSeconds', 300],
    ['less than uploadUrlTtlSeconds', 299],
  ])(
    'files/AC-6: pendingTtlSeconds %s: createApp throws with pendingTtlSeconds and uploadUrlTtlSeconds',
    (_, pending) => {
      const start = metAdapter({ ...GOED, pendingTtlSeconds: pending });

      expect(start).toThrow('pendingTtlSeconds');
      expect(start).toThrow('uploadUrlTtlSeconds');
    },
  );

  test('files/AC-6: pendingTtlSeconds one second above uploadUrlTtlSeconds is allowed', () => {
    expect(metAdapter({ ...GOED, pendingTtlSeconds: 301 })).not.toThrow();
  });

  test('files/AC-6: an empty allowedTypes with an adapter: createApp throws with allowedTypes', () => {
    expect(metAdapter({ ...GOED, allowedTypes: [] })).toThrow('allowedTypes');
  });

  test('files/AC-6: an empty allowedTypes without an adapter is allowed', () => {
    expect(zonderAdapter({ ...GOED, allowedTypes: [] })).not.toThrow();
  });
});
