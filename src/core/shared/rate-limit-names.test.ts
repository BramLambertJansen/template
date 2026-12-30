// english-conversion-names/AC-19: the rate limit buckets change their name only. The limits and the window below are those
// that `lezen`, `schrijven` and `duur` had, written as numbers on purpose.
import { describe, expect, test } from 'vitest';
import * as contracts from './account/contracts.ts';
import { rateLimitCategory } from './contract.ts';
import { invalidRateLimits, RATE_LIMIT_CATEGORIES, RATE_LIMIT_MAX, RATE_LIMIT_WINDOW_SECONDS } from './limits.ts';

/** The account contracts that named the bucket `duur`. */
const EXPENSIVE = [
  'confirmEmailContract',
  'exportContract',
  'reinviteContract',
  'resetLinkContract',
  'revokeInvitationContract',
];

describe('english-conversion-names/AC-19: each bucket keeps its limit and window', () => {
  test('english-conversion-names/AC-19: the buckets are read, write and expensive', () => {
    expect(RATE_LIMIT_CATEGORIES).toStrictEqual(['read', 'write', 'expensive']);
  });

  test('english-conversion-names/AC-19: 300 reads, 60 writes and 10 expensive calls per window of 60 s', () => {
    expect(RATE_LIMIT_MAX).toStrictEqual({ read: 300, write: 60, expensive: 10 });
    expect(RATE_LIMIT_WINDOW_SECONDS).toBe(60);
  });

  test.each([
    { method: 'GET' as const, bucket: 'read' },
    { method: 'POST' as const, bucket: 'write' },
    { method: 'PATCH' as const, bucket: 'write' },
    { method: 'DELETE' as const, bucket: 'write' },
  ])('english-conversion-names/AC-19: a $method contract without a bucket counts as $bucket', ({ method, bucket }) => {
    expect(rateLimitCategory({ method })).toBe(bucket);
  });

  test('english-conversion-names/AC-19: a limit at the maximum passes and one above it is named', () => {
    expect(invalidRateLimits({ read: 300, write: 60, expensive: 10 })).toStrictEqual([]);
    expect(invalidRateLimits({ read: 301, write: 61, expensive: 11 })).toStrictEqual(['read', 'write', 'expensive']);
  });

  test('english-conversion-names/AC-19: the account contracts that were `duur` are `expensive`, and no other', () => {
    const named = Object.entries<unknown>(contracts).flatMap(([name, value]) =>
      typeof value === 'object' && value !== null && 'rateLimit' in value ? [{ name, bucket: value.rateLimit }] : [],
    );

    expect(named.filter(({ bucket }) => bucket !== 'expensive')).toStrictEqual([]);
    expect(named.map(({ name }) => name).sort()).toStrictEqual(EXPENSIVE);
  });
});
