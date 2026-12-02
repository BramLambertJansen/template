// Toolchain van de branch-pin voor de git-hooks (spec pin-toolchain, leerpunt #1087). Een branch die de Node- of pnpm-pin
// verhoogt, heeft in een cloudsessie nog de toolchain van main op PATH, en ~/.local is daar alleen-lezen. Dit commando haalt
// de pin naar .toolchain/ in de werkmap, met inhoudscontrole; scripts/kit/hook-toolchain.sh (het rc-bestand van lefthook)
// zet die toolchain vóór op PATH zolang hij bij de pin hoort.
//   node scripts/kit/pin-toolchain.mjs                      halen (of melden dat het niet nodig is)
//   node scripts/kit/pin-toolchain.mjs pad                  het bin/-pad van de geldige toolchain, anders niets; altijd exit 0
//   node scripts/kit/pin-toolchain.mjs exec -- <cmd> [args] een commando met die toolchain vóór op PATH
// Alleen `node:`-modules: het draait juist op de verkeerde Node.
import { execFile, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmSync,
  rmdirSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { PNPM_TIMEOUT_MS, nodePin, passend, pnpmPinRuw } from './toolchain.mjs';

/** @typedef {{ exit: number, stdout: string, stderr: string }} Uitslag */
/** @typedef {{ status: number | null, stdout: string, stderr: string }} TarUitslag */
/**
 * @typedef {{
 *   root: string,
 *   download: (url: string) => Promise<Buffer>,
 *   tar: (args: string[]) => TarUitslag,
 *   nodeVersion: string,
 *   pnpmVersie: () => string | null,
 *   platform: string,
 *   arch: string,
 *   pid: number,
 * }} HaalDeps
 */
/** @typedef {{ node: string, pnpm: string }} Pins */
/** @typedef {{ platform: string, arch: string }} Doelplek */
/** @typedef {{ naam: string, bytes: Buffer }} Archief */
/** @typedef {{ node: Archief, pnpm: Archief, sha256: string, integriteit: string }} Bron */

const MAP = '.toolchain';
const VERSIE = /^\d+\.\d+\.\d+$/;
const ARCHS = ['x64', 'arm64'];
/** Een staging-map die jonger is, kan van een lopende run zijn (spec, Ontwerp 1h). */
const UUR_MS = 3_600_000;
const ONVEILIG = '(absoluut pad, .., link naar buiten, hardlink of speciaal bestand); niets geïnstalleerd';
const REGISTRY = 'registry.npmjs.org';
const NIET_BEREIKBAAR =
  'in de cloud: draai dit commando met nodejs.org en registry.npmjs.org als toegestane hosts, zie docs/ENVIRONMENT.md, Problemen';
// sh-wrapper: leidt zijn map af uit $0, zodat hij na de hernoeming van de staging-map blijft werken (spec, Ontwerp 1e).
const PNPM_WRAPPER = '#!/bin/sh\nd=$(dirname "$0")\nexec "$d/node" "$d/../pnpm/bin/pnpm.cjs" "$@"\n';

/** Een melding die het commando stopt; `message` is de ✗-regel. */
class Stop extends Error {}

/** @param {string} tekst @returns {Uitslag} */
const ok = (tekst) => ({ exit: 0, stdout: tekst, stderr: '' });

/**
 * De pins uit mise.toml en package.json, ongecontroleerd.
 * @param {string} root
 */
function leesPins(root) {
  const mise = path.join(root, 'mise.toml');
  return { node: nodePin(existsSync(mise) ? readFileSync(mise, 'utf8') : '') ?? '', pnpm: pnpmPinRuw(root) ?? '' };
}

/**
 * Elke pin moet x.y.z zijn vóór hij in een URL of pad komt (spec, Ontwerp 1).
 * @param {string} root
 * @returns {Pins}
 */
function controleerPins(root) {
  const pins = leesPins(root);
  for (const tool of /** @type {const} */ (['node', 'pnpm']))
    if (!VERSIE.test(pins[tool])) throw new Stop(`✗ pin ${tool} "${pins[tool]}" is geen x.y.z-versie; niets gehaald`);
  return pins;
}

/**
 * Wat er op `.toolchain` staat, zonder symlinks te volgen.
 * @param {string} root
 * @returns {'geen' | 'map' | 'onveilig'}
 */
function mapStaat(root) {
  try {
    const stat = lstatSync(path.join(root, MAP));
    return stat.isDirectory() ? 'map' : 'onveilig';
  } catch {
    return 'geen';
  }
}

/** @param {Pins} pins @param {Doelplek} plek */
const doelNaam = (pins, plek) => `pin-${pins.node}-${pins.pnpm}-${plek.platform}-${plek.arch}`;

/**
 * Geldig (spec, Ontwerp 1g): een gewone map met pin.json voor deze pins en plek, en bin/node en bin/pnpm.
 * @param {string} doel
 * @param {Pins} pins
 * @param {Doelplek} plek
 */
function isGeldig(doel, pins, plek) {
  try {
    if (!lstatSync(doel).isDirectory()) return false;
    /** @type {unknown} */
    const json = JSON.parse(readFileSync(path.join(doel, 'pin.json'), 'utf8'));
    if (typeof json !== 'object' || json === null) return false;
    const verwacht = { node: pins.node, pnpm: pins.pnpm, platform: plek.platform, arch: plek.arch };
    const klopt = Object.entries(verwacht).every(([sleutel, waarde]) => Reflect.get(json, sleutel) === waarde);
    return klopt && existsSync(path.join(doel, 'bin/node')) && existsSync(path.join(doel, 'bin/pnpm'));
  } catch {
    return false;
  }
}

/**
 * Subcommando `pad` (spec, Ontwerp 1i): één regel met het bin/-pad van de geldige toolchain, anders niets op stdout en, als
 * `.toolchain/` bestaat, de !-regel op stderr. Altijd exit 0: het rc-bestand van lefthook mag nooit falen.
 * @param {{ root: string } & Doelplek} deps
 * @returns {Uitslag}
 */
export function pad({ root, platform, arch }) {
  const leeg = { exit: 0, stdout: '', stderr: '' };
  if (mapStaat(root) !== 'map') return leeg;
  const pins = leesPins(root);
  const geldigePins = VERSIE.test(pins.node) && VERSIE.test(pins.pnpm);
  const doel = path.join(root, MAP, doelNaam(pins, { platform, arch }));
  if (geldigePins && isGeldig(doel, pins, { platform, arch })) return ok(`${path.join(doel, 'bin')}\n`);
  // Een ongeldige pin komt hier alleen als tekst in de melding, op één regel; nooit in een pad dat de hook gebruikt.
  const toon = (/** @type {string} */ pin) => JSON.stringify(pin).slice(1, -1);
  return {
    exit: 0,
    stdout: '',
    stderr: `! .toolchain/ hoort niet bij de pin (Node ${toon(pins.node)}, pnpm ${toon(pins.pnpm)}); de git-hooks gebruiken PATH. Opnieuw: node scripts/kit/pin-toolchain.mjs\n`,
  };
}

/**
 * Opruimen (spec, Ontwerp 1h): doelmappen voor andere pins en staging-mappen ouder dan een uur; een lege map verdwijnt.
 * @param {string} map
 * @param {string | null} houd de doelmap die blijft
 */
function ruimOp(map, houd) {
  if (!existsSync(map)) return;
  for (const naam of readdirSync(map)) {
    const volledig = path.join(map, naam);
    const oud = naam.startsWith('.tmp-') && Date.now() - lstatSync(volledig).mtimeMs > UUR_MS;
    if (naam !== houd && (naam.startsWith('pin-') || oud)) rmSync(volledig, { recursive: true, force: true });
  }
  verwijderLeeg(map);
}

/** @param {string} map */
function verwijderLeeg(map) {
  if (existsSync(map) && readdirSync(map).length === 0) rmdirSync(map);
}

/**
 * @param {HaalDeps} deps
 * @param {string} url
 */
async function download(deps, url) {
  try {
    return await deps.download(url);
  } catch (fout) {
    const reden = (fout instanceof Error ? fout.message : String(fout)).replace(/\s+/g, ' ').trim();
    throw new Stop(`✗ ${url} niet bereikbaar (${reden}); ${NIET_BEREIKBAAR}`);
  }
}

/**
 * Node-archief met de SHA256 uit SHASUMS256.txt van dezelfde release (spec, Ontwerp 1a).
 * @param {HaalDeps} deps
 * @param {string} pin
 */
async function haalNode(deps, pin) {
  const naam = `node-v${pin}-linux-${deps.arch}.tar.gz`;
  const basis = `https://nodejs.org/dist/v${pin}`;
  const sums = (await download(deps, `${basis}/SHASUMS256.txt`)).toString('utf8');
  const bytes = await download(deps, `${basis}/${naam}`);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const regel = sums.split('\n').find((r) => /^[0-9a-f]{64}\s+\*?(.+)$/.exec(r.trim())?.[1] === naam);
  if (regel === undefined || regel.trim().slice(0, 64) !== sha256)
    throw new Stop(`✗ checksum van ${naam} klopt niet of ontbreekt in SHASUMS256.txt; niets geïnstalleerd`);
  return { archief: { naam, bytes }, sha256 };
}

/**
 * Het versiedocument van pnpm: tarball op registry.npmjs.org, sha512-integriteit, geen dependencies (spec, Ontwerp 1b).
 * @param {Buffer} bytes
 * @param {string} pin
 */
function leesVersiedocument(bytes, pin) {
  /** @type {unknown} */
  let doc;
  try {
    doc = JSON.parse(bytes.toString('utf8'));
  } catch {
    doc = null;
  }
  const dist = veld(doc, 'dist');
  const tarball = veld(dist, 'tarball');
  const integriteit = veld(dist, 'integrity');
  if (typeof tarball !== 'string' || typeof integriteit !== 'string')
    throw new Stop(`✗ het versiedocument van pnpm ${pin} mist dist.tarball of dist.integrity; niets geïnstalleerd`);
  const deps = veld(doc, 'dependencies');
  if (typeof deps === 'object' && deps !== null && Object.keys(deps).length > 0)
    throw new Stop(
      `✗ het versiedocument van pnpm ${pin} heeft dependencies; pnpm hoort één bundel te zijn; niets geïnstalleerd`,
    );
  if (!opRegistry(tarball))
    throw new Stop(
      `✗ dist.tarball van pnpm ${pin} staat niet op https://${REGISTRY} (${tarball}); niets geïnstalleerd`,
    );
  return { tarball, integriteit };
}

/**
 * Een veld van een JSON-object, of undefined.
 * @param {unknown} waarde
 * @param {string} sleutel
 * @returns {unknown}
 */
function veld(waarde, sleutel) {
  return typeof waarde === 'object' && waarde !== null ? Reflect.get(waarde, sleutel) : undefined;
}

/** @param {string} url */
function opRegistry(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && u.hostname === REGISTRY;
  } catch {
    return false;
  }
}

/**
 * @param {HaalDeps} deps
 * @param {string} pin
 */
async function haalPnpm(deps, pin) {
  const doc = await download(deps, `https://${REGISTRY}/pnpm/${pin}`);
  const { tarball, integriteit } = leesVersiedocument(doc, pin);
  const bytes = await download(deps, tarball);
  const sha512 = `sha512-${createHash('sha512').update(bytes).digest('base64')}`;
  if (!integriteit.split(/\s+/).includes(sha512))
    throw new Stop(
      `✗ integriteit van pnpm-${pin}.tgz klopt niet (dist.integrity van ${REGISTRY}); niets geïnstalleerd`,
    );
  return { archief: { naam: `pnpm-${pin}.tgz`, bytes }, integriteit: sha512 };
}

/**
 * Alle downloads en inhoudscontroles, vóór er iets op schijf komt (spec, Ontwerp 1d: eerst de hash).
 * @param {HaalDeps} deps
 * @param {Pins} pins
 * @returns {Promise<Bron>}
 */
async function haalBron(deps, pins) {
  const node = await haalNode(deps, pins.node);
  const pnpm = await haalPnpm(deps, pins.pnpm);
  return { node: node.archief, pnpm: pnpm.archief, sha256: node.sha256, integriteit: pnpm.integriteit };
}

const LIJSTREGEL = /^(\S)\S{9}\s+\S+\s+\S+\s+\d{4}-\d\d-\d\d \d\d:\d\d(?::\d\d)?\s(.*)$/;

/**
 * Het onveilige pad in één regel van `tar -tvzf`, of null. Weigert alles behalve gewone bestanden, mappen en symlinks binnen
 * de bovenste map; een regel die niet te lezen is, geldt als onveilig.
 * @param {string} regel
 * @returns {string | null}
 */
function onveiligeEntry(regel) {
  const delen = LIJSTREGEL.exec(regel);
  if (delen === null) return regel;
  const [, soort = '', rest = ''] = delen;
  if (!['-', 'd', 'l'].includes(soort)) return rest;
  const delenLink = soort === 'l' ? rest.split(' -> ') : [rest];
  // Een naam of doel met ' -> ' maakt de regel dubbelzinnig: dan weigeren in plaats van raden.
  if (delenLink.length > (soort === 'l' ? 2 : 1)) return rest;
  const [naam = '', doel] = delenLink;
  if (onveiligPad(naam.replace(/\/$/, ''))) return naam;
  if (doel !== undefined && linkNaarBuiten(naam, doel)) return `${naam} -> ${doel}`;
  return null;
}

/** @param {string} naam */
const onveiligPad = (naam) => naam.startsWith('/') || naam.split('/').includes('..');

/**
 * Een symlink-doel dat absoluut is of buiten de bovenste map van de entry wijst.
 * @param {string} naam
 * @param {string} doel
 */
function linkNaarBuiten(naam, doel) {
  if (doel.startsWith('/')) return true;
  const top = naam.split('/')[0] ?? '';
  const uitkomst = path.posix.normalize(path.posix.join(path.posix.dirname(naam), doel));
  return !(uitkomst === top || uitkomst.startsWith(`${top}/`));
}

/**
 * Entries vooraf lezen en weigeren vóór het uitpakken, dan uitpakken in een verse map (spec, Ontwerp 1d).
 * @param {HaalDeps} deps
 * @param {{ archief: Archief, bestand: string }} invoer
 */
function controleerLijst(deps, { archief, bestand }) {
  const lijst = deps.tar(['-tvzf', bestand, '-P']);
  if (lijst.status !== 0) throw new Stop(`✗ ${archief.naam} is geen leesbaar tar.gz; niets geïnstalleerd`);
  for (const regel of lijst.stdout.split('\n').filter((r) => r.trim() !== '')) {
    const onveilig = onveiligeEntry(regel);
    if (onveilig !== null) throw new Stop(`✗ ${archief.naam} bevat ${onveilig} ${ONVEILIG}`);
  }
}

/**
 * @param {HaalDeps} deps
 * @param {{ archief: Archief, bestand: string, doel: string }} invoer
 */
function pakUit(deps, { archief, bestand, doel }) {
  mkdirSync(doel);
  const uit = deps.tar(['-xzf', bestand, '-C', doel, '--no-same-owner', '--strip-components=1']);
  if (uit.status !== 0) throw new Stop(`✗ ${archief.naam} uitpakken mislukt; niets geïnstalleerd`);
  controleerBoom(doel, archief.naam);
}

/**
 * Tweede controle na het uitpakken (lstat): alleen bestanden zonder hardlink, mappen en symlinks binnen `basis`.
 * @param {string} basis
 * @param {string} naam
 */
function controleerBoom(basis, naam) {
  const stapel = [basis];
  for (let map = stapel.pop(); map !== undefined; map = stapel.pop()) {
    for (const kind of readdirSync(map)) {
      const volledig = path.join(map, kind);
      const stat = lstatSync(volledig);
      const rel = path.relative(basis, volledig);
      if (stat.isDirectory()) stapel.push(volledig);
      else if (stat.isSymbolicLink() ? linkUitBasis(basis, volledig) : !stat.isFile() || stat.nlink > 1)
        throw new Stop(`✗ ${naam} bevat ${rel} ${ONVEILIG}`);
    }
  }
}

/**
 * @param {string} basis
 * @param {string} link
 */
function linkUitBasis(basis, link) {
  const doel = readlinkSync(link);
  if (path.isAbsolute(doel)) return true;
  const rel = path.relative(basis, path.resolve(path.dirname(link), doel));
  return rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel);
}

/**
 * bin/node (relatieve symlink) en bin/pnpm (wrapper), en de --version-controle (spec, Ontwerp 1e en 1f).
 * @param {string} staging
 * @param {Pins} pins
 */
function bouwBin(staging, pins) {
  const bin = path.join(staging, 'bin');
  mkdirSync(bin);
  symlinkSync('../node/bin/node', path.join(bin, 'node'));
  writeFileSync(path.join(bin, 'pnpm'), PNPM_WRAPPER);
  chmodSync(path.join(bin, 'pnpm'), 0o755);
  for (const [tool, verwacht] of /** @type {const} */ ([
    ['node', `v${pins.node}`],
    ['pnpm', pins.pnpm],
  ])) {
    const r = spawnSync(path.join(bin, tool), ['--version'], {
      cwd: staging,
      encoding: 'utf8',
      timeout: PNPM_TIMEOUT_MS,
    });
    const werkelijk = (r.stdout ?? '').trim().slice(0, 80) || 'niets';
    if (werkelijk !== verwacht)
      throw new Stop(`✗ de gehaalde ${tool} geeft ${werkelijk}, verwacht ${verwacht}; niets geïnstalleerd`);
  }
}

/**
 * Atomisch neerzetten; een geldige doelmap van een gelijktijdige run is ook succes (spec, Ontwerp 1g). Een onvolledige
 * doelmap voor dezelfde pin (bijvoorbeeld na een afgebroken verwijdering) wordt vervangen, zodat "Opnieuw" uit de !-regel
 * van `pad` werkt.
 * @param {string} staging
 * @param {string} doel
 * @param {{ pins: Pins, plek: Doelplek }} verwacht
 */
function zetNeer(staging, doel, { pins, plek }) {
  try {
    renameSync(staging, doel);
  } catch (fout) {
    if (isGeldig(doel, pins, plek)) {
      rmSync(staging, { recursive: true, force: true });
      return;
    }
    if (!existsSync(doel)) throw fout;
    rmSync(doel, { recursive: true, force: true });
    renameSync(staging, doel);
  }
}

/**
 * Halen naar een staging-map en die als geheel neerzetten. Bij elke fout verdwijnt de staging-map.
 * @param {HaalDeps} deps
 * @param {Pins} pins
 * @param {string} doel
 */
async function installeer(deps, pins, doel) {
  const bron = await haalBron(deps, pins);
  const map = path.dirname(doel);
  mkdirSync(map, { recursive: true });
  const staging = path.join(map, `.tmp-${String(deps.pid)}-${String(Date.now())}`);
  mkdirSync(staging);
  try {
    vulStaging(deps, staging, bron);
    bouwBin(staging, pins);
    const plek = { platform: deps.platform, arch: deps.arch };
    const pin = { ...pins, ...plek, sha256: bron.sha256, integriteit: bron.integriteit };
    writeFileSync(path.join(staging, 'pin.json'), `${JSON.stringify(pin, null, 2)}\n`);
    zetNeer(staging, doel, { pins, plek });
  } catch (fout) {
    rmSync(staging, { recursive: true, force: true });
    verwijderLeeg(map);
    throw fout;
  }
}

/**
 * De archieven in de staging-map, eerst beide lijsten gecontroleerd, dan uitgepakt naar node/ en pnpm/.
 * @param {HaalDeps} deps
 * @param {string} staging
 * @param {Bron} bron
 */
function vulStaging(deps, staging, bron) {
  const archieven = path.join(staging, 'archief');
  mkdirSync(archieven);
  const invoer = [
    { archief: bron.node, bestand: path.join(archieven, bron.node.naam), doel: path.join(staging, 'node') },
    { archief: bron.pnpm, bestand: path.join(archieven, bron.pnpm.naam), doel: path.join(staging, 'pnpm') },
  ];
  for (const stuk of invoer) writeFileSync(stuk.bestand, stuk.archief.bytes);
  for (const stuk of invoer) controleerLijst(deps, stuk);
  for (const stuk of invoer) pakUit(deps, stuk);
  rmSync(archieven, { recursive: true, force: true });
}

/**
 * De vervolgstap als node_modules niet met de pnpm van de pin is geïnstalleerd (spec, Ontwerp 5).
 * @param {string} root
 * @param {string} pin
 */
function vervolg(root, pin) {
  const bestand = path.join(root, 'node_modules/.modules.yaml');
  const tekst = existsSync(bestand) ? readFileSync(bestand, 'utf8') : '';
  const versie = /["']?packageManager["']?\s*:\s*["']?pnpm@([^"'\s,]+)/.exec(tekst)?.[1];
  if (versie === pin) return '';
  return `! node_modules is niet geïnstalleerd met pnpm ${pin}: node scripts/kit/pin-toolchain.mjs exec -- node scripts/kit/pnpm-installeer.mjs --modus werkmap (haalt de hele boom via registry.npmjs.org)\n`;
}

/**
 * @param {HaalDeps} deps
 * @returns {Promise<Uitslag>}
 */
async function haalOfStop(deps) {
  const pins = controleerPins(deps.root);
  if (mapStaat(deps.root) === 'onveilig')
    throw new Stop(`✗ .toolchain is geen gewone map binnen ${deps.root} (symlink); niets geïnstalleerd`);
  const map = path.join(deps.root, MAP);
  const plek = { platform: deps.platform, arch: deps.arch };
  const doel = path.join(map, doelNaam(pins, plek));
  if (isGeldig(doel, pins, plek))
    return ok(`✓ .toolchain/ hoort al bij de pin (Node ${pins.node}, pnpm ${pins.pnpm}); niets gehaald\n`);
  if (passend(deps.nodeVersion, pins.node) && deps.pnpmVersie() === pins.pnpm) {
    ruimOp(map, null);
    return ok(`✓ Node ${deps.nodeVersion} en pnpm ${pins.pnpm} op PATH passen bij de pin; niets gehaald\n`);
  }
  if (deps.platform !== 'linux' || !ARCHS.includes(deps.arch))
    throw new Stop(`✗ geen toolchain voor ${deps.platform}-${deps.arch}; alleen linux-x64 en linux-arm64`);
  const start = performance.now();
  await installeer(deps, pins, doel);
  ruimOp(map, path.basename(doel));
  const s = ((performance.now() - start) / 1000).toFixed(1);
  return ok(
    `✓ toolchain van de pin in .toolchain/: Node ${pins.node}, pnpm ${pins.pnpm} (${s} s); de git-hooks gebruiken hem zolang de pin gelijk blijft\n${vervolg(deps.root, pins.pnpm)}`,
  );
}

/**
 * Het commando zonder subcommando (spec, Ontwerp 1): ✓- en !-regels op stdout, een ✗-regel op stderr met exit 1.
 * @param {HaalDeps} deps
 * @returns {Promise<Uitslag>}
 */
export async function haal(deps) {
  try {
    return await haalOfStop(deps);
  } catch (fout) {
    if (fout instanceof Stop) return { exit: 1, stdout: '', stderr: `${fout.message}\n` };
    throw fout;
  }
}

/**
 * Downloaden met curl, zoals `ophalen` in scripts/cloud-setup.sh: volgt de proxy en de CA-bundel van de omgeving.
 * @param {string} url
 * @returns {Promise<Buffer>}
 */
function curl(url) {
  return new Promise((klaar, faal) => {
    execFile('curl', ['-fsSL', url], { encoding: 'buffer', maxBuffer: 512 * 1024 * 1024 }, (fout, stdout, stderr) => {
      if (fout === null) klaar(stdout);
      else faal(new Error(stderr.toString('utf8').trim() || fout.message));
    });
  });
}

/**
 * @param {string} root
 * @returns {HaalDeps}
 */
function standaardDeps(root) {
  return {
    root,
    download: curl,
    tar: (args) => {
      const r = spawnSync('tar', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
      return { status: r.status, stdout: r.stdout, stderr: r.stderr };
    },
    nodeVersion: process.version,
    pnpmVersie: () => {
      const r = spawnSync('pnpm', ['--version'], { cwd: root, encoding: 'utf8', timeout: PNPM_TIMEOUT_MS });
      return r.status === 0 ? r.stdout.trim() : null;
    },
    platform: process.platform,
    arch: process.arch,
    pid: process.pid,
  };
}

/**
 * Subcommando `exec -- <commando> [args]` (spec, Ontwerp 1j).
 * @param {string} root
 * @param {string[]} args
 * @returns {Uitslag}
 */
function voerUit(root, args) {
  const bin = pad({ root, platform: process.platform, arch: process.arch }).stdout.trim();
  const [scheiding, commando, ...rest] = args;
  if (scheiding !== '--' || commando === undefined)
    return { exit: 1, stdout: '', stderr: '✗ gebruik: node scripts/kit/pin-toolchain.mjs exec -- <commando> [args]\n' };
  if (bin === '')
    return {
      exit: 1,
      stdout: '',
      stderr: '✗ geen toolchain voor deze pin in .toolchain/: draai eerst node scripts/kit/pin-toolchain.mjs\n',
    };
  const env = { ...process.env, PATH: `${bin}${path.delimiter}${process.env['PATH'] ?? ''}` };
  const r = spawnSync(commando, rest, { stdio: 'inherit', env });
  return { exit: r.status ?? 1, stdout: '', stderr: r.error === undefined ? '' : `✗ ${r.error.message}\n` };
}

if (import.meta.main) {
  // Projectroot: de realpath van de scriptmap, twee niveaus omhoog, niet de cwd (spec, Ontwerp 1).
  const root = path.resolve(realpathSync(import.meta.dirname), '../..');
  const [sub, ...rest] = process.argv.slice(2);
  /** @type {Uitslag} */
  let uit;
  if (sub === undefined) uit = await haal(standaardDeps(root));
  else if (sub === 'pad') uit = pad({ root, platform: process.platform, arch: process.arch });
  else if (sub === 'exec') uit = voerUit(root, rest);
  else
    uit = {
      exit: 1,
      stdout: '',
      stderr: '✗ gebruik: node scripts/kit/pin-toolchain.mjs [pad | exec -- <commando> [args]]\n',
    };
  process.stdout.write(uit.stdout);
  process.stderr.write(uit.stderr);
  process.exitCode = uit.exit;
}
