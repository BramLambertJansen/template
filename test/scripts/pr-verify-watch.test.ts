import { describe, expect, test } from 'vitest';
import { GITHUB_ACTIONS_APP_ID } from '../../rails/hooks/lib/built-evidence.mjs';
import { resultLine, redMessage, followChecks, watchRound } from '../../scripts/kit/pr-verify.mjs';

// Spec ci-bewijs AC-9 and AC-10: `pnpm pr:verify --watch` prints only changes and one result line.

type CheckRun = ReturnType<NonNullable<Parameters<typeof followChecks>[1]>['read']>[number];

const progress = (state: string, ...lines: string[]) => ({ state, lines });

// A throw becomes a value in these two helpers, so that a test fails on its assertion and shows the message.
function watched(previous: ReadonlyMap<string, string>, round: ReturnType<typeof progress>) {
  try {
    return watchRound(previous, round);
  } catch (error) {
    return { states: new Map<string, string>(), lines: [`threw: ${String(error)}`] };
  }
}

function closing(round: ReturnType<typeof progress>): string {
  try {
    return resultLine(round);
  } catch (error) {
    return `threw: ${String(error)}`;
  }
}

/** `watchRound` over several rounds, each with the states of the round before. */
function rounds(...all: ReturnType<typeof progress>[]): string[][] {
  let states = new Map<string, string>();
  return all.map((round) => {
    const result = watched(states, round);
    states = result.states;
    return result.lines;
  });
}

describe('ci-bewijs/AC-9: watchRound', () => {
  test('ci-bewijs/AC-9: queued, in_progress and success give only the line of the change to success', () => {
    const slow = 'gate:slow: missing';
    expect(
      rounds(
        progress('pending', 'gate:fast: queued', slow),
        progress('pending', 'gate:fast: in_progress', slow),
        progress('pending', 'gate:fast: success', slow),
      ),
    ).toStrictEqual([[], [], ['gate:fast: success']]);
  });

  test('ci-bewijs/AC-9: states holds the state per check, the text before the last colon', () => {
    const { states } = watched(new Map(), progress('pending', 'a: b: success', 'gate:slow: missing'));
    expect([...states]).toStrictEqual([
      ['a: b', 'success'],
      ['gate:slow', 'pending'],
    ]);
  });

  test('ci-bewijs/AC-9: a check that goes from success back to in_progress gives pending', () => {
    expect(
      rounds(progress('pending', 'gate:fast: success'), progress('pending', 'gate:fast: in_progress')),
    ).toStrictEqual([['gate:fast: success'], ['gate:fast: pending']]);
  });

  test('ci-bewijs/AC-9: CodeQL neutral in a pending round gives no line', () => {
    const result = watched(new Map(), progress('pending', 'CodeQL: neutral'));
    expect(result.lines).toStrictEqual([]);
    expect(result.states.get('CodeQL')).toBe('pending');
  });

  test('ci-bewijs/AC-9: a failure in the first round gives its line at once', () => {
    expect(rounds(progress('failure', 'gate:fast: failure', 'gate:slow: queued'))).toStrictEqual([
      ['gate:fast: failure'],
    ]);
  });

  test.each(['missing', 'queued', 'in_progress', 'waiting', 'requested', 'pending'])(
    'ci-bewijs/AC-9: %s stays pending in a round that is not pending',
    (state) => {
      expect(rounds(progress('failure', `gate:slow: ${state}`))).toStrictEqual([[]]);
    },
  );

  test.each(['neutral', 'cancelled', 'skipped', 'timed_out', 'invalid check identity'])(
    'ci-bewijs/AC-9: %s keeps its text in a round that is not pending',
    (state) => {
      expect(rounds(progress('failure', `CodeQL: ${state}`))).toStrictEqual([[`CodeQL: ${state}`]]);
    },
  );

  test('ci-bewijs/AC-9: the lines keep the order of the progress', () => {
    expect(rounds(progress('pending', 'z: success', 'a: success'))).toStrictEqual([['z: success', 'a: success']]);
  });
});

describe('ci-bewijs/AC-9: resultLine', () => {
  test('ci-bewijs/AC-9: success names the number of required checks', () => {
    expect(closing(progress('success', 'a: success', 'b: success'))).toBe('Result: success (2 required checks)');
  });

  test('ci-bewijs/AC-9: failure', () => {
    expect(closing(progress('failure', 'a: failure', 'b: queued'))).toBe('Result: failure');
  });

  test('ci-bewijs/AC-9: pending names the checks that are not success', () => {
    expect(closing(progress('pending', 'a: success', 'gate:slow: missing', 'CodeQL: neutral'))).toBe(
      'Result: pending (gate:slow, CodeQL)',
    );
  });
});

const SHA = 'a'.repeat(40);
const HEADING = `PR #12 · ${SHA}`;

/** The check runs of one round: per check name its status, or its conclusion when completed. */
function checks(states: Readonly<Record<string, 'queued' | 'in_progress' | 'success' | 'failure'>>): CheckRun[] {
  return Object.entries(states).map(([name, state], index) => {
    const done = state === 'success' || state === 'failure';
    return {
      id: index + 1,
      name,
      headSha: SHA,
      status: done ? 'completed' : state,
      conclusion: done ? state : null,
      appId: GITHUB_ACTIONS_APP_ID,
    };
  });
}

/** Runs `followChecks` over the given rounds (the last one repeats); every wait takes `step` ms. */
function follow(all: readonly CheckRun[][], { watch = true, step = 10000, failingGuard = 0 } = {}) {
  const printed: string[] = [];
  let round = 0;
  let now = 0;
  let guards = 0;
  const done = followChecks(
    {
      repository: 'owner/repo',
      number: 12,
      required: { names: ['gate:fast', 'gate:slow'], sha: SHA },
      heading: HEADING,
      watch,
      guard: () => {
        guards += 1;
        if (guards === failingGuard) throw new Error('PR differs from the checked commit');
      },
    },
    {
      read: () => all[Math.min(round++, all.length - 1)] ?? [],
      wait: () => {
        now += step;
        return Promise.resolve();
      },
      now: () => now,
      print: (text) => {
        printed.push(text);
      },
    },
  );
  const output = (): string[] => (printed.length === 0 ? [] : printed.join('\n').split('\n'));
  return { done, output, guards: () => guards };
}

const QUEUED = checks({ 'gate:fast': 'queued', 'gate:slow': 'queued' });
const HALF = checks({ 'gate:fast': 'success', 'gate:slow': 'in_progress' });
const GREEN = checks({ 'gate:fast': 'success', 'gate:slow': 'success' });
const RED = checks({ 'gate:fast': 'failure', 'gate:slow': 'in_progress' });

describe('ci-bewijs/AC-10: followChecks with --watch', () => {
  test('ci-bewijs/AC-10: pending to green gives the heading once, one line per check and one result line', async () => {
    const run = follow([QUEUED, HALF, GREEN]);
    await run.done;
    expect(run.output()).toStrictEqual([
      HEADING,
      'gate:fast: success',
      'gate:slow: success',
      'Result: success (2 required checks)',
    ]);
    expect(run.guards()).toBe(6);
  });

  test('ci-bewijs/AC-10: a red check gives its line, Result: failure and the red notice as an error', async () => {
    const run = follow([QUEUED, RED]);
    await expect(run.done).rejects.toThrow(redMessage(12));
    expect(run.output()).toStrictEqual([HEADING, 'gate:fast: failure', 'Result: failure']);
  });

  test('ci-bewijs/AC-10: past the deadline gives Result: pending and the existing error', async () => {
    const run = follow([QUEUED], { step: 31 * 60 * 1000 });
    await expect(run.done).rejects.toThrow('CI is missing or still running; no successful delivery');
    expect(run.output()).toStrictEqual([HEADING, 'Result: pending (gate:fast, gate:slow)']);
  });

  test.each([1, 2, 3, 4])('ci-bewijs/AC-10: a guard that throws at call %i gives no result line', async (call) => {
    const run = follow([QUEUED, GREEN], { failingGuard: call });
    await expect(run.done).rejects.toThrow('PR differs from the checked commit');
    expect(run.output().filter((line) => line.startsWith('Result:'))).toStrictEqual([]);
    expect(run.guards()).toBe(call);
  });
});

describe('ci-bewijs/AC-10: followChecks without --watch', () => {
  test('ci-bewijs/AC-10: the heading with the whole block and no result line', async () => {
    const run = follow([HALF], { watch: false });
    await expect(run.done).rejects.toThrow('CI is missing or still running; no successful delivery');
    expect(run.output()).toStrictEqual([HEADING, 'gate:fast: success', 'gate:slow: in_progress']);
    expect(run.guards()).toBe(2);
  });

  test('ci-bewijs/AC-10: green checks give the heading with the whole block and no result line', async () => {
    const run = follow([GREEN], { watch: false });
    await run.done;
    expect(run.output()).toStrictEqual([HEADING, 'gate:fast: success', 'gate:slow: success']);
  });
});
