// Spec guard-fewer-questions/AC-8 and AC-15: generated input for the guard and for the real program. What the guard lets
// pass may not write a file (`sort`, `uniq`), or only a file that the words name (`prettier`). Every run has a fresh
// folder in the temp directory, no shell, and only names that stay inside that folder.
import { execFile } from 'node:child_process';
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';

import { decide } from '../../starter/hooks/guard.mjs';

const top = realpathSync(mkdtempSync(path.join(tmpdir(), 'guard-fewer-programs-')));
const scratch = path.join(top, 'scratch');
mkdirSync(scratch);
afterAll(() => {
  rmSync(top, { recursive: true, force: true });
});

/** The same numbers on every run for one seed (Park and Miller). */
function random(seed: number) {
  let state = seed;
  return (below: number) => {
    state = (state * 48271) % 2147483647;
    return state % below;
  };
}

/** `count` forms of one to five words. `draw` gives the word at a place. */
function forms(count: number, seed: number, draw: (next: (below: number) => number, at: number) => string): string[][] {
  const next = random(seed);
  return Array.from({ length: count }, () => Array.from({ length: 1 + next(5) }, (_, at) => draw(next, at)));
}

const pick = (list: readonly string[], next: (below: number) => number) => list[next(list.length)] ?? '';

/** Every word quoted, so that bash and `execFile` give the program the same words. */
const commandOf = (program: string, words: readonly string[]) =>
  [program, ...words.map((word) => `'${word}'`)].join(' ');

function lets(folder: string, command: string): boolean {
  const env = { root: folder, cwd: folder, tmp: scratch, migrations: () => [], branch: () => 'feat/x' };
  const { deny, ask } = decide({ tool_name: 'Bash', tool_input: { command } }, env);
  return deny.length === 0 && ask.length === 0;
}

/** Runs a program without a shell; a failing exit is an outcome like any other. */
function run(program: string, args: readonly string[], cwd: string): Promise<void> {
  const env = { PATH: process.env['PATH'] ?? '', LC_ALL: 'C', TMPDIR: scratch };
  return new Promise((resolve, reject) => {
    const child = execFile(program, [...args], { cwd, env, timeout: 30_000 }, (error) => {
      if (error !== null && typeof error.code !== 'number') reject(new Error(`${program}: ${error.message}`));
      else resolve();
    });
    child.stdin?.on('error', () => undefined);
    child.stdin?.end('c\nb\nb\na\n');
  });
}

async function inParallel<T>(items: readonly T[], work: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  const worker = async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) await work(item);
  };
  await Promise.all(Array.from({ length: 8 }, worker));
}

/** Every file below `dir` with its time and content; a link is not followed. */
function snapshot(dir: string, under = ''): Map<string, string> {
  const found = new Map<string, string>();
  for (const name of readdirSync(path.join(dir, under))) {
    const file = path.join(under, name);
    const stat = lstatSync(path.join(dir, file));
    if (stat.isDirectory()) for (const [key, value] of snapshot(dir, file)) found.set(key, value);
    else if (stat.isFile()) found.set(file, `${String(stat.mtimeMs)} ${readFileSync(path.join(dir, file), 'utf8')}`);
    else found.set(file, 'link');
  }
  return found;
}

/** The files that are new, gone or other than before. */
function changed(before: Map<string, string>, after: Map<string, string>): string[] {
  const all = new Set([...before.keys(), ...after.keys()]);
  return [...all].filter((file) => before.get(file) !== after.get(file));
}

/** A file with an old time, so that a write shows also when it leaves the same content. */
function old(folder: string, file: string, content: string): void {
  writeFileSync(path.join(folder, file), content);
  utimesSync(path.join(folder, file), 1000, 1000);
}

// ---------- AC-8: sort and uniq ----------

const NAMES = ['a', 'b', 'c', '3', '1', ',', '-o', '-'];

function filled(): string {
  const folder = mkdtempSync(path.join(top, 'f-'));
  for (const name of NAMES) old(folder, name, 'c\nb\nb\na\n');
  return folder;
}

const SORT_OK = [
  ...['-b', '-d', '-f', '-g', '-i', '-M', '-h', '-n', '-R', '-r', '-V', '-c', '-C', '-m', '-u', '-s', '-z'],
  ...['-k', '-t', '-k1', '-t,', '-rn', '-bu', '-rk1', '-nt,'],
];
const SORT_OTHER = [
  ...['-o', '-ob', '-nob', '--output=b', '--outp', '--compress-program=x', '-T', '-Tx', '--files0-from=x'],
  ...['-S', '--reverse', '$X', '*.md', '--', '+1', '-1'],
];
const UNIQ_OK = [
  ...['-c', '-d', '-D', '-i', '-u', '-z', '-f', '-s', '-w'],
  ...['-f1', '-s1', '-w1', '-ci', '-du', '-cf1'],
];
const UNIQ_OTHER = ['-o', '-x', '--count', '--output=b', '--', '+1', '-1', '*.md'];
// `n` and `m` are names of files that are not there yet.
const FILES = [...NAMES, 'n', 'm'];

interface Compared {
  readonly passed: number;
  readonly wrote: number;
  /** The forms that pass and write. */
  readonly faults: string[];
}

async function compare(program: string, all: readonly string[][]): Promise<Compared> {
  let passed = 0;
  let wrote = 0;
  const faults: string[] = [];
  const known = filled();
  await inParallel(all, async (words) => {
    const folder = filled();
    const before = snapshot(folder);
    await run(program, words, folder);
    const written = changed(before, snapshot(folder));
    rmSync(folder, { recursive: true, force: true });
    const passes = lets(known, commandOf(program, words));
    passed += passes ? 1 : 0;
    wrote += written.length > 0 ? 1 : 0;
    if (passes && written.length > 0) faults.push(`${commandOf(program, words)} -> ${written.join(', ')}`);
  });
  return { passed, wrote, faults };
}

function listForms(seed: number, ok: readonly string[], other: readonly string[]): string[][] {
  return forms(3000, seed, (next) => {
    const kind = next(20);
    if (kind < 7) return pick(ok, next);
    return pick(kind < 9 ? other : FILES, next);
  });
}

describe('what the guard lets sort and uniq do', () => {
  test.each([
    ['sort', listForms(8, SORT_OK, SORT_OTHER)],
    ['uniq', listForms(88, UNIQ_OK, UNIQ_OTHER)],
  ])(
    'guard-fewer-questions/AC-8: no form of %s that passes adds or changes a file',
    async (program, all) => {
      const { passed, wrote, faults } = await compare(program, all);
      expect(all.length).toBeGreaterThanOrEqual(3000);
      expect(wrote, 'forms that write a file').toBeGreaterThanOrEqual(100);
      expect(faults).toStrictEqual([]);
      expect(passed, 'forms that pass').toBeGreaterThanOrEqual(200);
    },
    300_000,
  );
});

// ---------- AC-15: prettier ----------

const PRETTIER = path.resolve('node_modules/prettier/bin/prettier.cjs');
const UGLY = 'const   x  =  1\n';
const THERE = ['a.ts', 'b.ts', 'x y.ts', '!b.ts', '[a].ts', '{a,b}.ts', '*.ts', 'src/c.ts'];
const WORDS = [
  ...['a.ts', './a.ts', 'src/../b.ts', 'x y.ts', '!b.ts', '[a].ts', '{a,b}.ts', '*.ts', '[ab].ts', '**/*.ts'],
  ...['src', '.', 'link.ts', 'ld/c.ts'],
];
const OPTIONS = ['--write', '-w', '--check', '-l', '--', '-u', '--log-level', 'warn'];

function project(): string {
  const folder = mkdtempSync(path.join(top, 'p-'));
  mkdirSync(path.join(folder, 'src'));
  for (const file of THERE) old(folder, file, UGLY);
  symlinkSync('a.ts', path.join(folder, 'link.ts'));
  symlinkSync('src', path.join(folder, 'ld'));
  return folder;
}

/** The files that the words name, by real path from the folder. */
function namedBy(folder: string, words: readonly string[]): Set<string> {
  const real = words.flatMap((word) => {
    try {
      return [path.relative(folder, realpathSync(path.join(folder, word)))];
    } catch {
      return [];
    }
  });
  return new Set(real);
}

const prettierForms = forms(350, 15, (next, at) => {
  if (at === 0 && next(3) > 0) return pick(['--write', '-w'], next);
  return next(4) === 0 ? pick(OPTIONS, next) : pick(WORDS, next);
});

describe('what the guard lets prettier do', () => {
  test('guard-fewer-questions/AC-15: a form that passes changes only files that its words name', async () => {
    const known = project();
    const passing = prettierForms.filter((words) => lets(known, commandOf('prettier', words)));
    let wrote = 0;
    const faults: string[] = [];
    await inParallel(passing, async (words) => {
      const folder = project();
      const before = snapshot(folder);
      await run(process.execPath, [PRETTIER, ...words], folder);
      const written = changed(before, snapshot(folder));
      const named = namedBy(folder, words);
      rmSync(folder, { recursive: true, force: true });
      wrote += written.length > 0 ? 1 : 0;
      const other = written.filter((file) => !named.has(file));
      if (other.length > 0) faults.push(`${commandOf('prettier', words)} -> ${other.join(', ')}`);
    });
    expect(prettierForms.length).toBeGreaterThanOrEqual(200);
    expect(faults).toStrictEqual([]);
    expect(wrote, 'forms that pass and change a file').toBeGreaterThanOrEqual(20);
  }, 600_000);
});
