import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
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
import { inKooi } from '../../scripts/kit/kooi.mjs';
import { pnpmInstallCommando, stdioVoor } from '../../scripts/kit/pnpm-installeer.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { vermogen } from '../setup/vermogen.ts';
import { expectAbsent } from '../support/absence.ts';

// Spec pnpm-sandbox-installatie: one install path for pnpm (scripts/kit/pnpm-installeer.mjs), tested in the strict
// cage. AC-1 is in test/scripts/kooi.test.ts. The cage tests (AC-2, AC-3) are skipped without a working bubblewrap; in
// CI skipping is red (ADR 0088).
const REPO = path.resolve(import.meta.dirname, '../..');
const CLI = path.join(REPO, 'scripts/kit/pnpm-installeer.mjs');
const LOCK_TIMEOUT = 120_000;
const dirs: string[] = [];

const kinderen: ChildProcess[] = [];
const stubPidBestanden: string[] = [];

afterEach(() => {
  for (const kind of kinderen.splice(0)) kind.kill('SIGKILL');
  // A red test may not leave a `sleep 60` behind.
  for (const bestand of stubPidBestanden.splice(0)) {
    const pid = Number.parseInt(existsSync(bestand) ? readFileSync(bestand, 'utf8').trim() : '', 10);
    if (Number.isInteger(pid) && pid > 0) {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        // already gone
      }
    }
  }
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tmp(prefix: string): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), prefix)));
  dirs.push(dir);
  return dir;
}

describe('pnpm-sandbox/AC-4: de pure kern pnpmInstallCommando', () => {
  const basis = '/basis';
  const xdg = {
    XDG_DATA_HOME: '/basis/data',
    XDG_CACHE_HOME: '/basis/xdg-cache',
    XDG_STATE_HOME: '/basis/xdg-state',
    XDG_RUNTIME_DIR: '/basis/xdg-run',
  };
  const werkmapArgs = [
    'install',
    '--frozen-lockfile',
    '--package-import-method=copy',
    '--store-dir=/basis/store',
    '--cache-dir=/basis/cache',
  ];
  const purge = '--config.confirm-modules-purge=false';

  test('pnpm-sandbox/AC-4: werkmap geeft de argumenten en omgeving van worktree-install', () => {
    expect(pnpmInstallCommando(basis, { modus: 'werkmap' })).toStrictEqual({
      command: 'pnpm',
      args: werkmapArgs,
      env: xdg,
    });
  });

  test('pnpm-sandbox/AC-4: setup installeert met de gewone store en zet alleen XDG_RUNTIME_DIR', () => {
    expect(pnpmInstallCommando(basis, { modus: 'setup' })).toStrictEqual({
      command: 'pnpm',
      args: ['install', '--frozen-lockfile'],
      env: { XDG_RUNTIME_DIR: '/basis/xdg-run' },
    });
  });

  test('pnpm-sandbox/AC-4: cloud voegt als laatste argument --config.confirm-modules-purge=false toe, in beide modi', () => {
    expect(pnpmInstallCommando(basis, { modus: 'werkmap', cloud: true })).toStrictEqual({
      command: 'pnpm',
      args: [...werkmapArgs, purge],
      env: xdg,
    });
    expect(pnpmInstallCommando(basis, { modus: 'setup', cloud: true })).toStrictEqual({
      command: 'pnpm',
      args: ['install', '--frozen-lockfile', purge],
      env: { XDG_RUNTIME_DIR: '/basis/xdg-run' },
    });
  });
});

// The rule of AC-5. Quoted text and comments (`#` at the start of a word, up to the end of the line) are removed first;
// a comment with an apostrophe thus falls under the comment, because that starts earlier.
const SH_TEKST = /'[^']*'|"(?:\\.|[^"\\])*"|^#[^\n]*|(?<=\s)#[^\n]*/gm;
const SH_AANROEP = /(?:^|[;&|]|\b(?:then|do)\b|\bmise\s+exec\s+--)\s*pnpm\s+install\b/m;
const JS_AANROEP = /(['"])pnpm\1[\s\S]{0,200}(['"])install\2/;

function startPnpmInstall(bestand: string, tekst: string): boolean {
  if (bestand.endsWith('.sh')) return SH_AANROEP.test(tekst.replace(SH_TEKST, (m) => (m.startsWith('#') ? '' : 'Q')));
  return JS_AANROEP.test(tekst);
}

function scriptBestanden(): string[] {
  return readdirSync(path.join(REPO, 'scripts'), { recursive: true })
    .map(String)
    .filter((p) => !p.split(path.sep).includes('node_modules') && /\.(sh|mjs|ts)$/.test(p))
    .sort();
}

describe('pnpm-sandbox/AC-5: alleen scripts/kit/pnpm-installeer.mjs start een pnpm-installatie', () => {
  test('pnpm-sandbox/AC-5: de regel herkent de aanroepen uit de spec', () => {
    const herkend: [string, string][] = [
      ['a.sh', 'mise exec -- pnpm install --frozen-lockfile'],
      ['a.sh', 'cd x && pnpm install'],
      ['a.sh', 'pnpm install'],
      ['a.sh', 'bouw; pnpm install'],
      ['a.sh', 'bouw || pnpm install'],
      ['a.sh', 'bouw | pnpm install'],
      ['a.sh', 'if x; then pnpm install; fi'],
      ['a.sh', 'for x in y; do pnpm install; done'],
      ['a.mjs', "{ command: 'pnpm', args: ['install'] }"],
      ['a.ts', 'spawnSync("pnpm", ["install", "--frozen-lockfile"])'],
    ];
    for (const [bestand, tekst] of herkend) expect(startPnpmInstall(bestand, tekst), tekst).toBe(true);
  });

  test('pnpm-sandbox/AC-5: de regel laat commentaar, meldingen en stapnamen met rust', () => {
    const toegestaan: [string, string][] = [
      ['a.sh', '# pnpm install'],
      ['a.sh', 'bouw # pnpm install'],
      ['a.sh', "printf '✗ pnpm install mislukt'"],
      ['a.sh', "'pnpm install --frozen-lockfile'"],
      ['a.sh', 'fail "draai eerst pnpm install"'],
      ['a.sh', 'mise exec -- pnpm exec lefthook install'],
      ['a.mjs', "'pnpm install --frozen-lockfile'"],
      ['a.mjs', "console.error('draai eerst pnpm install')"],
    ];
    expect(toegestaan.filter(([bestand, tekst]) => startPnpmInstall(bestand, tekst))).toStrictEqual([]);
  });

  test('pnpm-sandbox/AC-5: in de huidige scripts/ is scripts/kit/pnpm-installeer.mjs de enige treffer', () => {
    const treffers = scriptBestanden().filter((p) =>
      startPnpmInstall(p, readFileSync(path.join(REPO, 'scripts', p), 'utf8')),
    );

    expect(treffers).toStrictEqual(['kit/pnpm-installeer.mjs']);
  });

  test('pnpm-sandbox/AC-5: worktree-install.mjs importeert installeer uit de module', () => {
    const bron = readFileSync(path.join(REPO, 'scripts/kit/worktree-install.mjs'), 'utf8');

    expect(bron).toMatch(/import\s*\{[^}]*\binstalleer\b[^}]*\}\s*from\s*['"]\.\/pnpm-installeer\.mjs['"]/);
  });

  test('pnpm-sandbox/AC-5: de module importeert worktree-install.mjs nooit (de richting is eenzijdig)', () => {
    const bron = readFileSync(CLI, 'utf8');

    expectAbsent(bron, /from\s+['"][^'"]*worktree-install/, {
      recognizes: ["import { x } from './worktree-install.mjs';", 'import y from "../kit/worktree-install"'],
      allows: ['// worktree-install.mjs roept deze module aan', "import path from 'node:path';"],
    });
  });
});

// A pnpm stub on PATH. The CLI starts the stub as `pnpm`; the log file gets the arguments, the marker file proves a
// start.
function pnpmStub(body: string): { bin: string; log: string; marker: string } {
  const bin = tmp('pnpm-stub-');
  const log = path.join(bin, 'args.log');
  const marker = path.join(bin, 'gestart');
  writeFileSync(path.join(bin, 'pnpm'), `#!/bin/sh\necho "$@" >> "${log}"\n: > "${marker}"\n${body}\n`);
  chmodSync(path.join(bin, 'pnpm'), 0o755);
  return { bin, log, marker };
}

function draaiCli(modus: 'werkmap' | 'setup', bin: string, extra: { cloud?: boolean; tmpdir?: string } = {}) {
  return spawnSync(process.execPath, [CLI, '--modus', modus, ...(extra.cloud === true ? ['--cloud'] : [])], {
    cwd: tmp('pnpm-project-'),
    encoding: 'utf8',
    timeout: 30_000,
    env: {
      PATH: `${bin}:${path.dirname(process.execPath)}:/usr/bin:/bin`,
      HOME: tmp('pnpm-home-'),
      TMPDIR: extra.tmpdir ?? tmp('pnpm-tmpdir-'),
    },
  });
}

const MODI = ['werkmap', 'setup'] as const;
const LOCK_FOUT = "echo 'ERR_PNPM_STORE_DIR_OPEN_OPERATION_LOCK' >&2; exit 1";
const NETWERK_REGEL = '✗ pnpm install mislukt (exit 1): waarschijnlijk geen netwerk → docs/ENVIRONMENT.md, Problemen.';
const TRUSTED_REGEL = '  → staat netwerktoegang van de omgeving op Trusted (claude.ai/code)? Is de proxy bereikbaar?';

describe('pnpm-sandbox/AC-6: de melding bij een mislukte installatie', () => {
  test.each(MODI)(
    'pnpm-sandbox/AC-6: vergrendelfout (%s): exit 1, "zie de pnpm-fout hierboven", niet "geen netwerk"',
    (modus) => {
      const { bin } = pnpmStub(LOCK_FOUT);

      const r = draaiCli(modus, bin);

      expect(r.status, r.stderr).toBe(1);
      expect(r.stderr).toContain('ERR_PNPM_STORE_DIR_OPEN_OPERATION_LOCK');
      expect(r.stderr).toContain(
        '✗ pnpm install mislukt (exit 1): zie de pnpm-fout hierboven → docs/ENVIRONMENT.md, Problemen.',
      );
      expectAbsent(r.stderr, /waarschijnlijk geen netwerk/, {
        recognizes: [NETWERK_REGEL],
        allows: ['✗ pnpm install mislukt (exit 1): zie de pnpm-fout hierboven → docs/ENVIRONMENT.md, Problemen.'],
      });
    },
  );

  test.each(['ERR_PNPM_FETCH_404', 'ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN'])(
    'pnpm-sandbox/AC-6: %s is een netwerkfout; zonder --cloud geen tweede regel',
    (code) => {
      const { bin } = pnpmStub(`echo '${code}' >&2; exit 1`);

      const r = draaiCli('werkmap', bin);

      expect(r.status, r.stderr).toBe(1);
      expect(r.stderr).toContain(NETWERK_REGEL);
      expectAbsent(r.stderr, /Trusted/, {
        recognizes: [TRUSTED_REGEL],
        allows: [NETWERK_REGEL],
      });
    },
  );

  test('pnpm-sandbox/AC-6: met --cloud volgt na de netwerkmelding een ingesprongen tweede regel over Trusted en de proxy', () => {
    const { bin } = pnpmStub("echo 'ERR_PNPM_FETCH_404' >&2; exit 1");

    const r = draaiCli('setup', bin, { cloud: true });

    expect(r.status, r.stderr).toBe(1);
    expect(r.stderr).toContain(`${NETWERK_REGEL}\n${TRUSTED_REGEL}\n`);
  });

  test('pnpm-sandbox/AC-6: de exitcode van pnpm komt terug in de melding en als exitcode van de CLI', () => {
    const { bin } = pnpmStub("echo 'iets anders' >&2; exit 3");

    const r = draaiCli('werkmap', bin);

    expect(r.status, r.stderr).toBe(3);
    expect(r.stderr).toContain('✗ pnpm install mislukt (exit 3): zie de pnpm-fout hierboven');
  });

  test('pnpm-sandbox/AC-6: een geslaagde installatie geeft exit 0 en geen melding; --cloud sluit de argumenten af met het purge-vlagje', () => {
    const { bin, log } = pnpmStub('exit 0');

    const r = draaiCli('setup', bin, { cloud: true });

    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr).not.toContain('✗');
    expect(readFileSync(log, 'utf8').trim()).toBe('install --frozen-lockfile --config.confirm-modules-purge=false');
  });
});

describe('pnpm-sandbox/AC-7: de basismap is niet aan te maken', () => {
  test.each(MODI)(
    'pnpm-sandbox/AC-7: TMPDIR onder /proc/nee (%s): exit 1, basismapmelding, pnpm niet gestart',
    (modus) => {
      const { bin, marker } = pnpmStub('exit 0');

      const r = draaiCli(modus, bin, { tmpdir: '/proc/nee' });

      expect(r.status, r.stderr).toBe(1);
      expect(r.stderr).toMatch(/^✗ pnpm-installeer: \/proc\/nee\S* niet aan te maken \(.+\); controleer TMPDIR$/m);
      // On every start the stub writes a log file and a marker file beside itself: so only `pnpm` is there.
      expect(readdirSync(path.dirname(marker)), 'pnpm is gestart').toStrictEqual(['pnpm']);
    },
  );
});

// The cage tests (AC-2, AC-3): a fixture project in a working directory under os.tmpdir(), installed with the real pnpm in the
// strict cage. The lockfile is a valid file for zero dependencies: the first document of the lockfile of the repo (the
// pnpm pin) plus an empty project document.
const pakket: unknown = JSON.parse(readFileSync(path.join(REPO, 'package.json'), 'utf8'));
const manager: unknown =
  typeof pakket === 'object' && pakket !== null ? Reflect.get(pakket, 'packageManager') : undefined;
const PACKAGE_MANAGER = typeof manager === 'string' ? manager : '';
const PIN = /^pnpm@([^+]+)/.exec(PACKAGE_MANAGER)?.[1] ?? '';

function fixtureLock(): string {
  const [, env] = readFileSync(path.join(REPO, 'pnpm-lock.yaml'), 'utf8').split(/^---\n/m);
  const project =
    "lockfileVersion: '9.0'\n\nsettings:\n  autoInstallPeers: true\n  excludeLinksFromLockfile: false\n\nimporters:\n\n  .: {}\n";
  return `---\n${env ?? ''}---\n${project}`;
}

// Outside the cage: the real pnpm binary (`mise which pnpm`, otherwise `which pnpm`, after realpath).
function echtePnpm(): string {
  for (const [command, args] of [
    ['mise', ['which', 'pnpm']],
    ['which', ['pnpm']],
  ] as const) {
    const r = spawnSync(command, args, { cwd: REPO, encoding: 'utf8' });
    const pad = r.stdout.trim();
    if (r.status === 0 && pad !== '') return realpathSync(pad);
  }
  throw new Error('✗ geen pnpm gevonden: noch `mise which pnpm` noch `which pnpm` geeft een pad');
}

function kooiFixture(): { werkmap: string; pad: string } {
  const bin = path.dirname(echtePnpm());
  const versie = spawnSync(path.join(bin, 'pnpm'), ['--version'], {
    cwd: tmpdir(),
    encoding: 'utf8',
    timeout: 30_000,
  }).stdout.trim();
  // Red, not skipped: in the cage pnpm would want to fetch another version without a network.
  expect(versie, `pnpm in ${bin} is ${versie}, de pin in package.json is ${PIN}`).toBe(PIN);
  const werkmap = tmp('pnpm-kooi-');
  writeFileSync(
    path.join(werkmap, 'package.json'),
    `${JSON.stringify({ name: 'fixture', version: '0.0.0', private: true, packageManager: PACKAGE_MANAGER })}\n`,
  );
  writeFileSync(path.join(werkmap, 'pnpm-lock.yaml'), fixtureLock());
  // In CI the repo is under the home directory and invisible in the cage: the module travels along in the working directory.
  copyFileSync(CLI, path.join(werkmap, 'pnpm-installeer.mjs'));
  // pnpm-installeer.mjs imports the shared word-table loader; without rails/ next to it the loader gives null.
  copyFileSync(path.join(REPO, 'scripts/kit/woordtabel.mjs'), path.join(werkmap, 'woordtabel.mjs'));
  return { werkmap, pad: `${bin}:${path.dirname(process.execPath)}:${process.env['PATH'] ?? '/usr/bin:/bin'}` };
}

describe('pnpm-sandbox/AC-2 en AC-3: installeren in de strenge kooi', () => {
  test(
    'pnpm-sandbox/AC-2: pnpm-installeer.mjs --modus werkmap installeert het fixtureproject: status 0 en node_modules/.modules.yaml',
    (ctx) => {
      ctx.skip(vermogen('kooi').ontbreekt, vermogen('kooi').melding);
      const { werkmap, pad } = kooiFixture();

      const r = inKooi('node pnpm-installeer.mjs --modus werkmap', {
        werkmap,
        env: { PATH: pad },
        timeout: LOCK_TIMEOUT,
        streng: true,
      });

      expect(r.status, `${r.stdout}${r.stderr}`).toBe(0);
      expect(existsSync(path.join(werkmap, 'node_modules/.modules.yaml'))).toBe(true);
    },
    LOCK_TIMEOUT + 30_000,
  );

  test(
    'pnpm-sandbox/AC-3: pnpm install met de omgeving van werkmap maar zonder XDG_RUNTIME_DIR faalt in de kooi (ADR 0110)',
    (ctx) => {
      ctx.skip(vermogen('kooi').ontbreekt, vermogen('kooi').melding);
      const { werkmap, pad } = kooiFixture();
      const basis = path.join(werkmap, 'basis');
      const { args, env } = pnpmInstallCommando(basis, { modus: 'werkmap' });
      const zonderRuntime = Object.fromEntries(Object.entries(env).filter(([naam]) => naam !== 'XDG_RUNTIME_DIR'));

      const r = inKooi(`mkdir -p '${basis}' && pnpm ${args.join(' ')}`, {
        werkmap,
        env: { PATH: pad, ...zonderRuntime },
        timeout: LOCK_TIMEOUT,
        streng: true,
      });

      expect(r.status, `${r.stdout}${r.stderr}`).not.toBe(0);
      // Not every error counts: it must be the lock outside the working directory that the cage stops.
      expect(`${r.stdout}${r.stderr}`).toMatch(/ERR_PNPM_STORE_DIR_OPEN_OPERATION_LOCK|Read-only file system|EROFS/);
    },
    LOCK_TIMEOUT + 30_000,
  );
});

describe('pnpm-sandbox/AC-8: terminal of module-uitvoer', () => {
  test('pnpm-sandbox/AC-8: stdioVoor(true) erft alles, stdioVoor(false) laat stdout en stderr via de module lopen', () => {
    expect(stdioVoor(true)).toStrictEqual(['inherit', 'inherit', 'inherit']);
    expect(stdioVoor(false)).toStrictEqual(['inherit', 'pipe', 'pipe']);
  });

  test('pnpm-sandbox/AC-8: de stub ziet een terminal onder script -qec (pseudo-terminal) en zonder script niet', (ctx) => {
    ctx.skip(
      spawnSync('which', ['script']).status !== 0,
      '`script` ontbreekt (which script): pseudo-terminaltest overgeslagen',
    );
    const { bin } = pnpmStub('if [ -t 1 ]; then echo TERMINAL; else echo GEEN-TERMINAL; fi');
    const env = {
      PATH: `${bin}:${path.dirname(process.execPath)}:/usr/bin:/bin`,
      HOME: tmp('pnpm-home-'),
      TMPDIR: tmp('pnpm-tmpdir-'),
    };
    const aanroep = `'${process.execPath}' '${CLI}' --modus setup`;

    const metTerminal = spawnSync('script', ['-qec', aanroep, '/dev/null'], {
      cwd: tmp('pnpm-project-'),
      encoding: 'utf8',
      timeout: 30_000,
      env,
    });
    const zonderTerminal = spawnSync(process.execPath, [CLI, '--modus', 'setup'], {
      cwd: tmp('pnpm-project-'),
      encoding: 'utf8',
      timeout: 30_000,
      env,
    });

    expect(metTerminal.stdout, metTerminal.stderr).toMatch(/(^|\n|\r)TERMINAL\r?\n/);
    expect(zonderTerminal.stdout, zonderTerminal.stderr).toContain('GEEN-TERMINAL');
  });
});

interface Signaaluitslag {
  code: number | null;
  signal: NodeJS.Signals | null;
  stderr: string;
  tijd: number;
  pid: number;
  tmpdir: string;
}

const wacht = (ms: number) => new Promise<void>((klaar) => setTimeout(klaar, ms));

async function stuurSignaal(signaal: 'SIGTERM' | 'SIGINT' | 'SIGHUP'): Promise<Signaaluitslag> {
  const pidDir = tmp('pnpm-pid-');
  const pidBestand = path.join(pidDir, 'pid');
  stubPidBestanden.push(pidBestand);
  const { bin } = pnpmStub(`echo $$ > "${pidBestand}"\nexec sleep 60`);
  const eigenTmp = tmp('pnpm-tmpdir-');
  const kind = spawn(process.execPath, [CLI, '--modus', 'setup'], {
    cwd: tmp('pnpm-project-'),
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { PATH: `${bin}:${path.dirname(process.execPath)}:/usr/bin:/bin`, HOME: tmp('pnpm-home-'), TMPDIR: eigenTmp },
  });
  kinderen.push(kind);
  let stderr = '';
  kind.stderr.on('data', (stuk: Buffer) => {
    stderr += stuk.toString('utf8');
  });
  kind.stdout.resume();
  const uitgang = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((klaar) =>
    kind.on('close', (code, sig) => {
      klaar({ code, signal: sig });
    }),
  );
  for (let i = 0; i < 100 && !existsSync(pidBestand); i++) await wacht(50);
  await wacht(100);
  const pid = Number.parseInt(readFileSync(pidBestand, 'utf8').trim(), 10);
  const start = Date.now();
  kind.kill(signaal);
  const eind = await Promise.race([uitgang, wacht(5000).then(() => ({ code: -1, signal: null }))]);
  return { ...eind, stderr, tijd: Date.now() - start, pid, tmpdir: eigenTmp };
}

async function bestaatNiet(pid: number): Promise<boolean> {
  for (let i = 0; i < 20; i++) {
    try {
      process.kill(pid, 0);
    } catch (fout) {
      return fout instanceof Error && Reflect.get(fout, 'code') === 'ESRCH';
    }
    await wacht(100);
  }
  return false;
}

describe('pnpm-sandbox/AC-9: signalen gaan door naar pnpm en de CLI ruimt op', () => {
  test.each([
    ['SIGTERM', 143],
    ['SIGINT', 130],
    ['SIGHUP', 129],
  ] as const)(
    'pnpm-sandbox/AC-9: %s: exitcode %i, melding, stub weg en geen pnpm-setup-map',
    async (signaal, exitcode) => {
      const r = await stuurSignaal(signaal);

      expect(r.signal, r.stderr).toBeNull();
      expect(r.code, r.stderr).toBe(exitcode);
      expect(r.tijd).toBeLessThan(5000);
      expect(r.stderr).toContain(`✗ pnpm install gestopt door ${signaal}`);
      expect(await bestaatNiet(r.pid), 'stubproces draait nog').toBe(true);
      expect(readdirSync(r.tmpdir).filter((n) => n.startsWith('pnpm-setup-'))).toStrictEqual([]);
    },
    20_000,
  );
});

interface ListenerCounts {
  at: 'mkdtemp' | 'rmSync';
  term: number;
  int: number;
  hup: number;
}

// Preload for the CLI subprocess: wraps fs.mkdtempSync and fs.rmSync (the CLI imports them by name, so the ESM named
// exports are synced) and records the signal listener counts at the moment the pnpm-setup- directory is made and removed.
const LISTENER_PRELOAD = `
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
const record = (at) => {
  const line = JSON.stringify({
    at,
    term: process.listenerCount('SIGTERM'),
    int: process.listenerCount('SIGINT'),
    hup: process.listenerCount('SIGHUP'),
  });
  fs.appendFileSync(process.env.LISTENER_LOG, line + '\\n');
};
const originalMkdtemp = fs.mkdtempSync;
const originalRm = fs.rmSync;
fs.mkdtempSync = (prefix, ...rest) => {
  const result = originalMkdtemp(prefix, ...rest);
  if (String(prefix).endsWith('pnpm-setup-')) record('mkdtemp');
  return result;
};
fs.rmSync = (target, ...rest) => {
  const result = originalRm(target, ...rest);
  if (String(target).includes('pnpm-setup-')) record('rmSync');
  return result;
};
syncBuiltinESMExports();
`;

function listenerCounts(): ListenerCounts[] {
  const dir = tmp('pnpm-listener-');
  const preload = path.join(dir, 'preload.mjs');
  const log = path.join(dir, 'listener.log');
  writeFileSync(preload, LISTENER_PRELOAD);
  const { bin } = pnpmStub('exit 0');
  const r = spawnSync(process.execPath, ['--import', preload, CLI, '--modus', 'setup'], {
    cwd: tmp('pnpm-project-'),
    encoding: 'utf8',
    timeout: 30_000,
    env: {
      PATH: `${bin}:${path.dirname(process.execPath)}:/usr/bin:/bin`,
      HOME: tmp('pnpm-home-'),
      TMPDIR: tmp('pnpm-tmpdir-'),
      LISTENER_LOG: log,
    },
  });
  expect(r.status, r.stderr).toBe(0);
  expect(existsSync(log), 'preload wrappers never ran').toBe(true);
  return readFileSync(log, 'utf8')
    .trim()
    .split('\n')
    .map((line) => unsafeCast<ListenerCounts>(JSON.parse(line), 'JSON line written by the preload in this file'));
}

describe('pnpm-sandbox/AC-9: signal handlers cover the whole base directory lifetime', () => {
  test.each(['mkdtemp', 'rmSync'] as const)(
    'pnpm-sandbox/AC-9: SIGTERM, SIGINT and SIGHUP handlers are registered at %s time',
    (at) => {
      const counts = listenerCounts().filter((s) => s.at === at);

      expect(counts, `no ${at} call recorded`).toHaveLength(1);
      expect(counts[0]?.term, 'SIGTERM listeners').toBeGreaterThanOrEqual(1);
      expect(counts[0]?.int, 'SIGINT listeners').toBeGreaterThanOrEqual(1);
      expect(counts[0]?.hup, 'SIGHUP listeners').toBeGreaterThanOrEqual(1);
    },
    40_000,
  );
});
