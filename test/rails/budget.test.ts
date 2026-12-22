import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import {
  BLOCKING,
  compare,
  EFFORT_RANK,
  failing,
  frontmatterValue,
  MODEL_RANK,
  modelRanks,
  render,
  split,
} from '../../scripts/kit/budget.mjs';
import { snelleGates } from '../../scripts/kit/gate-fast.mjs';
import { gates } from '../../scripts/kit/gates.mjs';
import { expectAbsent } from '../support/absence';
import { existsSync, symlinkSync } from 'node:fs';
import { assert } from 'vitest';
import { agentChanges, countedPaths, declaresGrowth, factoryGrowth, growthOf } from '../../scripts/kit/budget.mjs';
import { GIT_ENV } from '../support/git-env.ts';
import { expectNegativeTable } from '../support/negative-table';

// scripts/kit/budget.mjs (`pnpm check:budget`): pure comparison, model ranking and the shape of .kit/budget.json.

const status = (r: Record<string, number>, m: Record<string, number>) =>
  compare(r, m).map((x) => `${x.key}:${x.status}`);

test('compare reports growth, shrinkage, equal, new and removed keys', () => {
  expect(status({ a: 1, b: 5, c: 3, d: 2 }, { a: 2, b: 4, c: 3, e: 9 })).toEqual([
    'a:over',
    'b:under',
    'c:equal',
    'd:removed',
    'e:new',
  ]);
});

test('product size is informational: never over or new, never failing', () => {
  const rows = compare({ 'product.bytes': 1 }, { 'product.bytes': 9, 'product.files': 2 });
  expect(rows.map((r) => r.status)).toEqual(['info', 'info']);
  expect(failing(rows)).toBe(false);
  expect(failing(compare({ 'factory.bytes': 1 }, { 'factory.bytes': 2 }))).toBe(true);
});

test('render lists over and under budget lines and names model ranks', () => {
  const lines = render(
    compare({ 'count.adrs': 1, 'count.specs': 3, 'model.x': 1 }, { 'count.adrs': 2, 'count.specs': 2, 'model.x': 2 }),
  );
  expect(lines).toContain('over budget: count.adrs 1 -> 2');
  expect(lines).toContain('under budget: count.specs 3 -> 2; lower .kit/budget.json');
  expect(lines).toContain('over budget: model.x sonnet -> opus');
});

test('models rank haiku < sonnet < opus and efforts low < medium < high < xhigh < max', () => {
  expect(MODEL_RANK).toEqual(['haiku', 'sonnet', 'opus']);
  expect(EFFORT_RANK).toEqual(['low', 'medium', 'high', 'xhigh', 'max']);
  const ranks = modelRanks({ a: { model: 'opus', effort: 'low' }, b: { model: 'haiku', effort: 'max' } });
  expect(ranks).toEqual({ 'model.a': 2, 'effort.a': 0, 'model.b': 0, 'effort.b': 4 });
});

test('frontmatterValue reads only the frontmatter', () => {
  expect(frontmatterValue('---\nmodel: opus\neffort: high\n---\nmodel: haiku\n', 'model')).toBe('opus');
  expect(frontmatterValue('no frontmatter\nmodel: haiku\n', 'model')).toBe('');
});

// CHANGED (floor-gate/AC-6): D1 landed, so the check blocks (it only reported until then).
test('floor-gate/AC-6: the check blocks since decision D1', () => {
  expect(BLOCKING).toBe(true);
});

// Static shape only: a changed size or count is shown by `pnpm check:budget`, never by a red unit test.
const size = z.strictObject({ files: z.number(), bytes: z.number() });
const budgetShape = z.strictObject({
  $comment: z.string(),
  product: size,
  factory: size,
  counts: z.record(z.string(), z.number()),
  agents: z.record(z.string(), z.strictObject({ model: z.enum(MODEL_RANK), effort: z.enum(EFFORT_RANK) })),
});

test('.kit/budget.json has the expected keys and value types', () => {
  const parsed = budgetShape.safeParse(JSON.parse(readFileSync('.kit/budget.json', 'utf8')));
  expect(parsed.success).toBe(true);
});

// floor-gate/AC-6: blocking in the template, the floor exemption in split(), the fast gate and no CI step of its own.
const ROOT = path.join(import.meta.dirname, '../..');
const SCRIPT = path.join(ROOT, 'scripts/kit/budget.mjs');
const tijdelijk: string[] = [];
afterAll(() => {
  for (const dir of tijdelijk) rmSync(dir, { recursive: true, force: true });
});

function git(root: string, ...args: string[]): void {
  const r = spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', ...args], {
    cwd: root,
    encoding: 'utf8',
  });
  expect(r.status, `git ${args.join(' ')}: ${r.stderr}`).toBe(0);
}

function schrijf(root: string, pad: string, tekst: string): void {
  mkdirSync(path.dirname(path.join(root, pad)), { recursive: true });
  writeFileSync(path.join(root, pad), tekst);
}

const FLOOR_TEST = 'test/floor/a.test.ts';
const floorList = (files: string[]) =>
  JSON.stringify({
    outcomes: Object.fromEntries(
      [
        'authentication',
        'authorization',
        'data-isolation',
        'secrets',
        'supply-chain',
        'negative-security-tests',
        'review-of-risk-work',
        'required-checks',
      ].map((name) => [name, files.map((file) => ({ file, titles: ['a'] }))]),
    ),
  });

// A tracked repo: the template when `template` is true (gates.json with `onderhoud`), otherwise an app. The budget is
// baselined with the CLI itself, so the measured values equal the recorded ones.
function repo(template: boolean): string {
  const root = mkdtempSync(path.join(tmpdir(), 'check-budget-'));
  tijdelijk.push(root);
  git(root, 'init', '-q', '-b', 'main');
  schrijf(root, '.claude/gates.json', JSON.stringify(template ? { onderhoud: { repository: 'x/y' } } : {}));
  schrijf(root, '.kit/starter.json', JSON.stringify({ files: [], rootFiles: [], trees: [] }));
  schrijf(root, '.kit/floor.json', floorList([FLOOR_TEST]));
  schrijf(root, '.kit/budget.json', '{"$comment":"t"}\n');
  schrijf(root, FLOOR_TEST, "test('a', () => {});\n");
  schrijf(root, 'docs/one.md', 'one\n');
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'base');
  const write = cli(root, ['--write']);
  expect(write.status, write.out).toBe(0);
  git(root, 'add', '-A');
  return root;
}

function cli(root: string, args: string[] = []) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: root, encoding: 'utf8' });
  return { status: r.status, out: `${r.stdout}\n${r.stderr}` };
}

describe('floor-gate/AC-6: check:budget in the template', () => {
  test('floor-gate/AC-6: equal values exit 0', () => {
    expect(cli(repo(true)).status).toBe(0);
  });

  test('floor-gate/AC-6: a grown factory value exits 1 in the template and names it', () => {
    const root = repo(true);
    schrijf(root, 'docs/two.md', 'two, a new factory file\n');
    git(root, 'add', '-A');
    const r = cli(root);
    expect(r.status).toBe(1);
    expect(r.out).toContain('over budget: factory.files');
  });

  test('floor-gate/AC-6: a shrunk factory value stays a message, exit 0', () => {
    const root = repo(true);
    git(root, 'rm', '-q', '--cached', 'docs/one.md');
    const r = cli(root);
    expect(r.status).toBe(0);
    expect(r.out).toContain('under budget: factory.files');
  });

  test('floor-gate/AC-6: an unreadable .kit/floor.json exits 1', () => {
    const root = repo(true);
    schrijf(root, '.kit/floor.json', '{ not json');
    expect(cli(root).status).toBe(1);
  });

  test('floor-gate/AC-6: a missing .kit/budget.json (an error) exits 1', () => {
    const root = repo(true);
    rmSync(path.join(root, '.kit/budget.json'));
    expect(cli(root).status).toBe(1);
  });

  test('floor-gate/AC-6: a new floor test and a floor entry for it do not grow the factory', () => {
    const root = repo(true);
    schrijf(root, 'test/floor/b.test.ts', "test('b', () => {});\n");
    schrijf(root, '.kit/floor.json', floorList([FLOOR_TEST, 'test/floor/b.test.ts']));
    git(root, 'add', '-A');
    const r = cli(root);
    expect(r.status, r.out).toBe(0);
    expect(r.out).not.toContain('over budget');
  });

  test('floor-gate/AC-6: the same file without a floor entry does grow it', () => {
    const root = repo(true);
    schrijf(root, 'test/floor/b.test.ts', "test('b', () => {});\n");
    git(root, 'add', '-A');
    expect(cli(root).status).toBe(1);
  });
});

describe('floor-gate/AC-6: check:budget in an app', () => {
  test('floor-gate/AC-6: growth is reported and the exit stays 0', () => {
    const root = repo(false);
    schrijf(root, 'docs/two.md', 'two\n');
    git(root, 'add', '-A');
    const r = cli(root);
    expect(r.status).toBe(0);
    expect(r.out).toContain('over budget: factory.files');
  });
});

describe('floor-gate/AC-6: split() exempts the floor', () => {
  test('floor-gate/AC-6: listed files and the four floor files are no factory files, other files are', () => {
    const root = repo(true);
    const own = [
      '.kit/floor.json',
      'scripts/kit/floor.mjs',
      'scripts/kit/floor-tests.mjs',
      'scripts/kit/floor-gate.mjs',
    ];
    for (const file of own.slice(1)) schrijf(root, file, '// floor\n');
    schrijf(root, 'scripts/kit/other.mjs', '// not floor\n');
    git(root, 'add', '-A');
    const { factory } = split(root);
    for (const file of [...own, FLOOR_TEST]) expect(factory, file).not.toContain(file);
    expect(factory).toContain('scripts/kit/other.mjs');
    expect(factory).toContain('docs/one.md');
  });
});

describe('floor-gate/AC-6: registry and CI', () => {
  test('floor-gate/AC-6: check:budget is a fast gate and gate:fast runs it', () => {
    expect(gates.find((g) => g.script === 'check:budget')?.snel).toBe(true);
    expect(snelleGates()).toContain('check:budget');
  });

  test('floor-gate/AC-6: ci.yml has no separate check:budget step any more', () => {
    const ci = readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8');
    expectAbsent(ci, /pnpm check:budget/, { recognizes: ['run: pnpm check:budget', '      - run: pnpm check:budget'] });
  });

  test('floor-gate/AC-6: the header of budget.mjs and the $comment of the budget no longer say "report only"', () => {
    const header = readFileSync(SCRIPT, 'utf8').split('\n').slice(0, 8).join('\n');
    const recognizes: [string, ...string[]] = ['REPORT ONLY until decision D1', 'report only', 'Report only (exit 0)'];
    expectAbsent(header, /report only/i, { recognizes });
    expectAbsent(readFileSync(path.join(ROOT, '.kit/budget.json'), 'utf8'), /report only/i, { recognizes });
  });
});

// budget-per-pr: `check:budget` compares the factory with the merge-base (docs/template/specs/budget-per-pr.md).

/** Runs a call that must not throw; a throw (such as the skeleton) fails the test as an assertion. */
function value<T>(call: () => T): T {
  try {
    return call();
  } catch (error) {
    return assert.fail(`the call threw: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** The message of a call that must throw for a real reason, so not because it is still a skeleton. */
function refusal(call: () => unknown): string {
  try {
    call();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    expect(message).not.toContain('not implemented');
    return message;
  }
  return assert.fail('the call did not throw');
}

const LISTED = 'scripts/kit/listed-floor.mjs';
const PRODUCT = 'src/product.ts';
const AGENT = '.claude/agents/quartz.md';
const TOOL = 'scripts/tool.mjs';

const text = (bytes: number) => 'x'.repeat(bytes);
const agent = (model: string, effort: string) => `---\nname: quartz\nmodel: ${model}\neffort: ${effort}\n---\n`;
const manifest = (files: string[]) => JSON.stringify({ files, rootFiles: [], trees: [] });

const BASE_FILES: Record<string, string> = {
  '.claude/gates.json': JSON.stringify({ onderhoud: { repository: 'x/y' } }),
  '.kit/starter.json': manifest([PRODUCT]),
  '.kit/floor.json': floorList([LISTED]),
  [LISTED]: text(20),
  [PRODUCT]: text(500),
  [TOOL]: text(30),
  'docs/big.md': text(5000),
  [AGENT]: agent('sonnet', 'medium'),
};

// Never process.env: the job around this test has its own GITHUB_EVENT_NAME, PR_BODY and GITHUB_STEP_SUMMARY.
const explicitEnv = (root: string): Record<string, string> => ({
  ...GIT_ENV,
  PATH: process.env['PATH'] ?? '/usr/bin:/bin',
  HOME: root,
});

type Files = Record<string, string | null>;

/** Writes files; null removes the file from disk. */
function put(root: string, files: Files): void {
  for (const [file, content] of Object.entries(files)) {
    if (content === null) rmSync(path.join(root, file));
    else schrijf(root, file, content);
  }
}

function commitAll(root: string, message: string): void {
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '--no-verify', '-m', message);
}

/** `main` and `origin/main` at one commit on top of an empty first commit, with branch `work` checked out. */
function fresh(base: Files = {}): string {
  const root = mkdtempSync(path.join(tmpdir(), 'budget-pr-'));
  tijdelijk.push(root);
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'commit', '-q', '--allow-empty', '-m', 'first');
  const files = Object.entries({ ...BASE_FILES, ...base }).filter(([, content]) => content !== null);
  put(root, Object.fromEntries(files));
  commitAll(root, 'base');
  git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(root, 'switch', '-q', '-c', 'work');
  return root;
}

/** A branch whose commit holds `change` on top of the base. */
function pr(change: Files, base: Files = {}): string {
  const root = fresh(base);
  put(root, change);
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '--no-verify', '--allow-empty', '-m', 'work');
  return root;
}

function run(root: string, env: Record<string, string> = {}, args: string[] = []) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: root,
    encoding: 'utf8',
    env: { ...explicitEnv(root), ...env },
  });
  return { status: r.status, stdout: r.stdout, out: `${r.stdout}${r.stderr}` };
}

const PR = { GITHUB_EVENT_NAME: 'pull_request' };
const onPr = (root: string, body?: string) => run(root, body === undefined ? PR : { ...PR, PR_BODY: body });

const growth = (bytes: number, files: number) =>
  `factory grows by ${String(bytes)} bytes, ${String(files)} files; ` +
  'name it in the PR body on a line that starts with Factory-growth: and gives the reason';
const growthLine = (bytes: number, files: number) => `check:budget: ${growth(bytes, files)}`;
const noticeLine = (bytes: number, files: number) => `check:budget: notice: ${growth(bytes, files)}`;
const uncountedLine = (file: string) =>
  `check:budget: ${file}: no longer counted but still there; not counted as shrinkage`;

function expectGreenWithoutGrowth(result: ReturnType<typeof run>): void {
  expect(result.status, result.out).toBe(0);
  expect(result.out).not.toContain('factory grows by');
}

function expectRed(result: ReturnType<typeof run>, line: string): void {
  expect(result.out).toContain(line);
  expect(result.status, result.out).toBe(1);
}

const PATH_MANIFEST = {
  files: ['scripts/dev.mjs'],
  rootFiles: ['eslint.config.js'],
  trees: [{ path: 'lib', exclude: ['lib/factory/**'] }],
};
const PATH_FLOOR: unknown = JSON.parse(floorList([LISTED, 'test/floor/a.test.ts']));

describe('budget-per-pr/AC-1: the counted set', () => {
  const counted = (paths: string[]) => value(() => countedPaths(paths, PATH_MANIFEST, PATH_FLOOR)).toSorted();

  test.each([
    ['a manifest file', 'scripts/dev.mjs'],
    ['a manifest root file', 'eslint.config.js'],
    ['a file in a manifest tree', 'lib/deep/a.ts'],
    ['the starter', 'starter/scripts/a.mjs'],
    ['the lockfile', 'pnpm-lock.yaml'],
    ['the schema snapshot', 'db/schema.snapshot.sql'],
    ['the floor list', '.kit/floor.json'],
    ['the floor shape check', 'scripts/kit/floor.mjs'],
    ['the floor test check', 'scripts/kit/floor-tests.mjs'],
    ['the floor gate', 'scripts/kit/floor-gate.mjs'],
    ['a listed floor file outside the excluded folders', LISTED],
    ['test/', 'test/rails/new.test.ts'],
    ['e2e/', 'e2e/new.spec.ts'],
    ['db/tests/', 'db/tests/new.sql'],
    ['docs/', 'docs/template/specs/new.md'],
    ['a changelog fragment under docs/', 'docs/changelog/x.md'],
  ])('budget-per-pr/AC-1: %s does not count', (_name, file) => {
    expect(counted([file, 'scripts/kit/other.mjs'])).toEqual(['scripts/kit/other.mjs']);
  });

  test.each([
    'docs/framework.md',
    'newfolder/a.txt',
    'README.md',
    'AGENTS.md',
    '.claude/agents/a.md',
    'changelog.d/a.md',
    'db/migrations/1.sql',
    'lib/factory/b.ts',
    'tests/a.ts',
    'docsx/a.md',
    'scripts/test/a.mjs',
    'scripts/docs/a.md',
    'scripts/a.test.mjs',
  ])('budget-per-pr/AC-1: %s counts', (file) => {
    expect(counted([file, 'starter/a'])).toEqual([file]);
  });

  test('budget-per-pr/AC-1: the CLI is green on changes under test/, e2e/, db/tests/ and docs/ only', () => {
    const root = pr({
      'test/a.test.ts': text(100),
      'e2e/a.spec.ts': text(100),
      'db/tests/a.sql': text(100),
      'docs/new.md': text(100),
    });
    expectGreenWithoutGrowth(onPr(root));
  });

  test('budget-per-pr/AC-1: a changed docs/framework.md is growth', () => {
    const root = pr({ 'docs/framework.md': text(50) }, { 'docs/framework.md': text(40) });
    expectRed(onPr(root), growthLine(10, 0));
  });

  test('budget-per-pr/AC-1: code that moves from test/ to scripts/ is growth', () => {
    const root = pr({ 'test/h.mjs': null, 'scripts/h.mjs': text(40) }, { 'test/h.mjs': text(40) });
    expectRed(onPr(root), growthLine(40, 1));
  });

  test('budget-per-pr/AC-1: a script that moves to docs/ is shrinkage', () => {
    const result = onPr(pr({ [TOOL]: null, 'docs/tool.mjs': text(30) }));
    expectGreenWithoutGrowth(result);
    expect(result.out).not.toContain('no longer counted');
  });
});

type Side = Parameters<typeof growthOf>[0];
const side = (sizes: Record<string, number>, files: string[] = [], floor: string[] = []): Side => ({
  sizes: new Map(Object.entries(sizes)),
  manifest: { files, rootFiles: [], trees: [] },
  floor: JSON.parse(floorList(floor)),
  agents: {},
});
const compared = (base: Side, head: Side) => value(() => growthOf(base, head));

describe('budget-per-pr/AC-2: growthOf', () => {
  test('budget-per-pr/AC-2: the net difference in bytes and files, without growth of excluded files', () => {
    const result = compared(side({ a: 10, b: 20, 'docs/x': 1 }), side({ a: 25, c: 7, d: 1, 'docs/x': 900 }));
    expect(result).toMatchObject({ bytes: 3, files: 1, uncounted: [] });
  });

  test('budget-per-pr/AC-2: largest holds the five files that grow most, never a shrunk or equal one', () => {
    const base = side({ grown: 100, shrunk: 900, equal: 50 });
    const head = side({ grown: 170, shrunk: 1, equal: 50, n1: 60, n2: 50, n3: 40, n4: 30, n5: 20 });
    expect(compared(base, head).largest).toEqual([
      { file: 'grown', bytes: 70 },
      { file: 'n1', bytes: 60 },
      { file: 'n2', bytes: 50 },
      { file: 'n3', bytes: 40 },
      { file: 'n4', bytes: 30 },
    ]);
  });

  test('budget-per-pr/AC-2: each side uses its own manifest, so a deleted product file hides nothing', () => {
    const result = compared(side({ product: 500, a: 10 }, ['product']), side({ a: 10, new: 7 }));
    expect(result).toMatchObject({ bytes: 7, files: 1, uncounted: [] });
  });

  test.each([
    ['manifest', side({ a: 100, b: 5 }, ['a'])],
    ['floor list', side({ a: 100, b: 5 }, [], ['a'])],
  ])('budget-per-pr/AC-2: a file added to the %s that is still there is no shrinkage', (_name, head) => {
    const result = compared(side({ a: 100 }), head);
    expect(result).toMatchObject({ bytes: 5, files: 1, uncounted: ['a'] });
  });

  test('budget-per-pr/AC-2: a file that leaves the manifest starts to count on the head', () => {
    const result = compared(side({ a: 100 }, ['a']), side({ a: 100 }));
    expect(result).toMatchObject({ bytes: 100, files: 1, uncounted: [] });
  });
});

describe('budget-per-pr/AC-2: the two sides of a repository', () => {
  test('budget-per-pr/AC-2: a product file that the PR deletes does not hide growth', () => {
    const root = pr({ [PRODUCT]: null, '.kit/starter.json': manifest([]), 'scripts/new.mjs': text(100) });
    const bytes = 100 + manifest([]).length - manifest([PRODUCT]).length;
    expectRed(onPr(root), growthLine(bytes, 1));
  });

  test('budget-per-pr/AC-2: a script added to the manifest is listed and is no shrinkage', () => {
    const root = pr({ '.kit/starter.json': manifest([PRODUCT, TOOL]), 'scripts/new.mjs': text(10) });
    const bytes = 10 + manifest([PRODUCT, TOOL]).length - manifest([PRODUCT]).length;
    const result = onPr(root);
    expectRed(result, growthLine(bytes, 1));
    expect(result.out).toContain(uncountedLine(TOOL));
  });

  test('budget-per-pr/AC-2: a script added to the floor list is listed and is no shrinkage', () => {
    const result = onPr(pr({ '.kit/floor.json': floorList([LISTED, TOOL]) }));
    expectGreenWithoutGrowth(result);
    expect(result.out).toContain(uncountedLine(TOOL));
  });

  test('budget-per-pr/AC-2: an untracked file does not count until it is added', () => {
    const root = pr({ 'docs/new.md': 'a\n' });
    schrijf(root, 'scripts/new.mjs', text(10));
    expectGreenWithoutGrowth(onPr(root));
    git(root, 'add', 'scripts/new.mjs');
    expectRed(onPr(root), growthLine(10, 1));
  });

  test('budget-per-pr/AC-2: an uncommitted change on a fresh branch is seen', () => {
    const root = fresh();
    schrijf(root, TOOL, text(45));
    expectRed(onPr(root), growthLine(15, 0));
  });

  test('budget-per-pr/AC-2: the head size is that of the working tree, not of the index', () => {
    const root = pr({ [TOOL]: text(35) });
    schrijf(root, TOOL, text(50));
    expectRed(onPr(root), growthLine(20, 0));
  });

  test('budget-per-pr/AC-2: a tracked file that is gone from disk counts as deleted', () => {
    const root = fresh();
    rmSync(path.join(root, TOOL));
    schrijf(root, 'scripts/new.mjs', text(10));
    git(root, 'add', 'scripts/new.mjs');
    expectGreenWithoutGrowth(onPr(root));
    expect(value(() => factoryGrowth(root, 'worktree'))?.growth).toMatchObject({ bytes: -20, files: 0 });
  });

  test('budget-per-pr/AC-2: commit compares HEAD, worktree compares the index with the working tree', () => {
    const root = pr({ [TOOL]: text(40) });
    schrijf(root, 'scripts/staged.mjs', text(100));
    git(root, 'add', 'scripts/staged.mjs');
    expect(value(() => factoryGrowth(root, 'commit'))?.growth).toMatchObject({ bytes: 10, files: 0 });
    expect(value(() => factoryGrowth(root, 'worktree'))?.growth).toMatchObject({ bytes: 110, files: 1 });
  });

  test('budget-per-pr/AC-2: what main gained after the branch point is no part of the comparison', () => {
    const root = pr({ [TOOL]: text(40) });
    git(root, 'switch', '-q', 'main');
    schrijf(root, 'scripts/main.mjs', text(200));
    commitAll(root, 'main moves on');
    git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    git(root, 'switch', '-q', 'work');
    expectRed(onPr(root), growthLine(10, 0));
  });

  const TARGET = '../docs/big.md';

  test('budget-per-pr/AC-2: a new symlink measures the length of its target', () => {
    const root = fresh();
    symlinkSync(TARGET, path.join(root, 'scripts/link.md'));
    git(root, 'add', '-A');
    expectRed(onPr(root), growthLine(TARGET.length, 1));
  });

  test('budget-per-pr/AC-2: an unchanged symlink is equal on both sides', () => {
    const root = fresh();
    symlinkSync(TARGET, path.join(root, 'scripts/link.md'));
    commitAll(root, 'link on the base');
    git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    schrijf(root, 'docs/new.md', 'a\n');
    commitAll(root, 'work');
    expectGreenWithoutGrowth(onPr(root));
    expect(value(() => factoryGrowth(root, 'worktree'))?.growth).toMatchObject({ bytes: 0, files: 0 });
  });
});

type Agents = Parameters<typeof agentChanges>[0];
const one = (model: string, effort: string): Agents => ({ quartz: { model, effort } });
const changes = (base: Agents, head: Agents) => value(() => agentChanges(base, head));

describe('budget-per-pr/AC-3: agentChanges', () => {
  test.each([
    ['quartz: model sonnet -> opus', one('opus', 'medium')],
    ['quartz: effort medium -> max', one('sonnet', 'max')],
  ])('budget-per-pr/AC-3: a raise is the line %s', (line, head) => {
    expect(changes(one('sonnet', 'medium'), head)).toEqual({ raised: [line], unknown: [] });
  });

  test('budget-per-pr/AC-3: an agent that is not on the base is a raise of model and effort', () => {
    const result = changes({}, one('haiku', 'low'));
    expect(result.raised.toSorted()).toEqual(['quartz: effort - -> low', 'quartz: model - -> haiku']);
    expect(result.unknown).toEqual([]);
  });

  test.each([
    ['equal', one('sonnet', 'medium'), one('sonnet', 'medium')],
    ['lowered', one('opus', 'high'), one('haiku', 'low')],
    ['removed', one('opus', 'high'), {}],
  ])('budget-per-pr/AC-3: %s is no raise', (_name, base, head) => {
    expect(changes(base, head)).toEqual({ raised: [], unknown: [] });
  });

  test.each([
    ['model', one('gpt', 'medium')],
    ['effort', one('sonnet', 'extreme')],
  ])('budget-per-pr/AC-3: an unknown %s on the head is reported', (_name, head) => {
    const { unknown } = changes(one('sonnet', 'medium'), head);
    expect(unknown).toHaveLength(1);
    expect(unknown[0]).toContain('quartz');
  });
});

const GROWN: Files = { 'scripts/new.mjs': text(10) };
const DECLARED = 'Factory-growth: a new check';

describe('budget-per-pr/AC-3: the CLI', () => {
  test('budget-per-pr/AC-3: on a pull request growth is an error', () => {
    expectRed(onPr(pr(GROWN)), growthLine(10, 1));
  });

  test('budget-per-pr/AC-3: a body that declares growth makes it green', () => {
    const result = onPr(pr(GROWN), `Intro\n\n${DECLARED}\n`);
    expect(result.status, result.out).toBe(0);
  });

  test.each([[{}], [{ GITHUB_EVENT_NAME: 'push' }], [{ GITHUB_EVENT_NAME: 'merge_group' }]])(
    'budget-per-pr/AC-3: with %j growth is a notice and exit 0',
    (env) => {
      const result = run(pr(GROWN), env);
      expect(result.out).toContain(noticeLine(10, 1));
      expect(result.status, result.out).toBe(0);
    },
  );

  test('budget-per-pr/AC-3: growth in files alone is an error, also when the bytes shrink', () => {
    const root = pr({ [TOOL]: null, 'scripts/a.mjs': text(5), 'scripts/b.mjs': text(5) });
    expectRed(onPr(root), growthLine(-20, 1));
  });

  test('budget-per-pr/AC-3: growth in bytes alone is an error', () => {
    expectRed(onPr(pr({ [TOOL]: text(31) })), growthLine(1, 0));
  });

  test.each([
    ['an equal factory', { 'docs/new.md': 'a\n' }, '0'],
    ['a shrunk factory', { [TOOL]: text(7) }, '23'],
  ])('budget-per-pr/AC-3: %s is green with one line that holds the difference', (_name, change, difference) => {
    const result = onPr(pr(change));
    expectGreenWithoutGrowth(result);
    const lines = result.stdout.trimEnd().split('\n');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^check:budget: /);
    expect(lines[0]).toContain(difference);
  });

  test('budget-per-pr/AC-3: the five files that grow most are named, the sixth is not', () => {
    const names = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot'];
    const files = names.map((name, i): [string, string] => [`scripts/${name}.mjs`, text(100 - i)]);
    const result = onPr(pr(Object.fromEntries(files)));
    for (const [file] of files.slice(0, 5)) expect(result.out).toContain(file);
    expect(result.out).not.toContain('scripts/foxtrot.mjs');
  });

  test.each([
    ['model', agent('opus', 'medium'), 'quartz: model sonnet -> opus'],
    ['effort', agent('sonnet', 'high'), 'quartz: effort medium -> high'],
  ])(
    'budget-per-pr/AC-3: a raised %s is an error on a PR, a notice elsewhere, and can be declared',
    (_name, content, line) => {
      const root = pr({ [AGENT]: content });
      expectRed(onPr(root), `check:budget: ${line}`);
      expect(onPr(root, DECLARED).status).toBe(0);
      const elsewhere = run(root);
      expect(elsewhere.out).toContain(`check:budget: notice: ${line}`);
      expect(elsewhere.status, elsewhere.out).toBe(0);
    },
  );

  test('budget-per-pr/AC-3: a new agent is named as a raise', () => {
    const result = onPr(pr({ '.claude/agents/onyx.md': agent('opus', 'high') }));
    expect(result.out).toContain('check:budget: onyx: model - -> opus');
    expect(result.out).toContain('check:budget: onyx: effort - -> high');
    expect(result.status, result.out).toBe(1);
  });

  test('budget-per-pr/AC-3: a lowered model and effort are green', () => {
    expectGreenWithoutGrowth(onPr(pr({ [AGENT]: agent('haiku', 'low') })));
  });

  test.each([
    ['model', agent('gpt', 'medium')],
    ['effort', agent('sonnet', 'none')],
  ])('budget-per-pr/AC-3: an unknown %s is an error in every event and no line covers it', (_name, content) => {
    const root = pr({ [AGENT]: content });
    for (const result of [onPr(root), onPr(root, DECLARED), run(root)]) {
      expect(result.out).toMatch(/^check:budget: .*quartz/m);
      expect(result.status, result.out).toBe(1);
    }
  });

  test('budget-per-pr/AC-3: the growth and agent lines go to the job summary', () => {
    const root = pr({ ...GROWN, [AGENT]: agent('opus', 'medium') });
    const summary = path.join(root, '.git', 'summary');
    run(root, { ...PR, GITHUB_STEP_SUMMARY: summary });
    const written = existsSync(summary) ? readFileSync(summary, 'utf8') : '';
    const bytes = 10 + agent('opus', 'medium').length - agent('sonnet', 'medium').length;
    expect(written).toContain(growth(bytes, 1));
    expect(written).toContain('quartz: model sonnet -> opus');
  });

  test('budget-per-pr/AC-3: there is no budget file to write any more, and --help stays', () => {
    const help = run(pr(GROWN), {}, ['--help']);
    expect(help.status).toBe(0);
    expect(help.out).toContain('check:budget');
    expect(help.out).not.toContain('--write');
    expect(help.out).not.toContain('--json');
    expect(value(() => declaresGrowth(help.out))).toBe(false);
  });
});

describe('budget-per-pr/AC-3: two PRs that both grow the factory land one after the other (#1542)', () => {
  test('budget-per-pr/AC-3: no conflict, each is compared with its own merge-base and main stays green', () => {
    const root = pr({ 'scripts/first.mjs': text(10) });
    git(root, 'switch', '-q', '-c', 'second', 'main');
    put(root, { 'scripts/second.mjs': text(25) });
    commitAll(root, 'second');
    expectRed(onPr(root), growthLine(25, 1));

    git(root, 'switch', '-q', 'main');
    git(root, 'merge', '-q', '--no-ff', '-m', 'land first', 'work');
    git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    git(root, 'switch', '-q', 'second');
    expectRed(onPr(root), growthLine(25, 1));
    expect(onPr(root, DECLARED).status).toBe(0);

    git(root, 'switch', '-q', 'main');
    git(root, 'merge', '-q', '--no-ff', '-m', 'land second', 'second');
    git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    const pushed = run(root, { GITHUB_EVENT_NAME: 'push' });
    expect(pushed.out).toContain(noticeLine(25, 1));
    expect(pushed.status, pushed.out).toBe(0);
  });
});

const declares = (body: string | null) => value(() => declaresGrowth(body));

describe('budget-per-pr/AC-4: the line that declares growth', () => {
  test.each([
    DECLARED,
    'Factory-growth: x',
    `- ${DECLARED}`,
    `* ${DECLARED}`,
    `${DECLARED}\r`,
    `## Summary\r\n\r\n${DECLARED}\r\n\r\nMore\r\n`,
    `<!-- hint -->\n${DECLARED}`,
    `<!--\nhint\n-->\n${DECLARED}\n<!-- another -->`,
  ])('budget-per-pr/AC-4: %j declares growth', (body) => {
    expect(declares(body)).toBe(true);
  });

  test('budget-per-pr/AC-4: every other line declares nothing', () => {
    const others: (string | null)[] = [
      null,
      '',
      'Factory-growth: <reason>',
      '- Factory-growth: <reason>\r',
      'Factory-growth:',
      'Factory-growth:   ',
      'Factory-growth:\nthe reason on the next line',
      'factory-growth: x',
      'Factory-Growth: x',
      'Factory growth: x',
      'FactoryGrowth: x',
      'Factory-growth - x',
      'the Factory-growth: x',
      '`Factory-growth: x`',
      '> Factory-growth: x',
      `<!-- ${DECLARED} -->`,
      `<!--\n${DECLARED}\n-->`,
      `<!--\r\n- ${DECLARED}\r\n-->\r\n`,
    ];
    expectNegativeTable<string | null>({
      base: DECLARED,
      check: declares,
      cases: others.map((body) => ({ name: JSON.stringify(body), change: () => body })),
    });
  });

  test('budget-per-pr/AC-4: the unchanged PR template declares nothing', () => {
    expect(declares(readFileSync(path.join(ROOT, '.github/pull_request_template.md'), 'utf8'))).toBe(false);
  });

  test('budget-per-pr/AC-4: the output of the check, used as a body, declares nothing', () => {
    const root = pr({
      ...GROWN,
      [AGENT]: agent('opus', 'medium'),
      '.kit/floor.json': floorList([LISTED, TOOL]),
    });
    for (const result of [onPr(root), run(root)]) {
      expect(result.out).toContain('factory grows by');
      expect(declares(result.out)).toBe(false);
      expect(onPr(root, result.out).status).toBe(1);
    }
  });
});

const BROKEN = '{ not json';

/** Exit 1 with a line of the check. */
function expectUnreadable(root: string): void {
  const result = onPr(root, DECLARED);
  expect(result.out).toContain('check:budget: ');
  expect(result.status, result.out).toBe(1);
  refusal(() => factoryGrowth(root, 'worktree'));
}

describe('budget-per-pr/AC-5: what cannot be read', () => {
  test.each([
    ['manifest missing', { '.kit/starter.json': null }],
    ['manifest unparseable', { '.kit/starter.json': BROKEN }],
    ['floor list missing', { '.kit/floor.json': null }],
    ['floor list unparseable', { '.kit/floor.json': BROKEN }],
  ])('budget-per-pr/AC-5: %s on the head exits 1', (_name, change) => {
    const root = pr({ 'docs/new.md': 'a\n' });
    expectGreenWithoutGrowth(onPr(root));
    put(root, change);
    git(root, 'add', '-A');
    expectUnreadable(root);
  });

  test.each([
    ['manifest missing', '.kit/starter.json', null],
    ['manifest unparseable', '.kit/starter.json', BROKEN],
    ['floor list missing', '.kit/floor.json', null],
    ['floor list unparseable', '.kit/floor.json', BROKEN],
  ])('budget-per-pr/AC-5: %s on the base exits 1', (_name, file, onBase) => {
    const healthy = BASE_FILES[file] ?? '';
    expectGreenWithoutGrowth(onPr(pr({ 'docs/new.md': 'a\n' })));
    expectUnreadable(pr({ [file]: healthy }, { [file]: onBase }));
  });

  test.each(['manifest', 'floor list'])('budget-per-pr/AC-5: countedPaths refuses an unusable %s', (which) => {
    const [list, floor] = which === 'manifest' ? [null, PATH_FLOOR] : [PATH_MANIFEST, {}];
    refusal(() => countedPaths(['a'], list, floor));
  });

  test('budget-per-pr/AC-5: a .claude/gates.json that cannot be parsed exits 1', () => {
    const root = pr({ 'docs/new.md': 'a\n' });
    expectGreenWithoutGrowth(onPr(root));
    schrijf(root, '.claude/gates.json', BROKEN);
    const result = onPr(root, DECLARED);
    expect(result.status, result.out).toBe(1);
  });

  test('budget-per-pr/AC-5: a base error of basis.mjs exits 1', () => {
    const root = pr({ 'docs/new.md': 'a\n' });
    expectGreenWithoutGrowth(onPr(root));
    git(root, 'update-ref', '-d', 'refs/remotes/origin/main');
    expectUnreadable(root);
  });

  test('budget-per-pr/AC-5: a git error (the tree of the base is gone) exits 1', () => {
    const root = pr({ 'docs/new.md': 'a\n' });
    expectGreenWithoutGrowth(onPr(root));
    const found = spawnSync('git', ['rev-parse', 'origin/main^{tree}'], { cwd: root, encoding: 'utf8' });
    const tree = found.stdout.trim();
    rmSync(path.join(root, '.git/objects', tree.slice(0, 2), tree.slice(2)), { force: true });
    expectUnreadable(root);
  });

  test('budget-per-pr/AC-5: a first commit compares nothing and exits 0', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'budget-pr-first-'));
    tijdelijk.push(root);
    git(root, 'init', '-q', '-b', 'main');
    for (const [file, content] of Object.entries(BASE_FILES)) schrijf(root, file, content);
    commitAll(root, 'first');
    git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    expectGreenWithoutGrowth(onPr(root));
    expect(value(() => factoryGrowth(root, 'worktree'))).toBeNull();
    expect(value(() => factoryGrowth(root, 'commit'))).toBeNull();
  });

  const APP = { '.claude/gates.json': '{}' };

  test('budget-per-pr/AC-5: an app reports growth and exits 0', () => {
    const result = onPr(pr({ ...GROWN, [AGENT]: agent('gpt', 'medium') }, APP));
    expect(result.out).toContain('factory grows by');
    expect(result.status, result.out).toBe(0);
  });

  test('budget-per-pr/AC-5: an app exits 0 when a side cannot be read, and says so', () => {
    const result = onPr(pr({ '.kit/floor.json': BROKEN }, APP));
    expect(result.out).toContain('check:budget: ');
    expect(result.status, result.out).toBe(0);
    refusal(() => factoryGrowth(pr({ '.kit/floor.json': BROKEN }, APP), 'worktree'));
  });
});
