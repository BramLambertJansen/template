import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { trustedBase } from '../../rails/hooks/lib/authority-context.mjs';
import { rolhekContext } from '../../rails/hooks/lib/rolhek-context.mjs';
import { APP_PAYMENTS, laadVertrouwdeTekstOptioneel, optioneel, type Optioneel } from '../rails/app-padtabel-kit';
import { nieuw } from '../rails/padtabel-kit';

// Spec app-padtabel: the role gate reads `.claude/gates.app.json` from the same source as `.claude/gates.json`. In a
// hook (anchor set) from the anchor, read with verification (AC-7, AC-8); outside one from the same commit as
// gates.json, and only when gates.json comes from the worktree does the app file come from the worktree too (Design,
// Readers). Remotes and network play no part.
const ROLHEK_SCRIPT = path.join(process.cwd(), 'rails/hooks/rolhek.mjs');
const APP = '.claude/gates.app.json';
const dirs: string[] = [];

const GIT_ENV = {
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@example.com',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@example.com',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
};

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
  Reflect.deleteProperty(process.env, 'RAILS_ANKER');
});

afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

// ---------- forged objects (like vertrouwde-basis-anker.test.ts) ----------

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
    const soort = mode === '40000' ? 'tree' : 'blob';
    return `${mode.padStart(6, '0')} ${soort} ${oid}\t${name}\n`;
  });
  return gitIn(dir, lines.join(''), 'mktree');
}

function hashObject(dir: string, text: string): string {
  const file = path.join(tmp('app-padtabel-blob-'), 'blob');
  writeFileSync(file, text);
  return git(dir, 'hash-object', '-w', file);
}

// ---------- AC-7: vertrouwdeTekstOptioneel ----------

const APP_TEKST = `${JSON.stringify(APP_PAYMENTS)}\n`;
const GATES_TEKST = `${JSON.stringify(nieuw())}\n`;

/** A repo with an app file, a regular file, a symlink and a submodule; `.claude` exists. */
function metApp() {
  const dir = newRepo();
  const sha = commit(dir, {
    '.claude/gates.json': GATES_TEKST,
    [APP]: APP_TEKST,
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
function zonderApp() {
  const dir = newRepo();
  const sha = commit(dir, { '.claude/gates.json': GATES_TEKST, 'README.md': 'x\n' });
  return { dir, sha };
}

/** A repo in which the app file is a symlink. */
function appAlsSymlink() {
  const dir = newRepo();
  write(dir, { '.claude/gates.json': GATES_TEKST });
  symlinkSync('gates.json', path.join(dir, APP));
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'symlink');
  return { dir, sha: git(dir, 'rev-parse', 'HEAD') };
}

describe('app-padtabel/AC-7 vertrouwdeTekstOptioneel(root, sha, pad)', () => {
  test('app-padtabel/AC-7: a regular file gives the utf8 text, also deep in a tree and executable', async () => {
    const lees = await laadVertrouwdeTekstOptioneel();
    const { dir, sha } = metApp();

    expect([lees(dir, sha, APP), lees(dir, sha, 'diep/in/map/bestand.txt'), lees(dir, sha, 'script.sh')]).toStrictEqual(
      [APP_TEKST, 'deep ë\n', '#!/bin/sh\n'],
    );
  });

  test('app-padtabel/AC-7: absent in a verified tree gives { afwezig: true }', async () => {
    const lees = await laadVertrouwdeTekstOptioneel();
    const { dir, sha } = zonderApp();

    expect(lees(dir, sha, APP)).toStrictEqual({ afwezig: true });
    expect(lees(dir, sha, 'bestaat-niet.json')).toStrictEqual({ afwezig: true });
    // The existing file next to it stays readable.
    expect(lees(dir, sha, '.claude/gates.json')).toBe(GATES_TEKST);
  });

  test('app-padtabel/AC-7: a text and { afwezig: true } are different outcomes (no empty text for absent)', async () => {
    const lees = await laadVertrouwdeTekstOptioneel();
    const { dir, sha } = zonderApp();
    const leeg = commit(dir, { [APP]: '' }, 'empty app file');

    expect(lees(dir, sha, APP)).not.toBe('');
    expect(lees(dir, leeg, APP)).toBe('');
  });

  test('app-padtabel/AC-7: a forged loose blob object throws (and never gives { afwezig: true })', async () => {
    const lees = await laadVertrouwdeTekstOptioneel();
    const { dir, sha } = metApp();
    forgeLoose(dir, git(dir, 'rev-parse', `${sha}:${APP}`), { type: 'blob', body: Buffer.from('{"paden":{}}\n') });
    expect(git(dir, 'cat-file', 'blob', `${sha}:${APP}`)).toBe('{"paden":{}}');

    expect(() => lees(dir, sha, APP)).toThrow();
    expect(lees(dir, sha, 'diep/in/map/bestand.txt')).toBe('deep ë\n');
  });

  test('app-padtabel/AC-7: a forged tree without the name throws: a forged object does not imitate absent', async () => {
    const lees = await laadVertrouwdeTekstOptioneel();
    const { dir, sha } = metApp();
    const gates = git(dir, 'rev-parse', `${sha}:.claude/gates.json`);
    const claude = git(dir, 'rev-parse', `${sha}:.claude`);
    forgeLoose(dir, claude, { type: 'tree', body: treeBody([['100644', 'gates.json', gates]]) });
    expect(() => git(dir, 'cat-file', '-e', `${sha}:${APP}`)).toThrow();

    expect(() => lees(dir, sha, APP)).toThrow();
  });

  test('app-padtabel/AC-7: a forged loose commit object throws', async () => {
    const lees = await laadVertrouwdeTekstOptioneel();
    const { dir, sha } = metApp();
    const evil = hashObject(dir, '{"paden":{}}\n');
    const claude = mktree(dir, [['100644', 'gates.app.json', evil]]);
    const root = mktree(dir, [['40000', '.claude', claude]]);
    const who = 't <t@example.com> 0 +0000';
    forgeLoose(dir, sha, {
      type: 'commit',
      body: Buffer.from(`tree ${root}\nauthor ${who}\ncommitter ${who}\n\nforged\n`),
    });

    expect(() => lees(dir, sha, APP)).toThrow();
  });

  test('app-padtabel/AC-7: a symlink on the path throws (also when the app file itself is a symlink)', async () => {
    const lees = await laadVertrouwdeTekstOptioneel();
    const { dir, sha } = metApp();
    const link = appAlsSymlink();

    expect(() => lees(dir, sha, 'link')).toThrow();
    expect(() => lees(link.dir, link.sha, APP)).toThrow();
  });

  test.each([
    { naam: 'a submodule (160000)', pad: 'submodule' },
    { naam: 'a tree', pad: 'diep/in' },
  ])('app-padtabel/AC-7: $naam on the path throws', async ({ pad }) => {
    const lees = await laadVertrouwdeTekstOptioneel();
    const { dir, sha } = metApp();

    expect(() => lees(dir, sha, pad)).toThrow();
  });

  test('app-padtabel/AC-7: an unreadable commit (unknown, or a tree oid) throws, never { afwezig: true }', async () => {
    const lees = await laadVertrouwdeTekstOptioneel();
    const { dir, sha } = zonderApp();

    expect(() => lees(dir, 'a'.repeat(40), APP)).toThrow();
    expect(() => lees(dir, git(dir, 'rev-parse', `${sha}^{tree}`), APP)).toThrow();
  });
});

// ---------- the base object of authority-context: readOptional ----------

/** `readOptional` of the base object, or a failed assertion if it is missing; throws only once the reader is called. */
function basisLezer(basis: ReturnType<typeof trustedBase>): (pad: string) => Optioneel {
  const functie: unknown =
    basis === null ? undefined : Object.entries(basis).find(([sleutel]) => sleutel === 'readOptional')?.[1];
  if (typeof functie !== 'function') return expect.fail('the base object of trustedBase has no readOptional');
  return (pad) => {
    const uit: unknown = Reflect.apply(functie, undefined, [pad]);
    return optioneel(uit);
  };
}

describe('app-padtabel/AC-7 the base object gets readOptional', () => {
  test('app-padtabel/AC-7: outside a hook (base): text when the file is there, { afwezig: true } when it is missing', () => {
    const { dir, sha } = metApp();
    const zonder = zonderApp();

    expect(basisLezer(trustedBase(dir, sha))(APP)).toBe(APP_TEKST);
    expect(basisLezer(trustedBase(zonder.dir, zonder.sha))(APP)).toStrictEqual({ afwezig: true });
  });

  test('app-padtabel/AC-7: in a hook (anchor): read with verification; absent is absent', () => {
    const { dir, sha } = metApp();
    const zonder = zonderApp();

    vi.stubEnv('RAILS_ANKER', sha);
    expect(basisLezer(trustedBase(dir, undefined))(APP)).toBe(APP_TEKST);
    vi.stubEnv('RAILS_ANKER', zonder.sha);
    expect(basisLezer(trustedBase(zonder.dir, undefined))(APP)).toStrictEqual({ afwezig: true });
  });

  test('app-padtabel/AC-7: in a hook a forged blob object throws, and a forged tree gives no absent', () => {
    const een = metApp();
    forgeLoose(een.dir, git(een.dir, 'rev-parse', `${een.sha}:${APP}`), { type: 'blob', body: Buffer.from('{}\n') });
    vi.stubEnv('RAILS_ANKER', een.sha);
    const lezerEen = basisLezer(trustedBase(een.dir, undefined));
    expect(() => lezerEen(APP)).toThrow();

    const twee = metApp();
    const gates = git(twee.dir, 'rev-parse', `${twee.sha}:.claude/gates.json`);
    forgeLoose(twee.dir, git(twee.dir, 'rev-parse', `${twee.sha}:.claude`), {
      type: 'tree',
      body: treeBody([['100644', 'gates.json', gates]]),
    });
    vi.stubEnv('RAILS_ANKER', twee.sha);
    const lezerTwee = basisLezer(trustedBase(twee.dir, undefined));
    expect(() => lezerTwee(APP)).toThrow();
  });

  test('app-padtabel/AC-7: the existing read of the base object stays as it is (null for a missing file)', () => {
    const { dir, sha } = zonderApp();
    vi.stubEnv('RAILS_ANKER', sha);

    expect(trustedBase(dir, undefined)?.read(APP)).toBeNull();
    expect(trustedBase(dir, undefined)?.read('.claude/gates.json')).toBe(GATES_TEKST);
  });
});

// ---------- AC-8: the role gate script in a hook ----------

interface AnkerOpzet {
  /** gates.json of the anchor */
  gates?: string;
  /** the app file in the anchor; null: the anchor has none */
  app: string | null;
  /** the app file in the worktree (not committed) */
  werk?: string;
}

/** Repo with the anchor as its only commit (github url without network), branch feat/x and a worktree. */
function ankerRepo(opzet: AnkerOpzet) {
  const dir = newRepo();
  const bestanden: Record<string, string> = { '.claude/gates.json': opzet.gates ?? GATES_TEKST, 'README.md': 'x\n' };
  if (opzet.app !== null) bestanden[APP] = opzet.app;
  const anker = commit(dir, bestanden, 'anchor');
  git(dir, 'remote', 'add', 'origin', 'https://github.com/acme/app.git');
  git(dir, 'switch', '-q', '-c', 'feat/x');
  if (opzet.werk !== undefined) write(dir, { [APP]: opzet.werk });
  return { dir, anker };
}

function runRolhek({ dir, anker }: { dir: string; anker: string }, file: string, agent?: string) {
  const payload = {
    tool_name: 'Write',
    tool_input: { file_path: `${dir}/${file}`, content: 'x\n' },
    cwd: dir,
    ...(agent === undefined ? {} : { agent_type: agent }),
  };
  const base: Record<string, string | undefined> = { ...process.env, ...GIT_ENV, CLAUDE_PROJECT_DIR: dir };
  delete base['RAILS_ANKER'];
  const result = spawnSync('node', [ROLHEK_SCRIPT], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env: { ...base, RAILS_ANKER: anker },
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

const asks = (stdout: string) => stdout.includes('"permissionDecision":"ask"');

describe('app-padtabel/AC-8 role gate in a hook: the app file from the anchor', () => {
  test('app-padtabel/AC-8: with an app file in the anchor the developer is refused on payments/x.ts (voorReview)', () => {
    const { dir, anker } = ankerRepo({ app: APP_TEKST });

    const result = runRolhek({ dir, anker }, 'payments/x.ts', 'developer');

    expect(result.status).toBe(2);
    expect(result.stderr.trim()).not.toBe('');
  });

  test('app-padtabel/AC-8: with an app file in the anchor the main session asks on payments/x.ts', () => {
    const { dir, anker } = ankerRepo({ app: APP_TEKST });

    const result = runRolhek({ dir, anker }, 'payments/x.ts');

    expect([result.status, asks(result.stdout)]).toStrictEqual([0, true]);
  });

  test('app-padtabel/AC-8: no app file in the anchor: as now, payments/x.ts is free', () => {
    const { dir, anker } = ankerRepo({ app: null });

    const developer = runRolhek({ dir, anker }, 'payments/x.ts', 'developer');
    const hoofd = runRolhek({ dir, anker }, 'payments/x.ts');

    expect([developer.status, hoofd.status, asks(hoofd.stdout)]).toStrictEqual([0, 0, false]);
    // What the template already protects stays protected: .claude/** is voorReview.
    expect(runRolhek({ dir, anker }, '.claude/x.json', 'developer').status).toBe(2);
  });

  test('app-padtabel/AC-8: an app file only in the worktree does not count', () => {
    const { dir, anker } = ankerRepo({ app: null, werk: APP_TEKST });

    const developer = runRolhek({ dir, anker }, 'payments/x.ts', 'developer');
    const hoofd = runRolhek({ dir, anker }, 'payments/x.ts');

    expect([developer.status, hoofd.status, asks(hoofd.stdout)]).toStrictEqual([0, 0, false]);
  });

  test('app-padtabel/AC-8: a relaxed app file in the worktree does not remove the row from the anchor', () => {
    const { dir, anker } = ankerRepo({ app: APP_TEKST, werk: JSON.stringify({ paden: {} }) });

    expect(runRolhek({ dir, anker }, 'payments/x.ts', 'developer').status).toBe(2);
  });

  test('app-padtabel/AC-8: a forged app object in the anchor makes the role gate fail closed (exit 2)', () => {
    const { dir, anker } = ankerRepo({ app: APP_TEKST });
    forgeLoose(dir, git(dir, 'rev-parse', `${anker}:${APP}`), { type: 'blob', body: Buffer.from('{"paden":{}}\n') });
    expect(git(dir, 'show', `${anker}:${APP}`)).toContain('"paden":{}');

    for (const agent of [undefined, 'developer']) {
      const result = runRolhek({ dir, anker }, 'payments/x.ts', agent);
      expect(result.status).toBe(2);
      expect(result.stderr.trim()).not.toBe('');
    }
  });

  test.each([
    { naam: 'invalid JSON', app: '{broken' },
    { naam: 'not an object', app: '[]' },
    { naam: 'without paden', app: '{}' },
    { naam: 'paden as a list', app: '{"paden":[]}' },
  ])('app-padtabel/AC-8: an app file in the anchor with $naam makes the role gate fail closed (exit 2)', ({ app }) => {
    const { dir, anker } = ankerRepo({ app });

    expect(runRolhek({ dir, anker }, 'payments/x.ts', 'developer').status).toBe(2);
  });

  test('app-padtabel/AC-8: other keys in the app file of the anchor are not read', () => {
    const { dir, anker } = ankerRepo({
      app: JSON.stringify({ ...APP_PAYMENTS, merge: 'eigenaar', autoRunner: false }),
    });

    expect(runRolhek({ dir, anker }, 'payments/x.ts', 'developer').status).toBe(2);
  });

  test('app-padtabel/AC-8: the app file itself is refused for the developer and ask for the main session (floor)', () => {
    const { dir, anker } = ankerRepo({ app: null });

    expect(runRolhek({ dir, anker }, APP, 'developer').status).toBe(2);
    expect(asks(runRolhek({ dir, anker }, APP).stdout)).toBe(true);
  });
});

// ---------- outside a hook: the same source as gates.json ----------

/** The lists from the role gate context; `voorReview` holds the globs with schrijven voorReview or higher. */
function voorReview(dir: string): string[] {
  return rolhekContext(dir, dir).config.voorReview ?? [];
}

/** A repo with origin/main on a first commit (the trusted base), github url without network and a worktree. */
function basisRepo(opzet: { app: string | null; werk?: string | null }) {
  const dir = newRepo();
  const bestanden: Record<string, string> = { '.claude/gates.json': GATES_TEKST, 'README.md': 'x\n' };
  if (opzet.app !== null) bestanden[APP] = opzet.app;
  const sha = commit(dir, bestanden, 'base');
  git(dir, 'update-ref', 'refs/remotes/origin/main', sha);
  git(dir, 'remote', 'add', 'origin', 'https://github.com/acme/app.git');
  git(dir, 'switch', '-q', '-c', 'feat/x');
  if (typeof opzet.werk === 'string') write(dir, { [APP]: opzet.werk });
  if (opzet.werk === null) rmSync(path.join(dir, APP), { force: true });
  return dir;
}

describe('app-padtabel/AC-8 outside a hook (without anchor)', () => {
  test('app-padtabel/AC-8: gates.json from origin/main: the app file comes from the same commit', () => {
    const dir = basisRepo({ app: APP_TEKST });

    expect(voorReview(dir)).toContain('payments/**');
  });

  test('app-padtabel/AC-8: an app file only in the worktree does not count beside a trusted gates.json', () => {
    const dir = basisRepo({ app: null, werk: APP_TEKST });

    expect(voorReview(dir)).not.toContain('payments/**');
  });

  test('app-padtabel/AC-8: the app file of the trusted base counts also when the worktree removes or relaxes it', () => {
    expect(voorReview(basisRepo({ app: APP_TEKST, werk: null }))).toContain('payments/**');
    expect(voorReview(basisRepo({ app: APP_TEKST, werk: JSON.stringify({ paden: {} }) }))).toContain('payments/**');
  });

  test('app-padtabel/AC-8: without a trusted base gates.json comes from the worktree, and then the app file too', () => {
    const dir = tmp('app-padtabel-werkmap-');
    write(dir, { '.claude/gates.json': GATES_TEKST, [APP]: APP_TEKST });

    expect(voorReview(dir)).toContain('payments/**');
  });

  test('app-padtabel/AC-8: in the worktree ENOENT is absent: no app file means no app rows', () => {
    const dir = tmp('app-padtabel-werkmap-');
    write(dir, { '.claude/gates.json': GATES_TEKST });

    expect(voorReview(dir)).not.toContain('payments/**');
    expect(voorReview(dir)).toContain('.claude/**');
  });

  test('app-padtabel/AC-8: in the worktree every error other than ENOENT throws (here: the app file is a directory)', () => {
    const dir = tmp('app-padtabel-werkmap-');
    write(dir, { '.claude/gates.json': GATES_TEKST, [`${APP}/x`]: 'x' });

    expect(() => rolhekContext(dir, dir)).toThrow();
  });

  test('app-padtabel/AC-8: invalid JSON in the app file throws, also outside a hook', () => {
    const dir = tmp('app-padtabel-werkmap-');
    write(dir, { '.claude/gates.json': GATES_TEKST, [APP]: '{broken' });

    expect(() => rolhekContext(dir, dir)).toThrow();
  });
});
