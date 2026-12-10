import { expect, test } from 'vitest';
import { invalidRateLimits, MAX_PAGE_SIZE, RATE_LIMIT_MAX } from '#core/shared/limits.ts';
import { APP_LIMITS, RATE_LIMITS } from './limits.ts';

test('no app limit above the hard limit from core (ADR 0040)', () => {
  expect(APP_LIMITS.ACCOUNTS_PAGE_SIZE).toBeLessThanOrEqual(MAX_PAGE_SIZE);
});

// spec rate-limit/AC-7: an app limit above the hard limit from core makes this test fail (and createApp at startup).
test('rate limit: every category of the app lies between 1 and the hard limit from core', () => {
  expect(invalidRateLimits(RATE_LIMITS)).toStrictEqual([]);
});

test('rate limit: a limit above the hard limit, 0 or a fraction is caught (control)', () => {
  expect(invalidRateLimits({ ...RATE_LIMITS, duur: RATE_LIMIT_MAX.duur + 1 })).toStrictEqual(['duur']);
  expect(invalidRateLimits({ ...RATE_LIMITS, lezen: 0, schrijven: 1.5 })).toStrictEqual(['lezen', 'schrijven']);
});
