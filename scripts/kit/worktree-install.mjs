// Installs the dependencies in a linked worktree (ADR 0085, spec claude-sandbox-werkstraat AC-10):
// `pnpm install --frozen-lockfile` with store (`--store-dir`) and cache (`--cache-dir`) as flags and state (XDG_STATE_HOME)
// under os.tmpdir(), so that it succeeds inside the Claude Code sandbox without a global pnpm directory. Refuses in the main
// checkout, with a symlink as node_modules and with changes against HEAD in the managed files. In a cloud session
// (CLAUDE_CODE_REMOTE=true; ADR 0085 revised, spec cloud-werkmap-herstel) the same rules apply in the main checkout as in
// a worktree, and `--config.confirm-modules-purge=false` goes along so that pnpm replaces an existing node_modules without a
// TTY question. An existing node_modules directory (also empty or half) is simply completed:
// a frozen install is idempotent. The installation itself (base directory, environment, starting pnpm, notice) runs via
// pnpm-installeer.mjs in mode `werkmap` (spec pnpm-sandbox-installatie). Without dependencies, so that it runs on a bare Node
// (like toolchain.mjs).
import { lstatSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { installeer, omgevingZonder, pnpmInstallCommando } from './pnpm-installeer.mjs';

// Files that decide what pnpm installs and runs (lockfile, manifest, workspace, registry and hook configuration).
const BEHEERD = ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', '.npmrc', '.pnpmfile.cjs', '.pnpmfile.mjs'];

/**
 * @typedef {{ worktree: boolean, nodeModules: 'afwezig' | 'map' | 'symlink', gewijzigd: string[], cloud?: boolean }} InstallFeiten
 * @typedef {{ actie: 'installeren' } | { actie: 'weigeren', melding: string }} InstallBesluit
 */

/**
 * @param {string} reden
 * @returns {InstallBesluit}
 */
function weiger(reden) {
  return { actie: 'weigeren', melding: `✗ worktree-install geweigerd: ${reden}` };
}

/**
 * Pure core: may it install?
 * @param {InstallFeiten} feiten
 * @returns {InstallBesluit}
 */
export function worktreeInstallBesluit({ worktree, nodeModules, gewijzigd, cloud = false }) {
  if (!worktree && !cloud)
    return weiger('dit is de hoofdcheckout; die richt de eigenaar in met scripts/bootstrap.sh (docs/ENVIRONMENT.md)');
  if (nodeModules === 'symlink')
    return weiger('node_modules is een symlink; verwijder de symlink en draai het script opnieuw');
  if (gewijzigd.length > 0)
    return weiger(
      `${gewijzigd.join(', ')} wijkt af van HEAD (gewijzigd, verwijderd of untracked); commit of herstel dit eerst, of vraag de eigenaar, want er wordt alleen volgens de gecommitte bestanden geïnstalleerd`,
    );
  return { actie: 'installeren' };
}

/**
 * The pnpm command of mode `werkmap` with all writable directories under `tmp`; a pass-through to the pure core in
 * pnpm-installeer.mjs (spec pnpm-sandbox-installatie), which names the measurements behind each directory.
 * @param {string} tmp
 * @param {boolean} [cloud] cloud session
 */
export function worktreeInstallCommando(tmp, cloud = false) {
  return pnpmInstallCommando(tmp, { modus: 'werkmap', cloud });
}

/** @param {string} pad */
function lstatOfNull(pad) {
  try {
    return lstatSync(pad);
  } catch {
    return null;
  }
}

/**
 * Runs git without the caller's GIT_* variables (GIT_DIR, GIT_INDEX_FILE …): those can redirect the comparison with HEAD.
 * A non-zero status outside `toegestaan` is an error with a short notice, without a stack trace.
 * @param {string} root
 * @param {string[]} args
 * @param {number[]} [toegestaan] extra status codes that are no error
 * @returns {{ status: number, stdout: string }}
 */
function git(root, args, toegestaan = []) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', env: omgevingZonder(/^GIT_/i) });
  if (r.error !== undefined || r.status === null || (r.status !== 0 && !toegestaan.includes(r.status))) {
    const reden = (r.error?.message ?? r.stderr).trim().replace(/\s+/g, ' ');
    throw new Error(`git ${args[0] ?? ''} faalt: ${reden}`);
  }
  return { status: r.status, stdout: r.stdout.trim() };
}

/**
 * Content hash of a managed file in the worktree: null when it is missing, 'symlink' when it is a symlink (never equal
 * to a hash in HEAD).
 * @param {string} root
 * @param {string} naam
 * @returns {string | null}
 */
function werkmapHash(root, naam) {
  const stat = lstatOfNull(path.join(root, naam));
  if (stat === null) return null;
  if (stat.isSymbolicLink()) return 'symlink';
  return git(root, ['hash-object', '--', naam]).stdout;
}

/**
 * Hash of the file in a commit (`HEAD` or `MERGE_HEAD`): null when it is not in it (status 1 with -q).
 * @param {string} root
 * @param {string} ref
 * @param {string} naam
 * @returns {string | null}
 */
function refHash(root, ref, naam) {
  const r = git(root, ['rev-parse', '--verify', '-q', `${ref}:${naam}`], [1]);
  return r.status === 0 ? r.stdout : null;
}

/**
 * Whether a merge is in progress (`MERGE_HEAD` exists).
 * @param {string} root
 * @returns {boolean}
 */
function lopendeMerge(root) {
  return git(root, ['rev-parse', '--verify', '-q', 'MERGE_HEAD'], [1]).status === 0;
}

/**
 * Managed files that differ from HEAD in the worktree, by content: changed, deleted or untracked (also ignored,
 * pnpm reads them anyway). The index does not count, so `--assume-unchanged` and `--skip-worktree` hide nothing, and a
 * staged change that was reverted in the worktree does not count. In the cloud during a merge in progress a file
 * that equals `MERGE_HEAD` by content does not count as changed, also when it is untracked (spec cloud-werkmap-herstel AC-9).
 * @param {string} root
 * @param {boolean} cloud
 * @returns {string[]}
 */
function gewijzigdeBestanden(root, cloud) {
  // Also as a health check of the repository: fails on a broken index.
  const untracked = git(root, ['ls-files', '--others', '--', ...BEHEERD]).stdout.split('\n');
  const merge = cloud && lopendeMerge(root);
  return BEHEERD.filter((naam) => {
    const hash = werkmapHash(root, naam);
    if (merge && hash === refHash(root, 'MERGE_HEAD', naam)) return false;
    return untracked.includes(naam) || hash !== refHash(root, 'HEAD', naam);
  });
}

/**
 * The facts from the real file system and git. Outside a linked worktree (`.git` is not a file) and outside the
 * cloud git is not called: the refusal is then always the main-checkout refusal, whatever the git state. In the
 * cloud the managed files are also checked in the main checkout, and during a merge in progress a file that
 * equals `MERGE_HEAD` does not count as changed (spec cloud-werkmap-herstel AC-9); outside the cloud only HEAD.
 * @param {string} root
 * @param {boolean} [cloud] cloud session
 * @returns {InstallFeiten}
 */
export function worktreeInstallFeiten(root, cloud = false) {
  const nm = lstatOfNull(path.join(root, 'node_modules'));
  const nodeModules = nm === null ? 'afwezig' : nm.isSymbolicLink() ? 'symlink' : 'map';
  const worktree = lstatOfNull(path.join(root, '.git'))?.isFile() === true;
  return { worktree, nodeModules, gewijzigd: worktree || cloud ? gewijzigdeBestanden(root, cloud) : [] };
}

/** @returns {Promise<number>} */
async function uitvoeren() {
  // The check runs on the worktree root: in a subdirectory there is no `.git`, and then "hoofdcheckout" is a misleading notice.
  if (lstatOfNull(path.join(process.cwd(), '.git')) === null) {
    console.error('✗ worktree-install geweigerd: hier staat geen .git; draai het vanuit de worktree-root');
    return 1;
  }
  const cloud = process.env['CLAUDE_CODE_REMOTE'] === 'true';
  try {
    const besluit = worktreeInstallBesluit({ ...worktreeInstallFeiten(process.cwd(), cloud), cloud });
    if (besluit.actie === 'weigeren') {
      console.error(besluit.melding);
      return 1;
    }
    return await installeer({ modus: 'werkmap', cloud });
  } catch (fout) {
    console.error(`✗ worktree-install: ${fout instanceof Error ? fout.message : String(fout)}`);
    return 1;
  }
}

if (import.meta.main) process.exitCode = await uitvoeren();
