import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  closeSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';

// Lesson #1517: in a shared checkout the branch moved while the pre-push gate ran, and the push took another commit
// along. These tests run a real `git push` to a local bare remote through the real lefthook.yml and gate-push.mjs. Only
// the slow part is replaced: the fixture has no origin/main, so gate:push starts the whole gate:fast, and the fixture's
// own scripts/kit/gate-fast.mjs does what another session would do in those minutes.
const REPO = path.resolve(import.meta.dirname, '../..');
const DIRS: string[] = [];
// A hook runs with GIT_DIR and the like set; those would point the fixture at this repository.
const ENV = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));

afterEach(() => {
  for (const dir of DIRS.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function program(file: string, lines: readonly string[]) {
  writeFileSync(file, `${['#!/bin/sh', ...lines].join('\n')}\n`);
  chmodSync(file, 0o755);
}

function setup() {
  const dir = mkdtempSync(path.join(tmpdir(), 'push-drift-'));
  DIRS.push(dir);
  const work = path.join(dir, 'werk');
  const bin = path.join(dir, 'bin');
  const port = path.join(dir, 'gate-ran');
  mkdirSync(path.join(work, 'scripts/kit'), { recursive: true });
  mkdirSync(bin);
  program(path.join(bin, 'mise'), ['while [ "$1" != "--" ]; do shift; done', 'shift', 'exec "$@"']);
  program(path.join(bin, 'pnpm'), [`exec "${process.execPath}" "${path.join(REPO, 'scripts/kit/gate-push.mjs')}"`]);
  const env = {
    ...ENV,
    PATH: `${bin}:${process.env['PATH'] ?? ''}`,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
  };
  const attemptQuery = (...args: string[]) => {
    const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args], {
      cwd: work,
      env,
      encoding: 'utf8',
    });
    return { status: r.status, out: `${r.stdout}${r.stderr}` };
  };
  const git = (...args: string[]) => {
    const { status, out } = attemptQuery(...args);
    if (status !== 0) throw new Error(`git ${args.join(' ')}: ${out}`);
    return out.trim();
  };
  git('init', '-q', '--bare', path.join(dir, 'remote.git'));
  git('init', '-q', '-b', 'feat/a');
  git('remote', 'add', 'origin', path.join(dir, 'remote.git'));
  copyFileSync(path.join(REPO, 'lefthook.yml'), path.join(work, 'lefthook.yml'));
  git('add', 'lefthook.yml');
  git('commit', '-qm', 'base');
  program(path.join(work, '.git/hooks/pre-push'), [
    `exec "${path.join(REPO, 'node_modules/.bin/lefthook')}" run pre-push --no-tty --no-auto-install "$@"`,
  ]);
  /** What happens in the checkout while the gate runs. */
  const duringTheGate = (...statements: string[][]) => {
    const fixed = ['-c', 'user.name=t', '-c', 'user.email=t@example.test'];
    writeFileSync(
      path.join(work, 'scripts/kit/gate-fast.mjs'),
      [
        "import { execFileSync } from 'node:child_process';",
        "import { writeFileSync } from 'node:fs';",
        `writeFileSync(${JSON.stringify(port)}, '');`,
        ...statements.map((args) => `execFileSync('git', ${JSON.stringify([...fixed, ...args])});`),
      ].join('\n'),
    );
  };
  duringTheGate();
  /** gate-push.mjs as the hook starts it, with this stdin; null is a directory, on which a read fails. */
  const hook = (input: string | null) => {
    const map = input === null ? openSync(work, 'r') : null;
    const r = spawnSync(process.execPath, [path.join(REPO, 'scripts/kit/gate-push.mjs')], {
      cwd: work,
      env: { ...env, GATE_PUSH_REFS: '1' },
      encoding: 'utf8',
      ...(map === null ? { input: input ?? '' } : { stdio: [map, 'pipe', 'pipe'] }),
    });
    if (map !== null) closeSync(map);
    return { status: r.status, out: `${r.stdout}${r.stderr}` };
  };
  const opRemote = () => git('ls-remote', '--heads', 'origin').split('\n').filter(Boolean);
  return {
    git,
    attemptQuery,
    hook,
    duringTheGate,
    opRemote,
    poortLiep: () => existsSync(port),
  };
}

describe('push-drift (lesson #1517): a push whose checkout moved during the gate', () => {
  test('an unchanged checkout pushes the checked commit', () => {
    const { git, attemptQuery, opRemote, poortLiep } = setup();
    const { status, out } = attemptQuery('push', 'origin', 'HEAD');
    expect({ status, out }).toMatchObject({ status: 0 });
    expect(poortLiep()).toBe(true);
    expect(opRemote()).toEqual([`${git('rev-parse', 'HEAD')}\trefs/heads/feat/a`]);
  });

  test('another branch at the same commit: refused, the remote stays as it was', () => {
    const { attemptQuery, duringTheGate, opRemote } = setup();
    duringTheGate(['switch', '-q', '-c', 'feat/b']);
    const { status, out } = attemptQuery('push', 'origin', 'HEAD');
    expect(opRemote()).toEqual([]);
    expect(status).not.toBe(0);
    expect(out).toMatch(/refs\/heads\/feat\/a.*refs\/heads\/feat\/b/);
  });

  test('a new commit on the same branch: refused, the remote stays as it was', () => {
    const { attemptQuery, duringTheGate, opRemote } = setup();
    duringTheGate(['commit', '-q', '--allow-empty', '-m', 'from another session']);
    const { status, out } = attemptQuery('push', 'origin', 'HEAD');
    expect(opRemote()).toEqual([]);
    expect(status).not.toBe(0);
    expect(out).toContain('moved during the check');
  });

  test('the pushed branch moves while HEAD points elsewhere at the same commit: refused', () => {
    const { git, attemptQuery, duringTheGate, opRemote } = setup();
    git('switch', '-q', '-c', 'feat/b');
    const other = git('commit-tree', '-m', 'other', 'HEAD^{tree}');
    duringTheGate(['update-ref', 'refs/heads/feat/a', other]);
    const { status } = attemptQuery('push', 'origin', 'feat/a');
    expect(opRemote()).toEqual([]);
    expect(status).not.toBe(0);
  });

  test('a branch that is not the checked commit: refused before the slow work', () => {
    const { git, attemptQuery, opRemote, poortLiep } = setup();
    git('switch', '-q', '-c', 'feat/b');
    git('commit', '-q', '--allow-empty', '-m', 'only on b');
    const { status, out } = attemptQuery('push', 'origin', 'feat/a');
    expect(opRemote()).toEqual([]);
    expect(status).not.toBe(0);
    expect(out).toContain('refs/heads/feat/a');
    expect(poortLiep()).toBe(false);
  });

  test('the same while the checkout equals origin/main, so lefthook sees no files to push: refused', () => {
    const { git, attemptQuery, opRemote, poortLiep } = setup();
    // origin/main with an upstream and origin/HEAD, as in a clone: without them lefthook finds no push base.
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
    git('switch', '-q', '-c', 'feat/b');
    git('branch', '-q', '-u', 'origin/main');
    git('switch', '-q', 'feat/a');
    git('commit', '-q', '--allow-empty', '-m', 'only on a');
    git('switch', '-q', 'feat/b');
    const { status, out } = attemptQuery('push', 'origin', 'feat/a');
    expect(opRemote(), out).toEqual([]);
    expect(status).not.toBe(0);
    expect(out).toContain('push refused');
    expect(poortLiep()).toBe(false);
  });

  test('a HEAD that cannot be read after the gate: refused', () => {
    const { attemptQuery, duringTheGate, opRemote } = setup();
    duringTheGate(['symbolic-ref', 'HEAD', 'refs/heads/gone']);
    const { status, out } = attemptQuery('push', 'origin', 'HEAD');
    expect(opRemote()).toEqual([]);
    expect(status).not.toBe(0);
    expect(out).toContain('cannot be read');
  });

  /** A refusal on this stdin, before the gate started. */
  const refusedBeforehand = (input: string | null, text: string) => {
    const { hook, poortLiep } = setup();
    const { status, out } = hook(input);
    expect({ status, out }).toMatchObject({ status: 1 });
    expect(out).toContain(text);
    expect(poortLiep()).toBe(false);
  };

  test('a line that is not in the form git writes: refused without running the gate', () => {
    refusedBeforehand('refs/heads/feat/a only\n', 'the outgoing refs from git cannot be read');
  });

  test('an outgoing ref that does not exist: refused without running the gate', () => {
    const line = `refs/heads/gone ${'a'.repeat(40)} refs/heads/gone ${'0'.repeat(40)}\n`;
    refusedBeforehand(line, 'HEAD or an outgoing ref cannot be read');
  });

  test('a stdin that fails on reading: refused without running the gate', () => {
    refusedBeforehand(null, 'the outgoing refs from git cannot be read');
  });

  test('no outgoing refs (git has nothing to push): the gate runs and HEAD stays guarded', () => {
    const { hook, duringTheGate, poortLiep } = setup();
    expect(hook('')).toMatchObject({ status: 0 });
    expect(poortLiep()).toBe(true);
    duringTheGate(['switch', '-q', '-c', 'feat/b']);
    expect(hook('')).toMatchObject({ status: 1 });
  });

  test('a detached HEAD, a tag on an older commit and a deleted remote branch still go through', () => {
    const { git, attemptQuery, opRemote } = setup();
    git('tag', '-a', 'v1', '-m', 'v1');
    git('commit', '-q', '--allow-empty', '-m', 'second');
    git('switch', '-q', '--detach');
    expect(attemptQuery('push', 'origin', 'HEAD:refs/heads/feat/c')).toMatchObject({ status: 0 });
    expect(attemptQuery('push', 'origin', 'v1')).toMatchObject({ status: 0 });
    expect(attemptQuery('push', 'origin', ':feat/c')).toMatchObject({ status: 0 });
    expect(opRemote()).toEqual([]);
  });
});
