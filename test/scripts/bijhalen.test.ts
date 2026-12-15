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

const GEBRUIK = 'Usage: node scripts/kit/bijhalen.mjs main | volg <ref> | terug';
const SKILL = '.claude/skills/s/SKILL.md';
const MELDING = {
  vuil: '✗ bijhalen refused: worktree or index has changes; commit or restore them first',
  lopendeMerge:
    '✗ bijhalen refused: a merge is already in progress (MERGE_HEAD); finish it with git commit -F <file> or abort with bijhalen.mjs terug',
  losseHead: '✗ bijhalen refused: HEAD is not on a branch',
  geenCommit: (ref: string) => `✗ bijhalen refused: ${ref} is no commit`,
  geenOpvolger: (ref: string) => `✗ bijhalen refused: ${ref} is no descendant of HEAD; use bijhalen.mjs main`,
  achterloop: '✗ bijhalen refused: HEAD is only behind origin/main; use bijhalen.mjs volg origin/main',
  ongetrackt: '✗ bijhalen refused: untracked files would be overwritten:',
  geenMerge: '✗ bijhalen refused: no merge in progress; nothing to restore',
  gewijzigd: '✗ bijhalen refused: these files changed after bijhalen; commit, restore or keep them first:',
  symlink: '✗ bijhalen refused: symlink or submodule on a changed path:',
  conflict: '✗ bijhalen: conflict in 1 file(s); nothing has changed:',
  mergeTreeFaalt: '✗ bijhalen: git merge-tree fails:',
  nietsBij: '✓ nothing to sync',
  afgebroken: '✓ merge aborted; index and writable files are back at HEAD',
  blokKop: 'Protected, update with Edit (owner approval)',
};

type Uitkomst<T> = { ok: true; waarde: T } | { ok: false; fout: string };

function veld(raw: unknown): Record<string, unknown> {
  if (typeof raw !== 'object' || raw === null) throw new Error('object expected');
  return Object.fromEntries(Object.entries(raw));
}

function strings(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.filter((s): s is string => typeof s === 'string') : [];
}

function exportFn(naam: string): (...args: unknown[]) => unknown {
  const f: unknown = typeof mod === 'object' && mod !== null ? Reflect.get(mod, naam) : undefined;
  // An assertion (no throw): a missing export is a failing test, not an import or type error.
  expect(typeof f, `export ${naam}`).toBe('function');
  if (typeof f !== 'function') return () => undefined;
  return (...args) => {
    const uit: unknown = Reflect.apply(f, mod, args);
    return uit;
  };
}

function probeer<T>(f: () => T): Uitkomst<T> {
  try {
    return { ok: true, waarde: f() };
  } catch (fout) {
    return { ok: false, fout: fout instanceof Error ? fout.message : String(fout) };
  }
}

describe('bijhalen: isSandboxBeschermd and verdeelPaden', () => {
  const beschermd = (pad: string): unknown => exportFn('isSandboxBeschermd')(pad);

  test('bijhalen/AC-1: the three prefixes and the two exact names are protected, the rest is not', () => {
    const ja = [
      '.claude/skills/opleveren/SKILL.md',
      '.claude/skills/s/SKILL.md',
      '.claude/agents/tester.md',
      '.claude/hooks/pre.sh',
      '.claude/settings.json',
      '.claude/settings.local.json',
    ];
    const nee = ['.claude/rules/x.md', '.claude/settings.jsonc', '.claude/skillsx/a', 'docs/a.md'];

    expect(ja.map(beschermd)).toStrictEqual(ja.map(() => true));
    expect(nee.map(beschermd)).toStrictEqual(nee.map(() => false));
  });

  test('bijhalen/AC-1: verdeelPaden puts a non-writable path under beschermd, also outside the list', () => {
    const f = exportFn('verdeelPaden');
    const raw = veld(f(['docs/a.md', 'docs/alleen-lezen.md', SKILL], (pad: string) => pad !== 'docs/alleen-lezen.md'));

    expect(strings(raw['schrijven'])).toStrictEqual(['docs/a.md']);
    expect(strings(raw['beschermd'])).toStrictEqual(['docs/alleen-lezen.md', SKILL]);
  });

  test('bijhalen/AC-1: verdeelPaden puts a path from the list under beschermd also when schrijfbaar returns true', () => {
    const raw = veld(exportFn('verdeelPaden')(['.claude/settings.json', 'docs/a.md'], () => true));

    expect(strings(raw['schrijven'])).toStrictEqual(['docs/a.md']);
    expect(strings(raw['beschermd'])).toStrictEqual(['.claude/settings.json']);
  });

  test('bijhalen/AC-1: verdeelPaden keeps the order of the input', () => {
    const invoer = ['docs/z.md', SKILL, 'docs/ro.md', 'docs/a.md', '.claude/settings.json', 'docs/m.md'];
    const raw = veld(exportFn('verdeelPaden')(invoer, (pad: string) => pad !== 'docs/ro.md'));

    expect(strings(raw['schrijven'])).toStrictEqual(['docs/z.md', 'docs/a.md', 'docs/m.md']);
    expect(strings(raw['beschermd'])).toStrictEqual([SKILL, 'docs/ro.md', '.claude/settings.json']);
  });
});

describe('bijhalen: bijhalenArgumenten', () => {
  const argumenten = (args: string[]): Uitkomst<unknown> => probeer(() => exportFn('bijhalenArgumenten')(args));

  test('bijhalen/AC-2: main, terug and volg with a ref are valid', () => {
    expect([argumenten(['main']), argumenten(['terug']), argumenten(['volg', 'origin/x'])]).toStrictEqual([
      { ok: true, waarde: { stand: 'main' } },
      { ok: true, waarde: { stand: 'terug' } },
      { ok: true, waarde: { stand: 'volg', ref: 'origin/x' } },
    ]);
  });

  test.each([
    { naam: 'empty input', args: [] },
    { naam: 'an unknown mode', args: ['unknown'] },
    { naam: 'volg without ref', args: ['volg'] },
    { naam: 'a ref that starts with -', args: ['volg', '-f'] },
    { naam: 'a ref that starts with --', args: ['volg', '--force'] },
    { naam: 'an extra argument after main', args: ['main', 'extra'] },
    { naam: 'an extra argument after terug', args: ['terug', 'extra'] },
    { naam: 'an extra argument after volg <ref>', args: ['volg', 'origin/x', 'extra'] },
  ])('bijhalen/AC-2: the usage message for $naam', ({ args }) => {
    expect(argumenten(args)).toStrictEqual({ ok: false, fout: GEBRUIK });
  });

  test('bijhalen/AC-2: GEBRUIK is exported with the literal text from the spec', () => {
    expect(typeof mod === 'object' && mod !== null ? Reflect.get(mod, 'GEBRUIK') : undefined).toBe(GEBRUIK);
  });
});

describe('bijhalen: pasWerkmapToe', () => {
  type Staat = { inhoud: Buffer; uitvoerbaar: boolean };
  const staat = (tekst: string, uitvoerbaar: boolean): Staat => ({ inhoud: Buffer.from(tekst), uitvoerbaar });
  const stap = (pad: string, tekst: string | null, uitvoerbaar: boolean) => ({
    pad,
    inhoud: tekst === null ? null : Buffer.from(tekst),
    uitvoerbaar,
  });

  // In-memory io; `faalOp` is the path for which schrijf throws an error (without changing anything).
  function geheugen(start: Record<string, Staat>, faalOp: string | null) {
    const winkel = new Map(Object.entries(start));
    const io = {
      lees: (pad: string): Staat | null => winkel.get(pad) ?? null,
      schrijf: (pad: string, inhoud: Buffer, uitvoerbaar: boolean): void => {
        if (pad === faalOp) throw new Error('disk full');
        winkel.set(pad, { inhoud, uitvoerbaar });
      },
      verwijder: (pad: string): void => {
        winkel.delete(pad);
      },
    };
    const toestand = (): Record<string, string> =>
      Object.fromEntries([...winkel].map(([pad, s]) => [pad, `${s.uitvoerbaar ? 'x' : '-'}:${s.inhoud.toString()}`]));
    return { io, toestand };
  }

  const start = (): Record<string, Staat> => ({ a: staat('a old', false), c: staat('c old', true) });

  test('bijhalen/AC-3: schrijf fails at the second step: deleted and changed paths are restored, the error comes through', () => {
    const { io, toestand } = geheugen(start(), 'b');
    const voor = toestand();
    const stappen = [stap('c', null, false), stap('b', 'b new', false), stap('a', 'a new', true)];

    const uit = probeer(() => exportFn('pasWerkmapToe')(stappen, io));

    expect(uit).toStrictEqual({ ok: false, fout: 'disk full' });
    expect(toestand()).toStrictEqual(voor);
    expect(toestand()).toStrictEqual({ a: '-:a old', c: 'x:c old' });
  });

  test('bijhalen/AC-3: an earlier changed path gets its old content and executable bit back', () => {
    const { io, toestand } = geheugen(start(), 'c');
    const stappen = [stap('a', 'a new', true), stap('c', 'c new', false)];

    const uit = probeer(() => exportFn('pasWerkmapToe')(stappen, io));

    expect(uit).toStrictEqual({ ok: false, fout: 'disk full' });
    expect(toestand()).toStrictEqual({ a: '-:a old', c: 'x:c old' });
  });

  test('bijhalen/AC-3: without an error all steps are applied, also mode and deletion', () => {
    const { io, toestand } = geheugen(start(), null);
    const stappen = [stap('c', null, false), stap('b', 'b new', true), stap('a', 'a new', true)];

    const uit = probeer(() => exportFn('pasWerkmapToe')(stappen, io));

    expect(uit.ok).toBe(true);
    expect(toestand()).toStrictEqual({ a: 'x:a new', b: 'x:b new' });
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

const GIT_OMGEVING = {
  ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_'))),
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@example.com',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@example.com',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
};

function git(dir: string, ...args: string[]) {
  return spawnSync('git', args, { cwd: dir, encoding: 'utf8', env: GIT_OMGEVING });
}

function gitUit(dir: string, ...args: string[]): string {
  const r = git(dir, ...args);
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}

type Wijziging = {
  schrijf?: Record<string, string>;
  verwijder?: string[];
  exec?: string[];
  geenExec?: string[];
  symlink?: Record<string, string>;
};
type Fix = { dir: string; tmpmap: string; base: string };
type Scen = Fix & { origin: string };

function schrijfBestand(dir: string, pad: string, inhoud: string): void {
  mkdirSync(path.dirname(path.join(dir, pad)), { recursive: true });
  writeFileSync(path.join(dir, pad), inhoud);
}

function pas(dir: string, w: Wijziging): void {
  for (const [pad, inhoud] of Object.entries(w.schrijf ?? {})) schrijfBestand(dir, pad, inhoud);
  for (const pad of w.verwijder ?? []) rmSync(path.join(dir, pad));
  for (const pad of w.exec ?? []) chmodSync(path.join(dir, pad), 0o755);
  for (const pad of w.geenExec ?? []) chmodSync(path.join(dir, pad), 0o644);
  for (const [pad, doel] of Object.entries(w.symlink ?? {})) symlinkSync(doel, path.join(dir, pad));
}

const BASIS: Record<string, string> = {
  'docs/a.md': 'a old\n',
  'docs/b.md': 'b old\n',
  'docs/d.md': 'd\n',
  'docs/modus.sh': 'echo modus\n',
  'docs/run.sh': 'echo run\n',
  [SKILL]: 'skill old\n',
};
const EIGEN: Wijziging = { schrijf: { 'docs/eigen.md': 'own\n' } };
const BEWERKING: Wijziging = {
  schrijf: { 'docs/a.md': 'a new\n', 'docs/nieuw/c.md': 'c new\n', [SKILL]: 'skill new\n' },
  verwijder: ['docs/b.md'],
};

function commit(dir: string, bericht: string): string {
  gitUit(dir, 'add', '-A');
  gitUit(dir, 'commit', '-q', '-m', bericht);
  return gitUit(dir, 'rev-parse', 'HEAD');
}

// Clean branch `feat` on a base commit; docs/run.sh is executable.
function maakFix(): Fix {
  const dir = tmp('bh-repo-');
  gitUit(dir, 'init', '-q', '-b', 'main');
  gitUit(dir, 'config', 'commit.gpgsign', 'false');
  pas(dir, { schrijf: BASIS, exec: [] });
  chmodSync(path.join(dir, 'docs/run.sh'), 0o755);
  const base = commit(dir, 'base');
  gitUit(dir, 'switch', '-q', '-c', 'feat');
  return { dir, tmpmap: tmp('bh-tmpdir-'), base };
}

// Commit on the base via a detached HEAD, so the worktree of `feat` stays untouched.
function maakCommit(fix: Fix, w: Wijziging): string {
  gitUit(fix.dir, 'switch', '-q', '--detach', fix.base);
  pas(fix.dir, w);
  const sha = commit(fix.dir, 'change');
  gitUit(fix.dir, 'switch', '-q', 'feat');
  return sha;
}

function zetOrigin(fix: Fix, sha: string): void {
  gitUit(fix.dir, 'update-ref', 'refs/remotes/origin/main', sha);
}

// `feat` with an optional commit of its own, and origin/main on the base plus `origin`.
function fixScen(eigen: Wijziging | null, origin: Wijziging): Scen {
  const fix = maakFix();
  if (eigen !== null) {
    pas(fix.dir, eigen);
    commit(fix.dir, 'own');
  }
  const sha = maakCommit(fix, origin);
  zetOrigin(fix, sha);
  return { ...fix, origin: sha };
}

// origin/main with a different history (no common ancestor).
function maakWees(fix: Fix): string {
  gitUit(fix.dir, 'switch', '-q', '--orphan', 'wees');
  schrijfBestand(fix.dir, 'wees.md', 'x\n');
  const sha = commit(fix.dir, 'wees');
  gitUit(fix.dir, 'switch', '-q', 'feat');
  gitUit(fix.dir, 'branch', '-q', '-D', 'wees');
  return sha;
}

type Uitvoer = { status: number | null; uit: string };

function draai(fix: Fix, ...args: string[]): Uitvoer {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: fix.dir,
    encoding: 'utf8',
    env: { ...GIT_OMGEVING, TMPDIR: fix.tmpmap },
  });
  return { status: r.status, uit: `${r.stdout}${r.stderr}` };
}

function leesBestand(pad: string): string | null {
  let fd: number | null = null;
  try {
    // One open with O_NOFOLLOW; mode and content come from the same fd (no lstat-then-read).
    fd = openSync(pad, constants.O_RDONLY | constants.O_NOFOLLOW);
    return `${(fstatSync(fd).mode & 0o777).toString(8)}:${readFileSync(fd).toString('hex')}`;
  } catch {
    return null;
  } finally {
    if (fd !== null) closeSync(fd);
  }
}

function readlinkOrNull(pad: string): string | null {
  try {
    return readlinkSync(pad);
  } catch {
    return null;
  }
}

function leesTekst(pad: string): string | null {
  try {
    return readFileSync(pad, 'utf8');
  } catch {
    return null;
  }
}

const OPNAME_PADS = [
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
function opname(fix: Fix) {
  const d = fix.dir;
  return {
    head: gitUit(d, 'rev-parse', 'HEAD'),
    refs: gitUit(d, 'for-each-ref'),
    symref: git(d, 'symbolic-ref', '-q', 'HEAD').stdout,
    index: gitUit(d, 'ls-files', '-s'),
    status: gitUit(d, 'status', '--porcelain=v1', '-z', '--untracked-files=all'),
    mergeHead: existsSync(path.join(d, '.git/MERGE_HEAD')),
    mergeMsg: existsSync(path.join(d, '.git/MERGE_MSG')),
    bestanden: Object.fromEntries(OPNAME_PADS.map((pad) => [pad, leesBestand(path.join(d, pad))])),
  };
}

function regelsNa(uit: string, kop: string): string[] {
  const regels = uit.split('\n').map((r) => r.trim());
  const i = regels.indexOf(kop);
  if (i < 0) return [];
  const rest = regels.slice(i + 1);
  const eind = rest.indexOf('');
  return eind < 0 ? rest : rest.slice(0, eind);
}

// The block with protected paths: `<pad> ← <tmp-pad>` or `<pad> verwijderen (eigenaar)`.
type BlokRegel = { pad: string; tmp: string | null };

function blok(uit: string): BlokRegel[] {
  return uit.split('\n').flatMap((regel): BlokRegel[] => {
    const nieuw = /^(.+?) ← (.+)$/.exec(regel.trim());
    if (nieuw !== null) return [{ pad: String(nieuw[1]), tmp: String(nieuw[2]) }];
    const weg = /^(.+) delete \(owner\)$/.exec(regel.trim());
    return weg === null ? [] : [{ pad: String(weg[1]), tmp: null }];
  });
}

function tmpPad(fix: Fix, sha: string, pad: string): string {
  return path.join(fix.tmpmap, 'bijhalen', sha, pad);
}

function weigert(fix: Fix, args: string[], melding: string): string {
  const voor = opname(fix);
  const r = draai(fix, ...args);
  expect(r.status, r.uit).toBe(1);
  expect(r.uit).toContain(melding);
  expect(opname(fix)).toStrictEqual(voor);
  return r.uit;
}

// State after AC-4: `bijhalen.mjs main` has succeeded (the assertion on the exit code is here).
function naMain() {
  const fix = fixScen(EIGEN, BEWERKING);
  const headVoor = gitUit(fix.dir, 'rev-parse', 'HEAD');
  const boom = gitUit(fix.dir, 'merge-tree', '--write-tree', 'HEAD', 'origin/main').split('\n')[0] ?? '';
  const r = draai(fix, 'main');
  expect(r.status, r.uit).toBe(0);
  return { fix, headVoor, boom, uit: r.uit };
}

describe('bijhalen: main (git fixture)', () => {
  test('bijhalen/AC-4: main puts the merge in the index and MERGE_HEAD and writes only the ordinary paths', () => {
    const { fix, headVoor, boom, uit } = naMain();
    const d = fix.dir;

    expect(gitUit(d, 'rev-parse', 'HEAD')).toBe(headVoor);
    expect(gitUit(d, 'rev-parse', 'MERGE_HEAD')).toBe(fix.origin);
    expect(gitUit(d, 'write-tree')).toBe(boom);
    expect(leesTekst(path.join(d, 'docs/a.md'))).toBe('a new\n');
    expect(existsSync(path.join(d, 'docs/b.md'))).toBe(false);
    expect(leesTekst(path.join(d, 'docs/nieuw/c.md'))).toBe('c new\n');
    expect(leesTekst(path.join(d, 'docs/eigen.md'))).toBe('own\n');
    expect(leesTekst(path.join(d, SKILL))).toBe('skill old\n');
    expect(gitUit(d, 'diff', '--name-only')).toBe(SKILL);
    expect(uit).toContain(MELDING.blokKop);
    expect(blok(uit)).toStrictEqual([{ pad: SKILL, tmp: tmpPad(fix, fix.origin, SKILL) }]);
    expect(leesTekst(tmpPad(fix, fix.origin, SKILL))).toBe('skill new\n');
  });

  test('bijhalen/AC-4: main reports the merge with the sha of origin/main and writes MERGE_MSG that starts with Merge', () => {
    const { fix, uit } = naMain();

    const sha = /✓ merge is in the index \(MERGE_HEAD ([0-9a-f]{7,40})\)/.exec(uit)?.[1] ?? '';
    expect(sha).not.toBe('');
    expect(fix.origin.startsWith(sha)).toBe(true);
    expect(leesTekst(path.join(fix.dir, '.git/MERGE_MSG'))?.startsWith('Merge ')).toBe(true);
  });

  test('bijhalen/AC-5: after making the protected file equal git commit -F makes a merge commit with two parents', () => {
    const { fix, headVoor, boom } = naMain();
    const d = fix.dir;
    const nieuw = leesTekst(tmpPad(fix, fix.origin, SKILL));
    expect(nieuw).not.toBeNull();
    writeFileSync(path.join(d, SKILL), nieuw ?? '');
    const bericht = path.join(fix.tmpmap, 'bericht.txt');
    writeFileSync(bericht, 'Merge origin/main\n');

    gitUit(d, 'commit', '-q', '-F', bericht);

    expect(gitUit(d, 'rev-list', '--parents', '-n1', 'HEAD').split(' ').slice(1)).toStrictEqual([headVoor, fix.origin]);
    expect(gitUit(d, 'rev-parse', 'HEAD^{tree}')).toBe(boom);
    expect(gitUit(d, 'status', '--porcelain', '--untracked-files=no')).toBe('');
    expect(existsSync(path.join(d, '.git/MERGE_HEAD'))).toBe(false);
  });
});

describe('bijhalen: conflict and merge-tree error (git fixture)', () => {
  test('bijhalen/AC-6: a conflict gives exit code 1, names the path and leaves HEAD, index and worktree byte for byte equal', () => {
    const fix = fixScen({ schrijf: { 'docs/a.md': 'a own\n' } }, { schrijf: { 'docs/a.md': 'a main\n' } });
    const voor = opname(fix);

    const r = draai(fix, 'main');

    expect(r.status, r.uit).toBe(1);
    expect(r.uit).toContain(MELDING.conflict);
    expect(regelsNa(r.uit, MELDING.conflict)).toStrictEqual(['docs/a.md']);
    expect(opname(fix)).toStrictEqual(voor);
    expect(existsSync(path.join(fix.dir, '.git/MERGE_HEAD'))).toBe(false);
  });

  test('bijhalen/AC-6: a merge-tree error (other history) gives the error message and not the conflict message', () => {
    const fix = maakFix();
    pas(fix.dir, EIGEN);
    commit(fix.dir, 'own');
    zetOrigin(fix, maakWees(fix));
    const voor = opname(fix);

    const r = draai(fix, 'main');

    expect(r.status, r.uit).toBe(1);
    expect(r.uit).toContain(MELDING.mergeTreeFaalt);
    expect(r.uit).toContain('nothing has changed');
    expect(r.uit).not.toContain('conflict in');
    expect(opname(fix)).toStrictEqual(voor);
    expect(existsSync(path.join(fix.dir, '.git/MERGE_HEAD'))).toBe(false);
  });
});

type Stand = { naam: string; args: string[]; eigen: Wijziging | null };
const STANDEN: Stand[] = [
  { naam: 'main', args: ['main'], eigen: EIGEN },
  { naam: 'volg', args: ['volg', 'origin/main'], eigen: null },
];

describe('bijhalen: checks beforehand (git fixture)', () => {
  test.each(STANDEN)('bijhalen/AC-7: $naam with a dirty worktree: refused, nothing changed', ({ args, eigen }) => {
    const fix = fixScen(eigen, BEWERKING);
    schrijfBestand(fix.dir, 'docs/d.md', 'local\n');

    weigert(fix, args, MELDING.vuil);
  });

  test.each(STANDEN)('bijhalen/AC-7: $naam with a staged change: refused, nothing changed', ({ args, eigen }) => {
    const fix = fixScen(eigen, BEWERKING);
    schrijfBestand(fix.dir, 'docs/d.md', 'staged\n');
    gitUit(fix.dir, 'add', 'docs/d.md');

    weigert(fix, args, MELDING.vuil);
  });

  test.each(STANDEN)('bijhalen/AC-7: $naam with a merge in progress: refused, nothing changed', ({ args, eigen }) => {
    const fix = fixScen(eigen, BEWERKING);
    gitUit(fix.dir, 'merge', '-q', '-s', 'ours', '--no-commit', '--no-ff', 'origin/main');
    expect(existsSync(path.join(fix.dir, '.git/MERGE_HEAD'))).toBe(true);

    weigert(fix, args, MELDING.lopendeMerge);
  });

  test.each(STANDEN)('bijhalen/AC-7: $naam with a detached HEAD: refused, nothing changed', ({ args, eigen }) => {
    const fix = fixScen(eigen, BEWERKING);
    gitUit(fix.dir, 'switch', '-q', '--detach');

    weigert(fix, args, MELDING.losseHead);
  });

  test('bijhalen/AC-7: main without origin/main: origin/main is no commit', () => {
    const fix = fixScen(EIGEN, BEWERKING);
    gitUit(fix.dir, 'update-ref', '-d', 'refs/remotes/origin/main');

    weigert(fix, ['main'], MELDING.geenCommit('origin/main'));
  });

  test.each(['origin/nowhere', 'HEAD^{tree}'])('bijhalen/AC-7: volg with %s that is no commit: refused', (ref) => {
    const fix = fixScen(null, BEWERKING);

    weigert(fix, ['volg', ref], MELDING.geenCommit(ref));
  });

  test.each(STANDEN)(
    'bijhalen/AC-7: $naam with an untracked file on another path: not dirty, the file stays',
    ({ args, eigen }) => {
      const fix = fixScen(eigen, BEWERKING);
      schrijfBestand(fix.dir, 'notities.txt', 'note\n');

      const r = draai(fix, ...args);

      expect(r.status, r.uit).toBe(0);
      expect(leesTekst(path.join(fix.dir, 'notities.txt'))).toBe('note\n');
      expect(leesTekst(path.join(fix.dir, 'docs/a.md'))).toBe('a new\n');
    },
  );

  test.each(STANDEN)(
    'bijhalen/AC-8: $naam with an untracked file on a path that the target adds: refused, byte for byte equal',
    ({ args, eigen }) => {
      const fix = fixScen(eigen, BEWERKING);
      schrijfBestand(fix.dir, 'docs/nieuw/c.md', 'local\n');

      const uit = weigert(fix, args, MELDING.ongetrackt);

      expect(regelsNa(uit, MELDING.ongetrackt)).toStrictEqual(['docs/nieuw/c.md']);
      expect(leesTekst(path.join(fix.dir, 'docs/nieuw/c.md'))).toBe('local\n');
    },
  );
});

describe('bijhalen: untracked file equal to the target (git fixture)', () => {
  const OVERGENOMEN = 'Taken over (untracked, byte for byte equal to the target):';

  test.each(STANDEN)(
    'bijhalen/AC-15: $naam takes over an untracked file that is byte for byte equal to the target and reports it',
    ({ args, eigen }) => {
      const fix = fixScen(eigen, BEWERKING);
      schrijfBestand(fix.dir, 'docs/nieuw/c.md', 'c new\n');

      const r = draai(fix, ...args);

      expect(r.status, r.uit).toBe(0);
      expect(regelsNa(r.uit, OVERGENOMEN)).toStrictEqual(['docs/nieuw/c.md']);
      expect(gitUit(fix.dir, 'ls-files', '--', 'docs/nieuw/c.md')).toBe('docs/nieuw/c.md');
      expect(leesTekst(path.join(fix.dir, 'docs/nieuw/c.md'))).toBe('c new\n');
      expect(gitUit(fix.dir, 'diff', '--name-only')).toBe(SKILL);
      expect(gitUit(fix.dir, 'ls-files', '--others', '--exclude-standard')).toBe('');
    },
  );

  test('bijhalen/AC-15: main with an equal and a differing untracked file refuses only for the differing one', () => {
    const fix = fixScen(EIGEN, {
      schrijf: { 'docs/nieuw/c.md': 'c new\n', 'docs/nieuw/e.md': 'e new\n' },
    });
    schrijfBestand(fix.dir, 'docs/nieuw/c.md', 'c new\n');
    schrijfBestand(fix.dir, 'docs/nieuw/e.md', 'local\n');

    const uit = weigert(fix, ['main'], MELDING.ongetrackt);

    expect(regelsNa(uit, MELDING.ongetrackt)).toStrictEqual(['docs/nieuw/e.md']);
    expect(uit).not.toContain(OVERGENOMEN);
    expect(leesTekst(path.join(fix.dir, 'docs/nieuw/e.md'))).toBe('local\n');
    expect(leesTekst(path.join(fix.dir, 'docs/nieuw/c.md'))).toBe('c new\n');
  });

  test.each(['fifo', 'directory'])(
    'bijhalen/AC-15: an untracked %s on the path counts as differing: refused, not opened',
    (soort) => {
      const fix = fixScen(EIGEN, { schrijf: { 'docs/nieuw/f.md': 'f new\n' } });
      const doel = path.join(fix.dir, 'docs/nieuw/f.md');
      mkdirSync(path.dirname(doel), { recursive: true });
      if (soort === 'fifo') expect(spawnSync('mkfifo', [doel]).status).toBe(0);
      else mkdirSync(doel);

      const uit = weigert(fix, ['main'], MELDING.ongetrackt);

      expect(regelsNa(uit, MELDING.ongetrackt)).toStrictEqual(['docs/nieuw/f.md']);
    },
  );

  test('bijhalen/AC-15: an untracked file that differs only in the executable bit is still taken over, with the mode of the target', () => {
    const fix = fixScen(EIGEN, { schrijf: { 'docs/nieuw/x.sh': 'echo x\n' }, exec: ['docs/nieuw/x.sh'] });
    schrijfBestand(fix.dir, 'docs/nieuw/x.sh', 'echo x\n');

    const r = draai(fix, 'main');

    expect(r.status, r.uit).toBe(0);
    expect(statSync(path.join(fix.dir, 'docs/nieuw/x.sh')).mode & 0o111).not.toBe(0);
    expect(gitUit(fix.dir, 'ls-files', '-s', 'docs/nieuw/x.sh')).toMatch(/^100755 /);
  });
});

describe('bijhalen: volg (git fixture)', () => {
  test('bijhalen/AC-9: volg sets the branch and the index to the ref, writes the ordinary paths and leaves the protected file old', () => {
    const fix = fixScen(null, BEWERKING);
    const d = fix.dir;

    const r = draai(fix, 'volg', 'origin/main');

    expect(r.status, r.uit).toBe(0);
    expect(gitUit(d, 'rev-parse', 'refs/heads/feat')).toBe(fix.origin);
    expect(gitUit(d, 'symbolic-ref', 'HEAD')).toBe('refs/heads/feat');
    expect(gitUit(d, 'write-tree')).toBe(gitUit(d, 'rev-parse', 'origin/main^{tree}'));
    expect(leesTekst(path.join(d, 'docs/a.md'))).toBe('a new\n');
    expect(existsSync(path.join(d, 'docs/b.md'))).toBe(false);
    expect(leesTekst(path.join(d, 'docs/nieuw/c.md'))).toBe('c new\n');
    expect(leesTekst(path.join(d, SKILL))).toBe('skill old\n');
    expect(existsSync(path.join(d, '.git/MERGE_HEAD'))).toBe(false);
    expect(r.uit).toMatch(/✓ feat is at [0-9a-f]{7,40}/);
    expect(blok(r.uit)).toStrictEqual([{ pad: SKILL, tmp: tmpPad(fix, fix.origin, SKILL) }]);
    expect(leesTekst(tmpPad(fix, fix.origin, SKILL))).toBe('skill new\n');
  });

  test('bijhalen/AC-9: a ref equal to HEAD gives nothing to sync and changes nothing', () => {
    const fix = fixScen(null, BEWERKING);
    const voor = opname(fix);

    const r = draai(fix, 'volg', 'HEAD');

    expect(r.status, r.uit).toBe(0);
    expect(r.uit).toContain(MELDING.nietsBij);
    expect(opname(fix)).toStrictEqual(voor);
  });

  test('bijhalen/AC-9: a ref that is no descendant gives the fast-forward message and changes nothing', () => {
    const fix = fixScen(EIGEN, BEWERKING);

    weigert(fix, ['volg', 'origin/main'], MELDING.geenOpvolger('origin/main'));
  });
});

describe('bijhalen: main with an ancestor relation (git fixture)', () => {
  test('bijhalen/AC-10: HEAD is an ancestor of origin/main: main refers to volg origin/main and changes nothing', () => {
    const fix = fixScen(null, BEWERKING);

    weigert(fix, ['main'], MELDING.achterloop);
  });

  test('bijhalen/AC-10: origin/main is an ancestor of HEAD: nothing to sync, no MERGE_HEAD, nothing changed', () => {
    const fix = fixScen(EIGEN, BEWERKING);
    zetOrigin(fix, fix.base);
    const voor = opname(fix);

    const r = draai(fix, 'main');

    expect(r.status, r.uit).toBe(0);
    expect(r.uit).toContain(MELDING.nietsBij);
    expect(existsSync(path.join(fix.dir, '.git/MERGE_HEAD'))).toBe(false);
    expect(opname(fix)).toStrictEqual(voor);
  });
});

describe('bijhalen: terug (git fixture)', () => {
  test('bijhalen/AC-11: terug restores index and ordinary paths to HEAD, cleans up the merge and names the protected file', () => {
    const { fix, headVoor } = naMain();
    const d = fix.dir;
    writeFileSync(path.join(d, SKILL), 'skill new\n');

    const r = draai(fix, 'terug');

    expect(r.status, r.uit).toBe(0);
    expect(r.uit).toContain(MELDING.afgebroken);
    expect(gitUit(d, 'rev-parse', 'HEAD')).toBe(headVoor);
    expect(gitUit(d, 'write-tree')).toBe(gitUit(d, 'rev-parse', 'HEAD^{tree}'));
    expect(leesTekst(path.join(d, 'docs/a.md'))).toBe('a old\n');
    expect(leesTekst(path.join(d, 'docs/b.md'))).toBe('b old\n');
    expect(existsSync(path.join(d, 'docs/nieuw/c.md'))).toBe(false);
    expect(leesTekst(path.join(d, 'docs/eigen.md'))).toBe('own\n');
    expect(existsSync(path.join(d, '.git/MERGE_HEAD'))).toBe(false);
    expect(existsSync(path.join(d, '.git/MERGE_MSG'))).toBe(false);
    expect(blok(r.uit)).toStrictEqual([{ pad: SKILL, tmp: tmpPad(fix, headVoor, SKILL) }]);
    expect(leesTekst(tmpPad(fix, headVoor, SKILL))).toBe('skill old\n');
  });

  test('bijhalen/AC-11: without a merge in progress terug refuses and changes nothing', () => {
    const fix = fixScen(EIGEN, BEWERKING);

    weigert(fix, ['terug'], MELDING.geenMerge);
  });

  test('bijhalen/AC-11: a writable path changed after main: terug refuses with that path and leaves file, index and MERGE_HEAD in place', () => {
    const { fix } = naMain();
    writeFileSync(path.join(fix.dir, 'docs/a.md'), 'a own work\n');
    const voor = opname(fix);

    const r = draai(fix, 'terug');

    expect(r.status, r.uit).toBe(1);
    expect(r.uit).toContain(MELDING.gewijzigd);
    expect(regelsNa(r.uit, MELDING.gewijzigd)).toStrictEqual(['docs/a.md']);
    expect(opname(fix)).toStrictEqual(voor);
    expect(voor.mergeHead).toBe(true);
    expect(leesTekst(path.join(fix.dir, 'docs/a.md'))).toBe('a own work\n');
  });
});

describe('bijhalen: mode, symlinks and tmp subdirectory (git fixture)', () => {
  const MODUS: Wijziging = { exec: ['docs/modus.sh'], geenExec: ['docs/run.sh'] };

  test.each(STANDEN)(
    'bijhalen/AC-12: $naam carries a mode-only change (executable bit on and off) and the worktree does not differ from the index',
    ({ args, eigen }) => {
      const fix = fixScen(eigen, MODUS);
      const d = fix.dir;

      const r = draai(fix, ...args);

      expect(r.status, r.uit).toBe(0);
      expect(statSync(path.join(d, 'docs/modus.sh')).mode & 0o111).not.toBe(0);
      expect(statSync(path.join(d, 'docs/run.sh')).mode & 0o111).toBe(0);
      expect(gitUit(d, 'ls-files', '-s', 'docs/modus.sh')).toMatch(/^100755 /);
      expect(gitUit(d, 'ls-files', '-s', 'docs/run.sh')).toMatch(/^100644 /);
      expect(gitUit(d, 'diff', '--name-only')).toBe('');
    },
  );

  test.each(STANDEN)(
    'bijhalen/AC-12: $naam with a symlink on a changed writable path gives the symlink message and changes nothing',
    ({ args, eigen }) => {
      const fix = fixScen(eigen, { schrijf: { 'docs/a.md': 'a new\n' }, symlink: { 'docs/link': 'a.md' } });

      const uit = weigert(fix, args, MELDING.symlink);

      expect(regelsNa(uit, MELDING.symlink)).toStrictEqual(['docs/link']);
    },
  );

  test('bijhalen/AC-12: the tmp subdirectory of another target commit stays, that of the same target commit is emptied first', () => {
    const fix = fixScen(EIGEN, BEWERKING);
    const andere = tmpPad(fix, 'f'.repeat(40), SKILL);
    const oudStale = tmpPad(fix, fix.origin, 'stale.txt');
    const oudSkill = tmpPad(fix, fix.origin, '.claude/skills/s/OUD.md');
    const bestaand: Record<string, string> = { [andere]: 'other run\n', [oudStale]: 'stale\n', [oudSkill]: 'old\n' };
    for (const [pad, inhoud] of Object.entries(bestaand)) {
      mkdirSync(path.dirname(pad), { recursive: true });
      writeFileSync(pad, inhoud);
    }

    const r = draai(fix, 'main');

    expect(r.status, r.uit).toBe(0);
    expect(leesTekst(andere)).toBe('other run\n');
    expect(existsSync(oudStale)).toBe(false);
    expect(existsSync(oudSkill)).toBe(false);
    expect(leesTekst(tmpPad(fix, fix.origin, SKILL))).toBe('skill new\n');
  });
});

describe('bijhalen: extra coverage from the build review (git fixture)', () => {
  const SYMLINK_MELDING = '✗ bijhalen refused: a directory on the path is a symlink:';
  const TERUGGEZET = /✗ bijhalen: .+; everything is restored/;

  test('bijhalen/AC-11: an own change staged after main: terug refuses with that path and changes nothing', () => {
    const { fix } = naMain();
    schrijfBestand(fix.dir, 'docs/d.md', 'staged own work\n');
    gitUit(fix.dir, 'add', 'docs/d.md');

    const uit = weigert(fix, ['terug'], MELDING.gewijzigd);

    expect(regelsNa(uit, MELDING.gewijzigd)).toStrictEqual(['docs/d.md']);
    expect(existsSync(path.join(fix.dir, '.git/MERGE_HEAD'))).toBe(true);
  });

  test.each(STANDEN)(
    'bijhalen/AC-13: $naam with an untracked symlink as a directory on the path: refused, nothing outside the worktree',
    ({ args, eigen }) => {
      const fix = fixScen(eigen, BEWERKING);
      const buiten = tmp('bh-outside-');
      symlinkSync(buiten, path.join(fix.dir, 'docs/nieuw'));

      const uit = weigert(fix, args, SYMLINK_MELDING);

      expect(uit).toContain('docs/nieuw');
      expect(readdirSync(buiten)).toStrictEqual([]);
    },
  );

  // If a step after the worktree files fails, everything is restored and the script reports "alles is teruggezet".
  function teruggezet(fix: Fix, args: string[]): string {
    const voor = opname(fix);
    const r = draai(fix, ...args);
    expect(r.status, r.uit).toBe(1);
    expect(r.uit).toMatch(TERUGGEZET);
    expect(r.uit).not.toContain('at ');
    expect(opname(fix)).toStrictEqual(voor);
    return r.uit;
  }

  test.each(STANDEN)(
    'bijhalen/AC-14: $naam with .git/index.lock (step 3 fails): everything restored',
    ({ args, eigen }) => {
      const fix = fixScen(eigen, BEWERKING);
      writeFileSync(path.join(fix.dir, '.git/index.lock'), '');

      teruggezet(fix, args);

      expect(leesTekst(path.join(fix.dir, 'docs/a.md'))).toBe('a old\n');
    },
  );

  test('bijhalen/AC-14: volg with .git/refs/heads/feat.lock (step 4 fails): worktree and index restored', () => {
    const fix = fixScen(null, BEWERKING);
    writeFileSync(path.join(fix.dir, '.git/refs/heads/feat.lock'), '');

    teruggezet(fix, ['volg', 'origin/main']);

    expect(gitUit(fix.dir, 'rev-parse', 'refs/heads/feat')).toBe(fix.base);
    expect(leesTekst(path.join(fix.dir, 'docs/a.md'))).toBe('a old\n');
  });

  test('bijhalen/AC-14: main whose MERGE_HEAD cannot be written (step 4 fails): worktree and index restored', () => {
    const fix = fixScen(EIGEN, BEWERKING);
    symlinkSync('/nonexistent/map/MERGE_HEAD', path.join(fix.dir, '.git/MERGE_HEAD'));

    teruggezet(fix, ['main']);

    expect(leesBestand(path.join(fix.dir, '.git/MERGE_HEAD'))).toBeNull();
    expect(readlinkOrNull(path.join(fix.dir, '.git/MERGE_HEAD'))).toBe('/nonexistent/map/MERGE_HEAD');
    expect(leesTekst(path.join(fix.dir, 'docs/a.md'))).toBe('a old\n');
  });

  test('bijhalen/AC-14: a write error at script level (directory is an ignored file): message writing fails, everything equal', () => {
    const fix = fixScen(EIGEN, BEWERKING);
    writeFileSync(path.join(fix.dir, '.git/info/exclude'), 'docs/nieuw\n');
    writeFileSync(path.join(fix.dir, 'docs/nieuw'), 'not a directory\n');

    const uit = teruggezet(fix, ['main']);

    expect(uit).toContain('writing fails');
    expect(leesTekst(path.join(fix.dir, 'docs/nieuw'))).toBe('not a directory\n');
    expect(leesTekst(path.join(fix.dir, 'docs/a.md'))).toBe('a old\n');
  });
});
