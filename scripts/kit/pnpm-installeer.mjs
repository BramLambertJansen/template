// One install path for pnpm (spec pnpm-sandbox-installatie): the only place that starts pnpm for an installation.
// `worktree-install.mjs` (mode `werkmap`), `cloud-setup.sh` and `bootstrap.sh` (mode `setup`) call this module; this
// module never imports worktree-install.mjs. Checked in the strict cage (test/scripts/pnpm-installeer.test.ts), so that
// a new pnpm that writes outside the worktree stands out in gate:fast. Without dependencies, so that it runs on a bare Node.
import { spawn } from 'node:child_process';
import { lstatSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { constants, tmpdir, userInfo } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Codes in the output of pnpm that point to a network problem (spec pnpm-sandbox-installatie, "Reuse and UX").
const NETWERKFOUT = /ERR_PNPM_FETCH_|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN/;
// This many characters of the end of stdout and stderr `installeer` keeps to classify the error.
const STAART = 64 * 1024;
const GEBRUIK = 'gebruik: node scripts/kit/pnpm-installeer.mjs --modus werkmap|setup [--cloud]';

/**
 * @typedef {'werkmap' | 'setup'} InstallModus
 * @typedef {{ modus: InstallModus, cloud?: boolean }} InstallOpties
 * @typedef {{ command: 'pnpm', args: string[], env: Record<string, string> }} InstallCommando
 */

/**
 * Pure core: the pnpm command with all writable directories under `basis` (pnpm-sandbox/AC-4).
 * - `werkmap`: store (`--store-dir`) and cache (`--cache-dir`) as flags, data, cache, state and runtime via XDG under `basis`.
 *   Measured with pnpm 11.28.2 and 11.28.5: `pnpm install` accepts `--cache-dir` (not in `pnpm help install`) and
 *   `--state-dir` gives `Unknown option`. A CLI flag wins over a global pnpm config and an XDG variable does not;
 *   state has no flag and runs via XDG_STATE_HOME.
 * - `setup`: the normal store, cache and state (spec OV-1); only the store lock under `basis`.
 * - In both: on `install` pnpm 12 takes a store lock in `$XDG_RUNTIME_DIR/pnpm-store-operation-locks-<uid>`, and
 *   without that variable hard-coded in `/tmp` (ADR 0110, pnpm#16390). `installeer` creates the directory beforehand (measured with 12.21.0).
 * - `cloud`: `--config.confirm-modules-purge=false` as the last argument, so that pnpm without a TTY replaces an existing
 *   node_modules instead of aborting (spec cloud-werkmap-herstel AC-3).
 * @param {string} basis
 * @param {InstallOpties} opties
 * @returns {InstallCommando}
 */
export function pnpmInstallCommando(basis, { modus, cloud = false }) {
  const purge = cloud ? ['--config.confirm-modules-purge=false'] : [];
  const runtime = path.join(basis, 'xdg-run');
  if (modus === 'setup')
    return { command: 'pnpm', args: ['install', '--frozen-lockfile', ...purge], env: { XDG_RUNTIME_DIR: runtime } };
  return {
    command: 'pnpm',
    args: [
      'install',
      '--frozen-lockfile',
      '--package-import-method=copy',
      `--store-dir=${path.join(basis, 'store')}`,
      `--cache-dir=${path.join(basis, 'cache')}`,
      ...purge,
    ],
    env: {
      XDG_DATA_HOME: path.join(basis, 'data'),
      XDG_CACHE_HOME: path.join(basis, 'xdg-cache'),
      XDG_STATE_HOME: path.join(basis, 'xdg-state'),
      XDG_RUNTIME_DIR: runtime,
    },
  };
}

/** @param {string} pad */
function lstatOfNull(pad) {
  try {
    return lstatSync(pad);
  } catch {
    return null;
  }
}

/** Error when creating the base directory: `map` and `reden` go literally into the notice. */
class BasismapFout extends Error {
  /** @param {string} map @param {string} reden */
  constructor(map, reden) {
    super(`${map} niet aan te maken (${reden})`);
  }
}

/** @param {unknown} fout @returns {string} the reason without the path the notice already names */
function reden(fout) {
  if (!(fout instanceof Error)) return String(fout);
  return fout.message.split(',')[0] ?? fout.message;
}

/**
 * Own base directory under os.tmpdir() for mode `werkmap`, only for this user and reused between installations (the
 * store stays): created with mode 0700 and checked on reuse (real directory, no symlink, own uid, not
 * accessible to others), so that nobody can prepare the store.
 * @returns {string}
 */
export function veiligeBasismap() {
  const uid = process.getuid?.();
  const basis = path.join(tmpdir(), `pnpm-worktree-${uid ?? 'gebruiker'}`);
  try {
    mkdirSync(basis, { recursive: true, mode: 0o700 });
  } catch (fout) {
    throw new BasismapFout(basis, reden(fout));
  }
  const stat = lstatOfNull(basis);
  if (stat === null || !stat.isDirectory()) throw new BasismapFout(basis, 'geen gewone map');
  if (uid !== undefined && stat.uid !== uid) throw new BasismapFout(basis, 'van een andere gebruiker');
  if ((stat.mode & 0o077) !== 0) throw new BasismapFout(basis, 'toegankelijk voor anderen, verwacht mode 0700');
  return basis;
}

/**
 * The base directory per mode, with the cleanup action: `werkmap` reuses `veiligeBasismap()`, `setup` gets a new
 * `mkdtemp` under os.tmpdir() that goes away afterwards (only the lock is in it).
 * @param {InstallModus} modus
 * @returns {{ basis: string, opruimen: () => void }}
 */
function basismap(modus) {
  if (modus === 'werkmap') return { basis: veiligeBasismap(), opruimen: () => undefined };
  const voorvoegsel = path.join(tmpdir(), 'pnpm-setup-');
  try {
    const basis = mkdtempSync(voorvoegsel);
    return { basis, opruimen: () => rmSync(basis, { recursive: true, force: true }) };
  } catch (fout) {
    throw new BasismapFout(voorvoegsel, reden(fout));
  }
}

/**
 * The caller's environment without the variables that `uit` names.
 * @param {RegExp} uit
 * @returns {Record<string, string>}
 */
export function omgevingZonder(uit) {
  /** @type {Record<string, string>} */
  const env = {};
  for (const [naam, waarde] of Object.entries(process.env))
    if (waarde !== undefined && !uit.test(naam)) env[naam] = waarde;
  return env;
}

/**
 * Value of an environment variable of the caller, only when it is an absolute path; empty or relative counts as not set.
 * @param {string} naam
 * @returns {string | undefined}
 */
function absoluut(naam) {
  const waarde = process.env[naam];
  return waarde !== undefined && path.isAbsolute(waarde) ? waarde : undefined;
}

/**
 * mise keeps its installations under a data and a state directory. XDG_* can point to the base directory, so mise keeps
 * its own directories: the caller's value, else derived from the original XDG_* variable, else under $HOME.
 * @returns {Record<string, string>}
 */
export function miseMappen() {
  const thuis = absoluut('HOME') ?? userInfo().homedir;
  return {
    MISE_DATA_DIR:
      absoluut('MISE_DATA_DIR') ?? path.join(absoluut('XDG_DATA_HOME') ?? path.join(thuis, '.local/share'), 'mise'),
    MISE_STATE_DIR:
      absoluut('MISE_STATE_DIR') ?? path.join(absoluut('XDG_STATE_HOME') ?? path.join(thuis, '.local/state'), 'mise'),
  };
}

/**
 * The environment for pnpm without NODE_OPTIONS and the caller's npm_config_ and pnpm_config_ variables (those can
 * redirect the store, registry or scripts or preload code). `extra` wins, also over an existing XDG_RUNTIME_DIR.
 * @param {Record<string, string>} extra
 * @returns {Record<string, string>}
 */
export function pnpmOmgeving(extra) {
  return { ...omgevingZonder(/^((npm|pnpm)_config_|NODE_OPTIONS$)/i), ...miseMappen(), ...extra };
}

/**
 * The notice lines after a failed installation (spec pnpm-sandbox-installatie, "Reuse and UX", messages verbatim).
 * @param {number} status
 * @param {string} uitvoer the tail of stdout and stderr of pnpm
 * @param {boolean} cloud
 * @returns {string[]}
 */
export function foutmelding(status, uitvoer, cloud) {
  const kop = `✗ pnpm install mislukt (exit ${String(status)}):`;
  if (!NETWERKFOUT.test(uitvoer)) return [`${kop} zie de pnpm-fout hierboven → docs/ENVIRONMENT.md, Problemen.`];
  const regels = [`${kop} waarschijnlijk geen netwerk → docs/ENVIRONMENT.md, Problemen.`];
  if (cloud)
    regels.push('  → staat netwerktoegang van de omgeving op Trusted (claude.ai/code)? Is de proxy bereikbaar?');
  return regels;
}

/**
 * The stdio for pnpm: with a terminal pnpm inherits it (progress bar and colour), otherwise stdout and stderr run via the module,
 * which forwards them and keeps the tail to classify the error (pnpm-sandbox/AC-8).
 * @param {boolean} terminal
 * @returns {['inherit', 'inherit' | 'pipe', 'inherit' | 'pipe']}
 */
export function stdioVoor(terminal) {
  return terminal ? ['inherit', 'inherit', 'inherit'] : ['inherit', 'pipe', 'pipe'];
}

/** Signals the module catches during the run and passes to pnpm (spec pnpm-sandbox-installatie, "Signalen"). */
/** @type {NodeJS.Signals[]} */
const DOORGEGEVEN = ['SIGINT', 'SIGTERM', 'SIGHUP'];

/**
 * Catches SIGINT, SIGTERM and SIGHUP while pnpm runs and forwards them to `kind`; `stop()` removes the handlers and
 * returns the first caught signal (or null).
 * @param {import('node:child_process').ChildProcess} kind
 * @returns {{ stop: () => NodeJS.Signals | null }}
 */
function stuurSignalenDoor(kind) {
  /** @type {NodeJS.Signals | null} */
  let gevangen = null;
  /** @param {NodeJS.Signals} sig */
  const handler = (sig) => {
    gevangen ??= sig;
    kind.kill(sig);
  };
  for (const sig of DOORGEGEVEN) process.on(sig, handler);
  return {
    stop: () => {
      for (const sig of DOORGEGEVEN) process.off(sig, handler);
      return gevangen;
    },
  };
}

/**
 * @typedef {{ status: number, uitvoer: string } | { signaal: NodeJS.Signals } | { fout: Error }} PnpmUitslag
 */

/**
 * Starts pnpm in `process.cwd()`. Without a terminal the module forwards stdout and stderr at once and keeps the tail of both;
 * with a terminal pnpm inherits it and the tail stays empty. When pnpm stops by a signal, or the module caught one, the
 * result is that signal.
 * @param {InstallCommando} commando
 * @returns {Promise<PnpmUitslag>}
 */
function draaiPnpm({ command, args, env }) {
  return new Promise((klaar) => {
    const kind = spawn(command, args, {
      cwd: process.cwd(),
      stdio: stdioVoor(process.stdout.isTTY === true),
      env: pnpmOmgeving(env),
    });
    const signalen = stuurSignalenDoor(kind);
    let staart = '';
    /** @param {NodeJS.WriteStream} doel @returns {(stuk: Buffer) => void} */
    const door = (doel) => (stuk) => {
      doel.write(stuk);
      staart = (staart + stuk.toString('utf8')).slice(-STAART);
    };
    kind.stdout?.on('data', door(process.stdout));
    kind.stderr?.on('data', door(process.stderr));
    kind.on('error', (fout) => {
      signalen.stop();
      klaar({ fout });
    });
    kind.on('close', (status, sig) => {
      const signaal = signalen.stop() ?? sig;
      klaar(signaal === null ? { status: status ?? 1, uitvoer: staart } : { signaal });
    });
  });
}

/**
 * The exit code for a signal: 128 plus the signal number (spec pnpm-sandbox-installatie, "Reuse and UX").
 * @param {NodeJS.Signals} signaal
 * @returns {number}
 */
export function signaalExitcode(signaal) {
  return 128 + (constants.signals[signaal] ?? 0);
}

/**
 * Installs with pnpm in `process.cwd()` and returns the exit code of pnpm; 1 when the base directory cannot be created or
 * pnpm does not start (then pnpm did not start); 128 plus the signal number when pnpm or the module got a signal. The only place that starts pnpm for an installation (pnpm-sandbox/AC-5).
 * @param {InstallOpties} opties
 * @returns {Promise<number>}
 */
export async function installeer({ modus, cloud = false }) {
  let map;
  try {
    map = basismap(modus);
  } catch (fout) {
    console.error(`✗ pnpm-installeer: ${fout instanceof Error ? fout.message : String(fout)}; controleer TMPDIR`);
    return 1;
  }
  try {
    const commando = pnpmInstallCommando(map.basis, { modus, cloud });
    const runtime = commando.env['XDG_RUNTIME_DIR'] ?? path.join(map.basis, 'xdg-run');
    try {
      // pnpm does not create XDG_RUNTIME_DIR itself and then falls back to /tmp; 0700 like a real runtime directory.
      mkdirSync(runtime, { recursive: true, mode: 0o700 });
    } catch (fout) {
      console.error(`✗ pnpm-installeer: ${runtime} niet aan te maken (${reden(fout)}); controleer TMPDIR`);
      return 1;
    }
    const r = await draaiPnpm(commando);
    if ('fout' in r) {
      console.error(`✗ pnpm-installeer: pnpm ontbreekt of start niet (${r.fout.message}); zie scripts/bootstrap.sh`);
      return 1;
    }
    if ('signaal' in r) {
      console.error(`✗ pnpm install gestopt door ${r.signaal}`);
      return signaalExitcode(r.signaal);
    }
    if (r.status !== 0) for (const regel of foutmelding(r.status, r.uitvoer, cloud)) console.error(regel);
    return r.status;
  } finally {
    map.opruimen();
  }
}

/** Node's message when the word table itself is missing, not an import of it. */
const TABLE_MISSING = /Cannot find module '[^']*bilingual\.mjs'/;

/**
 * The word table (rails/hooks/lib/bilingual.mjs), loaded dynamically as in feiten.mjs: worktree-install.mjs imports
 * this module, and a copy of only scripts/kit/ without rails/ (the worktree-install tests) must keep working.
 * When the module is missing, null and only the Dutch words apply; every other error throws.
 * @returns {Promise<typeof import('../../rails/hooks/lib/bilingual.mjs') | null>}
 */
async function woordtabel() {
  try {
    return await import('../../rails/hooks/lib/bilingual.mjs');
  } catch (fout) {
    // Only when the table itself is missing; a missing import of the table throws (review deel G PR 2).
    if (
      fout instanceof Error &&
      'code' in fout &&
      fout.code === 'ERR_MODULE_NOT_FOUND' &&
      TABLE_MISSING.test(fout.message)
    )
      return null;
    throw fout;
  }
}
const TABEL = await woordtabel();

/**
 * The options from the CLI arguments, or null on an invalid call. `--mode` and `worktree` read as `--modus`
 * and `werkmap` (spec english-conversion-expand, AC-19 and AC-36); both flag names together throw an Error (AC-35).
 * @param {string[]} argv
 * @returns {InstallOpties | null}
 */
export function leesArgumenten(argv) {
  const [vlag, woord, ...rest] =
    TABEL === null ? argv : TABEL.dutchFlags('pnpm-installeer.mjs', argv, ['pnpmInstallFlags']);
  const modus = woord === undefined ? undefined : (TABEL?.canonical('pnpmInstallValues', woord) ?? woord);
  if (vlag !== '--modus' || (modus !== 'werkmap' && modus !== 'setup')) return null;
  if (rest.length > 1 || (rest.length === 1 && rest[0] !== '--cloud')) return null;
  return { modus, cloud: rest[0] === '--cloud' };
}

/**
 * CLI: `--modus werkmap|setup [--cloud]`.
 * @param {string[]} argv
 * @returns {Promise<number>}
 */
async function main(argv) {
  /** @type {InstallOpties | null} */
  let opties;
  try {
    opties = leesArgumenten(argv);
  } catch (fout) {
    console.error(fout instanceof Error ? fout.message : String(fout));
    return 2;
  }
  if (opties === null) {
    console.error(GEBRUIK);
    return 2;
  }
  return installeer(opties);
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
