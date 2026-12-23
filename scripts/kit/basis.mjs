// One comparison base for the gates (spec gate-basis): the merge-base with origin/main, or on main the first parent of
// HEAD, so a commit on main is checked afterwards against its parent instead of HEAD against HEAD (lesson #809).
// "On main" is: HEAD is already in the base and worktree and index do not differ from HEAD for tracked files; with
// tracked changes (a fresh branch on which nothing is committed yet) HEAD is the base; a git error in that check is
// red, not dirty (AC-10). Without a readable base the
// function returns a `fout` with the hint `git fetch origin main`: every gate is then red, the same locally and in CI. A
// first commit without a parent (a new app) has nothing to compare and is green; a shallow clone without a readable
// parent is not. Used by ac-toets, leesbudget (shrink, AC coverage, check-docs), onderdrukkingen, check-roadmap
// and check-migrations; none of those files calls `git merge-base` itself (gate-basis/AC-7).
import { spawnSync } from 'node:child_process';

export const BASE = 'refs/remotes/origin/main';

/** @typedef {{ basis: string | null, opMain: boolean, fout: string | null }} Vergelijkingsbasis */

/**
 * @param {string} root @param {readonly string[]} args
 * @returns {{ ok: boolean, uit: string, status: number | null, err: string }}
 */
function git(root, args) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  // A spawn error (ENOENT, ENOBUFS) leaves status null and stderr empty: name it as well.
  const err = [r.error?.message, (r.stderr ?? '').trim()].filter(Boolean).join('; ');
  return { ok: r.status === 0, uit: (r.stdout ?? '').trim(), status: r.status, err };
}

/**
 * A git read whose failure the caller must report (lesson #1171): `fout` names the call and what git said, otherwise
 * `uit` is the untrimmed output.
 * @param {string} root @param {readonly string[]} args
 * @returns {{ uit: string, fout: null } | { uit: null, fout: string }}
 */
export function leesGit(root, args) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status === 0) return { uit: r.stdout, fout: null };
  const err = [r.error?.message, (r.stderr ?? '').trim()].filter(Boolean).join('; ');
  return { uit: null, fout: `git ${args.join(' ')} failed with status ${r.status}: ${err}` };
}

/**
 * A file at `ref`: `tekst` null when it is not in that tree; `fout` set when git could not tell or could not read it.
 * @param {string} root @param {string} ref @param {string} file
 * @returns {{ tekst: string | null, fout: string | null }}
 */
export function bestandOpBasis(root, ref, file) {
  const lijst = leesGit(root, ['ls-tree', '--name-only', ref, '--', file]);
  if (lijst.fout !== null || lijst.uit === '') return { tekst: null, fout: lijst.fout };
  const inhoud = leesGit(root, ['show', `${ref}:${file}`]);
  return { tekst: inhoud.uit, fout: inhoud.fout };
}

/** The short name of a ref (`refs/remotes/origin/main` → `origin/main`). @param {string} base */
export const korteNaam = (base) => base.replace(/^refs\/remotes\//, '');

/** @param {string} base */
export function geenBasisTekst(base = BASE) {
  return `no base: ${korteNaam(base)} is missing or has no merge-base with HEAD; fetch it with git fetch origin main (in CI: fetch-depth: 0)`;
}

export const ONDIEP =
  'no base: the clone is shallow and HEAD^1 is missing; fetch the history with git fetch --unshallow origin (in CI: fetch-depth: 0)';

/** @param {number | null} status @param {string} err */
export const diffFoutTekst = (status, err) => `no base: git diff --quiet HEAD failed with status ${status}: ${err}`;

/**
 * The base against which a gate compares the worktree (table in spec gate-basis, Ontwerp).
 * @param {string} root
 * @param {string} [base]
 * @returns {Vergelijkingsbasis}
 */
export function vergelijkingsbasis(root, base = BASE) {
  const mergeBase = git(root, ['merge-base', base, 'HEAD']);
  if (!mergeBase.ok || mergeBase.uit === '') return { basis: null, opMain: false, fout: geenBasisTekst(base) };
  const head = git(root, ['rev-parse', 'HEAD']).uit;
  if (mergeBase.uit !== head) return { basis: mergeBase.uit, opMain: false, fout: null };
  // HEAD is already in the base. With tracked changes (status 1) this is local work on a fresh branch: compare with
  // HEAD. Any other non-zero status (or null) is a git error, never a dirty worktree (gate-basis/AC-10).
  const diff = git(root, ['diff', '--quiet', 'HEAD', '--']);
  if (diff.status === 1) return { basis: head, opMain: false, fout: null };
  if (diff.status !== 0) return { basis: null, opMain: false, fout: diffFoutTekst(diff.status, diff.err) };
  const ouder = git(root, ['rev-parse', '--verify', '--quiet', 'HEAD^1^{commit}']);
  if (ouder.ok && ouder.uit !== '') return { basis: ouder.uit, opMain: true, fout: null };
  // No readable parent. The raw commit object says whether there is one: in a shallow clone the `parent` line is there,
  // but the commit is missing (red); a first commit has none (nothing to compare, green).
  const heeftOuder = /^parent /m.test(git(root, ['cat-file', 'commit', 'HEAD']).uit);
  return { basis: null, opMain: true, fout: heeftOuder ? ONDIEP : null };
}
