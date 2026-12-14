import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import * as authority from '../../rails/hooks/lib/runner-authority.mjs';

// Lesson #888: the role gate rightly refuses `pnpm pr:resolve|merge|log` when the anchor lags after a merge on main,
// but the message (only `script.basis`) is then incomprehensible. Owner decision: keep refusing, explain it.
// Tests before the fix: `ankerVerouderd(root, basis)` in runner-authority.mjs and the ctx field `ankerVerouderd` in
// rolhek.mjs.
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));
const HINT = 'the anchor is behind origin/main';
const RESOLVE = 'pnpm pr:resolve 860';
const MERGE = 'pnpm pr:merge 860';

interface Opties {
  agent?: string;
  kitTrusted?: boolean;
  mergeTrusted?: boolean;
  ankerVerouderd?: boolean | (() => boolean);
  cwd?: string;
}

interface Basis {
  sha: string;
  read?: (rel: string) => string | null;
}

function beslis(command: string, opties: Opties = {}) {
  const ctx = {
    root: '/repo',
    cwd: opties.cwd ?? '/repo',
    config,
    read: () => null,
    committed: () => false,
    isDir: () => false,
    branch: 'feat/x',
    kitTrusted: opties.kitTrusted ?? true,
    mergeTrusted: opties.mergeTrusted ?? true,
  };
  if (opties.ankerVerouderd !== undefined) Object.assign(ctx, { ankerVerouderd: opties.ankerVerouderd });
  return decide({ tool_name: 'Bash', tool_input: { command }, agent_type: opties.agent ?? '' }, ctx);
}

describe('anker-verouderd: the message of the role gate', () => {
  test('pr:resolve, not trusted, anchor stale: deny with the hint, never allow', () => {
    const decision = beslis(RESOLVE, { kitTrusted: false, mergeTrusted: false, ankerVerouderd: true });
    const tekst = decision.deny.join('; ');
    expect(tekst).toContain(HINT);
    expect(tekst).toContain('new session');
    expect(tekst).toContain('/clear');
    expect(decision.allow).not.toBe(true);
  });

  test('pr:resolve, not trusted, ankerVerouderd false: deny without the hint', () => {
    const decision = beslis(RESOLVE, { kitTrusted: false, mergeTrusted: false, ankerVerouderd: false });
    expect(decision.deny.length).toBeGreaterThan(0);
    expect(decision.deny.join('; ')).not.toContain(HINT);
    expect(decision.allow).not.toBe(true);
  });

  test('pr:resolve, not trusted, without the field: deny without the hint', () => {
    const decision = beslis(RESOLVE, { kitTrusted: false, mergeTrusted: false });
    expect(decision.deny.length).toBeGreaterThan(0);
    expect(decision.deny.join('; ')).not.toContain(HINT);
    expect(decision.allow).not.toBe(true);
  });

  test('pr:merge, not trusted, anchor stale: the same hint', () => {
    const decision = beslis(MERGE, { mergeTrusted: false, ankerVerouderd: true });
    const tekst = decision.deny.join('; ');
    expect(tekst).toContain(HINT);
    expect(tekst).toContain('new session');
    expect(tekst).toContain('/clear');
    expect(decision.allow).not.toBe(true);
  });

  test('ankerVerouderd as a function that returns true: the hint too', () => {
    const decision = beslis(RESOLVE, { kitTrusted: false, mergeTrusted: false, ankerVerouderd: () => true });
    expect(decision.deny.join('; ')).toContain(HINT);
    expect(decision.allow).not.toBe(true);
  });

  test('a developer gets no hint: that stays the subagent refusal', () => {
    const decision = beslis(RESOLVE, {
      agent: 'developer',
      kitTrusted: false,
      mergeTrusted: false,
      ankerVerouderd: true,
    });
    expect(decision.deny.join('; ')).toContain('Only the main session resolves conversations via pnpm pr:resolve');
    expect(decision.deny.join('; ')).not.toContain(HINT);
  });

  test('review K1: outside the repo root no hint, because then the cwd is the reason', () => {
    const decision = beslis(RESOLVE, {
      kitTrusted: false,
      mergeTrusted: false,
      ankerVerouderd: true,
      cwd: '/repo/sub',
    });
    expect(decision.deny.length).toBeGreaterThan(0);
    expect(decision.deny.join('; ')).not.toContain(HINT);
  });
});

describe('anker-verouderd: ankerVerouderd(root, basis) against real git', () => {
  const GIT_ENV = {
    GIT_AUTHOR_NAME: 't',
    GIT_AUTHOR_EMAIL: 't@example.com',
    GIT_COMMITTER_NAME: 't',
    GIT_COMMITTER_EMAIL: 't@example.com',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_SYSTEM: '/dev/null',
  };
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  function git(cwd: string, ...args: string[]): string {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
    if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
    return result.stdout.trim();
  }

  function schrijf(root: string, rel: string, tekst: string) {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), tekst);
  }

  function commit(root: string, rel: string, inhoud: { tekst: string; bericht: string }): string {
    const { tekst, bericht } = inhoud;
    schrijf(root, rel, tekst);
    git(root, 'add', '--', rel);
    git(root, 'commit', '-q', '-m', bericht);
    return git(root, 'rev-parse', 'HEAD');
  }

  /** Commit A on main with scripts/x.mjs and package.json; returns root and sha of A. */
  function repoMetA() {
    const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'anker-verouderd-')));
    dirs.push(root);
    git(root, 'init', '-q', '-b', 'main');
    schrijf(root, 'scripts/x.mjs', 'a\n');
    schrijf(root, 'package.json', '{}\n');
    git(root, 'add', '--', 'scripts/x.mjs', 'package.json');
    git(root, 'commit', '-q', '-m', 'A');
    return { root, a: git(root, 'rev-parse', 'HEAD') };
  }

  function origin(root: string, sha: string) {
    git(root, 'update-ref', 'refs/remotes/origin/main', sha);
  }

  function verouderd(root: string, basis: Basis | null, modus?: 'merge' | 'kit'): unknown {
    expect(authority).toHaveProperty('ankerVerouderd');
    const functie: unknown = Reflect.get(authority, 'ankerVerouderd');
    expect(typeof functie, 'ankerVerouderd is a function').toBe('function');
    const args = modus === undefined ? [root, basis] : [root, basis, modus];
    return typeof functie === 'function' ? Reflect.apply(functie, authority, args) : null;
  }

  /** Anchor A, origin/main B that changes scripts, HEAD B, clean worktree: the main case of #888. */
  function achterlopend() {
    const { root, a } = repoMetA();
    origin(root, commit(root, 'scripts/x.mjs', { tekst: 'b\n', bericht: 'B' }));
    return { root, a };
  }

  test('review K2: an own git in node_modules/.bin: false (a new anchor does not help then)', () => {
    const { root, a } = achterlopend();
    schrijf(root, 'node_modules/.bin/git', '#!/bin/sh\n');
    expect(verouderd(root, { sha: a })).toBe(false);
  });

  test('review K3: merge without mode niet-kritiek in the anchor: false; with the mode: true', () => {
    const { root, a } = achterlopend();
    const zonder = { sha: a, read: () => JSON.stringify({ merge: 'uit' }) };
    const met = { sha: a, read: () => JSON.stringify({ merge: 'niet-kritiek' }) };
    expect(verouderd(root, zonder, 'merge')).toBe(false);
    expect(verouderd(root, met, 'merge')).toBe(true);
  });

  test('anchor A, origin/main B (changes scripts), HEAD B, clean worktree: true', () => {
    const { root, a } = repoMetA();
    const b = commit(root, 'scripts/x.mjs', { tekst: 'b\n', bericht: 'B' });
    origin(root, b);
    expect(verouderd(root, { sha: a })).toBe(true);
  });

  test('anchor A, origin/main A: false (the anchor is not behind)', () => {
    const { root, a } = repoMetA();
    commit(root, 'scripts/x.mjs', { tekst: 'b\n', bericht: 'B' });
    origin(root, a);
    expect(verouderd(root, { sha: a })).toBe(false);
  });

  test('anchor A, origin/main B, HEAD B with a local uncommitted change in scripts: false', () => {
    const { root, a } = repoMetA();
    const b = commit(root, 'scripts/x.mjs', { tekst: 'b\n', bericht: 'B' });
    origin(root, b);
    schrijf(root, 'scripts/x.mjs', 'local\n');
    expect(verouderd(root, { sha: a })).toBe(false);
  });

  test('anchor A, origin/main B, HEAD a branch on B with an own commit in rails: false', () => {
    const { root, a } = repoMetA();
    const b = commit(root, 'scripts/x.mjs', { tekst: 'b\n', bericht: 'B' });
    origin(root, b);
    git(root, 'checkout', '-q', '-b', 'feat/own');
    commit(root, 'rails/y.mjs', { tekst: 'y\n', bericht: 'own' });
    expect(verouderd(root, { sha: a })).toBe(false);
  });

  test('base null: false', () => {
    const { root } = repoMetA();
    const b = commit(root, 'scripts/x.mjs', { tekst: 'b\n', bericht: 'B' });
    origin(root, b);
    expect(verouderd(root, null)).toBe(false);
  });
});
