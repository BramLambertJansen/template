// english-conversion-names/AC-3: `node scripts/kit/rename-paths.mjs <list.json> [--dry-run]`, run from the repository root.
// The list is a JSON array of entries in the shape of the rename map: `{ kind, old, new, scope? }`; the list file lies
// outside the repository. Exit 0 done, 1 refused (nothing written). Edits of protected paths are printed as
// `edit by hand: <file>:<line>: <new line>`, the form of rename-identifiers.mjs.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { git } from '../rails/repo-kit.ts';
import {
  cleanUp,
  commit,
  makeRepo,
  rangeFromBase,
  ROOT,
  runCli,
  type CliResult,
  type RenameEntry,
} from './invariance-kit.ts';

const TOOL = path.join(ROOT, 'scripts/kit/rename-paths.mjs');

const lines = (...text: string[]): string => `${text.join('\n')}\n`;

const ENTRIES: RenameEntry[] = [
  { kind: 'file', old: 'scripts/kit/kooi.mjs', new: 'scripts/kit/cage.mjs', state: 'planned' },
  { kind: 'pnpm-script', old: 'meting', new: 'metrics', state: 'planned' },
  { kind: 'pnpm-script', old: 'issue:leerpunt', new: 'issue:lesson', state: 'planned' },
  { kind: 'token', old: 'RAILS_ANKER', new: 'RAILS_ANCHOR', state: 'planned' },
  { kind: 'identifier', old: 'aantalRegels', new: 'lineCount', scope: 'docs/template/specs/', state: 'planned' },
];

const ADR = 'docs/template/adr/0001-cage.md';
const SPEC = 'docs/template/specs/english-conversion-names.md';
const LINK = (name: string): string => `See [the cage](../../../scripts/kit/${name}).`;

/** Files of the repository before the run: path to content. */
const BEFORE: Record<string, string> = {
  '.prettierrc.json': readFileSync(path.join(ROOT, '.prettierrc.json'), 'utf8'),
  '.prettierignore': '*.md\n*.json\n',
  'package.json': lines('{', '  "scripts": {', '    "meting": "node scripts/kit/kooi.mjs"', '  }', '}'),
  'scripts/kit/kooi.mjs': lines('export const cage = 1;', 'export const size = 2;'),
  'scripts/kit/use.mjs': lines("import { cage } from './kooi.mjs';", 'export const used = cage;'),
  'docs/a.md': lines('Run `pnpm meting` with RAILS_ANKER against scripts/kit/kooi.mjs.', 'The meting stays a word.'),
  'docs/both.md': lines('RAILS_ANKER and RAILS_ANCHOR, see scripts/kit/kooi.mjs.'),
  'docs/template/specs/one.md': lines('`aantalRegels` calls `issue:leerpunt`.'),
  '.claude/notes.md': lines('# Notes', 'Run scripts/kit/kooi.mjs.'),
  'starter/.claude/notes.md': lines('Run scripts/kit/kooi.mjs.'),
  'test/setup/paths.ts': lines("export const cage = 'scripts/kit/kooi.mjs';"),
  '.env.example': lines('# read by scripts/kit/kooi.mjs'),
  'docs/glossary.md': lines('The word scripts/kit/kooi.mjs.', '[cage](../scripts/kit/kooi.mjs)'),
  [SPEC]: lines('The table names scripts/kit/kooi.mjs.', LINK('kooi.mjs')),
  [ADR]: lines('We added scripts/kit/kooi.mjs.', LINK('kooi.mjs')),
  'docs/normen-vervallen.md': lines('- scripts/kit/kooi.mjs'),
};

/** What the run writes; every other file of `BEFORE` stays byte for byte. */
const WRITTEN: Record<string, string> = {
  'package.json': lines('{', '  "scripts": {', '    "metrics": "node scripts/kit/cage.mjs"', '  }', '}'),
  'scripts/kit/use.mjs': lines("import { cage } from './cage.mjs';", 'export const used = cage;'),
  'docs/a.md': lines('Run `pnpm metrics` with RAILS_ANCHOR against scripts/kit/cage.mjs.', 'The meting stays a word.'),
  'docs/both.md': lines('RAILS_ANKER and RAILS_ANCHOR, see scripts/kit/cage.mjs.'),
  'docs/template/specs/one.md': lines('`lineCount` calls `issue:lesson`.'),
  'docs/glossary.md': lines('The word scripts/kit/kooi.mjs.', '[cage](../scripts/kit/cage.mjs)'),
  [SPEC]: lines('The table names scripts/kit/kooi.mjs.', LINK('cage.mjs')),
  [ADR]: lines('We added scripts/kit/kooi.mjs.', LINK('cage.mjs')),
};

/** A repository on `origin/main` that has the entries in its map. */
function repository(files: Record<string, string>, map: RenameEntry[]): string {
  const dir = makeRepo(files, map);
  git(dir, undefined, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  return dir;
}

function runTool(
  dir: string,
  entries: RenameEntry[],
  { flags = [], cwd = '' }: { flags?: string[]; cwd?: string } = {},
): CliResult {
  expect(existsSync(TOOL), 'scripts/kit/rename-paths.mjs does not exist yet (spec english-conversion-names)').toBe(
    true,
  );
  const outside = mkdtempSync(path.join(tmpdir(), 'rename-paths-'));
  const list = path.join(outside, 'list.json');
  writeFileSync(
    list,
    JSON.stringify(entries.map(({ kind, old, new: next, scope }) => ({ kind, old, new: next, scope }))),
  );
  const result = spawnSync(process.execPath, [TOOL, list, ...flags], {
    cwd: path.join(dir, cwd),
    encoding: 'utf8',
    timeout: 60_000,
  });
  rmSync(outside, { recursive: true, force: true });
  return { status: result.status, output: `${result.stdout}\n${result.stderr}` };
}

const read = (dir: string, name: string): string => readFileSync(path.join(dir, name), 'utf8');

/** The text of a file in the last commit. */
function atHead(dir: string, name: string): string {
  const result = spawnSync('git', ['show', `HEAD:${name}`], { cwd: dir, encoding: 'utf8' });
  expect(result.status, result.stderr).toBe(0);
  return result.stdout;
}

/** `git status --porcelain`: empty when nothing was written. */
function dirty(dir: string): string {
  const result = spawnSync('git', ['status', '--porcelain', '--untracked-files=all'], { cwd: dir, encoding: 'utf8' });
  expect(result.status, result.stderr).toBe(0);
  return result.stdout;
}

afterAll(cleanUp);

describe('english-conversion-names/AC-3: rename-paths moves the files and makes the permitted replacements', () => {
  let dir = '';
  let run: CliResult = { status: null, output: '' };

  beforeAll(() => {
    if (!existsSync(TOOL)) return;
    dir = repository(BEFORE, ENTRIES);
    run = runTool(dir, ENTRIES);
  });

  const done = (): void => {
    expect(existsSync(TOOL), 'scripts/kit/rename-paths.mjs does not exist yet (spec english-conversion-names)').toBe(
      true,
    );
    expect(run.status, run.output).toBe(0);
  };

  test('english-conversion-names/AC-3: the mapped file is moved', () => {
    done();
    expect(existsSync(path.join(dir, 'scripts/kit/kooi.mjs'))).toBe(false);
    expect(read(dir, 'scripts/kit/cage.mjs')).toBe(BEFORE['scripts/kit/kooi.mjs']);
  });

  test.each(Object.keys(WRITTEN))('english-conversion-names/AC-3: the references in %s change', (name) => {
    done();
    expect(read(dir, name)).toBe(WRITTEN[name]);
  });

  test.each([
    '.claude/notes.md',
    'starter/.claude/notes.md',
    'test/setup/paths.ts',
    '.env.example',
    'docs/normen-vervallen.md',
    '.kit/rename-map.json',
  ])('english-conversion-names/AC-3: %s is not written', (name) => {
    done();
    const before = name === '.kit/rename-map.json' ? atHead(dir, name) : BEFORE[name];
    expect(read(dir, name).trimEnd()).toBe(before?.trimEnd());
  });

  test.each([
    'edit by hand: .claude/notes.md:2: Run scripts/kit/cage.mjs.',
    'edit by hand: starter/.claude/notes.md:1: Run scripts/kit/cage.mjs.',
    "edit by hand: test/setup/paths.ts:1: export const cage = 'scripts/kit/cage.mjs';",
    'edit by hand: .env.example:1: # read by scripts/kit/cage.mjs',
  ])('english-conversion-names/AC-3: prints "%s"', (line) => {
    done();
    expect(run.output.split('\n')).toContain(line);
  });

  test('english-conversion-names/AC-3: a file with both names of an entry is listed', () => {
    done();
    expect(run.output.split('\n')).toContain(
      'both names, left as they are: docs/both.md: RAILS_ANKER and RAILS_ANCHOR',
    );
  });

  test('english-conversion-names/AC-3: the result passes check:invariance as a paths commit', () => {
    done();
    commit(dir, {}, 'Invariance: paths: rename');
    const check = runCli(dir, rangeFromBase(dir));
    expect(check.status, check.output).toBe(0);
  });
});

describe('english-conversion-names/AC-3: nothing is written', () => {
  const moveKennel: RenameEntry = {
    kind: 'file',
    old: 'scripts/kit/kooi.mjs',
    new: 'scripts/kit/cage.mjs',
    state: 'planned',
  };
  const files = {
    'scripts/kit/kooi.mjs': lines('export const cage = 1;'),
    'docs/a.md': lines('See scripts/kit/kooi.mjs.'),
  };

  test('english-conversion-names/AC-3: with --dry-run', () => {
    const dir = repository(files, [moveKennel]);
    const run = runTool(dir, [moveKennel], { flags: ['--dry-run'] });
    expect(run.status, run.output).toBe(0);
    expect(dirty(dir)).toBe('');
  });

  test('english-conversion-names/AC-3: with one red file, a test file that leaves test discovery', () => {
    const leaves: RenameEntry = { kind: 'file', old: 'test/a.test.ts', new: 'test/a.ts', state: 'planned' };
    const entries = [moveKennel, leaves];
    const dir = repository({ ...files, 'test/a.test.ts': lines("test('a', () => {});") }, entries);
    const run = runTool(dir, entries);
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain('test/a.ts');
    expect(dirty(dir)).toBe('');
  });

  test('english-conversion-names/AC-3: when a new path exists already', () => {
    const dir = repository({ ...files, 'scripts/kit/cage.mjs': lines('export const own = 1;') }, [moveKennel]);
    const run = runTool(dir, [moveKennel]);
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain('scripts/kit/cage.mjs');
    expect(dirty(dir)).toBe('');
  });

  // The tool reads `"scripts": {}` up to the next closing line and takes the key under `config` for a script; the check
  // counts the braces and does not.
  test('english-conversion-names/AC-3: when the proof refuses what the tool matched', () => {
    const metrics: RenameEntry = { kind: 'pnpm-script', old: 'meting', new: 'metrics', state: 'planned' };
    const manifest = lines('{', '  "scripts": {},', '  "config": {', '    "meting": 1', '  }', '}');
    const dir = repository({ ...files, 'package.json': manifest }, [moveKennel, metrics]);
    const run = runTool(dir, [moveKennel, metrics]);
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain('rename-paths: package.json: line 4: not a permitted replacement');
    expect(dirty(dir)).toBe('');
  });

  test('english-conversion-names/AC-3: in a file that holds the new name in another spelling', () => {
    const mixed = lines("export const names = ['scripts/kit/kooi.mjs', 'cage.mjs'];");
    const dir = repository({ ...files, 'src/names.mjs': mixed }, [moveKennel]);
    const run = runTool(dir, [moveKennel]);
    expect(run.status, run.output).toBe(0);
    expect(read(dir, 'src/names.mjs')).toBe(mixed);
    expect(run.output).toContain(
      'both names, left as they are: src/names.mjs: scripts/kit/kooi.mjs and scripts/kit/cage.mjs',
    );
  });

  test('english-conversion-names/AC-3: except the references to a file that has moved already', () => {
    const dir = repository({ 'scripts/kit/cage.mjs': files['scripts/kit/kooi.mjs'], 'docs/a.md': files['docs/a.md'] }, [
      moveKennel,
    ]);
    const run = runTool(dir, [moveKennel]);
    expect(run.status, run.output).toBe(0);
    expect(read(dir, 'docs/a.md')).toBe(lines('See scripts/kit/cage.mjs.'));
  });

  test('english-conversion-names/AC-3: a name that a file without an entry has too stays', () => {
    const text = lines('The spec `kooi.mjs`, kit/kooi.mjs and scripts/kit/kooi.mjs.');
    const dir = repository({ ...files, 'starter/kit/kooi.mjs': lines('export const x = 1;'), 'docs/b.md': text }, [
      moveKennel,
    ]);
    const run = runTool(dir, [moveKennel]);
    expect(run.status, run.output).toBe(0);
    expect(read(dir, 'docs/b.md')).toBe(lines('The spec `kooi.mjs`, kit/kooi.mjs and scripts/kit/cage.mjs.'));
  });

  test('english-conversion-names/AC-3: from a subdirectory', () => {
    const dir = repository(files, [moveKennel]);
    const run = runTool(dir, [moveKennel], { cwd: 'docs' });
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain('run from the repository root');
    expect(dirty(dir)).toBe('');
  });

  test('english-conversion-names/AC-3: when an old path is not a file of the repository', () => {
    const typo: RenameEntry = { ...moveKennel, old: 'scripts/kit/kooix.mjs', new: 'scripts/kit/cagex.mjs' };
    const dir = repository(files, [moveKennel, typo]);
    const run = runTool(dir, [moveKennel, typo]);
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain('scripts/kit/kooix.mjs is not a file of the repository');
    expect(dirty(dir)).toBe('');
  });
});
