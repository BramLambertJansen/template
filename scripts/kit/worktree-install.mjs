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
import { install, envWithout, pnpmInstallCommand } from './pnpm-installeer.mjs';

// Files that decide what pnpm installs and runs (lockfile, manifest, workspace, registry and hook configuration).
const MANAGED = ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', '.npmrc', '.pnpmfile.cjs', '.pnpmfile.mjs'];

/**
 * @typedef {{ worktree: boolean, nodeModules: 'afwezig' | 'map' | 'symlink', changed: string[], cloud?: boolean }} InstallFacts
 * @typedef {{ action: 'installeren' } | { action: 'weigeren', message: string }} InstallDecision
 */

/**
 * @param {string} reason
 * @returns {InstallDecision}
 */
function refuse(reason) {
  return { action: 'weigeren', message: `✗ worktree-install refused: ${reason}` };
}

/**
 * Pure core: may it install?
 * @param {InstallFacts} facts
 * @returns {InstallDecision}
 */
export function worktreeInstallDecision({ worktree, nodeModules, changed, cloud = false }) {
  if (!worktree && !cloud)
    return refuse('this is the main checkout; the owner sets it up with scripts/bootstrap.sh (docs/ENVIRONMENT.md)');
  if (nodeModules === 'symlink')
    return refuse('node_modules is a symlink; remove the symlink and run the script again');
  if (changed.length > 0)
    return refuse(
      `${changed.join(', ')} differs from HEAD (changed, deleted or untracked); commit or restore this first, or ask the owner, because the installation follows only the committed files`,
    );
  return { action: 'installeren' };
}

/**
 * The pnpm command of mode `werkmap` with all writable directories under `tmp`; a pass-through to the pure core in
 * pnpm-installeer.mjs (spec pnpm-sandbox-installatie), which names the measurements behind each directory.
 * @param {string} tmp
 * @param {boolean} [cloud] cloud session
 */
export function worktreeInstallCommand(tmp, cloud = false) {
  return pnpmInstallCommand(tmp, { mode: 'werkmap', cloud });
}

/** @param {string} path */
function lstatOfNull(path) {
  try {
    return lstatSync(path);
  } catch {
    return null;
  }
}

/**
 * Runs git without the caller's GIT_* variables (GIT_DIR, GIT_INDEX_FILE …): those can redirect the comparison with HEAD.
 * A non-zero status outside `toegestaan` is an error with a short notice, without a stack trace.
 * @param {string} root
 * @param {string[]} args
 * @param {number[]} [permitted] extra status codes that are no error
 * @returns {{ status: number, stdout: string }}
 */
function git(root, args, permitted = []) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', env: envWithout(/^GIT_/i) });
  if (r.error !== undefined || r.status === null || (r.status !== 0 && !permitted.includes(r.status))) {
    const reason = (r.error?.message ?? r.stderr).trim().replace(/\s+/g, ' ');
    throw new Error(`git ${args[0] ?? ''} fails: ${reason}`);
  }
  return { status: r.status, stdout: r.stdout.trim() };
}

/**
 * Content hash of a managed file in the worktree: null when it is missing, 'symlink' when it is a symlink (never equal
 * to a hash in HEAD).
 * @param {string} root
 * @param {string} name
 * @returns {string | null}
 */
function worktreeHash(root, name) {
  const stat = lstatOfNull(path.join(root, name));
  if (stat === null) return null;
  if (stat.isSymbolicLink()) return 'symlink';
  return git(root, ['hash-object', '--', name]).stdout;
}

/**
 * Hash of the file in a commit (`HEAD` or `MERGE_HEAD`): null when it is not in it (status 1 with -q).
 * @param {string} root
 * @param {string} ref
 * @param {string} name
 * @returns {string | null}
 */
function refHash(root, ref, name) {
  const r = git(root, ['rev-parse', '--verify', '-q', `${ref}:${name}`], [1]);
  return r.status === 0 ? r.stdout : null;
}

/**
 * Whether a merge is in progress (`MERGE_HEAD` exists).
 * @param {string} root
 * @returns {boolean}
 */
function runningMerge(root) {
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
function changedFiles(root, cloud) {
  // Also as a health check of the repository: fails on a broken index.
  const untracked = git(root, ['ls-files', '--others', '--', ...MANAGED]).stdout.split('\n');
  const merge = cloud && runningMerge(root);
  return MANAGED.filter((name) => {
    const hash = worktreeHash(root, name);
    if (merge && hash === refHash(root, 'MERGE_HEAD', name)) return false;
    return untracked.includes(name) || hash !== refHash(root, 'HEAD', name);
  });
}

/**
 * The facts from the real file system and git. Outside a linked worktree (`.git` is not a file) and outside the
 * cloud git is not called: the refusal is then always the main-checkout refusal, whatever the git state. In the
 * cloud the managed files are also checked in the main checkout, and during a merge in progress a file that
 * equals `MERGE_HEAD` does not count as changed (spec cloud-werkmap-herstel AC-9); outside the cloud only HEAD.
 * @param {string} root
 * @param {boolean} [cloud] cloud session
 * @returns {InstallFacts}
 */
export function worktreeInstallFacts(root, cloud = false) {
  const nm = lstatOfNull(path.join(root, 'node_modules'));
  const nodeModules = nm === null ? 'afwezig' : nm.isSymbolicLink() ? 'symlink' : 'map';
  const worktree = lstatOfNull(path.join(root, '.git'))?.isFile() === true;
  return { worktree, nodeModules, changed: worktree || cloud ? changedFiles(root, cloud) : [] };
}

/** @returns {Promise<number>} */
async function execute() {
  // The check runs on the worktree root: in a subdirectory there is no `.git`, and then "hoofdcheckout" is a misleading notice.
  if (lstatOfNull(path.join(process.cwd(), '.git')) === null) {
    console.error('✗ worktree-install refused: there is no .git here; run it from the worktree root');
    return 1;
  }
  const cloud = process.env['CLAUDE_CODE_REMOTE'] === 'true';
  try {
    const decision = worktreeInstallDecision({ ...worktreeInstallFacts(process.cwd(), cloud), cloud });
    if (decision.action === 'weigeren') {
      console.error(decision.message);
      return 1;
    }
    return await install({ mode: 'werkmap', cloud });
  } catch (error) {
    console.error(`✗ worktree-install: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

if (import.meta.main) process.exitCode = await execute();
