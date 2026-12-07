// CLI tests for scripts/kit/format-check.mjs (lesson #1219). This file never imports the module: it only spawns it, so
// on a base without the module a test fails on an assertion, not on loading.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';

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
    expect(runCheck(dir).status).not.toBe(0);
  });

  test('never skips a tracked path that is gone from disk', () => {
    const dir = tempRepo();
    writeFileSync(path.join(dir, 'c.json'), GOOD_JSON);
    git(dir, 'add', 'c.json');
    rmSync(path.join(dir, 'c.json'));
    expect(runCheck(dir).status).not.toBe(0);
  });
});
