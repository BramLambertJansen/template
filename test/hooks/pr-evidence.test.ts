import { describe, expect, test } from 'vitest';
import { checkProgress } from '../../scripts/kit/pr-verify.mjs';

type CheckRun = Parameters<typeof checkProgress>[0][number];

// Authoritative check facts as input; these pure tests fetch no GitHub data and change no PR.
const SHA = 'a'.repeat(40);
const OTHER_SHA = 'b'.repeat(40);
const REQUIRED = { names: ['gate:fast', 'gate:slow'], sha: SHA };

function check(overrides: Partial<CheckRun> = {}): CheckRun {
  return {
    id: 100,
    name: 'gate:fast',
    headSha: SHA,
    status: 'completed',
    conclusion: 'success',
    appId: 15368,
    ...overrides,
  };
}

function successfulChecks(): CheckRun[] {
  return [check(), check({ id: 101, name: 'gate:slow' })];
}

describe('checkProgress: real evidence for the current PR commit', () => {
  test('all required checks must be completed and green on exactly this SHA', () => {
    expect(checkProgress(successfulChecks(), REQUIRED)).toStrictEqual({
      state: 'success',
      lines: ['gate:fast: success', 'gate:slow: success'],
    });
  });

  test.each([
    { name: 'failure', latest: { id: 200, conclusion: 'failure' }, line: 'gate:fast: failure' },
    { name: 'cancelled', latest: { id: 200, conclusion: 'cancelled' }, line: 'gate:fast: cancelled' },
    { name: 'timed_out', latest: { id: 200, conclusion: 'timed_out' }, line: 'gate:fast: timed_out' },
    { name: 'skipped', latest: { id: 200, conclusion: 'skipped' }, line: 'gate:fast: skipped' },
    { name: 'completed without a conclusion', latest: { id: 200, conclusion: null }, line: 'gate:fast: completed' },
  ])('the newest $name run beats earlier green, whatever the input order', ({ latest, line }) => {
    const newest = check(latest);
    const expected = { state: 'failure', lines: [line, 'gate:slow: success'] };

    expect(checkProgress([...successfulChecks(), newest], REQUIRED)).toStrictEqual(expected);
    expect(checkProgress([newest, ...successfulChecks()], REQUIRED)).toStrictEqual(expected);
  });

  test('a later successful rerun replaces earlier red on the same SHA', () => {
    const oldFailure = check({ id: 99, conclusion: 'failure' });

    expect(checkProgress([oldFailure, ...successfulChecks()], REQUIRED).state).toBe('success');
  });

  test('a missing required check stays pending', () => {
    expect(checkProgress([check()], REQUIRED)).toStrictEqual({
      state: 'pending',
      lines: ['gate:fast: success', 'gate:slow: ontbreekt'],
    });
  });

  test('without checks the PR stays pending', () => {
    expect(checkProgress([], REQUIRED)).toStrictEqual({
      state: 'pending',
      lines: ['gate:fast: ontbreekt', 'gate:slow: ontbreekt'],
    });
  });

  test.each(['queued', 'in_progress', 'waiting', 'requested', 'pending'])(
    'a %s check that has not completed yet stays pending',
    (status) => {
      const checks = [check({ status, conclusion: null }), check({ name: 'gate:slow' })];

      expect(checkProgress(checks, REQUIRED)).toStrictEqual({
        state: 'pending',
        lines: [`gate:fast: ${status}`, 'gate:slow: success'],
      });
    },
  );

  test('a new running run makes an earlier green run pending again', () => {
    const newer = check({ id: 200, status: 'in_progress', conclusion: null });

    expect(checkProgress([...successfulChecks(), newer], REQUIRED)).toStrictEqual({
      state: 'pending',
      lines: ['gate:fast: in_progress', 'gate:slow: success'],
    });
  });

  test('a red required check stays failure while another check is still missing', () => {
    expect(checkProgress([check({ conclusion: 'failure' })], REQUIRED)).toStrictEqual({
      state: 'failure',
      lines: ['gate:fast: failure', 'gate:slow: ontbreekt'],
    });
  });

  test('green checks on a previous commit do not count for the current PR head', () => {
    const checks = successfulChecks().map((item) => ({ ...item, headSha: OTHER_SHA }));

    expect(checkProgress(checks, REQUIRED)).toStrictEqual({
      state: 'pending',
      lines: ['gate:fast: ontbreekt', 'gate:slow: ontbreekt'],
    });
  });

  test('a later run on another SHA does not change the evidence for this SHA', () => {
    const otherHead = check({ id: 500, headSha: OTHER_SHA, conclusion: 'failure' });

    expect(checkProgress([...successfulChecks(), otherHead], REQUIRED).state).toBe('success');
  });

  test('similar check names do not replace an exact required check', () => {
    const checks = [check({ name: 'gate:fast-extra' }), check({ name: 'gate:slow' })];

    expect(checkProgress(checks, REQUIRED)).toStrictEqual({
      state: 'pending',
      lines: ['gate:fast: ontbreekt', 'gate:slow: success'],
    });
  });

  test.each([1, 15367, 15369])('same-name app id %s is a failure', (appId) => {
    const checks = [check({ appId }), check({ name: 'gate:slow' })];

    expect(checkProgress(checks, REQUIRED)).toStrictEqual({
      state: 'failure',
      lines: ['gate:fast: ongeldige check-identiteit', 'gate:slow: success'],
    });
  });

  test('a forged same-name check is refused even next to a real green check', () => {
    const forged = check({ id: 50, appId: 1 });

    expect(checkProgress([forged, ...successfulChecks()], REQUIRED).state).toBe('failure');
  });

  test('a red check that is not required does not block the required green checks', () => {
    const optional = check({ name: 'optional', conclusion: 'failure', appId: 1 });

    expect(checkProgress([...successfulChecks(), optional], REQUIRED).state).toBe('success');
  });

  test.each([
    { names: [], sha: SHA },
    { names: REQUIRED.names, sha: '' },
    { names: REQUIRED.names, sha: 'a'.repeat(39) },
    { names: REQUIRED.names, sha: 'a'.repeat(41) },
    { names: REQUIRED.names, sha: 'g'.repeat(40) },
  ])('invalid required checks or SHA give no progress evidence', (required) => {
    expect(() => checkProgress(successfulChecks(), required)).toThrow();
  });
});
