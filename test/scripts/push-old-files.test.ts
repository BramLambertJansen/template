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
const ENV = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
const HEADER = '✗ gate:push: push refused: skill, agent or hook files differ from the commit. Nothing was pushed.';
const LAST =
  'See "Branch switches in a sandbox" in docs/operations/agent-walkthrough.md; without the owner: stop and report.';
const restore = (filePath: string) => `  ${filePath}: restore it (owner approval), or commit your change`;
const remove = (filePath: string) =>
  `  ${filePath}: gone from the commit, delete it (in a sandbox: the owner), or commit it if it is new`;
const SKILL = '.claude/skills/a/SKILL.md';
const AGENT = '.claude/agents/een agent é.md';
const HOOK = '.claude/hooks/guard.mjs';
const SETTINGS = '.claude/settings.json';

afterEach(() => {
  for (const dir of DIRS.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function program(file: string, lines: readonly string[]) {
  writeFileSync(file, `${['#!/bin/sh', ...lines].join('\n')}\n`);
  chmodSync(file, 0o755);
}

function setup() {
  const dir = mkdtempSync(path.join(tmpdir(), 'push-old-files-'));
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
  const write = (filePath: string, text: string) => {
    mkdirSync(path.dirname(path.join(work, filePath)), { recursive: true });
    writeFileSync(path.join(work, filePath), text);
  };
  git('init', '-q', '--bare', path.join(dir, 'remote.git'));
  git('init', '-q', '-b', 'feat/a');
  git('remote', 'add', 'origin', path.join(dir, 'remote.git'));
  copyFileSync(path.join(REPO, 'lefthook.yml'), path.join(work, 'lefthook.yml'));
  for (const filePath of [SKILL, AGENT, HOOK, SETTINGS, 'readme.md']) write(filePath, 'committed\n');
  git('add', 'lefthook.yml', '.claude', 'readme.md');
  git('commit', '-qm', 'base');
  program(path.join(work, '.git/hooks/pre-push'), [
    `exec "${path.join(REPO, 'node_modules/.bin/lefthook')}" run pre-push --no-tty --no-auto-install "$@"`,
  ]);
  writeFileSync(
    path.join(work, 'scripts/kit/gate-fast.mjs'),
    `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(port)}, '');\n`,
  );
  /** gate-push.mjs as the hook starts it, with nothing on stdin. */
  const hook = () => {
    const r = spawnSync(process.execPath, [path.join(REPO, 'scripts/kit/gate-push.mjs')], {
      cwd: work,
      env: { ...env, GATE_PUSH_REFS: '1' },
      encoding: 'utf8',
      input: '',
    });
    return { status: r.status, out: `${r.stdout}${r.stderr}` };
  };
  const push = (ref = 'HEAD') => attemptQuery('push', 'origin', ref);
  const opRemote = () => git('ls-remote', '--heads', 'origin').split('\n').filter(Boolean);
  const gone = (filePath: string) => {
    unlinkSync(path.join(work, filePath));
  };
  return { work, git, write, gone, push, hook, opRemote, poortLiep: () => existsSync(port) };
}

/** A refused push: the remote stays empty and the gate never started. */
function refused({ push, opRemote, poortLiep }: ReturnType<typeof setup>) {
  const { status, out } = push();
  expect(opRemote(), out).toEqual([]);
  expect(status).not.toBe(0);
  expect(out).toContain(HEADER);
  expect(out).toContain(LAST);
  expect(poortLiep()).toBe(false);
  return out;
}

/** A push that goes through, after the gate. */
function continued({ push, opRemote, poortLiep }: ReturnType<typeof setup>) {
  const { status, out } = push();
  expect({ status, out }).toMatchObject({ status: 0 });
  expect(poortLiep()).toBe(true);
  expect(opRemote()).toHaveLength(1);
  return out;
}

describe('push-old-files: skill, agent and hook files that differ from the pushed commit', () => {
  test('a changed file under .claude/skills, .claude/agents or .claude/hooks stops the push before the checks and is named', () => {
    const repo = setup();
    for (const filePath of [SKILL, AGENT, HOOK]) repo.write(filePath, 'old\n');
    const out = refused(repo);
    for (const filePath of [SKILL, AGENT, HOOK]) expect(out).toContain(restore(filePath));
  });

  test('an untracked file there that an earlier commit of the branch held stops the push, and its line says to delete it', () => {
    const repo = setup();
    repo.git('rm', '-q', HOOK);
    repo.git('commit', '-qm', 'drop the hook');
    repo.write(HOOK, 'committed\n');
    expect(refused(repo)).toContain(remove(HOOK));
  });

  test('a new untracked file there does not stop the push', () => {
    const repo = setup();
    repo.write('.claude/skills/new/SKILL.md', 'new\n');
    continued(repo);
  });

  test('a file there that is gone from disk but still in the commit stops the push and is named', () => {
    const repo = setup();
    repo.gone(SKILL);
    expect(refused(repo)).toContain(restore(SKILL));
  });

  test('a changed .claude/settings.json is named in a warning and the checks go on', () => {
    const repo = setup();
    repo.write(SETTINGS, 'old\n');
    expect(continued(repo)).toMatch(/⚠ gate:push: \.claude\/settings\.json differs from the commit/);
  });

  test('changed files elsewhere do not stop the push', () => {
    const repo = setup();
    repo.write('readme.md', 'changed\n');
    repo.write('.claude/repo.md', 'new\n');
    continued(repo);
  });

  test('a push that only deletes a remote branch goes on', () => {
    const repo = setup();
    expect(repo.push('HEAD:refs/heads/feat/c')).toMatchObject({ status: 0 });
    repo.write(SKILL, 'old\n');
    const { status, out } = repo.push(':feat/c');
    expect({ status, out }).toMatchObject({ status: 0 });
    expectAbsent(out, /push refused/, { recognizes: [HEADER], allows: ['[deleted]'] });
    expect(repo.opRemote()).toEqual([]);
  });

  test('a git status that cannot be read stops the push', () => {
    const { work, hook, poortLiep } = setup();
    writeFileSync(path.join(work, '.git/index'), 'not an index');
    const { status, out } = hook();
    expect({ status, out }).toMatchObject({ status: 1 });
    expect(out).toContain('push refused: git status cannot be read. Nothing was pushed.');
    expect(poortLiep()).toBe(false);
  });

  test('a history that cannot be read stops the push and is named as the cause', () => {
    const { work, git, write, hook, poortLiep } = setup();
    const old = git('rev-parse', 'HEAD');
    git('commit', '-q', '--allow-empty', '-m', 'second');
    write('.claude/skills/new/SKILL.md', 'new\n');
    unlinkSync(path.join(work, '.git/objects', old.slice(0, 2), old.slice(2)));
    const { status, out } = hook();
    expect({ status, out }).toMatchObject({ status: 1 });
    expect(out).toContain(
      'push refused: git history cannot be read for .claude/skills/new/SKILL.md. Nothing was pushed.',
    );
    expect(poortLiep()).toBe(false);
  });
});
