// SessionStart hook `werkstraat toolchain-herstel` (ADR 0112, spec cloud-toolchain-zelfherstel): in a new cloud session
// whose environment cache predates a pin bump, it runs `scripts/cloud-setup.sh`, but only if the input of the installation
// equals the anchor (main). Locally and on resume, clear, compact and fork it does nothing (ADR 0085).
// Only `node:` modules and modules under rails/hooks/: on a cold VM it runs on Node 22 (spec, Design point 8; AC-4).
// The detection follows `toolchainProblemIn` in scripts/kit/toolchain.mjs; the loader unpacks only rails/hooks/, so the
// rules exist twice and AC-3 keeps them equal.
import { spawn, spawnSync } from 'node:child_process';
import { closeSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { clearTimeout, setTimeout } from 'node:timers';
import { anchor, CONFLICTING_ANCHOR } from './objecten.mjs';

/** Own deadline, well within the `timeout: 600` of the SessionStart entry in .claude/settings.json (AC-9). */
export const DEADLINE_MS = 540_000;
/** Between SIGTERM and SIGKILL to the process group of the script. */
export const KILL_GRACE_MS = 5_000;
/** Equal to PNPM_TIMEOUT_MS in scripts/kit/toolchain.mjs. */
const PNPM_TIMEOUT_MS = 20_000;
// Marker files under node_modules, equal to INSTALLATIE in scripts/kit/toolchain.mjs.
const INSTALLATION = ['.modules.yaml', 'typescript/package.json'];
const OID = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;
const FIELD = 'change the "Setup script" field of the environment';
const PROBLEMS = 'see docs/ENVIRONMENT.md, Problemen';
// No fsmonitor or external diff from the git configuration of the worktree: the hook runs as root (Design point 5).
const GIT_HARD = ['-c', 'core.fsmonitor=', '-c', 'diff.external='];

/**
 * What `scripts/cloud-setup.sh` reads or runs (spec, Design point 5; AC-5): the script and scripts/kit/, the configuration
 * of mise (v2026.9.18) with the idiomatic version files, of pnpm and of lefthook, in every form their documentation names.
 */
export const INPUT = [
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
].map((filePath) => `:(glob)${filePath}`);

/**
 * @typedef {{
 *   root: string,
 *   env: Record<string, string | undefined>,
 *   deadlineMs?: number,
 *   killGraceMs?: number,
 *   pnpmTimeoutMs?: number,
 * }} RepairDeps
 * @typedef {{ stdout?: string, exit?: number }} Result
 * @typedef {{ kind: 'klopt' } | { kind: 'stop', line: string } | { kind: 'herstel', parts: string[] }} Detection
 */

/**
 * Same major and at least the pin; equal to `fitting` in scripts/kit/toolchain.mjs.
 * @param {string} node @param {string} expected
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

/** @param {string} root @param {string} rel */
function readText(root, rel) {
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
    const pkg = JSON.parse(readText(root, 'package.json') ?? '');
    if (typeof pkg !== 'object' || pkg === null || !('packageManager' in pkg) || typeof pkg.packageManager !== 'string')
      return null;
    return /^pnpm@((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))$/.exec(pkg.packageManager)?.[1] ?? null;
  } catch {
    return null;
  }
}

/** @param {number} ms */
const seconds = (ms) => String(Math.round(ms / 1000));

/**
 * `pnpm --version` in `$HOME` (no project configuration, no self-switch to the pin): the part for the list, null if it
 * matches, or a stop line on a timeout.
 * @param {string} pin @param {RepairDeps} deps @param {string} home
 * @returns {{ part: string | null } | { line: string }}
 */
function pnpmPart(pin, deps, home) {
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
      line: `! toolchain not repaired: pnpm --version gave no answer within ${seconds(timeout)} s; the version is unknown`,
    };
  if (result.error !== undefined || result.status !== 0) return { part: `pnpm missing → ${pin}` };
  const actual = result.stdout.trim().replace(/\s+/g, ' ').slice(0, 120) || 'unknown';
  return { part: actual === pin ? null : `pnpm ${actual} → ${pin}` };
}

/**
 * Node, pnpm and node_modules against the pins, with the same rules as `toolchainProblemIn` (AC-3).
 * @param {RepairDeps} deps @param {string} home
 * @returns {Detection}
 */
function detect(deps, home) {
  const pin = pnpmPin(deps.root);
  if (pin === null)
    return { kind: 'stop', line: '! toolchain not repaired: packageManager must hold an exact pnpm@x.y.z version' };
  const parts = [];
  const nodePin = /^node\s*=\s*"([^"]+)"/m.exec(readText(deps.root, 'mise.toml') ?? '')?.[1];
  if (nodePin !== undefined && !fitting(process.version, nodePin)) parts.push(`Node ${process.version} → ${nodePin}`);
  const pnpm = pnpmPart(pin, deps, home);
  if ('line' in pnpm) return { kind: 'stop', line: pnpm.line };
  if (pnpm.part !== null) parts.push(pnpm.part);
  if (!INSTALLATION.every((rel) => existsSync(path.join(deps.root, 'node_modules', rel))))
    parts.push('node_modules → installed');
  return parts.length === 0 ? { kind: 'klopt' } : { kind: 'herstel', parts };
}

/**
 * One git call of the comparison, with `GIT_HARD`; the output as text. An error of git is an unexpected error.
 * @param {RepairDeps} deps @param {string[]} args @param {{ env?: Record<string, string | undefined>, input?: string }} [extra]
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

/** @param {string} output */
const nulSeparated = (output) => output.split('\0').filter((part) => part !== '');

/**
 * Mode and blob oid per `INPUT` path in the tree of the anchor. `git ls-tree` knows no `:(glob)`, so via a temporary
 * index outside the worktree: `read-tree` writes only that index, `ls-files -s` reads it; the working tree takes no part.
 * @param {RepairDeps} deps @param {string} anchor
 * @returns {Map<string, string>} path → `<mode> <oid>`
 */
function expected(deps, anchor) {
  const map = mkdtempSync(path.join(tmpdir(), 'toolchain-herstel-'));
  try {
    const env = { ...deps.env, GIT_INDEX_FILE: path.join(map, 'index') };
    git(deps, ['read-tree', anchor], { env });
    const lines = nulSeparated(git(deps, ['ls-files', '-s', '-z', '--', ...INPUT], { env }));
    // `<mode> <oid> <stage>\t<pad>`
    return new Map(
      lines.map((line) => {
        const [heading = '', filePath = ''] = line.split('\t');
        const [mode = '', oid = ''] = heading.split(' ');
        return [filePath, `${mode} ${oid}`];
      }),
    );
  } finally {
    rmSync(map, { recursive: true, force: true });
  }
}

/**
 * Mode of a regular file in the worktree (`100755` or `100644`); null if it is missing; `anders` for a symlink, a
 * directory (also a nested git repo, which `ls-files --others` names as a directory) or another type.
 * @param {string} root @param {string} filePath
 */
function modeOf(root, filePath) {
  let info;
  try {
    info = lstatSync(path.join(root, filePath));
  } catch {
    return null;
  }
  if (!info.isFile() || filePath.includes('\n')) return 'anders';
  return (info.mode & 0o111) === 0 ? '100644' : '100755';
}

/**
 * Mode and blob oid per `INPUT` path in the worktree: tracked, untracked and ignored (`ls-files --cached --others` without
 * `--exclude-standard`), hashed without filters (`hash-object --no-filters`), so without trusting the index or a filter
 * from the configuration of the worktree. A path that is not a regular file gets `anders`.
 * @param {RepairDeps} deps @param {Iterable<string>} alsoVisible the paths of the anchor (also if they are missing in the worktree)
 * @returns {Map<string, string>}
 */
function actual(deps, alsoVisible) {
  const found = nulSeparated(git(deps, ['ls-files', '-z', '--cached', '--others', '--', ...INPUT]));
  /** @type {Map<string, string>} */
  const result = new Map();
  /** @type {{ filePath: string, mode: string }[]} */
  const files = [];
  for (const filePath of new Set([...found, ...alsoVisible])) {
    const mode = modeOf(deps.root, filePath.replace(/\/$/, ''));
    if (mode === 'anders') result.set(filePath, 'anders');
    else if (mode !== null) files.push({ filePath, mode });
  }
  if (files.length === 0) return result;
  const input = `${files.map(({ filePath }) => filePath).join('\n')}\n`;
  const oids = git(deps, ['hash-object', '--no-filters', '--stdin-paths'], { input }).trim().split('\n');
  for (const [i, { filePath, mode }] of files.entries()) result.set(filePath, `${mode} ${oids[i] ?? ''}`);
  return result;
}

/**
 * The `INPUT` paths in which the worktree differs from the anchor, on content and mode (spec, Design point 5; AC-6). Only
 * regular files (`100644`, `100755`) count as equal.
 * @param {RepairDeps} deps @param {string} anchor
 */
function deviating(deps, anchor) {
  const ank = expected(deps, anchor);
  const work = actual(deps, ank.keys());
  const plain = (/** @type {string | undefined} */ value) => /^100(?:644|755) /.test(value ?? '');
  const paden = new Set([...ank.keys(), ...work.keys()]);
  const content = [...paden].filter((filePath) => !plain(ank.get(filePath)) || ank.get(filePath) !== work.get(filePath));
  return [...new Set([...content, ...formDeviations(deps.root, paden)])].sort();
}

/**
 * Every fixed prefix of the `INPUT` patterns, derived from `INPUT` itself: the path components before the first glob
 * character. The value is true if the prefix is the whole, glob-free pattern (a file name), otherwise it ought to be a
 * directory.
 * @returns {Map<string, boolean>}
 */
function fixedPrefixes() {
  /** @type {Map<string, boolean>} */
  const out = new Map();
  for (const spec of INPUT) {
    const parts = spec.replace(/^:\(glob\)/, '').split('/');
    const firstGlob = parts.findIndex((part) => /[*?[]/.test(part));
    const fixed = firstGlob < 0 ? parts.length : firstGlob;
    for (let i = 1; i <= fixed; i++) {
      const filePath = parts.slice(0, i).join('/');
      out.set(filePath, (out.get(filePath) ?? false) || (firstGlob < 0 && i === fixed));
    }
  }
  return out;
}

/**
 * Is `filePath` something other than a real directory (a symlink, or another type; a regular file only if `mayFile`)?
 * A missing path is no deviation here: what the anchor has under it is then missing in the content comparison.
 * @param {string} root @param {string} filePath @param {boolean} mayFile
 */
function noMap(root, filePath, mayFile) {
  let info;
  try {
    info = lstatSync(path.join(root, filePath));
  } catch {
    return false;
  }
  if (info.isDirectory()) return false;
  return !(mayFile && info.isFile());
}

/**
 * The fixed prefixes of `INPUT` and the leading components of every found or expected path that are no real directory: a
 * symlink in the place of `.config`, `mise` or `scripts` would otherwise get past git and the content comparison (spec,
 * Design point 5).
 * @param {string} root @param {Iterable<string>} paden
 */
function formDeviations(root, paden) {
  const checks = fixedPrefixes();
  for (const filePath of paden) {
    const parts = filePath.replace(/\/$/, '').split('/');
    for (let i = 1; i < parts.length; i++) {
      const before = parts.slice(0, i).join('/');
      if (!checks.has(before)) checks.set(before, false);
    }
  }
  return [...checks].filter(([filePath, mayFile]) => noMap(root, filePath, mayFile)).map(([filePath]) => filePath);
}

/** At most three paths, then "and <n> more". @param {string[]} paden */
function nameIt(paden) {
  const first = paden.slice(0, 3).join(', ');
  return paden.length > 3 ? `${first} and ${String(paden.length - 3)} more` : first;
}

/**
 * Starts the script detached in a process group of its own, with stdout and stderr to the log (overwritten per run).
 * @param {RepairDeps} deps @param {string} log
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
 * @param {import('node:child_process').ChildProcess} kind @param {{ deadlineMs: number, killGraceMs: number }} times
 * @returns {Promise<{ aborted: boolean, exit: string }>}
 */
function waitOnScript(kind, { deadlineMs, killGraceMs }) {
  return new Promise((resolve, reject) => {
    /** @type {string | null} */
    let exit = null;
    let aborted = false;
    let stopped = false;
    const group = (/** @type {NodeJS.Signals} */ signal) => {
      try {
        if (kind.pid !== undefined) process.kill(-kind.pid, signal);
      } catch {
        // The group is already gone.
      }
    };
    const done = () => {
      if (exit !== null && (!aborted || stopped)) resolve({ aborted, exit });
    };
    const timer = setTimeout(() => {
      aborted = true;
      group('SIGTERM');
      setTimeout(() => {
        group('SIGKILL');
        stopped = true;
        done();
      }, killGraceMs);
    }, deadlineMs);
    kind.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    kind.on('exit', (code, signal) => {
      exit = code === null ? String(signal) : String(code);
      if (!aborted) clearTimeout(timer);
      done();
    });
  });
}

/**
 * Runs `bash scripts/cloud-setup.sh` from the worktree and gives the line for the context.
 * @param {RepairDeps} deps @param {string[]} parts @param {string} home
 */
async function repair(deps, parts, home) {
  const log = path.join(home, '.cache', 'werkstraat', 'toolchain-herstel.log');
  const begin = Date.now();
  const times = { deadlineMs: deps.deadlineMs ?? DEADLINE_MS, killGraceMs: deps.killGraceMs ?? KILL_GRACE_MS };
  const result = await waitOnScript(startScript(deps, log), times);
  const s = seconds(Date.now() - begin);
  if (result.aborted)
    return `✗ toolchain not repaired: aborted after ${s} s (process group stopped). Log: ${log} → ${PROBLEMS}`;
  if (result.exit !== '0')
    return `✗ toolchain not repaired (scripts/cloud-setup.sh exit ${result.exit}, ${s} s): environment cache from before a pin bump? Log: ${log} → ${PROBLEMS}`;
  return (
    `✓ toolchain repaired in ${s} s: ${parts.join(', ')} (environment cache from before a pin bump; every new session ` +
    'repeats this until the "Setup script" field changes, docs/ENVIRONMENT.md, Problemen)'
  );
}

/** @param {unknown} payload */
const isStartup = (payload) =>
  typeof payload === 'object' && payload !== null && 'source' in payload && payload.source === 'startup';

/**
 * The hook. Only in the cloud (`CLAUDE_CODE_REMOTE=true`) and on `source: startup`; otherwise no process and no output.
 * Always ends with exit 0 and at most one line (spec, Reuse and UX).
 * @param {unknown} payload @param {RepairDeps} deps
 * @returns {Promise<Result>}
 */
export async function toolchainRepair(payload, deps) {
  if (deps.env['CLAUDE_CODE_REMOTE'] !== 'true' || !isStartup(payload)) return { exit: 0 };
  const home = deps.env['HOME'] ?? homedir();
  const detection = detect(deps, home);
  if (detection.kind === 'klopt') return { exit: 0 };
  if (detection.kind === 'stop') return { stdout: `${detection.line}\n`, exit: 0 };
  const fixed = anchor(deps.env) ?? '';
  if (!OID.test(fixed))
    return {
      stdout: `! toolchain not repaired: ${fixed === CONFLICTING_ANCHOR ? fixed : 'no anchor to compare the input with main'}; ${FIELD}\n`,
      exit: 0,
    };
  const paden = deviating(deps, fixed);
  if (paden.length > 0)
    return {
      stdout: `! toolchain not repaired: ${nameIt(paden)} differ from main (${fixed.slice(0, 12)}); ${FIELD}\n`,
      exit: 0,
    };
  return { stdout: `${await repair(deps, detection.parts, home)}\n`, exit: 0 };
}
