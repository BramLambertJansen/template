// CLI tests for `scripts/kit/format-check.mjs --write` (issue #1307). This file never imports the module: it only spawns it,
// so on a base without `--write` a test fails on an assertion, not on loading. No spec governs format-check yet; the AC ids
// below (FC-1..FC-5) are proposed in the PR and mirror the lesson #1219 tests in format-check-cli.test.ts.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';

const SCRIPT = path.join(import.meta.dirname, '../../scripts/kit/format-check.mjs');
const GOOD_JSON = '{ "a": 1 }\n';
const BAD_JSON = '{"a":1,\n   "b":   2}\n';

const dirs: string[] = [];

function tempRepo(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'format-check-write-'));
  dirs.push(dir);
  execFileSync('git', ['init', '-q'], { cwd: dir });
  return dir;
}

function git(cwd: string, ...args: string[]): void {
  execFileSync('git', args, { cwd });
}

function run(cwd: string, ...args: string[]) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8' });
}

type Result = ReturnType<typeof run>;

/** Red means a real non-zero exit: a crash by signal or a timeout (status null) is not a pass for a red case. */
function expectRed(result: Result): void {
  expect(result.signal).toBeNull();
  expect(result.status).not.toBeNull();
  expect(result.status).not.toBe(0);
}

const output = (result: Result): string => `${result.stdout}\n${result.stderr}`;
const read = (dir: string, file: string): string => readFileSync(path.join(dir, file), 'utf8');

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('format:check --write', () => {
  test('FC-1: rewrites a badly formatted tracked file and exits 0', () => {
    const dir = tempRepo();
    writeFileSync(path.join(dir, 'a.json'), BAD_JSON);
    git(dir, 'add', 'a.json');
    const result = run(dir, '--write');
    expect(result.status).toBe(0);
    expect(read(dir, 'a.json')).toBe('{ "a": 1, "b": 2 }\n');
  });

  test('FC-1: rewrites a badly formatted untracked readable file', () => {
    const dir = tempRepo();
    writeFileSync(path.join(dir, 'a.json'), GOOD_JSON);
    git(dir, 'add', 'a.json');
    writeFileSync(path.join(dir, 'b.json'), BAD_JSON);
    const result = run(dir, '--write');
    expect(result.status).toBe(0);
    expect(read(dir, 'b.json')).toBe('{ "a": 1, "b": 2 }\n');
    expect(read(dir, 'a.json')).toBe(GOOD_JSON);
  });

  test('FC-2: skips an untracked dangling symlink, names it on stderr and still rewrites the rest', () => {
    const dir = tempRepo();
    writeFileSync(path.join(dir, 'a.json'), BAD_JSON);
    git(dir, 'add', 'a.json');
    symlinkSync('does-not-exist', path.join(dir, '.bashrc'));
    const result = run(dir, '--write');
    expect(result.stderr).toContain('format:check: skipped 1 unreadable untracked path(s): .bashrc');
    expect(result.status).toBe(0);
    expect(read(dir, 'a.json')).toBe('{ "a": 1, "b": 2 }\n');
  });

  test('FC-3: exits non-zero and names a tracked path that is gone from disk', () => {
    const dir = tempRepo();
    writeFileSync(path.join(dir, 'c.json'), GOOD_JSON);
    git(dir, 'add', 'c.json');
    rmSync(path.join(dir, 'c.json'));
    const result = run(dir, '--write');
    expectRed(result);
    expect(output(result)).toContain('c.json');
  });

  test('FC-4: without --write a badly formatted file stays untouched and the run is red', () => {
    const dir = tempRepo();
    writeFileSync(path.join(dir, 'a.json'), BAD_JSON);
    git(dir, 'add', 'a.json');
    const result = run(dir);
    expectRed(result);
    expect(read(dir, 'a.json')).toBe(BAD_JSON);
  });

  test('FC-5: an unknown argument exits 1 with a usage message and rewrites nothing', () => {
    const dir = tempRepo();
    writeFileSync(path.join(dir, 'a.json'), BAD_JSON);
    git(dir, 'add', 'a.json');
    const result = run(dir, '--bogus');
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/usage/i);
    expect(read(dir, 'a.json')).toBe(BAD_JSON);
  });
});

describe('package.json format script', () => {
  test('FC-1: pnpm format runs the script with --write instead of piping git ls-files into xargs', () => {
    const pkg: unknown = JSON.parse(readFileSync(path.join(import.meta.dirname, '../../package.json'), 'utf8'));
    expect(pkg).toMatchObject({ scripts: { format: 'node scripts/kit/format-check.mjs --write' } });
  });
});
