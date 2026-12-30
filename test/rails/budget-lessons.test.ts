import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { GIT_ENV } from '../support/git-env.ts';

// Lessons #1559 and #1542 for `check:budget`, only through the CLI and without imports of scripts/kit/budget.mjs, so the
// job leerpunt-bewijs can run this file on the base too and see it fail on an assertion there.

const SCRIPT = path.join(import.meta.dirname, '../../scripts/kit/budget.mjs');
const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

// Never process.env: the job around this test has its own GITHUB_EVENT_NAME, PR_BODY and GITHUB_STEP_SUMMARY.
const env = (root: string): Record<string, string> => ({
  ...GIT_ENV,
  PATH: process.env['PATH'] ?? '/usr/bin:/bin',
  HOME: root,
});

function git(root: string, ...args: string[]): void {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', env: env(root) });
  expect(r.status, `git ${args.join(' ')}: ${r.stdout}${r.stderr}`).toBe(0);
}

function write(root: string, file: string, content: string): void {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), content);
}

function commitAll(root: string, message: string): void {
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '--no-verify', '-m', message);
}

function check(root: string, extra: Record<string, string>, args: string[] = []) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: root,
    encoding: 'utf8',
    env: { ...env(root), ...extra },
  });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

const onPr = (root: string, body?: string) =>
  check(root, { GITHUB_EVENT_NAME: 'pull_request', ...(body === undefined ? {} : { PR_BODY: body }) });

const OUTCOMES = [
  'authentication',
  'authorization',
  'data-isolation',
  'secrets',
  'supply-chain',
  'negative-security-tests',
  'review-of-risk-work',
  'required-checks',
];

/** A template repository with `main` and `origin/main` on its base commit. */
function repository(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'budget-lesson-'));
  dirs.push(root);
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'commit', '-q', '--allow-empty', '-m', 'first');
  write(root, '.claude/gates.json', JSON.stringify({ maintenance: { repository: 'x/y' } }));
  write(root, '.kit/starter.json', JSON.stringify({ files: [], rootFiles: [], trees: [] }));
  write(root, '.kit/floor.json', JSON.stringify({ outcomes: Object.fromEntries(OUTCOMES.map((o) => [o, []])) }));
  write(root, 'scripts/tool.mjs', '// tool\n');
  // Only for the base of this change: the check before spec budget-per-pr compares with totals in this file and fails
  // without it. `--write` lets that version record its own values; the present check does not know the flag or the file.
  // So on the base this test fails on the behaviour of the check, not on the fixture.
  write(root, '.kit/budget.json', '{"$comment":"totals of the check before budget-per-pr"}\n');
  git(root, 'add', '-A');
  check(root, {}, ['--write']);
  commitAll(root, 'base');
  git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  return root;
}

/** A branch from main that adds one file. */
function branch(root: string, name: string, [file, content]: [string, string]): void {
  git(root, 'switch', '-q', '-c', name, 'main');
  write(root, file, content);
  commitAll(root, name);
}

function land(root: string, name: string): void {
  git(root, 'switch', '-q', 'main');
  git(root, 'merge', '-q', '--no-ff', '-m', `land ${name}`, name);
  git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
}

describe('budget-per-pr/AC-1: documents do not count (#1559)', () => {
  test.each([
    ['a changelog fragment', 'docs/template-changelog.d/x.md'],
    ['a spec', 'docs/template/specs/x.md'],
  ])('budget-per-pr/AC-1: a PR that only adds %s is green without a line in its body', (_name, file) => {
    const root = repository();
    branch(root, 'work', [file, 'a new document\n']);

    const result = onPr(root);

    expect(result.status, result.out).toBe(0);
  });
});

describe('budget-per-pr/AC-3: two PRs that both grow the factory land one after the other (#1542)', () => {
  test('budget-per-pr/AC-3: no conflict, each is compared with its own merge-base and main stays green', () => {
    const declared = 'Factory-growth: a new check';
    const root = repository();
    branch(root, 'one', ['scripts/first.mjs', 'x'.repeat(10)]);
    const one = onPr(root, declared);
    expect(one.status, one.out).toBe(0);
    branch(root, 'two', ['scripts/second.mjs', 'x'.repeat(25)]);
    const two = onPr(root, declared);
    expect(two.status, two.out).toBe(0);

    land(root, 'one');
    git(root, 'switch', '-q', 'two');
    const after = onPr(root, declared);
    expect(after.out).toContain('factory grows by 25 bytes, 1 files');
    expect(after.status, after.out).toBe(0);
    expect(onPr(root).status).toBe(1);

    land(root, 'two');
    const pushed = check(root, { GITHUB_EVENT_NAME: 'push' });
    expect(pushed.out).toContain('check:budget: notice: factory grows by 25 bytes, 1 files');
    expect(pushed.status, pushed.out).toBe(0);
  });
});
