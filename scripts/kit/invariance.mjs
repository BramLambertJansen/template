// `pnpm check:invariance <base>..<head> [--require-trailer] [--one-kind]` (spec english-conversion-tools, deel C;
// ADR 0116, criteria A2, A4, A5, B1, B2, P2). Checks every commit of a range against its `Invariance:` trailer, so a
// mechanical conversion commit is proven to change nothing but what its kind allows:
//   comments → A4 (code, and `.sql`, `#`, `.css` and `.html` files: spec english-conversion-comments, part A); test-names → A4 with test names as comments; rename → A5; docs → B1 and B2; paths → only pure
//   renames (100 % similarity) of a `file` entry of .kit/rename-map.json; none → no content check.
// A2 runs on every commit that touches a test file, whatever the trailer; only a loss is red, growth is a note that
// never changes the exit code (AC-33, AC-34). A file type without a check under a kind with
// a content check is red (fail closed). A merge is green only when it equals the clean merge of its parents (AC-31); a
// later commit of the same kind that exactly undoes a multiset slip is a fix forward, a note (AC-35,
// invariance-forward.mjs). Exit 0 green, 1 differences, 2 usage error. A range CLI, not a ratchet module.
import { spawnSync } from 'node:child_process';
import {
  bucketCompare,
  fileCommentCompare,
  renameCompare,
  structureCompare,
  testInventory,
  testInventoryGrowth,
  tokenCompare,
} from './invariance-checks.mjs';
import { forwardPairs } from './invariance-forward.mjs';
import { readRenameMap } from './rename-map.mjs';

export const KINDS = Object.freeze(['comments', 'rename', 'docs', 'test-names', 'paths', 'none']);
const CODE = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const TEST = /\.(?:test|spec)\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;

/** @typedef {import('./rename-map.mjs').Entry} Entry */
/** @typedef {{ status: string, from: string, to: string }} Change */
/** @typedef {{ lines: string[], notes: string[], usage: boolean }} Report */
/** @typedef {import('./invariance-forward.mjs').Hit} Hit */
/** @typedef {import('./invariance-forward.mjs').CommitHits} CommitHits */

/** @param {readonly string[]} args */
function git(args) {
  const r = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return { ok: r.status === 0, status: r.status, out: r.stdout ?? '' };
}

/** The file at a commit, or '' when it does not exist there. @param {string} sha @param {string} file */
function blob(sha, file) {
  const r = git(['show', `${sha}:${file}`]);
  return r.ok ? r.out : '';
}

/**
 * The kind of a commit: `null` without a trailer, `{ error }` for a trailer that is not one known kind.
 * @param {string} message
 * @returns {string | null | { error: string }}
 */
export function trailerKind(message) {
  const trailers = [...message.matchAll(/^Invariance:\s*(.*)$/gm)].map((match) => match[1] ?? '');
  if (trailers.length === 0) return null;
  if (trailers.length > 1) return { error: 'one invariance kind per commit' };
  const kind = (trailers[0] ?? '').split(':')[0]?.trim() ?? '';
  if (/[,\s]/.test(kind)) return { error: 'one invariance kind per commit' };
  return KINDS.includes(kind) ? kind : { error: `unknown invariance kind "${kind}"` };
}

/**
 * The changed files of a commit against its parent, read with `-z` so a non-ASCII path stays unquoted; null when the
 * parent cannot be read (a root commit or a shallow boundary).
 * @param {string} sha
 * @returns {Change[] | null}
 */
function changes(sha) {
  const diff = git(['diff', '-M', '-z', '--name-status', `${sha}^`, sha]);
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
 * A merge commit may only combine its parents (AC-31): it is green exactly when git merges its two parents without a
 * conflict and its tree equals that clean merge. A conflict resolution, also one that takes one side of a file whole
 * (its `--cc` patch is empty), belongs in its own commit with a trailer. Adjacent changes that git merges cleanly are
 * green, although `--cc` prints a combined hunk for them (lesson #1183).
 * @param {string} sha
 * @param {readonly string[]} parents
 * @returns {boolean | null} whether the merge changes files beyond its parents; null when git cannot read the merge
 */
function mergeChangesFiles(sha, parents) {
  if (parents.length !== 2) return null;
  const merged = git(['merge-tree', '--write-tree', ...parents]);
  // merge-tree exits 1 on a conflict and with another status (a git before 2.38, an unreadable parent) on failure.
  if (merged.status === 1) return true;
  if (!merged.ok) return null;
  const tree = git(['rev-parse', `${sha}^{tree}`]);
  return tree.ok ? merged.out.split('\n')[0]?.trim() !== tree.out.trim() : null;
}

/** The files a commit changes against its first parent, merges included. @param {string} sha */
function touchedFiles(sha) {
  return git(['diff', '--name-only', '-z', `${sha}^1`, sha])
    .out.split('\u0000')
    .filter(Boolean);
}

/**
 * The content check of one file under one kind: `[check, differences]` pairs, or null for a file type without a check.
 * @param {string} kind
 * @param {Change} change
 * @param {{ before: string, after: string, entries: readonly Entry[] }} texts
 * @returns {[string, string[]][] | null}
 */
function contentCheck(kind, change, { before, after, entries }) {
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
  if (!CODE.test(file)) return null;
  if (kind === 'rename') return [['A5', renameCompare(before, after, { file, entries })]];
  const references = kind === 'comments';
  return [['A4', tokenCompare(before, after, { file, testNames: kind === 'test-names', prefixes, references })]];
}

/** @param {Change} change @param {readonly Entry[]} entries */
function pureMappedRename(change, entries) {
  return (
    change.status === 'R100' &&
    entries.some((entry) => entry.kind === 'file' && entry.old === change.from && entry.new === change.to)
  );
}

/**
 * The hits of one file of one commit, each `{ check, text }` printed as `<sha> <file> <check>: <text>`; A2 growth goes
 * to `notes`, never to the hits.
 * @param {{ sha: string, short: string, kind: string | null, entries: readonly Entry[] }} commit
 * @param {Change} change
 * @param {string[]} notes
 * @returns {Hit[]}
 */
function fileHits({ sha, short, kind, entries }, change, notes) {
  const before = change.status.startsWith('A') ? '' : blob(`${sha}^`, change.from);
  const after = change.status.startsWith('D') ? '' : blob(sha, change.to);
  /** @type {Hit[]} */
  const hits = [];
  if (TEST.test(change.to) && !change.status.startsWith('A')) {
    hits.push(...testInventory(before, after, { file: change.to }).map((text) => ({ check: 'A2', text })));
    notes.push(
      ...testInventoryGrowth(before, after, { file: change.to }).map((d) => `${short} ${change.to} A2 note: ${d}`),
    );
  }
  // A test file renamed to a name the test runner no longer finds loses all its tests, whatever its content.
  else if (change.status.startsWith('R') && TEST.test(change.from))
    hits.push({ check: 'A2', text: `renamed out of test discovery (${change.from})` });
  if (kind === null || kind === 'none') return hits;
  if (kind === 'paths') {
    if (!pureMappedRename(change, entries)) hits.push({ check: 'paths', text: 'not a pure mapped rename' });
    return hits;
  }
  const checks = contentCheck(kind, change, { before, after, entries });
  if (checks === null) return [...hits, { check: kind, text: 'no check for this file type' }];
  for (const [check, differences] of checks) hits.push(...differences.map((text) => ({ check, text })));
  return hits;
}

/** The parents of a commit. @param {string} sha */
function parentsOf(sha) {
  return git(['rev-list', '--parents', '-n', '1', sha]).out.trim().split(/\s+/).slice(1);
}

/**
 * Whether the check of `kind` on `file` before X against the file after Y is green (AC-35).
 * @param {readonly Entry[]} entries
 */
function combinedGreen(entries) {
  return (/** @type {string} */ kind, /** @type {string} */ file, /** @type {[string, string]} */ [x, y]) => {
    const change = { status: 'M', from: file, to: file };
    const checks = contentCheck(kind, change, { before: blob(`${x}^`, file), after: blob(y, file), entries });
    return checks !== null && checks.every(([, differences]) => differences.length === 0);
  };
}

/**
 * The report of one commit: its commit-level lines, its hits per file, the files it touches against its first parent,
 * whether it is a usage error, and its kind (null without a trailer or for a merge). A2 notes go to `notes`.
 * @param {string} sha
 * @param {{ requireTrailer: boolean, entries: readonly Entry[] }} options
 * @param {string[]} notes
 * @returns {CommitHits & { lines: string[], usage: boolean }}
 */
function commitReport(sha, { requireTrailer, entries }, notes) {
  const short = sha.slice(0, 7);
  // A commit with a usage error still counts as touching its files, so no fix-forward pair is made across it.
  const base = { sha, short, kind: null, files: [], touched: touchedFiles(sha) };
  const parents = parentsOf(sha);
  if (parents.length > 1) {
    const evil = mergeChangesFiles(sha, parents);
    if (evil === null) return { ...base, lines: [`check:invariance: cannot read the merge ${short}`], usage: true };
    const lines = evil ? [`${short}: merge commit changes files beyond its parents`] : [];
    return { ...base, lines, usage: false };
  }
  const kind = trailerKind(git(['log', '-1', '--format=%B', sha]).out);
  if (kind !== null && typeof kind === 'object') return { ...base, lines: [`${short}: ${kind.error}`], usage: true };
  const changed = changes(sha);
  if (changed === null)
    return { ...base, kind, lines: [`check:invariance: cannot read the parent of ${short}`], usage: true };
  const lines = kind === null && requireTrailer ? [`${short}: missing Invariance trailer`] : [];
  const files = changed.map((change) => ({
    file: change.to,
    status: change.status,
    from: change.from,
    hits: fileHits({ sha, short, kind, entries }, change, notes),
  }));
  const touched = changed.flatMap((change) => (change.from === change.to ? [change.to] : [change.from, change.to]));
  return { sha, short, kind, files, touched, lines, usage: false };
}

/**
 * The output lines of the reports, without the hits of a fix-forward pair (AC-35).
 * @param {readonly (CommitHits & { lines: string[] })[]} reports
 * @param {Set<string>} cancelled `<sha> <file>` keys
 */
function outputLines(reports, cancelled) {
  return reports.flatMap((report) => [
    ...report.lines,
    ...report.files.flatMap(({ file, hits }) =>
      cancelled.has(`${report.sha} ${file}`)
        ? []
        : hits.map(({ check, text }) => `${report.short} ${file} ${check}: ${text}`),
    ),
  ]);
}

/**
 * Checks a range; returns the output lines, the notes (A2 growth and fix forward, never red) and whether a usage error
 * occurred.
 * @param {string} range
 * @param {{ requireTrailer: boolean, oneKind: boolean, entries: readonly Entry[] }} options
 * @returns {Report}
 */
export function checkRange(range, { requireTrailer, oneKind, entries }) {
  // First-parent only: the commits a merge brings in from the base are not this branch's work (AC-31).
  const list = git(['rev-list', '--first-parent', '--reverse', range]);
  if (!list.ok) return { lines: [`check:invariance: cannot read range ${range}`], notes: [], usage: true };
  /** @type {string[]} */
  const notes = [];
  const reports = list.out
    .split('\n')
    .filter(Boolean)
    .map((sha) => commitReport(sha, { requireTrailer, entries }, notes));
  const forward = forwardPairs(reports, combinedGreen(entries));
  const lines = outputLines(reports, forward.cancelled);
  /** @type {string[]} */
  const kinds = [];
  for (const { kind } of reports) if (kind !== null && kind !== 'none' && !kinds.includes(kind)) kinds.push(kind);
  if (oneKind && kinds.length > 1) lines.push(`one invariance kind per PR: ${kinds.join(', ')}`);
  return { lines, notes: [...notes, ...forward.notes], usage: reports.some((report) => report.usage) };
}

const OPTIONS = Object.freeze(['--require-trailer', '--one-kind']);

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
    console.error('usage: node scripts/kit/invariance.mjs <base>..<head> [--require-trailer] [--one-kind]');
    process.exitCode = 2;
  } else {
    const map = readRenameMap(process.cwd());
    const { lines, notes, usage } = checkRange(range, {
      requireTrailer: args.includes('--require-trailer'),
      oneKind: args.includes('--one-kind'),
      entries: 'error' in map ? [] : map.entries,
    });
    for (const note of notes) console.info(note);
    for (const line of lines) console.error(line);
    if (usage) process.exitCode = 2;
    else if (lines.length > 0) process.exitCode = 1;
    else console.info('✓ check:invariance: every commit keeps what its Invariance trailer names');
  }
}
