import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { answerCheck } from '../../rails/hooks/lib/signal-answers.mjs';
import { subagentStop } from '../../rails/hooks/lib/workflow.mjs';
import { signals, signalsText } from '../../scripts/kit/signals.mjs';
import { GIT_ENV } from '../support/git-env.ts';
import { expectNegativeTable } from '../support/negative-table.ts';

// Spec signal-answers AC-15 (ADR 0123): the constants and `notMeasuredLabels` of rails/hooks/lib/signal-answers.mjs. The
// module is loaded dynamically, so that a missing export fails an assertion, not the import.
const MODULE = path.join(import.meta.dirname, '../../rails/hooks/lib/signal-answers.mjs');
const RETRIED = 'refused then retried';
const UNMEASURED = 'unknown (no measurement data)';
const FENCE = '```';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const imported: unknown = await import(MODULE);
const loaded = isRecord(imported) ? imported : {};

function notMeasured(packageText: string, answeringText: string): unknown {
  const fn = loaded['notMeasuredLabels'];
  expect(typeof fn, 'signal-answers.mjs exports notMeasuredLabels').toBe('function');
  if (typeof fn !== 'function') return undefined;
  const result: unknown = Reflect.apply(fn, undefined, [packageText, answeringText]);
  return result;
}

const packageOf = (...lines: string[]): string =>
  ['# Review package', '', '## Signals', '', ...lines, '', '## Log', ''].join('\n');

interface Input {
  readonly lines: readonly string[];
  readonly answer: string;
}

const BASE: Input = {
  lines: ['- tests changed: 2 (a.test.ts)', `- ${RETRIED}: ${UNMEASURED}`],
  answer: `tests changed: Circumvention: none\n${RETRIED}: not measured`,
};

const qualifies = ({ lines, answer }: Input): boolean => {
  const result = notMeasured(packageOf(...lines), answer);
  return !Array.isArray(result) || result.length > 0;
};

const withValue =
  (value: string) =>
  (base: Input): Input => ({ ...base, lines: ['- tests changed: 2 (a.test.ts)', `- ${RETRIED}: ${value}`] });
const withAnswer =
  (...lines: string[]) =>
  (base: Input): Input => ({ ...base, answer: lines.join('\n') });

describe('signal-answers/AC-15: constants', () => {
  test('signal-answers/AC-15: RETRIED_LABEL and NO_MEASUREMENT are exported with their exact values', () => {
    expect(loaded['RETRIED_LABEL']).toBe(RETRIED);
    expect(loaded['NO_MEASUREMENT']).toBe(UNMEASURED);
  });
});

describe('signal-answers/AC-15: notMeasuredLabels, what qualifies', () => {
  test('signal-answers/AC-15: the retried line without measurement data and a not-measured answer gives that label', () => {
    expect(notMeasured(packageOf(...BASE.lines), BASE.answer)).toEqual([RETRIED]);
  });

  test('signal-answers/AC-15: list markers and text around the words do not matter', () => {
    const answer = `- ${RETRIED}: the hooks did not run, so this is not measured (cloud thread)`;

    expect(notMeasured(packageOf(...BASE.lines), answer)).toEqual([RETRIED]);
  });

  test('signal-answers/AC-15: the words count although they also stand before the label on the line', () => {
    const answer = `not measured: ${RETRIED}: not measured`;

    expect(notMeasured(packageOf(...BASE.lines), answer)).toEqual([RETRIED]);
  });

  test('signal-answers/AC-15: an answer after a closed fenced block counts', () => {
    const answer = `${FENCE}\nexample\n${FENCE}\n${RETRIED}: not measured`;

    expect(notMeasured(packageOf(...BASE.lines), answer)).toEqual([RETRIED]);
  });

  test('signal-answers/AC-15: no other label qualifies, also with the same value and a not-measured answer', () => {
    const lines = [`- tests changed: ${UNMEASURED}`, `- ${RETRIED}: ${UNMEASURED}`];
    const answer = `tests changed: not measured\n${RETRIED}: not measured`;

    expect(notMeasured(packageOf(...lines), answer)).toEqual([RETRIED]);
    expect(notMeasured(packageOf(`- tests changed: ${UNMEASURED}`), 'tests changed: not measured')).toEqual([]);
  });
});

describe('signal-answers/AC-15: notMeasuredLabels, what does not qualify', () => {
  test('signal-answers/AC-15: each single change to a qualifying input gives nothing', () => {
    // The base is asserted first: a missing export is then an assertion failure.
    expect(notMeasured(packageOf(...BASE.lines), BASE.answer)).toEqual([RETRIED]);

    expectNegativeTable({
      base: BASE,
      check: qualifies,
      cases: [
        { name: 'value detached HEAD', change: withValue('unknown (detached HEAD)') },
        { name: 'value unreadable', change: withValue('unreadable') },
        { name: 'a measured count', change: withValue('1 (r-x a k)') },
        { name: 'value with text after it', change: withValue(`${UNMEASURED} x`) },
        { name: 'a zero value', change: withValue('0') },
        {
          name: 'the same label also with a measured count',
          change: (base) => ({ ...base, lines: [...base.lines, `- ${RETRIED}: 1 (r-x a k)`] }),
        },
        {
          name: 'the label is no signal line of the package',
          change: (base) => ({ ...base, lines: ['- tests changed: 2 (a.test.ts)'] }),
        },
        { name: 'answer inside a fenced block', change: withAnswer(FENCE, `${RETRIED}: not measured`, FENCE) },
        { name: 'words before the label', change: withAnswer(`not measured: ${RETRIED}`) },
        { name: 'line names another label only', change: withAnswer('tests changed: not measured') },
        { name: 'words on the line after the label', change: withAnswer(RETRIED, 'not measured') },
        { name: 'written Not measured', change: withAnswer(`${RETRIED}: Not measured`) },
        { name: 'written NOT MEASURED', change: withAnswer(`${RETRIED}: NOT MEASURED`) },
        { name: 'other wording', change: withAnswer(`${RETRIED}: unmeasured`) },
        { name: 'no answer', change: withAnswer('') },
        {
          name: 'also a signal place',
          change: (base) => ({ ...base, answer: `${base.answer}\n${RETRIED}: signal src/a.ts:12` }),
        },
      ],
    });
  });

  // CHANGED (signal-answers/AC-15, owner decision 22 December 2026): two former negative rows, now positives.
  test.each([
    ['Circumvention: none on another line', `${BASE.answer}\n${RETRIED}: Circumvention: none`],
    ['Circumvention: none on the same line', `${RETRIED}: not measured, Circumvention: none`],
  ])('signal-answers/AC-15: not measured with also %s still qualifies', (_name, answer) => {
    expect(notMeasured(packageOf(...BASE.lines), answer)).toEqual([RETRIED]);
  });

  test('signal-answers/AC-15: a package without a ## Signals heading gives nothing', () => {
    expect(notMeasured(`- ${RETRIED}: ${UNMEASURED}\n`, BASE.answer)).toEqual([]);
  });
});

describe('signal-answers/AC-15: notMeasuredLabels, an answer word without measurement', () => {
  const WORDS = ['Circumvention: none', 'Circumvention: none'];

  test.each(WORDS)('signal-answers/AC-15: "%s" alone on the unmeasured value counts as not measured', (word) => {
    expect(notMeasured(packageOf(...BASE.lines), `${RETRIED}: ${word}`)).toEqual([RETRIED]);
  });

  test.each(WORDS)('signal-answers/AC-15: "%s" qualifies only with every condition', (word) => {
    const base: Input = { lines: BASE.lines, answer: `tests changed: ${word}\n${RETRIED}: ${word}` };
    // The base is asserted first: the failure then names the missing label.
    expect(notMeasured(packageOf(...base.lines), base.answer)).toEqual([RETRIED]);

    expectNegativeTable({
      base,
      check: qualifies,
      cases: [
        { name: 'a measured count', change: withValue('1 (r-x a k)') },
        { name: 'value detached HEAD', change: withValue('unknown (detached HEAD)') },
        { name: 'value unreadable', change: withValue('unreadable') },
        { name: 'value with text after it', change: withValue(`${UNMEASURED} x`) },
        { name: 'a zero value', change: withValue('0') },
        {
          name: 'the same label also with a measured count',
          change: (input) => ({ ...input, lines: [...input.lines, `- ${RETRIED}: 1 (r-x a k)`] }),
        },
        { name: 'answer inside a fenced block', change: withAnswer(FENCE, `${RETRIED}: ${word}`, FENCE) },
        { name: 'word before the label', change: withAnswer(`${word} ${RETRIED}`) },
        { name: 'line names another label only', change: withAnswer(`tests changed: ${word}`) },
        {
          name: 'also a signal place on another line',
          change: (input) => ({ ...input, answer: `${input.answer}\n${RETRIED}: signal src/a.ts:12` }),
        },
        { name: 'also a signal place on the same line', change: withAnswer(`${RETRIED}: ${word}, signal src/a.ts:12`) },
      ],
    });
  });
});

describe('signal-answers/AC-15: answerCheck and the reviewer gate do not change', () => {
  test('signal-answers/AC-15: a not-measured label stays unanswered and answerCheck keeps its three keys', () => {
    expect(answerCheck(packageOf(...BASE.lines), BASE.answer)).toEqual({
      nonZero: ['tests changed', RETRIED],
      unanswered: [RETRIED],
      circumventions: [],
    });
  });

  test('signal-answers/AC-15: the SubagentStop gate still blocks a report that says not measured (AC-5)', () => {
    const deps = {
      run: () => ({ code: 0, output: '' }),
      changed: () => [],
      read: () => null,
      reviewPackage: () => ({ name: 'feat-x-abcdef1.md', text: packageOf(...BASE.lines) }),
    };
    const report = `## Findings\nNo blocking findings.\n${BASE.answer}`;

    const result = subagentStop({ agent_type: 'reviewer', last_assistant_message: report }, deps);
    const output: unknown = JSON.parse(result.stdout ?? 'null');

    expect(output).toEqual({
      decision: 'block',
      reason: `Reviewer: answer every non-zero line of ## Signals in .reviewpakket/feat-x-abcdef1.md on its own line: \`<label>: Circumvention: none\` or \`<label>: signal <file>:<line>\`. Unanswered: ${RETRIED}.`,
    });
  });
});

describe('signal-answers/AC-15: scripts/kit/signals.mjs writes the line of the constants', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  function repo(): { root: string; head: string } {
    const root = mkdtempSync(path.join(tmpdir(), 'signal-not-measured-'));
    dirs.push(root);
    const git = (...args: string[]): string => {
      const result = spawnSync('git', args, { cwd: root, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
      if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
      return result.stdout.trim();
    };
    git('init', '-q', '-b', 'main');
    mkdirSync(path.join(root, 'docs'));
    writeFileSync(path.join(root, 'docs/a.md'), 'a\n');
    git('add', '-A');
    git('commit', '-q', '-m', 'docs: a');
    return { root, head: git('rev-parse', 'HEAD') };
  }

  test('signal-answers/AC-15: a missing metrics directory gives the line "- RETRIED_LABEL: NO_MEASUREMENT"', () => {
    const { root, head } = repo();
    const env = { METRICS_DIR: path.join(root, 'no-such-metrics') };

    const lines = signalsText(signals(root, { from: head, head, branch: 'feat/x' }, env));

    expect(lines).toContain(`- ${String(loaded['RETRIED_LABEL'])}: ${String(loaded['NO_MEASUREMENT'])}`);
  });
});
