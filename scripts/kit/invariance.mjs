// `pnpm check:invariance <base>..<head> [--require-trailer] [--one-kind]` (spec english-conversion-tools, deel C;
// ADR 0116, criteria A2, A4, A5, B1, B2, P2). Checks every commit of a range against its `Invariance:` trailer, so a
// mechanical conversion commit is proven to change nothing but what its kind allows:
//   strings → A4 with the text of literals free and their references kept (spec english-conversion-strings, part A);
//   comments → A4 (code, and `.sql`, `#`, `.css` and `.html` files: spec english-conversion-comments, part A); test-names → A4 with test names as comments; rename → A5; docs → B1 and B2; paths → only pure
//   renames (100 % similarity) of a `file` entry of .kit/rename-map.json; none → no content check.
// A2 runs on every run (below) that touches a test file, whatever the trailer; only a loss is red, growth is a note that
// never changes the exit code (AC-33, AC-34). A file type without a check under a kind with
// a content check is red (fail closed). Consecutive first-parent commits of one kind are judged as one change, a run,
// from the parent of the first to the last; a merge commit or a commit of another kind ends a run, and the trailer check
// stays per commit (spec english-conversion-strings, Check rule 4). A merge commit is clean when its tree is the tree
// `git merge-tree --write-tree` computes for its two parents (Check rule 5). Exit 0 green, 1 differences, 2 usage error.
// A range CLI, not a ratchet module.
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
import { scriptNames, stringsCompare } from './invariance-strings.mjs';
import { readRenameMap } from './rename-map.mjs';

export const KINDS = Object.freeze(['comments', 'rename', 'docs', 'test-names', 'strings', 'paths', 'none']);
const CODE = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const TEST = /\.(?:test|spec)\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;

/** @typedef {import('./rename-map.mjs').Entry} Entry */
/** @typedef {{ status: string, from: string, to: string }} Change */
/** @typedef {{ lines: string[], notes: string[], usage: boolean }} Report */
/** @typedef {{ sha: string, kind: string | null, merge: boolean }} Commit */
/** @typedef {{ from: string, to: string, short: string, kind: string | null, entries: readonly Entry[], scripts: readonly string[] }} Run */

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
 * A merge commit is checked only for what it adds itself, a conflict resolution or any other change that belongs in its
 * own commit with a trailer (AC-31). A merge of two parents is clean when its tree is the tree of
 * `git merge-tree --write-tree` of its parents, also when `git diff-tree --cc` prints a combined hunk for adjacent lines
 * (spec english-conversion-strings, Check rule 5, lesson #1183); a conflicting or different tree changes files. Without
 * `merge-tree --write-tree` (git before 2.38) and for an octopus merge the `--cc` patch decides: it drops every hunk
 * taken from one parent.
 * @param {string} sha
 * @returns {boolean | null} null when git cannot read the merge
 */
function mergeChangesFiles(sha) {
  const parents = git(['rev-list', '--parents', '-n', '1', sha]).out.trim().split(/\s+/).slice(1);
  if (parents.length === 2) {
    const computed = spawnSync('git', ['merge-tree', '--write-tree', ...parents], { encoding: 'utf8' });
    const tree = git(['rev-parse', `${sha}^{tree}`]).out.trim();
    if (computed.status === 0) return (computed.stdout.split('\n')[0] ?? '') !== tree;
    if (computed.status === 1) return true;
  }
  const diff = git(['diff-tree', '--cc', '-r', '--no-commit-id', '-p', sha]);
  return diff.ok ? diff.out.trim() !== '' : null;
}

/**
 * The content check of one file under one kind: `[check, differences]` pairs, or null for a file type without a check.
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
 * The output lines of one file of one run; A2 growth goes to `notes`, never to the lines.
 * @param {Run} run
 * @param {Change} change
 * @param {string[]} notes
 * @returns {string[]}
 */
function fileLines({ from, to, short, kind, entries, scripts }, change, notes) {
  const before = change.status.startsWith('A') ? '' : blob(from, change.from);
  const after = change.status.startsWith('D') ? '' : blob(to, change.to);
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
 * @param {string[]} notes
 * @returns {{ lines: string[], usage: boolean }}
 */
function runReport(shas, { kind, entries, scripts }, notes) {
  const first = shas[0] ?? '';
  const to = shas.at(-1) ?? first;
  const changed = changes(`${first}^`, to);
  if (changed === null)
    return { lines: [`check:invariance: cannot read the parent of ${first.slice(0, 7)}`], usage: true };
  const run = { from: `${first}^`, to, short: to.slice(0, 7), kind, entries, scripts };
  return { lines: changed.flatMap((change) => fileLines(run, change, notes)), usage: false };
}

/**
 * A merge commit, a commit with an invalid trailer, or a commit with its kind (null without a trailer).
 * @param {string} sha
 * @returns {{ merge: true } | { error: string } | { kind: string | null }}
 */
function classify(sha) {
  if (parentCount(sha) > 1) return { merge: true };
  const kind = trailerKind(git(['log', '-1', '--format=%B', sha]).out);
  return kind !== null && typeof kind === 'object' ? kind : { kind };
}

/** The lines of a merge commit, and whether git could not read it. @param {string} sha */
function mergeReport(sha) {
  const short = sha.slice(0, 7);
  const evil = mergeChangesFiles(sha);
  if (evil === null) return { lines: [`check:invariance: cannot read the merge ${short}`], usage: true };
  return { lines: evil ? [`${short}: merge commit changes files beyond its parents`] : [], usage: false };
}

/** Adds the lines and the usage flag of one part. @param {Report} report @param {{ lines: string[], usage: boolean }} part */
function addTo(report, part) {
  report.lines.push(...part.lines);
  report.usage ||= part.usage;
}

/**
 * Checks a range; returns the output lines, the A2 notes (never red) and whether a usage error occurred.
 * @param {string} range
 * @param {{ requireTrailer: boolean, oneKind: boolean, entries: readonly Entry[], scripts?: readonly string[] }} options
 * @returns {Report}
 */
export function checkRange(range, { requireTrailer, oneKind, entries, scripts = [] }) {
  // First-parent only: the commits a merge brings in from the base are not this branch's work (AC-31).
  const list = git(['rev-list', '--first-parent', '--reverse', range]);
  if (!list.ok) return { lines: [`check:invariance: cannot read range ${range}`], notes: [], usage: true };
  /** @type {Report} */
  const report = { lines: [], notes: [], usage: false };
  /** @type {string[]} */
  const kinds = [];
  /** @type {{ kind: string | null, shas: string[] } | null} */
  let run = null;
  const flush = () => {
    if (run === null) return;
    addTo(report, runReport(run.shas, { kind: run.kind, entries, scripts }, report.notes));
    run = null;
  };
  for (const sha of list.out.split('\n').filter(Boolean)) {
    const commit = classify(sha);
    if (!('kind' in commit)) {
      flush();
      addTo(
        report,
        'merge' in commit ? mergeReport(sha) : { lines: [`${sha.slice(0, 7)}: ${commit.error}`], usage: true },
      );
      continue;
    }
    if (commit.kind === null && requireTrailer) report.lines.push(`${sha.slice(0, 7)}: missing Invariance trailer`);
    if (commit.kind !== null && commit.kind !== 'none' && !kinds.includes(commit.kind)) kinds.push(commit.kind);
    if (run !== null && run.kind === commit.kind) run.shas.push(sha);
    else {
      flush();
      run = { kind: commit.kind, shas: [sha] };
    }
  }
  flush();
  if (oneKind && kinds.length > 1) report.lines.push(`one invariance kind per PR: ${kinds.join(', ')}`);
  return report;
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
      scripts: scriptNames(git(['rev-parse', '--show-toplevel']).out.trim() || process.cwd()),
    });
    for (const note of notes) console.info(note);
    for (const line of lines) console.error(line);
    if (usage) process.exitCode = 2;
    else if (lines.length > 0) process.exitCode = 1;
    else console.info('✓ check:invariance: every commit keeps what its Invariance trailer names');
  }
}
