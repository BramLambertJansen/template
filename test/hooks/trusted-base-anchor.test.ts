import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { readAuthority } from '../../rails/hooks/lib/authority-context.mjs';
import { trustedRunner } from '../../rails/hooks/lib/runner-authority.mjs';
import { GIT_ENV } from '../support/git-env.ts';

// ADR 0045 point 3 (condition for points 8 and 9): the hooks read their trusted base from the anchor (the SHA the stub loader
// passes as RAILS_ANCHOR), checked against the hash of every object, and not from a local origin/main that an agent can
// redirect. Contract points A1 to A5. Remotes are local bare repos; the real network never takes part.
const STUB_SOURCE = path.join(process.cwd(), '.claude/hooks');
const ROLE_GATE_SCRIPT = path.join(process.cwd(), 'rails/hooks/role-gate.mjs');
const OBJECTS = '../../rails/hooks/lib/objects.mjs';
const dirs: string[] = [];

function tmp(prefix: string): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), prefix)));
  dirs.push(dir);
  return dir;
}

function gitIn(cwd: string, input: string, ...args: string[]): string {
  const result = spawnSync('git', args, { cwd, input, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
}

function git(cwd: string, ...args: string[]): string {
  return gitIn(cwd, '', ...args);
}

function write(dir: string, files: Record<string, string>) {
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), content);
  }
}

/** Writes the files, commits them and returns the SHA of the commit. */
function commit(dir: string, files: Record<string, string>, message = 'c'): string {
  write(dir, files);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '--allow-empty', '-m', message);
  return git(dir, 'rev-parse', 'HEAD');
}

function newRepo(): string {
  const dir = tmp('anchor-repo-');
  git(dir, 'init', '-q', '-b', 'main');
  return dir;
}

beforeEach(() => {
  // Outside a hook there is no anchor; a test that wants one sets it itself with vi.stubEnv.
  Reflect.deleteProperty(process.env, 'RAILS_ANCHOR');
});

afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

// ---------- forged objects (the same as test G in hooks-from-main.test.ts) ----------

type Entry = [mode: string, name: string, oid: string];

function treeBody(entries: Entry[]): Buffer {
  return Buffer.concat(
    entries.map(([mode, name, oid]) => Buffer.concat([Buffer.from(`${mode} ${name}\0`), Buffer.from(oid, 'hex')])),
  );
}

/** Replaces the loose object `oid` with another object; git reads a loose object without checking the hash. */
function forgeLoose(dir: string, oid: string, object: { type: string; body: Buffer }) {
  const { type, body } = object;
  const file = path.join(dir, '.git/objects', oid.slice(0, 2), oid.slice(2));
  // rmSync without force throws if the object is not loose; so the real object stays loose, never packed.
  expect(() => {
    rmSync(file);
  }, `${oid} must be a loose object`).not.toThrow();
  writeFileSync(file, deflateSync(Buffer.concat([Buffer.from(`${type} ${String(body.length)}\0`), body])));
}

function mktree(dir: string, entries: Entry[]): string {
  const lines = entries.map(([mode, name, oid]) => {
    const kind = mode === '40000' ? 'tree' : 'blob';
    return `${mode.padStart(6, '0')} ${kind} ${oid}\t${name}\n`;
  });
  return gitIn(dir, lines.join(''), 'mktree');
}

function hashObject(dir: string, text: string): string {
  const file = path.join(tmp('anchor-blob-'), 'blob');
  writeFileSync(file, text);
  return git(dir, 'hash-object', '-w', file);
}

// ---------- A1: trustedText ----------

type Reader = (root: string, sha: string, path: string) => string | null;
const isReader = (value: unknown): value is Reader => typeof value === 'function';
const MISSING = '<rails/hooks/lib/objects.mjs is missing or does not export trustedText>';

/** Loads trustedText dynamically, so a missing module shows as a failing assertion and not as an import error. */
async function trustedText(root: string, sha: string, path: string): Promise<string | null> {
  const loaded: unknown = await import(OBJECTS).catch(() => null);
  const found =
    typeof loaded === 'object' && loaded !== null
      ? Object.entries(loaded).find(([n]) => n === 'trustedText')
      : undefined;
  return isReader(found?.[1]) ? found[1](root, sha, path) : MISSING;
}

function a1Repo() {
  const dir = newRepo();
  const sha = commit(dir, {
    '.claude/gates.json': '{"echt":true}\n',
    'diep/in/map/bestand.txt': 'diep ë\n',
    'script.sh': '#!/bin/sh\n',
  });
  git(dir, 'update-index', '--chmod=+x', 'script.sh');
  symlinkSync('.claude/gates.json', path.join(dir, 'link'));
  git(dir, 'add', 'link');
  git(dir, 'update-index', '--add', '--cacheinfo', `160000,${sha},submodule`);
  git(dir, 'commit', '-q', '-m', 'special modes');
  return { dir, sha: git(dir, 'rev-parse', 'HEAD') };
}

describe('A1: trustedText(root, sha, pad)', () => {
  test('A1: returns the utf8 content of a regular file, also deep in a tree and executable', async () => {
    const { dir, sha } = a1Repo();

    expect([
      await trustedText(dir, sha, '.claude/gates.json'),
      await trustedText(dir, sha, 'diep/in/map/bestand.txt'),
      await trustedText(dir, sha, 'script.sh'),
    ]).toStrictEqual(['{"echt":true}\n', 'diep ë\n', '#!/bin/sh\n']);
  });

  test.each([
    { name: 'a missing path', path: 'bestaat/niet.txt' },
    { name: 'a missing file in an existing directory', path: '.claude/bestaat-niet.json' },
    { name: 'a tree', path: 'diep/in' },
    { name: 'a symlink (120000)', path: 'link' },
    { name: 'a submodule (160000)', path: 'submodule' },
    { name: 'a path through a file', path: 'script.sh/inside' },
  ])('A1: $name returns null', async ({ path }) => {
    const { dir, sha } = a1Repo();

    expect(await trustedText(dir, sha, path)).toBeNull();
  });

  test('A1: an unknown commit (valid form, does not exist) and a tree oid as commit return null', async () => {
    const { dir, sha } = a1Repo();
    const tree = git(dir, 'rev-parse', `${sha}^{tree}`);

    expect([
      await trustedText(dir, 'a'.repeat(40), '.claude/gates.json'),
      await trustedText(dir, tree, '.claude/gates.json'),
    ]).toStrictEqual([null, null]);
  });

  test('A1: a loose forged blob object returns null (git itself returns the forged content)', async () => {
    const { dir, sha } = a1Repo();
    const blob = git(dir, 'rev-parse', `${sha}:.claude/gates.json`);
    forgeLoose(dir, blob, { type: 'blob', body: Buffer.from('{"vervalst":true}\n') });
    expect(git(dir, 'cat-file', 'blob', blob)).toContain('vervalst');

    expect(await trustedText(dir, sha, '.claude/gates.json')).toBeNull();
    expect(await trustedText(dir, sha, 'diep/in/map/bestand.txt')).toBe('diep ë\n');
  });

  test('A1: a loose forged tree object on the path returns null', async () => {
    const { dir, sha } = a1Repo();
    const evil = hashObject(dir, '{"vervalst":true}\n');
    const claude = git(dir, 'rev-parse', `${sha}:.claude`);
    forgeLoose(dir, claude, { type: 'tree', body: treeBody([['100644', 'gates.json', evil]]) });
    expect(git(dir, 'show', `${sha}:.claude/gates.json`)).toContain('vervalst');

    expect(await trustedText(dir, sha, '.claude/gates.json')).toBeNull();
  });

  test('A1: a loose forged commit object returns null', async () => {
    const { dir, sha } = a1Repo();
    const evil = hashObject(dir, '{"vervalst":true}\n');
    const claude = mktree(dir, [['100644', 'gates.json', evil]]);
    const root = mktree(dir, [['40000', '.claude', claude]]);
    const who = 't <t@example.com> 0 +0000';
    forgeLoose(dir, sha, {
      type: 'commit',
      body: Buffer.from(`tree ${root}\nauthor ${who}\ncommitter ${who}\n\nvervalst\n`),
    });
    expect(git(dir, 'show', `${sha}:.claude/gates.json`)).toContain('vervalst');

    expect(await trustedText(dir, sha, '.claude/gates.json')).toBeNull();
  });
});

// ---------- A2: the stub loader passes the anchor on ----------

const NAMES = ['role-gate', 'workflow', 'metrics'] as const;
const ECHO_SCRIPT = [
  'const chunks = [];',
  'for await (const chunk of process.stdin) chunks.push(chunk);',
  'process.stdout.write(JSON.stringify({ anchor: process.env.RAILS_ANCHOR ?? null }));',
  'process.exit(0);',
  '',
].join('\n');

function stubRepo() {
  const dir = newRepo();
  mkdirSync(path.join(dir, '.claude/hooks'), { recursive: true });
  for (const file of ['role-gate.mjs', 'workflow.mjs', 'metrics.mjs', 'loader.mjs'])
    copyFileSync(path.join(STUB_SOURCE, file), path.join(dir, '.claude/hooks', file));
  write(dir, { '.gitignore': '.claude/hooks/.cache/\n' });
  for (const name of NAMES) write(dir, { [`rails/hooks/${name}.mjs`]: ECHO_SCRIPT });
  commit(dir, { 'README.md': 'x\n' });
  const bare = tmp('anchor-bare-');
  git(bare, 'init', '-q', '--bare', '-b', 'main');
  git(dir, 'remote', 'add', 'origin', bare);
  git(dir, 'push', '-q', 'origin', 'main');
  git(dir, 'fetch', '-q', 'origin');
  return dir;
}

function runStub(dir: string, name: string, extra: { args?: string[]; env?: Record<string, string> } = {}) {
  const result = spawnSync(process.execPath, [path.join(dir, '.claude/hooks', `${name}.mjs`), ...(extra.args ?? [])], {
    input: '',
    cwd: dir,
    encoding: 'utf8',
    env: { ...process.env, ...GIT_ENV, ...extra.env },
  });
  return { status: result.status, stdout: result.stdout };
}

describe('A2: the stub loader sets RAILS_ANCHOR to the anchor SHA', () => {
  test.each(NAMES)('A2: %s gets the SHA from .claude/hooks/.cache/main as RAILS_ANCHOR', (name) => {
    const dir = stubRepo();
    runStub(dir, 'workflow', { args: ['session-start'] });
    const anchor = readFileSync(path.join(dir, '.claude/hooks/.cache/main'), 'utf8').trim();

    const result = runStub(dir, name);

    expect(anchor).toBe(git(dir, 'rev-parse', 'origin/main'));
    expect(result.stdout).toBe(JSON.stringify({ anchor }));
  });

  test('A2: a RAILS_ANCHOR from the environment of the caller is overwritten by the anchor', () => {
    const dir = stubRepo();
    runStub(dir, 'workflow', { args: ['session-start'] });
    const anchor = readFileSync(path.join(dir, '.claude/hooks/.cache/main'), 'utf8').trim();

    const result = runStub(dir, 'role-gate', { env: { RAILS_ANCHOR: 'f'.repeat(40) } });

    expect(result.stdout).toBe(JSON.stringify({ anchor }));
  });
});

// ---------- A3: readAuthority ----------

const REGISTRY = (check: string) => JSON.stringify({ version: 1, requiredChecks: [check], decisions: [] });
const NO_REGISTER = { version: 1, requiredChecks: [], decisions: [] };

/** Two commits: the anchor (A) and an advanced origin/main (B) with other content. */
function twoBases() {
  const dir = newRepo();
  const a = commit(
    dir,
    { '.claude/gates.json': 'anchor-gates\n', '.claude/decisions.json': REGISTRY('anchor-check') },
    'anchor',
  );
  const b = commit(
    dir,
    { '.claude/gates.json': 'origin-gates\n', '.claude/decisions.json': REGISTRY('origin-check') },
    'origin',
  );
  git(dir, 'update-ref', 'refs/remotes/origin/main', b);
  return { dir, a, b };
}

const local = { repository: 'acme/app', branch: 'feat/x' };

describe('A3: readAuthority without base with RAILS_ANCHOR', () => {
  test('A3: a valid anchor is the trusted base: trusted and the registry come from that anchor, not from origin/main', () => {
    const { dir, a } = twoBases();
    vi.stubEnv('RAILS_ANCHOR', a);

    const authority = readAuthority({ root: dir, ...local });

    expect(authority?.trusted('.claude/gates.json')).toBe('anchor-gates\n');
    expect(authority?.registry.requiredChecks).toStrictEqual(['anchor-check']);
  });

  test('A3: a redirected local origin/main does not count', () => {
    const { dir, a } = twoBases();
    git(dir, 'update-ref', 'refs/remotes/origin/main', a);
    const evil = commit(dir, { '.claude/gates.json': 'omgebogen\n' }, 'omgebogen');
    git(dir, 'update-ref', 'refs/remotes/origin/main', evil);
    vi.stubEnv('RAILS_ANCHOR', a);

    expect(readAuthority({ root: dir, ...local })?.trusted('.claude/gates.json')).toBe('anchor-gates\n');
  });

  test('A3: a forged blob object under the anchor returns null for that file, the rest stays readable', () => {
    const { dir, a } = twoBases();
    forgeLoose(dir, git(dir, 'rev-parse', `${a}:.claude/gates.json`), {
      type: 'blob',
      body: Buffer.from('vervalst\n'),
    });
    vi.stubEnv('RAILS_ANCHOR', a);

    const authority = readAuthority({ root: dir, ...local });

    expect(authority?.trusted('.claude/gates.json')).toBeNull();
    expect(authority?.registry.requiredChecks).toStrictEqual(['anchor-check']);
  });

  test('A3: a forged registry object under the anchor gives no registry from the anchor (empty registry)', () => {
    const { dir, a } = twoBases();
    forgeLoose(dir, git(dir, 'rev-parse', `${a}:.claude/decisions.json`), {
      type: 'blob',
      body: Buffer.from(REGISTRY('vervalst')),
    });
    vi.stubEnv('RAILS_ANCHOR', a);

    expect(readAuthority({ root: dir, ...local })?.registry).toStrictEqual(NO_REGISTER);
  });

  test.each([
    { name: 'no oid', value: 'no-oid' },
    { name: 'too short', value: 'abc123' },
    { name: 'valid form but unknown object', value: 'a'.repeat(40) },
  ])('A3: a set but invalid or unreadable anchor ($name) returns null, no fallback to origin/main', ({ value }) => {
    const { dir } = twoBases();
    vi.stubEnv('RAILS_ANCHOR', value);

    expect(readAuthority({ root: dir, ...local })).toBeNull();
  });

  test('A3: an anchor that is a tree oid (not a commit) returns null', () => {
    const { dir, a } = twoBases();
    vi.stubEnv('RAILS_ANCHOR', git(dir, 'rev-parse', `${a}^{tree}`));

    expect(readAuthority({ root: dir, ...local })).toBeNull();
  });

  test('A3: without RAILS_ANCHOR unchanged: origin/main is the base', () => {
    const { dir } = twoBases();

    const authority = readAuthority({ root: dir, ...local });

    expect(authority?.trusted('.claude/gates.json')).toBe('origin-gates\n');
    expect(authority?.registry.requiredChecks).toStrictEqual(['origin-check']);
  });

  test('A3: with an explicit base unchanged: base wins, even when RAILS_ANCHOR is set', () => {
    const { dir, a, b } = twoBases();
    vi.stubEnv('RAILS_ANCHOR', a);

    const authority = readAuthority({ root: dir, base: b, ...local });

    expect(authority?.trusted('.claude/gates.json')).toBe('origin-gates\n');
    expect(authority?.registry.requiredChecks).toStrictEqual(['origin-check']);
  });
});

// ---------- A4: trustedRunner ----------

const GATES_RUNNER = (on: boolean) => JSON.stringify({ autoRunner: on });

/** Anchor C1 with `anchor`, on it a main commit C2 with `origin` as a redirected/advanced origin/main; HEAD is on a branch of C1. */
function runnerRepo(config: { anchor: boolean; origin: boolean }) {
  const dir = newRepo();
  const c1 = commit(
    dir,
    { '.claude/gates.json': GATES_RUNNER(config.anchor), 'package.json': '{}\n', 'test/x.test.ts': 'x\n' },
    'c1',
  );
  const c2 = commit(dir, { '.claude/gates.json': GATES_RUNNER(config.origin) }, 'c2');
  git(dir, 'update-ref', 'refs/remotes/origin/main', c2);
  git(dir, 'switch', '-q', '-c', 'feat/runner', c1);
  return { dir, c1, c2 };
}

describe('A4: trustedRunner(root) with RAILS_ANCHOR', () => {
  test('A4: autoRunner true on the anchor, false on a redirected origin/main: true', () => {
    const { dir, c1 } = runnerRepo({ anchor: true, origin: false });
    vi.stubEnv('RAILS_ANCHOR', c1);

    expect(trustedRunner(dir)).toBe(true);
  });

  test('A4: autoRunner false on the anchor, true on a redirected origin/main: false', () => {
    const { dir, c1 } = runnerRepo({ anchor: false, origin: true });
    vi.stubEnv('RAILS_ANCHOR', c1);

    expect(trustedRunner(dir)).toBe(false);
  });

  test('A4: the host code comparison uses the merge base with the anchor, not the one with origin/main', () => {
    const dir = newRepo();
    const c1 = commit(dir, { '.claude/gates.json': GATES_RUNNER(true), 'package.json': '{"v":1}\n' }, 'c1');
    const c2 = commit(dir, { 'package.json': '{"v":2}\n' }, 'c2');
    git(dir, 'update-ref', 'refs/remotes/origin/main', c2);
    // HEAD = c1 + nothing: equal to the anchor. Against origin/main (c2) package.json would count as changed.
    git(dir, 'switch', '-q', '-c', 'feat/runner', c1);
    vi.stubEnv('RAILS_ANCHOR', c1);

    expect(trustedRunner(dir)).toBe(true);
  });

  test('A4: a forged gates.json object under the anchor returns false (verified read)', () => {
    const { dir, c1 } = runnerRepo({ anchor: false, origin: false });
    forgeLoose(dir, git(dir, 'rev-parse', `${c1}:.claude/gates.json`), {
      type: 'blob',
      body: Buffer.from(GATES_RUNNER(true)),
    });
    expect(git(dir, 'show', `${c1}:.claude/gates.json`)).toBe(GATES_RUNNER(true));
    vi.stubEnv('RAILS_ANCHOR', c1);

    expect(trustedRunner(dir)).toBe(false);
  });

  test('A4: a set but unreadable anchor returns false, even when origin/main has autoRunner true', () => {
    const { dir } = runnerRepo({ anchor: true, origin: true });
    vi.stubEnv('RAILS_ANCHOR', 'a'.repeat(40));

    expect(trustedRunner(dir)).toBe(false);
  });

  test('A4: without RAILS_ANCHOR unchanged: origin/main decides', () => {
    const on = runnerRepo({ anchor: false, origin: true });
    const out = runnerRepo({ anchor: true, origin: false });

    expect([trustedRunner(on.dir), trustedRunner(out.dir)]).toStrictEqual([true, false]);
  });
});

// ---------- A5: the role gate script ----------

const GATES = z.looseObject({ paths: z.record(z.string(), z.unknown()) });
/** The gates.json of this repository with these of the two rows on `beforeReview`; the other is only a gate path. */
const BEFORE = (beforeReview: string[]) => {
  const config = GATES.parse(JSON.parse(readFileSync(path.join(process.cwd(), '.claude/gates.json'), 'utf8')));
  const paths: Record<string, unknown> = { ...config.paths };
  for (const glob of ['AGENTS.md', 'scripts/**'])
    paths[glob] = { write: beforeReview.includes(glob) ? 'beforeReview' : 'gate' };
  return JSON.stringify({ ...config, paths }, null, 2);
};

interface Setup {
  /** gates.json on origin/main (the local, redirectable ref) */
  origin: string;
  /** gates.json of the anchor; missing: the anchor holds no .claude/gates.json */
  anchor: string | null;
  /** gates.json in the worktree (uncommitted) */
  work?: string;
}

/** Repo with origin/main (first commit, GitHub URL without network), the anchor as second commit and a worktree. */
function scriptRepo(setup: Setup) {
  const dir = newRepo();
  commit(dir, { '.claude/gates.json': setup.origin, 'README.md': 'x\n' }, 'origin');
  const bare = tmp('anchor-bare-');
  git(bare, 'init', '-q', '--bare', '-b', 'main');
  git(dir, 'remote', 'add', 'origin', bare);
  git(dir, 'push', '-q', 'origin', 'main');
  git(dir, 'fetch', '-q', 'origin');
  git(dir, 'remote', 'set-url', 'origin', 'https://github.com/acme/app.git');
  git(dir, 'switch', '-q', '-c', 'feat/x');
  if (setup.anchor === null) {
    git(dir, 'rm', '-q', '.claude/gates.json');
    git(dir, 'commit', '-q', '--allow-empty', '-m', 'anchor without gates');
  } else commit(dir, { '.claude/gates.json': setup.anchor }, 'anchor');
  const anchor = git(dir, 'rev-parse', 'HEAD');
  if (setup.work !== undefined) write(dir, { '.claude/gates.json': setup.work });
  return { dir, anchor };
}

function runRoleGate(dir: string, env: Record<string, string>) {
  const payload = { tool_name: 'Write', tool_input: { file_path: `${dir}/scripts/x.ts`, content: 'x\n' }, cwd: dir };
  const base: Record<string, string | undefined> = { ...process.env, ...GIT_ENV, CLAUDE_PROJECT_DIR: dir };
  delete base['RAILS_ANCHOR'];
  const result = spawnSync('node', [ROLE_GATE_SCRIPT], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env: { ...base, ...env },
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

const asks = (stdout: string) => stdout.includes('"permissionDecision":"ask"');

describe('A5: role gate script with RAILS_ANCHOR: configuration from the anchor, never from the worktree', () => {
  test('A5: gates.json of the anchor decides beforeReview: scripts/** in the anchor but not in origin/main or worktree: ask', () => {
    const { dir, anchor } = scriptRepo({
      origin: BEFORE(['AGENTS.md']),
      anchor: BEFORE(['scripts/**']),
      work: BEFORE(['AGENTS.md']),
    });

    const result = runRoleGate(dir, { RAILS_ANCHOR: anchor });

    expect([result.status, asks(result.stdout)]).toStrictEqual([0, true]);
  });

  test('A5: the other way around: scripts/** in origin/main and worktree but not in the anchor: no ask', () => {
    const { dir, anchor } = scriptRepo({
      origin: BEFORE(['scripts/**']),
      anchor: BEFORE(['AGENTS.md']),
      work: BEFORE(['scripts/**']),
    });

    const result = runRoleGate(dir, { RAILS_ANCHOR: anchor });

    expect([result.status, asks(result.stdout)]).toStrictEqual([0, false]);
    expect(result.stdout).toContain('gate path');
  });

  test.each([
    { name: 'a missing object', value: (): string => 'a'.repeat(40) },
    { name: 'no oid', value: (): string => 'no-oid' },
  ])('A5: a set but $name anchor: exit 2 and no fallback to the valid gates.json in the worktree', ({ value }) => {
    const { dir } = scriptRepo({
      origin: BEFORE(['scripts/**']),
      anchor: BEFORE(['scripts/**']),
      work: BEFORE(['scripts/**']),
    });

    const result = runRoleGate(dir, { RAILS_ANCHOR: value() });

    expect(result.status).toBe(2);
    expect(result.stderr.trim()).not.toBe('');
  });

  test('A5: an anchor without .claude/gates.json: exit 2, no fallback to worktree or origin/main', () => {
    const { dir, anchor } = scriptRepo({
      origin: BEFORE(['scripts/**']),
      anchor: null,
      work: BEFORE(['scripts/**']),
    });

    expect(runRoleGate(dir, { RAILS_ANCHOR: anchor }).status).toBe(2);
  });

  test('A5: a forged gates.json object under the anchor: exit 2', () => {
    const { dir, anchor } = scriptRepo({ origin: BEFORE(['scripts/**']), anchor: BEFORE(['scripts/**']) });
    forgeLoose(dir, git(dir, 'rev-parse', `${anchor}:.claude/gates.json`), {
      type: 'blob',
      body: Buffer.from(BEFORE([])),
    });

    expect(runRoleGate(dir, { RAILS_ANCHOR: anchor }).status).toBe(2);
  });

  test('A5: without RAILS_ANCHOR unchanged: the configuration comes from origin/main, not from the worktree', () => {
    const { dir } = scriptRepo({
      origin: BEFORE(['scripts/**']),
      anchor: BEFORE(['AGENTS.md']),
      work: BEFORE(['AGENTS.md']),
    });

    const result = runRoleGate(dir, {});

    expect([result.status, asks(result.stdout)]).toStrictEqual([0, true]);
  });

  test('A5: without RAILS_ANCHOR and without a usable origin/main unchanged: the worktree gates.json counts', () => {
    const dir = newRepo();
    write(dir, { '.claude/gates.json': BEFORE(['scripts/**']) });

    const result = runRoleGate(dir, {});

    expect([result.status, asks(result.stdout)]).toStrictEqual([0, true]);
    expect(existsSync(path.join(dir, '.claude/gates.json'))).toBe(true);
  });
});
