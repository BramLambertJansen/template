// One install path for pnpm (spec pnpm-sandbox-installatie): the only place that starts pnpm for an installation.
// `worktree-install.mjs` (mode `werkmap`), `cloud-setup.sh` and `bootstrap.sh` (mode `setup`) call this module; this
// module never imports worktree-install.mjs. Checked in the strict cage (test/scripts/pnpm-install.test.ts), so that
// a new pnpm that writes outside the worktree stands out in gate:fast. Without dependencies, so that it runs on a bare Node.
import { spawn } from 'node:child_process';
import { lstatSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { constants, tmpdir, userInfo } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { wordTable } from './word-table.mjs';

// Codes in the output of pnpm that point to a network problem (spec pnpm-sandbox-installatie, "Reuse and UX").
const NETWORK_ERROR = /ERR_PNPM_FETCH_|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN/;
// This many characters of the end of stdout and stderr `install` keeps to classify the error.
const TAIL = 64 * 1024;
const USAGE = 'usage: node scripts/kit/pnpm-install.mjs --mode worktree|setup [--cloud]';

/**
 * @typedef {'werkmap' | 'setup'} InstallMode
 * @typedef {{ mode: InstallMode, cloud?: boolean }} InstallOptions
 * @typedef {{ command: 'pnpm', args: string[], env: Record<string, string> }} InstallCommand
 */

/**
 * Pure core: the pnpm command with all writable directories under `base` (pnpm-sandbox/AC-4).
 * - `werkmap`: store (`--store-dir`) and cache (`--cache-dir`) as flags, data, cache, state and runtime via XDG under `base`.
 *   Measured with pnpm 11.28.2 and 11.28.5: `pnpm install` accepts `--cache-dir` (not in `pnpm help install`) and
 *   `--state-dir` gives `Unknown option`. A CLI flag wins over a global pnpm config and an XDG variable does not;
 *   state has no flag and runs via XDG_STATE_HOME.
 * - `setup`: the normal store, cache and state (spec OV-1); only the store lock under `base`.
 * - In both: on `install` pnpm 12 takes a store lock in `$XDG_RUNTIME_DIR/pnpm-store-operation-locks-<uid>`, and
 *   without that variable hard-coded in `/tmp` (ADR 0110, pnpm#16390). `install` creates the directory beforehand (measured with 12.21.0).
 * - `cloud`: `--config.confirm-modules-purge=false` as the last argument, so that pnpm without a TTY replaces an existing
 *   node_modules instead of aborting (spec cloud-werkmap-herstel AC-3).
 * @param {string} base
 * @param {InstallOptions} options
 * @returns {InstallCommand}
 */
export function pnpmInstallCommand(base, { mode, cloud = false }) {
  const purge = cloud ? ['--config.confirm-modules-purge=false'] : [];
  const runtime = path.join(base, 'xdg-run');
  if (mode === 'setup')
    return { command: 'pnpm', args: ['install', '--frozen-lockfile', ...purge], env: { XDG_RUNTIME_DIR: runtime } };
  return {
    command: 'pnpm',
    args: [
      'install',
      '--frozen-lockfile',
      '--package-import-method=copy',
      `--store-dir=${path.join(base, 'store')}`,
      `--cache-dir=${path.join(base, 'cache')}`,
      ...purge,
    ],
    env: {
      XDG_DATA_HOME: path.join(base, 'data'),
      XDG_CACHE_HOME: path.join(base, 'xdg-cache'),
      XDG_STATE_HOME: path.join(base, 'xdg-state'),
      XDG_RUNTIME_DIR: runtime,
    },
  };
}

/** @param {string} path */
function lstatOfNull(path) {
  try {
    return lstatSync(path);
  } catch {
    return null;
  }
}

/** Error when creating the base directory: `map` and `reason` go literally into the notice. */
class BaseDirError extends Error {
  /** @param {string} map @param {string} reason */
  constructor(map, reason) {
    super(`${map} cannot be created (${reason})`);
  }
}

/** @param {unknown} error @returns {string} the reason without the path the notice already names */
function reason(error) {
  if (!(error instanceof Error)) return String(error);
  return error.message.split(',')[0] ?? error.message;
}

/**
 * Own base directory under os.tmpdir() for mode `werkmap`, only for this user and reused between installations (the
 * store stays): created with mode 0700 and checked on reuse (real directory, no symlink, own uid, not
 * accessible to others), so that nobody can prepare the store.
 * @returns {string}
 */
export function safeBaseDir() {
  const uid = process.getuid?.();
  const base = path.join(tmpdir(), `pnpm-worktree-${uid ?? 'gebruiker'}`);
  try {
    mkdirSync(base, { recursive: true, mode: 0o700 });
  } catch (error) {
    throw new BaseDirError(base, reason(error));
  }
  const stat = lstatOfNull(base);
  if (stat === null || !stat.isDirectory()) throw new BaseDirError(base, 'no regular directory');
  if (uid !== undefined && stat.uid !== uid) throw new BaseDirError(base, 'owned by another user');
  if ((stat.mode & 0o077) !== 0) throw new BaseDirError(base, 'accessible to others, expected mode 0700');
  return base;
}

/**
 * The base directory per mode, with the cleanup action: `werkmap` reuses `safeBaseDir()`, `setup` gets a new
 * `mkdtemp` under os.tmpdir() that goes away afterwards (only the lock is in it).
 * @param {InstallMode} mode
 * @returns {{ base: string, cleanUp: () => void }}
 */
function baseDir(mode) {
  if (mode === 'werkmap') return { base: safeBaseDir(), cleanUp: () => undefined };
  const prefix = path.join(tmpdir(), 'pnpm-setup-');
  try {
    const base = mkdtempSync(prefix);
    return { base, cleanUp: () => rmSync(base, { recursive: true, force: true }) };
  } catch (error) {
    throw new BaseDirError(prefix, reason(error));
  }
}

/**
 * The caller's environment without the variables that `out` names.
 * @param {RegExp} out
 * @returns {Record<string, string>}
 */
export function envWithout(out) {
  /** @type {Record<string, string>} */
  const env = {};
  for (const [name, value] of Object.entries(process.env))
    if (value !== undefined && !out.test(name)) env[name] = value;
  return env;
}

/**
 * Value of an environment variable of the caller, only when it is an absolute path; empty or relative counts as not set.
 * @param {string} name
 * @returns {string | undefined}
 */
function absolute(name) {
  const value = process.env[name];
  return value !== undefined && path.isAbsolute(value) ? value : undefined;
}

/**
 * mise keeps its installations under a data and a state directory. XDG_* can point to the base directory, so mise keeps
 * its own directories: the caller's value, else derived from the original XDG_* variable, else under $HOME.
 * @returns {Record<string, string>}
 */
export function miseDirs() {
  const home = absolute('HOME') ?? userInfo().homedir;
  return {
    MISE_DATA_DIR:
      absolute('MISE_DATA_DIR') ?? path.join(absolute('XDG_DATA_HOME') ?? path.join(home, '.local/share'), 'mise'),
    MISE_STATE_DIR:
      absolute('MISE_STATE_DIR') ?? path.join(absolute('XDG_STATE_HOME') ?? path.join(home, '.local/state'), 'mise'),
  };
}

/**
 * The environment for pnpm without NODE_OPTIONS and the caller's npm_config_ and pnpm_config_ variables (those can
 * redirect the store, registry or scripts or preload code). `extra` wins, also over an existing XDG_RUNTIME_DIR.
 * @param {Record<string, string>} extra
 * @returns {Record<string, string>}
 */
export function pnpmEnv(extra) {
  return { ...envWithout(/^((npm|pnpm)_config_|NODE_OPTIONS$)/i), ...miseDirs(), ...extra };
}

/**
 * The notice lines after a failed installation (spec pnpm-sandbox-installatie, "Reuse and UX", messages verbatim).
 * @param {number} status
 * @param {string} output the tail of stdout and stderr of pnpm
 * @param {boolean} cloud
 * @returns {string[]}
 */
export function errorMessage(status, output, cloud) {
  const heading = `✗ pnpm install failed (exit ${String(status)}):`;
  if (!NETWORK_ERROR.test(output)) return [`${heading} see the pnpm error above → docs/ENVIRONMENT.md, Problemen.`];
  const lines = [`${heading} probably no network → docs/ENVIRONMENT.md, Problemen.`];
  if (cloud)
    lines.push('  → is the network access of the environment set to Trusted (claude.ai/code)? Is the proxy reachable?');
  return lines;
}

/**
 * The stdio for pnpm: with a terminal pnpm inherits it (progress bar and colour), otherwise stdout and stderr run via the module,
 * which forwards them and keeps the tail to classify the error (pnpm-sandbox/AC-8).
 * @param {boolean} terminal
 * @returns {['inherit', 'inherit' | 'pipe', 'inherit' | 'pipe']}
 */
export function stdioFor(terminal) {
  return terminal ? ['inherit', 'inherit', 'inherit'] : ['inherit', 'pipe', 'pipe'];
}

/** Signals the module catches during the run and passes to pnpm (spec pnpm-sandbox-installatie, "Signalen"). */
/** @type {NodeJS.Signals[]} */
const PASSED_ON = ['SIGINT', 'SIGTERM', 'SIGHUP'];

/**
 * Catches SIGINT, SIGTERM and SIGHUP from creation until `stop()`, so the handlers cover the whole lifetime of the base
 * directory. `attach(kind)` forwards signals to pnpm; `stop()` removes the handlers and returns the first caught
 * signal (or null).
 * @typedef {{
 *   attach: (kind: import('node:child_process').ChildProcess) => void,
 *   caught: () => NodeJS.Signals | null,
 *   stop: () => NodeJS.Signals | null,
 * }} SignalCatcher
 * @returns {SignalCatcher}
 */
function createSignalCatcher() {
  /** @type {NodeJS.Signals | null} */
  let caught = null;
  /** @type {import('node:child_process').ChildProcess | null} */
  let kind = null;
  /** @param {NodeJS.Signals} sig */
  const handler = (sig) => {
    caught ??= sig;
    kind?.kill(sig);
  };
  for (const sig of PASSED_ON) process.on(sig, handler);
  return {
    attach: (child) => {
      kind = child;
    },
    caught: () => caught,
    stop: () => {
      for (const sig of PASSED_ON) process.off(sig, handler);
      return caught;
    },
  };
}

/**
 * @typedef {{ status: number, output: string } | { signal: NodeJS.Signals } | { error: Error }} PnpmResult
 */

/**
 * Starts pnpm in `process.cwd()`. Without a terminal the module forwards stdout and stderr at once and keeps the tail of both;
 * with a terminal pnpm inherits it and the tail stays empty. When pnpm stops by a signal, or the module caught one, the
 * result is that signal.
 * @param {InstallCommand} command
 * @param {SignalCatcher} catcher
 * @returns {Promise<PnpmResult>}
 */
function runPnpm({ command, args, env }, catcher) {
  return new Promise((done) => {
    const kind = spawn(command, args, {
      cwd: process.cwd(),
      stdio: stdioFor(process.stdout.isTTY === true),
      env: pnpmEnv(env),
    });
    catcher.attach(kind);
    let tail = '';
    /** @param {NodeJS.WriteStream} target @returns {(piece: Buffer) => void} */
    const by = (target) => (piece) => {
      target.write(piece);
      tail = (tail + piece.toString('utf8')).slice(-TAIL);
    };
    kind.stdout?.on('data', by(process.stdout));
    kind.stderr?.on('data', by(process.stderr));
    kind.on('error', (error) => done({ error }));
    kind.on('close', (status, sig) => {
      const signal = catcher.caught() ?? sig;
      done(signal === null ? { status: status ?? 1, output: tail } : { signal });
    });
  });
}

/**
 * The exit code for a signal: 128 plus the signal number (spec pnpm-sandbox-installatie, "Reuse and UX").
 * @param {NodeJS.Signals} signal
 * @returns {number}
 */
export function signalExitcode(signal) {
  return 128 + (constants.signals[signal] ?? 0);
}

/**
 * Installs with pnpm in `process.cwd()` and returns the exit code of pnpm; 1 when the base directory cannot be created or
 * pnpm does not start (then pnpm did not start); 128 plus the signal number when pnpm or the module got a signal. The only place that starts pnpm for an installation (pnpm-sandbox/AC-5).
 * @param {InstallOptions} options
 * @returns {Promise<number>}
 */
export async function install({ mode, cloud = false }) {
  // Registered before the base directory exists and removed after its cleanup, so no signal falls in between.
  const catcher = createSignalCatcher();
  try {
    let map;
    try {
      map = baseDir(mode);
    } catch (error) {
      console.error(`✗ pnpm-installeer: ${error instanceof Error ? error.message : String(error)}; check TMPDIR`);
      return 1;
    }
    try {
      return await installIn(map.base, { mode, cloud }, catcher);
    } finally {
      map.cleanUp();
    }
  } finally {
    catcher.stop();
  }
}

/**
 * The installation in an existing base directory; the exit code as for `install`.
 * @param {string} base
 * @param {InstallOptions} options
 * @param {SignalCatcher} catcher
 * @returns {Promise<number>}
 */
async function installIn(base, { mode, cloud = false }, catcher) {
  const command = pnpmInstallCommand(base, { mode, cloud });
  const runtime = command.env['XDG_RUNTIME_DIR'] ?? path.join(base, 'xdg-run');
  try {
    // pnpm does not create XDG_RUNTIME_DIR itself and then falls back to /tmp; 0700 like a real runtime directory.
    mkdirSync(runtime, { recursive: true, mode: 0o700 });
  } catch (error) {
    console.error(`✗ pnpm-installeer: ${runtime} cannot be created (${reason(error)}); check TMPDIR`);
    return 1;
  }
  const r = await runPnpm(command, catcher);
  if ('error' in r) {
    console.error(
      `✗ pnpm-installeer: pnpm is missing or does not start (${r.error.message}); see scripts/bootstrap.sh`,
    );
    return 1;
  }
  if ('signal' in r) {
    console.error(`✗ pnpm install stopped by ${r.signal}`);
    return signalExitcode(r.signal);
  }
  if (r.status !== 0) for (const line of errorMessage(r.status, r.output, cloud)) console.error(line);
  return r.status;
}

const TABLE = await wordTable();

/**
 * The options from the CLI arguments, or null on an invalid call. `--mode` and `worktree` read as `--modus`
 * and `werkmap` (spec english-conversion-expand, AC-19 and AC-36); both flag names together throw an Error (AC-35).
 * @param {string[]} argv
 * @returns {InstallOptions | null}
 */
export function readArgs(argv) {
  const [flag = '', word = '', ...rest] =
    TABLE === null ? argv : TABLE.dutchFlags('pnpm-install.mjs', argv, ['pnpmInstallFlags']);
  // `--mode` and `worktree` count here too: a copy without the word table has to read the documented call.
  const mode = word === 'worktree' ? 'werkmap' : (TABLE?.canonical('pnpmInstallValues', word) ?? word);
  if (!['--modus', '--mode'].includes(flag) || (mode !== 'werkmap' && mode !== 'setup')) return null;
  if (rest.length > 1 || (rest.length === 1 && rest[0] !== '--cloud')) return null;
  return { mode, cloud: rest[0] === '--cloud' };
}

/**
 * CLI: `--mode worktree|setup [--cloud]`.
 * @param {string[]} argv
 * @returns {Promise<number>}
 */
async function main(argv) {
  /** @type {InstallOptions | null} */
  let options;
  try {
    options = readArgs(argv);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 2;
  }
  if (options === null) {
    console.error(USAGE);
    return 2;
  }
  return install(options);
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
