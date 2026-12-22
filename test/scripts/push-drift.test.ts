import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
const ENV = Object.fromEntries(Object.entries(process.env).filter(([naam]) => !naam.startsWith('GIT_')));

afterEach(() => {
  for (const dir of DIRS.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function programma(bestand: string, regels: readonly string[]) {
  writeFileSync(bestand, `${['#!/bin/sh', ...regels].join('\n')}\n`);
  chmodSync(bestand, 0o755);
}

function opzet() {
  const dir = mkdtempSync(path.join(tmpdir(), 'push-drift-'));
  DIRS.push(dir);
  const werk = path.join(dir, 'werk');
  const bin = path.join(dir, 'bin');
  const poort = path.join(dir, 'gate-ran');
  mkdirSync(path.join(werk, 'scripts/kit'), { recursive: true });
  mkdirSync(bin);
  programma(path.join(bin, 'mise'), ['while [ "$1" != "--" ]; do shift; done', 'shift', 'exec "$@"']);
  programma(path.join(bin, 'pnpm'), [`exec "${process.execPath}" "${path.join(REPO, 'scripts/kit/gate-push.mjs')}"`]);
  const env = {
    ...ENV,
    PATH: `${bin}:${process.env['PATH'] ?? ''}`,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
  };
  const probeer = (...args: string[]) => {
    const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args], {
      cwd: werk,
      env,
      encoding: 'utf8',
    });
    return { status: r.status, uit: `${r.stdout}${r.stderr}` };
  };
  const git = (...args: string[]) => {
    const { status, uit } = probeer(...args);
    if (status !== 0) throw new Error(`git ${args.join(' ')}: ${uit}`);
    return uit.trim();
  };
  git('init', '-q', '--bare', path.join(dir, 'remote.git'));
  git('init', '-q', '-b', 'feat/a');
  git('remote', 'add', 'origin', path.join(dir, 'remote.git'));
  copyFileSync(path.join(REPO, 'lefthook.yml'), path.join(werk, 'lefthook.yml'));
  git('add', 'lefthook.yml');
  git('commit', '-qm', 'base');
  programma(path.join(werk, '.git/hooks/pre-push'), [
    `exec "${path.join(REPO, 'node_modules/.bin/lefthook')}" run pre-push --no-tty --no-auto-install "$@"`,
  ]);
  /** What happens in the checkout while the gate runs. */
  const tijdensDePoort = (...opdrachten: string[][]) => {
    const vast = ['-c', 'user.name=t', '-c', 'user.email=t@example.test'];
    writeFileSync(
      path.join(werk, 'scripts/kit/gate-fast.mjs'),
      [
        "import { execFileSync } from 'node:child_process';",
        "import { writeFileSync } from 'node:fs';",
        `writeFileSync(${JSON.stringify(poort)}, '');`,
        ...opdrachten.map((args) => `execFileSync('git', ${JSON.stringify([...vast, ...args])});`),
      ].join('\n'),
    );
  };
  tijdensDePoort();
  const opRemote = () => git('ls-remote', '--heads', 'origin').split('\n').filter(Boolean);
  return { werk, git, probeer, tijdensDePoort, opRemote, poortLiep: () => existsSync(poort) };
}

describe('push-drift (lesson #1517): a push whose checkout moved during the gate', () => {
  test('an unchanged checkout pushes the checked commit', () => {
    const { git, probeer, opRemote, poortLiep } = opzet();
    const { status, uit } = probeer('push', 'origin', 'HEAD');
    expect({ status, uit }).toMatchObject({ status: 0 });
    expect(poortLiep()).toBe(true);
    expect(opRemote()).toEqual([`${git('rev-parse', 'HEAD')}\trefs/heads/feat/a`]);
  });

  test('another branch at the same commit: refused, the remote stays as it was', () => {
    const { probeer, tijdensDePoort, opRemote } = opzet();
    tijdensDePoort(['switch', '-q', '-c', 'feat/b']);
    const { status, uit } = probeer('push', 'origin', 'HEAD');
    expect(opRemote()).toEqual([]);
    expect(status).not.toBe(0);
    expect(uit).toMatch(/refs\/heads\/feat\/a.*refs\/heads\/feat\/b/);
  });

  test('a new commit on the same branch: refused, the remote stays as it was', () => {
    const { probeer, tijdensDePoort, opRemote } = opzet();
    tijdensDePoort(['commit', '-q', '--allow-empty', '-m', 'from another session']);
    const { status, uit } = probeer('push', 'origin', 'HEAD');
    expect(opRemote()).toEqual([]);
    expect(status).not.toBe(0);
    expect(uit).toContain('moved during the check');
  });

  test('the pushed branch moves while HEAD points elsewhere at the same commit: refused', () => {
    const { git, probeer, tijdensDePoort, opRemote } = opzet();
    git('switch', '-q', '-c', 'feat/b');
    const ander = git('commit-tree', '-m', 'other', 'HEAD^{tree}');
    tijdensDePoort(['update-ref', 'refs/heads/feat/a', ander]);
    const { status } = probeer('push', 'origin', 'feat/a');
    expect(opRemote()).toEqual([]);
    expect(status).not.toBe(0);
  });

  test('a branch that is not the checked commit: refused before the slow work', () => {
    const { git, probeer, opRemote, poortLiep } = opzet();
    git('switch', '-q', '-c', 'feat/b');
    git('commit', '-q', '--allow-empty', '-m', 'only on b');
    const { status, uit } = probeer('push', 'origin', 'feat/a');
    expect(opRemote()).toEqual([]);
    expect(status).not.toBe(0);
    expect(uit).toContain('refs/heads/feat/a');
    expect(poortLiep()).toBe(false);
  });

  test('a HEAD that cannot be read after the gate: refused', () => {
    const { probeer, tijdensDePoort, opRemote } = opzet();
    tijdensDePoort(['symbolic-ref', 'HEAD', 'refs/heads/gone']);
    const { status, uit } = probeer('push', 'origin', 'HEAD');
    expect(opRemote()).toEqual([]);
    expect(status).not.toBe(0);
    expect(uit).toContain('cannot be read');
  });

  test('a detached HEAD, a tag on an older commit and a deleted remote branch still go through', () => {
    const { git, probeer, opRemote } = opzet();
    git('tag', '-a', 'v1', '-m', 'v1');
    git('commit', '-q', '--allow-empty', '-m', 'second');
    git('switch', '-q', '--detach');
    expect(probeer('push', 'origin', 'HEAD:refs/heads/feat/c')).toMatchObject({ status: 0 });
    expect(probeer('push', 'origin', 'v1')).toMatchObject({ status: 0 });
    expect(probeer('push', 'origin', ':feat/c')).toMatchObject({ status: 0 });
    expect(opRemote()).toEqual([]);
  });
});
