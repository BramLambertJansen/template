// The git layer of the AC coverage (ADR 0104, spec gebouwd-zonder-nummer): the tree of the worktree, the tree at a
// commit and the coverage against the merge-base with origin/main. The derivation itself is pure and lives in
// rails/hooks/lib/ac-coverage.mjs.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { acCoverage, SPEC_FILE, TEST_FILE } from '../../rails/hooks/lib/ac-coverage.mjs';
import { baseOf, readGit } from './reading-budget.mjs';

/** @typedef {import('../../rails/hooks/lib/ac-coverage.mjs').Boom} Boom */
/** @typedef {import('../../rails/hooks/lib/ac-coverage.mjs').Coverage} Coverage */
/** A tree at a commit; `unreadable` when git could not read the tree or a requested object (AC-29). @typedef {Boom & { unreadable: boolean }} BaseTree */

// The ADR directories next to the spec directories, for the withdrawn form (AC-5).
const ADR_FILE = /^docs\/(?:template\/)?adr\/[^/]+\.md$/;
const MAX = 256 * 1024 * 1024;

/** @param {string} root @param {readonly string[]} args @param {string} [input] @returns {Buffer | null} */
function git(root, args, input) {
  const r = spawnSync('git', args, { cwd: root, input, maxBuffer: MAX });
  return r.status === 0 ? r.stdout : null;
}

/** @param {string} root @param {readonly string[]} args */
const paths = (root, args) => (git(root, args)?.toString('utf8') ?? '').split('\0').filter(Boolean);

/**
 * The worktree: `git ls-files` with the content from disk (like `trackedFiles` in check-docs); a tracked file that is
 * no longer on disk reads as null.
 * @param {string} root @returns {Boom}
 */
export function worktreeTree(root) {
  return {
    files: paths(root, ['ls-files', '-z']),
    read: (filePath) => {
      try {
        return readFileSync(path.join(root, filePath), 'utf8');
      } catch {
        return null;
      }
    },
  };
}

/** Whether the path counts for the coverage: test file, spec or ADR. @param {string} filePath */
const counts = (filePath) => TEST_FILE.test(filePath) || SPEC_FILE.test(filePath) || ADR_FILE.test(filePath);

const MAX_NAMED = 10;

/**
 * Untracked, not ignored files that would count for the coverage (lesson #966). `worktreeTree` reads only
 * `git ls-files`; without this notice the ratchet or `feiten specs` reports a false green or `partly` until after
 * `git add`.
 * One line or null; the outcome of the checks does not change.
 * @param {string} root @returns {string | null}
 */
export function untrackedMessage(root) {
  const fresh = paths(root, ['ls-files', '-z', '--others', '--exclude-standard']).filter(counts).sort();
  if (fresh.length === 0) return null;
  const rest = fresh.length > MAX_NAMED ? ` … and ${fresh.length - MAX_NAMED} more` : '';
  return `${fresh.length} file(s) untracked; they do not count for the AC coverage until git add: ${fresh.slice(0, MAX_NAMED).join(', ')}${rest}`;
}

const BATCH_HEADING = /^[0-9a-f]+ [a-z]+ \d+$/;

/**
 * Reads the output of `git cat-file --batch`: per object `<oid> <type> <grootte>\n<inhoud>\n`. A `<naam> missing`,
 * another header or a truncated output makes the tree unreadable: null, never a silently missing file (AC-29).
 * @param {Buffer} out @param {readonly string[]} names @returns {Map<string, string> | null}
 */
function readBatch(out, names) {
  /** @type {Map<string, string>} */
  const content = new Map();
  let position = 0;
  for (const name of names) {
    const end = out.indexOf(10, position);
    if (end === -1) return null;
    const heading = out.subarray(position, end).toString('utf8');
    if (!BATCH_HEADING.test(heading)) return null;
    const size = Number(heading.split(' ')[2]);
    position = end + 1;
    if (position + size > out.length) return null;
    content.set(name, out.subarray(position, position + size).toString('utf8'));
    position += size + 1;
  }
  return content;
}

/**
 * The content of the named files at `sha`, read in one `git cat-file --batch`; null when the call fails or one of them
 * is not there. A name with a line break does not fit the input: the caller leaves it out.
 * @param {string} root @param {string} sha @param {readonly string[]} names @returns {Map<string, string> | null}
 */
export function readAtCommit(root, sha, names) {
  if (names.length === 0) return new Map();
  const out = git(root, ['cat-file', '--batch'], names.map((name) => `${sha}:${name}\n`).join(''));
  return out === null ? null : readBatch(out, names);
}

/**
 * The tree at `sha`: `git ls-tree -r`, and the test files, specs and ADRs with their content in one
 * `git cat-file --batch`.
 * Does not throw: when `ls-tree` or `cat-file` fails, or a requested object is missing, `unreadable` is true (AC-29).
 * @param {string} root @param {string} sha @returns {BaseTree}
 */
export function treeAtBase(root, sha) {
  const list = git(root, ['ls-tree', '-r', '--name-only', '-z', sha]);
  const files = (list?.toString('utf8') ?? '').split('\0').filter(Boolean);
  // A path with a line break does not fit the batch input; such a path reads as null.
  const needed = files.filter((filePath) => counts(filePath) && !filePath.includes('\n'));
  const content = readAtCommit(root, sha, needed);
  return {
    files,
    read: (filePath) => content?.get(filePath) ?? null,
    unreadable: list === null || content === null,
  };
}

/**
 * `git diff -M --name-status -z <basis>` against the worktree: records `R<score>`, old path, new path; the rest has one
 * path.
 * @param {string} root @param {string} base @returns {Record<string, string>} new path to old path
 */
export function renames(root, base) {
  return readRenamed(root, base).renamed;
}

/** `renames` plus the reason when git could not tell (lesson #1171). @param {string} root @param {string} base */
function readRenamed(root, base) {
  const diff = readGit(root, ['diff', '-M', '--name-status', '-z', base]);
  const fields = (diff.out ?? '').split('\0');
  /** @type {Record<string, string>} */
  const renamed = {};
  for (let i = 0; i < fields.length;) {
    const status = fields[i] ?? '';
    if (status.startsWith('R') || status.startsWith('C')) {
      if (status.startsWith('R')) renamed[fields[i + 2] ?? ''] = fields[i + 1] ?? '';
      i += 3;
    } else i += 2;
  }
  return { renamed, error: diff.error };
}

/**
 * The coverage at the merge-base `sha` with origin/main and in the worktree, with the trees and the renames (spec: new
 * path to old path). Without a merge-base `sha` and `base` are null and `renamed` is empty (AC-26); with an unreadable
 * tree at the merge-base `trees.base.unreadable` is true (AC-29); `renameError` says why the renames are unknown.
 * @param {string} root
 * @returns {{ sha: string | null, base: Map<string, Coverage> | null, now: Map<string, Coverage>, renamed: Record<string, string>, renameError: string | null, trees: { base: BaseTree | null, now: Boom } }}
 */
export function coverageAgainstBase(root) {
  const currentTree = worktreeTree(root);
  const now = acCoverage(currentTree);
  const sha = baseOf(root);
  if (sha === null)
    return { sha, base: null, now, renamed: {}, renameError: null, trees: { base: null, now: currentTree } };
  const baseTree = treeAtBase(root, sha);
  const { renamed, error: renameError } = readRenamed(root, sha);
  return {
    sha,
    base: acCoverage(baseTree),
    now,
    renamed,
    renameError,
    trees: { base: baseTree, now: currentTree },
  };
}
