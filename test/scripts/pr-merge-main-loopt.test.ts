import { describe, expect, test } from 'vitest';
import { mainReasons } from '../../scripts/kit/pr-merge.mjs';

// `pnpm pr:merge` tells a running CI on main apart from a red main. ship stops merging by itself after a red main
// (ADR 0069 point 5); a running run is not a red main and only asks for waiting (review 2026-12-01,
// pr-merge-main-pending).
const MAIN = 'b'.repeat(40);
const REQUIRED = { names: ['gate:fast', 'check-core'], sha: MAIN };

function check(name: string, extra: Record<string, unknown> = {}) {
  return { id: 1, name, head_sha: MAIN, status: 'completed', conclusion: 'success', app: { id: 15368 }, ...extra };
}

describe('pr:merge: main still running or red', () => {
  test('all required checks green: no reason', () => {
    expect(mainReasons([check('gate:fast'), check('check-core')], REQUIRED)).toStrictEqual([]);
  });

  test('only running checks: wait, no red main', () => {
    const reasons = mainReasons(
      [
        check('gate:fast', { status: 'in_progress', conclusion: null }),
        check('check-core', { status: 'queued', conclusion: null }),
      ],
      REQUIRED,
    );
    expect(reasons).toHaveLength(1);
    expect(reasons[0]).toMatch(/still running/);
    expect(reasons[0]).toMatch(/no red main/);
    expect(reasons[0]).toMatch(/gate:fast in_progress, check-core queued/);
  });

  test('a red check next to a running one: red main, without advice to wait', () => {
    const reasons = mainReasons(
      [check('gate:fast', { conclusion: 'failure' }), check('check-core', { status: 'in_progress', conclusion: null })],
      REQUIRED,
    );
    expect(reasons).toStrictEqual(['main is not green: gate:fast failure, check-core in_progress']);
  });

  test('rerun after a red run on the same SHA: stays a red main, no advice to wait', () => {
    const reasons = mainReasons(
      [
        check('gate:fast', { id: 1, conclusion: 'failure' }),
        check('gate:fast', { id: 2, status: 'in_progress', conclusion: null }),
        check('check-core'),
      ],
      REQUIRED,
    );
    expect(reasons).toStrictEqual(['main is not green: gate:fast in_progress']);
  });

  test('rerun of another check after red is green, a check is still running: stays a red main', () => {
    const reasons = mainReasons(
      [
        check('gate:fast', { id: 1, conclusion: 'failure' }),
        check('check-core', { id: 2, status: 'in_progress', conclusion: null }),
        check('gate:fast', { id: 3 }),
      ],
      REQUIRED,
    );
    expect(reasons).toStrictEqual(['main is not green: check-core in_progress']);
  });

  test('completed without success (cancelled): red main', () => {
    const reasons = mainReasons([check('gate:fast', { conclusion: 'cancelled' })], REQUIRED);
    expect(reasons).toStrictEqual(['main is not green: gate:fast cancelled']);
  });
});
