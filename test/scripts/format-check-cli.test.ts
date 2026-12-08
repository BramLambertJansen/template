// CLI tests for scripts/kit/format-check.mjs (lesson #1219). This file never imports the module: it only spawns it, so
// on a base without the module a test fails on an assertion, not on loading.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence.ts';

const REPO = path.join(import.meta.dirname, '../..');
const SCRIPT = path.join(REPO, 'scripts/kit/format-check.mjs');
const GOOD_JSON = '{ "a": 1 }\n';
const BAD_JSON = '{"a":1,\n   "b":   2}\n';

const dirs: string[] = [];

function tempRepo(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'format-check-cli-'));
  dirs.push(dir);
  execFileSync('git', ['init', '-q'], { cwd: dir });
  return dir;
}

function git(cwd: string, ...args: string[]): void {
  execFileSync('git', args, { cwd });
}

function runCheck(cwd: string) {
  return spawnSync(process.execPath, [SCRIPT], { cwd, encoding: 'utf8' });
}

type CheckResult = ReturnType<typeof runCheck>;

/** Red means a real non-zero exit: a crash by signal or a timeout (status null) is not a pass for a red case. */
function expectRed(result: CheckResult): void {
  expect(result.signal).toBeNull();
  expect(result.status).not.toBeNull();
  expect(result.status).not.toBe(0);
}

/** Prettier writes through inherited stdio, so the path can land on stdout or stderr. */
function output(result: CheckResult): string {
  return `${result.stdout}\n${result.stderr}`;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('format:check CLI', () => {
  test('package.json wires format:check to the script', () => {
    const pkg: unknown = JSON.parse(readFileSync(path.join(REPO, 'package.json'), 'utf8'));
    expect(pkg).toMatchObject({ scripts: { 'format:check': 'node scripts/kit/format-check.mjs' } });
  });

  test('skips an untracked dangling symlink and names it on stderr', () => {
    const dir = tempRepo();
    writeFileSync(path.join(dir, 'a.json'), GOOD_JSON);
    git(dir, 'add', 'a.json');
    symlinkSync('does-not-exist', path.join(dir, '.bashrc'));
    const result = runCheck(dir);
    expect(result.status).toBe(0);
    expect(result.stderr).toContain('format:check: skipped 1 unreadable untracked path(s): .bashrc');
  });

  test('still checks an untracked readable file', () => {
    const dir = tempRepo();
    writeFileSync(path.join(dir, 'a.json'), GOOD_JSON);
    git(dir, 'add', 'a.json');
    writeFileSync(path.join(dir, 'b.json'), BAD_JSON);
    const result = runCheck(dir);
    expectRed(result);
    expect(output(result)).toContain('b.json');
  });

  test('never skips a tracked path that is gone from disk', () => {
    const dir = tempRepo();
    writeFileSync(path.join(dir, 'c.json'), GOOD_JSON);
    git(dir, 'add', 'c.json');
    rmSync(path.join(dir, 'c.json'));
    const result = runCheck(dir);
    expectRed(result);
    expect(output(result)).toContain('c.json');
  });

  test('exits 0 when every tracked file is formatted', () => {
    const dir = tempRepo();
    writeFileSync(path.join(dir, 'a.json'), GOOD_JSON);
    git(dir, 'add', 'a.json');
    const result = runCheck(dir);
    expectAbsent(result.stderr, /format:check: skipped/, {
      recognizes: ['format:check: skipped 2 unreadable untracked path(s): a, b'],
    });
    expect(result.status).toBe(0);
  });

  test('exits non-zero when a tracked file is badly formatted, and names it', () => {
    const dir = tempRepo();
    writeFileSync(path.join(dir, 'a.json'), BAD_JSON);
    git(dir, 'add', 'a.json');
    const result = runCheck(dir);
    expectRed(result);
    expect(output(result)).toContain('a.json');
  });
});

describe('format:check CLI when git ls-files fails', () => {
  test("passes git's own stderr through outside a git repository", () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'format-check-nogit-'));
    dirs.push(dir);
    const result = spawnSync(process.execPath, [SCRIPT], {
      cwd: dir,
      encoding: 'utf8',
      env: { ...process.env, GIT_CEILING_DIRECTORIES: path.dirname(dir) },
    });
    expectRed(result);
    expect(result.stderr).toContain('format:check: git ls-files');
    expect(result.stderr).toMatch(/not a git repository/i);
  });

  test('names the spawn error (ENOENT) when git cannot be started', () => {
    const dir = tempRepo();
    writeFileSync(path.join(dir, 'a.json'), GOOD_JSON);
    git(dir, 'add', 'a.json');
    const result = spawnSync(process.execPath, [SCRIPT], {
      cwd: dir,
      encoding: 'utf8',
      env: { ...process.env, PATH: path.join(dir, 'no-such-bin') },
    });
    expectRed(result);
    expect(result.stderr).toContain('format:check: git ls-files');
    expect(result.stderr).toContain('ENOENT');
  });
});
