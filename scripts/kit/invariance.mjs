// `pnpm check:invariance <base>..<head> [--require-trailer] [--one-kind]` (spec english-conversion-tools, deel C;
// ADR 0116, criteria A2, A4, A5, B1, B2, P2). Checks every commit of a range against its `Invariance:` trailer, so a
// mechanical conversion commit is proven to change nothing but what its kind allows:
//   comments → A4; test-names → A4 with test names as comments; rename → A5; docs → B1 and B2; paths → only pure
//   renames (100 % similarity) of a `file` entry of .kit/rename-map.json; none → no content check.
// A2 runs on every commit that touches a test file, whatever the trailer. A file type without a check under a kind with
// a content check is red (fail closed). Exit 0 green, 1 differences, 2 usage error. A range CLI, not a ratchet module.
import { spawnSync } from 'node:child_process';
import { bucketCompare, renameCompare, structureCompare, testInventory, tokenCompare } from './invariance-checks.mjs';
import { readRenameMap } from './rename-map.mjs';

export const KINDS = Object.freeze(['comments', 'rename', 'docs', 'test-names', 'paths', 'none']);
const CODE = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const TEST = /\.(?:test|spec)\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;

/** @typedef {import('./rename-map.mjs').Entry} Entry */
/** @typedef {{ status: string, from: string, to: string }} Change */
/** @typedef {{ lines: string[], usage: boolean }} Report */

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

/** @param {string} sha @returns {Change[]} */
function changes(sha) {
  return git(['diff', '-M', '--name-status', `${sha}^`, sha])
    .out.split('\n')
    .filter(Boolean)
    .map((line) => {
      const [status = '', from = '', to = from] = line.split('\t');
      return { status, from, to };
    });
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
  if (kind === 'docs')
    return file.endsWith('.md')
      ? [
          ['B1', bucketCompare(before, after)],
          ['B2', structureCompare(before, after)],
        ]
      : null;
  if (!CODE.test(file)) return null;
  if (kind === 'rename') return [['A5', renameCompare(before, after, { file, entries })]];
  return [['A4', tokenCompare(before, after, { file, testNames: kind === 'test-names' })]];
}

/** @param {Change} change @param {readonly Entry[]} entries */
function pureMappedRename(change, entries) {
  return (
    change.status === 'R100' &&
    entries.some((entry) => entry.kind === 'file' && entry.old === change.from && entry.new === change.to)
  );
}

/**
 * The output lines of one file of one commit.
 * @param {{ sha: string, short: string, kind: string | null, entries: readonly Entry[] }} commit
 * @param {Change} change
 * @returns {string[]}
 */
function fileLines({ sha, short, kind, entries }, change) {
  const before = change.status.startsWith('A') ? '' : blob(`${sha}^`, change.from);
  const after = change.status.startsWith('D') ? '' : blob(sha, change.to);
  /** @type {string[]} */
  const lines = [];
  if (TEST.test(change.to) && !change.status.startsWith('A'))
    lines.push(...testInventory(before, after, { file: change.to }).map((d) => `${short} ${change.to} A2: ${d}`));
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

/**
 * Checks a range; returns the output lines and whether a usage error occurred.
 * @param {string} range
 * @param {{ requireTrailer: boolean, oneKind: boolean, entries: readonly Entry[] }} options
 * @returns {Report}
 */
export function checkRange(range, { requireTrailer, oneKind, entries }) {
  const list = git(['rev-list', '--reverse', range]);
  if (!list.ok) return { lines: [`check:invariance: cannot read range ${range}`], usage: true };
  /** @type {string[]} */
  const lines = [];
  /** @type {string[]} */
  const kinds = [];
  let usage = false;
  for (const sha of list.out.split('\n').filter(Boolean)) {
    const short = sha.slice(0, 7);
    const kind = trailerKind(git(['log', '-1', '--format=%B', sha]).out);
    if (kind !== null && typeof kind === 'object') {
      lines.push(`${short}: ${kind.error}`);
      usage = true;
      continue;
    }
    if (kind === null && requireTrailer) lines.push(`${short}: missing Invariance trailer`);
    if (kind !== null && kind !== 'none' && !kinds.includes(kind)) kinds.push(kind);
    for (const change of changes(sha)) lines.push(...fileLines({ sha, short, kind, entries }, change));
  }
  if (oneKind && kinds.length > 1) lines.push(`one invariance kind per PR: ${kinds.join(', ')}`);
  return { lines, usage };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const range = args.find((arg) => !arg.startsWith('--'));
  if (range === undefined || !range.includes('..')) {
    console.error('usage: node scripts/kit/invariance.mjs <base>..<head> [--require-trailer] [--one-kind]');
    process.exitCode = 2;
  } else {
    const map = readRenameMap(process.cwd());
    const { lines, usage } = checkRange(range, {
      requireTrailer: args.includes('--require-trailer'),
      oneKind: args.includes('--one-kind'),
      entries: 'error' in map ? [] : map.entries,
    });
    for (const line of lines) console.error(line);
    if (usage) process.exitCode = 2;
    else if (lines.length > 0) process.exitCode = 1;
    else console.info('✓ check:invariance: every commit keeps what its Invariance trailer names');
  }
}
