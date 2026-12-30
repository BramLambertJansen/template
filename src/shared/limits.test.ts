import { expect, test } from 'vitest';
import * as kitLimits from '#core/shared/limits.ts';
import { invalidAppLimits, invalidRateLimits, MAX_PAGE_SIZE, RATE_LIMIT_MAX } from '#core/shared/limits.ts';
import * as appLimits from './limits.ts';
import { RATE_LIMITS } from './limits.ts';

// spec rate-limit/AC-7: an app limit above the hard limit from core makes this test fail (and createApp at startup).
test('rate limit: every category of the app lies between 1 and the hard limit from core', () => {
  expect(invalidRateLimits(RATE_LIMITS)).toStrictEqual([]);
});

test('rate limit: a limit above the hard limit, 0 or a fraction is caught (control)', () => {
  expect(invalidRateLimits({ ...RATE_LIMITS, expensive: RATE_LIMIT_MAX.expensive + 1 })).toStrictEqual(['expensive']);
  expect(invalidRateLimits({ ...RATE_LIMITS, read: 0, write: 1.5 })).toStrictEqual(['read', 'write']);
});

test('kit-app-parts/AC-17: the limits of the app give an empty list', () => {
  expect(invalidAppLimits(kitLimits, appLimits)).toStrictEqual([]);
});

// Spec account-module: ACCOUNTS_PAGE_SIZE and MAX_NAME_LENGTH are kit limits; the app starts without own limits.
test('account-module/AC-32: an own limit above the hard limit or with the name of a kit limit is reported by name', () => {
  const own = {
    ...appLimits,
    APP_LIMITS: { NOTES_PAGE_SIZE: MAX_PAGE_SIZE + 1, ACCOUNTS_PAGE_SIZE: 10, MAX_NAME_LENGTH: 10, FINE: 10 },
  };

  expect(invalidAppLimits(kitLimits, own).sort()).toStrictEqual([
    'ACCOUNTS_PAGE_SIZE',
    'MAX_NAME_LENGTH',
    'NOTES_PAGE_SIZE',
  ]);
});

// On a fixture: an app adds its own limits to the real one (`pnpm new:resource` does).
test('account-module/AC-32: an empty APP_LIMITS passes', () => {
  expect(invalidAppLimits(kitLimits, { ...appLimits, APP_LIMITS: {} })).toStrictEqual([]);
});

test('idle-sign-out/AC-3: the IDLE_SIGN_OUT_SECONDS of the app is valid', () => {
  expect(kitLimits.isValidSessionIdle(appLimits.IDLE_SIGN_OUT_SECONDS)).toBe(true);
});
