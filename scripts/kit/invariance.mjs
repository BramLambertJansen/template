// `pnpm check:invariance <base>..<head> [--require-trailer] [--one-kind]` (spec english-conversion-tools, deel C;
// ADR 0116, criteria A2, A4, A5, B1, B2, P2). Checks every commit of a range against its `Invariance:` trailer, so a
// mechanical conversion commit is proven to change nothing but what its kind allows:
//   comments → A4 (code, and `.sql`, `#`, `.css` and `.html` files: spec english-conversion-comments, part A); test-names → A4 with test names as comments; rename → A5; docs → B1 and B2; paths → only pure
//   renames (100 % similarity) of a `file` entry of .kit/rename-map.json; none → no content check.
// A2 runs on every commit that touches a test file, whatever the trailer; only a loss is red, growth is a note that
// never changes the exit code (AC-33, AC-34). A file type without a check under a kind with
// a content check is red (fail closed). Exit 0 green, 1 differences, 2 usage error. A range CLI, not a ratchet module.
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
import { readRenameMap } from './rename-map.mjs';

export const KINDS = Object.freeze(['comments', 'rename', 'docs', 'test-names', 'paths', 'none']);
const CODE = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const TEST = /\.(?:test|spec)\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;

/** @typedef {import('./rename-map.mjs').Entry} Entry */
/** @typedef {{ status: string, from: string, to: string }} Change */
/** @typedef {{ lines: string[], notes: string[], usage: boolean }} Report */

/** @param {readonly string[]} args */
function git(args) {
  const r = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return { ok: r.status === 0, out: r.stdout ?? '' };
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
 * A merge commit is checked only for what it adds itself: a hunk that matches no parent, which is a conflict
 * resolution that belongs in its own commit with a trailer (AC-31). The `--cc` patch drops every hunk taken from one
 * parent, so a clean merge of a file both sides changed prints nothing; `--name-only` would list that file anyway.
 * @param {string} sha
 * @returns {boolean | null} null when git cannot read the merge
 */
function mergeChangesFiles(sha) {
  const diff = git(['diff-tree', '--cc', '-r', '--no-commit-id', '-p', sha]);
  return diff.ok ? diff.out.trim() !== '' : null;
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
 * The output lines of one file of one commit; A2 growth goes to `notes`, never to the lines.
 * @param {{ sha: string, short: string, kind: string | null, entries: readonly Entry[] }} commit
 * @param {Change} change
 * @param {string[]} notes
 * @returns {string[]}
 */
function fileLines({ sha, short, kind, entries }, change, notes) {
  const before = change.status.startsWith('A') ? '' : blob(`${sha}^`, change.from);
  const after = change.status.startsWith('D') ? '' : blob(sha, change.to);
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
  if (kind === null || kind === 'none') return lines;
  if (kind === 'paths') {
    if (!pureMappedRename(change, entries)) lines.push(`${short} ${change.to} paths: not a pure mapped rename`);
    return lines;
  }
  const checks = contentCheck(kind, change, { before, after, entries });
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
 * The output of one commit: its lines, whether it is a usage error, and its kind (null without a trailer or for a merge).
 * A2 notes go to `notes`.
 * @param {string} sha
 * @param {{ requireTrailer: boolean, entries: readonly Entry[] }} options
 * @param {string[]} notes
 * @returns {{ lines: string[], usage: boolean, kind: string | null }}
 */
function commitReport(sha, { requireTrailer, entries }, notes) {
  const short = sha.slice(0, 7);
  if (parentCount(sha) > 1) {
    const evil = mergeChangesFiles(sha);
    if (evil === null) return { lines: [`check:invariance: cannot read the merge ${short}`], usage: true, kind: null };
    return { lines: evil ? [`${short}: merge commit changes files beyond its parents`] : [], usage: false, kind: null };
  }
  const kind = trailerKind(git(['log', '-1', '--format=%B', sha]).out);
  if (kind !== null && typeof kind === 'object') return { lines: [`${short}: ${kind.error}`], usage: true, kind: null };
  const changed = changes(sha);
  if (changed === null) return { lines: [`check:invariance: cannot read the parent of ${short}`], usage: true, kind };
  const lines = kind === null && requireTrailer ? [`${short}: missing Invariance trailer`] : [];
  for (const change of changed) lines.push(...fileLines({ sha, short, kind, entries }, change, notes));
  return { lines, usage: false, kind };
}

/**
 * Checks a range; returns the output lines, the A2 notes (never red) and whether a usage error occurred.
 * @param {string} range
 * @param {{ requireTrailer: boolean, oneKind: boolean, entries: readonly Entry[] }} options
 * @returns {Report}
 */
export function checkRange(range, { requireTrailer, oneKind, entries }) {
  // First-parent only: the commits a merge brings in from the base are not this branch's work (AC-31).
  const list = git(['rev-list', '--first-parent', '--reverse', range]);
  if (!list.ok) return { lines: [`check:invariance: cannot read range ${range}`], notes: [], usage: true };
  /** @type {string[]} */
  const lines = [];
  /** @type {string[]} */
  const notes = [];
  /** @type {string[]} */
  const kinds = [];
  let usage = false;
  for (const sha of list.out.split('\n').filter(Boolean)) {
    const report = commitReport(sha, { requireTrailer, entries }, notes);
    lines.push(...report.lines);
    usage ||= report.usage;
    if (report.kind !== null && report.kind !== 'none' && !kinds.includes(report.kind)) kinds.push(report.kind);
  }
  if (oneKind && kinds.length > 1) lines.push(`one invariance kind per PR: ${kinds.join(', ')}`);
  return { lines, notes, usage };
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
