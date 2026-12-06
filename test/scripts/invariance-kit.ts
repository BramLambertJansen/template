// Shared helpers for the deel C tests of docs/template/specs/english-conversion-tools.md (the invariance CLI); no test itself.
// The modules are loaded dynamically, so a missing module or export is a failed assertion with a clear message, not an
// import error (pattern `laad()` of test/rails/schaduw-kit.ts).
//
// API pinned by the deel C tests
// ------------------------------
// scripts/kit/invariance-checks.mjs: pure check functions. Each takes the old and the new file text and returns a list
// of differences (strings); an empty list is green. `file` is the repo path of the file (its extension decides JSX).
//   testInventory(oldText, newText, { file })            A2. Only a LOSS is a difference (owner, 2026-12-06): a
//                                                        difference `<metric>: <old> -> <new>` for `tests`, `describes`
//                                                        or `expects` that dropped, or `skips` that rose. Counts only real
//                                                        code (comments, strings, template text, regexes and JSX text
//                                                        give none). `tests` = cases and `skips` = skips as
//                                                        `rails/hooks/lib/testteller.mjs` counts them (`it.skip`,
//                                                        `xit`, `test.todo`, `ctx.skip()` are skips; an `it.skip` is
//                                                        not a case); `describes` = every `describe`/`suite` call;
//                                                        `expects` = every `expect(` call. Growth is no difference.
//   testInventoryGrowth(oldText, newText, { file })      The reverse of `testInventory`, same line format: `tests`,
//                                                        `describes`, `expects` that rose and `skips` that dropped.
//                                                        Loaded by `loadGrowthChecks`, not part of `loadChecks`.
//   testInventoryCounts(text, { file })                  { tests, skips, describes, expects }. A test pins that
//                                                        `tests` and `skips` equal testteller's `cases` and `skips`.
//   tokenCompare(oldText, newText, { file, testNames? }) A4. Differences `tokens: <what changed>` for any change of the
//                                                        non-comment token stream (identifiers, numbers, strings, template
//                                                        text, regexes, JSX text, punctuation) and `directive: <text>`
//                                                        for a removed or changed directive comment (`@ts-expect-error`,
//                                                        `@ts-ignore`, `@ts-nocheck`, `eslint-disable*`, `prettier-ignore`,
//                                                        `istanbul ignore`, `c8 ignore`, `v8 ignore`). Other comment text
//                                                        may change freely. With `testNames: true` the first argument
//                                                        (a string or template literal) of `describe`/`it`/`test`
//                                                        (also `.each`, `.skip`, `.only`, ...) counts as a comment.
//   renameCompare(oldText, newText, { file, entries })   A5. `entries` is the `entries` array of
//                                                        `.kit/rename-map.json`. Only entries with kind `identifier`
//                                                        and `scope === file` apply. Green only when the token streams
//                                                        are equal except for identifier tokens that are bindings or
//                                                        references (not property names: `o.x`, `{ x: 1 }`) and
//                                                        change exactly from a mapped `old` to its `new`, and every
//                                                        such identifier of the old text is renamed. Differences
//                                                        `rename: <what changed>`.
//   bucketCompare(oldText, newText)                      B1. Multiset comparison per bucket, one difference per bucket
//                                                        that differs, in the form `<bucket>: -<item> -<item> +<item>`
//                                                        (items only in old with `-`, only in new with `+`, separated
//                                                        by one space; an item is listed once per surplus
//                                                        occurrence). Buckets and their items:
//                                                          numbers      digit sequences (`90`, `0.98`, `1000`) after the
//                                                                       normalisation of "Randgevallen" (thousands
//                                                                       separator removed, `,` decimal equals `.`,
//                                                                       spacing around `%` and units ignored)
//                                                          r-ids        `R-WERK-07`
//                                                          code spans   the text between the backticks
//                                                          urls         `https://...` without the `#...` fragment
//                                                          ids          `<namespace>/AC-<n>` and `ADR <nnnn>`
//                                                          paths        a token with a `/` that ends in a file
//                                                                       extension (`docs/plan.md`), anywhere in the text
//   structureCompare(oldText, newText)                   B2. Differences `structure: <what changed>` for a changed
//                                                        number of list items, heading levels in order, table rows or
//                                                        checkbox states.
//
// scripts/kit/invariance.mjs: the range CLI, run as `node scripts/kit/invariance.mjs <base>..<head> [--require-trailer]
// [--one-kind]` with the repo as working directory. It reads `.kit/rename-map.json` of the repo (the map of the head
// commit; kinds `identifier` and `file`). Exit 0 green, 1 differences, 2 usage error (no range, unknown kind, two
// kinds in one commit). Every line goes to stdout or stderr (the tests read both). <sha> is the 7-character abbreviated
// SHA (`git rev-parse --short=7`), <file> the path at the head of the commit (the new path for a rename):
//   `<sha> <file> <check>: <difference>`         check is `A2`, `A4`, `A5`, `B1` or `B2`
//   `<sha> <file> A2 note: <metric>: <old> -> <new>`  a grown metric of a test file (stdout); a note, never red: it does
//                                                     not change the exit code (owner, 2026-12-06)
//   `<sha>: missing Invariance trailer`           only with --require-trailer (exit 1)
//   `<sha>: unknown invariance kind "<kind>"`     exit 2
//   `<sha>: one invariance kind per commit`       exit 2
//   `<sha> <file> <kind>: no check for this file type`
//   `<sha> <file> paths: not a pure mapped rename`
//   `one invariance kind per PR: <kind>, <kind>`  only with --one-kind, kinds in order of first appearance (exit 1)
// The trailer is `Invariance: <kind>: <reason>` (kinds comments, rename, docs, test-names, paths, none). A2 runs on every
// commit that touches a test file (`*.test.*`, `*.spec.*`), whatever the kind or the absence of a trailer.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { git } from '../rails/schaduw-kit.ts';

export const ROOT = path.resolve(import.meta.dirname, '../..');
export const CHECKS_MODULE = path.join(ROOT, 'scripts/kit/invariance-checks.mjs');
export const CLI = path.join(ROOT, 'scripts/kit/invariance.mjs');
export const FIXTURES = path.join(import.meta.dirname, 'fixtures/english-conversion/invariance');

export interface RenameEntry {
  kind: string;
  old: string;
  new: string;
  scope?: string;
  state: string;
}
export interface Counts {
  tests: number;
  skips: number;
  describes: number;
  expects: number;
}
export interface ChecksModule {
  testInventory: (oldText: string, newText: string, opts: { file: string }) => string[];
  testInventoryGrowth: (oldText: string, newText: string, opts: { file: string }) => string[];
  testInventoryCounts: (text: string, opts: { file: string }) => Counts;
  tokenCompare: (oldText: string, newText: string, opts: { file: string; testNames?: boolean }) => string[];
  renameCompare: (oldText: string, newText: string, opts: { file: string; entries: RenameEntry[] }) => string[];
  bucketCompare: (oldText: string, newText: string) => string[];
  structureCompare: (oldText: string, newText: string) => string[];
}

const CHECK_NAMES = [
  'testInventory',
  'testInventoryCounts',
  'tokenCompare',
  'renameCompare',
  'bucketCompare',
  'structureCompare',
];

/** Loads scripts/kit/invariance-checks.mjs; a missing module or function is a failed assertion. */
export async function loadChecks(): Promise<ChecksModule> {
  expect(
    existsSync(CHECKS_MODULE),
    'scripts/kit/invariance-checks.mjs does not exist yet (spec english-conversion-tools deel C)',
  ).toBe(true);
  const mod = unsafeCast<Record<string, unknown>>(await import(pathToFileURL(CHECKS_MODULE).href), 'dynamic import');
  for (const name of CHECK_NAMES)
    expect(typeof mod[name], `invariance-checks.mjs does not export ${name}`).toBe('function');
  return unsafeCast<ChecksModule>(mod, 'shape checked above');
}

/** Like `loadChecks`, and also asserts the `testInventoryGrowth` export (kept apart so the other tests do not depend on it). */
export async function loadGrowthChecks(): Promise<ChecksModule> {
  const checks = await loadChecks();
  expect(typeof checks.testInventoryGrowth, 'invariance-checks.mjs does not export testInventoryGrowth').toBe(
    'function',
  );
  return checks;
}

/** Lines of a fixture file as the text of a source file. */
export function text(lines: readonly string[]): string {
  return `${lines.join('\n')}\n`;
}

/** A fixture file parsed; the caller casts it to its known shape. */
export function fixture(name: string): unknown {
  return JSON.parse(readFileSync(path.join(FIXTURES, name), 'utf8'));
}

/** A before/after pair of a fixture file. */
export interface Pair {
  name: string;
  file?: string;
  metric?: string;
  line?: string;
  old: string[];
  new: string[];
}

// --- temporary git repos ------------------------------------------------------------------------------------------------

const dirs: string[] = [];
/** For `afterEach`. */
export function cleanUp(): void {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
}

function write(dir: string, file: string, content: string): void {
  mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  writeFileSync(path.join(dir, file), content);
}

/** A repo whose first commit holds `files` (and the rename map, when given); returns its directory. */
export function makeRepo(files: Record<string, string>, map: RenameEntry[] = []): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'invariance-'));
  dirs.push(dir);
  git(dir, undefined, 'init', '-q');
  write(dir, '.kit/rename-map.json', `${JSON.stringify({ version: 1, entries: map }, null, 2)}\n`);
  for (const [file, content] of Object.entries(files)) write(dir, file, content);
  git(dir, undefined, 'add', '-A');
  git(dir, undefined, 'commit', '-q', '-m', 'base');
  return dir;
}

export function rev(dir: string, ref = 'HEAD'): string {
  const result = spawnSync('git', ['rev-parse', ref], { cwd: dir, encoding: 'utf8' });
  expect(result.status, result.stderr).toBe(0);
  return result.stdout.trim();
}

export interface Change {
  /** Files written (path to content) before the commit. */
  write?: Record<string, string>;
  /** `git mv` pairs applied before `write`. */
  move?: [string, string][];
}

/** Commits `change` with an optional trailer line (`Invariance: ...`); returns the 7-character SHA. */
export function commit(dir: string, change: Change, trailer?: string): string {
  for (const [from, to] of change.move ?? []) {
    mkdirSync(path.dirname(path.join(dir, to)), { recursive: true });
    git(dir, undefined, 'mv', from, to);
  }
  for (const [file, content] of Object.entries(change.write ?? {})) write(dir, file, content);
  git(dir, undefined, 'add', '-A');
  const message = path.join(dir, '.git/COMMIT_MESSAGE_TEST');
  writeFileSync(message, trailer === undefined ? 'change\n' : `change\n\n${trailer}\n`);
  git(dir, undefined, 'commit', '-q', '--allow-empty', '-F', message);
  return rev(dir).slice(0, 7);
}

export interface CliResult {
  status: number | null;
  /** stdout and stderr together. */
  output: string;
}

/** Runs the CLI in `dir`; the range is `<base>..<head>` from the given SHAs. */
export function runCli(dir: string, range: string, ...flags: string[]): CliResult {
  expect(existsSync(CLI), 'scripts/kit/invariance.mjs does not exist yet (spec english-conversion-tools deel C)').toBe(
    true,
  );
  const result = spawnSync(process.execPath, [CLI, ...(range === '' ? [] : [range]), ...flags], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 60_000,
  });
  return { status: result.status, output: `${result.stdout}\n${result.stderr}` };
}

/** The range from the base commit (the first commit of the repo) to HEAD. */
export function rangeFromBase(dir: string): string {
  const first = spawnSync('git', ['rev-list', '--max-parents=0', 'HEAD'], { cwd: dir, encoding: 'utf8' });
  expect(first.status, first.stderr).toBe(0);
  return `${first.stdout.trim()}..${rev(dir)}`;
}
