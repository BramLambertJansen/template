// Cage for destructive and copied-in commands (ADR 0072, spec kooi): the command runs under bubblewrap with the whole
// file system read-only and one writable worktree under the temporary directory. The boundary is in the kernel, not in
// an analysis of the command text. Without a working cage nothing runs (fail closed, AC-3). Without dependencies.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PROEF_PAD = '/usr/.kooi-proef';
const STANDAARD_TIMEOUT = 30_000;
const PROC_ALLEEN_LEZEN = ['/proc/sys', '/proc/sysrq-trigger', '/proc/irq', '/proc/bus'];
export const MELDING_GEEN_BWRAP =
  '✗ kooi: bubblewrap ontbreekt; het commando is niet uitgevoerd → installeer het (scripts/bootstrap.sh lokaal, scripts/cloud-setup.sh in de cloud), zie docs/ENVIRONMENT.md';
export const MELDING_PROEF = '✗ kooi: de proef schreef buiten de werkmap; het commando is niet uitgevoerd';

/** @type {'goed' | string | null} */
let proefUitslag = null;

/** @param {string} p */
function echt(p) {
  return realpathSync(p);
}

/** @param {string} binnen @param {string} buiten */
function binnenIn(binnen, buiten) {
  const rel = path.relative(buiten, binnen);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

/**
 * The worktree must be a real subdirectory of the temporary directory (AC-2), and may not be or contain the repository,
 * the home directory or `/`.
 * @param {string} werkmap
 * @returns {string} the worktree after realpath
 */
export function controleerWerkmap(werkmap) {
  const map = echt(werkmap);
  const tmp = echt(tmpdir());
  if (tmp === '/')
    throw new Error('✗ kooi: de tijdelijke map van het systeem is /; zet TMPDIR op een echte tijdelijke map');
  if (!binnenIn(map, tmp)) throw new Error(`✗ kooi: werkmap ${map} is geen submap van ${tmp}`);
  for (const verboden of ['/', homedir(), ROOT]) {
    const v = existsSync(verboden) ? echt(verboden) : verboden;
    if (map === v || binnenIn(v, map)) throw new Error(`✗ kooi: werkmap ${map} is of bevat ${v}`);
  }
  return map;
}

/**
 * Directories of the toolchain under the home directory: visible again read-only after the empty home directory. Only the
 * install directory of mise and its fallback directory, the directory of this `node` and absolute PATH directories; a
 * relative PATH directory (`.`) would bring back the whole home directory.
 * @param {string} home
 */
function toolchainMappen(home) {
  const mappen = new Set();
  // mise-terugval: in the cloud scripts/cloud-setup.sh puts tools there and `mise link` points to them
  // (docs/ENVIRONMENT.md, "Invisible to mise"); without this bind the links resolve to an empty home directory in the
  // strict cage.
  const share = path.join(home, '.local', 'share');
  const kandidaten = [path.join(share, 'mise'), path.join(share, 'mise-terugval'), path.dirname(process.execPath)];
  for (const deel of (process.env['PATH'] ?? '').split(':')) if (path.isAbsolute(deel)) kandidaten.push(deel);
  for (const kandidaat of kandidaten) {
    if (!existsSync(kandidaat)) continue;
    const map = echt(kandidaat);
    if (binnenIn(map, home)) mappen.add(map);
  }
  for (const map of [...mappen])
    for (const ander of mappen) if (ander !== map && binnenIn(map, ander)) mappen.delete(map);
  return [...mappen].sort();
}

/**
 * The arguments of bubblewrap, in the order of AC-1: first everything read-only, then the empty directories, then the
 * toolchain, last the worktree. With `streng` (spec pnpm-sandbox-installatie) the empty directories then become read-only
 * too (`--remount-ro`, last: the binds of toolchain and worktree still need the tmpfs writable for their mount point).
 * Bubblewrap makes only that one mount point read-only, not the binds under it, so the worktree stays writable; outside
 * it only the volatile /dev.
 * @param {string} werkmap
 * @param {{ streng?: boolean }} [opties]
 * @returns {string[]}
 */
export function bwrapArgs(werkmap, opties = {}) {
  const home = existsSync(homedir()) ? echt(homedir()) : homedir();
  const leeg = ['/tmp', '/run', '/var/run', home];
  const runtime = process.env['XDG_RUNTIME_DIR'];
  if (runtime !== undefined && runtime !== '' && existsSync(runtime)) leeg.push(echt(runtime));
  const lege = [...new Set(leeg.filter((m) => existsSync(m)).map(echt))];
  const args = ['--ro-bind', '/', '/', '--dev', '/dev', '--proc', '/proc'];
  // A fresh /proc is writable for root, even without capabilities: sysctls such as kernel.core_pattern check only the
  // file permissions. The same parts that bubblewrap makes read-only without root, here too.
  for (const deel of PROC_ALLEEN_LEZEN) if (existsSync(deel)) args.push('--ro-bind', deel, deel);
  for (const map of lege) args.push('--tmpfs', map);
  for (const map of toolchainMappen(home)) args.push('--ro-bind', map, map);
  args.push('--bind', werkmap, werkmap);
  if (opties.streng === true) for (const map of lege) args.push('--remount-ro', map);
  args.push('--unshare-all', '--cap-drop', 'ALL', '--die-with-parent', '--new-session', '--chdir', werkmap);
  return args;
}

/** @param {string} werkmap @param {Record<string, string>} env @param {boolean} [streng] */
function omgeving(werkmap, env, streng = false) {
  // The directory of this `node` up front: a mise shim does not find its configuration in the cage (empty home directory).
  const pad = `${path.dirname(process.execPath)}:${process.env['PATH'] ?? '/usr/bin:/bin'}`;
  return { PATH: pad, ...env, HOME: werkmap, TMPDIR: streng ? path.join(werkmap, 'tmp') : '/tmp' };
}

/** @param {string} werkmap @param {string} commando @param {{ env: Record<string, string>, timeout: number, streng: boolean }} opties */
function draai(werkmap, commando, { env, timeout, streng }) {
  // With `streng` /tmp is read-only: TMPDIR becomes a directory in the worktree, which must exist before the start.
  if (streng) mkdirSync(path.join(werkmap, 'tmp'), { recursive: true });
  return spawnSync('bwrap', [...bwrapArgs(werkmap, { streng }), '--', 'bash', '-c', commando], {
    encoding: 'utf8',
    env: omgeving(werkmap, env, streng),
    timeout,
    killSignal: 'SIGKILL',
  });
}

/**
 * Verdict on the trial (AC-3): the trial wrote in the worktree and got `Read-only file system` on the system directory.
 * Besides the message the kind (tests-naar-vermogen AC-1): `start-niet` is an environment without a working bubblewrap,
 * `schermt-niet-af` a cage that runs but lets writes through outside the worktree.
 * @param {{ error?: Error, stdout: string, stderr: string }} r
 * @param {boolean} binnenGeschreven
 * @returns {{ soort: 'goed' | 'start-niet' | 'schermt-niet-af', melding: string }}
 */
export function oordeelProef(r, binnenGeschreven) {
  if (r.error !== undefined) {
    const code = /** @type {NodeJS.ErrnoException} */ (r.error).code;
    const melding =
      code === 'ENOENT'
        ? MELDING_GEEN_BWRAP
        : `✗ kooi: bubblewrap start niet (${String(code)}); het commando is niet uitgevoerd`;
    return { soort: 'start-niet', melding };
  }
  if (!binnenGeschreven)
    return {
      soort: 'start-niet',
      melding: `✗ kooi: bubblewrap start niet; het commando is niet uitgevoerd (${r.stderr.trim()})`,
    };
  return r.stdout.includes('Read-only file system')
    ? { soort: 'goed', melding: 'goed' }
    : { soort: 'schermt-niet-af', melding: MELDING_PROEF };
}

/**
 * The message of `oordeelProef`: `goed` or the error message.
 * @param {{ error?: Error, stdout: string, stderr: string }} r
 * @param {boolean} binnenGeschreven
 * @returns {'goed' | string}
 */
export function beoordeelProef(r, binnenGeschreven) {
  return oordeelProef(r, binnenGeschreven).melding;
}

/**
 * Trial (AC-3): writing inside the worktree succeeds, writing in a system directory fails on a read-only file system.
 * `bouw` and `pad` exist for the test that runs the trial against a broken cage (R-PRIN-04).
 * Returns the kind and the message (tests-naar-vermogen AC-1); `proef` returns only the message.
 * @param {(werkmap: string) => string[]} [bouw]
 * @param {string} [pad]
 * @returns {{ soort: 'goed' | 'start-niet' | 'schermt-niet-af', melding: string }}
 */
export function proefOordeel(bouw = bwrapArgs, pad = PROEF_PAD) {
  const map = echt(mkdtempSync(path.join(tmpdir(), 'kooi-proef-')));
  const bestondAl = existsSync(pad);
  try {
    const r = spawnSync('bwrap', [...bouw(map), '--', 'bash', '-c', `: > binnen && { : > ${pad}; } 2>&1`], {
      encoding: 'utf8',
      env: omgeving(map, {}),
      timeout: STANDAARD_TIMEOUT,
      killSignal: 'SIGKILL',
    });
    return oordeelProef(r, existsSync(path.join(map, 'binnen')));
  } finally {
    if (!bestondAl && existsSync(pad)) rmSync(pad, { force: true });
    rmSync(map, { recursive: true, force: true });
  }
}

/**
 * The message of `proefOordeel`: `goed` or the error message.
 * @param {(werkmap: string) => string[]} [bouw]
 * @param {string} [pad]
 * @returns {'goed' | string}
 */
export function proef(bouw = bwrapArgs, pad = PROEF_PAD) {
  return proefOordeel(bouw, pad).melding;
}

/** Throws when the cage does not shield; one trial per process. */
export function eisKooi() {
  proefUitslag ??= proef();
  if (proefUitslag !== 'goed') throw new Error(proefUitslag);
}

/**
 * Runs `commando` with `bash -c` in the cage (AC-1). Throws on an invalid worktree, a cage that does not shield and on
 * the timeout (bubblewrap and all child processes are stopped then); otherwise the result, also with a status that is not 0.
 * @param {string} commando
 * With `streng` /tmp, /run, /var/run, the home directory and XDG_RUNTIME_DIR are empty and read-only; only the worktree
 * and the volatile /dev stay writable, with TMPDIR on `<werkmap>/tmp` (spec pnpm-sandbox-installatie, AC-1).
 * @param {{ werkmap: string, env?: Record<string, string>, timeout?: number, streng?: boolean }} opties
 * @returns {{ status: number | null, stdout: string, stderr: string }}
 */
export function inKooi(commando, { werkmap, env = {}, timeout = STANDAARD_TIMEOUT, streng = false }) {
  const map = controleerWerkmap(werkmap);
  eisKooi();
  const r = draai(map, commando, { env, timeout, streng });
  if (r.error !== undefined) throw r.error;
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

/**
 * CLI: `--proef`, or `[--streng] --werkmap <map> -- <commando>`; dutchFlags reads the English names from the shared word
 * table (sandboxCageFlags, AC-19). The table loads only here, so inKooi stays importable without rails/.
 * @param {string[]} ruw
 */
async function main(ruw) {
  try {
    const { dutchFlags, refuseBothNames } = await import('../../rails/hooks/lib/bilingual.mjs');
    // kooi refuses a repeated flag (`--proef` stands alone, a second `--streng` is not `--werkmap`), so it also refuses
    // a boolean flag under both names (D23), before the proof can start.
    refuseBothNames('kooi.mjs', ruw, ['sandboxCageFlags']);
    const argv = dutchFlags('kooi.mjs', ruw, ['sandboxCageFlags']);
    const gebruik = 'gebruik: node scripts/kit/kooi.mjs --proef | [--streng] --werkmap <map> -- <commando>';
    if (argv[0] === '--proef') {
      if (argv.length !== 1) {
        console.error(gebruik);
        return 2;
      }
      eisKooi();
      console.log('✓ kooi: de proef schermt af');
      return 0;
    }
    const streng = argv[0] === '--streng';
    const rest = streng ? argv.slice(1) : argv;
    const scheiding = rest.indexOf('--');
    if (rest[0] !== '--werkmap' || rest[1] === undefined || scheiding !== 2 || rest.length < 4) {
      console.error(gebruik);
      return 2;
    }
    const r = inKooi(rest.slice(3).join(' '), { werkmap: rest[1], streng });
    process.stdout.write(r.stdout);
    process.stderr.write(r.stderr);
    return r.status ?? 1;
  } catch (fout) {
    console.error(fout instanceof Error ? fout.message : String(fout));
    return 1;
  }
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
