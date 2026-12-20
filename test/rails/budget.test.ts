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
