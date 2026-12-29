import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

// `pnpm reading-path` reads the documents of a ref in one `git cat-file --batch`, with `git show` per document as fallback.
const root = process.cwd();
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'leespad-read-'));
  dirs.push(dir);
  return dir;
}

function git(cwd: string, ...args: string[]): string {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
  expect(r.status, r.stderr).toBe(0);
  return r.stdout.trim();
}

function write(dir: string, files: Record<string, string>): void {
  for (const [filePath, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, filePath)), { recursive: true });
    writeFileSync(path.join(dir, filePath), content);
  }
}

/** Commits the index and sets origin/main on that commit. */
function commit(dir: string): void {
  git(dir, 'commit', '-qm', 'base');
  git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
}

function repo(files: Record<string, string>): string {
  const dir = tempDir();
  git(dir, 'init', '-q');
  write(dir, { 'package.json': '{}\n', ...files });
  git(dir, 'add', '-A');
  commit(dir);
  return dir;
}

/**
 * A `git` in front of the first one on PATH that logs each start and passes on to it. With `failFirstBatch` the first
 * `cat-file` gives its whole output and then ends with an error.
 */
function gitShim(failFirstBatch = false): { env: Record<string, string>; calls: () => string[] } {
  const bin = tempDir();
  const dirsOnPath = (process.env['PATH'] ?? '').split(':');
  const real = dirsOnPath.map((dir) => path.join(dir, 'git')).find((file) => existsSync(file));
  expect(real).toBeDefined();
  const log = path.join(bin, 'log');
  const fail = `case " $* " in *" cat-file "*) if [ ! -e '${bin}/failed' ]; then : > '${bin}/failed'; '${String(real)}' "$@"; exit 1; fi ;; esac\n`;
  const script = `#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\n${failFirstBatch ? fail : ''}exec '${String(real)}' "$@"\n`;
  writeFileSync(path.join(bin, 'git'), script, { mode: 0o755 });
  return {
    env: { PATH: `${bin}:${dirsOnPath.join(':')}` },
    calls: () => readFileSync(log, 'utf8').split('\n').filter(Boolean),
  };
}

function runReadingPath(cwd: string, args: string[] = [], env: Record<string, string> = {}): string {
  const r = spawnSync(process.execPath, [path.join(root, 'scripts/kit/reading-path.mjs'), ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 100_000,
    env: { ...process.env, GITHUB_STEP_SUMMARY: '', ...env },
  });
  expect(r.status, r.stderr).toBe(0);
  return r.stdout;
}

type Scenario = { bytes: number; missing: string[] };
type Kind = { count: number; largest: { name: string; value: number }[] };
type Report = { scenarios: Record<string, Scenario>; measurements: Record<string, Kind> };

const report = (cwd: string, args: string[] = []): Report =>
  unsafeCast<Report>(JSON.parse(runReadingPath(cwd, ['--json', ...args])), 'the assertions check the fields they read');

/** `n` specs, every other one empty. */
const specs = (n: number) =>
  Object.fromEntries(Array.from({ length: n }, (_v, i) => [`docs/specs/s${String(i)}.md`, i % 2 ? '' : 'spec\n']));

describe('leespad reads the documents of a ref in one git call', { timeout: 240_000 }, () => {
  test('a base with 40 more documents takes as many git starts as the same base with 2', () => {
    const starts = (count: number) => {
      // Beside them, two paths that must stay out of the one read: a line break, and a submodule that is no document.
      const dir = repo({ ...specs(count), 'docs/line\nbreak.md': 'x\n' });
      git(dir, 'update-index', '--add', '--cacheinfo', `160000,${'a'.repeat(40)},vendor/lib`);
      commit(dir);
      const shim = gitShim();
      const out = runReadingPath(dir, ['--ref', 'HEAD'], shim.env);
      expect(out).toContain(`specs: ${String(count)}, `);
      return shim.calls().length;
    };
    const two = starts(2);
    expect(two).toBeGreaterThan(0);
    expect(starts(42)).toBe(two);
  });

  test('the documents of a ref with multi-byte text, no text and no final newline count the same bytes as the same files in the worktree', () => {
    const dir = repo({
      'AGENTS.md': 'é€😀\n',
      'CLAUDE.md': '',
      'docs/app.md': 'no newline',
      'docs/specs/a.md': 'é€😀\n',
      'docs/specs/b.md': '',
      'docs/specs/c.md': 'abc',
    });
    const atRef = report(dir, ['--ref', 'HEAD']);
    const onDisk = report(dir);
    for (const side of [atRef, onDisk]) {
      expect(side.scenarios['lichte-fix']?.bytes).toBe(20);
      expect(side.scenarios['lichte-fix']?.missing).toStrictEqual(['.claude/agents/developer.md']);
      expect(side.measurements['specs']?.largest).toStrictEqual([
        { name: 'docs/specs/a.md', value: 10 },
        { name: 'docs/specs/c.md', value: 3 },
        { name: 'docs/specs/b.md', value: 0 },
      ]);
    }
  });

  test('a document that is missing at the ref counts 0 and is listed as missing', () => {
    const dir = repo({ 'AGENTS.md': 'abc\n' });
    write(dir, { 'CLAUDE.md': 'only in the worktree\n' });
    git(dir, 'add', '-A');
    const atRef = report(dir, ['--ref', 'HEAD']).scenarios['lichte-fix'];
    expect(atRef?.bytes).toBe(4);
    expect(atRef?.missing).toStrictEqual(['CLAUDE.md', 'docs/app.md', '.claude/agents/developer.md']);
    expect(report(dir).scenarios['lichte-fix']?.bytes).toBe(25);
  });

  test('a document whose path has a line break is still read', () => {
    const dir = repo({ 'docs/specs/a\nb.md': 'xyz\n', 'docs/specs/c.md': 'abcdef\n' });
    expect(report(dir, ['--ref', 'HEAD']).measurements['specs']?.largest).toStrictEqual([
      { name: 'docs/specs/c.md', value: 7 },
      { name: 'docs/specs/a\nb.md', value: 4 },
    ]);
  });

  test('when the one read of the documents ends with an error, every document is read on its own and the output is the same as when it succeeds', () => {
    const documents = ['AGENTS.md', 'docs/golden-path.md', 'docs/specs/a.md'];
    const dir = repo(Object.fromEntries(documents.map((name) => [name, `${name}\n`])));
    write(dir, { 'docs/golden-path.md': `${'x'.repeat(2047)}\n` });
    const succeeds = runReadingPath(dir);
    expect(succeeds).toContain('let op:');
    const shim = gitShim(true);
    expect(runReadingPath(dir, [], shim.env)).toBe(succeeds);
    const base = git(dir, 'rev-parse', 'HEAD');
    for (const name of documents) expect(shim.calls()).toContain(`show ${base}:${name}`);
    expect(shim.calls().filter((call) => call.startsWith('cat-file '))).toHaveLength(1);
  });

  test('when git cannot give one listed document (a submodule entry), that document is left out as today and all others keep their bytes', () => {
    const dir = repo({ 'AGENTS.md': 'abc\n', 'docs/operations/a.md': 'first\n', 'docs/operations/z.md': 'last one\n' });
    git(dir, 'update-index', '--add', '--cacheinfo', `160000,${'a'.repeat(40)},docs/operations/x.md`);
    commit(dir);
    expect(git(dir, 'ls-tree', 'HEAD', 'docs/operations/x.md')).toMatch(/^160000 commit /);
    const atRef = report(dir, ['--ref', 'HEAD']);
    expect(atRef.measurements['operations']?.count).toBe(2);
    expect(atRef.measurements['operations']?.largest).toStrictEqual([
      { name: 'docs/operations/z.md', value: 9 },
      { name: 'docs/operations/a.md', value: 6 },
    ]);
    expect(atRef.scenarios['lichte-fix']?.bytes).toBe(4);
  });
});
