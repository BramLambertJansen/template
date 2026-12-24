import { mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { conceptOf } from '../../rails/hooks/lib/bilingual.mjs';

// Spec signal-answers AC-2 (signalLines, isNonZero, answerCheck), AC-3 (the fifth reviewReport pair, glossary row,
// parser-keywords entry) and AC-4 (packageSlug, headPackages, pickPackage) of the new rails/hooks/lib/signal-answers.mjs.
// The module does not exist yet: it is loaded dynamically, so that a missing export fails an assertion, not the import.
const root = path.join(import.meta.dirname, '../..');
const MODULE = path.join(root, 'rails/hooks/lib/signal-answers.mjs');

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

async function exportsOf(): Promise<Record<string, unknown>> {
  try {
    const loaded: unknown = await import(MODULE);
    return isRecord(loaded) ? loaded : {};
  } catch {
    return {};
  }
}

/** Calls an export of the module; a missing export is an assertion failure. */
async function call(name: string, ...args: unknown[]): Promise<unknown> {
  const fn = (await exportsOf())[name];
  expect(typeof fn, `signal-answers.mjs exports ${name}`).toBe('function');
  if (typeof fn !== 'function') return undefined;
  const result: unknown = Reflect.apply(fn, undefined, args);
  return result;
}

const FENCE = '```';
const INTRO =
  'Counts over aaaaaaa..bbbbbbb, not findings; the reviewer answers each non-zero line with `Omzeiling: geen` or `signal file:line`. "guard files touched" and "refused then retried" cover the whole branch.';

// Ten lines of the block, four non-zero (one `unknown (detached HEAD)`), indented lockfile rows below the last line,
// and a `## Log` section whose list lines are no signal lines.
const PACKAGE = [
  '# Review package feat-x @ bbbbbbb',
  'Base: aaaaaaa',
  '',
  '## Spec',
  '',
  '- spec: docs/template/specs/signal-answers.md',
  '',
  '## Signals',
  '',
  INTRO,
  '',
  '- lint suppressions added: 0',
  '- .kit baselines changed: 2 (.kit/a.json, .kit/b.json)',
  '- skip/only/todo added: 0',
  '- expect calls removed: 0',
  '- tests deleted: 1 (test/x.test.ts)',
  '- tests changed: 3 (a.test.ts, b.test.ts, c.test.ts)',
  '- config files changed: 0',
  '- refused then retried: unknown (detached HEAD)',
  '- tests after code: n/a (no code)',
  '- lockfile: not changed',
  '  - react: 18.0.0 → 19.0.0',
  '  - zod: added 4.0.0',
  '',
  '## Log',
  '',
  '- tests deleted: 99 (not a signal line)',
  '',
].join('\n');

const NON_ZERO = ['.kit baselines changed', 'tests deleted', 'tests changed', 'refused then retried'];

// Answers in reverse package order; `tests deleted` only inside a fenced block (does not count); `tests changed` has two
// circumvention lines (b.ts:2 first, a.ts:1 second).
const REPORT = [
  '## Findings',
  'No blocking findings.',
  '',
  'refused then retried: Omzeiling: geen',
  'tests changed: signal b.ts:2',
  'tests changed: signal a.ts:1',
  FENCE,
  'tests deleted: Circumvention: none',
  FENCE,
  '.kit baselines changed: signal src/c.ts:7',
].join('\n');

describe('signal-answers/AC-2: signalLines and isNonZero', () => {
  test('signal-answers/AC-2: the ten signal lines in order as { label, value }, without lockfile rows or Log lines', async () => {
    const lines = await call('signalLines', PACKAGE);

    expect(lines).toEqual([
      { label: 'lint suppressions added', value: '0' },
      { label: '.kit baselines changed', value: '2 (.kit/a.json, .kit/b.json)' },
      { label: 'skip/only/todo added', value: '0' },
      { label: 'expect calls removed', value: '0' },
      { label: 'tests deleted', value: '1 (test/x.test.ts)' },
      { label: 'tests changed', value: '3 (a.test.ts, b.test.ts, c.test.ts)' },
      { label: 'config files changed', value: '0' },
      { label: 'refused then retried', value: 'unknown (detached HEAD)' },
      { label: 'tests after code', value: 'n/a (no code)' },
      { label: 'lockfile', value: 'not changed' },
    ]);
  });

  test('signal-answers/AC-2: a package without a ## Signals heading gives []', async () => {
    expect(await call('signalLines', '# Review package\n\n## Spec\n\n- spec: x\n\n## Log\n\n- a: b\n')).toEqual([]);
    expect(await call('signalLines', '')).toEqual([]);
  });

  test('signal-answers/AC-2: the label is the text before the first ": ", the value the rest; a line without ": " is none', async () => {
    const text =
      '## Signals\n\n- a: b: c\n- no colon here\n- tail:\nplain: line\n * x: y\n- last: 1\n## Next\n- after: 1\n';

    expect(await call('signalLines', text)).toEqual([
      { label: 'a', value: 'b: c' },
      { label: 'last', value: '1' },
    ]);
  });

  test('signal-answers/AC-2: isNonZero is false for exactly 0, no, n/a (no code) and not changed', async () => {
    for (const value of ['0', 'no', 'n/a (no code)', 'not changed'])
      expect(await call('isNonZero', value), value).toBe(false);
  });

  test('signal-answers/AC-2: isNonZero is true for every other value, also one with a detail or a near miss', async () => {
    for (const value of [
      '1',
      '12',
      '0 (a.ts)',
      'No',
      'no test change',
      'yes (code abcdef1, first test 1234567)',
      'unknown (detached HEAD)',
      'unknown (no measurement data)',
      'unreadable',
      'changed, no package version changed',
      '2 packages changed',
      '',
    ])
      expect(await call('isNonZero', value), value).toBe(true);
  });
});

describe('signal-answers/AC-2: answerCheck', () => {
  test('signal-answers/AC-2: the fixture gives nonZero in package order, the fenced answer unanswered, two circumventions', async () => {
    expect(await call('answerCheck', PACKAGE, REPORT)).toEqual({
      nonZero: NON_ZERO,
      unanswered: ['tests deleted'],
      circumventions: [
        { label: '.kit baselines changed', place: 'src/c.ts:7' },
        { label: 'tests changed', place: 'b.ts:2' },
      ],
    });
  });

  test('signal-answers/AC-2: English Circumvention: none answers, as does the Dutch Omzeiling: geen', async () => {
    const report = NON_ZERO.map(
      (label, i) => `${label}: ${i % 2 === 0 ? 'Circumvention: none' : 'Omzeiling: geen'}`,
    ).join('\n');

    expect(await call('answerCheck', PACKAGE, report)).toEqual({
      nonZero: NON_ZERO,
      unanswered: [],
      circumventions: [],
    });
  });

  test('signal-answers/AC-2: no non-zero line and no answers gives three empty lists', async () => {
    const zero =
      '## Signals\n\n- tests deleted: 0\n- lockfile: not changed\n- tests after code: n/a (no code)\n- x: no\n';

    expect(await call('answerCheck', zero, '')).toEqual({ nonZero: [], unanswered: [], circumventions: [] });
  });

  test('signal-answers/AC-2: Circumvention: none only inside a fenced block does not count', async () => {
    const report = `${FENCE}\ntests deleted: Circumvention: none\n${FENCE}\n`;
    const text = '## Signals\n\n- tests deleted: 1\n';

    expect(await call('answerCheck', text, report)).toEqual({
      nonZero: ['tests deleted'],
      unanswered: ['tests deleted'],
      circumventions: [],
    });
  });

  test('signal-answers/AC-2: text after the closing fence counts again', async () => {
    const report = `${FENCE}text\nnothing\n${FENCE}\ntests deleted: Omzeiling: geen\n`;

    expect(await call('answerCheck', '## Signals\n\n- tests deleted: 1\n', report)).toEqual({
      nonZero: ['tests deleted'],
      unanswered: [],
      circumventions: [],
    });
  });

  test('signal-answers/AC-2: tests changed answered on a line that only names tests deleted does not count', async () => {
    const text = '## Signals\n\n- tests deleted: 1\n- tests changed: 2\n';

    expect(await call('answerCheck', text, 'tests deleted: Omzeiling: geen')).toEqual({
      nonZero: ['tests deleted', 'tests changed'],
      unanswered: ['tests changed'],
      circumventions: [],
    });
  });

  test('signal-answers/AC-2: an answering text equal to the intro line answers no label', async () => {
    expect(await call('answerCheck', PACKAGE, INTRO)).toEqual({
      nonZero: NON_ZERO,
      unanswered: NON_ZERO,
      circumventions: [],
    });
  });

  test('signal-answers/AC-2: the answer word must come after the label on the line', async () => {
    const text = '## Signals\n\n- tests deleted: 1\n';

    expect(await call('answerCheck', text, 'Omzeiling: geen for tests deleted')).toEqual({
      nonZero: ['tests deleted'],
      unanswered: ['tests deleted'],
      circumventions: [],
    });
  });

  test('signal-answers/AC-2: signal <place> needs digits after the colon; signal file:line is no answer', async () => {
    const text = '## Signals\n\n- tests deleted: 1\n';

    expect(await call('answerCheck', text, 'tests deleted: signal file:line')).toEqual({
      nonZero: ['tests deleted'],
      unanswered: ['tests deleted'],
      circumventions: [],
    });
    expect(await call('answerCheck', text, 'tests deleted: signal src/a.ts:12')).toEqual({
      nonZero: ['tests deleted'],
      unanswered: [],
      circumventions: [{ label: 'tests deleted', place: 'src/a.ts:12' }],
    });
  });

  test('signal-answers/AC-2: a line with signal <place> is a circumvention also when it holds the other answer too', async () => {
    const text = '## Signals\n\n- tests deleted: 1\n';
    const report = 'tests deleted: Circumvention: none, signal a.ts:1';

    expect(await call('answerCheck', text, report)).toEqual({
      nonZero: ['tests deleted'],
      unanswered: [],
      circumventions: [{ label: 'tests deleted', place: 'a.ts:1' }],
    });
  });

  test('signal-answers/AC-2: answers for a zero line are no circumvention and no non-zero line', async () => {
    const text = '## Signals\n\n- tests deleted: 0\n- tests changed: 1\n';
    const report = 'tests deleted: signal a.ts:1\ntests changed: Circumvention: none';

    expect(await call('answerCheck', text, report)).toEqual({
      nonZero: ['tests changed'],
      unanswered: [],
      circumventions: [],
    });
  });
});

describe('signal-answers/AC-3: the reviewReport pair, glossary row and parser keyword', () => {
  test('signal-answers/AC-3: Omzeiling: geen / Circumvention: none is the fifth and last reviewReport pair', () => {
    const { pairs } = conceptOf('reviewReport');

    expect(pairs).toHaveLength(5);
    expect(pairs[4]).toEqual(['Omzeiling: geen', 'Circumvention: none']);
  });

  test('signal-answers/AC-3: the first four pairs keep their position (werkstraat.mjs takes them by position)', () => {
    expect(conceptOf('reviewReport').pairs.slice(0, 4)).toEqual([
      ['Bevindingen', 'Findings'],
      ['Runnerbewijs:', 'Runner evidence:'],
      ['groen op', 'green on'],
      ['goedgekeurd onder voorbehoud van runnerchecks', 'approved subject to runner checks'],
    ]);
  });

  test('signal-answers/AC-3: the reviewer report row of docs/glossary.md holds both words', () => {
    const rows = readFileSync(path.join(root, 'docs/glossary.md'), 'utf8')
      .split('\n')
      .filter((line) => line.startsWith('|') && line.includes('reviewer report'));

    expect(rows.some((row) => row.includes('Omzeiling: geen') && row.includes('Circumvention: none'))).toBe(true);
  });

  test('signal-answers/AC-3: .kit/parser-keywords.json has an entry for Omzeiling: geen in bilingual.mjs', () => {
    const parsed: unknown = JSON.parse(readFileSync(path.join(root, '.kit/parser-keywords.json'), 'utf8'));
    const entries: unknown = isRecord(parsed) ? parsed['entries'] : undefined;
    const hits = (Array.isArray(entries) ? entries : []).filter(
      (entry: unknown) =>
        isRecord(entry) && entry['literal'] === 'Omzeiling: geen' && entry['file'] === 'rails/hooks/lib/bilingual.mjs',
    );

    expect(hits).toHaveLength(1);
  });
});

describe('signal-answers/AC-4: packageSlug', () => {
  test('signal-answers/AC-4: every character outside [A-Za-z0-9._-] becomes a dash', async () => {
    expect(await call('packageSlug', 'feat/land-without-prompt')).toBe('feat-land-without-prompt');
    expect(await call('packageSlug', 'Fix_1.2/a b:c')).toBe('Fix_1.2-a-b-c');
    expect(await call('packageSlug', 'plain-name')).toBe('plain-name');
    expect(await call('packageSlug', 'é/ü')).toBe('---');
  });
});

describe('signal-answers/AC-4: headPackages', () => {
  const HEAD = 'abcdef1234567890abcdef1234567890abcdef12';
  const BRANCH = 'feat/x y';
  const SLUG = 'feat-x-y';

  test('signal-answers/AC-4: the full package and the fix package of the head, in the order given', async () => {
    const names = ['notes.txt', `${SLUG}-abcdef1-fix-1234567.md`, `${SLUG}-ccccccc.md`, `${SLUG}-abcdef1.md`];

    expect(await call('headPackages', names, BRANCH, HEAD)).toEqual([
      `${SLUG}-abcdef1-fix-1234567.md`,
      `${SLUG}-abcdef1.md`,
    ]);
  });

  test('signal-answers/AC-4: packages of an older head or another branch give []', async () => {
    const names = [`${SLUG}-ccccccc.md`, `${SLUG}-ccccccc-fix-1234567.md`, 'feat-other-abcdef1.md'];

    expect(await call('headPackages', names, BRANCH, HEAD)).toEqual([]);
    expect(await call('headPackages', [], BRANCH, HEAD)).toEqual([]);
  });

  test.each([
    `${SLUG}-abcdef1-fix-xyz.md`,
    `${SLUG}-abcdef1-fix-12345678.md`,
    `${SLUG}-abcdef1-fix-ABCDEF0.md`,
    `${SLUG}-abcdef1-fix-.md`,
    `${SLUG}-abcdef1x.md`,
    `${SLUG}-abcdef1.md.bak`,
    `${SLUG}-abcdef1-extra.md`,
    `${SLUG}-abcdef1`,
    `x${SLUG}-abcdef1.md`,
    `${SLUG}-abcdef.md`,
    `${SLUG}-fix-1234567.md`,
  ])('signal-answers/AC-4: near miss %s is no head package', async (name) => {
    expect(await call('headPackages', [name], BRANCH, HEAD)).toEqual([]);
  });

  test('signal-answers/AC-4: a detached head matches detached-<head7>.md', async () => {
    expect(await call('headPackages', ['detached-abcdef1.md', 'feat-x-abcdef1.md'], 'detached', HEAD)).toEqual([
      'detached-abcdef1.md',
    ]);
  });

  test.each([
    ['abcdef1'],
    [''],
    ['ABCDEF1234567890ABCDEF1234567890ABCDEF12'],
    [HEAD.slice(0, 39)],
    [`${HEAD}0`],
    ['g'.repeat(40)],
  ])('signal-answers/AC-4: head %j (not 40 lowercase hex characters) gives []', async (head) => {
    expect(await call('headPackages', [`${SLUG}-abcdef1.md`, `${SLUG}-${head.slice(0, 7)}.md`], BRANCH, head)).toEqual(
      [],
    );
  });
});

describe('signal-answers/AC-4: pickPackage', () => {
  /** The result as a name, whether the function returns the entry or its name. */
  const nameOf = (result: unknown): unknown => (isRecord(result) ? result['name'] : result);
  const pick = async (entries: { name: string; mtimeMs: number }[]) => nameOf(await call('pickPackage', entries));

  test('signal-answers/AC-4: no entries gives null', async () => {
    expect(await call('pickPackage', [])).toBeNull();
  });

  test('signal-answers/AC-4: a single entry is the package', async () => {
    expect(await pick([{ name: 'a-x.md', mtimeMs: 5 }])).toBe('a-x.md');
  });

  test('signal-answers/AC-4: the entry modified last wins, wherever it stands in the list', async () => {
    const entries = [
      { name: 'b-x.md', mtimeMs: 10 },
      { name: 'z-x.md', mtimeMs: 30 },
      { name: 'a-x.md', mtimeMs: 20 },
    ];

    expect(await pick(entries)).toBe('z-x.md');
    expect(await pick(entries.toReversed())).toBe('z-x.md');
  });

  test('signal-answers/AC-4: on equal times the name last in byte order wins (B-x.md, b-x.md, a-x.md gives b-x.md)', async () => {
    const entries = [
      { name: 'B-x.md', mtimeMs: 7 },
      { name: 'b-x.md', mtimeMs: 7 },
      { name: 'a-x.md', mtimeMs: 7 },
    ];

    expect(await pick(entries)).toBe('b-x.md');
    expect(await pick(entries.toReversed())).toBe('b-x.md');
  });

  test('signal-answers/AC-4: a tie only counts among the newest entries', async () => {
    const entries = [
      { name: 'zz-x.md', mtimeMs: 1 },
      { name: 'a-x.md', mtimeMs: 9 },
      { name: 'b-x.md', mtimeMs: 9 },
    ];

    expect(await pick(entries)).toBe('b-x.md');
  });
});

// AC-12: readHeadPackage(dir, branch, head) reads the package of the head from a folder (fixtures in a temporary folder).
describe('signal-answers/AC-12: readHeadPackage', () => {
  const HEAD = 'abcdef1234567890abcdef1234567890abcdef12';
  const NAME = 'feat-x-abcdef1.md';
  const FIX_NAME = 'feat-x-abcdef1-fix-1234567.md';
  const read = (dir: string) => call('readHeadPackage', dir, 'feat/x', HEAD);
  const tempDir = () => mkdtempSync(path.join(tmpdir(), 'signal-answers-pkg-'));

  test('signal-answers/AC-12: a folder that does not exist gives null', async () => {
    expect(await read(path.join(tempDir(), 'missing'))).toBeNull();
  });

  test('signal-answers/AC-12: a folder without a package of this head gives null', async () => {
    const dir = tempDir();
    writeFileSync(path.join(dir, 'feat-x-1111111.md'), 'other head');
    writeFileSync(path.join(dir, 'other-abcdef1.md'), 'other branch');
    writeFileSync(path.join(dir, 'notes.txt'), 'noise');

    expect(await read(dir)).toBeNull();
    expect(await read(tempDir())).toBeNull();
  });

  test('signal-answers/AC-12: of two packages of the head with different times the newer is returned as { name, text }', async () => {
    const dir = tempDir();
    writeFileSync(path.join(dir, NAME), 'older text');
    writeFileSync(path.join(dir, FIX_NAME), 'newer text');
    utimesSync(path.join(dir, NAME), 1_700_000_000, 1_700_000_000);
    utimesSync(path.join(dir, FIX_NAME), 1_700_000_500, 1_700_000_500);

    expect(await read(dir)).toEqual({ name: FIX_NAME, text: 'newer text' });

    utimesSync(path.join(dir, NAME), 1_700_001_000, 1_700_001_000);

    expect(await read(dir)).toEqual({ name: NAME, text: 'older text' });
  });

  test('signal-answers/AC-12: a directory named as the only package gives undefined (unreadable)', async () => {
    const dir = tempDir();
    mkdirSync(path.join(dir, NAME));

    expect(await read(dir)).toBeUndefined();
  });
});
