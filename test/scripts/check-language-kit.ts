// Shared helpers for the deel B tests of docs/template/specs/english-conversion-tools.md (language-detector.test.ts and
// check-language.test.ts); not a test itself. The modules are built after these tests, so they are loaded dynamically: a
// missing module or export is a failed assertion with a clear message, not an import error (pattern of `laad()` in
// test/rails/schaduw-kit.ts).
//
// API PINNED HERE (all .mjs, ES modules, synchronous unless stated; `line` is 1-based, 0 for a path unit)
//
// scripts/kit/lexer.mjs (shared span lexer, a library)
//   lexSpans(text: string, { file }: { file: string }): Span[]   (based on the TypeScript scanner)
//     Span = { kind: 'comment' | 'string' | 'template' | 'regex' | 'jsxText', text: string, line: number }
//     Spans in source order. `file` picks the dialect by extension (JSX text only for .tsx and .jsx; .ts .mts .cts .js
//     .mjs .cjs are plain). `text`: a comment without `//` or `/* */`, a string its content without quotes, a template
//     one span per literal part (text outside the `${}` holes), a regex the body between the slashes, jsxText the text
//     node. `line` is the line of the opener (of the first character of the text for jsxText). `//` inside a string,
//     regex or template is not a comment.
//
// scripts/kit/language-detector.mjs (holds no keyword list of its own; reads the file only through readParserKeywords)
//   readParserKeywords(root: string): string[]
//     the `literal` of every entry of <root>/.kit/parser-keywords.json, shape
//     { version: 1, entries: [{ literal: string, file: string, class: 'document'|'github'|'report'|'config'|'cli' }] }
//     Reads the file at every call (no cache across calls).
//   isDutch(text: string, keywords: readonly string[]): boolean
//     one text unit. Masked before judging: code spans (backticks), paths, identifiers (camelCase, snake_case, dotted
//     names), R-ids, URLs, and a parsed keyword at its anchored position (the start of the unit, after an optional list
//     marker, quote marker or heading marker). Dutch text around a masked item is still Dutch.
//   isEnglish(text: string, keywords: readonly string[]): boolean   the mirror of isDutch (english-conversion-comments)
//   dutchLines(text: string, keywords: readonly string[]): number[]
//     a multi-line text where every non-empty line is one unit; the 1-based numbers of the Dutch lines, ascending, each
//     once. Empty lines are skipped but do count for the numbering.
//
// scripts/kit/check-language.mjs (ratchet shadow runner `check-language`; run on its own it exits 1 and names
// `pnpm ratchet` and `check-language`, see ratchet-modules-los.test.ts)
//   EXCEPTIONS: readonly { path: string, presentOnBase: boolean }[]
//     the frozen closed exception list (Object.freeze), in the order of the spec. `path` ending in `/` is a directory
//     prefix, otherwise one file. `presentOnBase: true`: only the files that exist on the merge-base are excepted.
//   extractUnits(file: string, text: string): Unit[]
//     Unit = { kind: 'prose' | 'comment' | 'string' | 'testName' | 'path', text: string, line: number }
//     .md: one `prose` unit per paragraph (blank-line separated, outside fenced code), line = first line of the
//     paragraph. .ts .tsx .mts .cts .js .mjs .cjs: one `comment` unit per comment (a block comment is one unit, line =
//     its opener), one `string` unit per string, template part and JSX text, except a string that is the first argument
//     of describe/it/test (also `.skip`, `.only`, `.each`), which is `testName` and not also `string`. .json and .sql:
//     every string literal is a `string` unit (SQL: single-quoted). Every file also yields exactly one `path` unit: the
//     basename without extension with `-`, `_` and `.` replaced by a space, line 0.
//   perDirectory(root: string, options?: { ref?: string, base?: string | null, readBlob?: ReadBlob }): Record<string, number>
//     the count of Dutch units (extractUnits filtered by isDutch, keywords from readParserKeywords(root)) per
//     directory, over every file tracked at `ref` (default 'HEAD', listed with git ls-tree), minus the EXCEPTIONS. A
//     directory is the first two path segments, `.` for a file at the root. Only directories with at least one Dutch
//     unit appear. `base` (default: the merge-base from scripts/kit/basis.mjs) decides what `presentOnBase` entries
//     except. ReadBlob = (ref: string, path: string) => string | null (default: git show <ref>:<path>).
//   checkLanguage(root: string, options?: { readBlob?: ReadBlob }): Promise<{ treffers: string[] }>
//     the shadow runner. Not in a template (inTemplate(root) false): { treffers: [] }, no throw, checked first. No
//     merge-base: { treffers: ['check-language: no merge-base'] }. Otherwise it reads `git diff -M --name-status
//     <base>...HEAD`, reads each changed path through readBlob (HEAD side with ref 'HEAD' or the head sha, base side with
//     the base sha; the OLD name at the base for a rename; an added file has no base side, a deleted file no head side),
//     and no other file. The base side of a renamed file is counted in the directory of its NEW name. It returns, sorted
//     by directory name, one `<dir>: +<n> (Dutch units in changed files)` per directory whose count rose by n > 0.
//
// scripts/kit/check-language-cli.mjs (`pnpm check:language`, run with cwd = the repository root)
//   counts every tracked file at the base and at HEAD (perDirectory twice), prints `<dir>: <base> -> <head> (Dutch
//   units)` per directory that rose and exits 1; exit 0 when nothing rose; without a merge-base it prints
//   `check:language: no base, run against origin/main` and exits non-zero.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { git } from '../rails/schaduw-kit.ts';

export const ROOT = path.resolve(import.meta.dirname, '../..');
export const FIXTURES = path.join(import.meta.dirname, 'fixtures/english-conversion');
export const LANGUAGE = path.join(FIXTURES, 'language');
export const KEYWORDS_FILE = '.kit/parser-keywords.json';
export const HAND_LIST = path.join(FIXTURES, 'parser-keywords-hand-list.json');

export interface Span {
  kind: 'comment' | 'string' | 'template' | 'regex' | 'jsxText';
  text: string;
  line: number;
}
export interface Unit {
  kind: 'prose' | 'comment' | 'string' | 'testName' | 'path';
  text: string;
  line: number;
}
export type ReadBlob = (ref: string, file: string) => string | null;
export interface ExceptionEntry {
  path: string;
  presentOnBase: boolean;
}
export interface KeywordEntry {
  literal: string;
  file: string;
  class: string;
}
export interface KeywordFile {
  version: number;
  entries: KeywordEntry[];
}
export interface LexerModule {
  lexSpans: (text: string, options: { file: string }) => Span[];
}
export interface DetectorModule {
  readParserKeywords: (root: string) => string[];
  isDutch: (text: string, keywords: readonly string[]) => boolean;
  dutchLines: (text: string, keywords: readonly string[]) => number[];
  /** Typed only; `loadDetector` does not assert it (spec english-conversion-comments part A uses it as a precondition). */
  isEnglish: (text: string, keywords: readonly string[]) => boolean;
}
export interface CheckLanguageModule {
  EXCEPTIONS: readonly ExceptionEntry[];
  extractUnits: (file: string, text: string) => Unit[];
  perDirectory: (
    root: string,
    options?: { ref?: string; base?: string | null; readBlob?: ReadBlob },
  ) => Record<string, number>;
  checkLanguage: (root: string, options?: { readBlob?: ReadBlob }) => Promise<{ treffers: string[] }>;
}

async function loadModule(file: string, names: readonly string[]): Promise<Record<string, unknown>> {
  const full = path.join(ROOT, file);
  expect(existsSync(full), `${file} does not exist yet (spec english-conversion-tools deel B)`).toBe(true);
  const mod = unsafeCast<Record<string, unknown>>(await import(pathToFileURL(full).href), 'dynamic import');
  for (const name of names)
    expect(typeof mod[name] === 'function' || Array.isArray(mod[name]), `${file} does not export ${name}`).toBe(true);
  return mod;
}

export async function loadLexer(): Promise<LexerModule> {
  return unsafeCast<LexerModule>(await loadModule('scripts/kit/lexer.mjs', ['lexSpans']), 'shape checked above');
}
export async function loadDetector(): Promise<DetectorModule> {
  return unsafeCast<DetectorModule>(
    await loadModule('scripts/kit/language-detector.mjs', ['readParserKeywords', 'isDutch', 'dutchLines']),
    'shape checked above',
  );
}
export async function loadCheckLanguage(): Promise<CheckLanguageModule> {
  return unsafeCast<CheckLanguageModule>(
    await loadModule('scripts/kit/check-language.mjs', ['EXCEPTIONS', 'extractUnits', 'perDirectory', 'checkLanguage']),
    'shape checked above',
  );
}

export function readJson(file: string): unknown {
  return JSON.parse(readFileSync(file, 'utf8'));
}
export function languageJson(name: string): unknown {
  return readJson(path.join(LANGUAGE, name));
}

/** The non-empty lines of a corpus file. */
export function corpusLines(dir: string, file: string): string[] {
  return readFileSync(path.join(LANGUAGE, dir, file), 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '');
}

// --- temporary directories and repositories ------------------------------------------------------------------------

const dirs: string[] = [];
export function cleanup(): void {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
}

export function tempDir(prefix = 'check-language-'): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

function put(root: string, file: string, content: string): void {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), content);
}

/** A directory whose `.kit/parser-keywords.json` has the given entries (the detector reads it from a root). */
export function keywordRoot(entries: readonly KeywordEntry[]): string {
  const root = tempDir('keywords-');
  put(root, KEYWORDS_FILE, `${JSON.stringify({ version: 1, entries }, null, 2)}\n`);
  return root;
}

export const GATES_TEMPLATE_MIN = JSON.stringify({ onderhoud: { repository: 'acme/template' } });
export const GATES_APP_MIN = JSON.stringify({ paden: {}, template: { repository: 'acme/template' } });

export interface RepoSpec {
  /** Content of .claude/gates.json; null for none. Default: a template. */
  gates?: string | null;
  /** Files of the base commit (path to content). */
  base: Record<string, string>;
  /** Changes of the head commit. Renames run first (`git mv`), then writes, then removals. */
  head?: { write?: Record<string, string>; rename?: [string, string][]; remove?: string[] };
  /** Default true: refs/remotes/origin/main points at the base commit. False: no merge-base exists. */
  origin?: boolean;
  /** Default true: an empty .kit/parser-keywords.json is part of the base commit. */
  keywords?: boolean;
}

/** A git repo with a base commit (origin/main) and a head commit on top of it. */
export function makeRepo(spec: RepoSpec): string {
  const dir = tempDir('check-language-repo-');
  const gates = spec.gates === undefined ? GATES_TEMPLATE_MIN : spec.gates;
  if (gates !== null) put(dir, '.claude/gates.json', gates);
  if (spec.keywords !== false) put(dir, KEYWORDS_FILE, `${JSON.stringify({ version: 1, entries: [] })}\n`);
  put(dir, 'src/keep.ts', 'export const keep = 1;\n');
  for (const [file, content] of Object.entries(spec.base)) put(dir, file, content);
  git(dir, undefined, 'init', '-q');
  git(dir, undefined, 'add', '-A');
  git(dir, undefined, 'commit', '-qm', 'base');
  if (spec.origin !== false) git(dir, undefined, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  const head = spec.head ?? {};
  for (const [from, to] of head.rename ?? []) {
    mkdirSync(path.dirname(path.join(dir, to)), { recursive: true });
    git(dir, undefined, 'mv', from, to);
  }
  for (const [file, content] of Object.entries(head.write ?? {})) put(dir, file, content);
  for (const file of head.remove ?? []) git(dir, undefined, 'rm', '-q', file);
  git(dir, undefined, 'add', '-A');
  git(dir, undefined, 'commit', '-q', '--allow-empty', '-m', 'head');
  return dir;
}

export function gitOut(dir: string, ...args: string[]): string {
  const result = spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
  expect(result.status, result.stderr).toBe(0);
  return result.stdout.trim();
}

/** A ReadBlob over real git that records every call as `<ref>:<path>`. */
export function recordingReader(dir: string): { readBlob: ReadBlob; calls: { ref: string; file: string }[] } {
  const calls: { ref: string; file: string }[] = [];
  const readBlob: ReadBlob = (ref, file) => {
    calls.push({ ref, file });
    const result = spawnSync('git', ['show', `${ref}:${file}`], { cwd: dir, encoding: 'utf8' });
    return result.status === 0 ? result.stdout : null;
  };
  return { readBlob, calls };
}

export function runCli(dir: string): { status: number | null; output: string } {
  const result = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kit/check-language-cli.mjs')], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 60_000,
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}
