import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { GIT_ENV } from '../support/git-env.ts';

// Spec agents-leveren, point 1d (PR-5): the review package. A real temporary git repo with `origin/main`, no mock of
// git.
const SCRIPT = path.join(import.meta.dirname, '../../scripts/kit/review-package.mjs');
const REPO_ROOT = path.join(import.meta.dirname, '../..');
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
}

function write(repo: string, rel: string, text: string): void {
  mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true });
  writeFileSync(path.join(repo, rel), text);
}

function commit(repo: string, notice: string, files: Record<string, string>): string {
  for (const [rel, text] of Object.entries(files)) write(repo, rel, text);
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', notice);
  return git(repo, 'rev-parse', 'HEAD');
}

interface Repo {
  readonly repo: string;
  readonly base: string;
  readonly c1: string;
  readonly c2: string;
}

/** A repo with `origin/main` and two commits on `feat/x`: spec, code and lockfile in the diff. */
function makeRepo(): Repo {
  const repo = mkdtempSync(path.join(tmpdir(), 'reviewpakket-'));
  dirs.push(repo);
  git(repo, 'init', '-q', '-b', 'main');
  const base = commit(repo, 'chore: start', {
    '.gitignore': '.reviewpakket/\n',
    'src/a.ts': 'export const a = 1;\n',
    'pnpm-lock.yaml': 'lockfileVersion: 9\n',
  });
  git(repo, 'update-ref', 'refs/remotes/origin/main', base);
  git(repo, 'checkout', '-q', '-b', 'feat/x');
  const c1 = commit(repo, 'docs: spec a', { 'docs/template/specs/a.md': '# Spec a\n' });
  const c2 = commit(repo, 'feat: change a', {
    'src/a.ts': 'export const a = 2;\n',
    'pnpm-lock.yaml': 'lockfileVersion: 9\nLOCKLINE: yes\n',
  });
  return { repo, base, c1, c2 };
}

function run(repo: string, ...args: string[]) {
  const result = spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: repo,
    encoding: 'utf8',
    env: { ...process.env, ...GIT_ENV },
  });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

function short(sha: string): string {
  return sha.slice(0, 7);
}

/** The text under a `## ` heading up to the next `## ` heading. */
function section(text: string, heading: string): string {
  const lines = text.split('\n');
  const start = lines.indexOf(`## ${heading}`);
  if (start === -1) throw new Error(`heading ## ${heading} missing`);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith('## '));
  return (end === -1 ? rest : rest.slice(0, end)).join('\n');
}

function packages(repo: string): string[] {
  const map = path.join(repo, '.reviewpakket');
  return existsSync(map) ? readdirSync(map).filter((name) => name.endsWith('.md')) : [];
}

describe('reviewpakket', () => {
  test('agents-leveren/AC-14: exit 0, one line of stdout with the path, file exists, worktree stays clean', () => {
    const { repo, c2 } = makeRepo();
    const out = run(repo);

    expect(out.code).toBe(0);
    expect(out.stdout).toBe(`.reviewpakket/feat-x-${short(c2)}.md\n`);
    expect(existsSync(path.join(repo, `.reviewpakket/feat-x-${short(c2)}.md`))).toBe(true);
    expect(git(repo, 'status', '--porcelain', '--untracked-files=all')).toBe('');
  });

  test('agents-leveren/AC-14: from a subdirectory the package lands in the repo root', () => {
    const { repo, c2 } = makeRepo();
    const out = run(path.join(repo, 'src'));

    expect(out.code).toBe(0);
    expect(out.stdout).toBe(`.reviewpakket/feat-x-${short(c2)}.md\n`);
    expect(existsSync(path.join(repo, `.reviewpakket/feat-x-${short(c2)}.md`))).toBe(true);
  });

  test('agents-leveren/AC-15: headings in order, spec, log, stat and diff without generated files', () => {
    const { repo, base, c2 } = makeRepo();
    const out = run(repo);
    const text = readFileSync(path.join(repo, out.stdout.trim()), 'utf8');
    const lines = text.split('\n');

    expect(lines[0]).toBe(`# Review package feat/x @ ${short(c2)}`);
    expect(lines[1]).toBe(`Base: ${short(base)}`);
    const headings = lines.filter((line) => line.startsWith('## '));
    // minimum-route/AC-11 adds ## Route between ## Spec and ## Signals.
    expect(headings).toStrictEqual(['## Spec', '## Route', '## Signals', '## Log', '## Stat', '## Diff']);
    expect(section(text, 'Spec')).toContain('docs/template/specs/a.md');
    expect(section(text, 'Log')).toContain(git(repo, 'log', '--oneline', `${base}..HEAD`));
    expect(section(text, 'Stat')).toContain(git(repo, 'diff', '--stat', `${base}..HEAD`));
    const diff = section(text, 'Diff');
    expect(diff).toContain('+export const a = 2;');
    expect(diff).not.toContain('LOCKLINE');
    expect(diff).toContain('Left out (generated, listed in Stat): pnpm-lock.yaml');
    expect(section(text, 'Stat')).toContain('pnpm-lock.yaml');
  });

  test('agents-leveren/AC-15: without a spec in the diff the line "no spec in the diff"; with --spec that path', () => {
    const { repo } = makeRepo();
    const without = run(repo, '--sinds', git(repo, 'rev-parse', 'HEAD~1'));
    expect(section(readFileSync(path.join(repo, without.stdout.trim()), 'utf8'), 'Spec').trim()).toBe(
      'no spec in the diff',
    );

    const withIt = run(repo, '--spec', 'docs/template/specs/b.md');
    expect(withIt.code).toBe(0);
    const spec = section(readFileSync(path.join(repo, withIt.stdout.trim()), 'utf8'), 'Spec');
    expect(spec).toContain('docs/template/specs/b.md');
    expect(spec).not.toContain('docs/template/specs/a.md');
  });

  test('agents-leveren/AC-15: all generated files from the list are only in Stat', () => {
    const { repo } = makeRepo();
    commit(repo, 'chore: generated', {
      'db/schema.snapshot.sql': 'SNAPSHOTLINE\n',
      '.github/CODEOWNERS': 'CODEOWNERSLINE\n',
    });
    const out = run(repo);
    const text = readFileSync(path.join(repo, out.stdout.trim()), 'utf8');
    const diff = section(text, 'Diff');

    expect(diff).not.toContain('SNAPSHOTLINE');
    expect(diff).not.toContain('CODEOWNERSLINE');
    expect(diff).toContain(
      'Left out (generated, listed in Stat): .github/CODEOWNERS, db/schema.snapshot.sql, pnpm-lock.yaml',
    );
    expect(section(text, 'Stat')).toContain('db/schema.snapshot.sql');
  });

  test('agents-leveren/AC-16: --sinds gives a fix package with only the commits after it', () => {
    const { repo, c2 } = makeRepo();
    const c3 = commit(repo, 'fix: review a', { 'src/a.ts': 'export const a = 3;\n' });
    const out = run(repo, '--sinds', c2);

    expect(out.code).toBe(0);
    expect(out.stdout).toBe(`.reviewpakket/feat-x-${short(c3)}-fix-${short(c2)}.md\n`);
    const text = readFileSync(path.join(repo, out.stdout.trim()), 'utf8');
    const lines = text.split('\n');
    expect(lines[0]).toBe(`# Review package feat/x @ ${short(c3)}`);
    expect(lines[1]).toBe(`Fixdiff since: ${short(c2)}`);
    const log = section(text, 'Log');
    expect(log).toContain(git(repo, 'log', '--oneline', `${c2}..HEAD`));
    expect(log).not.toContain('feat: change a');
    expect(log).not.toContain('docs: spec a');
    expect(section(text, 'Stat')).toContain(git(repo, 'diff', '--stat', `${c2}..HEAD`));
    expect(section(text, 'Stat')).not.toContain('pnpm-lock.yaml');
    const diff = section(text, 'Diff');
    expect(diff).toContain('+export const a = 3;');
    expect(diff).not.toContain('+export const a = 2;');
    expect(diff).not.toContain('Left out');
  });

  test.each([
    ['--basis', '-x'],
    ['--basis', 'a;b'],
    ['--basis', 'does-not-exist'],
    ['--sinds', '$(touch x)'],
  ])('agents-leveren/AC-17: %s %s is an invalid ref, exit 1 and no file', (option, value) => {
    const { repo } = makeRepo();
    const out = run(repo, option, value);

    expect(out.code).toBe(1);
    expect(out.stderr).toBe(`reviewpakket: invalid ref ${value}\n`);
    expect(out.stdout).toBe('');
    expect(packages(repo)).toStrictEqual([]);
    expect(readdirSync(repo)).not.toContain('x');
  });

  test('agents-leveren/AC-17: --sinds with a sha that is no ancestor of HEAD', () => {
    const { repo } = makeRepo();
    git(repo, 'checkout', '-q', '-b', 'other', 'main');
    const foreign = commit(repo, 'chore: elsewhere', { 'elsewhere.txt': 'x\n' });
    git(repo, 'checkout', '-q', 'feat/x');
    const out = run(repo, '--sinds', foreign);

    expect(out.code).toBe(1);
    expect(out.stderr).toBe(`reviewpakket: ${foreign} is no ancestor of HEAD; give the last reviewed commit\n`);
    expect(packages(repo)).toStrictEqual([]);
  });

  test('agents-leveren/AC-17: a branch without commits after the base', () => {
    const { repo, base } = makeRepo();
    git(repo, 'checkout', '-q', '-b', 'feat/empty', 'main');
    const out = run(repo);

    expect(out.code).toBe(1);
    expect(out.stderr).toBe(`reviewpakket: no commits in ${short(base)}..HEAD\n`);
    expect(packages(repo)).toStrictEqual([]);
  });

  test('agents-leveren/AC-17: an uncommitted change gives a warning, exit 0 and is not in the package', () => {
    const { repo } = makeRepo();
    write(repo, 'src/a.ts', 'export const a = UNCOMMITTED;\n');
    const out = run(repo);

    expect(out.code).toBe(0);
    expect(out.stderr).toBe('reviewpakket: the working tree has uncommitted changes; they are not in the package\n');
    const text = readFileSync(path.join(repo, out.stdout.trim()), 'utf8');
    expect(text).not.toContain('UNCOMMITTED');
  });

  test('detached HEAD: branch part `detached` in file name and heading', () => {
    const { repo, c2 } = makeRepo();
    git(repo, 'checkout', '-q', '--detach', c2);
    const out = run(repo);

    expect(out.code).toBe(0);
    expect(out.stdout).toBe(`.reviewpakket/detached-${short(c2)}.md\n`);
    const text = readFileSync(path.join(repo, out.stdout.trim()), 'utf8');
    expect(text.split('\n')[0]).toBe(`# Review package detached @ ${short(c2)}`);
  });

  test('agents-leveren/AC-18: .gitignore ignores the directory .reviewpakket/', () => {
    // -v names the rule that ignores the path: it must come from the root .gitignore, not from the
    // `.reviewpakket/.gitignore` that the script writes itself (otherwise the check is green locally without the rule;
    // review B1).
    const out = spawnSync('git', ['check-ignore', '-v', '.reviewpakket/feat-x-1234567.md'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    });

    expect(out.status).toBe(0);
    expect(out.stdout).toMatch(/^\.gitignore:\d+:/);
  });

  // R-TEST-02: structure, not a whole sentence. Step 1 of the reviewer names the review package.
  test('agents-leveren/AC-18: step 1 of the reviewer names the reviewpakket', () => {
    const reviewer = readFileSync(path.join(REPO_ROOT, '.claude/agents/reviewer.md'), 'utf8');
    const step1 = reviewer.split('\n').find((line) => line.startsWith('1. ')) ?? '';

    expect(step1).toMatch(/reviewpakket/);
  });
});
