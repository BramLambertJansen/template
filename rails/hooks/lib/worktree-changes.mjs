// The changes of a worktree that block evidence and approvals (spec reviewer-verdict/AC-17), shared by the SubagentStop
// hook and scripts/kit/pr-verify.mjs. Git is read with `gitText`, so stdout only: a warning on stderr is no change.
import { lstatSync } from 'node:fs';
import path from 'node:path';
import { gitText } from './authority-context.mjs';
import { nederlandseGates } from './padtabel.mjs';
import { isNulApparaat, SANDBOX_LEEG } from './sandbox-plaatshouders.mjs';

/** @param {string} pad @param {readonly string[]} negeer */
function valtOnderNegeer(pad, negeer) {
  if (pad.split('/').includes('..')) return false;
  return negeer.some((entry) => (entry.endsWith('/') ? pad.startsWith(entry) : pad === entry));
}

/**
 * The paths from `git status --porcelain` that block pr:verify: everything except untracked files under `negeer`
 * (ADR 0045 point 23). A tracked change, rename or path with `..` always blocks.
 * @param {string} statusPorcelain @param {readonly string[]} negeer
 * @returns {string[]}
 */
export function onbekendeWerkmapBestanden(statusPorcelain, negeer) {
  return statusPorcelain
    .split('\n')
    .filter((regel) => regel !== '')
    .filter((regel) => !(regel.startsWith('?? ') && valtOnderNegeer(regel.slice(3), negeer)))
    .map((regel) => regel.slice(3));
}

/**
 * `werkmapNegeer` from .claude/gates.json on the trusted base (never from the worktree); an invalid shape gives [].
 * @param {string} root @param {string} base
 * @returns {string[]}
 */
export function werkmapNegeer(root, base) {
  try {
    /** @type {unknown} */
    const gates = nederlandseGates(JSON.parse(gitText(root, ['show', `${base}:.claude/gates.json`]) ?? ''));
    const lijst = typeof gates === 'object' && gates !== null && 'werkmapNegeer' in gates ? gates.werkmapNegeer : null;
    return Array.isArray(lijst) && lijst.every((pad) => typeof pad === 'string') ? lijst.map(String) : [];
  } catch {
    return [];
  }
}

/**
 * An untracked status line for a sandbox placeholder (ADR 0084 point 2, ADR 0091 point 2): a path on `SANDBOX_LEEG`
 * that is an empty regular file without an execute bit or a character device 1,3. An error is no placeholder (closed).
 * @param {string} root @param {string} regel
 */
function isPlaatshouderRegel(root, regel) {
  if (!regel.startsWith('?? ') || !SANDBOX_LEEG.includes(regel.slice(3))) return false;
  try {
    const stat = lstatSync(path.join(root, regel.slice(3)));
    return isNulApparaat(stat) || (stat.isFile() && stat.size === 0 && (stat.mode & 0o7111) === 0);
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
  const regels = status.split('\n').filter((regel) => regel !== '' && !isPlaatshouderRegel(root, regel));
  return onbekendeWerkmapBestanden(regels.join('\n'), werkmapNegeer(root, base));
}
