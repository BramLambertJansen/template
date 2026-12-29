// Preflight of the toolchain (docs/ENVIRONMENT.md): before a script loads modules with dependencies, one readable line
// instead of a stack trace when Node is not the version from mise.toml or node_modules is missing or incomplete (fresh cloud session without setup, interrupted install).
// Without dependencies, so that it also runs on a bare Node.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

/**
 * Same major and at least the version from mise.toml; that falls within `engines` in package.json (`>=26.11 <27`).
 * @param {string} node
 * @param {string} expected
 */
function fitting(node, expected) {
  const parts = (/** @type {string} */ version) => version.replace(/^v/, '').split('.').map(Number);
  const [major = 0, ...rest] = parts(node);
  const [wantMajor = 0, ...wantRest] = parts(expected);
  if (major !== wantMajor) return false;
  for (const [i, want] of wantRest.entries()) {
    const have = rest[i] ?? 0;
    if (have !== want) return have > want;
  }
  return true;
}

const BOOTSTRAP = '`scripts/bootstrap.sh`';
// Spec cloud-toolchain-zelfherstel/AC-11: in the cloud a deviating version is almost always an environment cache from before
// a pin bump; one repair route instead of a route per segment. Lesson #1087: when the branch itself brings the higher pin, a
// new session does not help (the startup hook installs no pin that differs from main); `mise exec --` picks the pin
// of the branch, like the pre-push in lefthook.yml.
const CLOUD_CAUSE =
  '→ in the cloud probably an environment cache from before a pin bump: start a new session (the startup hook repairs it), or the owner changes the field "Setup script"; if this branch itself brings the higher pin (pin bump), a new session does not help: run `mise exec -- <commando>` (the pre-push does that itself), see docs/ENVIRONMENT.md';
const WORKTREE_INSTALL = '`node scripts/kit/worktree-install.mjs`';

/**
 * Per problem the repair (spec claude-sandbox-werkstraat AC-12): one line, segments separated by '; ', each segment
 * "problem → repair". In the main checkout every repair is the bootstrap. In a linked worktree a missing
 * node_modules is something the agent repairs itself; Node and pnpm stay with the owner. A problem with its own `repair`
 * (a slow pnpm, where the bootstrap does not help) names that repair.
 * With `cloud` and a deviating Node or pnpm version (`version`): all reasons and one repair route, the cloud cause.
 * @param {Problem[]} problems
 * @param {{ worktree: boolean, cloud: boolean }} spot
 */
function setupProblem(problems, { worktree, cloud: inCloud }) {
  if (inCloud && problems.some((p) => p.version === true))
    return `✗ toolchain missing: ${problems.map(({ reason }) => reason).join('; ')} ${CLOUD_CAUSE}`;
  const parts = problems.map(({ reason, nodeModules, repair }) => {
    if (repair !== undefined) return `${reason} → ${repair}`;
    return `${reason} → run ${worktree && nodeModules === true ? WORKTREE_INSTALL : BOOTSTRAP}`;
  });
  const cloud = worktree ? '' : ', in the cloud `bash scripts/cloud-setup.sh`';
  return `✗ toolchain missing: ${parts.join('; ')}${cloud}, see docs/ENVIRONMENT.md`;
}

/** @typedef {{ reason: string, nodeModules?: boolean, repair?: string, version?: boolean }} Problem */

/**
 * @param {{ node: string, miseToml: string, nodeModules: boolean }} facts
 * @returns {Problem[]}
 */
function nodeProblems({ node, miseToml, nodeModules }) {
  const expected = /^node\s*=\s*"([^"]+)"/m.exec(miseToml)?.[1];
  /** @type {Problem[]} */
  const problems = [];
  if (expected !== undefined && !fitting(node, expected))
    problems.push({
      reason: `Node ${node}, expected ${expected} or newer within the same major (mise.toml)`,
      version: true,
    });
  if (!nodeModules) problems.push({ reason: 'node_modules is missing or incomplete', nodeModules: true });
  return problems;
}

/**
 * @param {{ node: string, miseToml: string, nodeModules: boolean, worktree?: boolean, cloud?: boolean }} facts
 *   `worktree`: linked worktree (`.git` is a file); left out = main checkout. `cloud`: session on claude.ai/code.
 * @returns {string | null}
 */
export function toolchainProblem({ node, miseToml, nodeModules, worktree = false, cloud = false }) {
  const problems = nodeProblems({ node, miseToml, nodeModules });
  return problems.length === 0 ? null : setupProblem(problems, { worktree, cloud });
}

/** @param {string} root */
function pnpmPin(root) {
  try {
    /** @type {unknown} */
    const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
    if (typeof pkg !== 'object' || pkg === null || !('packageManager' in pkg) || typeof pkg.packageManager !== 'string')
      return null;
    return /^pnpm@((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))$/.exec(pkg.packageManager)?.[1] ?? null;
  } catch {
    return null;
  }
}

/**
 * Limit for `pnpm --version`. At rest ~2 s; under a full test suite with many parallel feiten.mjs processes the
 * old limit of 5 s ran out and the preflight wrongly reported a missing pnpm. A missing or failing pnpm
 * still fails at once; only a hanging pnpm waits out the limit.
 */
export const PNPM_TIMEOUT_MS = 20_000;

/**
 * @param {string} root
 * @param {number} timeoutMs
 * @returns {Problem | null}
 */
function pnpmProblem(root, timeoutMs) {
  const expected = pnpmPin(root);
  if (expected === null) return { reason: 'packageManager must hold an exact pnpm@x.y.z version' };
  const result = spawnSync('pnpm', ['--version'], {
    cwd: root,
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer: 4096,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (result.error !== undefined && 'code' in result.error && result.error.code === 'ETIMEDOUT')
    return {
      reason: `pnpm does not respond within ${timeoutMs / 1000} s (machine busy or pnpm hangs), expected ${expected}`,
      repair: 'check whether `pnpm --version` gives the pin (global mise pin) or try again',
    };
  if (result.error !== undefined || result.status !== 0)
    return { reason: `pnpm is missing or does not start, expected ${expected}`, version: true };
  const actual = result.stdout.trim().replace(/\s+/g, ' ').slice(0, 120) || 'unknown';
  return actual === expected
    ? null
    : { reason: `pnpm ${actual}, expected exactly ${expected} (packageManager)`, version: true };
}

// Quick presence check: these files prove no sync with the lockfile or workspace.
// For run/exec pnpm checks that itself with verifyDepsBeforeRun: error (pnpm-workspace.yaml).
const INSTALLATION = ['.modules.yaml', 'typescript/package.json'];

/**
 * Linked worktree: `.git` is a file (in the main checkout a directory).
 * @param {string} root
 */
function isWorktree(root) {
  try {
    return statSync(path.join(root, '.git')).isFile();
  } catch {
    return false;
  }
}

/**
 * @param {string} root
 * @param {{ pnpmTimeoutMs?: number, cloud?: boolean }} [options] `pnpmTimeoutMs`: only for tests; default PNPM_TIMEOUT_MS.
 *   `cloud`: the entry point passes it (feiten.mjs from `CLAUDE_CODE_REMOTE`); picks the cloud cause.
 */
export function toolchainProblemIn(root, { pnpmTimeoutMs = PNPM_TIMEOUT_MS, cloud = false } = {}) {
  const worktree = isWorktree(root);
  const mise = path.join(root, 'mise.toml');
  const problems = nodeProblems({
    node: process.version,
    miseToml: existsSync(mise) ? readFileSync(mise, 'utf8') : '',
    nodeModules: INSTALLATION.every((rel) => existsSync(path.join(root, 'node_modules', rel))),
  });
  // pnpm is also checked when node_modules is missing: both are then on one line, each with its own repair.
  // A missing or invalid packageManager pin is listed too, with the repair scripts/bootstrap.sh.
  const pnpm = pnpmProblem(root, pnpmTimeoutMs);
  if (pnpm !== null) problems.push(pnpm);
  return problems.length === 0 ? null : setupProblem(problems, { worktree, cloud });
}
