// SessionStart hook `werkstraat toolchain-herstel` (ADR 0112, spec cloud-toolchain-zelfherstel): in a new cloud session
// whose environment cache predates a pin bump, it runs `scripts/cloud-setup.sh`, but only if the input of the installation
// equals the anchor (main). Locally and on resume, clear, compact and fork it does nothing (ADR 0085).
// Only `node:` modules: on a cold VM it runs on Node 22 (spec, Design point 8; AC-4).
// The detection follows `toolchainProbleemIn` in scripts/kit/toolchain.mjs; the loader unpacks only rails/hooks/, so the
// rules exist twice and AC-3 keeps them equal.
import { spawn, spawnSync } from 'node:child_process';
import { closeSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { clearTimeout, setTimeout } from 'node:timers';

/** Own deadline, well within the `timeout: 600` of the SessionStart entry in .claude/settings.json (AC-9). */
export const DEADLINE_MS = 540_000;
/** Between SIGTERM and SIGKILL to the process group of the script. */
export const KILL_GRACE_MS = 5_000;
/** Equal to PNPM_TIMEOUT_MS in scripts/kit/toolchain.mjs. */
const PNPM_TIMEOUT_MS = 20_000;
// Marker files under node_modules, equal to INSTALLATIE in scripts/kit/toolchain.mjs.
const INSTALLATIE = ['.modules.yaml', 'typescript/package.json'];
const OID = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;
const VELD = 'wijzig het veld "Setup script" van de omgeving';
const PROBLEMEN = 'zie docs/ENVIRONMENT.md, Problemen';
// No fsmonitor or external diff from the git configuration of the worktree: the hook runs as root (Design point 5).
const GIT_HARD = ['-c', 'core.fsmonitor=', '-c', 'diff.external='];

/**
 * What `scripts/cloud-setup.sh` reads or runs (spec, Design point 5; AC-5): the script and scripts/kit/, the configuration
 * of mise (v2026.9.18) with the idiomatic version files, of pnpm and of lefthook, in every form their documentation names.
 */
export const INVOER = [
  'scripts/cloud-setup.sh',
  'scripts/kit/**',
  // pnpm-installeer.mjs reads the English flag names from the shared word table (spec english-conversion-expand, AC-19).
  'rails/hooks/lib/bilingual.mjs',
  'mise.toml',
  'mise.*.toml',
  '.mise.toml',
  '.mise.*.toml',
  'mise/**',
  '.mise/**',
  '.config/mise*',
  '.config/mise*/**',
  // mise also reads its lockfile and the early settings from `.miserc.toml` (both named in the mise binary).
  'mise*.lock',
  '.mise*.lock',
  '.miserc.toml',
  'miserc.toml',
  '.tool-versions',
  '.nvmrc',
  '.node-version',
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  '.npmrc',
  '.pnpmfile.cjs',
  '.pnpmfile.mjs',
  'patches/**',
  'lefthook*',
  '.lefthook*',
  '.lefthook*/**',
  '.config/lefthook*',
  '.config/lefthook*/**',
].map((pad) => `:(glob)${pad}`);

/**
 * @typedef {{
 *   root: string,
 *   env: Record<string, string | undefined>,
 *   deadlineMs?: number,
 *   killGraceMs?: number,
 *   pnpmTimeoutMs?: number,
 * }} HerstelDeps
 * @typedef {{ stdout?: string, exit?: number }} Uitslag
 * @typedef {{ soort: 'klopt' } | { soort: 'stop', regel: string } | { soort: 'herstel', delen: string[] }} Detectie
 */

/**
 * Same major and at least the pin; equal to `passend` in scripts/kit/toolchain.mjs.
 * @param {string} node @param {string} verwacht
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

/** @param {string} root @param {string} rel */
function leesTekst(root, rel) {
  try {
    return readFileSync(path.join(root, rel), 'utf8');
  } catch {
    return null;
  }
}

/** The exact pnpm version from `packageManager`, otherwise null; read as text, nothing run. @param {string} root */
function pnpmPin(root) {
  try {
    /** @type {unknown} */
    const pkg = JSON.parse(leesTekst(root, 'package.json') ?? '');
    if (typeof pkg !== 'object' || pkg === null || !('packageManager' in pkg) || typeof pkg.packageManager !== 'string')
      return null;
    return /^pnpm@((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))$/.exec(pkg.packageManager)?.[1] ?? null;
  } catch {
    return null;
  }
}

/** @param {number} ms */
const seconden = (ms) => String(Math.round(ms / 1000));

/**
 * `pnpm --version` in `$HOME` (no project configuration, no self-switch to the pin): the part for the list, null if it
 * matches, or a stop line on a timeout.
 * @param {string} pin @param {HerstelDeps} deps @param {string} home
 * @returns {{ deel: string | null } | { regel: string }}
 */
function pnpmDeel(pin, deps, home) {
  const timeout = deps.pnpmTimeoutMs ?? PNPM_TIMEOUT_MS;
  const result = spawnSync('pnpm', ['--version'], {
    cwd: home,
    env: deps.env,
    encoding: 'utf8',
    timeout,
    maxBuffer: 4096,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (result.error !== undefined && 'code' in result.error && result.error.code === 'ETIMEDOUT')
    return {
      regel: `! toolchain niet hersteld: pnpm --version gaf binnen ${seconden(timeout)} s geen antwoord; de versie is onbekend`,
    };
  if (result.error !== undefined || result.status !== 0) return { deel: `pnpm ontbreekt → ${pin}` };
  const werkelijk = result.stdout.trim().replace(/\s+/g, ' ').slice(0, 120) || 'onbekend';
  return { deel: werkelijk === pin ? null : `pnpm ${werkelijk} → ${pin}` };
}

/**
 * Node, pnpm and node_modules against the pins, with the same rules as `toolchainProbleemIn` (AC-3).
 * @param {HerstelDeps} deps @param {string} home
 * @returns {Detectie}
 */
function detecteer(deps, home) {
  const pin = pnpmPin(deps.root);
  if (pin === null)
    return { soort: 'stop', regel: '! toolchain niet hersteld: packageManager moet een exacte pnpm@x.y.z-versie bevatten' };
  const delen = [];
  const nodePin = /^node\s*=\s*"([^"]+)"/m.exec(leesTekst(deps.root, 'mise.toml') ?? '')?.[1];
  if (nodePin !== undefined && !passend(process.version, nodePin)) delen.push(`Node ${process.version} → ${nodePin}`);
  const pnpm = pnpmDeel(pin, deps, home);
  if ('regel' in pnpm) return { soort: 'stop', regel: pnpm.regel };
  if (pnpm.deel !== null) delen.push(pnpm.deel);
  if (!INSTALLATIE.every((rel) => existsSync(path.join(deps.root, 'node_modules', rel))))
    delen.push('node_modules → geïnstalleerd');
  return delen.length === 0 ? { soort: 'klopt' } : { soort: 'herstel', delen };
}

/**
 * One git call of the comparison, with `GIT_HARD`; the output as text. An error of git is an unexpected error.
 * @param {HerstelDeps} deps @param {string[]} args @param {{ env?: Record<string, string | undefined>, input?: string }} [extra]
 */
function git(deps, args, extra = {}) {
  const result = spawnSync('git', [...GIT_HARD, ...args], {
    cwd: deps.root,
    env: extra.env ?? deps.env,
    encoding: 'utf8',
    input: extra.input,
    maxBuffer: 32 * 1024 * 1024,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  if (result.error !== undefined) throw result.error;
  if (result.status !== 0) throw new Error(`git ${args[0] ?? ''} gaf exit ${String(result.status)}: ${result.stderr.trim()}`);
  return result.stdout;
}

/** @param {string} uitvoer */
const nulGescheiden = (uitvoer) => uitvoer.split('\0').filter((deel) => deel !== '');

/**
 * Mode and blob oid per `INVOER` path in the tree of the anchor. `git ls-tree` knows no `:(glob)`, so via a temporary
 * index outside the worktree: `read-tree` writes only that index, `ls-files -s` reads it; the working tree takes no part.
 * @param {HerstelDeps} deps @param {string} anker
 * @returns {Map<string, string>} path → `<mode> <oid>`
 */
function verwacht(deps, anker) {
  const map = mkdtempSync(path.join(tmpdir(), 'toolchain-herstel-'));
  try {
    const env = { ...deps.env, GIT_INDEX_FILE: path.join(map, 'index') };
    git(deps, ['read-tree', anker], { env });
    const regels = nulGescheiden(git(deps, ['ls-files', '-s', '-z', '--', ...INVOER], { env }));
    // `<mode> <oid> <stage>\t<pad>`
    return new Map(
      regels.map((regel) => {
        const [kop = '', pad = ''] = regel.split('\t');
        const [mode = '', oid = ''] = kop.split(' ');
        return [pad, `${mode} ${oid}`];
      }),
    );
  } finally {
    rmSync(map, { recursive: true, force: true });
  }
}

/**
 * Mode of a regular file in the worktree (`100755` or `100644`); null if it is missing; `anders` for a symlink, a
 * directory (also a nested git repo, which `ls-files --others` names as a directory) or another type.
 * @param {string} root @param {string} pad
 */
function modeVan(root, pad) {
  let info;
  try {
    info = lstatSync(path.join(root, pad));
  } catch {
    return null;
  }
  if (!info.isFile() || pad.includes('\n')) return 'anders';
  return (info.mode & 0o111) === 0 ? '100644' : '100755';
}

/**
 * Mode and blob oid per `INVOER` path in the worktree: tracked, untracked and ignored (`ls-files --cached --others` without
 * `--exclude-standard`), hashed without filters (`hash-object --no-filters`), so without trusting the index or a filter
 * from the configuration of the worktree. A path that is not a regular file gets `anders`.
 * @param {HerstelDeps} deps @param {Iterable<string>} ookTeZien the paths of the anchor (also if they are missing in the worktree)
 * @returns {Map<string, string>}
 */
function werkelijk(deps, ookTeZien) {
  const gevonden = nulGescheiden(git(deps, ['ls-files', '-z', '--cached', '--others', '--', ...INVOER]));
  /** @type {Map<string, string>} */
  const uitslag = new Map();
  /** @type {{ pad: string, mode: string }[]} */
  const bestanden = [];
  for (const pad of new Set([...gevonden, ...ookTeZien])) {
    const mode = modeVan(deps.root, pad.replace(/\/$/, ''));
    if (mode === 'anders') uitslag.set(pad, 'anders');
    else if (mode !== null) bestanden.push({ pad, mode });
  }
  if (bestanden.length === 0) return uitslag;
  const invoer = `${bestanden.map(({ pad }) => pad).join('\n')}\n`;
  const oids = git(deps, ['hash-object', '--no-filters', '--stdin-paths'], { input: invoer }).trim().split('\n');
  for (const [i, { pad, mode }] of bestanden.entries()) uitslag.set(pad, `${mode} ${oids[i] ?? ''}`);
  return uitslag;
}

/**
 * The `INVOER` paths in which the worktree differs from the anchor, on content and mode (spec, Design point 5; AC-6). Only
 * regular files (`100644`, `100755`) count as equal.
 * @param {HerstelDeps} deps @param {string} anker
 */
function afwijkend(deps, anker) {
  const ank = verwacht(deps, anker);
  const werk = werkelijk(deps, ank.keys());
  const gewoon = (/** @type {string | undefined} */ waarde) => /^100(?:644|755) /.test(waarde ?? '');
  const paden = new Set([...ank.keys(), ...werk.keys()]);
  const inhoud = [...paden].filter((pad) => !gewoon(ank.get(pad)) || ank.get(pad) !== werk.get(pad));
  return [...new Set([...inhoud, ...vormAfwijkingen(deps.root, paden)])].sort();
}

/**
 * Every fixed prefix of the `INVOER` patterns, derived from `INVOER` itself: the path components before the first glob
 * character. The value is true if the prefix is the whole, glob-free pattern (a file name), otherwise it ought to be a
 * directory.
 * @returns {Map<string, boolean>}
 */
function vasteVoorvoegsels() {
  /** @type {Map<string, boolean>} */
  const uit = new Map();
  for (const spec of INVOER) {
    const delen = spec.replace(/^:\(glob\)/, '').split('/');
    const eersteGlob = delen.findIndex((deel) => /[*?[]/.test(deel));
    const vast = eersteGlob < 0 ? delen.length : eersteGlob;
    for (let i = 1; i <= vast; i++) {
      const pad = delen.slice(0, i).join('/');
      uit.set(pad, (uit.get(pad) ?? false) || (eersteGlob < 0 && i === vast));
    }
  }
  return uit;
}

/**
 * Is `pad` something other than a real directory (a symlink, or another type; a regular file only if `magBestand`)?
 * A missing path is no deviation here: what the anchor has under it is then missing in the content comparison.
 * @param {string} root @param {string} pad @param {boolean} magBestand
 */
function geenMap(root, pad, magBestand) {
  let info;
  try {
    info = lstatSync(path.join(root, pad));
  } catch {
    return false;
  }
  if (info.isDirectory()) return false;
  return !(magBestand && info.isFile());
}

/**
 * The fixed prefixes of `INVOER` and the leading components of every found or expected path that are no real directory: a
 * symlink in the place of `.config`, `mise` or `scripts` would otherwise get past git and the content comparison (spec,
 * Design point 5).
 * @param {string} root @param {Iterable<string>} paden
 */
function vormAfwijkingen(root, paden) {
  const controles = vasteVoorvoegsels();
  for (const pad of paden) {
    const delen = pad.replace(/\/$/, '').split('/');
    for (let i = 1; i < delen.length; i++) {
      const voor = delen.slice(0, i).join('/');
      if (!controles.has(voor)) controles.set(voor, false);
    }
  }
  return [...controles].filter(([pad, magBestand]) => geenMap(root, pad, magBestand)).map(([pad]) => pad);
}

/** At most three paths, then "en <n> meer". @param {string[]} paden */
function noem(paden) {
  const eerste = paden.slice(0, 3).join(', ');
  return paden.length > 3 ? `${eerste} en ${String(paden.length - 3)} meer` : eerste;
}

/**
 * Starts the script detached in a process group of its own, with stdout and stderr to the log (overwritten per run).
 * @param {HerstelDeps} deps @param {string} log
 */
function startScript(deps, log) {
  mkdirSync(path.dirname(log), { recursive: true });
  const fd = openSync(log, 'w');
  try {
    return spawn('bash', ['scripts/cloud-setup.sh'], { cwd: deps.root, env: deps.env, detached: true, stdio: ['ignore', fd, fd] });
  } finally {
    closeSync(fd);
  }
}

/**
 * Waits for the script. After the deadline SIGTERM to the whole group, after the grace period SIGKILL (`run.mjs` stops
 * only the top process); only after that, and once the leader is gone, the result.
 * @param {import('node:child_process').ChildProcess} kind @param {{ deadlineMs: number, killGraceMs: number }} tijden
 * @returns {Promise<{ afgebroken: boolean, exit: string }>}
 */
function wachtOpScript(kind, { deadlineMs, killGraceMs }) {
  return new Promise((resolve, reject) => {
    /** @type {string | null} */
    let exit = null;
    let afgebroken = false;
    let gestopt = false;
    const groep = (/** @type {NodeJS.Signals} */ signaal) => {
      try {
        if (kind.pid !== undefined) process.kill(-kind.pid, signaal);
      } catch {
        // The group is already gone.
      }
    };
    const klaar = () => {
      if (exit !== null && (!afgebroken || gestopt)) resolve({ afgebroken, exit });
    };
    const timer = setTimeout(() => {
      afgebroken = true;
      groep('SIGTERM');
      setTimeout(() => {
        groep('SIGKILL');
        gestopt = true;
        klaar();
      }, killGraceMs);
    }, deadlineMs);
    kind.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    kind.on('exit', (code, signaal) => {
      exit = code === null ? String(signaal) : String(code);
      if (!afgebroken) clearTimeout(timer);
      klaar();
    });
  });
}

/**
 * Runs `bash scripts/cloud-setup.sh` from the worktree and gives the line for the context.
 * @param {HerstelDeps} deps @param {string[]} delen @param {string} home
 */
async function herstel(deps, delen, home) {
  const log = path.join(home, '.cache', 'werkstraat', 'toolchain-herstel.log');
  const begin = Date.now();
  const tijden = { deadlineMs: deps.deadlineMs ?? DEADLINE_MS, killGraceMs: deps.killGraceMs ?? KILL_GRACE_MS };
  const uitslag = await wachtOpScript(startScript(deps, log), tijden);
  const s = seconden(Date.now() - begin);
  if (uitslag.afgebroken)
    return `✗ toolchain niet hersteld: na ${s} s afgebroken (procesgroep gestopt). Log: ${log} → ${PROBLEMEN}`;
  if (uitslag.exit !== '0')
    return `✗ toolchain niet hersteld (scripts/cloud-setup.sh exit ${uitslag.exit}, ${s} s): omgevingscache van vóór een pin-bump? Log: ${log} → ${PROBLEMEN}`;
  return (
    `✓ toolchain hersteld in ${s} s: ${delen.join(', ')} (omgevingscache van vóór een pin-bump; elke nieuwe sessie ` +
    'herhaalt dit tot het veld "Setup script" wijzigt, docs/ENVIRONMENT.md, Problemen)'
  );
}

/** @param {unknown} payload */
const isStartup = (payload) =>
  typeof payload === 'object' && payload !== null && 'source' in payload && payload.source === 'startup';

/**
 * The hook. Only in the cloud (`CLAUDE_CODE_REMOTE=true`) and on `source: startup`; otherwise no process and no output.
 * Always ends with exit 0 and at most one line (spec, Reuse and UX).
 * @param {unknown} payload @param {HerstelDeps} deps
 * @returns {Promise<Uitslag>}
 */
export async function toolchainHerstel(payload, deps) {
  if (deps.env['CLAUDE_CODE_REMOTE'] !== 'true' || !isStartup(payload)) return { exit: 0 };
  const home = deps.env['HOME'] ?? homedir();
  const detectie = detecteer(deps, home);
  if (detectie.soort === 'klopt') return { exit: 0 };
  if (detectie.soort === 'stop') return { stdout: `${detectie.regel}\n`, exit: 0 };
  const anker = deps.env['RAILS_ANKER'] ?? '';
  if (!OID.test(anker))
    return { stdout: `! toolchain niet hersteld: geen anker om de invoer met main te vergelijken; ${VELD}\n`, exit: 0 };
  const paden = afwijkend(deps, anker);
  if (paden.length > 0)
    return {
      stdout: `! toolchain niet hersteld: ${noem(paden)} wijken af van main (${anker.slice(0, 12)}); ${VELD}\n`,
      exit: 0,
    };
  return { stdout: `${await herstel(deps, detectie.delen, home)}\n`, exit: 0 };
}
