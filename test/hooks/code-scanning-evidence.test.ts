import { describe, expect, test } from 'vitest';
import { checkedCommit } from '../../rails/hooks/lib/built-evidence.mjs';
import { checkProgress } from '../../scripts/kit/pr-verify.mjs';

type CheckRun = Parameters<typeof checkProgress>[0][number];
const SHA = 'a'.repeat(40);
const JOB = 'codeql (javascript-typescript)';
const REQUIRED = { names: [JOB], sha: SHA };
const ANALYSIS: CheckRun = {
  id: 1,
  name: JOB,
  headSha: SHA,
  status: 'completed',
  conclusion: 'success',
  appId: 15368,
};

function result(overrides: Partial<CheckRun> = {}): CheckRun {
  return {
    id: 2,
    name: 'CodeQL',
    headSha: SHA,
    status: 'completed',
    conclusion: 'success',
    appId: 57789,
    ...overrides,
  };
}

describe('CodeQL results count beside the success of the analysis job', () => {
  test('a finding blocks both shipping and build evidence, also when the analysis job is green', () => {
    const checks = [ANALYSIS, result({ conclusion: 'failure' })];

    expect(checkedCommit(checks, REQUIRED)).toBe(false);
    expect(checkProgress(checks, REQUIRED)).toEqual({
      state: 'failure',
      lines: [`${JOB}: success`, 'CodeQL: failure'],
    });
  });

  test('a result check not yet published prevents a premature green outcome', () => {
    expect(checkedCommit([ANALYSIS], REQUIRED)).toBe(false);
    expect(checkProgress([ANALYSIS], REQUIRED)).toEqual({
      state: 'pending',
      lines: [`${JOB}: success`, 'CodeQL: ontbreekt'],
    });
  });

  test('the analysis job and a clean result on the same commit together yield evidence', () => {
    const checks = [ANALYSIS, result()];

    expect(checkedCommit(checks, REQUIRED)).toBe(true);
    expect(checkProgress(checks, REQUIRED)).toEqual({
      state: 'success',
      lines: [`${JOB}: success`, 'CodeQL: success'],
    });
  });

  test('an interim neutral result keeps waiting as long as the analysis still runs', () => {
    const checks = [{ ...ANALYSIS, status: 'in_progress', conclusion: null }, result({ conclusion: 'neutral' })];

    expect(checkedCommit(checks, REQUIRED)).toBe(false);
    expect(checkProgress(checks, REQUIRED).state).toBe('pending');
  });

  test('a neutral final result gives no green evidence, also after a successful analysis', () => {
    const checks = [ANALYSIS, result({ conclusion: 'neutral' })];

    expect(checkedCommit(checks, REQUIRED)).toBe(false);
    expect(checkProgress(checks, REQUIRED).state).toBe('failure');
  });

  test.each([
    { name: 'running result', change: { status: 'in_progress', conclusion: null } },
    { name: 'skipped result', change: { conclusion: 'skipped' } },
    { name: 'cancelled result', change: { conclusion: 'cancelled' } },
    { name: 'another commit', change: { headSha: 'b'.repeat(40) } },
    { name: 'wrong app', change: { appId: 1 } },
  ])('$name gives no build evidence', ({ change }) => {
    const checks = [ANALYSIS, result(change)];

    expect(checkedCommit(checks, REQUIRED)).toBe(false);
    expect(checkProgress(checks, REQUIRED).state).not.toBe('success');
  });

  test('the newest result run decides; an old green outcome hides no new error', () => {
    const checks = [ANALYSIS, result(), result({ id: 3, conclusion: 'failure' })];

    expect(checkedCommit(checks, REQUIRED)).toBe(false);
    expect(checkProgress(checks, REQUIRED).state).toBe('failure');
  });

  test('a new clean result repairs an old finding', () => {
    const checks = [ANALYSIS, result({ conclusion: 'failure' }), result({ id: 3 })];

    expect(checkedCommit(checks, REQUIRED)).toBe(true);
    expect(checkProgress(checks, REQUIRED).state).toBe('success');
  });

  test('a present CodeQL finding is refused also without a mention in the registry', () => {
    const required = { names: ['gate:fast'], sha: SHA };
    const checks = [{ ...ANALYSIS, name: 'gate:fast' }, result({ conclusion: 'failure' })];

    expect(checkedCommit(checks, required)).toBe(false);
    expect(checkProgress(checks, required).state).toBe('failure');
  });
});
