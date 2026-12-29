import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { trustedBase } from '../../rails/hooks/lib/authority-context.mjs';
import { APP_PAYMENTS, optional, type Optional } from '../rails/app-path-table-kit.ts';
import { fresh } from '../rails/path-table-kit.ts';
import { GIT_ENV } from '../support/git-env.ts';

// Spec app-padtabel (Design, "Absent or forged"; AC-7, AC-8): outside a hook `readOptional` of the base object tells
// real absence (`{ afwezig: true }`, the only outcome that may mean "geen app-rijen") apart from a base object that is
// there but cannot be read: a missing or broken blob or tree object, a gitlink or a symlink on the path throws.
const APP = '.claude/gates.app.json';
const APP_TEXT = `${JSON.stringify(APP_PAYMENTS)}\n`;
const GATES_TEXT = `${JSON.stringify(fresh())}\n`;
const dirs: string[] = [];

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
}

/** A repo with one commit with these files (all objects loose, not packed) and the SHA of that commit. */
function repoWith(files: Record<string, string>): { dir: string; sha: string } {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'app-padtabel-buiten-')));
  dirs.push(dir);
  git(dir, 'init', '-q', '-b', 'main');
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), content);
  }
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'c');
  return { dir, sha: git(dir, 'rev-parse', 'HEAD') };
}

const withApp = () => repoWith({ '.claude/gates.json': GATES_TEXT, [APP]: APP_TEXT });

/** The loose object file of `oid`; the test fails when the object is not loose. */
function looseObject(dir: string, oid: string): string {
  return path.join(dir, '.git/objects', oid.slice(0, 2), oid.slice(2));
}

function remove(dir: string, oid: string) {
  expect(() => {
    rmSync(looseObject(dir, oid));
  }, `${oid} must be a loose object`).not.toThrow();
}

function damage(dir: string, oid: string) {
  remove(dir, oid);
  writeFileSync(looseObject(dir, oid), Buffer.from('this is not a zlib stream'));
}

/** `readOptional` outside a hook (no anchor), on the commit `sha`. */
function reader(dir: string, sha: string): (path: string) => Optional {
  const base = trustedBase(dir, sha);
  const fn: unknown = base === null ? undefined : Object.entries(base).find(([key]) => key === 'readOptional')?.[1];
  if (typeof fn !== 'function') return expect.fail('the base object of trustedBase has no readOptional');
  return (path) => {
    const out: unknown = Reflect.apply(fn, undefined, [path]);
    return optional(out);
  };
}

beforeEach(() => {
  // Outside a hook there is no anchor.
  Reflect.deleteProperty(process.env, 'RAILS_ANCHOR');
});

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('app-padtabel/AC-7 readOptional of the trusted base outside a hook', () => {
  test('app-padtabel/AC-7: a file that is not in the tree of the commit gives { afwezig: true }', () => {
    const { dir, sha } = repoWith({ '.claude/gates.json': GATES_TEXT, 'README.md': 'x\n' });

    expect(reader(dir, sha)(APP)).toStrictEqual({ absent: true });
    // Also when `.claude` itself is missing.
    const withoutClaude = repoWith({ 'README.md': 'x\n' });
    expect(reader(withoutClaude.dir, withoutClaude.sha)(APP)).toStrictEqual({ absent: true });
  });

  test('app-padtabel/AC-7: a regular file gives its text', () => {
    const { dir, sha } = withApp();

    expect(reader(dir, sha)(APP)).toBe(APP_TEXT);
  });

  test('app-padtabel/AC-7: an existing but empty file gives an empty text, not absent', () => {
    const { dir, sha } = repoWith({ '.claude/gates.json': GATES_TEXT, [APP]: '' });

    expect(reader(dir, sha)(APP)).toBe('');
  });

  test('app-padtabel/AC-7: a deleted blob object of the app file throws and never gives { afwezig: true }', () => {
    const { dir, sha } = withApp();
    remove(dir, git(dir, 'rev-parse', `${sha}:${APP}`));

    expect(() => reader(dir, sha)(APP)).toThrow();
  });

  test('app-padtabel/AC-7: a damaged blob object of the app file throws', () => {
    const { dir, sha } = withApp();
    damage(dir, git(dir, 'rev-parse', `${sha}:${APP}`));

    expect(() => reader(dir, sha)(APP)).toThrow();
  });

  test('app-padtabel/AC-7: a gitlink (160000) on the path throws', () => {
    const { dir } = repoWith({ '.claude/gates.json': GATES_TEXT });
    // A submodule commit that is not in this repo, as with a real submodule.
    git(dir, 'update-index', '--add', '--cacheinfo', `160000,${'a'.repeat(40)},${APP}`);
    git(dir, 'commit', '-q', '-m', 'gitlink');
    const gitlink = git(dir, 'rev-parse', 'HEAD');
    expect(git(dir, 'ls-tree', gitlink, APP)).toContain('160000 commit');

    expect(() => reader(dir, gitlink)(APP)).toThrow();
    // The existing file next to it stays readable.
    expect(reader(dir, gitlink)('.claude/gates.json')).toBe(GATES_TEXT);
  });

  test('app-padtabel/AC-7: a symlink (120000) on the path throws, instead of giving the target text', () => {
    const dir = repoWith({ '.claude/gates.json': GATES_TEXT }).dir;
    symlinkSync('gates.json', path.join(dir, APP));
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'symlink');
    const sha = git(dir, 'rev-parse', 'HEAD');
    expect(git(dir, 'ls-tree', sha, APP)).toContain('120000 blob');

    expect(() => reader(dir, sha)(APP)).toThrow();
  });

  test('app-padtabel/AC-7: a tree on the path (the app file is a directory) throws', () => {
    const { dir, sha } = repoWith({ '.claude/gates.json': GATES_TEXT, [`${APP}/x`]: 'x\n' });

    expect(() => reader(dir, sha)(APP)).toThrow();
  });

  test('app-padtabel/AC-7: a deleted tree object of .claude throws, and does not give { afwezig: true }', () => {
    const { dir, sha } = withApp();
    remove(dir, git(dir, 'rev-parse', `${sha}:.claude`));

    expect(() => reader(dir, sha)(APP)).toThrow();
  });

  test('app-padtabel/AC-7: a damaged tree object of .claude throws', () => {
    const { dir, sha } = withApp();
    damage(dir, git(dir, 'rev-parse', `${sha}:.claude`));

    expect(() => reader(dir, sha)(APP)).toThrow();
  });

  test('app-padtabel/AC-7: a deleted root tree object throws', () => {
    const { dir, sha } = withApp();
    remove(dir, git(dir, 'rev-parse', `${sha}^{tree}`));

    expect(() => reader(dir, sha)(APP)).toThrow();
  });
});
