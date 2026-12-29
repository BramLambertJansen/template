import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { retro, retroText } from '../../scripts/kit/retro.mjs';

// Spec signal-answers AC-8: signalCounts(measurementDir, branch) sums the valid `Signals` metrics lines of a branch, retro()
// returns it as `signals` and retroText prints the Signals line between the CI rounds line and the friction block. The
// existing retro.test.ts keeps the whole-block fixtures; this file holds the new sums. `signalCounts` is loaded
// dynamically (it does not exist yet), so that a missing export fails an assertion, not the import.
const MODULE = path.join(import.meta.dirname, '../../scripts/kit/retro.mjs');
const B = 'feat-x';
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tmp(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'retro-signals-'));
  dirs.push(dir);
  return dir;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

async function signalCounts(measurementDir: string | null, branch: string): Promise<unknown> {
  let exported: unknown;
  try {
    const loaded: unknown = await import(MODULE);
    exported = isRecord(loaded) ? loaded['signalCounts'] : undefined;
  } catch {
    exported = undefined;
  }
  expect(typeof exported, 'retro.mjs exports signalCounts').toBe('function');
  if (typeof exported !== 'function') return undefined;
  const result: unknown = Reflect.apply(exported, undefined, [measurementDir, branch]);
  return result;
}

type Counts = readonly [n: unknown, a: unknown, o: unknown, p: unknown];
const line = ([n, a, o, p]: Counts, over: Record<string, unknown> = {}): Record<string, unknown> => ({
  t: '2026-12-20T10:00:00.000Z',
  e: 'Signals',
  s: 's1',
  b: B,
  a: 'reviewer',
  n,
  ans: a,
  o,
  p,
  ...over,
});

function write(dir: string, file: string, lines: readonly (Record<string, unknown> | string)[]): void {
  const text = lines.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n');
  writeFileSync(path.join(dir, file), `${text}\n`);
}

const ZERO = { stops: 0, n: 0, a: 0, o: 0, withoutPackage: 0 };

// Two files: a blocked stop and its answered retry, a stop without a package, a line of another branch and the invalid lines.
function fixtureDir(): string {
  const dir = tmp();
  write(dir, 's1.jsonl', [
    line([4, 1, 0, 1]), // blocked stop
    line([4, 4, 1, 1]), // the retry, answered, one circumvention
    line([0, 0, 0, 0]), // no package
    line([9, 9, 9, 1], { b: 'other' }), // another branch
    line([2, 3, 0, 1]), // invalid: a > n
    line([2, 1, 3, 1]), // invalid: o > n
    line([2, 1, 0, 2]), // invalid: p neither 0 nor 1
    line([-1, 0, 0, 1]), // invalid: negative
    line([1.5, 1, 0, 1]), // invalid: not an integer
    line(['3', 1, 0, 1]), // invalid: n is text
    line([2, 1, 0, true]), // invalid: p is no number
    { t: 'x', e: 'Signals', s: 's1', b: B, a: 'reviewer', n: 1, ans: 1, o: 0 }, // invalid: no p
    { e: 'Refusal', s: 's1', b: B, a: 'main', k: 'x', r: 'r-x', n: 5, p: 1 }, // another event
    'not json at all',
    '',
    '[1,2,3]',
  ]);
  write(dir, 's2.jsonl', [
    line([3, 2, 1, 1], { s: 's2' }), // answered partly: counts as it is
    line([7, 0, 0, 0], { s: 's2' }), // p 0: counts as a stop without a package, its n is not summed
  ]);
  return dir;
}

describe('signal-answers/AC-8: signalCounts', () => {
  test('signal-answers/AC-8: sums the valid lines of the branch over all session files', async () => {
    expect(await signalCounts(fixtureDir(), B)).toEqual({ stops: 3, n: 11, a: 7, o: 2, withoutPackage: 2 });
  });

  test('signal-answers/AC-8: a line of another branch is summed under its own branch only', async () => {
    expect(await signalCounts(fixtureDir(), 'other')).toEqual({ stops: 1, n: 9, a: 9, o: 9, withoutPackage: 0 });
  });

  test('signal-answers/AC-8: a branch without lines gives all zeros', async () => {
    expect(await signalCounts(fixtureDir(), 'feat-none')).toEqual(ZERO);
  });

  test('signal-answers/AC-8: a null directory, a missing directory and an empty directory give all zeros', async () => {
    expect(await signalCounts(null, B)).toEqual(ZERO);
    expect(await signalCounts(path.join(tmp(), 'does-not-exist'), B)).toEqual(ZERO);
    expect(await signalCounts(tmp(), B)).toEqual(ZERO);
  });

  test('signal-answers/AC-8: an invalid line is skipped, the valid ones around it still count', async () => {
    const dir = tmp();
    write(dir, 'a.jsonl', [line([1, 1, 0, 1]), line([2, 5, 0, 1]), line([1, 0, 0, 1])]);

    expect(await signalCounts(dir, B)).toEqual({ stops: 2, n: 2, a: 1, o: 0, withoutPackage: 0 });
  });

  test('signal-answers/AC-8: a boundary line (a = n, o = n, p = 1) is valid', async () => {
    const dir = tmp();
    write(dir, 'a.jsonl', [line([2, 2, 2, 1])]);

    expect(await signalCounts(dir, B)).toEqual({ stops: 1, n: 2, a: 2, o: 2, withoutPackage: 0 });
  });
});

describe('signal-answers/AC-8: retro() and the block', () => {
  const run = (measurementDir: string | null) =>
    retro({ measurementDir, transcriptDir: tmp(), branch: B, runs: () => [] });
  const SIGNALS = ([a, n, o, stops, without]: readonly number[]): string =>
    `Signals: ${String(a)} of ${String(n)} non-zero lines answered, ${String(o)} as a circumvention, summed over ${String(stops)} reviewer stops; ${String(without)} stops without a package`;

  /** The lines of the block from the CI rounds line on. */
  function afterRounds(text: string): string[] {
    const lines = text.split('\n');
    return lines.slice(lines.findIndex((l) => l.startsWith('CI rounds:')));
  }

  test('signal-answers/AC-8: retro() returns the sums as signals', () => {
    const signalsOf = (measurementDir: string | null): unknown =>
      Object.entries(run(measurementDir)).find(([key]) => key === 'signals')?.[1];

    expect(signalsOf(fixtureDir())).toEqual({ stops: 3, n: 11, a: 7, o: 2, withoutPackage: 2 });
    expect(signalsOf(null)).toEqual(ZERO);
  });

  test('signal-answers/AC-8: retroText prints the Signals line between the CI rounds line and the friction block', () => {
    // CHANGED (retro/AC-10, ticket 69): the CI rounds line needs a branch session, so the block is a measured one.
    const dir = fixtureDir();
    write(dir, 's3.jsonl', [{ e: 'UserPromptSubmit', s: 's3', b: B, t: '2026-12-20T10:00:00.000Z' }]);
    const lines = afterRounds(retroText(run(dir), B));

    expect(lines[0]).toMatch(/^CI rounds: /);
    expect(lines.slice(1, 5)).toEqual(['', SIGNALS([7, 11, 2, 3, 2]), '', '```text']);
  });

  // CHANGED (retro/AC-10, ticket 69): without any measurement one line says so; in a measured block the zero line keeps
  // its place. Title kept.
  test('signal-answers/AC-8: with no data the line is the zero line', () => {
    const dir = tmp();
    write(dir, 's1.jsonl', [{ e: 'UserPromptSubmit', s: 's1', b: B, t: '2026-12-20T10:00:00.000Z' }]);
    const lines = afterRounds(retroText(run(dir), B));

    expect(lines.slice(1, 5)).toEqual(['', SIGNALS([0, 0, 0, 0, 0]), '', '```text']);
  });

  test('retro/AC-10: without a session, refusals and signals both lines say not measured', () => {
    const text = retroText(run(null), B);

    expect(text).toContain('\n\nNot measured: reviewer answers and role-gate refusals.\n\n');
    expect(text).not.toContain('Signals: 0 of 0');
    expect(text).not.toContain('```text\nfrictie');
  });
});
