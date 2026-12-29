// `pnpm check:invariance <base>..<head> [--require-trailer] [--one-kind] [--names]` (spec english-conversion-tools, deel C;
// ADR 0116, criteria A2, A4, A5, B1, B2, P2). Checks every commit of a range against its `Invariance:` trailer, so a
// mechanical conversion commit is proven to change nothing but what its kind allows:
//   strings → A4 with the text of literals free and their references kept (spec english-conversion-strings, part A);
//   comments → A4 (code, and `.sql`, `#`, `.css` and `.html` files: spec english-conversion-comments, part A); test-names → A4 with test names as comments; rename → A5, the names read from the diff (spec english-conversion-identifiers), listed with `--names`; docs → B1 and B2;
//   paths → moves of a `file` entry of .kit/rename-map.json at the merge-base with origin/main, and the replacements the
//   entries permit (invariance-paths.mjs; spec english-conversion-names, rule 6); none → no content check.
// A2 runs on every run (below) that touches a test file, whatever the trailer; only a loss is red, growth is a note that
// never changes the exit code (AC-33, AC-34). A file type without a check under a kind with
// a content check is red (fail closed). Consecutive first-parent commits of one kind are judged as one change, a run,
// from the parent of the first to the last; a merge commit or a commit of another kind ends a run, and the trailer check
// stays per commit (spec english-conversion-strings, Check rule 4). A merge commit is green only when it equals the
// clean merge of its two parents (AC-31, Check rule 5). Exit 0 green, 1 differences, 2 usage error.
// A range CLI, not a ratchet module.
import { Buffer } from 'node:buffer';
import { spawnSync } from 'node:child_process';
import {
  bucketCompare,
  fileCommentCompare,
  structureCompare,
  testInventory,
  testInventoryGrowth,
  tokenCompare,
} from './invariance-checks.mjs';
import { pathsContext, pathsDifferences } from './invariance-paths.mjs';
import { proveAcross } from './invariance-program.mjs';
import { analyzeRename, judgeRename, nameList, runOf } from './invariance-rename.mjs';
import { scriptNames, stringsCompare } from './invariance-strings.mjs';
import { parseRenameMap, readRenameMap, RENAME_MAP } from './rename-map.mjs';

export const KINDS = Object.freeze(['comments', 'rename', 'docs', 'test-names', 'strings', 'paths', 'none']);
const CODE = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const TEST = /\.(?:test|spec)\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;

/** @typedef {import('./rename-map.mjs').Entry} Entry */
/** @typedef {{ status: string, from: string, to: string, modes?: [string, string] }} Change `modes`: the file modes, of a `paths` run */
/** @typedef {import('./invariance-rename.mjs').Analysis} Analysis */
/** @typedef {{ lines: string[], notes: string[], usage: boolean, renamed: Analysis[], outside: string[], unknown: string[] }} Report `outside`: renamed files the typecheck does not read; `unknown`: pairs of changed keys that no type knows */
/** @typedef {{ sha: string, kind: string | null, merge: boolean }} Commit */
/** @typedef {{ from: string, to: string, short: string, kind: string | null, entries: readonly Entry[], scripts: readonly string[] }} Run */

/** @param {readonly string[]} args */
function git(args) {
  const r = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return { ok: r.status === 0, status: r.status, out: r.stdout ?? '' };
}

/** A file of a commit that the diff names; git that cannot read it is an error, never ''. @param {string} sha @param {string} file */
function blob(sha, file) {
  const r = git(['show', `${sha}:${file}`]);
  if (!r.ok) throw new Error(`cannot read ${file} at ${sha}`);
  return r.out;
}

/**
 * The kind of a commit: `null` without a trailer, `{ error }` for a trailer that is not one known kind.
 * @param {string} message Git trailer block only, with continuation lines unfolded.
 * @returns {string | null | { error: string }}
 */
export function trailerKind(message) {
  const trailers = [...message.matchAll(/^Invariance:[ \t]*(.*)$/gm)].map((match) => match[1] ?? '');
  if (trailers.length === 0) return null;
  if (trailers.length > 1) return { error: 'one invariance kind per commit' };
  const kind = (trailers[0] ?? '').split(':')[0]?.trim() ?? '';
  if (/[,\s]/.test(kind)) return { error: 'one invariance kind per commit' };
  return KINDS.includes(kind) ? kind : { error: `unknown invariance kind "${kind}"` };
}

/**
 * The changed files between two commits, read with `-z` so a non-ASCII path stays unquoted; null when `from` cannot be
 * read (the parent of a root commit or a shallow boundary).
 * @param {string} from
 * @param {string} to
 * @returns {Change[] | null}
 */
function changes(from, to) {
  const diff = git(['diff', '-M', '-z', '--name-status', from, to]);
  if (!diff.ok) return null;
  const fields = diff.out.split('\u0000');
  /** @type {Change[]} */
  const list = [];
  for (let i = 0; i < fields.length - 1;) {
    const status = fields[i] ?? '';
    const from = fields[i + 1] ?? '';
    const pair = status.startsWith('R') || status.startsWith('C');
    list.push({ status, from, to: pair ? (fields[i + 2] ?? '') : from });
    i += pair ? 3 : 2;
  }
  return list;
}

/**
 * A merge commit may only combine its parents (AC-31; spec english-conversion-strings, Check rule 5): it is green
 * exactly when git merges its two parents without a conflict and its tree equals that clean merge, also when
 * `git diff-tree --cc` prints a combined hunk for adjacent lines (lesson #1183). A conflict resolution, also one that
 * takes one side of a file whole (its `--cc` patch is empty), belongs in its own commit with a trailer. Fail closed: an
 * octopus merge or a git without `merge-tree --write-tree` (before 2.38) cannot be read.
 * @param {string} sha
 * @returns {boolean | null} whether the merge changes files beyond its parents; null when git cannot read the merge
 */
function mergeChangesFiles(sha) {
  const parents = git(['rev-list', '--parents', '-n', '1', sha]).out.trim().split(/\s+/).slice(1);
  if (parents.length !== 2) return null;
  const merged = git(['merge-tree', '--write-tree', ...parents]);
  // merge-tree exits 1 on a conflict and with another status (an old git, an unreadable parent) on failure.
  if (merged.status === 1) return true;
  if (!merged.ok) return null;
  const tree = git(['rev-parse', `${sha}^{tree}`]);
  return tree.ok ? merged.out.split('\n')[0]?.trim() !== tree.out.trim() : null;
}

/**
 * The content check of one file under one kind: `[check, differences]` pairs, or null for a file type without a check.
 * A code file of the kind `rename` is judged apart (runReport).
 * @param {string} kind
 * @param {Change} change
 * @param {{ before: string, after: string, entries: readonly Entry[], scripts: readonly string[] }} texts
 * @returns {[string, string[]][] | null}
 */
function contentCheck(kind, change, { before, after, entries, scripts }) {
  const file = change.to;
  // R-id prefixes in state both or new-only: an id under either name is the same id (english-conversion-expand/AC-30).
  const prefixes = entries.filter((entry) => entry.kind === 'rid-prefix' && entry.state !== 'planned');
  if (kind === 'docs')
    return file.endsWith('.md')
      ? [
          ['B1', bucketCompare(before, after, prefixes)],
          ['B2', structureCompare(before, after)],
        ]
      : null;
  if (kind === 'comments' && !CODE.test(file)) {
    const differences = fileCommentCompare(before, after, { file, prefixes });
    return differences === null ? null : [['A4', differences]];
  }
  if (kind === 'strings') {
    const differences = stringsCompare(before, after, { file, prefixes, scripts });
    return differences === null ? null : [['A4', differences]];
  }
  if (!CODE.test(file) || kind === 'rename') return null;
  const references = kind === 'comments';
  return [['A4', tokenCompare(before, after, { file, testNames: kind === 'test-names', prefixes, references })]];
}

/** @param {Change} change @param {readonly Entry[]} entries */
function pureMappedRename(change, entries) {
  return (
    change.status.startsWith('R') &&
    entries.some((entry) => entry.kind === 'file' && entry.old === change.from && entry.new === change.to)
  );
}

/**
 * The changes of a `paths` run: the map says what moved, not the similarity that git sees. Null when git cannot read it.
 * @param {string} from @param {string} to @param {readonly Entry[]} entries
 * @returns {Change[] | null}
 */
function mappedChanges(from, to, entries) {
  const diff = git(['diff', '--raw', '--no-abbrev', '--no-renames', '-z', from, to]);
  if (!diff.ok) return null;
  const fields = diff.out.split('\u0000');
  const list = [];
  for (let i = 0; i < fields.length - 1; i += 2) {
    const [fromMode = '', toMode = '', oldId = '', newId = '', status = ''] = (fields[i] ?? '').slice(1).split(' ');
    list.push({ status, file: fields[i + 1] ?? '', fromMode, toMode, oldId, newId });
  }
  const added = new Map(list.filter((item) => item.status === 'A').map((item) => [item.file, item]));
  const next = new Map(entries.filter((entry) => entry.kind === 'file').map((entry) => [entry.old, entry.new]));
  /** @type {Change[]} */
  const moves = [];
  for (const item of list.filter((entry) => entry.status === 'D')) {
    const pair = added.get(next.get(item.file) ?? '');
    if (pair === undefined) continue;
    added.delete(pair.file);
    const status = item.oldId === pair.newId ? 'R100' : 'R';
    moves.push({ status, from: item.file, to: pair.file, modes: [item.fromMode, pair.toMode] });
  }
  const paired = new Set(moves.flatMap((move) => [move.from, move.to]));
  const rest = list.filter((item) => !paired.has(item.file));
  return [
    ...moves,
    ...rest.map(({ status, file, fromMode, toMode }) => {
      /** @type {[string, string]} */
      const modes = [fromMode, toMode];
      return { status, from: file, to: file, modes };
    }),
  ];
}

/** Every file of a commit. @param {string} ref */
function treeFiles(ref) {
  const tree = git(['ls-tree', '-r', '-z', '--name-only', ref]);
  if (!tree.ok) throw new Error(`cannot read the files of ${ref}`);
  return new Set(tree.out.split('\u0000').filter(Boolean));
}

/** Whether git holds other bytes than the text read from it: a binary file. @param {string} ref @param {string} text */
const binary = (ref, text) => Number(git(['cat-file', '-s', ref]).out) !== Buffer.byteLength(text);

/**
 * The lines of one file of a `paths` run.
 * @param {Run} run @param {Change} change @param {ReturnType<typeof pathsContext>} context
 * @returns {Promise<string[]>}
 */
async function pathsLines(run, change, context) {
  const at = `${run.short} ${change.to} paths:`;
  if (!pureMappedRename(change, run.entries) && !['M', 'T'].includes(change.status))
    return [`${at} not a pure mapped rename`];
  const [fromMode, toMode] = change.modes ?? ['', ''];
  const lines = fromMode === toMode ? [] : [`${at} the file mode changed`];
  const texts = textsOf(run, change);
  // A file that moves unchanged can still name another file from its new place.
  if (
    change.status !== 'R100' &&
    (binary(`${run.from}:${change.from}`, texts.before) || binary(`${run.to}:${change.to}`, texts.after))
  )
    return [...lines, `${at} a binary file changed`];
  const found = await pathsDifferences({ ...context, from: change.from, to: change.to }, texts);
  return [...lines, ...found.map((difference) => `${at} ${difference}`)];
}

/** @param {Run} run @param {readonly Change[]} changed @param {Report} report gets the lines and the notes */
async function pathsReport(run, changed, report) {
  const context = pathsContext(run.entries, treeFiles(run.from), treeFiles(run.to));
  for (const change of changed)
    report.lines.push(...fileLines(run, change, report.notes), ...(await pathsLines(run, change, context)));
}

/** The entries of the map at the merge-base of the tip with origin/main, or null without one. @param {string} tip */
function mergeBaseEntries(tip) {
  const base = git(['merge-base', 'refs/remotes/origin/main', tip]);
  if (!base.ok) return null;
  const text = git(['show', `${base.out.trim()}:${RENAME_MAP}`]);
  const map = text.ok ? parseRenameMap(text.out) : { error: 'missing' };
  return 'error' in map ? null : map.entries;
}

/** The old and the new text of a changed file of a run. @param {Run} run @param {Change} change */
const textsOf = ({ from, to }, change) => ({
  before: change.status.startsWith('A') ? '' : blob(from, change.from),
  after: change.status.startsWith('D') ? '' : blob(to, change.to),
});

/**
 * The output lines of one file of one run; A2 growth goes to `notes`, never to the lines. The A5 lines of a `rename`
 * run are not among them (renameLines).
 * @param {Run} run
 * @param {Change} change
 * @param {string[]} notes
 * @returns {string[]}
 */
function fileLines(run, change, notes) {
  const { short, kind, entries, scripts } = run;
  const { before, after } = textsOf(run, change);
  /** @type {string[]} */
  const lines = [];
  if (TEST.test(change.to) && !change.status.startsWith('A')) {
    lines.push(...testInventory(before, after, { file: change.to }).map((d) => `${short} ${change.to} A2: ${d}`));
    notes.push(
      ...testInventoryGrowth(before, after, { file: change.to }).map((d) => `${short} ${change.to} A2 note: ${d}`),
    );
  }
  // A test file renamed to a name the test runner no longer finds loses all its tests, whatever its content.
  else if (change.status.startsWith('R') && TEST.test(change.from))
    lines.push(`${short} ${change.to} A2: renamed out of test discovery (${change.from})`);
  if (kind === null || kind === 'none' || kind === 'paths') return lines;
  if (kind === 'rename' && CODE.test(change.to)) return lines;
  const checks = contentCheck(kind, change, { before, after, entries, scripts });
  if (checks === null) return [...lines, `${short} ${change.to} ${kind}: no check for this file type`];
  for (const [check, differences] of checks)
    lines.push(...differences.map((d) => `${short} ${change.to} ${check}: ${d}`));
  return lines;
}

/** The number of parents of a commit. @param {string} sha */
function parentCount(sha) {
  return git(['rev-list', '--parents', '-n', '1', sha]).out.trim().split(/\s+/).length - 1;
}

/**
 * The lines of one run of commits of one kind, judged as one change from the parent of its first commit to its last;
 * the lines carry the short SHA of the last commit.
 * @param {readonly string[]} shas
 * @param {{ kind: string | null, entries: readonly Entry[], scripts: readonly string[] }} context
 * @param {Report} report gets the lines, the notes and the analyses of renamed files
 */
async function runReport(shas, { kind, entries, scripts }, report) {
  const first = shas[0] ?? '';
  const to = shas.at(-1) ?? first;
  const run = { from: `${first}^`, to, short: to.slice(0, 7), kind, entries, scripts };
  const changed = kind === 'paths' ? mappedChanges(run.from, to, entries) : changes(run.from, to);
  if (changed === null) {
    report.lines.push(`check:invariance: cannot read the parent of ${first.slice(0, 7)}`);
    report.usage = true;
    return;
  }
  await (kind === 'paths' ? pathsReport : contentReport)(run, changed, report);
}

/**
 * The lines of a run of every kind but `paths`.
 * @param {Run} run @param {readonly Change[]} changed @param {Report} report
 */
async function contentReport(run, changed, report) {
  const { from, to, kind } = run;
  const moved = new Set(kind === 'rename' ? movedCode(changed) : []);
  const renamed = changed
    .filter((change) => kind === 'rename' && CODE.test(change.to) && !moved.has(change))
    .map((change) => {
      const { before, after } = textsOf(run, change);
      return analyzeRename(before, after, change.to);
    });
  // A comment may follow a name that any file of the run renames.
  const names = runOf(renamed);
  const root = git(['rev-parse', '--show-toplevel']).out.trim();
  const across = renamed.length === 0 ? null : proveAcross({ root, from, to }, renamed);
  for (const change of changed) {
    report.lines.push(...fileLines(run, change, report.notes));
    const analysis = renamed.find((item) => item.file === change.to);
    const differences = analysis === undefined ? [] : await judgeRename(analysis, names);
    differences.push(...(across?.differences.get(change.to) ?? []));
    if (moved.has(change)) differences.push('rename: a code file moves; that is kind paths');
    report.lines.push(...differences.map((d) => `${run.short} ${change.to} A5: ${d}`));
  }
  report.renamed.push(...renamed);
  report.outside.push(...(across?.outside ?? []));
  report.unknown.push(...(across?.unknown ?? []));
}

/**
 * The changes that move a code file: a rename, or an added one next to a deleted one (git sees no rename when too much
 * of a small file changed).
 * @param {readonly Change[]} changed
 */
function movedCode(changed) {
  const deletes = changed.some(({ status, from }) => status.startsWith('D') && CODE.test(from));
  return changed.filter(({ status, from, to }) =>
    status.startsWith('R') ? CODE.test(from) || CODE.test(to) : deletes && status.startsWith('A') && CODE.test(to),
  );
}

/**
 * A merge commit, a commit with an invalid trailer, or a commit with its kind (null without a trailer).
 * @param {string} sha
 * @returns {{ merge: true } | { error: string } | { kind: string | null }}
 */
function classify(sha) {
  if (parentCount(sha) > 1) return { merge: true };
  const kind = trailerKind(git(['log', '-1', '--format=%(trailers:only,unfold)', sha]).out);
  return kind !== null && typeof kind === 'object' ? kind : { kind };
}

/** Signed text changes with their original hunk locations. @param {string} base @param {string} tip @param {string} file */
function patchLines(base, tip, file) {
  const diff = git([
    '--literal-pathspecs',
    'diff',
    '--no-ext-diff',
    '--no-textconv',
    '--no-color',
    '--no-renames',
    '-U0',
    base,
    tip,
    '--',
    file,
  ]);
  if (!diff.ok) return null;
  let hunk = '';
  const lines = [];
  for (const line of diff.out.split('\n')) {
    if (line.startsWith('@@ ')) hunk = line.split(' @@')[0] + ' @@';
    else if (hunk && /^[+-]/.test(line)) lines.push({ line, hunk });
  }
  return lines;
}

/**
 * Compare against the same old base so work already absorbed by upstream still counts. Consume each signed
 * line once. A rewrite can be intentional, so report locations for review without changing the exit status.
 * @param {string} file
 * @param {{ base: string, before: string, tip: string }} refs
 */
function recoveryNotes(file, { base, before, tip }) {
  const old = patchLines(base, before, file);
  const current = patchLines(base, tip, file);
  if (!old || !current) return [`cannot check merge recovery for ${file}`];
  /** @type {Map<string, number>} */
  const remaining = new Map();
  for (const { line } of current) remaining.set(line, (remaining.get(line) ?? 0) + 1);
  /** @type {Map<string, { added: number, removed: number }>} */
  const missing = new Map();
  for (const { line, hunk } of old) {
    const count = remaining.get(line) ?? 0;
    if (count > 0) {
      remaining.set(line, count - 1);
      continue;
    }
    const loss = missing.get(hunk) ?? { added: 0, removed: 0 };
    if (line.startsWith('+')) loss.added++;
    else loss.removed++;
    missing.set(hunk, loss);
  }
  return Array.from(
    missing,
    ([hunk, loss]) =>
      `review merge recovery: ${file} at ${before.slice(0, 7)} ${hunk} missing ${loss.added} addition(s), ${loss.removed} deletion(s)`,
  );
}

/**
 * Lesson #1406: the conflict recipe takes whole files from main immediately before a clean merge.
 * Look past that temporary commit and allow all subsequent restoration commits up to the range tip.
 * @param {string} merge @param {string} tip
 */
function checkRecovery(merge, tip) {
  const take = `${merge}^1`;
  const upstream = `${merge}^2`;
  if (parentCount(take) !== 1) return [];
  const before = git(['rev-parse', `${take}^`]).out.trim();
  const base = git(['merge-base', before, upstream]).out.trim();
  const files = changes(before, take);
  if (!base || !files) return [`cannot check merge recovery at ${merge.slice(0, 7)}`];
  return files.flatMap(({ to }) => {
    const match = git(['--literal-pathspecs', 'diff', '--quiet', take, upstream, '--', to]);
    if (match.status === 1) return [];
    if (!match.ok) return [`cannot check merge recovery for ${to}`];
    return recoveryNotes(to, { base, before, tip });
  });
}

/** The lines of a merge commit, and whether git could not read it. @param {string} sha @param {string} tip @param {string[]} notes */
function mergeReport(sha, tip = sha, notes) {
  const short = sha.slice(0, 7);
  const evil = mergeChangesFiles(sha);
  if (evil === null) return { lines: [`check:invariance: cannot read the merge ${short}`], usage: true };
  if (!evil) notes.push(...checkRecovery(sha, tip));
  return { lines: evil ? [`${short}: merge commit changes files beyond its parents`] : [], usage: false };
}

/** Adds the lines and the usage flag of one part. @param {Report} report @param {{ lines: string[], usage: boolean }} part */
function addTo(report, part) {
  report.lines.push(...part.lines);
  report.usage ||= part.usage;
}

/**
 * Checks a range; returns the output lines, A2 and merge recovery notes (never red), the analyses of renamed files and
 * whether a usage error occurred.
 * @param {string} range
 * @param {{ requireTrailer: boolean, oneKind: boolean, entries: readonly Entry[], scripts?: readonly string[] }} options
 * @returns {Promise<Report>}
 */
export async function checkRange(range, { requireTrailer, oneKind, entries, scripts = [] }) {
  // First-parent only: the commits a merge brings in from the base are not this branch's work (AC-31).
  const list = git(['rev-list', '--first-parent', '--reverse', range]);
  /** @type {Report} */
  const report = { lines: [], notes: [], usage: false, renamed: [], outside: [], unknown: [] };
  if (!list.ok) return { ...report, lines: [`check:invariance: cannot read range ${range}`], usage: true };
  /** @type {string[]} */
  const kinds = [];
  /** @type {{ kind: string | null, shas: string[] } | null} */
  let run = null;
  const flush = async () => {
    if (run === null) return;
    const { kind, shas } = run;
    run = null;
    const mapped = kind === 'paths' ? mergeBaseEntries(shas.at(-1) ?? '') : entries;
    if (mapped === null)
      addTo(report, {
        lines: [`check:invariance: kind paths needs ${RENAME_MAP} at the merge-base with origin/main`],
        usage: true,
      });
    else await runReport(shas, { kind, entries: mapped, scripts }, report);
  };
  const commits = list.out.split('\n').filter(Boolean);
  const tip = commits.at(-1);
  for (const sha of commits) {
    const commit = classify(sha);
    if (!('kind' in commit)) {
      await flush();
      addTo(
        report,
        'merge' in commit
          ? mergeReport(sha, tip, report.notes)
          : { lines: [`${sha.slice(0, 7)}: ${commit.error}`], usage: true },
      );
      continue;
    }
    if (commit.kind === null && requireTrailer) report.lines.push(`${sha.slice(0, 7)}: missing Invariance trailer`);
    if (commit.kind !== null && commit.kind !== 'none' && !kinds.includes(commit.kind)) kinds.push(commit.kind);
    if (run !== null && run.kind === commit.kind) run.shas.push(sha);
    else {
      await flush();
      run = { kind: commit.kind, shas: [sha] };
    }
  }
  await flush();
  if (oneKind && kinds.length > 1) report.lines.push(`one invariance kind per PR: ${kinds.join(', ')}`);
  return report;
}

const OPTIONS = Object.freeze(['--require-trailer', '--one-kind', '--names']);

/** Checks the range, prints the report and sets the exit code. @param {string} range @param {readonly string[]} args */
async function printRange(range, args) {
  const map = readRenameMap(process.cwd());
  const { lines, notes, usage, renamed, outside, unknown } = await checkRange(range, {
    requireTrailer: args.includes('--require-trailer'),
    oneKind: args.includes('--one-kind'),
    entries: 'error' in map ? [] : map.entries,
    scripts: scriptNames(git(['rev-parse', '--show-toplevel']).out.trim() || process.cwd()),
  });
  if (args.includes('--names')) {
    for (const line of nameList(renamed, new Set(unknown))) console.info(line);
    for (const file of outside) console.info(`outside the typecheck: ${file}`);
  }
  for (const note of notes) console.info(note);
  for (const line of lines) console.error(line);
  if (usage) process.exitCode = 2;
  else if (lines.length > 0) process.exitCode = 1;
  else console.info('✓ check:invariance: every commit keeps what its Invariance trailer names');
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const unknown = args.find((arg) => arg.startsWith('-') && !OPTIONS.includes(arg));
  const positional = args.filter((arg) => !arg.startsWith('-'));
  const range = positional[0];
  if (unknown !== undefined) {
    // A typo such as `--require-trailers` must not drop the requirement silently (AC-32).
    console.error(`check:invariance: unknown option ${unknown}`);
    process.exitCode = 2;
  } else if (range === undefined || positional.length > 1 || !range.includes('..')) {
    console.error('usage: node scripts/kit/invariance.mjs <base>..<head> [--require-trailer] [--one-kind] [--names]');
    process.exitCode = 2;
  } else
    try {
      await printRange(range, args);
    } catch (error) {
      // A tree, tsconfig, Prettier config or file that cannot be read: never green.
      console.error(`check:invariance: ${error instanceof Error ? error.message : String(error)}`);
      process.exitCode = 2;
    }
}
