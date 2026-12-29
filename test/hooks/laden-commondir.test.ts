import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { GIT_ENV } from '../support/git-env.ts';

// ADR 0083 point 1 (lesson #553), rolhek-vooraf/AC-5: a planted `.git/commondir` (in the main checkout it does not
// exist, the sandbox then masks the path with /dev/null) breaks every git call. The loader checks that before its
// first git call: it renames the path to `commondir.geplant-<tijd>`, calls no git and reports or blocks per event.
// A fake `git` at the front of PATH proves "no git call": it writes a marker file and returns exit 0.
const STUB_SOURCE = path.join(process.cwd(), '.claude/hooks');
const STUBS = ['rolhek', 'effect', 'werkstraat', 'meting', 'melding', 'statusregel', 'laden'];
const PLANTED = /^commondir\.geplant-\d+$/;
const IS_ROOT = process.getuid?.() === 0;
const dirs: string[] = [];
const repaired: string[] = [];

function tmp(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

function git(cwd: string, ...args: string[]): void {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
}

function copyStubs(root: string): void {
  mkdirSync(path.join(root, '.claude/hooks'), { recursive: true });
  for (const name of STUBS)
    copyFileSync(path.join(STUB_SOURCE, `${name}.mjs`), path.join(root, '.claude/hooks', `${name}.mjs`));
}

/** An anchor (any valid oid) so every hook, also the role gate and the status line, reaches git without network. */
function setAnchor(root: string): void {
  mkdirSync(path.join(root, '.claude/hooks/.cache'), { recursive: true });
  writeFileSync(path.join(root, '.claude/hooks/.cache/main'), 'a'.repeat(40) + '\n');
}

function newRepo(): string {
  const root = tmp('laden-cd-');
  git(root, 'init', '-q', '-b', 'main');
  copyStubs(root);
  setAnchor(root);
  return root;
}

/** An executable fake git that records every call in the marker file. */
function shim(): string {
  const dir = tmp('laden-cd-shim-');
  writeFileSync(path.join(dir, 'git'), '#!/bin/sh\necho "$@" >> "$GIT_MARKER"\nexit 0\n', { mode: 0o755 });
  return dir;
}

interface Outcome {
  status: number | null;
  stdout: string;
  stderr: string;
  marker: string;
}

function run(root: string, name: string, args: string[] = []): Outcome {
  const marker = path.join(tmp('laden-cd-marker-'), 'git-called');
  const result = spawnSync(process.execPath, [path.join(root, '.claude/hooks', `${name}.mjs`), ...args], {
    cwd: root,
    input: '',
    encoding: 'utf8',
    env: {
      ...process.env,
      ...GIT_ENV,
      PATH: `${shim()}${path.delimiter}${process.env['PATH'] ?? ''}`,
      GIT_MARKER: marker,
    },
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr, marker };
}

const gitDir = (root: string) => path.join(root, '.git');
const planted = (root: string) => readdirSync(gitDir(root)).filter((name) => PLANTED.test(name));
const plant = (root: string) => {
  writeFileSync(path.join(gitDir(root), 'commondir'), '../../elders\n');
};
const exists = (path: string) => {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
};

afterEach(() => {
  for (const path of repaired.splice(0)) {
    try {
      chmodSync(path, 0o755);
    } catch {
      // already cleaned up
    }
  }
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

type Kind = 'blokkeert' | 'meldt' | 'zwijgt';
const EVENTS: { name: string; args: string[]; kind: Kind }[] = [
  { name: 'rolhek', args: [], kind: 'blokkeert' },
  { name: 'rolhek', args: ['arbitrary'], kind: 'blokkeert' },
  { name: 'effect', args: ['pre'], kind: 'blokkeert' },
  { name: 'effect', args: ['post'], kind: 'blokkeert' },
  { name: 'effect', args: ['edit-post'], kind: 'blokkeert' },
  { name: 'effect', args: ['stop'], kind: 'blokkeert' },
  { name: 'effect', args: ['subagent-stop'], kind: 'blokkeert' },
  { name: 'werkstraat', args: ['post-edit'], kind: 'blokkeert' },
  { name: 'werkstraat', args: ['stop'], kind: 'blokkeert' },
  { name: 'werkstraat', args: ['subagent-stop'], kind: 'blokkeert' },
  { name: 'werkstraat', args: ['session-start'], kind: 'meldt' },
  { name: 'melding', args: [], kind: 'meldt' },
  { name: 'effect', args: ['subagent-start'], kind: 'meldt' },
  { name: 'effect', args: ['post-failure'], kind: 'meldt' },
  { name: 'meting', args: [], kind: 'zwijgt' },
  { name: 'statusregel', args: [], kind: 'zwijgt' },
];

/** Checks the outcome of one event on a planted commondir that could be renamed. */
function expectedRenamed(root: string, outcome: Outcome, kind: Kind): void {
  const fresh = planted(root);

  expect(existsSync(outcome.marker)).toBe(false);
  expect(exists(path.join(gitDir(root), 'commondir'))).toBe(false);
  expect(fresh).toHaveLength(1);
  const [name = ''] = fresh;
  if (kind === 'blokkeert') {
    expect(outcome.status).toBe(2);
    expect(outcome.stderr).toContain(name);
  } else if (kind === 'meldt') {
    expect(outcome.status).toBe(0);
    expect(outcome.stdout).toContain(name);
  } else {
    expect([outcome.status, outcome.stdout, outcome.stderr]).toStrictEqual([0, '', '']);
  }
}

describe('rolhek-vooraf/AC-5: laden: a planted .git/commondir is renamed, without a git call', () => {
  test.each(EVENTS)('plain file: $naam $args -> $soort', ({ name, args, kind }) => {
    const root = newRepo();
    plant(root);

    expectedRenamed(root, run(root, name, args), kind);
  });

  test('symlink as .git/commondir fails closed (rolhek and session-start)', () => {
    for (const { name, args, kind } of EVENTS.filter((e) => e.name === 'rolhek' || e.args[0] === 'session-start')) {
      const root = newRepo();
      writeFileSync(path.join(root, 'target'), 'x\n');
      symlinkSync(path.join(root, 'target'), path.join(gitDir(root), 'commondir'));

      expectedRenamed(root, run(root, name, args), kind);
    }
  });

  test('directory as .git/commondir fails closed (rolhek and session-start)', () => {
    for (const { name, args, kind } of EVENTS.filter((e) => e.name === 'rolhek' || e.args[0] === 'session-start')) {
      const root = newRepo();
      mkdirSync(path.join(gitDir(root), 'commondir'));

      expectedRenamed(root, run(root, name, args), kind);
    }
  });

  test.skipIf(IS_ROOT)('unreadable file (chmod 000) fails closed (rolhek and session-start)', () => {
    for (const { name, args, kind } of EVENTS.filter((e) => e.name === 'rolhek' || e.args[0] === 'session-start')) {
      const root = newRepo();
      plant(root);
      chmodSync(path.join(gitDir(root), 'commondir'), 0o000);

      expectedRenamed(root, run(root, name, args), kind);
    }
  });

  test.skipIf(IS_ROOT)('rename fails (.git read-only): rolhek blocks and names outside Claude Code', () => {
    const root = newRepo();
    plant(root);
    repaired.push(gitDir(root));
    chmodSync(gitDir(root), 0o555);

    const outcome = run(root, 'rolhek');
    chmodSync(gitDir(root), 0o755);

    expect(outcome.status).toBe(2);
    expect(outcome.stderr).toContain('outside Claude Code');
    expect(existsSync(outcome.marker)).toBe(false);
    expect(exists(path.join(gitDir(root), 'commondir'))).toBe(true);
    expect(planted(root)).toStrictEqual([]);
  });

  test.skipIf(IS_ROOT)('rename fails: session-start still reports and names outside Claude Code', () => {
    const root = newRepo();
    plant(root);
    repaired.push(gitDir(root));
    chmodSync(gitDir(root), 0o555);

    const outcome = run(root, 'werkstraat', ['session-start']);
    chmodSync(gitDir(root), 0o755);

    expect([outcome.status, existsSync(outcome.marker)]).toStrictEqual([0, false]);
    expect(outcome.stdout).toContain('outside Claude Code');
  });

  test.skipIf(IS_ROOT)('lstat gives EACCES (.git not searchable): no git call, rolhek blocks', () => {
    const root = newRepo();
    plant(root);
    repaired.push(gitDir(root));
    chmodSync(gitDir(root), 0o000);

    const outcome = run(root, 'rolhek');
    chmodSync(gitDir(root), 0o755);

    expect(outcome.status).toBe(2);
    expect(outcome.stderr).toContain('outside Claude Code');
    expect(existsSync(outcome.marker)).toBe(false);
  });

  test('without .git: the loader calls git and renames nothing', () => {
    const root = tmp('laden-cd-nogit-');
    copyStubs(root);
    setAnchor(root);

    const outcome = run(root, 'rolhek');

    expect(existsSync(path.join(root, '.git'))).toBe(false);
    expect(existsSync(outcome.marker)).toBe(true);
    expect(readdirSync(root).filter((name) => PLANTED.test(name))).toStrictEqual([]);
  });

  test('linked worktree: .git is a file, the loader calls git and renames nothing', () => {
    const main = newRepo();
    writeFileSync(path.join(main, 'README.md'), 'x\n');
    git(main, 'add', 'README.md');
    git(main, 'commit', '-q', '-m', 'init');
    const wt = path.join(tmp('laden-cd-wt-'), 'wt');
    git(main, 'worktree', 'add', '-q', '-b', 'feat/wt', wt);
    copyStubs(wt);
    setAnchor(wt);

    expect(lstatSync(path.join(wt, '.git')).isFile()).toBe(true);
    const outcome = run(wt, 'rolhek');

    expect(existsSync(outcome.marker)).toBe(true);
    expect(planted(main)).toStrictEqual([]);
    expect(readdirSync(path.join(gitDir(main), 'worktrees', 'wt')).filter((name) => PLANTED.test(name))).toStrictEqual(
      [],
    );
    expect(exists(path.join(gitDir(main), 'worktrees', 'wt', 'commondir'))).toBe(true);
  });

  test.each(EVENTS)('without .git/commondir: $naam $args calls git and renames nothing', ({ name, args }) => {
    const root = newRepo();

    const outcome = run(root, name, args);

    expect(existsSync(outcome.marker)).toBe(true);
    expect(planted(root)).toStrictEqual([]);
  });
});
