// The changes of a worktree that block evidence and approvals (spec reviewer-verdict/AC-17), shared by the SubagentStop
// hook and scripts/kit/pr-verify.mjs. Git is read with `gitText`, so stdout only: a warning on stderr is no change.
import { lstatSync } from 'node:fs';
import path from 'node:path';
import { gitText } from './authority-context.mjs';
import { gatesFrom } from './path-table.mjs';
import { isNullDevice, SANDBOX_EMPTY } from './sandbox-placeholders.mjs';

/** @param {string} path @param {readonly string[]} ignore */
function fallsUnderIgnore(path, ignore) {
  if (path.split('/').includes('..')) return false;
  return ignore.some((entry) => (entry.endsWith('/') ? path.startsWith(entry) : path === entry));
}

/**
 * The paths from `git status --porcelain` that block pr:verify: everything except untracked files under `ignore`
 * (ADR 0045 point 23). A tracked change, rename or path with `..` always blocks.
 * @param {string} statusPorcelain @param {readonly string[]} ignore
 * @returns {string[]}
 */
export function unknownWorktreeFiles(statusPorcelain, ignore) {
  return statusPorcelain
    .split('\n')
    .filter((line) => line !== '')
    .filter((line) => !(line.startsWith('?? ') && fallsUnderIgnore(line.slice(3), ignore)))
    .map((line) => line.slice(3));
}

/**
 * `worktreeIgnore` from .claude/gates.json on the trusted base (never from the worktree); an invalid shape gives [].
 * @param {string} root @param {string} base
 * @returns {string[]}
 */
export function worktreeIgnore(root, base) {
  try {
    /** @type {unknown} */
    const gates = gatesFrom(JSON.parse(gitText(root, ['show', `${base}:.claude/gates.json`]) ?? ''));
    const list = typeof gates === 'object' && gates !== null && 'worktreeIgnore' in gates ? gates.worktreeIgnore : null;
    return Array.isArray(list) && list.every((path) => typeof path === 'string') ? list.map(String) : [];
  } catch {
    return [];
  }
}

/**
 * An untracked status line for a sandbox placeholder (ADR 0084 point 2, ADR 0091 point 2): a path on `SANDBOX_EMPTY`
 * that is an empty regular file without an execute bit or a character device 1,3. An error is no placeholder (closed).
 * @param {string} root @param {string} line
 */
function isPlaceholderLine(root, line) {
  if (!line.startsWith('?? ') || !SANDBOX_EMPTY.includes(line.slice(3))) return false;
  try {
    const stat = lstatSync(path.join(root, line.slice(3)));
    return isNullDevice(stat) || (stat.isFile() && stat.size === 0 && (stat.mode & 0o7111) === 0);
  } catch {
    return false;
  }
}

/**
 * The paths that block, or `null` when git gives no status.
 * @param {{ root: string, base: string }} context `base` is the trusted base commit
 * @returns {string[] | null}
 */
export function worktreeChanges({ root, base }) {
  const status = gitText(root, ['status', '--porcelain', '--untracked-files=all', '--', '.', ':!node_modules']);
  if (status === null) return null;
  const lines = status.split('\n').filter((line) => line !== '' && !isPlaceholderLine(root, line));
  return unknownWorktreeFiles(lines.join('\n'), worktreeIgnore(root, base));
}
