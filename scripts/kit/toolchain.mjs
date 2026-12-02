// Preflight van de toolchain (docs/ENVIRONMENT.md): vóór een script modules met dependencies laadt, één leesbare regel in
// plaats van een stacktrace als Node niet de versie uit mise.toml is of node_modules ontbreekt of onvolledig is (verse cloudsessie zonder setup, onderbroken install).
// Zonder dependencies, zodat het ook op een kale Node draait.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

/**
 * Zelfde major en minstens de versie uit mise.toml; dat valt binnen `engines` in package.json (`>=26.11 <27`).
 * @param {string} node
 * @param {string} verwacht
 */
export function passend(node, verwacht) {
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
// Spec cloud-toolchain-zelfherstel/AC-11, herzien door spec pin-toolchain/AC-18: in de cloud is een afwijkende versie op main
// een omgevingscache van vóór een pin-bump, op een branch met een pin-bump de pin van die branch; één regel met beide routes.
const CLOUD_OORZAAK =
  '→ in de cloud: op main een omgevingscache van vóór een pin-bump (start een nieuwe sessie, de startup-hook herstelt het, of de eigenaar wijzigt het veld "Setup script"); op een branch met een pin-bump: node scripts/kit/pin-toolchain.mjs, daarna node scripts/kit/pin-toolchain.mjs exec -- node scripts/kit/feiten.mjs; zie docs/ENVIRONMENT.md';
const WORKTREE_INSTALL = '`node scripts/kit/worktree-install.mjs`';

/**
 * Per probleem het herstel (spec claude-sandbox-werkstraat AC-12): één regel, segmenten gescheiden door '; ', elk segment
 * "probleem → herstel". In de hoofdcheckout is elk herstel de bootstrap. In een gekoppelde worktree is een ontbrekende
 * node_modules iets wat de agent zelf herstelt; Node en pnpm blijven bij de eigenaar. Een probleem met eigen `herstel`
 * (een trage pnpm, waar de bootstrap niet helpt) noemt dat herstel.
 * Met `cloud` en een afwijkende Node- of pnpm-versie (`versie`): alle redenen en één herstelroute, de cloudoorzaak.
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
  const verwacht = nodePin(miseToml);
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
 *   `worktree`: gekoppelde worktree (`.git` is een bestand); weggelaten = hoofdcheckout. `cloud`: sessie op claude.ai/code.
 * @returns {string | null}
 */
export function toolchainProbleem({ node, miseToml, nodeModules, worktree = false, cloud = false }) {
  const problemen = nodeProblemen({ node, miseToml, nodeModules });
  return problemen.length === 0 ? null : setupProbleem(problemen, { worktree, cloud });
}

/**
 * De Node-pin uit de tekst van mise.toml (`node = "<pin>"`), ongecontroleerd; undefined zonder regel.
 * @param {string} miseToml
 */
export function nodePin(miseToml) {
  return /^node\s*=\s*"([^"]+)"/m.exec(miseToml)?.[1];
}

/**
 * De waarde na `pnpm@` in `packageManager` van package.json, ongecontroleerd; null zonder leesbare pnpm-waarde.
 * @param {string} root
 */
export function pnpmPinRuw(root) {
  try {
    /** @type {unknown} */
    const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
    if (typeof pkg !== 'object' || pkg === null || !('packageManager' in pkg) || typeof pkg.packageManager !== 'string')
      return null;
    return pkg.packageManager.startsWith('pnpm@') ? pkg.packageManager.slice('pnpm@'.length) : null;
  } catch {
    return null;
  }
}

/** @param {string} root */
export function pnpmPin(root) {
  const ruw = pnpmPinRuw(root);
  return ruw !== null && /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(ruw) ? ruw : null;
}

/**
 * Limiet voor `pnpm --version`. In rust ~2 s; onder een volle testsuite met veel parallelle feiten.mjs-processen liep de
 * oude limiet van 5 s af en meldde de voorcontrole ten onrechte een ontbrekende pnpm. Een ontbrekende of falende pnpm
 * faalt nog steeds direct; alleen een hangende pnpm wacht de limiet af.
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

// Snelle aanwezigheidscontrole: deze bestanden bewijzen geen synchronisatie met lockfile of workspace.
// Voor run/exec controleert pnpm dat zelf met verifyDepsBeforeRun: error (pnpm-workspace.yaml).
const INSTALLATIE = ['.modules.yaml', 'typescript/package.json'];

/**
 * Gekoppelde worktree: `.git` is een bestand (in de hoofdcheckout een map).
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
 * @param {{ pnpmTimeoutMs?: number, cloud?: boolean }} [opties] `pnpmTimeoutMs`: alleen voor tests; standaard PNPM_TIMEOUT_MS.
 *   `cloud`: de ingang geeft hem mee (feiten.mjs uit `CLAUDE_CODE_REMOTE`); kiest de cloudoorzaak.
 */
export function toolchainProbleemIn(root, { pnpmTimeoutMs = PNPM_TIMEOUT_MS, cloud = false } = {}) {
  const worktree = isWorktree(root);
  const mise = path.join(root, 'mise.toml');
  const problemen = nodeProblemen({
    node: process.version,
    miseToml: existsSync(mise) ? readFileSync(mise, 'utf8') : '',
    nodeModules: INSTALLATIE.every((rel) => existsSync(path.join(root, 'node_modules', rel))),
  });
  // pnpm wordt ook gecontroleerd als node_modules ontbreekt: beide staan dan in één regel, elk met eigen herstel.
  // Ook een ontbrekende of ongeldige packageManager-pin staat erbij, met herstel scripts/bootstrap.sh.
  const pnpm = pnpmProbleem(root, pnpmTimeoutMs);
  if (pnpm !== null) problemen.push(pnpm);
  return problemen.length === 0 ? null : setupProbleem(problemen, { worktree, cloud });
}
