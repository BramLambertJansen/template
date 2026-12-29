import { describe, expect, test } from 'vitest';
import { MAX_FILE_BYTES, MAX_FILE_URL_TTL_SECONDS, MAX_PAGE_SIZE, type FileLimits } from '../../shared/limits.ts';
import { defineFileStorage } from '../storage/port.ts';
import { createFileService } from '../storage/service.ts';
import { createApp } from './create-app.ts';

// Spec files, AC-6: createApp({ files: { service, limits } }) refuses at startup a value above a hard limit,
// pendingTtlSeconds <= uploadUrlTtlSeconds and an empty allowedTypes with a configured adapter, with a message that
// names the key. Without an adapter (service without storage) an empty list is allowed. Startup only: no auth, no
// database.

const GOOD: FileLimits = {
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

const withAdapter = (limits: FileLimits) => () => createApp({ files: { service: createFileService(adapter), limits } });
const withoutAdapter = (limits: FileLimits) => () =>
  createApp({ files: { service: createFileService(undefined), limits } });

describe('files/AC-6: createApp refuses invalid FILE_LIMITS at startup', () => {
  test('files/AC-6: the default values from the spec start with and without an adapter (check on the test itself)', () => {
    expect(withAdapter(GOOD)).not.toThrow();
    expect(withoutAdapter(GOOD)).not.toThrow();
  });

  test.each([
    ['maxBytes', { ...GOOD, maxBytes: MAX_FILE_BYTES + 1 }],
    ['uploadUrlTtlSeconds', { ...GOOD, uploadUrlTtlSeconds: MAX_FILE_URL_TTL_SECONDS + 1 }],
    ['downloadUrlTtlSeconds', { ...GOOD, downloadUrlTtlSeconds: MAX_FILE_URL_TTL_SECONDS + 1 }],
    ['pageSize', { ...GOOD, pageSize: MAX_PAGE_SIZE + 1 }],
  ])(
    'files/AC-6: %s above the hard limit: createApp throws with that key, with and without an adapter',
    (key, limits) => {
      expect(withAdapter(limits)).toThrow(key);
      expect(withoutAdapter(limits)).toThrow(key);
    },
  );

  test.each([
    ['maxBytes', { ...GOOD, maxBytes: MAX_FILE_BYTES }],
    ['uploadUrlTtlSeconds', { ...GOOD, uploadUrlTtlSeconds: MAX_FILE_URL_TTL_SECONDS, pendingTtlSeconds: 86_400 }],
    ['downloadUrlTtlSeconds', { ...GOOD, downloadUrlTtlSeconds: MAX_FILE_URL_TTL_SECONDS }],
    ['pageSize', { ...GOOD, pageSize: MAX_PAGE_SIZE }],
  ])('files/AC-6: %s exactly at the hard limit is allowed', (_, limits) => {
    expect(withAdapter(limits)).not.toThrow();
  });

  test.each([
    ['equal to uploadUrlTtlSeconds', 300],
    ['less than uploadUrlTtlSeconds', 299],
  ])('files/AC-6: pendingTtlSeconds %s: throws with pendingTtlSeconds and uploadUrlTtlSeconds', (_, pending) => {
    const start = withAdapter({ ...GOOD, pendingTtlSeconds: pending });

    expect(start).toThrow('pendingTtlSeconds');
    expect(start).toThrow('uploadUrlTtlSeconds');
  });

  test('files/AC-6: pendingTtlSeconds one second above uploadUrlTtlSeconds is allowed', () => {
    expect(withAdapter({ ...GOOD, pendingTtlSeconds: 301 })).not.toThrow();
  });

  test('files/AC-6: an empty allowedTypes with an adapter: createApp throws with allowedTypes', () => {
    expect(withAdapter({ ...GOOD, allowedTypes: [] })).toThrow('allowedTypes');
  });

  test('files/AC-6: an empty allowedTypes without an adapter is allowed', () => {
    expect(withoutAdapter({ ...GOOD, allowedTypes: [] })).not.toThrow();
  });
});
