import { readFileSync, readdirSync, rmSync, symlinkSync, existsSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { haal, pad } from '../../scripts/kit/pin-toolchain.mjs';
import {
  ARCH,
  DOEL,
  NODE_ARCHIEF,
  PLATFORM,
  bouwBron,
  bouwNodeArchief,
  maakRoot,
  tar,
  tmp as maakTmp,
  type Bron,
  type TarUitslag,
} from './helpers/pin-toolchain.ts';

// Spec pin-toolchain: randen die de review van de bouw vond (AC-3, AC-4, AC-7, AC-8, AC-14). Geen netwerk: downloads en
// tar zijn geïnjecteerd, de archieven bouwt de test zelf (test/scripts/helpers/pin-toolchain.ts).
const dirs: string[] = [];
const tmp = (prefix: string) => maakTmp(dirs, prefix);

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function deps(root: string, bron: Bron, tarFn: (args: string[]) => TarUitslag = tar) {
  return {
    root,
    download: bron.download,
    tar: tarFn,
    nodeVersion: 'v26.13.0',
    pnpmVersie: () => '12.22.0',
    platform: PLATFORM,
    arch: ARCH,
    pid: 1,
  };
}

const inhoud = (root: string) =>
  existsSync(path.join(root, '.toolchain')) ? readdirSync(path.join(root, '.toolchain')).sort() : [];

describe('pin-toolchain/AC-14 een onvolledige doelmap voor de huidige pin', () => {
  test.each(['bin/pnpm', 'pin.json'])(
    'pin-toolchain/AC-14 zonder %s: pad meldt Opnieuw, en een nieuwe run herstelt de doelmap (exit 0)',
    async (weg) => {
      const map = tmp('pin-randen-');
      const root = maakRoot(map);
      const bron = bouwBron(map);
      expect((await haal(deps(root, bron))).exit).toBe(0);
      rmSync(path.join(root, '.toolchain', DOEL, weg));
      expect(pad({ root, platform: PLATFORM, arch: ARCH }).stderr).toContain(
        'Opnieuw: node scripts/kit/pin-toolchain.mjs',
      );

      const uit = await haal(deps(root, bron));

      expect(uit.stderr).toBe('');
      expect(uit.exit).toBe(0);
      expect(uit.stdout).toMatch(/^✓ toolchain van de pin/);
      expect(inhoud(root)).toStrictEqual([DOEL]);
      expect(pad({ root, platform: PLATFORM, arch: ARCH }).stdout).toBe(
        `${path.join(root, '.toolchain', DOEL, 'bin')}\n`,
      );
    },
  );
});

describe('pin-toolchain/AC-7 ontbrekende pinbestanden', () => {
  test.each([
    { bestand: 'mise.toml', tool: 'node' },
    { bestand: 'package.json', tool: 'pnpm' },
  ])('pin-toolchain/AC-7 zonder $bestand: ✗ pin $tool "", exit 1, geen download', async ({ bestand, tool }) => {
    const map = tmp('pin-randen-');
    const root = maakRoot(map);
    rmSync(path.join(root, bestand));
    const bron = bouwBron(map);

    const uit = await haal(deps(root, bron));

    expect(uit).toStrictEqual({
      exit: 1,
      stdout: '',
      stderr: `✗ pin ${tool} "" is geen x.y.z-versie; niets gehaald\n`,
    });
    expect(bron.urls).toStrictEqual([]);
    expect(inhoud(root)).toStrictEqual([]);
  });

  test('pin-toolchain/AC-8 een ongeldige pin met een bestaande .toolchain/: niets op stdout, wel de !-regel, exit 0', async () => {
    const map = tmp('pin-randen-');
    const root = maakRoot(map);
    expect((await haal(deps(root, bouwBron(map)))).exit).toBe(0);
    rmSync(path.join(root, 'mise.toml'));

    const uit = pad({ root, platform: PLATFORM, arch: ARCH });

    expect(uit.exit).toBe(0);
    expect(uit.stdout).toBe('');
    expect(uit.stderr).toMatch(/^! \.toolchain\/ hoort niet bij de pin \(Node , pnpm 12\.23\.0\); .*\n$/);
  });
});

describe('pin-toolchain/AC-3 tar faalt', () => {
  test('pin-toolchain/AC-3 tar -t faalt (tar ontbreekt of archief onleesbaar): ✗-regel, exit 1, niets uitgepakt', async () => {
    const map = tmp('pin-randen-');
    const root = maakRoot(map);
    const calls: string[][] = [];
    const stuk = (args: string[]): TarUitslag => {
      calls.push(args);
      return { status: 127, stdout: '', stderr: 'tar: not found' };
    };

    const uit = await haal(deps(root, bouwBron(map), stuk));

    expect(uit.exit).toBe(1);
    expect(uit.stderr).toBe(`✗ ${NODE_ARCHIEF} is geen leesbaar tar.gz; niets geïnstalleerd\n`);
    expect(calls.every((args) => args.includes('-tvzf'))).toBe(true);
    expect(inhoud(root)).toStrictEqual([]);
  });

  test('pin-toolchain/AC-3 tar -x faalt: ✗-regel, exit 1, geen doelmap en geen staging-map', async () => {
    const map = tmp('pin-randen-');
    const root = maakRoot(map);
    const halfStuk = (args: string[]): TarUitslag =>
      args.includes('-tvzf') ? tar(args) : { status: 2, stdout: '', stderr: 'tar: schijf vol' };

    const uit = await haal(deps(root, bouwBron(map), halfStuk));

    expect(uit.exit).toBe(1);
    expect(uit.stderr).toBe(`✗ ${NODE_ARCHIEF} uitpakken mislukt; niets geïnstalleerd\n`);
    expect(inhoud(root)).toStrictEqual([]);
  });
});

describe('pin-toolchain/AC-4 de tweede controle na het uitpakken', () => {
  test('pin-toolchain/AC-4 een symlink naar buiten die de lijstcontrole mist, weigert de lstat-controle: exit 1, geen doelmap', async () => {
    const map = tmp('pin-randen-');
    const root = maakRoot(map);
    const archief = bouwNodeArchief(map, {
      extra: (top) => {
        symlinkSync('/etc/passwd', path.join(top, 'verstopt'));
      },
    });
    // Een lijst die niets meldt: alleen de tweede controle (lstat op de staging-map) kan het archief nog weigeren.
    const blindeLijst = (args: string[]): TarUitslag =>
      args.includes('-tvzf') ? { status: 0, stdout: '', stderr: '' } : tar(args);

    const uit = await haal(deps(root, bouwBron(map, { nodeArchief: archief }), blindeLijst));

    expect(uit.exit).toBe(1);
    expect(uit.stderr).toMatch(
      new RegExp(
        `^✗ ${NODE_ARCHIEF.replaceAll('.', '\\.')} bevat verstopt \\(absoluut pad, .*\\); niets geïnstalleerd\\n$`,
      ),
    );
    expect(inhoud(root)).toStrictEqual([]);
  });

  test('pin-toolchain/AC-4 een symlinkregel met twee keer " -> " is dubbelzinnig en wordt geweigerd vóór het uitpakken', async () => {
    const map = tmp('pin-randen-');
    const root = maakRoot(map);
    const top = `node-v26.13.1-linux-${ARCH}`;
    const calls: string[][] = [];
    const misleidend = (args: string[]): TarUitslag => {
      calls.push(args);
      if (!args.includes('-tvzf')) return tar(args);
      const echt = tar(args);
      const extra = `lrwxrwxrwx u/g 0 2026-12-02 05:40 ${top}/a -> ${top}/b -> /etc/passwd\n`;
      return { ...echt, stdout: `${echt.stdout}${extra}` };
    };

    const uit = await haal(deps(root, bouwBron(map), misleidend));

    expect(uit.exit).toBe(1);
    expect(uit.stderr).toContain(`${top}/a -> ${top}/b -> /etc/passwd`);
    expect(calls.some((args) => args.includes('-xzf'))).toBe(false);
    expect(readFileSync(path.join(root, 'mise.toml'), 'utf8')).toContain('node =');
  });
});
