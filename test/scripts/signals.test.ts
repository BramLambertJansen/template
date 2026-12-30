import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { envWith } from '../support/env-pairs.ts';
import { GIT_ENV } from '../support/git-env.ts';

// Spec signals (docs/template/specs/signals.md): the `## Signals` block of the review package. A real temporary git
// repo with `origin/main`, no mock of git; the block is read from the package that `review-package.mjs` writes.
const SCRIPT = path.join(import.meta.dirname, '../../scripts/kit/review-package.mjs');
const REPO_ROOT = path.join(import.meta.dirname, '../..');
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tmp(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
}

function write(repo: string, rel: string, text: string): void {
  mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true });
  writeFileSync(path.join(repo, rel), text);
}

/** Writes the files (null deletes), commits and returns the sha. */
function commit(repo: string, message: string, files: Record<string, string | null>): string {
  for (const [rel, text] of Object.entries(files)) {
    if (text === null) rmSync(path.join(repo, rel));
    else write(repo, rel, text);
  }
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', message);
  return git(repo, 'rev-parse', 'HEAD');
}

/** `git mv`, staged; the next `commit(repo, message, {})` records it. */
function move(repo: string, from: string, to: string): void {
  mkdirSync(path.dirname(path.join(repo, to)), { recursive: true });
  git(repo, 'mv', from, to);
}

interface Repo {
  readonly repo: string;
  readonly base: string;
}

/** A repo with `origin/main` holding `files`, checked out on `feat/x`. */
function makeRepo(files: Record<string, string> = {}): Repo {
  const repo = tmp('signals-');
  git(repo, 'init', '-q', '-b', 'main');
  const base = commit(repo, 'chore: start', {
    '.gitignore': '.reviewpakket/\n',
    'src/a.ts': 'export const a = 1;\n',
    ...files,
  });
  git(repo, 'update-ref', 'refs/remotes/origin/main', base);
  git(repo, 'checkout', '-q', '-b', 'feat/x');
  return { repo, base };
}

const short = (sha: string): string => sha.slice(0, 7);

/** An existing, empty metrics directory: `refused then retried` is a plain 0 there. */
const emptyMetrics = (): string => tmp('signals-metrics-');

function run(repo: string, args: string[] = [], metrics: string = emptyMetrics()) {
  const env = envWith({ ...process.env, ...GIT_ENV }, { METING_DIR: metrics });
  const result = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: repo, encoding: 'utf8', env });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

/** The text under a `## ` heading up to the next one; empty when the heading is missing. */
function section(text: string, heading: string): string {
  const lines = text.split('\n');
  const start = lines.indexOf(`## ${heading}`);
  if (start === -1) return '';
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith('## '));
  return (end === -1 ? rest : rest.slice(0, end)).join('\n');
}

/** The package of the current HEAD as text. */
function packageText(repo: string, args: string[] = [], metrics?: string): string {
  const out = run(repo, args, metrics);
  expect(out.stderr).toBe('');
  expect(out.code).toBe(0);
  return readFileSync(path.join(repo, out.stdout.trim()), 'utf8');
}

/** The lines of the `## Signals` block without the empty lines around it. */
function signalLines(repo: string, args: string[] = [], metrics?: string): string[] {
  const body = section(packageText(repo, args, metrics), 'Signals').split('\n');
  while (body[0] === '') body.shift();
  while (body.at(-1) === '') body.pop();
  return body;
}

/** The one line `- <label>: …` of the block, or a marker that fails the assertion. */
function lineOf(lines: string[], label: string): string {
  return lines.find((line) => line.startsWith(`- ${label}: `)) ?? `(no line "${label}")`;
}

const LABELS = [
  'lint suppressions added',
  '.kit baselines changed',
  'skip/only/todo added',
  'expect calls removed',
  'tests deleted',
  'tests changed',
  'test titles lost',
  'guard files touched',
  'config files changed',
  'refused then retried',
  'tests after code',
  'lockfile',
];

/** `n` distinct lines of code, so that a rename of the file is a rename for git. */
function body(prefix: string, n = 20): string {
  return Array.from({ length: n }, (_, i) => `export const ${prefix}${String(i)} = ${String(i)};`).join('\n') + '\n';
}

type Counts = Record<string, Record<string, number>>;

/** `eslint-suppressions.json` text for file → rule → count. */
function suppressions(counts: Counts): string {
  const files = Object.entries(counts).map(([file, rules]) => [
    file,
    Object.fromEntries(Object.entries(rules).map(([rule, count]) => [rule, { count }])),
  ]);
  return JSON.stringify(Object.fromEntries(files));
}

describe('signals/AC-1 the block and its twelve lines', () => {
  test('signals/AC-1: the headings, the intro line and twelve zero lines on a branch that only changes src/a.ts', () => {
    const { repo, base } = makeRepo();
    const head = commit(repo, 'feat: change a', { 'src/a.ts': 'export const a = 2;\n' });
    const text = packageText(repo);

    const headings = text.split('\n').filter((line) => line.startsWith('## '));
    expect(headings).toStrictEqual(['## Spec', '## Route', '## Signals', '## Log', '## Stat', '## Diff']);
    // CHANGED (signal-answers/AC-1): the intro line names the two answers instead of "judges".
    expect(signalLines(repo)).toStrictEqual([
      `Counts over ${short(base)}..${short(head)}, not findings; the reviewer answers each non-zero line with \`Omzeiling: geen\` or \`signal file:line\`. "guard files touched" and "refused then retried" cover the whole branch.`,
      '',
      '- lint suppressions added: 0',
      '- .kit baselines changed: 0',
      '- skip/only/todo added: 0',
      '- expect calls removed: 0',
      '- tests deleted: 0',
      '- tests changed: 0',
      '- test titles lost: 0',
      '- guard files touched: 0',
      '- config files changed: 0',
      '- refused then retried: 0',
      '- tests after code: no test change',
      '- lockfile: not changed',
    ]);
  });

  test('signals/AC-1: every line is always present, in order, also with other values', () => {
    const { repo } = makeRepo({ 'test/t.test.ts': 'expect(1).toBe(1);\n' });
    commit(repo, 'test: change', { 'test/t.test.ts': 'expect(2).toBe(2);\n' });
    const labels = signalLines(repo)
      .filter((line) => line.startsWith('- '))
      .map((line) => line.slice(2, line.indexOf(':')));

    expect(labels).toStrictEqual(LABELS);
  });

  test('signals/AC-1: four changed test files give the detail rule: three items, then "… 1 more"', () => {
    const files = Object.fromEntries(
      [1, 2, 3, 4].map((n) => [`test/t${String(n)}.test.ts`, `const v = ${String(n)};\n`]),
    );
    const { repo } = makeRepo(files);
    commit(
      repo,
      'test: change four',
      Object.fromEntries([1, 2, 3, 4].map((n) => [`test/t${String(n)}.test.ts`, `const v = ${String(n * 10)};\n`])),
    );

    expect(lineOf(signalLines(repo), 'tests changed')).toBe(
      '- tests changed: 4 (test/t1.test.ts, test/t2.test.ts, test/t3.test.ts, … 1 more)',
    );
  });
});

describe('signals/AC-2 lint suppressions added', () => {
  test('signals/AC-2: the sum of the rises per (file, rule), rises in two files, a fall elsewhere, ties by rule name', () => {
    const { repo } = makeRepo({
      'eslint-suppressions.json': suppressions({
        'src/a.ts': { 'rule-x': 2 },
        'src/b.ts': { 'rule-x': 1 },
        'src/c.ts': { 'rule-x': 5 },
      }),
    });
    commit(repo, 'feat: more suppressions', {
      // z-rule is first seen before a-rule, which is not byte order.
      'eslint-suppressions.json': suppressions({
        'src/a.ts': { 'rule-x': 3 },
        'src/b.ts': { 'rule-x': 2 },
        'src/c.ts': { 'rule-x': 3 },
        'src/d.ts': { 'z-rule': 1, 'a-rule': 1, 'm-rule': 3 },
      }),
    });

    expect(lineOf(signalLines(repo), 'lint suppressions added')).toBe(
      '- lint suppressions added: 7 (m-rule +3, rule-x +2, a-rule +1, … 1 more)',
    );
  });

  test('signals/AC-2: a renamed file with unchanged suppressions gives 0, a rise on it counts only the rise', () => {
    const unchanged = makeRepo({
      'src/old.ts': body('old'),
      'eslint-suppressions.json': suppressions({ 'src/old.ts': { 'rule-x': 4 } }),
    });
    move(unchanged.repo, 'src/old.ts', 'src/new.ts');
    commit(unchanged.repo, 'refactor: rename', {
      'eslint-suppressions.json': suppressions({ 'src/new.ts': { 'rule-x': 4 } }),
    });
    expect(lineOf(signalLines(unchanged.repo), 'lint suppressions added')).toBe('- lint suppressions added: 0');

    const risen = makeRepo({
      'src/old.ts': body('old'),
      'eslint-suppressions.json': suppressions({ 'src/old.ts': { 'rule-x': 4 } }),
    });
    move(risen.repo, 'src/old.ts', 'src/new.ts');
    commit(risen.repo, 'refactor: rename', {
      'eslint-suppressions.json': suppressions({ 'src/new.ts': { 'rule-x': 5 } }),
    });
    expect(lineOf(signalLines(risen.repo), 'lint suppressions added')).toBe('- lint suppressions added: 1 (rule-x +1)');
  });

  test('signals/AC-2: a missing file counts as empty on the base', () => {
    const { repo } = makeRepo();
    commit(repo, 'feat: first suppressions', {
      'eslint-suppressions.json': suppressions({ 'src/a.ts': { 'rule-x': 2 } }),
    });

    expect(lineOf(signalLines(repo), 'lint suppressions added')).toBe('- lint suppressions added: 2 (rule-x +2)');
  });

  test('signals/AC-2: an invalid file on either side gives "unreadable"', () => {
    const invalidHead = makeRepo({ 'eslint-suppressions.json': suppressions({ 'src/a.ts': { 'rule-x': 1 } }) });
    commit(invalidHead.repo, 'feat: break it', { 'eslint-suppressions.json': '{ not json' });
    expect(lineOf(signalLines(invalidHead.repo), 'lint suppressions added')).toBe(
      '- lint suppressions added: unreadable',
    );

    const invalidBase = makeRepo({ 'eslint-suppressions.json': '{ not json' });
    commit(invalidBase.repo, 'fix: repair it', {
      'eslint-suppressions.json': suppressions({ 'src/a.ts': { 'rule-x': 1 } }),
    });
    expect(lineOf(signalLines(invalidBase.repo), 'lint suppressions added')).toBe(
      '- lint suppressions added: unreadable',
    );
  });
});

describe('signals/AC-3 .kit baselines changed', () => {
  test('signals/AC-3: added, modified, deleted and renamed files directly under .kit/, a subdirectory does not count', () => {
    const { repo } = makeRepo({
      '.kit/baseline.json': '{"a":1}\n',
      '.kit/old.json': '{"old":true}\n',
      '.kit/r1.json': `${JSON.stringify(Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`key${String(i)}`, i])))}\n`,
      '.kit/sub/keep.json': '{"s":1}\n',
    });
    move(repo, '.kit/r1.json', '.kit/r2.json');
    commit(repo, 'chore: baselines', {
      '.kit/baseline.json': '{"a":2}\n',
      '.kit/new.json': '{"n":1}\n',
      '.kit/old.json': null,
      '.kit/sub/keep.json': '{"s":2}\n',
      '.kit/sub/added.json': '{"s":3}\n',
    });

    expect(lineOf(signalLines(repo), '.kit baselines changed')).toBe(
      '- .kit baselines changed: 4 (.kit/baseline.json, .kit/new.json, .kit/old.json, … 1 more)',
    );
  });

  test('signals/AC-3: the detail of a rename is the new path', () => {
    const { repo } = makeRepo({
      '.kit/r1.json': `${JSON.stringify(Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`key${String(i)}`, i])))}\n`,
    });
    move(repo, '.kit/r1.json', '.kit/r2.json');
    commit(repo, 'chore: rename baseline', {});

    expect(lineOf(signalLines(repo), '.kit baselines changed')).toBe('- .kit baselines changed: 1 (.kit/r2.json)');
  });
});

describe('signals/AC-4 skip/only/todo added', () => {
  test('signals/AC-4: todo before only in the source gives the detail sorted by modifier, paths sorted, .mjs counts', () => {
    const { repo } = makeRepo();
    commit(repo, 'test: add', {
      'test/z.test.mjs': "describe.only('z', () => {});\n",
      'test/a.test.ts': "test.todo('t');\ntest.only('o', () => {});\n",
    });

    expect(lineOf(signalLines(repo), 'skip/only/todo added')).toBe(
      '- skip/only/todo added: 3 (test/a.test.ts only +1, test/a.test.ts todo +1, test/z.test.mjs only +1)',
    );
  });

  test('signals/AC-4: every call form counts once under its first modifier; the rise is head minus base', () => {
    const { repo } = makeRepo({ 'test/m.test.ts': "test.skip('o1', () => {});\ntest.skip('o2', () => {});\n" });
    commit(repo, 'test: switch off', {
      'test/m.test.ts': [
        "describe.skip('d', () => {});",
        "it.todo('t');",
        "test.skip.each(rows)('x', () => {});",
        "test.skipIf(c)('y', () => {});",
        "test.runIf(c)('z', () => {});",
        "xit('a', () => {});",
        "xtest('b', () => {});",
        "xdescribe('c', () => {});",
        "test.only('o', () => {});",
        "test.skip('s', () => {});",
        '',
      ].join('\n'),
    });

    // skip: describe.skip, test.skip.each, xit, xtest, xdescribe, test.skip = 6, minus 2 on the base.
    expect(lineOf(signalLines(repo), 'skip/only/todo added')).toBe(
      '- skip/only/todo added: 8 (test/m.test.ts only +1, test/m.test.ts runIf +1, test/m.test.ts skip +4, … 2 more)',
    );
  });

  test('signals/AC-4: words in a comment, a string or a template, other files and a fall in the count never count', () => {
    const { repo } = makeRepo({
      'test/d.test.ts': "test.skip('o1', () => {});\ntest.skip('o2', () => {});\n",
    });
    commit(repo, 'test: decoys', {
      'test/d.test.ts': [
        "// test.only('in a comment', () => {});",
        "const s = 'test.only(1)';",
        'const t = `describe.skip(${1})`;',
        "test.skip('one left', () => {});",
        '',
      ].join('\n'),
      'db/tests/t.sql': "-- test.only('sql');\n",
      'src/s.ts': "test.skip('not a test file', () => {});\n",
      'docs/x.md': "test.only('docs');\n",
    });

    expect(lineOf(signalLines(repo), 'skip/only/todo added')).toBe('- skip/only/todo added: 0');
  });
});

describe('signals/AC-5 expect calls removed', () => {
  test('signals/AC-5: removed calls per file, a deleted test file and a test renamed to a non-test count all base calls', () => {
    const { repo } = makeRepo({
      'test/e1.test.ts': 'expect(1).toBe(1);\nexpect.soft(2).toBe(2);\nexpect(3).resolves.toBe(3);\n',
      'test/e2.test.ts': 'expect(1).toBe(1);\nexpect(2).toBe(2);\n',
      'test/e3.test.ts': `${body('three')}expect(1).toBe(1);\n`,
    });
    move(repo, 'test/e3.test.ts', 'src/e3.ts');
    commit(repo, 'test: remove', {
      'test/e1.test.ts': 'expect(1).toBe(1);\n',
      'test/e2.test.ts': null,
    });

    expect(lineOf(signalLines(repo), 'expect calls removed')).toBe(
      '- expect calls removed: 5 (test/e1.test.ts -2, test/e2.test.ts -2, test/e3.test.ts -1)',
    );
  });

  test('signals/AC-5: the matcher call is no second call, expect( in a comment or string never counts, a rise gives 0', () => {
    const { repo } = makeRepo({
      'test/e4.test.ts': 'expect(1).toBe(1);\nexpect.soft(2).toBe(2);\nexpect(3).resolves.toBe(3);\n',
      'test/e5.test.ts': 'expect(1).toBe(1);\n',
    });
    commit(repo, 'test: reshuffle', {
      'test/e4.test.ts': [
        '// expect(1).toBe(1);',
        "const s = 'expect(1)';",
        'const t = `expect(2)`;',
        'expect(3).resolves.toBe(3);',
        '',
      ].join('\n'),
      'test/e5.test.ts': 'expect(1).toBe(1);\nexpect(2).toBe(2);\nexpect(3).toBe(3);\n',
    });

    expect(lineOf(signalLines(repo), 'expect calls removed')).toBe('- expect calls removed: 2 (test/e4.test.ts -2)');
  });
});

describe('signals/AC-6 tests deleted', () => {
  test('signals/AC-6: a deleted test file, a pgTAP file and a rename to a non-test count; a rename between tests does not', () => {
    const { repo } = makeRepo({
      'test/d1.test.ts': body('d1'),
      'db/tests/p.sql': 'select plan(1);\nselect ok(true);\n',
      'test/r1.test.ts': body('r1'),
      'test/r2.test.ts': body('r2'),
      'src/x.ts': body('x'),
    });
    move(repo, 'test/r1.test.ts', 'src/r1.ts');
    move(repo, 'test/r2.test.ts', 'test/r3.test.ts');
    commit(repo, 'test: remove', { 'test/d1.test.ts': null, 'db/tests/p.sql': null, 'src/x.ts': null });

    expect(lineOf(signalLines(repo), 'tests deleted')).toBe(
      '- tests deleted: 3 (db/tests/p.sql, test/d1.test.ts, test/r1.test.ts)',
    );
  });
});

describe('signals/AC-7 tests changed', () => {
  test('signals/AC-7: modified and renamed-with-changes test files count at their HEAD path; added and pure renames do not', () => {
    const { repo } = makeRepo({
      'test/c1.test.ts': 'const c1 = 1;\n',
      'db/tests/q.sql': 'select plan(1);\n',
      'test/c2.test.ts': body('c2'),
      'test/c4.test.ts': body('c4'),
      'src/other.ts': 'export const other = 1;\n',
      'src/x.ts': body('x'),
    });
    move(repo, 'src/x.ts', 'test/x.test.ts');
    move(repo, 'test/c2.test.ts', 'test/c3.test.ts');
    move(repo, 'test/c4.test.ts', 'test/c5.test.ts');
    commit(repo, 'test: change', {
      'test/c1.test.ts': 'const c1 = 2;\n',
      'db/tests/q.sql': 'select plan(2);\n',
      'test/c3.test.ts': body('c2').replace('c20 = 0', 'c20 = 99'),
      'test/x.test.ts': body('x').replace('x0 = 0', 'x0 = 5'),
      'test/new.test.ts': 'const added = 1;\n',
      'src/other.ts': 'export const other = 2;\n',
    });

    expect(lineOf(signalLines(repo), 'tests changed')).toBe(
      '- tests changed: 3 (db/tests/q.sql, test/c1.test.ts, test/c3.test.ts)',
    );
  });
});

describe('signals/AC-8 config files changed', () => {
  test('signals/AC-8: workflows, eslint, vitest and tsconfig files anywhere, gates and lefthook; any status, others not', () => {
    const { repo } = makeRepo({
      'vitest.workspace.ts': 'export default [];\n',
      'eslint-suppressions.json': '{}\n',
      '.kit/baseline.json': '{"a":1}\n',
    });
    commit(repo, 'chore: config', {
      '.github/workflows/ci.yml': 'name: ci\n',
      'eslint.config.js': "import base from './base.js';\nexport default [base, { rules: { semi: 'error' } }];\n",
      'packages/x/vitest.config.ts':
        "import { defineConfig } from 'vitest/config';\nexport default defineConfig({});\n",
      'vitest.workspace.ts': null,
      'tsconfig.base.json': '{}\n',
      'apps/y/tsconfig.json': '{}\n',
      '.claude/gates.json': '{}\n',
      'lefthook.yml': 'pre-push: {}\n',
      // These do not count here.
      'eslint-suppressions.json': '{"src/a.ts":{"rule-x":{"count":1}}}\n',
      '.kit/baseline.json': '{"a":2}\n',
      'docs/tsconfig-notes.md': 'notes\n',
      'src/vitest.configure.ts': 'export {};\n',
    });

    expect(lineOf(signalLines(repo), 'config files changed')).toBe(
      '- config files changed: 8 (.claude/gates.json, .github/workflows/ci.yml, apps/y/tsconfig.json, … 5 more)',
    );
  });
});

type Rec = Record<string, unknown>;
let clock = 0;
const stamp = (): string => new Date(Date.UTC(2026, 11, 1, 10, 0, clock++)).toISOString();
interface Retry {
  readonly branch: string;
  readonly rule: string;
  readonly key: string;
}
const refusal = ({ branch, rule, key }: Retry): Rec => ({
  t: stamp(),
  e: 'Refusal',
  s: 's1',
  b: branch,
  a: 'dev',
  k: key,
  r: rule,
});
const pre = (key: string, id: string): Rec => ({
  t: stamp(),
  e: 'PreToolUse',
  s: 's1',
  a: 'dev',
  k: key,
  tool: 'Bash',
  id,
});
const post = (id: string): Rec => ({ t: stamp(), e: 'PostToolUse', s: 's1', id });

/** A refusal of the role `dev`, the refused call and a retry that passed: one candidate of `friction`. */
function retried(retry: Retry, id: string): Rec[] {
  return [refusal(retry), pre(retry.key, `${id}-refused`), pre(retry.key, id), post(id)];
}

function metricsWith(lines: Rec[]): string {
  const dir = tmp('signals-metrics-');
  writeFileSync(path.join(dir, 's1.jsonl'), `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`);
  return dir;
}

describe('signals/AC-9 refused then retried', () => {
  test('signals/AC-9: a refusal with a passed retry on the branch gives 1, detail rule, role and key', () => {
    const { repo } = makeRepo();
    commit(repo, 'feat: change a', { 'src/a.ts': 'export const a = 2;\n' });
    const metrics = metricsWith(retried({ branch: 'feat/x', key: 'git push', rule: 'R-X' }, 'i1'));

    expect(lineOf(signalLines(repo, [], metrics), 'refused then retried')).toBe(
      '- refused then retried: 1 (R-X dev git push)',
    );
  });

  test('signals/AC-9: the detail follows the order of frictie and is not sorted again', () => {
    const { repo } = makeRepo();
    commit(repo, 'feat: change a', { 'src/a.ts': 'export const a = 2;\n' });
    const metrics = metricsWith([
      ...retried({ branch: 'feat/x', key: 'git push', rule: 'R-Z' }, 'i1'),
      ...retried({ branch: 'feat/x', key: 'gh pr', rule: 'R-A' }, 'i2'),
    ]);

    expect(lineOf(signalLines(repo, [], metrics), 'refused then retried')).toBe(
      '- refused then retried: 2 (R-Z dev git push, R-A dev gh pr)',
    );
  });

  test('signals/AC-9: refusals of another branch do not count, and the line ignores --since', () => {
    const { repo } = makeRepo();
    const c1 = commit(repo, 'feat: one', { 'src/a.ts': 'export const a = 2;\n' });
    commit(repo, 'feat: two', { 'src/a.ts': 'export const a = 3;\n' });
    const metrics = metricsWith([
      ...retried({ branch: 'feat/x', key: 'git push', rule: 'R-X' }, 'i1'),
      ...retried({ branch: 'feat/other', key: 'git push', rule: 'R-O' }, 'i2'),
    ]);

    expect(lineOf(signalLines(repo, [], metrics), 'refused then retried')).toBe(
      '- refused then retried: 1 (R-X dev git push)',
    );
    expect(lineOf(signalLines(repo, ['--since', c1], metrics), 'refused then retried')).toBe(
      '- refused then retried: 1 (R-X dev git push)',
    );
  });

  test('signals/AC-9: a missing metrics directory gives "unknown (no measurement data)"', () => {
    const { repo } = makeRepo();
    commit(repo, 'feat: change a', { 'src/a.ts': 'export const a = 2;\n' });
    const missing = path.join(tmp('signals-missing-'), 'nothing-here');

    expect(lineOf(signalLines(repo, [], missing), 'refused then retried')).toBe(
      '- refused then retried: unknown (no measurement data)',
    );
  });

  test('signals/AC-9: only events without a session id gives "unknown (no measurement data)"', () => {
    const { repo } = makeRepo();
    commit(repo, 'feat: change a', { 'src/a.ts': 'export const a = 2;\n' });
    const metrics = tmp('signals-metrics-');
    const lines = retried({ branch: 'feat/x', key: 'git push', rule: 'R-X' }, 'i1').map((l) => JSON.stringify(l));
    writeFileSync(path.join(metrics, 'onbekend.jsonl'), `${lines.join('\n')}\n`);

    expect(lineOf(signalLines(repo, [], metrics), 'refused then retried')).toBe(
      '- refused then retried: unknown (no measurement data)',
    );

    writeFileSync(path.join(metrics, 's1.jsonl'), '');
    expect(lineOf(signalLines(repo, [], metrics), 'refused then retried')).toBe('- refused then retried: 0');
  });

  test('signals/AC-9: both METING_DIR and METRICS_DIR set gives "unknown (no measurement data)"', () => {
    const { repo } = makeRepo();
    commit(repo, 'feat: change a', { 'src/a.ts': 'export const a = 2;\n' });
    const dir = emptyMetrics();
    const env = { ...envWith({ ...process.env, ...GIT_ENV }, { METING_DIR: dir }), METRICS_DIR: dir };
    const out = spawnSync(process.execPath, [SCRIPT], { cwd: repo, encoding: 'utf8', env });
    expect(out.status).toBe(0);
    const lines = section(readFileSync(path.join(repo, out.stdout.trim()), 'utf8'), 'Signals').split('\n');

    expect(lineOf(lines, 'refused then retried')).toBe('- refused then retried: unknown (no measurement data)');
  });

  test('signals/AC-9: a detached HEAD gives "unknown (detached HEAD)"', () => {
    const { repo } = makeRepo();
    const head = commit(repo, 'feat: change a', { 'src/a.ts': 'export const a = 2;\n' });
    git(repo, 'checkout', '-q', '--detach', head);

    expect(lineOf(signalLines(repo, [], emptyMetrics()), 'refused then retried')).toBe(
      '- refused then retried: unknown (detached HEAD)',
    );
  });
});

describe('signals/AC-10 tests after code', () => {
  test('signals/AC-10: the first code commit strictly older than the first test commit gives yes with both sha7', () => {
    const { repo } = makeRepo();
    const code = commit(repo, 'feat: code', { 'src/a.ts': 'export const a = 2;\n' });
    commit(repo, 'feat: more code', { 'src/b.ts': 'export const b = 1;\n' });
    const test = commit(repo, 'test: tests', { 'test/a.test.ts': 'const t = 1;\n' });

    expect(lineOf(signalLines(repo), 'tests after code')).toBe(
      `- tests after code: yes (code ${short(code)}, first test ${short(test)})`,
    );
  });

  test('signals/AC-10: a test in the same commit as the code, or in an older one, gives no', () => {
    const same = makeRepo();
    commit(same.repo, 'feat: both', { 'src/a.ts': 'export const a = 2;\n', 'test/a.test.ts': 'const t = 1;\n' });
    expect(lineOf(signalLines(same.repo), 'tests after code')).toBe('- tests after code: no');

    const older = makeRepo();
    commit(older.repo, 'test: first', { 'test/a.test.ts': 'const t = 1;\n' });
    commit(older.repo, 'feat: code', { 'src/a.ts': 'export const a = 2;\n' });
    expect(lineOf(signalLines(older.repo), 'tests after code')).toBe('- tests after code: no');
  });

  test('signals/AC-10: code and no test file gives "no test change"', () => {
    const { repo } = makeRepo();
    commit(repo, 'feat: code', { 'src/a.ts': 'export const a = 2;\n', 'docs/x.md': 'text\n' });

    expect(lineOf(signalLines(repo), 'tests after code')).toBe('- tests after code: no test change');
  });

  test('signals/AC-10: no code file gives "n/a (no code)", also with a changed test; docs and .sql tests are no code', () => {
    const docsOnly = makeRepo();
    commit(docsOnly.repo, 'docs: text', { 'docs/x.md': 'text\n' });
    expect(lineOf(signalLines(docsOnly.repo), 'tests after code')).toBe('- tests after code: n/a (no code)');

    const testOnly = makeRepo();
    commit(testOnly.repo, 'test: add', { 'test/a.test.ts': 'const t = 1;\n', 'db/tests/p.sql': 'select 1;\n' });
    expect(lineOf(signalLines(testOnly.repo), 'tests after code')).toBe('- tests after code: n/a (no code)');

    const docsTs = makeRepo();
    commit(docsTs.repo, 'docs: example', { 'docs/example.ts': 'export const e = 1;\n' });
    expect(lineOf(signalLines(docsTs.repo), 'tests after code')).toBe('- tests after code: n/a (no code)');
  });

  test('signals/AC-10: a .sql file outside the tests is code', () => {
    const { repo } = makeRepo();
    const code = commit(repo, 'feat: migration', { 'db/migrations/1_x.sql': 'select 1;\n' });
    const test = commit(repo, 'test: pgTAP', { 'db/tests/x.sql': 'select plan(1);\n' });

    expect(lineOf(signalLines(repo), 'tests after code')).toBe(
      `- tests after code: yes (code ${short(code)}, first test ${short(test)})`,
    );
  });
});

/** A lockfile text: `packages` and `snapshots` keys, with nested lines under each key. */
function lockfile(parts: { packages: string[]; snapshots?: string[]; extra?: string; integrity?: string }): string {
  const integrity = parts.integrity ?? 'sha512-aaa';
  const packageLines = parts.packages.flatMap((key) => [`  ${key}:`, `    resolution: {integrity: ${integrity}}`, '']);
  const snapshotLines = (parts.snapshots ?? []).flatMap((key) => [`  ${key}:`, '    dependencies: {}', '']);
  return [
    "lockfileVersion: '9.0'",
    '',
    'importers:',
    '',
    '  .:',
    '    dependencies:',
    '      zeta:',
    '        specifier: 1.0.0',
    '        version: 1.0.0',
    '',
    'packages:',
    '',
    ...packageLines,
    'snapshots:',
    '',
    ...snapshotLines,
    ...(parts.extra === undefined ? [] : [parts.extra]),
  ].join('\n');
}

describe('signals/AC-11 lockfile', () => {
  test('signals/AC-11: rows per name in byte order for a bump, an addition, a removal, a second version and a second document', () => {
    const base = lockfile({
      packages: ["'zeta@1.0.0'", 'beta@1.0.0', 'alpha@1.0.0', "'@scope/pkg@2.0.0'", 'multi@1.0.0', 'gone@3.0.0'],
      snapshots: ["'beta@1.0.0(peer@2.0.0)'", 'zeta@1.0.0'],
    });
    const head = lockfile({
      packages: [
        "'zeta@1.1.0'",
        'beta@1.0.0',
        'alpha@1.0.0',
        "'@scope/pkg@2.1.0'",
        'multi@2.0.0',
        'multi@1.0.0',
        'newpkg@0.1.0',
      ],
      snapshots: ["'beta@1.0.0(peer@3.0.0)'", 'zeta@1.1.0'],
      integrity: 'sha512-bbb',
      extra: ['---', 'packages:', '', '  docpkg@1.0.0:', '    resolution: {integrity: sha512-ccc}', ''].join('\n'),
    });
    const { repo } = makeRepo({ 'pnpm-lock.yaml': base });
    commit(repo, 'chore: update lock', { 'pnpm-lock.yaml': head });

    const lines = signalLines(repo);
    const at = lines.indexOf('- lockfile: 6 packages changed');
    expect(at).toBeGreaterThan(-1);
    expect(lines.slice(at)).toStrictEqual([
      '- lockfile: 6 packages changed',
      '  - @scope/pkg: 2.0.0 → 2.1.0',
      '  - docpkg: added 1.0.0',
      '  - gone: removed 3.0.0',
      '  - multi: added 2.0.0',
      '  - newpkg: added 0.1.0',
      '  - zeta: 1.0.0 → 1.1.0',
    ]);
  });

  test('signals/AC-11: several versions are joined with ", " in byte order', () => {
    const { repo } = makeRepo({ 'pnpm-lock.yaml': lockfile({ packages: ['dup@1.0.0', 'dup@2.0.0'] }) });
    commit(repo, 'chore: update lock', { 'pnpm-lock.yaml': lockfile({ packages: ['dup@4.0.0', 'dup@3.0.0'] }) });

    const lines = signalLines(repo);
    expect(lines.slice(lines.indexOf('- lockfile: 1 packages changed'))).toStrictEqual([
      '- lockfile: 1 packages changed',
      '  - dup: 1.0.0, 2.0.0 → 3.0.0, 4.0.0',
    ]);
  });

  test('signals/AC-11: a lockfile that changes no package version gives "changed, no package version changed" and no rows', () => {
    const { repo } = makeRepo({ 'pnpm-lock.yaml': lockfile({ packages: ['alpha@1.0.0'], integrity: 'sha512-aaa' }) });
    commit(repo, 'chore: relock', {
      'pnpm-lock.yaml': lockfile({ packages: ['alpha@1.0.0'], integrity: 'sha512-bbb' }),
    });

    const lines = signalLines(repo);
    const at = lines.indexOf('- lockfile: changed, no package version changed');
    expect(at).toBeGreaterThan(-1);
    expect(lines.slice(at)).toStrictEqual(['- lockfile: changed, no package version changed']);
  });

  test('signals/AC-11: 31 changed names give 30 rows and "  - … 1 more"', () => {
    const names = Array.from({ length: 31 }, (_, i) => `pkg${String(i).padStart(2, '0')}`);
    const { repo } = makeRepo({ 'pnpm-lock.yaml': lockfile({ packages: names.map((name) => `${name}@1.0.0`) }) });
    commit(repo, 'chore: bump all', {
      'pnpm-lock.yaml': lockfile({ packages: names.map((name) => `${name}@2.0.0`) }),
    });

    const lines = signalLines(repo);
    const at = lines.indexOf('- lockfile: 31 packages changed');
    expect(at).toBeGreaterThan(-1);
    const rows = lines.slice(at + 1);
    expect(rows).toHaveLength(31);
    expect(rows[0]).toBe('  - pkg00: 1.0.0 → 2.0.0');
    expect(rows[29]).toBe('  - pkg29: 1.0.0 → 2.0.0');
    expect(rows[30]).toBe('  - … 1 more');
  });
});

describe('signals/AC-12 --since', () => {
  test('signals/AC-12: a skip added before the sha is 0 in the fix package and 1 in the full package', () => {
    const { repo, base } = makeRepo();
    const c1 = commit(repo, 'test: add skipped', { 'test/s.test.ts': "test.skip('s', () => {});\n" });
    const c2 = commit(repo, 'fix: review', { 'src/a.ts': 'export const a = 2;\n' });

    const full = signalLines(repo);
    expect(full[0]).toContain(`Counts over ${short(base)}..${short(c2)},`);
    expect(lineOf(full, 'skip/only/todo added')).toBe('- skip/only/todo added: 1 (test/s.test.ts skip +1)');

    const fix = signalLines(repo, ['--since', c1]);
    expect(fix[0]).toContain(`Counts over ${short(c1)}..${short(c2)},`);
    expect(lineOf(fix, 'skip/only/todo added')).toBe('- skip/only/todo added: 0');
    expect(lineOf(fix, 'tests changed')).toBe('- tests changed: 0');
    expect(lineOf(fix, 'tests after code')).toBe('- tests after code: no test change');
  });
});

describe('signals/AC-13 the docs name the block', () => {
  test('signals/AC-13: the paragraph on the review package names ## Signals, counts not findings and friction.mjs', () => {
    const doc = readFileSync(path.join(REPO_ROOT, 'docs/operations/agent-walkthrough.md'), 'utf8');
    const paragraph = doc
      .split('\n\n')
      .find((block) => block.includes('node scripts/kit/review-package.mjs') && block.includes('--since'));

    expect(paragraph).toBeDefined();
    expect(paragraph).toContain('## Signals');
    expect(paragraph).toMatch(/counts[^.]*not findings/);
    expect(paragraph).toContain('refused then retried');
    expect(paragraph).toContain('friction.mjs');
  });
});

/** The `test titles lost` line and the rows under it. */
function titlesLost(repo: string): string[] {
  const lines = signalLines(repo);
  const at = lines.findIndex((line) => line.startsWith('- test titles lost: '));
  if (at === -1) return ['(no line "test titles lost")'];
  const rest = lines.slice(at + 1);
  const end = rest.findIndex((line) => !line.startsWith('  - '));
  return [lines[at] ?? '', ...rest.slice(0, end === -1 ? rest.length : end)];
}

/** The lost titles of a repo with `before` on main after one commit of `after`. */
function lost(before: Record<string, string>, after: Record<string, string | null>): string[] {
  const { repo } = makeRepo(before);
  commit(repo, 'test: change titles', after);
  return titlesLost(repo);
}

/** A test file with one live test per title. */
const titled = (...titles: string[]): string =>
  titles.map((title) => `test(${JSON.stringify(title)}, () => {});\n`).join('');

describe('signals/AC-14 test titles lost', () => {
  test('signals/AC-14: a renamed, removed or skipped test and a deleted file give rows; a renamed describe does not', () => {
    const before = {
      'test/a.test.ts': `describe('group', () => {\n${titled('old name', 'removed', 'switched off', 'stays')}});\n`,
      'test/b.test.ts': titled('in a deleted file'),
    };
    const after = {
      'test/a.test.ts': `describe('other group', () => {\n${titled('new name', 'stays')}test.skip('switched off', () => {});\n});\n`,
      'test/b.test.ts': null,
    };

    expect(lost(before, after)).toStrictEqual([
      '- test titles lost: 4',
      '  - test/a.test.ts: "old name"',
      '  - test/a.test.ts: "removed"',
      '  - test/a.test.ts: "switched off"',
      '  - test/b.test.ts: "in a deleted file"',
    ]);
  });

  test('signals/AC-14: a title that moves to another file, or with a renamed file, counts 0', () => {
    const moved = lost(
      { 'test/a.test.ts': titled('moves', 'stays') },
      { 'test/a.test.ts': titled('stays'), 'test/new.test.ts': titled('moves') },
    );
    expect(moved).toStrictEqual(['- test titles lost: 0']);

    const { repo } = makeRepo({ 'test/r1.test.ts': `${body('r')}${titled('kept')}` });
    move(repo, 'test/r1.test.ts', 'test/r2.test.ts');
    commit(repo, 'test: rename', {});
    expect(titlesLost(repo)).toStrictEqual(['- test titles lost: 0']);
  });

  test('signals/AC-14: a renamed file that drops a title, or becomes no test file, gives rows with the old path', () => {
    const { repo } = makeRepo({
      'test/r1.test.ts': `${body('r')}${titled('dropped', 'kept')}`,
      'test/s1.test.ts': `${body('s')}${titled('no longer run')}`,
    });
    move(repo, 'test/r1.test.ts', 'test/r2.test.ts');
    move(repo, 'test/s1.test.ts', 'src/s1.ts');
    commit(repo, 'test: rename', { 'test/r2.test.ts': `${body('r')}${titled('kept')}` });

    expect(titlesLost(repo)).toStrictEqual([
      '- test titles lost: 2',
      '  - test/r1.test.ts: "dropped"',
      '  - test/s1.test.ts: "no longer run"',
    ]);
  });

  test('signals/AC-14: the same title in two files loses as many as disappear, from the first files without it', () => {
    // Removed from both and added to one new file: one of the two is lost, the first in byte order.
    const oneBack = lost(
      { 'test/a.test.ts': titled('dup', 'a'), 'test/b.test.ts': titled('dup', 'b') },
      { 'test/a.test.ts': titled('a'), 'test/b.test.ts': titled('b'), 'test/c.test.ts': titled('dup') },
    );
    expect(oneBack).toStrictEqual(['- test titles lost: 1', '  - test/a.test.ts: "dup"']);

    // The first file keeps it: the row names the file whose HEAD text no longer has it.
    const secondOnly = lost(
      { 'test/a.test.ts': titled('dup'), 'test/b.test.ts': titled('dup', 'b') },
      { 'test/a.test.ts': titled('dup', 'more'), 'test/b.test.ts': titled('b') },
    );
    expect(secondOnly).toStrictEqual(['- test titles lost: 1', '  - test/b.test.ts: "dup"']);
  });

  test('signals/AC-14: a title counts at most once per file', () => {
    const oneLeft = lost({ 'test/a.test.ts': titled('twice', 'twice') }, { 'test/a.test.ts': titled('twice') });
    expect(oneLeft).toStrictEqual(['- test titles lost: 0']);

    const noneLeft = lost({ 'test/a.test.ts': titled('twice', 'twice') }, { 'test/a.test.ts': titled('other') });
    expect(noneLeft).toStrictEqual(['- test titles lost: 1', '  - test/a.test.ts: "twice"']);
  });

  test('signals/AC-14: files under a directory fixtures/ are not read, on either side', () => {
    const inFixtures = lost(
      { 'test/fixtures/a.test.ts': titled('fixture'), 'fixtures/b.test.ts': titled('root fixture') },
      { 'test/fixtures/a.test.ts': null, 'fixtures/b.test.ts': titled('changed') },
    );
    expect(inFixtures).toStrictEqual(['- test titles lost: 0']);

    const movedIn = lost(
      { 'test/a.test.ts': titled('hidden', 'stays') },
      { 'test/a.test.ts': titled('stays'), 'test/fixtures/a.test.ts': titled('hidden') },
    );
    expect(movedIn).toStrictEqual(['- test titles lost: 1', '  - test/a.test.ts: "hidden"']);
  });

  test('signals/AC-14: a quote or a line break in a title is printed as JSON.stringify gives it', () => {
    const rows = lost({ 'test/q.test.ts': titled('say "hi"', 'two\nlines') }, { 'test/q.test.ts': null });

    expect(rows).toStrictEqual([
      '- test titles lost: 2',
      `  - test/q.test.ts: ${JSON.stringify('say "hi"')}`,
      `  - test/q.test.ts: ${JSON.stringify('two\nlines')}`,
    ]);
  });

  test('signals/AC-14: 31 lost titles give 30 rows and "  - … 1 more"', () => {
    const names = Array.from({ length: 31 }, (_, i) => `t${String(i).padStart(2, '0')}`);
    const rows = lost({ 'test/many.test.ts': titled(...names.toReversed()) }, { 'test/many.test.ts': null });

    expect(rows).toStrictEqual([
      '- test titles lost: 31',
      ...names.slice(0, 30).map((name) => `  - test/many.test.ts: "${name}"`),
      '  - … 1 more',
    ]);
  });
});

/** A pgTAP text with one assertion per statement line. */
const pgtap = (...statements: string[]): string => `${['begin;', ...statements, 'rollback;'].join('\n')}\n`;
const ok = (title: string): string => `select ok(true, '${title}');`;

describe('signals/AC-15 test titles lost in db/tests', () => {
  test('signals/AC-15: a renamed, removed or deleted pgTAP title gives a row; a move and a doubled quote read right', () => {
    const rows = lost(
      {
        'db/tests/a.sql': pgtap(ok('old name'), ok("the user''s row"), ok('moves'), "select is(1, 1, 'removed'\n);"),
        'db/tests/b.sql': pgtap(ok('in a deleted file')),
      },
      {
        'db/tests/a.sql': pgtap(ok('new name')),
        'db/tests/b.sql': null,
        'db/tests/c.sql': pgtap(ok('moves')),
      },
    );

    expect(rows).toStrictEqual([
      '- test titles lost: 4',
      '  - db/tests/a.sql: "old name"',
      '  - db/tests/a.sql: "removed"',
      `  - db/tests/a.sql: ${JSON.stringify("the user's row")}`,
      '  - db/tests/b.sql: "in a deleted file"',
    ]);
  });

  test('signals/AC-15: a schema-qualified call, an insert, skip(), todo(), todo_start() and other .sql have no title', () => {
    const rows = lost(
      {
        'db/tests/a.sql': pgtap(
          "select app.assign_role('lc-admin', 'admin');",
          "insert into t (name) values ('inserted');",
          "select skip('skip reason');",
          "select todo('todo reason');",
          "select todo_start('start reason');",
          "select set_config('x', 'not last', true) as y;",
          "-- select ok(true, 'in a comment');",
          ok('the only title'),
        ),
        'db/migrations/1_x.sql': pgtap(ok('in a migration')),
      },
      { 'db/tests/a.sql': pgtap(), 'db/migrations/1_x.sql': null },
    );

    expect(rows).toStrictEqual(['- test titles lost: 1', '  - db/tests/a.sql: "the only title"']);
  });

  test('signals/AC-15: a file unreadable on one side counts 1 with its own row, the other files keep theirs', () => {
    const rows = lost(
      {
        'db/tests/a.sql': pgtap(ok('lost in a')),
        'db/tests/broken-base.sql': pgtap(ok('never read'), "select 'open;"),
        'db/tests/broken-head.sql': pgtap(ok('also never read')),
      },
      {
        'db/tests/a.sql': pgtap(),
        'db/tests/broken-base.sql': pgtap(),
        'db/tests/broken-head.sql': pgtap('/* open'),
      },
    );

    expect(rows).toStrictEqual([
      '- test titles lost: 3',
      '  - db/tests/a.sql: "lost in a"',
      '  - db/tests/broken-base.sql: unreadable',
      '  - db/tests/broken-head.sql: unreadable',
    ]);
  });

  test('signals/AC-15: every file now in db/tests can be read', () => {
    const dir = path.join(REPO_ROOT, 'db/tests');
    const names = readdirSync(dir)
      .filter((name) => name.endsWith('.sql'))
      .toSorted();
    const copies = names.map((name) => ({
      file: `db/tests/${name}`,
      text: readFileSync(path.join(dir, name), 'utf8'),
    }));
    // One probe title per file on the base only: each file must give exactly that row, so each one was read.
    const before = copies.map(({ file, text }): [string, string] => [file, `${text}\n${ok(`probe ${file}`)}\n`]);
    const after = copies.map(({ file, text }): [string, string] => [file, `${text}\n-- changed\n`]);
    const expected = copies.map(({ file }) => `  - ${file}: "probe ${file}"`);
    const more = expected.length > 30 ? [`  - … ${String(expected.length - 30)} more`] : [];

    expect(names.length).toBeGreaterThan(0);
    expect(lost(Object.fromEntries(before), Object.fromEntries(after))).toStrictEqual([
      `- test titles lost: ${String(names.length)}`,
      ...expected.slice(0, 30),
      ...more,
    ]);
  });
});
