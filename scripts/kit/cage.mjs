// Cage for destructive and copied-in commands (ADR 0072, spec kooi): the command runs under bubblewrap with the whole
// file system read-only and one writable worktree under the temporary directory. The boundary is in the kernel, not in
// an analysis of the command text. Without a working cage nothing runs (fail closed, AC-3). Without dependencies.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TRIAL_PATH = '/usr/.kooi-proef';
const DEFAULT_TIMEOUT = 30_000;
const PROC_READ_ONLY = ['/proc/sys', '/proc/sysrq-trigger', '/proc/irq', '/proc/bus'];
export const MESSAGE_NO_BWRAP =
  '✗ cage: bubblewrap is missing; the command was not run → install it (scripts/bootstrap.sh locally, scripts/cloud-setup.sh in the cloud), see docs/ENVIRONMENT.md';
export const MESSAGE_TRIAL = '✗ cage: the trial wrote outside the worktree; the command was not run';

/** @type {'good' | string | null} */
let trialResult = null;

/** @param {string} p */
function real(p) {
  return realpathSync(p);
}

/** @param {string} inside @param {string} outside */
function insideOf(inside, outside) {
  const rel = path.relative(outside, inside);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

/**
 * The worktree must be a real subdirectory of the temporary directory (AC-2), and may not be or contain the repository,
 * the home directory or `/`.
 * @param {string} worktree
 * @returns {string} the worktree after realpath
 */
export function checkWorktree(worktree) {
  const map = real(worktree);
  const tmp = real(tmpdir());
  if (tmp === '/')
    throw new Error('✗ cage: the temporary directory of the system is /; set TMPDIR to a real temporary directory');
  if (!insideOf(map, tmp)) throw new Error(`✗ cage: worktree ${map} is not a subdirectory of ${tmp}`);
  for (const forbidden of ['/', homedir(), ROOT]) {
    const v = existsSync(forbidden) ? real(forbidden) : forbidden;
    if (map === v || insideOf(v, map)) throw new Error(`✗ cage: worktree ${map} is or contains ${v}`);
  }
  return map;
}

/**
 * Directories of the toolchain under the home directory: visible again read-only after the empty home directory. Only the
 * install directory of mise and its fallback directory, the directory of this `node` and absolute PATH directories; a
 * relative PATH directory (`.`) would bring back the whole home directory.
 * @param {string} home
 */
function toolchainDirs(home) {
  const dirs = new Set();
  // mise-fallback: in the cloud scripts/cloud-setup.sh puts tools there and `mise link` points to them
  // (docs/ENVIRONMENT.md, "Invisible to mise"); without this bind the links resolve to an empty home directory in the
  // strict cage.
  const share = path.join(home, '.local', 'share');
  // `mise-terugval` is the name before the rename: a cloud container set up earlier still links there (until phase 9).
  const candidates = [
    path.join(share, 'mise'),
    path.join(share, 'mise-fallback'),
    path.join(share, 'mise-terugval'),
    path.dirname(process.execPath),
  ];
  for (const part of (process.env['PATH'] ?? '').split(':')) if (path.isAbsolute(part)) candidates.push(part);
  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue;
    const map = real(candidate);
    if (insideOf(map, home)) dirs.add(map);
  }
  for (const map of [...dirs]) for (const other of dirs) if (other !== map && insideOf(map, other)) dirs.delete(map);
  return [...dirs].sort();
}

/**
 * The arguments of bubblewrap, in the order of AC-1: first everything read-only, then the empty directories, then the
 * toolchain, last the worktree. With `strict` (spec pnpm-sandbox-installatie) the empty directories then become read-only
 * too (`--remount-ro`, last: the binds of toolchain and worktree still need the tmpfs writable for their mount point).
 * Bubblewrap makes only that one mount point read-only, not the binds under it, so the worktree stays writable; outside
 * it only the volatile /dev.
 * @param {string} worktree
 * @param {{ strict?: boolean }} [options]
 * @returns {string[]}
 */
export function bwrapArgs(worktree, options = {}) {
  const home = existsSync(homedir()) ? real(homedir()) : homedir();
  const empty = ['/tmp', '/run', '/var/run', home];
  const runtime = process.env['XDG_RUNTIME_DIR'];
  if (runtime !== undefined && runtime !== '' && existsSync(runtime)) empty.push(real(runtime));
  const emptyDirs = [...new Set(empty.filter((m) => existsSync(m)).map(real))];
  const args = ['--ro-bind', '/', '/', '--dev', '/dev', '--proc', '/proc'];
  // A fresh /proc is writable for root, even without capabilities: sysctls such as kernel.core_pattern check only the
  // file permissions. The same parts that bubblewrap makes read-only without root, here too.
  for (const part of PROC_READ_ONLY) if (existsSync(part)) args.push('--ro-bind', part, part);
  for (const map of emptyDirs) args.push('--tmpfs', map);
  for (const map of toolchainDirs(home)) args.push('--ro-bind', map, map);
  args.push('--bind', worktree, worktree);
  if (options.strict === true) for (const map of emptyDirs) args.push('--remount-ro', map);
  args.push('--unshare-all', '--cap-drop', 'ALL', '--die-with-parent', '--new-session', '--chdir', worktree);
  return args;
}

/** @param {string} worktree @param {Record<string, string>} env @param {boolean} [strict] */
function cageEnv(worktree, env, strict = false) {
  // The directory of this `node` up front: a mise shim does not find its configuration in the cage (empty home directory).
  const searchPath = `${path.dirname(process.execPath)}:${process.env['PATH'] ?? '/usr/bin:/bin'}`;
  return { PATH: searchPath, ...env, HOME: worktree, TMPDIR: strict ? path.join(worktree, 'tmp') : '/tmp' };
}

/** @param {string} worktree @param {string} command @param {{ env: Record<string, string>, timeout: number, strict: boolean }} options */
function run(worktree, command, { env, timeout, strict }) {
  // With `strict` /tmp is read-only: TMPDIR becomes a directory in the worktree, which must exist before the start.
  if (strict) mkdirSync(path.join(worktree, 'tmp'), { recursive: true });
  return spawnSync('bwrap', [...bwrapArgs(worktree, { strict }), '--', 'bash', '-c', command], {
    encoding: 'utf8',
    env: cageEnv(worktree, env, strict),
    timeout,
    killSignal: 'SIGKILL',
  });
}

/**
 * Verdict on the trial (AC-3): the trial wrote in the worktree and got `Read-only file system` on the system directory.
 * Besides the message the kind (tests-naar-vermogen AC-1): `no-start` is an environment without a working bubblewrap,
 * `no-isolation` a cage that runs but lets writes through outside the worktree.
 * @param {{ error?: Error, stdout: string, stderr: string }} r
 * @param {boolean} writtenInside
 * @returns {{ kind: 'good' | 'no-start' | 'no-isolation', message: string }}
 */
export function verdictTrial(r, writtenInside) {
  if (r.error !== undefined) {
    const code = /** @type {NodeJS.ErrnoException} */ (r.error).code;
    const message =
      code === 'ENOENT'
        ? MESSAGE_NO_BWRAP
        : `✗ cage: bubblewrap does not start (${String(code)}); the command was not run`;
    return { kind: 'no-start', message };
  }
  if (!writtenInside)
    return {
      kind: 'no-start',
      message: `✗ cage: bubblewrap does not start; the command was not run (${r.stderr.trim()})`,
    };
  return r.stdout.includes('Read-only file system')
    ? { kind: 'good', message: 'good' }
    : { kind: 'no-isolation', message: MESSAGE_TRIAL };
}

/**
 * The message of `verdictTrial`: `good` or the error message.
 * @param {{ error?: Error, stdout: string, stderr: string }} r
 * @param {boolean} writtenInside
 * @returns {'good' | string}
 */
export function judgeTrial(r, writtenInside) {
  return verdictTrial(r, writtenInside).message;
}

/**
 * Trial (AC-3): writing inside the worktree succeeds, writing in a system directory fails on a read-only file system.
 * `build` and `searchPath` exist for the test that runs the trial against a broken cage (R-PRIN-04).
 * Returns the kind and the message (tests-naar-vermogen AC-1); `trial` returns only the message.
 * @param {(worktree: string) => string[]} [build]
 * @param {string} [searchPath]
 * @returns {{ kind: 'good' | 'no-start' | 'no-isolation', message: string }}
 */
export function trialVerdict(build = bwrapArgs, searchPath = TRIAL_PATH) {
  const map = real(mkdtempSync(path.join(tmpdir(), 'kooi-proef-')));
  const existedAlready = existsSync(searchPath);
  try {
    const r = spawnSync('bwrap', [...build(map), '--', 'bash', '-c', `: > binnen && { : > ${searchPath}; } 2>&1`], {
      encoding: 'utf8',
      env: cageEnv(map, {}),
      timeout: DEFAULT_TIMEOUT,
      killSignal: 'SIGKILL',
    });
    return verdictTrial(r, existsSync(path.join(map, 'binnen')));
  } finally {
    if (!existedAlready && existsSync(searchPath)) rmSync(searchPath, { force: true });
    rmSync(map, { recursive: true, force: true });
  }
}

/**
 * The message of `trialVerdict`: `good` or the error message.
 * @param {(worktree: string) => string[]} [build]
 * @param {string} [searchPath]
 * @returns {'good' | string}
 */
export function trial(build = bwrapArgs, searchPath = TRIAL_PATH) {
  return trialVerdict(build, searchPath).message;
}

/** Throws when the cage does not shield; one trial per process. */
export function requireCage() {
  trialResult ??= trial();
  if (trialResult !== 'good') throw new Error(trialResult);
}

/**
 * Runs `command` with `bash -c` in the cage (AC-1). Throws on an invalid worktree, a cage that does not shield and on
 * the timeout (bubblewrap and all child processes are stopped then); otherwise the result, also with a status that is not 0.
 * @param {string} command
 * With `strict` /tmp, /run, /var/run, the home directory and XDG_RUNTIME_DIR are empty and read-only; only the worktree
 * and the volatile /dev stay writable, with TMPDIR on `<werkmap>/tmp` (spec pnpm-sandbox-installatie, AC-1).
 * @param {{ worktree: string, env?: Record<string, string>, timeout?: number, strict?: boolean }} options
 * @returns {{ status: number | null, stdout: string, stderr: string }}
 */
export function inKooi(command, { worktree, env = {}, timeout = DEFAULT_TIMEOUT, strict = false }) {
  const map = checkWorktree(worktree);
  requireCage();
  const r = run(map, command, { env, timeout, strict });
  if (r.error !== undefined) throw r.error;
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

// What dutchFlags returns: the flags of the word table, not names of this file.
const TRIAL_FLAG = '--proef';
const STRICT_FLAG = '--streng';
const WORKTREE_FLAG = '--werkmap';

/**
 * CLI: `--trial`, or `[--strict] --worktree <folder> -- <command>`; dutchFlags reads the English names from the shared word
 * table (sandboxCageFlags, AC-19). The table loads only here, so inKooi stays importable without rails/.
 * @param {string[]} raw
 */
async function main(raw) {
  try {
    const { dutchFlags, refuseBothNames } = await import('../../rails/hooks/lib/bilingual.mjs');
    // kooi refuses a repeated flag (`--trial` stands alone, a second `--strict` is not `--worktree`), so it also refuses
    // a boolean flag under both names (D23), before the proof can start.
    refuseBothNames('cage.mjs', raw, ['sandboxCageFlags']);
    const argv = dutchFlags('cage.mjs', raw, ['sandboxCageFlags']);
    const usage = 'usage: node scripts/kit/cage.mjs --trial | [--strict] --worktree <folder> -- <command>';
    if (argv[0] === TRIAL_FLAG) {
      if (argv.length !== 1) {
        console.error(usage);
        return 2;
      }
      requireCage();
      console.log('✓ kooi: the trial confines writes');
      return 0;
    }
    const strict = argv[0] === STRICT_FLAG;
    const rest = strict ? argv.slice(1) : argv;
    const separator = rest.indexOf('--');
    if (rest[0] !== WORKTREE_FLAG || rest[1] === undefined || separator !== 2 || rest.length < 4) {
      console.error(usage);
      return 2;
    }
    const r = inKooi(rest.slice(3).join(' '), { worktree: rest[1], strict });
    process.stdout.write(r.stdout);
    process.stderr.write(r.stderr);
    return r.status ?? 1;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
