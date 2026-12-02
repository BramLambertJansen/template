import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  linkSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence.ts';
import { haal, pad } from '../../scripts/kit/pin-toolchain.mjs';
import {
  ARCH,
  DOEL,
  NODE_ARCHIEF,
  NODE_PIN,
  NODE_URL,
  PLATFORM,
  PNPM_DOC_URL,
  PNPM_PIN,
  PNPM_TGZ_URL,
  SHASUMS_URL,
  bouwBron,
  bouwNodeArchief,
  isUitpakken,
  maakRoot,
  opnemendeTar,
  sha256,
  tmp as maakTmp,
  type Bron,
  type RootOpties,
} from './helpers/pin-toolchain.ts';

// Spec pin-toolchain, AC-1 t/m AC-8 en AC-13 t/m AC-16. De interface van scripts/kit/pin-toolchain.mjs (haal, pad, de deps, de
// letterlijke meldingen) staat in test/scripts/helpers/pin-toolchain.ts. Geen netwerk: downloads en tar zijn geïnjecteerd, de
// archieven bouwt de test zelf. ✗-regels staan op stderr, ✓- en vervolgstap-regels op stdout.
const REPO = path.join(import.meta.dirname, '../..');
const dirs: string[] = [];
const tmp = (prefix: string) => maakTmp(dirs, prefix);

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const OUD_PNPM = '12.22.0';
const OUDE_NODE = 'v26.13.0';
const REGEL_PASSEN = /^✓ Node v?26\.13\.1 en pnpm 12\.23\.0 op PATH passen bij de pin; niets gehaald\n$/;
const REGEL_GEHAALD = new RegExp(
  `^✓ toolchain van de pin in \\.toolchain/: Node ${NODE_PIN}, pnpm ${PNPM_PIN} \\(\\d+(\\.\\d+)? s\\); de git-hooks gebruiken hem zolang de pin gelijk blijft\\n$`,
);
const REGEL_AL = `✓ .toolchain/ hoort al bij de pin (Node ${NODE_PIN}, pnpm ${PNPM_PIN}); niets gehaald\n`;
const VERVOLG = `! node_modules is niet geïnstalleerd met pnpm ${PNPM_PIN}: node scripts/kit/pin-toolchain.mjs exec -- node scripts/kit/pnpm-installeer.mjs --modus werkmap (haalt de hele boom via registry.npmjs.org)\n`;
const REGEL_VEROUDERD =
  /^! \.toolchain\/ hoort niet bij de pin \(Node \d+\.\d+\.\d+, pnpm \d+\.\d+\.\d+\); de git-hooks gebruiken PATH\. Opnieuw: node scripts\/kit\/pin-toolchain\.mjs\n$/;

interface Opzet {
  map: string;
  root: string;
  bron: Bron;
}

function opzet(rootOpties: RootOpties = {}, bron?: (map: string) => Bron): Opzet {
  const map = tmp('pin-toolchain-');
  const root = maakRoot(map, rootOpties);
  return { map, root, bron: bron === undefined ? bouwBron(map) : bron(map) };
}

type Extra = Partial<{
  nodeVersion: string;
  pnpmVersie: () => string | null;
  platform: string;
  arch: string;
  pid: number;
}>;

/** De deps voor `haal`: node van de sessie te oud (haalt), pnpm van de sessie te oud, tenzij `extra` iets anders zegt. */
function depsVoor(o: Opzet, extra: Extra = {}) {
  const t = opnemendeTar();
  return {
    deps: {
      root: o.root,
      download: o.bron.download,
      tar: t.tar,
      nodeVersion: OUDE_NODE,
      pnpmVersie: () => OUD_PNPM,
      platform: PLATFORM,
      arch: ARCH,
      pid: 1,
      ...extra,
    },
    tarCalls: t.calls,
  };
}

const PASSEND: Extra = { nodeVersion: `v${NODE_PIN}`, pnpmVersie: () => PNPM_PIN };

function inhoud(root: string): string[] {
  const map = path.join(root, '.toolchain');
  return existsSync(map) ? readdirSync(map).sort() : [];
}

/** Alle bestanden onder `begin`, behalve onder `.toolchain` van de root. */
function momentopname(begin: string, root: string): string[] {
  return readdirSync(begin, { recursive: true })
    .map(String)
    .filter((rel) => !path.join(begin, rel).startsWith(path.join(root, '.toolchain')))
    .sort();
}

const doelmap = (root: string) => path.join(root, '.toolchain', DOEL);

async function haalGeldig(o: Opzet): Promise<void> {
  const { deps } = depsVoor(o);
  const uit = await haal(deps);
  expect(uit.exit).toBe(0);
}

/** De CLI in een kopie van de kit onder `root`, zodat de projectroot (realpath van de scriptmap) de testmap is. */
function kopieerKit(root: string): string {
  mkdirSync(path.join(root, 'scripts/kit'), { recursive: true });
  for (const naam of ['pin-toolchain.mjs', 'toolchain.mjs'])
    copyFileSync(path.join(REPO, 'scripts/kit', naam), path.join(root, 'scripts/kit', naam));
  return path.join(root, 'scripts/kit/pin-toolchain.mjs');
}

describe('pin-toolchain/AC-1 niets nodig', () => {
  test('pin-toolchain/AC-1 passende Node en pnpm: geen download, geen .toolchain/, één ✓-regel, exit 0', async () => {
    const o = opzet();
    const { deps, tarCalls } = depsVoor(o, PASSEND);

    const uit = await haal(deps);

    expect(uit.exit).toBe(0);
    expect(uit.stdout).toMatch(REGEL_PASSEN);
    expect(uit.stderr).toBe('');
    expect(o.bron.urls).toStrictEqual([]);
    expect(tarCalls).toStrictEqual([]);
    expect(existsSync(path.join(o.root, '.toolchain'))).toBe(false);
  });

  test('pin-toolchain/AC-1 een nieuwere Node binnen dezelfde major is passend', async () => {
    const o = opzet();
    const { deps } = depsVoor(o, { ...PASSEND, nodeVersion: 'v26.14.2' });

    const uit = await haal(deps);

    expect(uit.exit).toBe(0);
    expect(uit.stdout).toMatch(/^✓ Node v?26\.14\.2 en pnpm 12\.23\.0 op PATH passen bij de pin; niets gehaald\n$/);
    expect(o.bron.urls).toStrictEqual([]);
  });
});

describe('pin-toolchain/AC-2 halen', () => {
  test('pin-toolchain/AC-2 haalt naar één doelmap met werkende bin/node en bin/pnpm, vraagt precies de URLs van 1a en 1b', async () => {
    const o = opzet();
    const { deps } = depsVoor(o);

    const uit = await haal(deps);

    expect(uit.stderr).toBe('');
    expect(uit.exit).toBe(0);
    expect(uit.stdout).toMatch(REGEL_GEHAALD);
    expect(inhoud(o.root)).toStrictEqual([DOEL]);
    const doel = doelmap(o.root);
    for (const bestand of ['bin/node', 'bin/pnpm', 'pin.json']) expect(existsSync(path.join(doel, bestand))).toBe(true);
    expect(o.bron.urls.sort()).toStrictEqual([NODE_URL, SHASUMS_URL, PNPM_DOC_URL, PNPM_TGZ_URL].sort());
    // Vanuit de doelmap, met een kale PATH: de wrapper leidt zijn map zelf af en bevat geen pad naar een staging-map.
    const env = { PATH: '/usr/bin:/bin' };
    const node = spawnSync(path.join(doel, 'bin/node'), ['--version'], { cwd: doel, encoding: 'utf8', env });
    const pnpm = spawnSync(path.join(doel, 'bin/pnpm'), ['--version'], { cwd: doel, encoding: 'utf8', env });
    expect(node.stdout.trim()).toBe(`v${NODE_PIN}`);
    expect(pnpm.stdout.trim()).toBe(PNPM_PIN);
    expect(readFileSync(path.join(doel, 'bin/pnpm'), 'utf8')).not.toContain('.tmp-');
    expect(readlinkSync(path.join(doel, 'bin/node'))).toBe('../node/bin/node');
  });

  test('pin-toolchain/AC-2 pin.json noemt pins, platform, arch, sha256 en integriteit', async () => {
    const o = opzet();
    const { deps } = depsVoor(o);

    await haal(deps);

    const tekst = readFileSync(path.join(doelmap(o.root), 'pin.json'), 'utf8');
    const json: unknown = JSON.parse(tekst);
    expect(json).toMatchObject({ node: NODE_PIN, pnpm: PNPM_PIN, platform: PLATFORM, arch: ARCH });
    expect(tekst).toContain(sha256(o.bron.nodeArchief));
    expect(tekst).toContain('sha512-');
  });

  test('pin-toolchain/AC-2 een download die faalt geeft de niet-bereikbaar-regel en laat niets achter', async () => {
    const o = opzet({}, (map) => bouwBron(map, { fout: 'getaddrinfo ENOTFOUND' }));
    const { deps, tarCalls } = depsVoor(o);

    const uit = await haal(deps);

    expect(uit.exit).toBe(1);
    expect(uit.stderr).toMatch(
      /^✗ https:\/\/\S+ niet bereikbaar \(.*ENOTFOUND.*\); in de cloud: draai dit commando met nodejs\.org en registry\.npmjs\.org als toegestane hosts, zie docs\/ENVIRONMENT\.md, Problemen\n$/,
    );
    expect(tarCalls).toStrictEqual([]);
    expect(inhoud(o.root)).toStrictEqual([]);
  });
});

describe('pin-toolchain/AC-3 hash en integriteit', () => {
  const CHECKSUM = `✗ checksum van ${NODE_ARCHIEF} klopt niet of ontbreekt in SHASUMS256.txt; niets geïnstalleerd\n`;
  const INTEGRITEIT = `✗ integriteit van pnpm-${PNPM_PIN}.tgz klopt niet (dist.integrity van registry.npmjs.org); niets geïnstalleerd\n`;
  const gevallen: {
    naam: string;
    opties: Parameters<typeof bouwBron>[1];
    stderr: string | RegExp;
  }[] = [
    { naam: 'SHA256 van het archief wijkt af', opties: { shasums: 'andere-hash' }, stderr: CHECKSUM },
    { naam: 'SHASUMS256.txt heeft geen regel voor de naam', opties: { shasums: 'geen-regel' }, stderr: CHECKSUM },
    { naam: 'sha512 van de tgz wijkt af van dist.integrity', opties: { integriteit: 'fout' }, stderr: INTEGRITEIT },
    {
      naam: 'dist.tarball staat op een andere host',
      opties: { tarballUrl: `https://evil.example/pnpm-${PNPM_PIN}.tgz` },
      stderr: /^✗ .*(evil\.example|registry\.npmjs\.org).*\n$/,
    },
    {
      naam: 'het versiedocument heeft dependencies',
      opties: { dependencies: { leftpad: '1.0.0' } },
      stderr: /^✗ .*dependencies.*\n$/,
    },
  ];

  test.each(gevallen)(
    'pin-toolchain/AC-3 $naam: ✗-regel, exit 1, geen tar, geen doelmap en geen staging-map',
    async (g) => {
      const o = opzet({}, (map) => bouwBron(map, g.opties));
      const { deps, tarCalls } = depsVoor(o);

      const uit = await haal(deps);

      expect(uit.exit).toBe(1);
      expect(uit.stdout).toBe('');
      if (typeof g.stderr === 'string') expect(uit.stderr).toBe(g.stderr);
      else expect(uit.stderr).toMatch(g.stderr);
      expect(tarCalls).toStrictEqual([]);
      expect(inhoud(o.root)).toStrictEqual([]);
    },
  );
});

describe('pin-toolchain/AC-4 onveilige archieven', () => {
  const MELDING = new RegExp(
    `^✗ ${NODE_ARCHIEF.replaceAll('.', '\\.')} bevat .+ \\(absoluut pad, \\.\\., link naar buiten, hardlink of speciaal bestand\\); niets geïnstalleerd\\n$`,
  );

  interface Geval {
    naam: string;
    /** Een fragment van het pad dat de melding moet noemen. */
    noemt: string;
    bouw: (map: string, outer: string) => Buffer;
  }
  const gevallen: Geval[] = [
    {
      naam: 'absoluut pad',
      noemt: 'abs-escape.txt',
      bouw: (map, outer) => {
        const doel = path.join(outer, 'abs-escape.txt');
        writeFileSync(doel, 'x');
        const archief = bouwNodeArchief(map, { tarArgs: ['-P'], bronnen: [doel] });
        rmSync(doel);
        return archief;
      },
    },
    {
      naam: 'component ..',
      noemt: '..',
      bouw: (map) => bouwNodeArchief(map, { tarArgs: ['-P', '--transform', 's,^,../,'] }),
    },
    {
      naam: 'hardlink',
      noemt: 'hard',
      bouw: (map) =>
        bouwNodeArchief(map, {
          extra: (top) => {
            writeFileSync(path.join(top, 'origineel'), 'x');
            linkSync(path.join(top, 'origineel'), path.join(top, 'hard'));
          },
        }),
    },
    {
      naam: 'fifo',
      noemt: 'pijp',
      bouw: (map) =>
        bouwNodeArchief(map, {
          extra: (top) => {
            expect(spawnSync('mkfifo', [path.join(top, 'pijp')]).status).toBe(0);
          },
        }),
    },
    {
      naam: 'symlink met een absoluut doel',
      noemt: 'abs-link',
      bouw: (map) =>
        bouwNodeArchief(map, {
          extra: (top) => {
            symlinkSync('/etc/passwd', path.join(top, 'abs-link'));
          },
        }),
    },
    {
      naam: 'symlink met een doel buiten de map',
      noemt: 'uit-link',
      bouw: (map) =>
        bouwNodeArchief(map, {
          extra: (top) => {
            symlinkSync('../../../../../../../../etc/passwd', path.join(top, 'bin/uit-link'));
          },
        }),
    },
  ];

  test.each(gevallen)(
    'pin-toolchain/AC-4 $naam: ✗ … bevat …, exit 1, tar niet uitgepakt, niets buiten .toolchain/',
    async (g) => {
      const map = tmp('pin-toolchain-');
      const outer = path.join(map, 'outer');
      mkdirSync(outer);
      const root = maakRoot(outer);
      const o: Opzet = { map, root, bron: bouwBron(map, { nodeArchief: g.bouw(map, outer) }) };
      const voor = momentopname(outer, o.root);
      const { deps, tarCalls } = depsVoor(o);

      const uit = await haal(deps);

      expect(uit.exit).toBe(1);
      expect(uit.stderr).toMatch(MELDING);
      expect(uit.stderr).toContain(g.noemt);
      expect(tarCalls.filter((args) => isUitpakken(args))).toStrictEqual([]);
      expect(tarCalls.some((args) => args.includes('-tvzf'))).toBe(true);
      expect(momentopname(outer, o.root)).toStrictEqual(voor);
      expect(inhoud(o.root)).toStrictEqual([]);
    },
  );

  test('pin-toolchain/AC-4 een onveilig pnpm-archief (absoluut pad) wordt ook geweigerd', async () => {
    const map = tmp('pin-toolchain-');
    const abs = path.join(map, 'pnpm-abs.txt');
    writeFileSync(abs, 'x');
    const tgz = path.join(map, 'kwaad.tgz');
    expect(spawnSync('tar', ['-czPf', tgz, abs]).status).toBe(0);
    rmSync(abs);
    const o: Opzet = { map, root: maakRoot(map), bron: bouwBron(map, { pnpmTgz: readFileSync(tgz) }) };
    const { deps, tarCalls } = depsVoor(o);

    const uit = await haal(deps);

    expect(uit.exit).toBe(1);
    expect(uit.stderr).toMatch(
      new RegExp(
        `^✗ pnpm-${PNPM_PIN.replaceAll('.', '\\.')}\\.tgz bevat .+ \\(absoluut pad, .*\\); niets geïnstalleerd\\n$`,
      ),
    );
    expect(tarCalls.some((args) => isUitpakken(args))).toBe(false);
    expect(existsSync(abs)).toBe(false);
  });

  test('pin-toolchain/AC-4 een relatieve symlink binnen de map (bin/npm) is toegestaan', async () => {
    const o = opzet();
    const { deps } = depsVoor(o);

    const uit = await haal(deps);

    expect(uit.exit).toBe(0);
    expect(lstatSync(path.join(doelmap(o.root), 'node/bin/npm')).isSymbolicLink()).toBe(true);
  });
});

describe('pin-toolchain/AC-5 symlinks', () => {
  test('pin-toolchain/AC-5 .toolchain als symlink: niets geschreven, ✗-regel, pad geeft niets op stdout', async () => {
    const o = opzet();
    const echt = path.join(o.root, 'echte-map');
    mkdirSync(echt);
    symlinkSync(echt, path.join(o.root, '.toolchain'));
    const { deps, tarCalls } = depsVoor(o);

    const uit = await haal(deps);

    expect(uit.exit).toBe(1);
    expect(uit.stderr).toBe(`✗ .toolchain is geen gewone map binnen ${o.root} (symlink); niets geïnstalleerd\n`);
    expect(readdirSync(echt)).toStrictEqual([]);
    expect(tarCalls).toStrictEqual([]);
    expect(o.bron.urls).toStrictEqual([]);
    const gepad = pad({ root: o.root, platform: PLATFORM, arch: ARCH });
    expect(gepad.stdout).toBe('');
    expect(gepad.exit).toBe(0);
  });

  test('pin-toolchain/AC-5 gestart via een symlinkte bovenliggende map en met een andere cwd: root is de realpath van de scriptmap', () => {
    const map = tmp('pin-toolchain-');
    const root = maakRoot(map, { node: process.version.replace(/^v/, '') });
    writeFileSync(path.join(root, 'package.json'), JSON.stringify({ packageManager: `pnpm@${PNPM_PIN}` }));
    const script = kopieerKit(root);
    const link = path.join(map, 'link');
    symlinkSync(root, link);
    const stubs = path.join(map, 'stubs');
    mkdirSync(stubs);
    writeFileSync(path.join(stubs, 'pnpm'), `#!/bin/sh\necho ${PNPM_PIN}\n`);
    chmodSync(path.join(stubs, 'pnpm'), 0o755);
    const elders = path.join(map, 'elders');
    mkdirSync(elders);

    const r = spawnSync(process.execPath, [path.join(link, 'scripts/kit', path.basename(script))], {
      cwd: elders,
      encoding: 'utf8',
      env: { ...process.env, PATH: `${stubs}:${process.env['PATH'] ?? ''}` },
    });

    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/^✓ Node v?\S+ en pnpm \S+ op PATH passen bij de pin; niets gehaald\n$/);
    expect(existsSync(path.join(elders, '.toolchain'))).toBe(false);
  });
});

describe('pin-toolchain/AC-6 platform en versiecontrole', () => {
  test.each([
    { platform: 'darwin', arch: ARCH, tekst: `darwin-${ARCH}` },
    { platform: 'win32', arch: 'x64', tekst: 'win32-x64' },
    { platform: 'linux', arch: 'ia32', tekst: 'linux-ia32' },
    { platform: 'linux', arch: 'riscv64', tekst: 'linux-riscv64' },
  ])('pin-toolchain/AC-6 $platform-$arch: ✗ geen toolchain voor, zonder download', async (g) => {
    const o = opzet();
    const { deps, tarCalls } = depsVoor(o, { platform: g.platform, arch: g.arch });

    const uit = await haal(deps);

    expect(uit.exit).toBe(1);
    expect(uit.stderr).toBe(`✗ geen toolchain voor ${g.tekst}; alleen linux-x64 en linux-arm64\n`);
    expect(o.bron.urls).toStrictEqual([]);
    expect(tarCalls).toStrictEqual([]);
    expect(inhoud(o.root)).toStrictEqual([]);
  });

  test('pin-toolchain/AC-6 een gehaalde node die een andere versie meldt: ✗ de gehaalde node geeft, geen doelmap', async () => {
    const map = tmp('pin-toolchain-');
    const o: Opzet = {
      map,
      root: maakRoot(map),
      bron: bouwBron(map, { nodeArchief: bouwNodeArchief(map, { versie: '26.13.0' }) }),
    };
    const { deps } = depsVoor(o);

    const uit = await haal(deps);

    expect(uit.exit).toBe(1);
    expect(uit.stderr).toMatch(/^✗ de gehaalde node geeft v?26\.13\.0, verwacht v?26\.13\.1; niets geïnstalleerd\n$/);
    expect(inhoud(o.root)).toStrictEqual([]);
  });
});

describe('pin-toolchain/AC-7 ongeldige pins', () => {
  const ongeldig = ['26.13', '26.13.1-rc.1', '../26.13.1', '26.13.1/x', '26.13.1\n9.9.9'];

  test.each(ongeldig)(
    'pin-toolchain/AC-7 Node-pin %j: ✗ pin node, exit 1, geen download, geen .toolchain/',
    async (waarde) => {
      const o = opzet({ node: waarde });
      const { deps } = depsVoor(o);

      const uit = await haal(deps);

      expect(uit.exit).toBe(1);
      expect(uit.stdout).toBe('');
      expect(uit.stderr.startsWith('✗ pin node "')).toBe(true);
      expect(uit.stderr).toContain('is geen x.y.z-versie; niets gehaald');
      if (!waarde.includes('\n'))
        expect(uit.stderr).toBe(`✗ pin node "${waarde}" is geen x.y.z-versie; niets gehaald\n`);
      expect(o.bron.urls).toStrictEqual([]);
      expect(readdirSync(o.root)).not.toContain('.toolchain');
    },
  );

  test.each(ongeldig)(
    'pin-toolchain/AC-7 pnpm-pin %j: ✗ pin pnpm, exit 1, geen download, geen .toolchain/',
    async (waarde) => {
      const o = opzet({ pnpm: waarde });
      const { deps } = depsVoor(o);

      const uit = await haal(deps);

      expect(uit.exit).toBe(1);
      expect(uit.stdout).toBe('');
      expect(uit.stderr.startsWith('✗ pin pnpm "')).toBe(true);
      expect(uit.stderr).toContain('is geen x.y.z-versie; niets gehaald');
      expect(o.bron.urls).toStrictEqual([]);
      expect(readdirSync(o.root)).not.toContain('.toolchain');
    },
  );
});

describe('pin-toolchain/AC-8 pad', () => {
  test('pin-toolchain/AC-8 geldige doelmap: precies één regel met het absolute pad van bin/, zonder :, exit 0', async () => {
    const o = opzet();
    await haalGeldig(o);

    const uit = pad({ root: o.root, platform: PLATFORM, arch: ARCH });

    expect(uit).toStrictEqual({ exit: 0, stdout: `${path.join(doelmap(o.root), 'bin')}\n`, stderr: '' });
    expect(uit.stdout.trimEnd()).not.toContain(':');
  });

  test('pin-toolchain/AC-8 zonder .toolchain: niets op stdout, ook geen !-regel', () => {
    const o = opzet();

    expect(pad({ root: o.root, platform: PLATFORM, arch: ARCH })).toStrictEqual({ exit: 0, stdout: '', stderr: '' });
  });

  test.each([
    {
      naam: 'een gewijzigde pin',
      wijzig: (o: Opzet) => {
        writeFileSync(path.join(o.root, 'package.json'), JSON.stringify({ packageManager: 'pnpm@12.24.0' }));
      },
    },
    {
      naam: 'een ontbrekende pin.json',
      wijzig: (o: Opzet) => {
        rmSync(path.join(doelmap(o.root), 'pin.json'));
      },
    },
    {
      naam: 'een ontbrekende bin/pnpm',
      wijzig: (o: Opzet) => {
        rmSync(path.join(doelmap(o.root), 'bin/pnpm'));
      },
    },
    {
      naam: 'een ontbrekende bin/node',
      wijzig: (o: Opzet) => {
        rmSync(path.join(doelmap(o.root), 'bin/node'), { force: true });
      },
    },
  ])('pin-toolchain/AC-8 $naam: niets op stdout, de !-regel op stderr, exit 0', async ({ wijzig }) => {
    const o = opzet();
    await haalGeldig(o);
    wijzig(o);

    const uit = pad({ root: o.root, platform: PLATFORM, arch: ARCH });

    expect(uit.exit).toBe(0);
    expect(uit.stdout).toBe('');
    expect(uit.stderr).toMatch(REGEL_VEROUDERD);
  });

  test('pin-toolchain/AC-8 een ander platform of een andere arch hoort niet bij de doelmap', async () => {
    const o = opzet();
    await haalGeldig(o);

    const uit = pad({ root: o.root, platform: PLATFORM, arch: ARCH === 'x64' ? 'arm64' : 'x64' });

    expect(uit.exit).toBe(0);
    expect(uit.stdout).toBe('');
  });
});

describe('pin-toolchain/AC-13 node_modules en exec', () => {
  test.each<{ naam: string; modules: 'oud' | 'geen' }>([
    { naam: 'een .modules.yaml met een oude pnpm', modules: 'oud' },
    { naam: 'zonder .modules.yaml', modules: 'geen' },
  ])('pin-toolchain/AC-13 $naam: eindigt met de !-regel en installeert niets', async ({ modules }) => {
    const o = opzet({ modules });
    const voor = momentopname(o.root, o.root);
    const { deps } = depsVoor(o);

    const uit = await haal(deps);

    expect(uit.exit).toBe(0);
    expect(uit.stdout.endsWith(VERVOLG)).toBe(true);
    expect(uit.stdout.split('\n')[0]).toMatch(/^✓ toolchain van de pin/);
    expect(momentopname(o.root, o.root).filter((rel) => !rel.startsWith('.toolchain'))).toStrictEqual(
      voor.filter((rel) => !rel.startsWith('.toolchain')),
    );
  });

  test('pin-toolchain/AC-13 met pnpm@<pin> in .modules.yaml ontbreekt de !-regel', async () => {
    const o = opzet({ modules: 'goed' });
    const { deps } = depsVoor(o);

    const uit = await haal(deps);

    expect(uit.stdout).toMatch(REGEL_GEHAALD);
    expect(uit.stdout).not.toContain('node_modules is niet geïnstalleerd');
  });

  test('pin-toolchain/AC-13 exec -- start het commando met pad vóór op PATH', async () => {
    const o = opzet();
    await haalGeldig(o);
    const script = kopieerKit(o.root);

    const r = spawnSync(process.execPath, [script, 'exec', '--', 'sh', '-c', 'printf %s "$PATH"'], {
      cwd: path.join(o.root, 'scripts'),
      encoding: 'utf8',
    });

    expect(r.status).toBe(0);
    expect(r.stdout.startsWith(`${path.join(doelmap(o.root), 'bin')}:`)).toBe(true);
  });

  test('pin-toolchain/AC-13 exec -- zonder geldige doelmap: ✗ geen toolchain voor deze pin, exit 1', () => {
    const o = opzet();
    const script = kopieerKit(o.root);

    const r = spawnSync(process.execPath, [script, 'exec', '--', 'sh', '-c', 'echo gestart'], { encoding: 'utf8' });

    expect(r.status).toBe(1);
    expect(r.stdout).toBe('');
    expect(r.stderr).toBe(
      '✗ geen toolchain voor deze pin in .toolchain/: draai eerst node scripts/kit/pin-toolchain.mjs\n',
    );
  });
});

describe('pin-toolchain/AC-14 herhaald en gelijktijdig', () => {
  test('pin-toolchain/AC-14 een tweede run met een geldige doelmap: ✓ hoort al bij de pin, zonder download, ook met een oude Node', async () => {
    const o = opzet();
    await haalGeldig(o);
    o.bron.urls.length = 0;
    const { deps, tarCalls } = depsVoor(o, { nodeVersion: 'v22.0.0' });

    const uit = await haal(deps);

    expect(uit).toStrictEqual({ exit: 0, stdout: REGEL_AL, stderr: '' });
    expect(o.bron.urls).toStrictEqual([]);
    expect(tarCalls).toStrictEqual([]);
  });

  test('pin-toolchain/AC-14 twee gelijktijdige runs eindigen beide met exit 0; één geldige doelmap, geen .tmp-', async () => {
    const map = tmp('pin-toolchain-');
    const o: Opzet = { map, root: maakRoot(map), bron: bouwBron(map, { vertraging: 25 }) };

    const [a, b] = await Promise.all([haal(depsVoor(o, { pid: 111 }).deps), haal(depsVoor(o, { pid: 222 }).deps)]);

    expect(a.exit).toBe(0);
    expect(b.exit).toBe(0);
    expect(a.stderr + b.stderr).toBe('');
    expect(inhoud(o.root)).toStrictEqual([DOEL]);
    expect(pad({ root: o.root, platform: PLATFORM, arch: ARCH }).stdout).toBe(`${path.join(doelmap(o.root), 'bin')}\n`);
  });
});

describe('pin-toolchain/AC-15 opruimen', () => {
  const ANDERE = 'pin-1.0.0-2.0.0-linux-x64';

  function vulOud(root: string): void {
    const tc = path.join(root, '.toolchain');
    mkdirSync(path.join(tc, ANDERE, 'bin'), { recursive: true });
    writeFileSync(path.join(tc, ANDERE, 'bin/node'), 'x');
    mkdirSync(path.join(tc, '.tmp-9-9'));
    writeFileSync(path.join(tc, '.tmp-9-9/halfaf'), 'x');
    const tweeUur = new Date(Date.now() - 2 * 3600 * 1000);
    utimesSync(path.join(tc, '.tmp-9-9'), tweeUur, tweeUur);
  }

  test('pin-toolchain/AC-15 PATH past weer: andere pins en oude .tmp- weg, een jonge .tmp- blijft', async () => {
    const o = opzet();
    vulOud(o.root);
    mkdirSync(path.join(o.root, '.toolchain/.tmp-8-8'));
    const { deps } = depsVoor(o, PASSEND);

    const uit = await haal(deps);

    expect(uit.exit).toBe(0);
    expect(uit.stdout).toMatch(REGEL_PASSEN);
    expect(inhoud(o.root)).toStrictEqual(['.tmp-8-8']);
  });

  test('pin-toolchain/AC-15 daarna leeg: .toolchain/ verdwijnt', async () => {
    const o = opzet();
    vulOud(o.root);
    const { deps } = depsVoor(o, PASSEND);

    await haal(deps);

    expect(existsSync(path.join(o.root, '.toolchain'))).toBe(false);
  });

  test('pin-toolchain/AC-15 een run die haalt ruimt de doelmap van een vorige pin op', async () => {
    const o = opzet();
    vulOud(o.root);
    const { deps } = depsVoor(o);

    const uit = await haal(deps);

    expect(uit.exit).toBe(0);
    expect(inhoud(o.root)).toStrictEqual([DOEL]);
  });
});

describe('pin-toolchain/AC-16 buiten het zicht van gereedschap', () => {
  const lees = (rel: string) => readFileSync(path.join(REPO, rel), 'utf8');

  test('pin-toolchain/AC-16 .gitignore bevat /.toolchain/', () => {
    expect(lees('.gitignore').split('\n')).toContain('/.toolchain/');
  });

  test('pin-toolchain/AC-16 ESLint en Vitest sluiten .toolchain/ uit', () => {
    expect(lees('eslint.config.js')).toContain('.toolchain');
    expect(lees('vitest.config.ts')).toContain('.toolchain');
  });

  test('pin-toolchain/AC-16 tsc neemt .toolchain/ niet op, osv-scanner leest alleen het lockfile (knip is niet in gebruik)', () => {
    const tsconfig: unknown = JSON.parse(lees('tsconfig.node.json'));
    const include =
      typeof tsconfig === 'object' && tsconfig !== null && 'include' in tsconfig && Array.isArray(tsconfig.include)
        ? tsconfig.include.map(String)
        : [];
    expect(include.length).toBeGreaterThan(0);
    for (const regel of include)
      expect(regel === '.' || regel.startsWith('**') || regel.startsWith('.toolchain')).toBe(false);
    expect(lees('.github/workflows/osv.yml')).toContain('--lockfile pnpm-lock.yaml');
    expect(readFileSync(path.join(REPO, 'package.json'), 'utf8')).not.toContain('"knip"');
  });

  test('pin-toolchain/AC-16 de kit en de bestaande scripts importeren of noemen niets onder node_modules of .toolchain', () => {
    for (const rel of ['scripts/kit/pin-toolchain.mjs', 'scripts/kit/hook-toolchain.sh']) {
      expect(existsSync(path.join(REPO, rel))).toBe(true);
      const code = lees(rel)
        .split('\n')
        .filter((regel) => !regel.trimStart().startsWith('//') && !regel.trimStart().startsWith('#'))
        .join('\n');
      expectAbsent(code, /node_modules\/(?!\.modules\.yaml)/, {
        recognizes: ['import x from "./node_modules/x.mjs"', 'exec node_modules/.bin/y'],
        allows: ['readFileSync("node_modules/.modules.yaml")'],
      });
    }
    expect(lees('scripts/cloud-setup.sh')).not.toContain('.toolchain');
    // Het soort komt uit de directory-entry zelf, zonder aparte stat vóór het lezen.
    for (const entry of readdirSync(path.join(REPO, 'rails/hooks'), { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue;
      expect(readFileSync(path.join(entry.parentPath, entry.name), 'utf8')).not.toContain('.toolchain');
    }
  });
});
