import { expect, test } from 'vitest';
import { invalidFileLimits } from '#core/shared/limits.ts';
import { FILE_LIMITS } from './limits.ts';

// Spec bestandsopslag, AC-6: the app's default values lie within the hard limits from core, also with an adapter.
test('files/AC-6: FILE_LIMITS of the app is valid with and without an adapter', () => {
  expect(invalidFileLimits(FILE_LIMITS, { hasStorage: true })).toStrictEqual([]);
  expect(invalidFileLimits(FILE_LIMITS, { hasStorage: false })).toStrictEqual([]);
});
