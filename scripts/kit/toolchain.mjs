// Preflight of the toolchain (docs/ENVIRONMENT.md): before a script loads modules with dependencies, one readable line
// instead of a stack trace when Node is not the version from mise.toml or node_modules is missing or incomplete (fresh cloud session without setup, interrupted install).
// Without dependencies, so that it also runs on a bare Node.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

/**
 * Same major and at least the version from mise.toml; that falls within `engines` in package.json (`>=26.11 <27`).
 * @param {string} node
 * @param {string} verwacht
 */
function passend(node, verwacht) {
  const delen = (/** @type {string} */ versie) => versie.replace(/^v/, '').split('.').map(Number);
  const [major = 0, ...rest] = delen(node);
  const [wantMajor = 0, ...wantRest] = delen(verwacht);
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
const CLOUD_OORZAAK =
  '→ in de cloud waarschijnlijk een omgevingscache van vóór een pin-bump: start een nieuwe sessie (de startup-hook herstelt het), of de eigenaar wijzigt het veld "Setup script"; brengt deze branch zelf de hogere pin (pin-bump), dan helpt een nieuwe sessie niet: draai `mise exec -- <commando>` (de pre-push doet dat zelf), zie docs/ENVIRONMENT.md';
const WORKTREE_INSTALL = '`node scripts/kit/worktree-install.mjs`';

/**
 * Per problem the repair (spec claude-sandbox-werkstraat AC-12): one line, segments separated by '; ', each segment
 * "problem → repair". In the main checkout every repair is the bootstrap. In a linked worktree a missing
 * node_modules is something the agent repairs itself; Node and pnpm stay with the owner. A problem with its own `herstel`
 * (a slow pnpm, where the bootstrap does not help) names that repair.
 * With `cloud` and a deviating Node or pnpm version (`versie`): all reasons and one repair route, the cloud cause.
 * @param {Probleem[]} problemen
 * @param {{ worktree: boolean, cloud: boolean }} plek
 */
function setupProbleem(problemen, { worktree, cloud: inCloud }) {
  if (inCloud && problemen.some((p) => p.versie === true))
    return `✗ toolchain ontbreekt: ${problemen.map(({ reden }) => reden).join('; ')} ${CLOUD_OORZAAK}`;
  const delen = problemen.map(({ reden, nodeModules, herstel }) => {
    if (herstel !== undefined) return `${reden} → ${herstel}`;
    return `${reden} → draai ${worktree && nodeModules === true ? WORKTREE_INSTALL : BOOTSTRAP}`;
  });
  const cloud = worktree ? '' : ', in de cloud `bash scripts/cloud-setup.sh`';
  return `✗ toolchain ontbreekt: ${delen.join('; ')}${cloud}, zie docs/ENVIRONMENT.md`;
}

/** @typedef {{ reden: string, nodeModules?: boolean, herstel?: string, versie?: boolean }} Probleem */

/**
 * @param {{ node: string, miseToml: string, nodeModules: boolean }} feiten
 * @returns {Probleem[]}
 */
function nodeProblemen({ node, miseToml, nodeModules }) {
  const verwacht = /^node\s*=\s*"([^"]+)"/m.exec(miseToml)?.[1];
  /** @type {Probleem[]} */
  const problemen = [];
  if (verwacht !== undefined && !passend(node, verwacht))
    problemen.push({
      reden: `Node ${node}, verwacht ${verwacht} of nieuwer binnen dezelfde major (mise.toml)`,
      versie: true,
    });
  if (!nodeModules) problemen.push({ reden: 'node_modules ontbreekt of is onvolledig', nodeModules: true });
  return problemen;
}

/**
 * @param {{ node: string, miseToml: string, nodeModules: boolean, worktree?: boolean, cloud?: boolean }} feiten
 *   `worktree`: linked worktree (`.git` is a file); left out = main checkout. `cloud`: session on claude.ai/code.
 * @returns {string | null}
 */
export function toolchainProbleem({ node, miseToml, nodeModules, worktree = false, cloud = false }) {
  const problemen = nodeProblemen({ node, miseToml, nodeModules });
  return problemen.length === 0 ? null : setupProbleem(problemen, { worktree, cloud });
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
 * @returns {Probleem | null}
 */
function pnpmProbleem(root, timeoutMs) {
  const verwacht = pnpmPin(root);
  if (verwacht === null) return { reden: 'packageManager moet een exacte pnpm@x.y.z-versie bevatten' };
  const result = spawnSync('pnpm', ['--version'], {
    cwd: root,
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer: 4096,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (result.error !== undefined && 'code' in result.error && result.error.code === 'ETIMEDOUT')
    return {
      reden: `pnpm reageert niet binnen ${timeoutMs / 1000} s (machine druk of pnpm hangt), verwacht ${verwacht}`,
      herstel: 'controleer of `pnpm --version` de pin geeft (globale mise-pin) of probeer opnieuw',
    };
  if (result.error !== undefined || result.status !== 0)
    return { reden: `pnpm ontbreekt of start niet, verwacht ${verwacht}`, versie: true };
  const werkelijk = result.stdout.trim().replace(/\s+/g, ' ').slice(0, 120) || 'onbekend';
  return werkelijk === verwacht
    ? null
    : { reden: `pnpm ${werkelijk}, verwacht exact ${verwacht} (packageManager)`, versie: true };
}

// Quick presence check: these files prove no sync with the lockfile or workspace.
// For run/exec pnpm checks that itself with verifyDepsBeforeRun: error (pnpm-workspace.yaml).
const INSTALLATIE = ['.modules.yaml', 'typescript/package.json'];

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
 * @param {{ pnpmTimeoutMs?: number, cloud?: boolean }} [opties] `pnpmTimeoutMs`: only for tests; default PNPM_TIMEOUT_MS.
 *   `cloud`: the entry point passes it (feiten.mjs from `CLAUDE_CODE_REMOTE`); picks the cloud cause.
 */
export function toolchainProbleemIn(root, { pnpmTimeoutMs = PNPM_TIMEOUT_MS, cloud = false } = {}) {
  const worktree = isWorktree(root);
  const mise = path.join(root, 'mise.toml');
  const problemen = nodeProblemen({
    node: process.version,
    miseToml: existsSync(mise) ? readFileSync(mise, 'utf8') : '',
    nodeModules: INSTALLATIE.every((rel) => existsSync(path.join(root, 'node_modules', rel))),
  });
  // pnpm is also checked when node_modules is missing: both are then on one line, each with its own repair.
  // A missing or invalid packageManager pin is listed too, with the repair scripts/bootstrap.sh.
  const pnpm = pnpmProbleem(root, pnpmTimeoutMs);
  if (pnpm !== null) problemen.push(pnpm);
  return problemen.length === 0 ? null : setupProbleem(problemen, { worktree, cloud });
}
