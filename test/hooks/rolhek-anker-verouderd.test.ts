import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import * as authority from '../../rails/hooks/lib/runner-authority.mjs';
import { GIT_ENV } from '../support/git-env.ts';

// Lesson #888: the role gate rightly refuses `pnpm pr:reply|merge|log` when the anchor lags after a merge on main,
// but the message (only `script.basis`) is then incomprehensible. Owner decision: keep refusing, explain it.
// Tests before the fix: `ankerVerouderd(root, basis)` in runner-authority.mjs and the ctx field `ankerVerouderd` in
// rolhek.mjs.
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));
const HINT = 'the anchor is behind origin/main';
// CHANGED (spec github-route, ADR 0120, R-TEST-02): `pr:reply` replaces the close script.
const REPLY = 'pnpm pr:reply 860 12 body.txt';
const MERGE = 'pnpm pr:merge 860';

interface Options {
  agent?: string;
  kitTrusted?: boolean;
  mergeTrusted?: boolean;
  anchorStale?: boolean | (() => boolean);
  cwd?: string;
}

interface Base {
  sha: string;
  read?: (rel: string) => string | null;
}

function verdictOf(command: string, options: Options = {}) {
  const ctx = {
    root: '/repo',
    cwd: options.cwd ?? '/repo',
    config,
    read: () => null,
    committed: () => false,
    isDir: () => false,
    branch: 'feat/x',
    kitTrusted: options.kitTrusted ?? true,
    mergeTrusted: options.mergeTrusted ?? true,
  };
  if (options.anchorStale !== undefined) Object.assign(ctx, { anchorStale: options.anchorStale });
  return decide({ tool_name: 'Bash', tool_input: { command }, agent_type: options.agent ?? '' }, ctx);
}

describe('anker-verouderd: the message of the role gate', () => {
  test('pr:reply, not trusted, anchor stale: deny with the hint, never allow', () => {
    const decision = verdictOf(REPLY, { kitTrusted: false, mergeTrusted: false, anchorStale: true });
    const text = decision.deny.join('; ');
    expect(text).toContain(HINT);
    expect(text).toContain('new session');
    expect(text).toContain('/clear');
    expect(decision.allow).not.toBe(true);
  });

  test('pr:reply, not trusted, ankerVerouderd false: deny without the hint', () => {
    const decision = verdictOf(REPLY, { kitTrusted: false, mergeTrusted: false, anchorStale: false });
    expect(decision.deny.length).toBeGreaterThan(0);
    expect(decision.deny.join('; ')).not.toContain(HINT);
    expect(decision.allow).not.toBe(true);
  });

  test('pr:reply, not trusted, without the field: deny without the hint', () => {
    const decision = verdictOf(REPLY, { kitTrusted: false, mergeTrusted: false });
    expect(decision.deny.length).toBeGreaterThan(0);
    expect(decision.deny.join('; ')).not.toContain(HINT);
    expect(decision.allow).not.toBe(true);
  });

  test('pr:merge, not trusted, anchor stale: the same hint', () => {
    const decision = verdictOf(MERGE, { mergeTrusted: false, anchorStale: true });
    const text = decision.deny.join('; ');
    expect(text).toContain(HINT);
    expect(text).toContain('new session');
    expect(text).toContain('/clear');
    expect(decision.allow).not.toBe(true);
  });

  test('ankerVerouderd as a function that returns true: the hint too', () => {
    const decision = verdictOf(REPLY, { kitTrusted: false, mergeTrusted: false, anchorStale: () => true });
    expect(decision.deny.join('; ')).toContain(HINT);
    expect(decision.allow).not.toBe(true);
  });

  test('a developer gets no hint: that stays the subagent refusal', () => {
    const decision = verdictOf(REPLY, {
      agent: 'developer',
      kitTrusted: false,
      mergeTrusted: false,
      anchorStale: true,
    });
    expect(decision.deny.join('; ')).toContain('Only the main session answers a bot thread via pnpm pr:reply');
    expect(decision.deny.join('; ')).not.toContain(HINT);
  });

  test('review K1: outside the repo root no hint, because then the cwd is the reason', () => {
    const decision = verdictOf(REPLY, {
      kitTrusted: false,
      mergeTrusted: false,
      anchorStale: true,
      cwd: '/repo/sub',
    });
    expect(decision.deny.length).toBeGreaterThan(0);
    expect(decision.deny.join('; ')).not.toContain(HINT);
  });
});

describe('anker-verouderd: ankerVerouderd(root, basis) against real git', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  function git(cwd: string, ...args: string[]): string {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
    if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
    return result.stdout.trim();
  }

  function write(root: string, rel: string, text: string) {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), text);
  }

  function commit(root: string, rel: string, content: { text: string; notice: string }): string {
    const { text, notice } = content;
    write(root, rel, text);
    git(root, 'add', '--', rel);
    git(root, 'commit', '-q', '-m', notice);
    return git(root, 'rev-parse', 'HEAD');
  }

  /** Commit A on main with scripts/x.mjs and package.json; returns root and sha of A. */
  function repoWithA() {
    const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'anker-verouderd-')));
    dirs.push(root);
    git(root, 'init', '-q', '-b', 'main');
    write(root, 'scripts/x.mjs', 'a\n');
    write(root, 'package.json', '{}\n');
    git(root, 'add', '--', 'scripts/x.mjs', 'package.json');
    git(root, 'commit', '-q', '-m', 'A');
    return { root, a: git(root, 'rev-parse', 'HEAD') };
  }

  function origin(root: string, sha: string) {
    git(root, 'update-ref', 'refs/remotes/origin/main', sha);
  }

  function outdated(root: string, base: Base | null, mode?: 'merge' | 'kit'): unknown {
    expect(authority).toHaveProperty('ankerVerouderd');
    const fn: unknown = Reflect.get(authority, 'ankerVerouderd');
    expect(typeof fn, 'ankerVerouderd is a function').toBe('function');
    const args = mode === undefined ? [root, base] : [root, base, mode];
    return typeof fn === 'function' ? Reflect.apply(fn, authority, args) : null;
  }

  /** Anchor A, origin/main B that changes scripts, HEAD B, clean worktree: the main case of #888. */
  function lagging() {
    const { root, a } = repoWithA();
    origin(root, commit(root, 'scripts/x.mjs', { text: 'b\n', notice: 'B' }));
    return { root, a };
  }

  test('review K2: an own git in node_modules/.bin: false (a new anchor does not help then)', () => {
    const { root, a } = lagging();
    write(root, 'node_modules/.bin/git', '#!/bin/sh\n');
    expect(outdated(root, { sha: a })).toBe(false);
  });

  test('review K3: merge without mode niet-kritiek in the anchor: false; with the mode: true', () => {
    const { root, a } = lagging();
    const without = { sha: a, read: () => JSON.stringify({ merge: 'uit' }) };
    const withIt = { sha: a, read: () => JSON.stringify({ merge: 'niet-kritiek' }) };
    expect(outdated(root, without, 'merge')).toBe(false);
    expect(outdated(root, withIt, 'merge')).toBe(true);
  });

  test('anchor A, origin/main B (changes scripts), HEAD B, clean worktree: true', () => {
    const { root, a } = repoWithA();
    const b = commit(root, 'scripts/x.mjs', { text: 'b\n', notice: 'B' });
    origin(root, b);
    expect(outdated(root, { sha: a })).toBe(true);
  });

  test('anchor A, origin/main A: false (the anchor is not behind)', () => {
    const { root, a } = repoWithA();
    commit(root, 'scripts/x.mjs', { text: 'b\n', notice: 'B' });
    origin(root, a);
    expect(outdated(root, { sha: a })).toBe(false);
  });

  test('anchor A, origin/main B, HEAD B with a local uncommitted change in scripts: false', () => {
    const { root, a } = repoWithA();
    const b = commit(root, 'scripts/x.mjs', { text: 'b\n', notice: 'B' });
    origin(root, b);
    write(root, 'scripts/x.mjs', 'local\n');
    expect(outdated(root, { sha: a })).toBe(false);
  });

  test('anchor A, origin/main B, HEAD a branch on B with an own commit in rails: false', () => {
    const { root, a } = repoWithA();
    const b = commit(root, 'scripts/x.mjs', { text: 'b\n', notice: 'B' });
    origin(root, b);
    git(root, 'checkout', '-q', '-b', 'feat/own');
    commit(root, 'rails/y.mjs', { text: 'y\n', notice: 'own' });
    expect(outdated(root, { sha: a })).toBe(false);
  });

  test('base null: false', () => {
    const { root } = repoWithA();
    const b = commit(root, 'scripts/x.mjs', { text: 'b\n', notice: 'B' });
    origin(root, b);
    expect(outdated(root, null)).toBe(false);
  });
});
