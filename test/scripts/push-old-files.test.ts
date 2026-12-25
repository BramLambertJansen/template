import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence.ts';

// Lessons #1741 and #1747: a sandbox left old skill, agent or hook files in the worktree, and that showed only as red
// tests after minutes. These tests run a real `git push` to a local bare remote through the real lefthook.yml and
// gate-push.mjs, as push-drift.test.ts does; only the fixture's own gate:fast is empty.
const REPO = path.resolve(import.meta.dirname, '../..');
const DIRS: string[] = [];
// A hook runs with GIT_DIR and the like set; those would point the fixture at this repository.
const ENV = Object.fromEntries(Object.entries(process.env).filter(([naam]) => !naam.startsWith('GIT_')));
const HEADER = '✗ gate:push: push refused: skill, agent or hook files differ from the commit. Nothing was pushed.';
const LAST =
  'See "Branch switches in a sandbox" in docs/operations/agent-doorloop.md; without the owner: stop and report.';
const restore = (pad: string) => `  ${pad}: restore it (owner approval), or commit your change`;
const remove = (pad: string) =>
  `  ${pad}: gone from the commit, delete it (in a sandbox: the owner), or commit it if it is new`;
const SKILL = '.claude/skills/a/SKILL.md';
const AGENT = '.claude/agents/een agent é.md';
const HOOK = '.claude/hooks/guard.mjs';
const SETTINGS = '.claude/settings.json';

afterEach(() => {
  for (const dir of DIRS.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function programma(bestand: string, regels: readonly string[]) {
  writeFileSync(bestand, `${['#!/bin/sh', ...regels].join('\n')}\n`);
  chmodSync(bestand, 0o755);
}

function opzet() {
  const dir = mkdtempSync(path.join(tmpdir(), 'push-old-files-'));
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
  const schrijf = (pad: string, tekst: string) => {
    mkdirSync(path.dirname(path.join(werk, pad)), { recursive: true });
    writeFileSync(path.join(werk, pad), tekst);
  };
  git('init', '-q', '--bare', path.join(dir, 'remote.git'));
  git('init', '-q', '-b', 'feat/a');
  git('remote', 'add', 'origin', path.join(dir, 'remote.git'));
  copyFileSync(path.join(REPO, 'lefthook.yml'), path.join(werk, 'lefthook.yml'));
  for (const pad of [SKILL, AGENT, HOOK, SETTINGS, 'readme.md']) schrijf(pad, 'committed\n');
  git('add', 'lefthook.yml', '.claude', 'readme.md');
  git('commit', '-qm', 'base');
  programma(path.join(werk, '.git/hooks/pre-push'), [
    `exec "${path.join(REPO, 'node_modules/.bin/lefthook')}" run pre-push --no-tty --no-auto-install "$@"`,
  ]);
  writeFileSync(
    path.join(werk, 'scripts/kit/gate-fast.mjs'),
    `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(poort)}, '');\n`,
  );
  /** gate-push.mjs as the hook starts it, with nothing on stdin. */
  const hook = () => {
    const r = spawnSync(process.execPath, [path.join(REPO, 'scripts/kit/gate-push.mjs')], {
      cwd: werk,
      env: { ...env, GATE_PUSH_REFS: '1' },
      encoding: 'utf8',
      input: '',
    });
    return { status: r.status, uit: `${r.stdout}${r.stderr}` };
  };
  const push = (ref = 'HEAD') => probeer('push', 'origin', ref);
  const opRemote = () => git('ls-remote', '--heads', 'origin').split('\n').filter(Boolean);
  const weg = (pad: string) => {
    unlinkSync(path.join(werk, pad));
  };
  return { werk, git, schrijf, weg, push, hook, opRemote, poortLiep: () => existsSync(poort) };
}

/** A refused push: the remote stays empty and the gate never started. */
function geweigerd({ push, opRemote, poortLiep }: ReturnType<typeof opzet>) {
  const { status, uit } = push();
  expect(opRemote(), uit).toEqual([]);
  expect(status).not.toBe(0);
  expect(uit).toContain(HEADER);
  expect(uit).toContain(LAST);
  expect(poortLiep()).toBe(false);
  return uit;
}

/** A push that goes through, after the gate. */
function doorgegaan({ push, opRemote, poortLiep }: ReturnType<typeof opzet>) {
  const { status, uit } = push();
  expect({ status, uit }).toMatchObject({ status: 0 });
  expect(poortLiep()).toBe(true);
  expect(opRemote()).toHaveLength(1);
  return uit;
}

describe('push-old-files: skill, agent and hook files that differ from the pushed commit', () => {
  test('a changed file under .claude/skills, .claude/agents or .claude/hooks stops the push before the checks and is named', () => {
    const repo = opzet();
    for (const pad of [SKILL, AGENT, HOOK]) repo.schrijf(pad, 'old\n');
    const uit = geweigerd(repo);
    for (const pad of [SKILL, AGENT, HOOK]) expect(uit).toContain(restore(pad));
  });

  test('an untracked file there that an earlier commit of the branch held stops the push, and its line says to delete it', () => {
    const repo = opzet();
    repo.git('rm', '-q', HOOK);
    repo.git('commit', '-qm', 'drop the hook');
    repo.schrijf(HOOK, 'committed\n');
    expect(geweigerd(repo)).toContain(remove(HOOK));
  });

  test('a new untracked file there does not stop the push', () => {
    const repo = opzet();
    repo.schrijf('.claude/skills/new/SKILL.md', 'new\n');
    doorgegaan(repo);
  });

  test('a file there that is gone from disk but still in the commit stops the push and is named', () => {
    const repo = opzet();
    repo.weg(SKILL);
    expect(geweigerd(repo)).toContain(restore(SKILL));
  });

  test('a changed .claude/settings.json is named in a warning and the checks go on', () => {
    const repo = opzet();
    repo.schrijf(SETTINGS, 'old\n');
    expect(doorgegaan(repo)).toMatch(/⚠ gate:push: \.claude\/settings\.json differs from the commit/);
  });

  test('changed files elsewhere do not stop the push', () => {
    const repo = opzet();
    repo.schrijf('readme.md', 'changed\n');
    repo.schrijf('.claude/repo.md', 'new\n');
    doorgegaan(repo);
  });

  test('a push that only deletes a remote branch goes on', () => {
    const repo = opzet();
    expect(repo.push('HEAD:refs/heads/feat/c')).toMatchObject({ status: 0 });
    repo.schrijf(SKILL, 'old\n');
    const { status, uit } = repo.push(':feat/c');
    expect({ status, uit }).toMatchObject({ status: 0 });
    expectAbsent(uit, /push refused/, { recognizes: [HEADER], allows: ['[deleted]'] });
    expect(repo.opRemote()).toEqual([]);
  });

  test('a git status that cannot be read stops the push', () => {
    const { werk, hook, poortLiep } = opzet();
    writeFileSync(path.join(werk, '.git/index'), 'not an index');
    const { status, uit } = hook();
    expect({ status, uit }).toMatchObject({ status: 1 });
    expect(uit).toContain('push refused: git status cannot be read. Nothing was pushed.');
    expect(poortLiep()).toBe(false);
  });

  test('a history that cannot be read stops the push and is named as the cause', () => {
    const { werk, git, schrijf, hook, poortLiep } = opzet();
    const oud = git('rev-parse', 'HEAD');
    git('commit', '-q', '--allow-empty', '-m', 'second');
    schrijf('.claude/skills/new/SKILL.md', 'new\n');
    unlinkSync(path.join(werk, '.git/objects', oud.slice(0, 2), oud.slice(2)));
    const { status, uit } = hook();
    expect({ status, uit }).toMatchObject({ status: 1 });
    expect(uit).toContain(
      'push refused: git history cannot be read for .claude/skills/new/SKILL.md. Nothing was pushed.',
    );
    expect(poortLiep()).toBe(false);
  });
});
