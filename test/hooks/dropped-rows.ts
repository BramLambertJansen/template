// Spec rolhek-leerpunten/AC-13 to AC-17 (#1347): the comparers and the base read that notice a dropped corpus row. The
// synthetic cases are in `dropped-rows.test.ts`, the assertions on the real repo in
// `shell-reader-differential.test.ts`.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { z } from 'zod';
import type { ComparisonBase } from '../../scripts/kit/base.mjs';

/**
 * The Dutch names on a base from before the conversion to English (spec english-conversion-identifiers), of the corpora
 * and of the fields of their rows. Only the base reads through this list, so a rename drops no row and hides no dropped one.
 */
const FORMER_CORPORA: ReadonlyMap<string, string> = new Map([
  ['BASISSEN', 'BASES'],
  ['TOEGESTAAN', 'PERMITTED'],
  ['COMMENTAAR_RIJEN', 'COMMENT_ROWS'],
  ['PADCORPUS', 'PATH_CORPUS'],
]);
/** The renames of the repository (spec english-conversion-names): files, `pnpm` scripts and environment names. */
const RENAMES = z
  .object({ entries: z.array(z.object({ kind: z.string(), old: z.string().optional(), new: z.string().optional() })) })
  .parse(JSON.parse(readFileSync(path.join(import.meta.dirname, '../../.kit/rename-map.json'), 'utf8')))
  .entries.flatMap(({ kind, old, new: next }) =>
    ['file', 'pnpm-script', 'token'].includes(kind) && old !== undefined && next !== undefined
      ? [{ kind, old, next }]
      : [],
  );

/** The path that `file` had on a base from before the renames, or `file` itself. */
export const formerPath = (file: string): string =>
  RENAMES.find(({ kind, next }) => kind === 'file' && next === file)?.old ?? file;

const NAME_CHAR = '[\\w./:-]';
const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Longest first, so that a name inside a longer one never wins; a file also by its tails after a `/`. */
const RENAMED_TEXTS = [
  ...RENAMES.flatMap(({ kind, old, next }) => {
    if (kind === 'pnpm-script') return [[`pnpm ${old}`, `pnpm ${next}`] as const];
    if (kind === 'token') return [[old, next] as const];
    const [from, to] = [old.split('/'), next.split('/')];
    return from.map((_, at) => [from.slice(at).join('/'), to.slice(at).join('/')] as const);
  }),
].sort(([a], [b]) => b.length - a.length);

/** A row of the base with every renamed file, script and environment name under its new name. */
const withNewNames = (identity: string): string =>
  RENAMED_TEXTS.reduce(
    (text, [old, next]) =>
      text.includes(old)
        ? text.replace(
            new RegExp(`(?<!${NAME_CHAR.replace('/', '')})${escaped(old)}(?!${NAME_CHAR.replace('.', '')})`, 'g'),
            () => next,
          )
        : text,
    identity,
  );
const FORMER_FIELDS: ReadonlyMap<string, string> = new Map([
  ['achteraf', 'afterwards'],
  ['alsVeranderd', 'asChanged'],
  ['bestanden', 'files'],
  ['bron', 'source'],
  ['commando', 'command'],
  ['gecommit', 'committed'],
  ['gevolgd', 'followed'],
  ['lijsten', 'lists'],
  ['maak', 'make'],
  ['mappen', 'dirs'],
  ['na', 'after'],
  ['naam', 'name'],
  ['netwerkvormen', 'networkForms'],
  ['reden', 'reason'],
  ['regel', 'line'],
  ['rol', 'role'],
  ['rollen', 'roles'],
  ['tekst', 'text'],
  ['uitkomst', 'outcome'],
  ['voor', 'before'],
]);

/** A row with the fields under their English names, at every depth; the values stay as they are. */
function withEnglishFields(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withEnglishFields);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([name, field]) => [FORMER_FIELDS.get(name) ?? name, withEnglishFields(field)]),
  );
}

/** Ends every finding: how the owner approves a drop. */
export const HINT: string =
  'one line per dropped row in test/hooks/dropped-rows.json, landed by the owner (spec rolhek-leerpunten/AC-13)';

/**
 * Per corpus name its rows. A row is a string (`literalRows`) or an object whose text is `command` or `text`. A
 * missing name is an empty corpus.
 */
export type Corpora = Readonly<Record<string, readonly unknown[]>>;

/** `approved`: how many more entries the list has now than on the base; only above zero is listed. */
export interface NewApproval {
  readonly corpus: string;
  readonly row: string;
  readonly approved: number;
}

export interface Vanished {
  readonly corpus: string;
  readonly row: string;
  readonly dropped: number;
  readonly approved: number;
}

/** git in one directory. `out` is stdout as written, `err` is stderr. */
export type Git = (args: readonly string[]) => { readonly ok: boolean; readonly out: string; readonly err: string };

export function gitIn(root: string): Git {
  return (args) => {
    const run = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
    // A spawn error leaves stderr empty: name it as well.
    const err = [run.error?.message, run.stderr].filter(Boolean).join('; ');
    return { ok: run.status === 0, out: run.stdout, err };
  };
}

// ---------- AC-13 ----------

const ENTRY = z.strictObject({
  corpus: z.string().regex(/^(BASES|PERMITTED|COMMENT_ROWS|PATH_CORPUS|HARD_CORE|ORDINARY|guard\.test\.ts:.+)$/),
  row: z.string(),
  reason: z.string().min(1),
});

/** An entry with its corpus under the English name: the list on an older base has the Dutch one. */
function withEnglishCorpus(item: unknown): unknown {
  if (typeof item !== 'object' || item === null || !('corpus' in item) || typeof item.corpus !== 'string') return item;
  return { ...item, corpus: FORMER_CORPORA.get(item.corpus) ?? item.corpus };
}

function parseList(text: string | null): { entries: z.infer<typeof ENTRY>[]; errors: string[] } {
  const bad = (why: string) => ({ entries: [], errors: [`dropped-rows.json ${why}`] });
  if (text === null) return bad('is missing');
  let list: unknown;
  try {
    list = JSON.parse(text);
  } catch (error) {
    return bad(`is no JSON: ${String(error)}`);
  }
  if (!Array.isArray(list)) return bad('is no list');
  const results = list.map((item: unknown) => ENTRY.safeParse(withEnglishCorpus(item)));
  return {
    entries: results.flatMap((result) => (result.success ? [result.data] : [])),
    errors: results.flatMap((result, index) =>
      result.success ? [] : [`dropped-rows.json entry ${String(index)}: ${result.error.message}`],
    ),
  };
}

const keyOf = (entry: { readonly corpus: string; readonly row: string }): string =>
  JSON.stringify([entry.corpus, entry.row]);

/**
 * The text of `dropped-rows.json` on the base and now; `null` is a missing file (on the base: an empty list, now: an
 * error). `errors` names every entry of `now` with a wrong shape (AC-13).
 */
export function newApprovals(
  base: string | null,
  now: string | null,
): { readonly approvals: readonly NewApproval[]; readonly errors: readonly string[] } {
  const current = parseList(now);
  const before = base === null ? [] : parseList(base).entries;
  const approvals = [...Map.groupBy(current.entries, keyOf)].flatMap(([key, group]) => {
    const approved = group.length - before.filter((entry) => keyOf(entry) === key).length;
    const [first] = group;
    return first !== undefined && approved > 0 ? [{ corpus: first.corpus, row: first.row, approved }] : [];
  });
  return { approvals, errors: current.errors };
}

// ---------- AC-14 ----------

/** Fields that do not shape the ctx of a row. */
const IGNORED = new Set([
  ...['source', 'line', 'name', 'reason', 'role', 'roles', 'outcome'],
  ...['after', 'tmp', 'afterwards', 'asChanged'],
]);

const sortKeys = (_key: string, value: unknown): unknown =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
    : value;

/** The hard core lists give per row the reason for a difference between the guards: there it is part of the row. */
const WITH_REASON = new Set(['HARD_CORE', 'ORDINARY']);
const ignored = (corpus: string, field: string): boolean =>
  IGNORED.has(field) && !(field === 'reason' && WITH_REASON.has(corpus));

function readRow(corpus: string, row: unknown): { readonly text: string; readonly identity: string } {
  if (typeof row !== 'object' || row === null) return { text: String(row), identity: JSON.stringify(row) };
  const fields = new Map<string, unknown>(Object.entries(row));
  const identity = JSON.stringify(Object.fromEntries([...fields].filter(([name]) => !ignored(corpus, name))), sortKeys);
  const text = fields.get('command') ?? fields.get('text');
  return { text: typeof text === 'string' ? text : identity, identity };
}

/** Per text how many rows of `base` are not in `now`. */
function droppedPerText(corpus: string, base: readonly unknown[], now: readonly unknown[]): Map<string, number> {
  const left = now.map((row) => readRow(corpus, row).identity);
  const dropped = new Map<string, number>();
  for (const { text, identity } of base.map((row) => readRow(corpus, row))) {
    const same = left.indexOf(identity);
    // A row that only follows a rename of the map on main is the same row.
    const found = same === -1 ? left.indexOf(withNewNames(identity)) : same;
    if (found === -1) dropped.set(text, (dropped.get(text) ?? 0) + 1);
    else left.splice(found, 1);
  }
  return dropped;
}

/** The rows that occur less often than on the base and that the new approvals do not cover (AC-14). */
export function vanishedRows(base: Corpora, now: Corpora, approvals: readonly NewApproval[]): Vanished[] {
  return Object.entries(base).flatMap(([corpus, rows]) =>
    [...droppedPerText(corpus, rows, now[corpus] ?? [])].flatMap(([row, dropped]) => {
      const approved = approvals
        .filter((given) => given.corpus === corpus && given.row === row)
        .reduce((sum, given) => sum + given.approved, 0);
      return dropped > approved ? [{ corpus, row, dropped, approved }] : [];
    }),
  );
}

/** `<corpus>: <row as a JSON string>: <dropped> dropped, <approved> approved: <HINT>`. */
export function vanishedLine(finding: Vanished): string {
  const { corpus, row, dropped, approved } = finding;
  return `${corpus}: ${JSON.stringify(row)}: ${String(dropped)} dropped, ${String(approved)} approved: ${HINT}`;
}

// ---------- AC-16 ----------

/** The name of the property or variable that holds the array, also through nesting and `as const`. */
function holderName(array: ts.Node): string {
  let node = array.parent;
  while (
    ts.isArrayLiteralExpression(node) ||
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node)
  )
    node = node.parent;
  const holder: ts.Node = node;
  if (!ts.isPropertyAssignment(holder) && !ts.isVariableDeclaration(holder)) return '(unnamed)';
  return 'text' in holder.name ? holder.name.text : '(unnamed)';
}

/**
 * The literal rows of a test source (AC-16), per corpus `guard.test.ts:<name>`. `errors` is not empty for a source
 * without any row. Do not call it for an absent file: that is an empty side.
 */
export function literalRows(source: string): {
  readonly corpora: Corpora;
  readonly errors: readonly string[];
} {
  const corpora: Record<string, string[]> = {};
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node) && ts.isArrayLiteralExpression(node.parent))
      (corpora[`guard.test.ts:${holderName(node.parent)}`] ??= []).push(node.text);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile('source.ts', source, ts.ScriptTarget.Latest, true));
  return { corpora, errors: Object.keys(corpora).length === 0 ? ['no literal row in the source'] : [] };
}

// ---------- AC-17 ----------

/**
 * One file on the base commit: `git ls-tree -r --name-only <basis> -- <file>`, then `git show <basis>:<file>`. A file
 * that ls-tree does not find gives `text` and `cause` both `null`; a failing git call gives its stderr in `cause`.
 */
export function baseFile(
  baseRef: string,
  file: string,
  git: Git,
): { readonly text: string | null; readonly cause: string | null } {
  const tree = git(['ls-tree', '-r', '--name-only', baseRef, '--', file]);
  if (!tree.ok) return { text: null, cause: `git ls-tree ${baseRef} -- ${file} failed: ${tree.err}` };
  if (!tree.out.split('\n').includes(file)) return { text: null, cause: null };
  const shown = git(['show', `${baseRef}:${file}`]);
  if (!shown.ok) return { text: null, cause: `git show ${baseRef}:${file} failed: ${shown.err}` };
  return { text: shown.out, cause: null };
}

const HOOKS = 'test/hooks';
const CORPUS_MODULES: readonly (readonly [string, readonly string[]])[] = [
  [`${HOOKS}/role-gate-attack-corpus.ts`, ['BASES', 'PERMITTED']],
  [`${HOOKS}/shell-comment-rows.ts`, ['COMMENT_ROWS']],
  [`${HOOKS}/role-gate-path-corpus.ts`, ['PATH_CORPUS']],
  [`${HOOKS}/hard-core-rows.ts`, ['HARD_CORE', 'ORDINARY']],
];

const isSource = (file: string): boolean => file.endsWith('.ts') && !file.endsWith('.test.ts');

interface Sources {
  readonly files: ReadonlyMap<string, string>;
  readonly causes: readonly string[];
  /** Only the base may still use the former names: in the worktree they would hide a row that is gone. */
  readonly former: boolean;
}

function worktreeSources(root: string): Sources {
  const names = readdirSync(path.join(root, HOOKS), { recursive: true, encoding: 'utf8' }).filter(isSource);
  const files = names.map((name) => [`${HOOKS}/${name}`, readFileSync(path.join(root, HOOKS, name), 'utf8')] as const);
  return { files: new Map(files), causes: [], former: false };
}

function baseSources(baseRef: string, git: Git): Sources {
  const tree = git(['ls-tree', '-r', '--name-only', baseRef, '--', HOOKS]);
  if (!tree.ok)
    return { files: new Map(), causes: [`git ls-tree ${baseRef} -- ${HOOKS} failed: ${tree.err}`], former: true };
  const files = new Map<string, string>();
  const causes: string[] = [];
  for (const file of tree.out.split('\n').filter(isSource)) {
    const { text, cause } = baseFile(baseRef, file, git);
    if (text !== null) files.set(file, text);
    if (cause !== null) causes.push(cause);
  }
  return { files, causes, former: true };
}

/** The exports `names` of one module; every export that is no list and a module that does not load is a cause. */
async function importModule(
  url: string,
  names: readonly string[],
  former: boolean,
): Promise<{ corpora: Corpora; causes: readonly string[] }> {
  try {
    const loaded: unknown = await import(/* @vite-ignore */ url);
    const exported = new Map<string, unknown>(
      typeof loaded === 'object' && loaded !== null
        ? Object.entries(loaded).map(([name, value]) => [(former ? FORMER_CORPORA.get(name) : null) ?? name, value])
        : [],
    );
    const corpora: Record<string, readonly unknown[]> = {};
    const causes: string[] = [];
    for (const name of names) {
      const rows = exported.get(name);
      if (Array.isArray(rows)) corpora[name] = former ? rows.map(withEnglishFields) : rows;
      else causes.push(`${url}: the export ${name} is no list`);
    }
    return { corpora, causes };
  } catch (error) {
    return { corpora: {}, causes: [`${url} does not load: ${String(error)}`] };
  }
}

/** Imports the corpus modules among the files that are in `dir`. */
async function importCorpora(
  dir: string,
  files: Sources['files'],
  former: boolean,
): Promise<{ corpora: Corpora; causes: readonly string[] }> {
  // On the base a corpus can still have its name from before the renames; skipping it would hide every dropped row.
  const present = CORPUS_MODULES.map(
    ([file, names]) => [former && !files.has(file) ? formerPath(file) : file, names] as const,
  ).filter(([file]) => files.has(file));
  const modules = await Promise.all(
    present.map(([file, names]) => importModule(pathToFileURL(path.join(dir, file)).href, names, former)),
  );
  return {
    corpora: Object.fromEntries(modules.flatMap(({ corpora }) => Object.entries(corpora))),
    causes: modules.flatMap(({ causes }) => causes),
  };
}

/** One side: the files and the settings in a temporary directory with the same layout, removed after the import. */
async function loadSide(sources: Sources, settings: string): Promise<{ corpora: Corpora; causes: readonly string[] }> {
  const dir = mkdtempSync(path.join(tmpdir(), 'dropped-rows-side-'));
  try {
    for (const [file, text] of [...sources.files, ['.claude/settings.json', settings] as const]) {
      mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      writeFileSync(path.join(dir, file), text);
    }
    const { corpora, causes } = await importCorpora(dir, sources.files, sources.former);
    return { corpora, causes: [...sources.causes, ...causes] };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * The corpora (`BASES`, `PERMITTED`, `COMMENT_ROWS`, `PATH_CORPUS`, `HARD_CORE`, `ORDINARY`) on the base commit
 * and in the worktree `root`, both loaded the same way (AC-17): the non-test `.ts` files of `test/hooks/` in a temporary directory with the
 * `.claude/settings.json` of the worktree. The base files come from `git` (`ls-tree -r --name-only` on `test/hooks`,
 * then `show`). `causes` not empty is red. Without a base commit (`baseRef` and `error` both `null`) `base` is empty.
 */
export async function loadCorpora(
  root: string,
  baseRef: ComparisonBase,
  git: Git,
): Promise<{ readonly base: Corpora; readonly now: Corpora; readonly causes: readonly string[] }> {
  const settings = readFileSync(path.join(root, '.claude/settings.json'), 'utf8');
  const now = await loadSide(worktreeSources(root), settings);
  const base = baseRef.baseRef === null ? null : await loadSide(baseSources(baseRef.baseRef, git), settings);
  const causes = [...(baseRef.error === null ? [] : [baseRef.error]), ...(base?.causes ?? []), ...now.causes];
  return { base: base?.corpora ?? {}, now: now.corpora, causes };
}
