// Kooi voor destructieve en overgenomen commando's (ADR 0072, spec kooi): het commando draait onder bubblewrap met het hele
// bestandssysteem alleen-lezen en één schrijfbare werkmap onder de tijdelijke map. De grens ligt in de kernel, niet in een
// analyse van de commandotekst. Zonder werkende kooi draait niets (dicht vallen, AC-3). Zonder dependencies.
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
 * De werkmap moet een echte submap van de tijdelijke map zijn (AC-2), en mag de repository, de thuismap of `/` niet zijn of bevatten.
 * @param {string} werkmap
 * @returns {string} de werkmap na realpath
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
 * Mappen van de toolchain onder de thuismap: weer alleen-lezen zichtbaar na de lege thuismap. Alleen de installatiemap van
 * mise en zijn terugvalmap, de map van deze `node` en absolute PATH-mappen; een relatieve PATH-map (`.`) zou de hele thuismap terugbrengen.
 * @param {string} home
 */
function toolchainMappen(home) {
  const mappen = new Set();
  // mise-terugval: in de cloud zet scripts/cloud-setup.sh tools daar neer en `mise link` wijst ernaar (docs/ENVIRONMENT.md,
  // "Voor mise onzichtbaar"); zonder deze bind lossen de links in de strenge kooi naar een lege thuismap op.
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
 * De argumenten van bubblewrap, in de volgorde van AC-1: eerst alles alleen-lezen, dan de lege mappen, dan de toolchain, als
 * laatste de werkmap. Met `streng` (spec pnpm-sandbox-installatie) worden de lege mappen daarna ook alleen-lezen
 * (`--remount-ro`, als laatste: de binds van toolchain en werkmap hebben de tmpfs nog schrijfbaar nodig voor hun
 * koppelpunt). Bubblewrap maakt alleen dat ene koppelpunt alleen-lezen, niet de binds eronder, dus de werkmap blijft
 * schrijfbaar; daarbuiten alleen het vluchtige /dev.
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
  // Een verse /proc is schrijfbaar voor root, ook zonder capabilities: sysctl's zoals kernel.core_pattern toetsen alleen de
  // bestandsrechten. Dezelfde delen die bubblewrap zonder root alleen-lezen maakt, hier ook.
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
  // De map van deze `node` vooraan: een mise-shim vindt zijn configuratie in de kooi niet (lege thuismap).
  const pad = `${path.dirname(process.execPath)}:${process.env['PATH'] ?? '/usr/bin:/bin'}`;
  return { PATH: pad, ...env, HOME: werkmap, TMPDIR: streng ? path.join(werkmap, 'tmp') : '/tmp' };
}

/** @param {string} werkmap @param {string} commando @param {{ env: Record<string, string>, timeout: number, streng: boolean }} opties */
function draai(werkmap, commando, { env, timeout, streng }) {
  // Met `streng` is /tmp alleen-lezen: TMPDIR wordt een map in de werkmap, die er vóór de start moet zijn.
  if (streng) mkdirSync(path.join(werkmap, 'tmp'), { recursive: true });
  return spawnSync('bwrap', [...bwrapArgs(werkmap, { streng }), '--', 'bash', '-c', commando], {
    encoding: 'utf8',
    env: omgeving(werkmap, env, streng),
    timeout,
    killSignal: 'SIGKILL',
  });
}

/**
 * Oordeel over de proef (AC-3): de proef schreef in de werkmap en kreeg op de systeemmap `Read-only file system`.
 * Naast de melding de soort (tests-naar-vermogen AC-1): `start-niet` is een omgeving zonder werkende bubblewrap,
 * `schermt-niet-af` een kooi die draait maar buiten de werkmap laat schrijven.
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
 * De melding van `oordeelProef`: `goed` of de foutmelding.
 * @param {{ error?: Error, stdout: string, stderr: string }} r
 * @param {boolean} binnenGeschreven
 * @returns {'goed' | string}
 */
export function beoordeelProef(r, binnenGeschreven) {
  return oordeelProef(r, binnenGeschreven).melding;
}

/**
 * Proef (AC-3): binnen de werkmap schrijven lukt, in een systeemmap schrijven faalt op een alleen-lezen bestandssysteem.
 * `bouw` en `pad` zijn er voor de test die de proef tegen een kapotte kooi draait (R-PRINC-04).
 * Geeft de soort en de melding (tests-naar-vermogen AC-1); `proef` geeft alleen de melding.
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
 * De melding van `proefOordeel`: `goed` of de foutmelding.
 * @param {(werkmap: string) => string[]} [bouw]
 * @param {string} [pad]
 * @returns {'goed' | string}
 */
export function proef(bouw = bwrapArgs, pad = PROEF_PAD) {
  return proefOordeel(bouw, pad).melding;
}

/** Gooit als de kooi niet afschermt; één proef per proces. */
export function eisKooi() {
  proefUitslag ??= proef();
  if (proefUitslag !== 'goed') throw new Error(proefUitslag);
}

/**
 * Draait `commando` met `bash -c` in de kooi (AC-1). Gooit bij een ongeldige werkmap, een kooi die niet afschermt en bij de
 * timeout (bubblewrap en alle kindprocessen zijn dan gestopt); anders de uitslag, ook bij een status die niet 0 is.
 * @param {string} commando
 * Met `streng` zijn /tmp, /run, /var/run, de thuismap en XDG_RUNTIME_DIR leeg en alleen-lezen; schrijfbaar blijven
 * alleen de werkmap en het vluchtige /dev, met TMPDIR op `<werkmap>/tmp` (spec pnpm-sandbox-installatie, AC-1).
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
