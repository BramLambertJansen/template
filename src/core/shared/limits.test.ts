import { describe, expect, test } from 'vitest';
import * as kit from './limits.ts';
import { invalidAppLimits } from './limits.ts';

describe('invalidAppLimits', () => {
  test.each([101, 0, 1.5])('kit-app-parts/AC-16: names an entry of %s', (value) => {
    expect(invalidAppLimits(kit, { APP_LIMITS: { NOTES_PAGE_SIZE: value, TASKS_PAGE_SIZE: 25 } })).toStrictEqual([
      'NOTES_PAGE_SIZE',
    ]);
  });

  test('kit-app-parts/AC-16: names an entry with the name of a kit limit', () => {
    expect(invalidAppLimits(kit, { APP_LIMITS: { DEFAULT_PAGE_SIZE: 10 } })).toStrictEqual(['DEFAULT_PAGE_SIZE']);
  });

  test('kit-app-parts/AC-16: names an own export with the name of a kit limit and another value', () => {
    expect(invalidAppLimits(kit, { APP_LIMITS: {}, MAX_PAGE_SIZE: 500 })).toStrictEqual(['MAX_PAGE_SIZE']);
  });

  test('kit-app-parts/AC-16: passes an empty APP_LIMITS, a re-export and the bounds 1 and MAX_PAGE_SIZE', () => {
    const reexport = { MAX_PAGE_SIZE: kit.MAX_PAGE_SIZE, MAX_EMAIL_LENGTH: kit.MAX_EMAIL_LENGTH };

    expect(invalidAppLimits(kit, { APP_LIMITS: {}, ...reexport })).toStrictEqual([]);
    expect(invalidAppLimits(kit, { APP_LIMITS: { LOW: 1, HIGH: 100 } })).toStrictEqual([]);
  });
});
