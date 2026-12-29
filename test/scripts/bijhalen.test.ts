import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  closeSync,
  constants,
  fstatSync,
  openSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readlinkSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { GIT_ENV } from '../support/git-env.ts';

// bijhalen (docs/template/specs/bijhalen.md): `main` puts a merge with origin/main in the index and MERGE_HEAD, `volg <ref>`
// moves the branch with a fast-forward to a successor and `terug` aborts that merge, without writing protected paths.
// AC-1 to AC-3 test the pure functions with an injected `schrijfbaar` and `io`; AC-4 to AC-12 run the script as a
// subprocess in a real git fixture (local ref refs/remotes/origin/main, without signing or hooks). In the fixture the
// protected paths are writable, so the tests check that the script does not touch them. The module is loaded
// dynamically, so a missing export is a failing assertion and not an import error.
const REPO = path.join(import.meta.dirname, '../..');
const SCRIPT = path.join(REPO, 'scripts/kit/bijhalen.mjs');
const MODULE = '../../scripts/kit/bijhalen.mjs';
// A missing module becomes null, so every test fails on an assertion and not on loading.
const mod: unknown = await import(MODULE).catch((): unknown => null);

const USAGE = 'Usage: node scripts/kit/bijhalen.mjs main | volg <ref> | terug';
const SKILL = '.claude/skills/s/SKILL.md';
const MESSAGE = {
  dirty: '✗ bijhalen refused: worktree or index has changes; commit or restore them first',
  runningMerge:
    '✗ bijhalen refused: a merge is already in progress (MERGE_HEAD); finish it with git commit -F <file> or abort with bijhalen.mjs terug',
  losseHead: '✗ bijhalen refused: HEAD is not on a branch',
  geenCommit: (ref: string) => `✗ bijhalen refused: ${ref} is no commit`,
  geenOpvolger: (ref: string) => `✗ bijhalen refused: ${ref} is no descendant of HEAD; use bijhalen.mjs main`,
  achterloop: '✗ bijhalen refused: HEAD is only behind origin/main; use bijhalen.mjs volg origin/main',
  untracked: '✗ bijhalen refused: untracked files would be overwritten:',
  geenMerge: '✗ bijhalen refused: no merge in progress; nothing to restore',
  changed: '✗ bijhalen refused: these files changed after bijhalen; commit, restore or keep them first:',
  symlink: '✗ bijhalen refused: symlink or submodule on a changed path:',
  conflict: '✗ bijhalen: conflict in 1 file(s); nothing has changed:',
  mergeTreeFaalt: '✗ bijhalen: git merge-tree fails:',
  nietsBij: '✓ nothing to sync',
  aborted: '✓ merge aborted; index and writable files are back at HEAD',
  blokKop: 'Protected, update with Edit (owner approval)',
};

type Outcome<T> = { ok: true; value: T } | { ok: false; error: string };

function field(raw: unknown): Record<string, unknown> {
  if (typeof raw !== 'object' || raw === null) throw new Error('object expected');
  return Object.fromEntries(Object.entries(raw));
}

function strings(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.filter((s): s is string => typeof s === 'string') : [];
}

function exportFn(name: string): (...args: unknown[]) => unknown {
  const f: unknown = typeof mod === 'object' && mod !== null ? Reflect.get(mod, name) : undefined;
  // An assertion (no throw): a missing export is a failing test, not an import or type error.
  expect(typeof f, `export ${name}`).toBe('function');
  if (typeof f !== 'function') return () => undefined;
  return (...args) => {
    const out: unknown = Reflect.apply(f, mod, args);
    return out;
  };
}

function attemptQuery<T>(f: () => T): Outcome<T> {
  try {
    return { ok: true, value: f() };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

describe('bijhalen: isSandboxBeschermd and verdeelPaden', () => {
  const isProtected = (filePath: string): unknown => exportFn('isSandboxBeschermd')(filePath);

  test('bijhalen/AC-1: the three prefixes and the two exact names are protected, the rest is not', () => {
    const accepted = [
      '.claude/skills/deliver/SKILL.md',
      '.claude/skills/s/SKILL.md',
      '.claude/agents/tester.md',
      '.claude/hooks/pre.sh',
      '.claude/settings.json',
      '.claude/settings.local.json',
    ];
    const rejected = ['.claude/rules/x.md', '.claude/settings.jsonc', '.claude/skillsx/a', 'docs/a.md'];

    expect(accepted.map(isProtected)).toStrictEqual(accepted.map(() => true));
    expect(rejected.map(isProtected)).toStrictEqual(rejected.map(() => false));
  });

  test('bijhalen/AC-1: verdeelPaden puts a non-writable path under beschermd, also outside the list', () => {
    const f = exportFn('verdeelPaden');
    const raw = field(
      f(['docs/a.md', 'docs/alleen-lezen.md', SKILL], (filePath: string) => filePath !== 'docs/alleen-lezen.md'),
    );

    expect(strings(raw['schrijven'])).toStrictEqual(['docs/a.md']);
    expect(strings(raw['beschermd'])).toStrictEqual(['docs/alleen-lezen.md', SKILL]);
  });

  test('bijhalen/AC-1: verdeelPaden puts a path from the list under beschermd also when schrijfbaar returns true', () => {
    const raw = field(exportFn('verdeelPaden')(['.claude/settings.json', 'docs/a.md'], () => true));

    expect(strings(raw['schrijven'])).toStrictEqual(['docs/a.md']);
    expect(strings(raw['beschermd'])).toStrictEqual(['.claude/settings.json']);
  });

  test('bijhalen/AC-1: verdeelPaden keeps the order of the input', () => {
    const input = ['docs/z.md', SKILL, 'docs/ro.md', 'docs/a.md', '.claude/settings.json', 'docs/m.md'];
    const raw = field(exportFn('verdeelPaden')(input, (filePath: string) => filePath !== 'docs/ro.md'));

    expect(strings(raw['schrijven'])).toStrictEqual(['docs/z.md', 'docs/a.md', 'docs/m.md']);
    expect(strings(raw['beschermd'])).toStrictEqual([SKILL, 'docs/ro.md', '.claude/settings.json']);
  });
});

describe('bijhalen: bijhalenArgumenten', () => {
  const argList = (args: string[]): Outcome<unknown> => attemptQuery(() => exportFn('bijhalenArgumenten')(args));

  test('bijhalen/AC-2: main, terug and volg with a ref are valid', () => {
    expect([argList(['main']), argList(['terug']), argList(['volg', 'origin/x'])]).toStrictEqual([
      { ok: true, value: { stand: 'main' } },
      { ok: true, value: { stand: 'terug' } },
      { ok: true, value: { stand: 'volg', ref: 'origin/x' } },
    ]);
  });

  test.each([
    { name: 'empty input', args: [] },
    { name: 'an unknown mode', args: ['unknown'] },
    { name: 'volg without ref', args: ['volg'] },
    { name: 'a ref that starts with -', args: ['volg', '-f'] },
    { name: 'a ref that starts with --', args: ['volg', '--force'] },
    { name: 'an extra argument after main', args: ['main', 'extra'] },
    { name: 'an extra argument after terug', args: ['terug', 'extra'] },
    { name: 'an extra argument after volg <ref>', args: ['volg', 'origin/x', 'extra'] },
  ])('bijhalen/AC-2: the usage message for $naam', ({ args }) => {
    expect(argList(args)).toStrictEqual({ ok: false, error: USAGE });
  });

  test('bijhalen/AC-2: GEBRUIK is exported with the literal text from the spec', () => {
    expect(typeof mod === 'object' && mod !== null ? Reflect.get(mod, 'GEBRUIK') : undefined).toBe(USAGE);
  });
});

describe('bijhalen: pasWerkmapToe', () => {
  type State = { content: Buffer; executable: boolean };
  const state = (text: string, executable: boolean): State => ({ content: Buffer.from(text), executable });
  const step = (filePath: string, text: string | null, executable: boolean) => ({
    filePath,
    content: text === null ? null : Buffer.from(text),
    executable,
  });

  // In-memory io; `faalOp` is the path for which schrijf throws an error (without changing anything).
  function memory(start: Record<string, State>, failAt: string | null) {
    const shop = new Map(Object.entries(start));
    const io = {
      read: (filePath: string): State | null => shop.get(filePath) ?? null,
      write: (filePath: string, content: Buffer, executable: boolean): void => {
        if (filePath === failAt) throw new Error('disk full');
        shop.set(filePath, { content, executable });
      },
      remove: (filePath: string): void => {
        shop.delete(filePath);
      },
    };
    const condition = (): Record<string, string> =>
      Object.fromEntries(
        [...shop].map(([filePath, s]) => [filePath, `${s.executable ? 'x' : '-'}:${s.content.toString()}`]),
      );
    return { io, condition };
  }

  const start = (): Record<string, State> => ({ a: state('a old', false), c: state('c old', true) });

  test('bijhalen/AC-3: schrijf fails at the second step: deleted and changed paths are restored, the error comes through', () => {
    const { io, condition } = memory(start(), 'b');
    const before = condition();
    const steps = [step('c', null, false), step('b', 'b new', false), step('a', 'a new', true)];

    const out = attemptQuery(() => exportFn('pasWerkmapToe')(steps, io));

    expect(out).toStrictEqual({ ok: false, error: 'disk full' });
    expect(condition()).toStrictEqual(before);
    expect(condition()).toStrictEqual({ a: '-:a old', c: 'x:c old' });
  });

  test('bijhalen/AC-3: an earlier changed path gets its old content and executable bit back', () => {
    const { io, condition } = memory(start(), 'c');
    const steps = [step('a', 'a new', true), step('c', 'c new', false)];

    const out = attemptQuery(() => exportFn('pasWerkmapToe')(steps, io));

    expect(out).toStrictEqual({ ok: false, error: 'disk full' });
    expect(condition()).toStrictEqual({ a: '-:a old', c: 'x:c old' });
  });

  test('bijhalen/AC-3: without an error all steps are applied, also mode and deletion', () => {
    const { io, condition } = memory(start(), null);
    const steps = [step('c', null, false), step('b', 'b new', true), step('a', 'a new', true)];

    const out = attemptQuery(() => exportFn('pasWerkmapToe')(steps, io));

    expect(out.ok).toBe(true);
    expect(condition()).toStrictEqual({ a: 'x:a new', b: 'x:b new' });
  });
});

// Git fixtures.
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tmp(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

const GIT_ENVIRONMENT = {
  ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_'))),
  ...GIT_ENV,
};

function git(dir: string, ...args: string[]) {
  return spawnSync('git', args, { cwd: dir, encoding: 'utf8', env: GIT_ENVIRONMENT });
}

function gitOutput(dir: string, ...args: string[]): string {
  const r = git(dir, ...args);
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}

type Change = {
  write?: Record<string, string>;
  remove?: string[];
  exec?: string[];
  noExec?: string[];
  symlink?: Record<string, string>;
};
type Fix = { dir: string; tmpDir: string; base: string };
type Scen = Fix & { origin: string };

function writeFile(dir: string, filePath: string, content: string): void {
  mkdirSync(path.dirname(path.join(dir, filePath)), { recursive: true });
  writeFileSync(path.join(dir, filePath), content);
}

function apply(dir: string, w: Change): void {
  for (const [filePath, content] of Object.entries(w.write ?? {})) writeFile(dir, filePath, content);
  for (const filePath of w.remove ?? []) rmSync(path.join(dir, filePath));
  for (const filePath of w.exec ?? []) chmodSync(path.join(dir, filePath), 0o755);
  for (const filePath of w.noExec ?? []) chmodSync(path.join(dir, filePath), 0o644);
  for (const [filePath, target] of Object.entries(w.symlink ?? {})) symlinkSync(target, path.join(dir, filePath));
}

const BASE: Record<string, string> = {
  'docs/a.md': 'a old\n',
  'docs/b.md': 'b old\n',
  'docs/d.md': 'd\n',
  'docs/modus.sh': 'echo mode\n',
  'docs/run.sh': 'echo run\n',
  [SKILL]: 'skill old\n',
};
const OWN: Change = { write: { 'docs/eigen.md': 'own\n' } };
const EDIT: Change = {
  write: { 'docs/a.md': 'a new\n', 'docs/nieuw/c.md': 'c new\n', [SKILL]: 'skill new\n' },
  remove: ['docs/b.md'],
};

function commit(dir: string, notice: string): string {
  gitOutput(dir, 'add', '-A');
  gitOutput(dir, 'commit', '-q', '-m', notice);
  return gitOutput(dir, 'rev-parse', 'HEAD');
}

// Clean branch `feat` on a base commit; docs/run.sh is executable.
function makeFix(): Fix {
  const dir = tmp('bh-repo-');
  gitOutput(dir, 'init', '-q', '-b', 'main');
  gitOutput(dir, 'config', 'commit.gpgsign', 'false');
  apply(dir, { write: BASE, exec: [] });
  chmodSync(path.join(dir, 'docs/run.sh'), 0o755);
  const base = commit(dir, 'base');
  gitOutput(dir, 'switch', '-q', '-c', 'feat');
  return { dir, tmpDir: tmp('bh-tmpdir-'), base };
}

// Commit on the base via a detached HEAD, so the worktree of `feat` stays untouched.
function makeCommit(fix: Fix, w: Change): string {
  gitOutput(fix.dir, 'switch', '-q', '--detach', fix.base);
  apply(fix.dir, w);
  const sha = commit(fix.dir, 'change');
  gitOutput(fix.dir, 'switch', '-q', 'feat');
  return sha;
}

function putOrigin(fix: Fix, sha: string): void {
  gitOutput(fix.dir, 'update-ref', 'refs/remotes/origin/main', sha);
}

// `feat` with an optional commit of its own, and origin/main on the base plus `origin`.
function fixScen(own: Change | null, origin: Change): Scen {
  const fix = makeFix();
  if (own !== null) {
    apply(fix.dir, own);
    commit(fix.dir, 'own');
  }
  const sha = makeCommit(fix, origin);
  putOrigin(fix, sha);
  return { ...fix, origin: sha };
}

// origin/main with a different history (no common ancestor).
function makeOrphan(fix: Fix): string {
  gitOutput(fix.dir, 'switch', '-q', '--orphan', 'wees');
  writeFile(fix.dir, 'wees.md', 'x\n');
  const sha = commit(fix.dir, 'wees');
  gitOutput(fix.dir, 'switch', '-q', 'feat');
  gitOutput(fix.dir, 'branch', '-q', '-D', 'wees');
  return sha;
}

type Output = { status: number | null; out: string };

function run(fix: Fix, ...args: string[]): Output {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: fix.dir,
    encoding: 'utf8',
    env: { ...GIT_ENVIRONMENT, TMPDIR: fix.tmpDir },
  });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

function readFile(filePath: string): string | null {
  let fd: number | null = null;
  try {
    // One open with O_NOFOLLOW; mode and content come from the same fd (no lstat-then-read).
    fd = openSync(filePath, constants.O_RDONLY | constants.O_NOFOLLOW);
    return `${(fstatSync(fd).mode & 0o777).toString(8)}:${readFileSync(fd).toString('hex')}`;
  } catch {
    return null;
  } finally {
    if (fd !== null) closeSync(fd);
  }
}

function readlinkOrNull(filePath: string): string | null {
  try {
    return readlinkSync(filePath);
  } catch {
    return null;
  }
}

function readText(filePath: string): string | null {
  try {
    return readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }
}

const RECORDING_PADS = [
  'docs/a.md',
  'docs/b.md',
  'docs/d.md',
  'docs/eigen.md',
  'docs/nieuw/c.md',
  'docs/modus.sh',
  'docs/run.sh',
  'docs/link',
  SKILL,
];

// State of HEAD, refs, index, status and files, to test "byte for byte equal".
function recording(fix: Fix) {
  const d = fix.dir;
  return {
    head: gitOutput(d, 'rev-parse', 'HEAD'),
    refs: gitOutput(d, 'for-each-ref'),
    symref: git(d, 'symbolic-ref', '-q', 'HEAD').stdout,
    index: gitOutput(d, 'ls-files', '-s'),
    status: gitOutput(d, 'status', '--porcelain=v1', '-z', '--untracked-files=all'),
    mergeHead: existsSync(path.join(d, '.git/MERGE_HEAD')),
    mergeMsg: existsSync(path.join(d, '.git/MERGE_MSG')),
    files: Object.fromEntries(RECORDING_PADS.map((filePath) => [filePath, readFile(path.join(d, filePath))])),
  };
}

function linesAfter(out: string, heading: string): string[] {
  const lines = out.split('\n').map((r) => r.trim());
  const i = lines.indexOf(heading);
  if (i < 0) return [];
  const rest = lines.slice(i + 1);
  const end = rest.indexOf('');
  return end < 0 ? rest : rest.slice(0, end);
}

// The block with protected paths: `<pad> ← <tmp-pad>` or `<pad> verwijderen (eigenaar)`.
type BlockLine = { filePath: string; tmp: string | null };

function block(out: string): BlockLine[] {
  return out.split('\n').flatMap((line): BlockLine[] => {
    const fresh = /^(.+?) ← (.+)$/.exec(line.trim());
    if (fresh !== null) return [{ filePath: String(fresh[1]), tmp: String(fresh[2]) }];
    const gone = /^(.+) delete \(owner\)$/.exec(line.trim());
    return gone === null ? [] : [{ filePath: String(gone[1]), tmp: null }];
  });
}

function tmpPath(fix: Fix, sha: string, filePath: string): string {
  return path.join(fix.tmpDir, 'bijhalen', sha, filePath);
}

function refuses(fix: Fix, args: string[], message: string): string {
  const before = recording(fix);
  const r = run(fix, ...args);
  expect(r.status, r.out).toBe(1);
  expect(r.out).toContain(message);
  expect(recording(fix)).toStrictEqual(before);
  return r.out;
}

// State after AC-4: `bijhalen.mjs main` has succeeded (the assertion on the exit code is here).
function afterMain() {
  const fix = fixScen(OWN, EDIT);
  const headFor = gitOutput(fix.dir, 'rev-parse', 'HEAD');
  const boom = gitOutput(fix.dir, 'merge-tree', '--write-tree', 'HEAD', 'origin/main').split('\n')[0] ?? '';
  const r = run(fix, 'main');
  expect(r.status, r.out).toBe(0);
  return { fix, headFor, boom, out: r.out };
}

describe('bijhalen: main (git fixture)', () => {
  test('bijhalen/AC-4: main puts the merge in the index and MERGE_HEAD and writes only the ordinary paths', () => {
    const { fix, headFor, boom, out } = afterMain();
    const d = fix.dir;

    expect(gitOutput(d, 'rev-parse', 'HEAD')).toBe(headFor);
    expect(gitOutput(d, 'rev-parse', 'MERGE_HEAD')).toBe(fix.origin);
    expect(gitOutput(d, 'write-tree')).toBe(boom);
    expect(readText(path.join(d, 'docs/a.md'))).toBe('a new\n');
    expect(existsSync(path.join(d, 'docs/b.md'))).toBe(false);
    expect(readText(path.join(d, 'docs/nieuw/c.md'))).toBe('c new\n');
    expect(readText(path.join(d, 'docs/eigen.md'))).toBe('own\n');
    expect(readText(path.join(d, SKILL))).toBe('skill old\n');
    expect(gitOutput(d, 'diff', '--name-only')).toBe(SKILL);
    expect(out).toContain(MESSAGE.blokKop);
    expect(block(out)).toStrictEqual([{ filePath: SKILL, tmp: tmpPath(fix, fix.origin, SKILL) }]);
    expect(readText(tmpPath(fix, fix.origin, SKILL))).toBe('skill new\n');
  });

  test('bijhalen/AC-4: main reports the merge with the sha of origin/main and writes MERGE_MSG that starts with Merge', () => {
    const { fix, out } = afterMain();

    const sha = /✓ merge is in the index \(MERGE_HEAD ([0-9a-f]{7,40})\)/.exec(out)?.[1] ?? '';
    expect(sha).not.toBe('');
    expect(fix.origin.startsWith(sha)).toBe(true);
    expect(readText(path.join(fix.dir, '.git/MERGE_MSG'))?.startsWith('Merge ')).toBe(true);
  });

  test('bijhalen/AC-5: after making the protected file equal git commit -F makes a merge commit with two parents', () => {
    const { fix, headFor, boom } = afterMain();
    const d = fix.dir;
    const fresh = readText(tmpPath(fix, fix.origin, SKILL));
    expect(fresh).not.toBeNull();
    writeFileSync(path.join(d, SKILL), fresh ?? '');
    const notice = path.join(fix.tmpDir, 'bericht.txt');
    writeFileSync(notice, 'Merge origin/main\n');

    gitOutput(d, 'commit', '-q', '-F', notice);

    expect(gitOutput(d, 'rev-list', '--parents', '-n1', 'HEAD').split(' ').slice(1)).toStrictEqual([
      headFor,
      fix.origin,
    ]);
    expect(gitOutput(d, 'rev-parse', 'HEAD^{tree}')).toBe(boom);
    expect(gitOutput(d, 'status', '--porcelain', '--untracked-files=no')).toBe('');
    expect(existsSync(path.join(d, '.git/MERGE_HEAD'))).toBe(false);
  });
});

describe('bijhalen: conflict and merge-tree error (git fixture)', () => {
  test('bijhalen/AC-6: a conflict gives exit code 1, names the path and leaves HEAD, index and worktree byte for byte equal', () => {
    const fix = fixScen({ write: { 'docs/a.md': 'a own\n' } }, { write: { 'docs/a.md': 'a main\n' } });
    const before = recording(fix);

    const r = run(fix, 'main');

    expect(r.status, r.out).toBe(1);
    expect(r.out).toContain(MESSAGE.conflict);
    expect(linesAfter(r.out, MESSAGE.conflict)).toStrictEqual(['docs/a.md']);
    expect(recording(fix)).toStrictEqual(before);
    expect(existsSync(path.join(fix.dir, '.git/MERGE_HEAD'))).toBe(false);
  });

  test('bijhalen/AC-6: a merge-tree error (other history) gives the error message and not the conflict message', () => {
    const fix = makeFix();
    apply(fix.dir, OWN);
    commit(fix.dir, 'own');
    putOrigin(fix, makeOrphan(fix));
    const before = recording(fix);

    const r = run(fix, 'main');

    expect(r.status, r.out).toBe(1);
    expect(r.out).toContain(MESSAGE.mergeTreeFaalt);
    expect(r.out).toContain('nothing has changed');
    expect(r.out).not.toContain('conflict in');
    expect(recording(fix)).toStrictEqual(before);
    expect(existsSync(path.join(fix.dir, '.git/MERGE_HEAD'))).toBe(false);
  });
});

type Stand = { name: string; args: string[]; own: Change | null };
const STATES: Stand[] = [
  { name: 'main', args: ['main'], own: OWN },
  { name: 'volg', args: ['volg', 'origin/main'], own: null },
];

describe('bijhalen: checks beforehand (git fixture)', () => {
  test.each(STATES)('bijhalen/AC-7: $naam with a dirty worktree: refused, nothing changed', ({ args, own }) => {
    const fix = fixScen(own, EDIT);
    writeFile(fix.dir, 'docs/d.md', 'local\n');

    refuses(fix, args, MESSAGE.dirty);
  });

  test.each(STATES)('bijhalen/AC-7: $naam with a staged change: refused, nothing changed', ({ args, own }) => {
    const fix = fixScen(own, EDIT);
    writeFile(fix.dir, 'docs/d.md', 'staged\n');
    gitOutput(fix.dir, 'add', 'docs/d.md');

    refuses(fix, args, MESSAGE.dirty);
  });

  test.each(STATES)('bijhalen/AC-7: $naam with a merge in progress: refused, nothing changed', ({ args, own }) => {
    const fix = fixScen(own, EDIT);
    gitOutput(fix.dir, 'merge', '-q', '-s', 'ours', '--no-commit', '--no-ff', 'origin/main');
    expect(existsSync(path.join(fix.dir, '.git/MERGE_HEAD'))).toBe(true);

    refuses(fix, args, MESSAGE.runningMerge);
  });

  test.each(STATES)('bijhalen/AC-7: $naam with a detached HEAD: refused, nothing changed', ({ args, own }) => {
    const fix = fixScen(own, EDIT);
    gitOutput(fix.dir, 'switch', '-q', '--detach');

    refuses(fix, args, MESSAGE.losseHead);
  });

  test('bijhalen/AC-7: main without origin/main: origin/main is no commit', () => {
    const fix = fixScen(OWN, EDIT);
    gitOutput(fix.dir, 'update-ref', '-d', 'refs/remotes/origin/main');

    refuses(fix, ['main'], MESSAGE.geenCommit('origin/main'));
  });

  test.each(['origin/nowhere', 'HEAD^{tree}'])('bijhalen/AC-7: volg with %s that is no commit: refused', (ref) => {
    const fix = fixScen(null, EDIT);

    refuses(fix, ['volg', ref], MESSAGE.geenCommit(ref));
  });

  test.each(STATES)(
    'bijhalen/AC-7: $naam with an untracked file on another path: not dirty, the file stays',
    ({ args, own }) => {
      const fix = fixScen(own, EDIT);
      writeFile(fix.dir, 'notities.txt', 'note\n');

      const r = run(fix, ...args);

      expect(r.status, r.out).toBe(0);
      expect(readText(path.join(fix.dir, 'notities.txt'))).toBe('note\n');
      expect(readText(path.join(fix.dir, 'docs/a.md'))).toBe('a new\n');
    },
  );

  test.each(STATES)(
    'bijhalen/AC-8: $naam with an untracked file on a path that the target adds: refused, byte for byte equal',
    ({ args, own }) => {
      const fix = fixScen(own, EDIT);
      writeFile(fix.dir, 'docs/nieuw/c.md', 'local\n');

      const out = refuses(fix, args, MESSAGE.untracked);

      expect(linesAfter(out, MESSAGE.untracked)).toStrictEqual(['docs/nieuw/c.md']);
      expect(readText(path.join(fix.dir, 'docs/nieuw/c.md'))).toBe('local\n');
    },
  );
});

describe('bijhalen: untracked file equal to the target (git fixture)', () => {
  const ADOPTED = 'Taken over (untracked, byte for byte equal to the target):';

  test.each(STATES)(
    'bijhalen/AC-15: $naam takes over an untracked file that is byte for byte equal to the target and reports it',
    ({ args, own }) => {
      const fix = fixScen(own, EDIT);
      writeFile(fix.dir, 'docs/nieuw/c.md', 'c new\n');

      const r = run(fix, ...args);

      expect(r.status, r.out).toBe(0);
      expect(linesAfter(r.out, ADOPTED)).toStrictEqual(['docs/nieuw/c.md']);
      expect(gitOutput(fix.dir, 'ls-files', '--', 'docs/nieuw/c.md')).toBe('docs/nieuw/c.md');
      expect(readText(path.join(fix.dir, 'docs/nieuw/c.md'))).toBe('c new\n');
      expect(gitOutput(fix.dir, 'diff', '--name-only')).toBe(SKILL);
      expect(gitOutput(fix.dir, 'ls-files', '--others', '--exclude-standard')).toBe('');
    },
  );

  test('bijhalen/AC-15: main with an equal and a differing untracked file refuses only for the differing one', () => {
    const fix = fixScen(OWN, {
      write: { 'docs/nieuw/c.md': 'c new\n', 'docs/nieuw/e.md': 'e new\n' },
    });
    writeFile(fix.dir, 'docs/nieuw/c.md', 'c new\n');
    writeFile(fix.dir, 'docs/nieuw/e.md', 'local\n');

    const out = refuses(fix, ['main'], MESSAGE.untracked);

    expect(linesAfter(out, MESSAGE.untracked)).toStrictEqual(['docs/nieuw/e.md']);
    expect(out).not.toContain(ADOPTED);
    expect(readText(path.join(fix.dir, 'docs/nieuw/e.md'))).toBe('local\n');
    expect(readText(path.join(fix.dir, 'docs/nieuw/c.md'))).toBe('c new\n');
  });

  test.each(['fifo', 'directory'])(
    'bijhalen/AC-15: an untracked %s on the path counts as differing: refused, not opened',
    (kind) => {
      const fix = fixScen(OWN, { write: { 'docs/nieuw/f.md': 'f new\n' } });
      const target = path.join(fix.dir, 'docs/nieuw/f.md');
      mkdirSync(path.dirname(target), { recursive: true });
      if (kind === 'fifo') expect(spawnSync('mkfifo', [target]).status).toBe(0);
      else mkdirSync(target);

      const out = refuses(fix, ['main'], MESSAGE.untracked);

      expect(linesAfter(out, MESSAGE.untracked)).toStrictEqual(['docs/nieuw/f.md']);
    },
  );

  test('bijhalen/AC-15: an untracked file that differs only in the executable bit is still taken over, with the mode of the target', () => {
    const fix = fixScen(OWN, { write: { 'docs/nieuw/x.sh': 'echo x\n' }, exec: ['docs/nieuw/x.sh'] });
    writeFile(fix.dir, 'docs/nieuw/x.sh', 'echo x\n');

    const r = run(fix, 'main');

    expect(r.status, r.out).toBe(0);
    expect(statSync(path.join(fix.dir, 'docs/nieuw/x.sh')).mode & 0o111).not.toBe(0);
    expect(gitOutput(fix.dir, 'ls-files', '-s', 'docs/nieuw/x.sh')).toMatch(/^100755 /);
  });
});

describe('bijhalen: volg (git fixture)', () => {
  test('bijhalen/AC-9: volg sets the branch and the index to the ref, writes the ordinary paths and leaves the protected file old', () => {
    const fix = fixScen(null, EDIT);
    const d = fix.dir;

    const r = run(fix, 'volg', 'origin/main');

    expect(r.status, r.out).toBe(0);
    expect(gitOutput(d, 'rev-parse', 'refs/heads/feat')).toBe(fix.origin);
    expect(gitOutput(d, 'symbolic-ref', 'HEAD')).toBe('refs/heads/feat');
    expect(gitOutput(d, 'write-tree')).toBe(gitOutput(d, 'rev-parse', 'origin/main^{tree}'));
    expect(readText(path.join(d, 'docs/a.md'))).toBe('a new\n');
    expect(existsSync(path.join(d, 'docs/b.md'))).toBe(false);
    expect(readText(path.join(d, 'docs/nieuw/c.md'))).toBe('c new\n');
    expect(readText(path.join(d, SKILL))).toBe('skill old\n');
    expect(existsSync(path.join(d, '.git/MERGE_HEAD'))).toBe(false);
    expect(r.out).toMatch(/✓ feat is at [0-9a-f]{7,40}/);
    expect(block(r.out)).toStrictEqual([{ filePath: SKILL, tmp: tmpPath(fix, fix.origin, SKILL) }]);
    expect(readText(tmpPath(fix, fix.origin, SKILL))).toBe('skill new\n');
  });

  test('bijhalen/AC-9: a ref equal to HEAD gives nothing to sync and changes nothing', () => {
    const fix = fixScen(null, EDIT);
    const before = recording(fix);

    const r = run(fix, 'volg', 'HEAD');

    expect(r.status, r.out).toBe(0);
    expect(r.out).toContain(MESSAGE.nietsBij);
    expect(recording(fix)).toStrictEqual(before);
  });

  test('bijhalen/AC-9: a ref that is no descendant gives the fast-forward message and changes nothing', () => {
    const fix = fixScen(OWN, EDIT);

    refuses(fix, ['volg', 'origin/main'], MESSAGE.geenOpvolger('origin/main'));
  });
});

describe('bijhalen: main with an ancestor relation (git fixture)', () => {
  test('bijhalen/AC-10: HEAD is an ancestor of origin/main: main refers to volg origin/main and changes nothing', () => {
    const fix = fixScen(null, EDIT);

    refuses(fix, ['main'], MESSAGE.achterloop);
  });

  test('bijhalen/AC-10: origin/main is an ancestor of HEAD: nothing to sync, no MERGE_HEAD, nothing changed', () => {
    const fix = fixScen(OWN, EDIT);
    putOrigin(fix, fix.base);
    const before = recording(fix);

    const r = run(fix, 'main');

    expect(r.status, r.out).toBe(0);
    expect(r.out).toContain(MESSAGE.nietsBij);
    expect(existsSync(path.join(fix.dir, '.git/MERGE_HEAD'))).toBe(false);
    expect(recording(fix)).toStrictEqual(before);
  });
});

describe('bijhalen: terug (git fixture)', () => {
  test('bijhalen/AC-11: terug restores index and ordinary paths to HEAD, cleans up the merge and names the protected file', () => {
    const { fix, headFor } = afterMain();
    const d = fix.dir;
    writeFileSync(path.join(d, SKILL), 'skill new\n');

    const r = run(fix, 'terug');

    expect(r.status, r.out).toBe(0);
    expect(r.out).toContain(MESSAGE.aborted);
    expect(gitOutput(d, 'rev-parse', 'HEAD')).toBe(headFor);
    expect(gitOutput(d, 'write-tree')).toBe(gitOutput(d, 'rev-parse', 'HEAD^{tree}'));
    expect(readText(path.join(d, 'docs/a.md'))).toBe('a old\n');
    expect(readText(path.join(d, 'docs/b.md'))).toBe('b old\n');
    expect(existsSync(path.join(d, 'docs/nieuw/c.md'))).toBe(false);
    expect(readText(path.join(d, 'docs/eigen.md'))).toBe('own\n');
    expect(existsSync(path.join(d, '.git/MERGE_HEAD'))).toBe(false);
    expect(existsSync(path.join(d, '.git/MERGE_MSG'))).toBe(false);
    expect(block(r.out)).toStrictEqual([{ filePath: SKILL, tmp: tmpPath(fix, headFor, SKILL) }]);
    expect(readText(tmpPath(fix, headFor, SKILL))).toBe('skill old\n');
  });

  test('bijhalen/AC-11: without a merge in progress terug refuses and changes nothing', () => {
    const fix = fixScen(OWN, EDIT);

    refuses(fix, ['terug'], MESSAGE.geenMerge);
  });

  test('bijhalen/AC-11: a writable path changed after main: terug refuses with that path and leaves file, index and MERGE_HEAD in place', () => {
    const { fix } = afterMain();
    writeFileSync(path.join(fix.dir, 'docs/a.md'), 'a own work\n');
    const before = recording(fix);

    const r = run(fix, 'terug');

    expect(r.status, r.out).toBe(1);
    expect(r.out).toContain(MESSAGE.changed);
    expect(linesAfter(r.out, MESSAGE.changed)).toStrictEqual(['docs/a.md']);
    expect(recording(fix)).toStrictEqual(before);
    expect(before.mergeHead).toBe(true);
    expect(readText(path.join(fix.dir, 'docs/a.md'))).toBe('a own work\n');
  });
});

describe('bijhalen: mode, symlinks and tmp subdirectory (git fixture)', () => {
  const MODE: Change = { exec: ['docs/modus.sh'], noExec: ['docs/run.sh'] };

  test.each(STATES)(
    'bijhalen/AC-12: $naam carries a mode-only change (executable bit on and off) and the worktree does not differ from the index',
    ({ args, own }) => {
      const fix = fixScen(own, MODE);
      const d = fix.dir;

      const r = run(fix, ...args);

      expect(r.status, r.out).toBe(0);
      expect(statSync(path.join(d, 'docs/modus.sh')).mode & 0o111).not.toBe(0);
      expect(statSync(path.join(d, 'docs/run.sh')).mode & 0o111).toBe(0);
      expect(gitOutput(d, 'ls-files', '-s', 'docs/modus.sh')).toMatch(/^100755 /);
      expect(gitOutput(d, 'ls-files', '-s', 'docs/run.sh')).toMatch(/^100644 /);
      expect(gitOutput(d, 'diff', '--name-only')).toBe('');
    },
  );

  test.each(STATES)(
    'bijhalen/AC-12: $naam with a symlink on a changed writable path gives the symlink message and changes nothing',
    ({ args, own }) => {
      const fix = fixScen(own, { write: { 'docs/a.md': 'a new\n' }, symlink: { 'docs/link': 'a.md' } });

      const out = refuses(fix, args, MESSAGE.symlink);

      expect(linesAfter(out, MESSAGE.symlink)).toStrictEqual(['docs/link']);
    },
  );

  test('bijhalen/AC-12: the tmp subdirectory of another target commit stays, that of the same target commit is emptied first', () => {
    const fix = fixScen(OWN, EDIT);
    const other = tmpPath(fix, 'f'.repeat(40), SKILL);
    const oldStale = tmpPath(fix, fix.origin, 'stale.txt');
    const oldSkill = tmpPath(fix, fix.origin, '.claude/skills/s/OUD.md');
    const existing: Record<string, string> = { [other]: 'other run\n', [oldStale]: 'stale\n', [oldSkill]: 'old\n' };
    for (const [filePath, content] of Object.entries(existing)) {
      mkdirSync(path.dirname(filePath), { recursive: true });
      writeFileSync(filePath, content);
    }

    const r = run(fix, 'main');

    expect(r.status, r.out).toBe(0);
    expect(readText(other)).toBe('other run\n');
    expect(existsSync(oldStale)).toBe(false);
    expect(existsSync(oldSkill)).toBe(false);
    expect(readText(tmpPath(fix, fix.origin, SKILL))).toBe('skill new\n');
  });
});

describe('bijhalen: extra coverage from the build review (git fixture)', () => {
  const SYMLINK_MESSAGE = '✗ bijhalen refused: a directory on the path is a symlink:';
  const RESTORED = /✗ bijhalen: .+; everything is restored/;

  test('bijhalen/AC-11: an own change staged after main: terug refuses with that path and changes nothing', () => {
    const { fix } = afterMain();
    writeFile(fix.dir, 'docs/d.md', 'staged own work\n');
    gitOutput(fix.dir, 'add', 'docs/d.md');

    const out = refuses(fix, ['terug'], MESSAGE.changed);

    expect(linesAfter(out, MESSAGE.changed)).toStrictEqual(['docs/d.md']);
    expect(existsSync(path.join(fix.dir, '.git/MERGE_HEAD'))).toBe(true);
  });

  test.each(STATES)(
    'bijhalen/AC-13: $naam with an untracked symlink as a directory on the path: refused, nothing outside the worktree',
    ({ args, own }) => {
      const fix = fixScen(own, EDIT);
      const outside = tmp('bh-outside-');
      symlinkSync(outside, path.join(fix.dir, 'docs/nieuw'));

      const out = refuses(fix, args, SYMLINK_MESSAGE);

      expect(out).toContain('docs/nieuw');
      expect(readdirSync(outside)).toStrictEqual([]);
    },
  );

  // If a step after the worktree files fails, everything is restored and the script reports "alles is teruggezet".
  function restored(fix: Fix, args: string[]): string {
    const before = recording(fix);
    const r = run(fix, ...args);
    expect(r.status, r.out).toBe(1);
    expect(r.out).toMatch(RESTORED);
    expect(r.out).not.toContain('at ');
    expect(recording(fix)).toStrictEqual(before);
    return r.out;
  }

  test.each(STATES)(
    'bijhalen/AC-14: $naam with .git/index.lock (step 3 fails): everything restored',
    ({ args, own }) => {
      const fix = fixScen(own, EDIT);
      writeFileSync(path.join(fix.dir, '.git/index.lock'), '');

      restored(fix, args);

      expect(readText(path.join(fix.dir, 'docs/a.md'))).toBe('a old\n');
    },
  );

  test('bijhalen/AC-14: volg with .git/refs/heads/feat.lock (step 4 fails): worktree and index restored', () => {
    const fix = fixScen(null, EDIT);
    writeFileSync(path.join(fix.dir, '.git/refs/heads/feat.lock'), '');

    restored(fix, ['volg', 'origin/main']);

    expect(gitOutput(fix.dir, 'rev-parse', 'refs/heads/feat')).toBe(fix.base);
    expect(readText(path.join(fix.dir, 'docs/a.md'))).toBe('a old\n');
  });

  test('bijhalen/AC-14: main whose MERGE_HEAD cannot be written (step 4 fails): worktree and index restored', () => {
    const fix = fixScen(OWN, EDIT);
    symlinkSync('/nonexistent/map/MERGE_HEAD', path.join(fix.dir, '.git/MERGE_HEAD'));

    restored(fix, ['main']);

    expect(readFile(path.join(fix.dir, '.git/MERGE_HEAD'))).toBeNull();
    expect(readlinkOrNull(path.join(fix.dir, '.git/MERGE_HEAD'))).toBe('/nonexistent/map/MERGE_HEAD');
    expect(readText(path.join(fix.dir, 'docs/a.md'))).toBe('a old\n');
  });

  test('bijhalen/AC-14: a write error at script level (directory is an ignored file): message writing fails, everything equal', () => {
    const fix = fixScen(OWN, EDIT);
    writeFileSync(path.join(fix.dir, '.git/info/exclude'), 'docs/nieuw\n');
    writeFileSync(path.join(fix.dir, 'docs/nieuw'), 'not a directory\n');

    const out = restored(fix, ['main']);

    expect(out).toContain('writing fails');
    expect(readText(path.join(fix.dir, 'docs/nieuw'))).toBe('not a directory\n');
    expect(readText(path.join(fix.dir, 'docs/a.md'))).toBe('a old\n');
  });
});
