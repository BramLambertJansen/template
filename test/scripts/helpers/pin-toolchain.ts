import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';

// Gedeelde bouwstenen voor de toetsen van spec pin-toolchain: projectmappen, archieven, checksums en een
// versiedocument die de test zelf bouwt (geen netwerk), en de geïnjecteerde downloadfunctie en tar.
//
// Aangenomen interface van scripts/kit/pin-toolchain.mjs (de developer bouwt ze exact zo):
//   export async function haal(deps: HaalDeps): Promise<Uitslag>   // het commando zonder subcommando
//   export function pad(deps: PadDeps): Uitslag                    // subcommando `pad`
//   Uitslag = { exit: number; stdout: string; stderr: string }     // de ✓- en !-regels (vervolgstap) op stdout, de ✗-regels
//                                                                  // en de !-regel van `pad` op stderr; elke regel eindigt op \n
//   HaalDeps = {
//     root: string;                          projectroot (de CLI geeft de realpath van de scriptmap, twee niveaus omhoog)
//     download: (url: string) => Promise<Buffer>;  gooit bij een fout; de melding daarvan komt in `niet bereikbaar (<reden>)`
//     tar: (args: string[]) => { status: number | null; stdout: string; stderr: string };  voor `tar -tvzf <bestand>` en `tar -xzf ...`
//     nodeVersion: string;                   standaard process.version (met v)
//     pnpmVersie: () => string | null;       standaard `pnpm --version` uit PATH; null: pnpm ontbreekt
//     platform: string; arch: string;        standaard process.platform en process.arch
//     pid: number;                           standaard process.pid; staging-map `.tmp-<pid>-<tijd>`
//   }
//   PadDeps = { root: string; platform: string; arch: string }
// De CLI (`node scripts/kit/pin-toolchain.mjs [pad | exec -- <commando> [args]]`) bouwt de standaarddeps en schrijft stdout en
// stderr van de uitslag; zijn exitcode is `exit`.
export const NODE_PIN = '26.13.1';
export const PNPM_PIN = '12.23.0';
export const PLATFORM = 'linux';
export const ARCH = process.arch === 'arm64' ? 'arm64' : 'x64';
export const DOEL = `pin-${NODE_PIN}-${PNPM_PIN}-${PLATFORM}-${ARCH}`;
export const NODE_ARCHIEF = `node-v${NODE_PIN}-linux-${ARCH}.tar.gz`;
export const NODE_URL = `https://nodejs.org/dist/v${NODE_PIN}/${NODE_ARCHIEF}`;
export const SHASUMS_URL = `https://nodejs.org/dist/v${NODE_PIN}/SHASUMS256.txt`;
export const PNPM_DOC_URL = `https://registry.npmjs.org/pnpm/${PNPM_PIN}`;
export const PNPM_TGZ_URL = `https://registry.npmjs.org/pnpm/-/pnpm-${PNPM_PIN}.tgz`;

export interface Uitslag {
  exit: number;
  stdout: string;
  stderr: string;
}
export type TarUitslag = { status: number | null; stdout: string; stderr: string };

/** Een tijdelijke map (realpath), door de aanroeper op te ruimen via `dirs`. */
export function tmp(dirs: string[], prefix: string): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), prefix)));
  dirs.push(dir);
  return dir;
}

export interface RootOpties {
  node?: string;
  pnpm?: string;
  /** Inhoud van `"packageManager"` in node_modules/.modules.yaml: goed (pnpm@pin), oud (andere versie) of geen bestand. */
  modules?: 'goed' | 'oud' | 'geen';
}

/** Een projectroot met mise.toml, package.json en (optioneel) node_modules/.modules.yaml. Geeft de realpath. */
export function maakRoot(map: string, { node = NODE_PIN, pnpm = PNPM_PIN, modules = 'goed' }: RootOpties = {}): string {
  const root = path.join(map, 'root');
  mkdirSync(root, { recursive: true });
  writeFileSync(path.join(root, 'mise.toml'), `[tools]\nnode = "${node}"\npnpm = "11"\n`);
  writeFileSync(path.join(root, 'package.json'), JSON.stringify({ packageManager: `pnpm@${pnpm}` }));
  if (modules !== 'geen') {
    mkdirSync(path.join(root, 'node_modules'), { recursive: true });
    const versie = modules === 'goed' ? PNPM_PIN : '12.22.0';
    writeFileSync(
      path.join(root, 'node_modules/.modules.yaml'),
      `{\n  "hoisted": false,\n  "packageManager": "pnpm@${versie}",\n  "layoutVersion": 5\n}\n`,
    );
  }
  return realpathSync(root);
}

export function tar(args: string[], cwd?: string): TarUitslag {
  const r = spawnSync('tar', args, { encoding: 'utf8', ...(cwd === undefined ? {} : { cwd }) });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

/** Is dit een `tar`-aanroep die uitpakt (`-x…`, `--extract`)? Een lijst (`-tvzf`) is dat niet. */
export function isUitpakken(args: readonly string[]): boolean {
  return args.some((arg) => /^-[a-zA-Z]*x[a-zA-Z]*$/.test(arg) || arg === '--extract');
}

export interface ArchiefOpties {
  /** Versie die `bin/node --version` meldt (zonder v); standaard de pin. */
  versie?: string;
  /** Extra bestanden in de bovenste map van het archief, na de standaardinhoud. */
  extra?: (top: string) => void;
  /** Extra argumenten voor `tar -czf` (bijvoorbeeld `-P`, `--transform`). */
  tarArgs?: string[];
  /** Vervangt `-C <stage> <top>` door deze bronnen (absolute paden bij `-P`). */
  bronnen?: string[];
}

function schrijfUitvoerbaar(bestand: string, tekst: string): void {
  mkdirSync(path.dirname(bestand), { recursive: true });
  writeFileSync(bestand, tekst);
  chmodSync(bestand, 0o755);
}

/**
 * Een Node-archief `node-v<pin>-linux-<arch>/…` met een `bin/node` die `--version` beantwoordt en verder de echte Node
 * uitvoert, plus de relatieve symlinks `bin/npm` en `bin/npx` zoals in een echte release. Geeft de bytes van het tar.gz.
 */
export function bouwNodeArchief(map: string, opties: ArchiefOpties = {}): Buffer {
  const { versie = NODE_PIN, extra, tarArgs = [], bronnen } = opties;
  const stage = path.join(map, `stage-node-${String(Math.random()).slice(2)}`);
  const top = path.join(stage, `node-v${NODE_PIN}-linux-${ARCH}`);
  schrijfUitvoerbaar(
    path.join(top, 'bin/node'),
    `#!/bin/sh\nif [ "$1" = "--version" ]; then echo v${versie}; exit 0; fi\nexec '${process.execPath}' "$@"\n`,
  );
  mkdirSync(path.join(top, 'lib/node_modules/npm/bin'), { recursive: true });
  writeFileSync(path.join(top, 'lib/node_modules/npm/bin/npm-cli.js'), '// npm\n');
  symlinkSync('../lib/node_modules/npm/bin/npm-cli.js', path.join(top, 'bin/npm'));
  symlinkSync('../lib/node_modules/npm/bin/npm-cli.js', path.join(top, 'bin/npx'));
  extra?.(top);
  const uit = path.join(map, `node-${String(Math.random()).slice(2)}.tar.gz`);
  const args = ['-czf', uit, ...tarArgs, ...(bronnen ?? ['-C', stage, path.basename(top)])];
  const r = tar(args);
  if (r.status !== 0) throw new Error(`tar mislukt: ${r.stderr}`);
  return readFileSync(uit);
}

/** Een npm-tgz `package/…` met `bin/pnpm.cjs` die `--version` beantwoordt. */
export function bouwPnpmTgz(
  map: string,
  { versie = PNPM_PIN, extra }: { versie?: string; extra?: (top: string) => void } = {},
): Buffer {
  const stage = path.join(map, `stage-pnpm-${String(Math.random()).slice(2)}`);
  const top = path.join(stage, 'package');
  mkdirSync(path.join(top, 'bin'), { recursive: true });
  writeFileSync(path.join(top, 'package.json'), JSON.stringify({ name: 'pnpm', version: versie }));
  writeFileSync(
    path.join(top, 'bin/pnpm.cjs'),
    `if (process.argv.includes('--version')) process.stdout.write('${versie}\\n');\n`,
  );
  extra?.(top);
  const uit = path.join(map, `pnpm-${String(Math.random()).slice(2)}.tgz`);
  const r = tar(['-czf', uit, '-C', stage, 'package']);
  if (r.status !== 0) throw new Error(`tar mislukt: ${r.stderr}`);
  return readFileSync(uit);
}

export const sha256 = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex');
export const sha512Integriteit = (bytes: Buffer): string =>
  `sha512-${createHash('sha512').update(bytes).digest('base64')}`;

export interface BronOpties {
  nodeArchief?: Buffer;
  pnpmTgz?: Buffer;
  /** SHASUMS256.txt: de regel voor het archief klopt, wijkt af of ontbreekt. */
  shasums?: 'goed' | 'andere-hash' | 'geen-regel';
  integriteit?: 'goed' | 'fout';
  tarballUrl?: string;
  dependencies?: Record<string, string>;
  /** Wachttijd per download in ms, om gelijktijdige runs te laten overlappen. */
  vertraging?: number;
  /** Gooi deze fout bij elke download. */
  fout?: string;
}

export interface Bron {
  download: (url: string) => Promise<Buffer>;
  urls: string[];
  nodeArchief: Buffer;
  pnpmTgz: Buffer;
}

/** De stubs voor nodejs.org en registry.npmjs.org; elke andere URL is een fout (een te veel gevraagde URL valt zo op). */
export function bouwBron(map: string, opties: BronOpties = {}): Bron {
  const nodeArchief = opties.nodeArchief ?? bouwNodeArchief(map);
  const pnpmTgz = opties.pnpmTgz ?? bouwPnpmTgz(map);
  const hash = opties.shasums === 'andere-hash' ? sha256(Buffer.from('iets anders')) : sha256(nodeArchief);
  const shasums =
    opties.shasums === 'geen-regel'
      ? `${sha256(Buffer.from('x'))}  node-v${NODE_PIN}-darwin-arm64.tar.gz\n`
      : `${sha256(Buffer.from('x'))}  node-v${NODE_PIN}-darwin-arm64.tar.gz\n${hash}  ${NODE_ARCHIEF}\n`;
  const integrity =
    opties.integriteit === 'fout' ? sha512Integriteit(Buffer.from('anders')) : sha512Integriteit(pnpmTgz);
  const tarballUrl = opties.tarballUrl ?? PNPM_TGZ_URL;
  const doc = {
    name: 'pnpm',
    version: PNPM_PIN,
    ...(opties.dependencies === undefined ? {} : { dependencies: opties.dependencies }),
    dist: { tarball: tarballUrl, integrity },
  };
  const bestanden = new Map<string, Buffer>([
    [NODE_URL, nodeArchief],
    [SHASUMS_URL, Buffer.from(shasums)],
    [PNPM_DOC_URL, Buffer.from(JSON.stringify(doc))],
    [tarballUrl, pnpmTgz],
  ]);
  const urls: string[] = [];
  const download = async (url: string): Promise<Buffer> => {
    urls.push(url);
    if (opties.vertraging !== undefined) await new Promise((klaar) => setTimeout(klaar, opties.vertraging));
    if (opties.fout !== undefined) throw new Error(opties.fout);
    const bytes = bestanden.get(url);
    if (bytes === undefined) throw new Error(`geen stub voor ${url}`);
    return bytes;
  };
  return { download, urls, nodeArchief, pnpmTgz };
}

/** Een `tar` die doorgeeft aan de echte tar en elke aanroep onthoudt. */
export function opnemendeTar(): { tar: (args: string[]) => TarUitslag; calls: string[][] } {
  const calls: string[][] = [];
  return {
    calls,
    tar: (args) => {
      calls.push(args);
      return tar(args);
    },
  };
}

export function bestaat(pad: string): boolean {
  return existsSync(pad);
}
