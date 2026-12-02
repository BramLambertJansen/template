import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';

// Bewijstest van leerpunt #1087 (job leerpunt-bewijs draait hem ook op de basis): geen import van een nieuwe helper, die
// bestaat daar nog niet (spec leerlus-bewijs, leerpunt #892).
function maakTmp(lijst: string[], prefix: string): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), prefix)));
  lijst.push(dir);
  return dir;
}

// Spec pin-toolchain, AC-12: `gate:fast` controleert als eerste stap, puur en zonder proces, process.version tegen de Node-pin
// in mise.toml. De test draait een kopie van scripts/kit/*.mjs in een tijdelijke root met een pnpm-stub op PATH die elke start
// onthoudt: "start geen enkele gate" is dan "de stub is nooit gestart". De Node van de test is de ingespoten versie; de pin in
// de tijdelijke mise.toml is hoger (afwijkend) of gelijk (passend). De melding staat op stderr.
const REPO = path.join(import.meta.dirname, '../..');
const dirs: string[] = [];
const tmp = (prefix: string) => maakTmp(dirs, prefix);

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function draai(pin: string) {
  const map = tmp('gate-fast-toolchain-');
  const root = path.join(map, 'root');
  mkdirSync(path.join(root, 'scripts/kit'), { recursive: true });
  for (const naam of readdirSync(path.join(REPO, 'scripts/kit')))
    if (naam.endsWith('.mjs')) copyFileSync(path.join(REPO, 'scripts/kit', naam), path.join(root, 'scripts/kit', naam));
  writeFileSync(path.join(root, 'mise.toml'), `[tools]\nnode = "${pin}"\n`);
  writeFileSync(path.join(root, 'package.json'), JSON.stringify({ packageManager: 'pnpm@12.23.0' }));
  const stubs = path.join(map, 'stubs');
  mkdirSync(stubs);
  const gestart = path.join(map, 'gestart.log');
  writeFileSync(path.join(stubs, 'pnpm'), `#!/bin/sh\necho "$@" >> '${gestart}'\nexit 0\n`);
  chmodSync(path.join(stubs, 'pnpm'), 0o755);
  const r = spawnSync(process.execPath, [path.join(root, 'scripts/kit/gate-fast.mjs')], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, PATH: `${stubs}:${process.env['PATH'] ?? ''}` },
  });
  return { r, gates: existsSync(gestart) ? readFileSync(gestart, 'utf8').split('\n').filter(Boolean) : [] };
}

describe('pin-toolchain/AC-12 voorcontrole in gate:fast', () => {
  test('pin-toolchain/AC-12 een Node die niet passend is: geen gate gestart, precies één regel, exit 1', () => {
    const { r, gates } = draai('99.0.0');

    expect(r.status).toBe(1);
    expect(r.stderr).toBe(
      `✗ Node ${process.version} op PATH past niet bij de pin 99.0.0 (mise.toml): node scripts/kit/pin-toolchain.mjs haalt de toolchain van deze branch, zie docs/ENVIRONMENT.md, Problemen\n`,
    );
    expect(r.stdout).toBe('');
    expect(gates).toStrictEqual([]);
  });

  test('pin-toolchain/AC-12 een passende Node: de gates starten zoals voorheen, zonder melding', () => {
    const { r, gates } = draai(process.version.replace(/^v/, ''));

    expect(r.status).toBe(0);
    expect(r.stderr).not.toContain('past niet bij de pin');
    expect(gates.length).toBeGreaterThan(0);
    expect(gates).toContain('lint');
    expect(r.stdout).toContain('✓ gate:fast groen');
  });
});
