import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { trustedBase } from '../../rails/hooks/lib/authority-context.mjs';
import { roleGateContext } from '../../rails/hooks/lib/role-gate-context.mjs';
import { APP_PAYMENTS, loadTrustedTextOptional, optional, type Optional } from '../rails/app-path-table-kit.ts';
import { fresh } from '../rails/path-table-kit.ts';
import { GIT_ENV } from '../support/git-env.ts';

// Spec app-padtabel: the role gate reads `.claude/gates.app.json` from the same source as `.claude/gates.json`. In a
// hook (anchor set) from the anchor, read with verification (AC-7, AC-8); outside one from the same commit as
// gates.json, and only when gates.json comes from the worktree does the app file come from the worktree too (Design,
// Readers). Remotes and network play no part.
const ROLE_GATE_SCRIPT = path.join(process.cwd(), 'rails/hooks/role-gate.mjs');
const APP = '.claude/gates.app.json';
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

const git = (cwd: string, ...args: string[]): string => gitIn(cwd, '', ...args);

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
  const dir = tmp('app-padtabel-');
  git(dir, 'init', '-q', '-b', 'main');
  return dir;
}

beforeEach(() => {
  // Outside a hook there is no anchor; a test that wants one sets it itself.
  Reflect.deleteProperty(process.env, 'RAILS_ANCHOR');
});

afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

// ---------- forged objects (like trusted-base-anchor.test.ts) ----------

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
  const file = path.join(tmp('app-padtabel-blob-'), 'blob');
  writeFileSync(file, text);
  return git(dir, 'hash-object', '-w', file);
}

// ---------- AC-7: trustedTextOptional ----------

const APP_TEXT = `${JSON.stringify(APP_PAYMENTS)}\n`;
const GATES_TEXT = `${JSON.stringify(fresh())}\n`;

/** A repo with an app file, a regular file, a symlink and a submodule; `.claude` exists. */
function withApp() {
  const dir = newRepo();
  const sha = commit(dir, {
    '.claude/gates.json': GATES_TEXT,
    [APP]: APP_TEXT,
    'diep/in/map/bestand.txt': 'deep ë\n',
    'script.sh': '#!/bin/sh\n',
  });
  git(dir, 'update-index', '--chmod=+x', 'script.sh');
  symlinkSync('.claude/gates.json', path.join(dir, 'link'));
  git(dir, 'add', 'link');
  git(dir, 'update-index', '--add', '--cacheinfo', `160000,${sha},submodule`);
  git(dir, 'commit', '-q', '-m', 'special modes');
  return { dir, sha: git(dir, 'rev-parse', 'HEAD') };
}

/** A repo in which `.claude` exists but the app file is missing. */
function withoutApp() {
  const dir = newRepo();
  const sha = commit(dir, { '.claude/gates.json': GATES_TEXT, 'README.md': 'x\n' });
  return { dir, sha };
}

/** A repo in which the app file is a symlink. */
function appAsSymlink() {
  const dir = newRepo();
  write(dir, { '.claude/gates.json': GATES_TEXT });
  symlinkSync('gates.json', path.join(dir, APP));
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'symlink');
  return { dir, sha: git(dir, 'rev-parse', 'HEAD') };
}

describe('app-padtabel/AC-7 trustedTextOptional(root, sha, pad)', () => {
  test('app-padtabel/AC-7: a regular file gives the utf8 text, also deep in a tree and executable', async () => {
    const read = await loadTrustedTextOptional();
    const { dir, sha } = withApp();

    expect([read(dir, sha, APP), read(dir, sha, 'diep/in/map/bestand.txt'), read(dir, sha, 'script.sh')]).toStrictEqual(
      [APP_TEXT, 'deep ë\n', '#!/bin/sh\n'],
    );
  });

  test('app-padtabel/AC-7: absent in a verified tree gives { absent: true }', async () => {
    const read = await loadTrustedTextOptional();
    const { dir, sha } = withoutApp();

    expect(read(dir, sha, APP)).toStrictEqual({ absent: true });
    expect(read(dir, sha, 'bestaat-niet.json')).toStrictEqual({ absent: true });
    // The existing file next to it stays readable.
    expect(read(dir, sha, '.claude/gates.json')).toBe(GATES_TEXT);
  });

  test('app-padtabel/AC-7: a text and { absent: true } are different outcomes (no empty text for absent)', async () => {
    const read = await loadTrustedTextOptional();
    const { dir, sha } = withoutApp();
    const empty = commit(dir, { [APP]: '' }, 'empty app file');

    expect(read(dir, sha, APP)).not.toBe('');
    expect(read(dir, empty, APP)).toBe('');
  });

  test('app-padtabel/AC-7: a forged loose blob object throws (and never gives { absent: true })', async () => {
    const read = await loadTrustedTextOptional();
    const { dir, sha } = withApp();
    forgeLoose(dir, git(dir, 'rev-parse', `${sha}:${APP}`), { type: 'blob', body: Buffer.from('{"paths":{}}\n') });
    expect(git(dir, 'cat-file', 'blob', `${sha}:${APP}`)).toBe('{"paths":{}}');

    expect(() => read(dir, sha, APP)).toThrow();
    expect(read(dir, sha, 'diep/in/map/bestand.txt')).toBe('deep ë\n');
  });

  test('app-padtabel/AC-7: a forged tree without the name throws: a forged object does not imitate absent', async () => {
    const read = await loadTrustedTextOptional();
    const { dir, sha } = withApp();
    const gates = git(dir, 'rev-parse', `${sha}:.claude/gates.json`);
    const claude = git(dir, 'rev-parse', `${sha}:.claude`);
    forgeLoose(dir, claude, { type: 'tree', body: treeBody([['100644', 'gates.json', gates]]) });
    expect(() => git(dir, 'cat-file', '-e', `${sha}:${APP}`)).toThrow();

    expect(() => read(dir, sha, APP)).toThrow();
  });

  test('app-padtabel/AC-7: a forged loose commit object throws', async () => {
    const read = await loadTrustedTextOptional();
    const { dir, sha } = withApp();
    const evil = hashObject(dir, '{"paths":{}}\n');
    const claude = mktree(dir, [['100644', 'gates.app.json', evil]]);
    const root = mktree(dir, [['40000', '.claude', claude]]);
    const who = 't <t@example.com> 0 +0000';
    forgeLoose(dir, sha, {
      type: 'commit',
      body: Buffer.from(`tree ${root}\nauthor ${who}\ncommitter ${who}\n\nforged\n`),
    });

    expect(() => read(dir, sha, APP)).toThrow();
  });

  test('app-padtabel/AC-7: a symlink on the path throws (also when the app file itself is a symlink)', async () => {
    const read = await loadTrustedTextOptional();
    const { dir, sha } = withApp();
    const link = appAsSymlink();

    expect(() => read(dir, sha, 'link')).toThrow();
    expect(() => read(link.dir, link.sha, APP)).toThrow();
  });

  test.each([
    { name: 'a submodule (160000)', path: 'submodule' },
    { name: 'a tree', path: 'diep/in' },
  ])('app-padtabel/AC-7: $name on the path throws', async ({ path }) => {
    const read = await loadTrustedTextOptional();
    const { dir, sha } = withApp();

    expect(() => read(dir, sha, path)).toThrow();
  });

  test('app-padtabel/AC-7: an unreadable commit (unknown, or a tree oid) throws, never { absent: true }', async () => {
    const read = await loadTrustedTextOptional();
    const { dir, sha } = withoutApp();

    expect(() => read(dir, 'a'.repeat(40), APP)).toThrow();
    expect(() => read(dir, git(dir, 'rev-parse', `${sha}^{tree}`), APP)).toThrow();
  });
});

// ---------- the base object of authority-context: readOptional ----------

/** `readOptional` of the base object, or a failed assertion if it is missing; throws only once the reader is called. */
function baseReader(base: ReturnType<typeof trustedBase>): (path: string) => Optional {
  const fn: unknown = base === null ? undefined : Object.entries(base).find(([key]) => key === 'readOptional')?.[1];
  if (typeof fn !== 'function') return expect.fail('the base object of trustedBase has no readOptional');
  return (path) => {
    const out: unknown = Reflect.apply(fn, undefined, [path]);
    return optional(out);
  };
}

describe('app-padtabel/AC-7 the base object gets readOptional', () => {
  test('app-padtabel/AC-7: outside a hook (base): text when the file is there, { absent: true } when it is missing', () => {
    const { dir, sha } = withApp();
    const without = withoutApp();

    expect(baseReader(trustedBase(dir, sha))(APP)).toBe(APP_TEXT);
    expect(baseReader(trustedBase(without.dir, without.sha))(APP)).toStrictEqual({ absent: true });
  });

  test('app-padtabel/AC-7: in a hook (anchor): read with verification; absent is absent', () => {
    const { dir, sha } = withApp();
    const without = withoutApp();

    vi.stubEnv('RAILS_ANCHOR', sha);
    expect(baseReader(trustedBase(dir, undefined))(APP)).toBe(APP_TEXT);
    vi.stubEnv('RAILS_ANCHOR', without.sha);
    expect(baseReader(trustedBase(without.dir, undefined))(APP)).toStrictEqual({ absent: true });
  });

  test('app-padtabel/AC-7: in a hook a forged blob object throws, and a forged tree gives no absent', () => {
    const one = withApp();
    forgeLoose(one.dir, git(one.dir, 'rev-parse', `${one.sha}:${APP}`), { type: 'blob', body: Buffer.from('{}\n') });
    vi.stubEnv('RAILS_ANCHOR', one.sha);
    const readerOne = baseReader(trustedBase(one.dir, undefined));
    expect(() => readerOne(APP)).toThrow();

    const two = withApp();
    const gates = git(two.dir, 'rev-parse', `${two.sha}:.claude/gates.json`);
    forgeLoose(two.dir, git(two.dir, 'rev-parse', `${two.sha}:.claude`), {
      type: 'tree',
      body: treeBody([['100644', 'gates.json', gates]]),
    });
    vi.stubEnv('RAILS_ANCHOR', two.sha);
    const readerTwo = baseReader(trustedBase(two.dir, undefined));
    expect(() => readerTwo(APP)).toThrow();
  });

  test('app-padtabel/AC-7: the existing read of the base object stays as it is (null for a missing file)', () => {
    const { dir, sha } = withoutApp();
    vi.stubEnv('RAILS_ANCHOR', sha);

    expect(trustedBase(dir, undefined)?.read(APP)).toBeNull();
    expect(trustedBase(dir, undefined)?.read('.claude/gates.json')).toBe(GATES_TEXT);
  });
});

// ---------- AC-8: the role gate script in a hook ----------

interface AnchorSetup {
  /** gates.json of the anchor */
  gates?: string;
  /** the app file in the anchor; null: the anchor has none */
  app: string | null;
  /** the app file in the worktree (not committed) */
  work?: string;
}

/** Repo with the anchor as its only commit (github url without network), branch feat/x and a worktree. */
function anchorRepo(setup: AnchorSetup) {
  const dir = newRepo();
  const files: Record<string, string> = { '.claude/gates.json': setup.gates ?? GATES_TEXT, 'README.md': 'x\n' };
  if (setup.app !== null) files[APP] = setup.app;
  const anchor = commit(dir, files, 'anchor');
  git(dir, 'remote', 'add', 'origin', 'https://github.com/acme/app.git');
  git(dir, 'switch', '-q', '-c', 'feat/x');
  if (setup.work !== undefined) write(dir, { [APP]: setup.work });
  return { dir, anchor };
}

function runRoleGate({ dir, anchor }: { dir: string; anchor: string }, file: string, agent?: string) {
  const payload = {
    tool_name: 'Write',
    tool_input: { file_path: `${dir}/${file}`, content: 'x\n' },
    cwd: dir,
    ...(agent === undefined ? {} : { agent_type: agent }),
  };
  const base: Record<string, string | undefined> = { ...process.env, ...GIT_ENV, CLAUDE_PROJECT_DIR: dir };
  delete base['RAILS_ANCHOR'];
  const result = spawnSync('node', [ROLE_GATE_SCRIPT], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env: { ...base, RAILS_ANCHOR: anchor },
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

const asks = (stdout: string) => stdout.includes('"permissionDecision":"ask"');

describe('app-padtabel/AC-8 role gate in a hook: the app file from the anchor', () => {
  test('app-padtabel/AC-8: with an app file in the anchor the developer is refused on payments/x.ts (beforeReview)', () => {
    const { dir, anchor } = anchorRepo({ app: APP_TEXT });

    const result = runRoleGate({ dir, anchor }, 'payments/x.ts', 'developer');

    expect(result.status).toBe(2);
    expect(result.stderr.trim()).not.toBe('');
  });

  test('app-padtabel/AC-8: with an app file in the anchor the main session asks on payments/x.ts', () => {
    const { dir, anchor } = anchorRepo({ app: APP_TEXT });

    const result = runRoleGate({ dir, anchor }, 'payments/x.ts');

    expect([result.status, asks(result.stdout)]).toStrictEqual([0, true]);
  });

  test('app-padtabel/AC-8: no app file in the anchor: as now, payments/x.ts is free', () => {
    const { dir, anchor } = anchorRepo({ app: null });

    const developer = runRoleGate({ dir, anchor }, 'payments/x.ts', 'developer');
    const main = runRoleGate({ dir, anchor }, 'payments/x.ts');

    expect([developer.status, main.status, asks(main.stdout)]).toStrictEqual([0, 0, false]);
    // What the template already protects stays protected: .claude/** is beforeReview.
    expect(runRoleGate({ dir, anchor }, '.claude/x.json', 'developer').status).toBe(2);
  });

  test('app-padtabel/AC-8: an app file only in the worktree does not count', () => {
    const { dir, anchor } = anchorRepo({ app: null, work: APP_TEXT });

    const developer = runRoleGate({ dir, anchor }, 'payments/x.ts', 'developer');
    const main = runRoleGate({ dir, anchor }, 'payments/x.ts');

    expect([developer.status, main.status, asks(main.stdout)]).toStrictEqual([0, 0, false]);
  });

  test('app-padtabel/AC-8: a relaxed app file in the worktree does not remove the row from the anchor', () => {
    const { dir, anchor } = anchorRepo({ app: APP_TEXT, work: JSON.stringify({ paths: {} }) });

    expect(runRoleGate({ dir, anchor }, 'payments/x.ts', 'developer').status).toBe(2);
  });

  test('app-padtabel/AC-8: a forged app object in the anchor makes the role gate fail closed (exit 2)', () => {
    const { dir, anchor } = anchorRepo({ app: APP_TEXT });
    forgeLoose(dir, git(dir, 'rev-parse', `${anchor}:${APP}`), { type: 'blob', body: Buffer.from('{"paths":{}}\n') });
    expect(git(dir, 'show', `${anchor}:${APP}`)).toContain('"paths":{}');

    for (const agent of [undefined, 'developer']) {
      const result = runRoleGate({ dir, anchor }, 'payments/x.ts', agent);
      expect(result.status).toBe(2);
      expect(result.stderr.trim()).not.toBe('');
    }
  });

  test.each([
    { name: 'invalid JSON', app: '{broken' },
    { name: 'not an object', app: '[]' },
    { name: 'without paths', app: '{}' },
    { name: 'paths as a list', app: '{"paths":[]}' },
  ])('app-padtabel/AC-8: an app file in the anchor with $name makes the role gate fail closed (exit 2)', ({ app }) => {
    const { dir, anchor } = anchorRepo({ app });

    expect(runRoleGate({ dir, anchor }, 'payments/x.ts', 'developer').status).toBe(2);
  });

  test('app-padtabel/AC-8: other keys in the app file of the anchor are not read', () => {
    const { dir, anchor } = anchorRepo({
      app: JSON.stringify({ ...APP_PAYMENTS, merge: 'owner', autoRunner: false }),
    });

    expect(runRoleGate({ dir, anchor }, 'payments/x.ts', 'developer').status).toBe(2);
  });

  test('app-padtabel/AC-8: the app file itself is refused for the developer and ask for the main session (floor)', () => {
    const { dir, anchor } = anchorRepo({ app: null });

    expect(runRoleGate({ dir, anchor }, APP, 'developer').status).toBe(2);
    expect(asks(runRoleGate({ dir, anchor }, APP).stdout)).toBe(true);
  });
});

// ---------- outside a hook: the same source as gates.json ----------

/** The lists from the role gate context; `beforeReview` holds the globs with write beforeReview or higher. */
function beforeReview(dir: string): string[] {
  return roleGateContext(dir, dir).config.beforeReview;
}

/** A repo with origin/main on a first commit (the trusted base), github url without network and a worktree. */
function baseRepo(setup: { app: string | null; work?: string | null }) {
  const dir = newRepo();
  const files: Record<string, string> = { '.claude/gates.json': GATES_TEXT, 'README.md': 'x\n' };
  if (setup.app !== null) files[APP] = setup.app;
  const sha = commit(dir, files, 'base');
  git(dir, 'update-ref', 'refs/remotes/origin/main', sha);
  git(dir, 'remote', 'add', 'origin', 'https://github.com/acme/app.git');
  git(dir, 'switch', '-q', '-c', 'feat/x');
  if (typeof setup.work === 'string') write(dir, { [APP]: setup.work });
  if (setup.work === null) rmSync(path.join(dir, APP), { force: true });
  return dir;
}

describe('app-padtabel/AC-8 outside a hook (without anchor)', () => {
  test('app-padtabel/AC-8: gates.json from origin/main: the app file comes from the same commit', () => {
    const dir = baseRepo({ app: APP_TEXT });

    expect(beforeReview(dir)).toContain('payments/**');
  });

  test('app-padtabel/AC-8: an app file only in the worktree does not count beside a trusted gates.json', () => {
    const dir = baseRepo({ app: null, work: APP_TEXT });

    expect(beforeReview(dir)).not.toContain('payments/**');
  });

  test('app-padtabel/AC-8: the app file of the trusted base counts also when the worktree removes or relaxes it', () => {
    expect(beforeReview(baseRepo({ app: APP_TEXT, work: null }))).toContain('payments/**');
    expect(beforeReview(baseRepo({ app: APP_TEXT, work: JSON.stringify({ paths: {} }) }))).toContain('payments/**');
  });

  test('app-padtabel/AC-8: without a trusted base gates.json comes from the worktree, and then the app file too', () => {
    const dir = tmp('app-padtabel-werkmap-');
    write(dir, { '.claude/gates.json': GATES_TEXT, [APP]: APP_TEXT });

    expect(beforeReview(dir)).toContain('payments/**');
  });

  test('app-padtabel/AC-8: in the worktree ENOENT is absent: no app file means no app rows', () => {
    const dir = tmp('app-padtabel-werkmap-');
    write(dir, { '.claude/gates.json': GATES_TEXT });

    expect(beforeReview(dir)).not.toContain('payments/**');
    expect(beforeReview(dir)).toContain('.claude/**');
  });

  test('app-padtabel/AC-8: in the worktree every error other than ENOENT throws (here: the app file is a directory)', () => {
    const dir = tmp('app-padtabel-werkmap-');
    write(dir, { '.claude/gates.json': GATES_TEXT, [`${APP}/x`]: 'x' });

    expect(() => roleGateContext(dir, dir)).toThrow();
  });

  test('app-padtabel/AC-8: invalid JSON in the app file throws, also outside a hook', () => {
    const dir = tmp('app-padtabel-werkmap-');
    write(dir, { '.claude/gates.json': GATES_TEXT, [APP]: '{broken' });

    expect(() => roleGateContext(dir, dir)).toThrow();
  });
});
