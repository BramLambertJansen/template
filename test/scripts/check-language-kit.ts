// Shared helpers for the tests of the language check (docs/template/specs/english-conversion-contract.md, AC-9 to AC-12, AC-19 to AC-22) (language-detector.test.ts and
// check-language.test.ts); not a test itself. The modules are built after these tests, so they are loaded dynamically: a
// missing module or export is a failed assertion with a clear message, not an import error (pattern of `load()` in
// test/rails/repo-kit.ts).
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
// scripts/kit/language-detector.mjs
//   isDutch(text: string): boolean
//     one text unit. Masked before judging: code spans (backticks), paths, identifiers (camelCase, snake_case, dotted
//     names), R-ids and URLs. Dutch text around a masked item is still Dutch.
//   isEnglish(text: string): boolean   the mirror of isDutch
//   dutchLines(text: string): number[]
//     a multi-line text where every non-empty line is one unit; the 1-based numbers of the Dutch lines, ascending, each
//     once. Empty lines are skipped but do count for the numbering.
//
// scripts/kit/check-language.mjs (a library; run on its own it exits 1 and names `pnpm check:language`)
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
//   dutchInTree(root: string): { texts, names, paths, files }
//     every Dutch text, name and path of the files tracked at HEAD, minus the EXCEPTIONS. `perDirectory` below groups the
//     texts per directory: the first two path segments, `.` for a file at the root.
//   checkLanguage(root: string): Promise<CheckResult>   (docs/template/specs/english-part-tests-retired.md)
//     the check on new Dutch in the changed files of <merge-base>...HEAD. `findings`, sorted by file: a file with a
//     Dutch text (`fresh`) that it did not have at least as often on the merge-base, counted after the moves. An app (inTemplate(root) false,
//     checked first): `app: true` and no findings. No base, a failed git diff or an unreadable blob: `error`.
//
// scripts/kit/check-language-cli.mjs (`pnpm check:language`, run with cwd = the repository root)
//   without an argument the check; `--all` lists every Dutch text, name and path of the tree; `--units <file>` lists the texts of one file.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { git } from '../rails/repo-kit.ts';

export const ROOT = path.resolve(import.meta.dirname, '../..');
export const LANGUAGE = path.join(import.meta.dirname, 'fixtures/language');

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
export interface ExceptionEntry {
  path: string;
  presentOnBase: boolean;
}
export interface LexerModule {
  lexSpans: (text: string, options: { file: string }) => Span[];
}
export interface DetectorModule {
  isDutch: (text: string) => boolean;
  dutchLines: (text: string) => number[];
  isEnglish: (text: string) => boolean;
}
export interface CheckResult {
  findings: { file: string; fresh: { line: number; text: string }[]; gone: number }[];
  files: number;
  app: boolean;
  error: string | null;
}
export interface CheckLanguageModule {
  EXCEPTIONS: readonly ExceptionEntry[];
  extractUnits: (file: string, text: string) => Unit[];
  dutchInTree: (root: string) => { texts: { file: string; line: number; text: string }[] };
  checkLanguage: (root: string) => Promise<CheckResult>;
}

async function loadModule(file: string, names: readonly string[]): Promise<Record<string, unknown>> {
  const full = path.join(ROOT, file);
  expect(existsSync(full), `${file} does not exist yet `).toBe(true);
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
    await loadModule('scripts/kit/language-detector.mjs', ['isDutch', 'isEnglish', 'dutchLines']),
    'shape checked above',
  );
}
export async function loadCheckLanguage(): Promise<CheckLanguageModule> {
  return unsafeCast<CheckLanguageModule>(
    await loadModule('scripts/kit/check-language.mjs', ['EXCEPTIONS', 'extractUnits', 'dutchInTree', 'checkLanguage']),
    'shape checked above',
  );
}

/** The number of Dutch texts of the tree at HEAD, per directory. */
export async function perDirectory(root: string): Promise<Record<string, number>> {
  const { dutchInTree } = await loadCheckLanguage();
  const counts: Record<string, number> = {};
  for (const { file } of dutchInTree(root).texts) {
    const parts = file.split('/');
    const directory = parts.length === 1 ? '.' : parts.slice(0, -1).slice(0, 2).join('/');
    counts[directory] = (counts[directory] ?? 0) + 1;
  }
  return counts;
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

export const GATES_TEMPLATE_MIN = JSON.stringify({ maintenance: { repository: 'acme/template' } });
export const GATES_APP_MIN = JSON.stringify({ paths: {}, template: { repository: 'acme/template' } });

export interface RepoSpec {
  /** Content of .claude/gates.json; null for none. Default: a template. */
  gates?: string | null;
  /** Files of the base commit (path to content). */
  base: Record<string, string>;
  /** Changes of the head commit. Renames run first (`git mv`), then writes, then removals. */
  head?: { write?: Record<string, string>; rename?: [string, string][]; remove?: string[] };
  /** Default true: refs/remotes/origin/main points at the base commit. False: no merge-base exists. */
  origin?: boolean;
}

/** A git repo with a base commit (origin/main) and a head commit on top of it. */
export function makeRepo(spec: RepoSpec): string {
  const dir = tempDir('check-language-repo-');
  const gates = spec.gates === undefined ? GATES_TEMPLATE_MIN : spec.gates;
  if (gates !== null) put(dir, '.claude/gates.json', gates);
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

export function runCli(dir: string): { status: number | null; output: string } {
  const result = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kit/check-language-cli.mjs')], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 60_000,
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}
