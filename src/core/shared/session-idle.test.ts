import { describe, expect, test } from 'vitest';
import { isValidSessionIdle, SESSION_REFRESH_SECONDS, sessionRefreshSeconds } from './limits.ts';

// Spec idle-sign-out: which idle times an app may pick and the refresh time that follows from it.
describe('the idle time of an app', () => {
  test('idle-sign-out/AC-1: isValidSessionIdle accepts 300, 1800 and 43200 and refuses 299, 43201, 600.5, 0 and NaN', () => {
    expect([300, 1800, 43_200].filter((seconds) => isValidSessionIdle(seconds))).toStrictEqual([300, 1800, 43_200]);
    expect([299, 43_201, 600.5, 0, Number.NaN].filter((seconds) => isValidSessionIdle(seconds))).toStrictEqual([]);
  });

  test('idle-sign-out/AC-2: sessionRefreshSeconds gives 3600 for 43200 (SESSION_REFRESH_SECONDS), 150 for 1800 and 25 for 300', () => {
    expect([43_200, 1800, 300].map((idle) => sessionRefreshSeconds(idle))).toStrictEqual([3600, 150, 25]);
    expect(sessionRefreshSeconds(43_200)).toBe(SESSION_REFRESH_SECONDS);
  });
});
