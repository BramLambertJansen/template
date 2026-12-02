import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence.ts';
import { tmp as maakTmp } from './helpers/pin-toolchain.ts';

// Spec pin-toolchain, AC-9: scripts/kit/hook-toolchain.sh (het rc-bestand van lefthook). Het wordt gesourcet in dash vanuit de
// projectroot; `node scripts/kit/pin-toolchain.mjs pad` is een stub waarvan stdout, stderr en exit de test bepaalt.
const REPO = path.join(import.meta.dirname, '../..');
const SCRIPT = path.join(REPO, 'scripts/kit/hook-toolchain.sh');
const dirs: string[] = [];
const tmp = (prefix: string) => maakTmp(dirs, prefix);

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('pin-toolchain/AC-9 de vorm van hook-toolchain.sh', () => {
  test('pin-toolchain/AC-9 slaagt voor sh -n en dash -n', () => {
    for (const shell of ['sh', 'dash']) {
      const r = spawnSync(shell, ['-n', SCRIPT], { encoding: 'utf8' });
      expect(r.stderr).toBe('');
      expect(r.status).toBe(0);
    }
  });

  test('pin-toolchain/AC-9 bevat geen exit, set -e of return', () => {
    expect(existsSync(SCRIPT)).toBe(true);
    const code = readFileSync(SCRIPT, 'utf8')
      .split('\n')
      .filter((regel) => !regel.trimStart().startsWith('#'))
      .join('\n');

    expectAbsent(code, /\bexit\b|\breturn\b|\bset\s+-[a-z]*e/, {
      recognizes: ['exit 1', 'set -e', 'set -eu', 'return 0', 'x; exit'],
      allows: ['printf "%s" "$PATH"'],
    });
  });
});

describe('pin-toolchain/AC-9 gesourcet in dash', () => {
  interface Geval {
    naam: string;
    /** Opzet in de projectroot; geeft de pad-uitvoer (stdout) terug. */
    opzet: (root: string, bin: string) => { stdout?: string; exit?: number };
    wijzigt: boolean;
    zonderNode?: boolean;
  }

  function gewoneMap(root: string): void {
    mkdirSync(path.join(root, '.toolchain'));
  }
  const gevallen: Geval[] = [
    {
      naam: 'geldige map en één absolute regel zonder : die een map is',
      opzet: (root, bin) => {
        gewoneMap(root);
        return { stdout: `${bin}\n` };
      },
      wijzigt: true,
    },
    { naam: 'geen .toolchain', opzet: (_root, bin) => ({ stdout: `${bin}\n` }), wijzigt: false },
    {
      naam: '.toolchain als symlink',
      opzet: (root, bin) => {
        mkdirSync(path.join(root, 'echt'));
        symlinkSync(path.join(root, 'echt'), path.join(root, '.toolchain'));
        return { stdout: `${bin}\n` };
      },
      wijzigt: false,
    },
    {
      naam: '.toolchain als bestand',
      opzet: (root, bin) => {
        writeFileSync(path.join(root, '.toolchain'), 'x');
        return { stdout: `${bin}\n` };
      },
      wijzigt: false,
    },
    {
      naam: 'pad met exit 1',
      opzet: (root) => {
        gewoneMap(root);
        return { stdout: '', exit: 1 };
      },
      wijzigt: false,
    },
    {
      naam: 'pad die faalt omdat node ontbreekt',
      opzet: (root, bin) => {
        gewoneMap(root);
        return { stdout: `${bin}\n` };
      },
      wijzigt: false,
      zonderNode: true,
    },
    {
      naam: 'een relatief pad',
      opzet: (root) => {
        gewoneMap(root);
        mkdirSync(path.join(root, 'rel/bin'), { recursive: true });
        return { stdout: 'rel/bin\n' };
      },
      wijzigt: false,
    },
    {
      naam: 'een pad met :',
      opzet: (root, bin) => {
        gewoneMap(root);
        return { stdout: `${bin}:${bin}\n` };
      },
      wijzigt: false,
    },
    {
      naam: 'twee regels',
      opzet: (root, bin) => {
        gewoneMap(root);
        return { stdout: `${bin}\n${bin}\n` };
      },
      wijzigt: false,
    },
    {
      naam: 'een pad dat geen map is',
      opzet: (root, bin) => {
        gewoneMap(root);
        writeFileSync(path.join(bin, 'bestand'), 'x');
        return { stdout: `${path.join(bin, 'bestand')}\n` };
      },
      wijzigt: false,
    },
  ];

  function nodeVrijePath(map: string): string {
    const farm = path.join(map, 'farm');
    mkdirSync(farm);
    for (const naam of readdirSync('/usr/bin')) {
      if (naam === 'node' || naam === 'nodejs') continue;
      try {
        symlinkSync(path.join('/usr/bin', naam), path.join(farm, naam));
      } catch {
        // dubbel
      }
    }
    return farm;
  }

  test.each(gevallen)('pin-toolchain/AC-9 $naam: shell leeft, status 0, PATH wijzigt: $wijzigt', (g) => {
    expect(existsSync(SCRIPT)).toBe(true);
    const map = tmp('hook-toolchain-');
    const root = path.join(map, 'root');
    mkdirSync(path.join(root, 'scripts/kit'), { recursive: true });
    copyFileSync(SCRIPT, path.join(root, 'scripts/kit/hook-toolchain.sh'));
    const bin = path.join(map, 'nieuwe-toolchain/bin');
    mkdirSync(bin, { recursive: true });
    const stub = g.opzet(root, bin);
    writeFileSync(
      path.join(root, 'scripts/kit/pin-toolchain.mjs'),
      `process.stderr.write('! stub-stderr\\n');\nprocess.stdout.write(${JSON.stringify(stub.stdout ?? '')});\nprocess.exitCode = ${String(stub.exit ?? 0)};\n`,
    );
    chmodSync(path.join(root, 'scripts/kit/pin-toolchain.mjs'), 0o755);
    const pad0 = g.zonderNode === true ? nodeVrijePath(map) : `${path.dirname(process.execPath)}:/usr/bin:/bin`;

    const driver = path.join(map, 'driver.sh');
    writeFileSync(
      driver,
      '. ./scripts/kit/hook-toolchain.sh\nstatus=$?\nprintf "STATUS=%s\\n" "$status"\nprintf "PATH=%s\\n" "$PATH"\nprintf "LEEFT\\n"\n',
    );
    const r = spawnSync('dash', [driver], { cwd: root, encoding: 'utf8', env: { PATH: pad0, HOME: map } });

    const regels = r.stdout.split('\n');
    expect(regels).toContain('LEEFT');
    expect(regels).toContain('STATUS=0');
    expect(regels).toContain(`PATH=${g.wijzigt ? `${bin}:${pad0}` : pad0}`);
    if (g.wijzigt) expect(r.stderr).toContain('! stub-stderr');
  });
});
