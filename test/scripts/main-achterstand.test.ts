import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { backlog, behindMessage } from '../../scripts/kit/main-achterstand.mjs';

// Developer convenience 5: pre-push warns (never blocks) when the branch is behind origin/main.

const FETCH = ['fetch', '--quiet', '--no-tags', 'origin', '+refs/heads/main:refs/remotes/origin/main'];
// The full ref name (lesson #934): the short `origin/main` can shadow a local branch.
const REV_LIST = ['rev-list', '--count', 'HEAD..refs/remotes/origin/main'];

interface Options {
  readonly timeout?: number;
  readonly env?: Record<string, string>;
}

function fakeGit(answer: { fetch?: number; count?: string; countCode?: number }) {
  const calls: { args: string[]; options: Options }[] = [];
  const run = (args: readonly string[], options: Options = {}) => {
    calls.push({ args: [...args], options });
    if (args[0] === 'fetch') return { code: answer.fetch ?? 0, output: '' };
    if (args[0] === 'rev-list') return { code: answer.countCode ?? 0, output: `${answer.count ?? '0'}\n` };
    return { code: 1, output: 'onverwacht' };
  };
  return { calls, run };
}

describe('achterstandMelding', () => {
  test.each([0, Number.NaN, Number.POSITIVE_INFINITY])('no notice at %d', (n) => {
    expect(behindMessage(n)).toBeNull();
  });

  test('one commit: singular and the merge pointer', () => {
    const text = behindMessage(1);

    expect(text).toContain('1 commit behind origin/main');
    expect(text).not.toContain('1 commits');
    expect(text).toContain('git merge origin/main');
  });

  test('more commits: plural', () => {
    const text = behindMessage(5);

    expect(text).toContain('5 commits behind origin/main');
    expect(text).toContain('git merge origin/main');
  });
});

describe('achterstand', () => {
  test('fetches origin/main first (hard timeout, no prompt) and then counts the backlog', () => {
    const { calls, run } = fakeGit({ count: '3' });
    const text = backlog(run);

    expect(calls.map((call) => call.args)).toStrictEqual([FETCH, REV_LIST]);
    const fetch = calls[0]?.options;
    expect(fetch?.timeout).toBeGreaterThan(0);
    expect(fetch?.timeout).toBeLessThanOrEqual(10_000);
    expect(fetch?.env?.['GIT_TERMINAL_PROMPT']).toBe('0');
    expect(text).toBe(behindMessage(3));
    expect(text).toContain('3 commits behind origin/main');
  });

  test('no backlog: null', () => {
    expect(backlog(fakeGit({ count: '0' }).run)).toBeNull();
  });

  test('rev-list fails (no origin/main): null', () => {
    expect(backlog(fakeGit({ count: 'fatal', countCode: 128 }).run)).toBeNull();
  });

  test('failed fetch: notice based on the last fetch', () => {
    expect(backlog(fakeGit({ fetch: 1, count: '2' }).run)).toContain('2 commits behind origin/main');
  });

  test('failed fetch without backlog: null', () => {
    expect(backlog(fakeGit({ fetch: 128, count: '0' }).run)).toBeNull();
  });
});

// The real script against real git: a local "origin" that is ahead of the clone.
const root = process.cwd();
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]) {
  const result = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args], {
    cwd,
    encoding: 'utf8',
  });
  if (result.status !== 0) throw new Error(result.stderr);
}

function commit(cwd: string, name: string) {
  writeFileSync(path.join(cwd, name), `${name}\n`);
  git(cwd, 'add', '.');
  git(cwd, 'commit', '-qm', name);
}

function script(cwd: string) {
  const result = spawnSync(process.execPath, [path.join(root, 'scripts/kit/main-achterstand.mjs')], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    timeout: 20_000,
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe('script scripts/kit/main-achterstand.mjs', () => {
  test('behind origin/main: warning on stderr, exit 0', () => {
    const base = mkdtempSync(path.join(tmpdir(), 'achterstand-'));
    dirs.push(base);
    const origin = path.join(base, 'origin');
    const clone = path.join(base, 'clone');
    spawnSync('git', ['init', '-q', '-b', 'main', origin]);
    commit(origin, 'a');
    git(base, 'clone', '-q', origin, clone);
    git(clone, 'switch', '-qc', 'feat/x');
    commit(origin, 'b');
    commit(origin, 'c');

    const result = script(clone);

    expect(result.status).toBe(0);
    expect(result.stderr).toContain('⚠ ');
    expect(result.stderr).toContain('2 commits behind origin/main');
  });

  test('without origin: no notice, exit 0', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'achterstand-'));
    dirs.push(dir);
    spawnSync('git', ['init', '-q', '-b', 'main', dir]);
    commit(dir, 'a');

    expect(script(dir)).toStrictEqual({ status: 0, stdout: '', stderr: '' });
  });
});
