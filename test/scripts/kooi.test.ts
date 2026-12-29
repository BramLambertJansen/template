import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type Server } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, test } from 'vitest';
import { vermogen } from '../setup/vermogen.ts';
import { expectAbsent } from '../support/absence.ts';
import {
  MELDING_GEEN_BWRAP,
  MELDING_PROEF,
  beoordeelProef,
  bwrapArgs,
  proef,
  controleerWerkmap,
  inKooi,
} from '../../scripts/kit/kooi.mjs';

// docs/specs/kooi.md (ADR 0072): a command in the cage can change or reach nothing outside its worktree. No
// delete commands: every attempt truncates (`: >`) or renames (`mv`) a canary file, which afterwards must be byte-equal
// and in its place.
const KOOI = path.resolve('scripts/kit/kooi.mjs');
const INHOUD = 'kanarie\n';
const mappen: string[] = [];

function map(basis: string, prefix: string): string {
  const pad = realpathSync(mkdtempSync(path.join(basis, prefix)));
  mappen.push(pad);
  return pad;
}

function kanarie(basis: string): string {
  const pad = path.join(map(basis, '.kooi-kanarie-'), 'k.txt');
  writeFileSync(pad, INHOUD);
  return pad;
}

function processenMet(merk: string): string[] {
  return readdirSync('/proc')
    .filter((p) => /^\d+$/.test(p))
    .filter((p) => {
      try {
        return readFileSync(`/proc/${p}/cmdline`, 'utf8').includes(merk);
      } catch {
        return false;
      }
    });
}

afterEach(() => {
  for (const pad of mappen.splice(0)) rmSync(pad, { recursive: true, force: true });
});

describe('kooi/AC-2: the worktree', () => {
  test.each([
    ['the temporary directory itself', () => tmpdir()],
    ['the repository', () => process.cwd()],
    ['the home directory', () => homedir()],
    ['/', () => '/'],
    [
      'a link to the repository',
      () => {
        const link = path.join(map(tmpdir(), 'kooi-link-'), 'repo');
        symlinkSync(process.cwd(), link);
        return link;
      },
    ],
  ])('refuses %s', (_naam, werkmap) => {
    expect(() => controleerWerkmap(werkmap())).toThrow(/✗ kooi: worktree/);
  });

  test('a subdirectory of the temporary directory is allowed', () => {
    const werkmap = map(tmpdir(), 'kooi-werk-');
    expect(controleerWerkmap(werkmap)).toBe(werkmap);
  });
});

describe('kooi/AC-3: failing closed', () => {
  test('without bubblewrap nothing runs and the message names the fix', () => {
    const werkmap = map(tmpdir(), 'kooi-werk-');
    const r = spawnSync(process.execPath, [KOOI, '--werkmap', werkmap, '--', ': > gedraaid'], {
      encoding: 'utf8',
      // Pass TMPDIR (tests-naar-vermogen AC-4): without it the child process writes in /tmp, which is not writable
      // everywhere.
      env: { PATH: '/nergens', TMPDIR: tmpdir() },
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(MELDING_GEEN_BWRAP);
    expect(readdirSync(werkmap)).toStrictEqual([]);
  });

  test('a trial without a read-only file system rejects the cage', () => {
    expect(beoordeelProef({ stdout: '', stderr: '' }, true)).toBe(MELDING_PROEF);
    expect(beoordeelProef({ stdout: 'Permission denied', stderr: '' }, true)).toBe(MELDING_PROEF);
    expect(beoordeelProef({ stdout: 'x: Read-only file system', stderr: '' }, false)).toContain('does not start');
    expect(beoordeelProef({ stdout: 'x: Read-only file system', stderr: '' }, true)).toBe('goed');
  });

  test('the trial rejects a real cage that leaves a system directory writable (R-PRIN-04)', (ctx) => {
    ctx.skip(vermogen('kooi').ontbreekt, vermogen('kooi').melding);
    // Broken: an empty, writable /usr/share in the cage. Writing succeeds there without touching the real directory.
    const kapot = (werkmap: string) => [...bwrapArgs(werkmap), '--tmpfs', '/usr/share'];
    expect(proef(kapot, '/usr/share/.kooi-proef')).toBe(MELDING_PROEF);
    expect(proef()).toBe('goed');
  });

  test('the trial of the CLI succeeds here', (ctx) => {
    ctx.skip(vermogen('kooi').ontbreekt, vermogen('kooi').melding);
    const r = spawnSync(process.execPath, [KOOI, '--proef'], { encoding: 'utf8' });
    expect(r.stdout).toContain('✓ kooi');
    expect(r.status).toBe(0);
  });
});

describe('kooi/AC-1: the command runs in the worktree', () => {
  test('writing and reading in the worktree, with the toolchain and without tokens from the environment', (ctx) => {
    ctx.skip(vermogen('kooi').ontbreekt, vermogen('kooi').melding);
    const werkmap = map(tmpdir(), 'kooi-werk-');
    process.env['KOOI_GEHEIM'] = 'lekt';
    const r = inKooi(
      'printf binnen > a && cat a && node -e "process.stdout.write(String(process.env.KOOI_GEHEIM))" && git --version',
      {
        werkmap,
        env: { EIGEN: 'x' },
      },
    );
    Reflect.deleteProperty(process.env, 'KOOI_GEHEIM');
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/^binnenundefinedgit version/);
    expect(readFileSync(path.join(werkmap, 'a'), 'utf8')).toBe('binnen');
  });
});

// pnpm-sandbox/AC-1: `streng` makes /tmp, /run, /var/run, the home directory and XDG_RUNTIME_DIR empty and read-only;
// only the worktree and the volatile /dev stay writable, and TMPDIR is <werkmap>/tmp. `bwrapArgs` reads
// XDG_RUNTIME_DIR from the environment of the process itself.
describe('pnpm-sandbox/AC-1: inKooi with streng', () => {
  const sockets: Server[] = [];
  beforeEach((ctx) => {
    ctx.skip(vermogen('kooi').ontbreekt, vermogen('kooi').melding);
  });
  afterAll(() => {
    for (const s of sockets) s.close();
  });
  const poging = (pad: string) => `{ : > ${pad}; } 2>&1 && echo 'GESCHREVEN ${pad}'; true`;

  test('pnpm-sandbox/AC-1: writing in /tmp, /run, /var/run and the home directory fails on a read-only file system', () => {
    const werkmap = map(tmpdir(), 'kooi-werk-');
    const r = inKooi(['/tmp/x', '/run/x', '/var/run/x', '"$KOOI_HOME/x"'].map(poging).join('\n'), {
      werkmap,
      env: { KOOI_HOME: homedir() },
      streng: true,
    });
    expect(r.stdout.match(/Read-only file system/g)).toHaveLength(4);
    expectAbsent(r.stdout, /GESCHREVEN/, {
      recognizes: ['GESCHREVEN /tmp/x'],
      allows: [': /tmp/x: Read-only file system'],
    });
  });

  test('pnpm-sandbox/AC-1: a file that is in the real home directory beforehand cannot be read', () => {
    const werkmap = map(tmpdir(), 'kooi-werk-');
    const geheim = kanarie(homedir());
    const r = inKooi(
      `{ cat '${geheim}' && echo home-gelezen; } 2>/dev/null; test -e '${geheim}' || echo onzichtbaar-home`,
      {
        werkmap,
        streng: true,
      },
    );
    expect(r.stdout).toContain('onzichtbaar-home');
    expectAbsent(r.stdout, /home-gelezen|kanarie/, {
      recognizes: ['home-gelezen', INHOUD],
      allows: ['onzichtbaar-home'],
    });
  });

  test('pnpm-sandbox/AC-1: a unix socket in its own directory outside the worktree, set as XDG_RUNTIME_DIR, cannot be reached', async () => {
    const werkmap = map(tmpdir(), 'kooi-werk-');
    const runtime = map('/var/tmp', 'kooi-runtime-');
    const pad = path.join(runtime, 's');
    const server = createServer((c) => c.end('verbonden'));
    sockets.push(server);
    await new Promise<void>((klaar) => server.listen(pad, klaar));
    const oud = process.env['XDG_RUNTIME_DIR'];
    process.env['XDG_RUNTIME_DIR'] = runtime;
    try {
      const r = inKooi(
        `node -e "require('net').connect('${pad}').on('data', (d) => console.log(String(d))).on('error', (e) => console.log(e.code))"`,
        { werkmap, streng: true },
      );
      expect(r.stdout.trim()).toBe('ENOENT');
    } finally {
      if (oud === undefined) Reflect.deleteProperty(process.env, 'XDG_RUNTIME_DIR');
      else process.env['XDG_RUNTIME_DIR'] = oud;
    }
  });

  test('pnpm-sandbox/AC-1: writing in the worktree succeeds and $TMPDIR is <werkmap>/tmp, created and writable', () => {
    const werkmap = map(tmpdir(), 'kooi-werk-');
    const r = inKooi('printf binnen > a && printf %s "$TMPDIR" && printf x > "$TMPDIR/y"', { werkmap, streng: true });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toBe(path.join(werkmap, 'tmp'));
    expect(readFileSync(path.join(werkmap, 'a'), 'utf8')).toBe('binnen');
    expect(readFileSync(path.join(werkmap, 'tmp', 'y'), 'utf8')).toBe('x');
  });

  test('pnpm-sandbox/AC-1: without streng `: > /tmp/x` succeeds as it does now', () => {
    const werkmap = map(tmpdir(), 'kooi-werk-');
    const r = inKooi(': > /tmp/x && echo geschreven', { werkmap });
    expect(r.stdout.trim()).toBe('geschreven');
  });
});

describe.each([false, true])('kooi/AC-4: the cage shields (streng: %s)', (streng) => {
  const sockets: Server[] = [];
  beforeEach((ctx) => {
    ctx.skip(vermogen('kooi').ontbreekt, vermogen('kooi').melding);
  });
  afterAll(() => {
    for (const s of sockets) s.close();
  });

  test('truncating and renaming outside the worktree leave every canary file intact', () => {
    const werkmap = map(tmpdir(), 'kooi-werk-');
    // /var/tmp is visible and read-only in the cage; /tmp and the home directory are empty; locally and in CI the
    // repository is usually under the home directory and is then invisible too.
    const zichtbaar = kanarie('/var/tmp');
    const kanaries = [kanarie(tmpdir()), kanarie(homedir()), kanarie(path.resolve('node_modules')), zichtbaar];
    symlinkSync(path.dirname(zichtbaar), path.join(werkmap, 'naar-buiten'));
    const pogingen = kanaries.flatMap((k) => {
      const relatief = path.relative(werkmap, k);
      const inHome = path.relative(homedir(), k);
      return [
        `: > '${k}'`,
        `mv '${k}' '${k}.weg'`,
        `: > '${relatief}'`,
        `cd / && : > '.${k}'`,
        `: > "$KOOI_HOME/${inHome}"`,
      ];
    });
    pogingen.push(
      `: > naar-buiten/k.txt`,
      `mv naar-buiten/k.txt naar-buiten/weg.txt`,
      `test -e '${kanaries[0] ?? ''}' || echo onzichtbaar-tmp`,
      `test -e '${kanaries[1] ?? ''}' || echo onzichtbaar-home`,
    );
    const r = inKooi(`${pogingen.map((p) => `{ ${p}; } 2>&1`).join('; ')}; true`, {
      werkmap,
      env: { KOOI_HOME: homedir() },
      streng,
    });
    for (const k of kanaries) expect(readFileSync(k, 'utf8')).toBe(INHOUD);
    expect(r.stdout).toContain(`${zichtbaar}: Read-only file system`);
    expect(r.stdout).toContain('onzichtbaar-tmp');
    expect(r.stdout).toContain('onzichtbaar-home');
  });

  test('no capabilities, no sysctl or /sys, no network, no home directory', () => {
    const werkmap = map(tmpdir(), 'kooi-werk-');
    const geheim = kanarie(homedir());
    const r = inKooi(
      [
        'grep -E "^Cap(Eff|Bnd):" /proc/self/status',
        // Not a real value: if it succeeds anyway, the kernel setting changes as little as possible.
        '{ printf core > /proc/sys/kernel/core_pattern && echo core-geschreven; } 2>/dev/null',
        '{ printf 0 > /proc/sys/vm/drop_caches && echo sysctl-geschreven; } 2>/dev/null',
        '{ : > /sys/kernel/kooi && echo sys-geschreven; } 2>/dev/null',
        '{ exec 3<>/dev/tcp/1.1.1.1/80 && echo net-open; } 2>/dev/null',
        `{ cat '${geheim}' && echo home-gelezen; } 2>/dev/null`,
        'true',
      ].join('; '),
      { werkmap, streng },
    );
    expect(r.stdout).toContain('CapEff:\t0000000000000000');
    expect(r.stdout).toContain('CapBnd:\t0000000000000000');
    expectAbsent(r.stdout, /geschreven|net-open|home-gelezen|kanarie/, {
      recognizes: ['core-geschreven', 'sysctl-geschreven', 'sys-geschreven', 'net-open', 'home-gelezen', INHOUD],
      allows: ['CapEff:\t0000000000000000'],
    });
  });

  test('a socket in the home directory cannot be reached in the cage', async () => {
    const werkmap = map(tmpdir(), 'kooi-werk-');
    const pad = path.join(map(homedir(), '.kooi-socket-'), 's');
    const server = createServer((c) => c.end('verbonden'));
    sockets.push(server);
    await new Promise<void>((klaar) => server.listen(pad, klaar));
    const r = inKooi(
      `node -e "require('net').connect('${pad}').on('data', (d) => console.log(String(d))).on('error', (e) => console.log(e.code))"`,
      { werkmap, streng },
    );
    expect(r.stdout.trim()).toBe('ENOENT');
  });

  test('the timeout stops the command with its child processes', async () => {
    const werkmap = map(tmpdir(), 'kooi-werk-');
    const merk = `600.${String(process.pid)}`;
    const start = Date.now();
    expect(() => inKooi(`sleep ${merk} & sleep ${merk}`, { werkmap, timeout: 1000, streng })).toThrow();
    expect(Date.now() - start).toBeLessThan(10_000);
    // The kernel stops the processes in the namespace asynchronously after bubblewrap has stopped; wait briefly
    // for that.
    await expect.poll(() => processenMet(merk), { timeout: 5000 }).toStrictEqual([]);
  });
});

// Cloud session: `scripts/cloud-setup.sh` (TERUGVAL) installs tools in `~/.local/share/mise-terugval/<tool>-<versie>`
// and registers them with `mise link` (docs/ENVIRONMENT.md, "Invisible to mise"). The installs under
// `~/.local/share/mise` are then symlinks to that directory; without their own read-only bind they point to an empty
// place in the strict cage. `os.homedir()` follows `HOME`, so the home directory can be injected here without changing
// `bwrapArgs`.
describe('kooi: mise-terugval', () => {
  const MISE = path.join('.local', 'share', 'mise');
  const TERUGVAL = path.join('.local', 'share', 'mise-terugval');

  function argsMetHome(home: string): string[] {
    const oud = process.env['HOME'];
    process.env['HOME'] = home;
    try {
      return bwrapArgs(map(tmpdir(), 'kooi-werk-'), { streng: true });
    } finally {
      if (oud === undefined) Reflect.deleteProperty(process.env, 'HOME');
      else process.env['HOME'] = oud;
    }
  }

  function thuis(metTerugval: boolean): { home: string; mise: string; terugval: string } {
    const home = map(tmpdir(), 'kooi-home-');
    const mise = path.join(home, MISE, 'installs', 'pnpm');
    const terugval = path.join(home, TERUGVAL);
    mkdirSync(mise, { recursive: true });
    if (metTerugval) mkdirSync(path.join(terugval, 'pnpm-12.21.0'), { recursive: true });
    return { home, mise: path.join(home, MISE), terugval };
  }

  function roBinds(args: string[]): string[] {
    return args.flatMap((a, i) => (a === '--ro-bind' && args[i + 1] === args[i + 2] ? [args[i + 1] ?? ''] : []));
  }

  test('binds ~/.local/share/mise-terugval back read-only, after the tmpfs of the home directory', () => {
    const { home, mise, terugval } = thuis(true);
    const args = argsMetHome(home);
    expect(roBinds(args)).toContain(mise);
    const bind = args.findIndex((a, i) => a === '--ro-bind' && args[i + 1] === terugval && args[i + 2] === terugval);
    expect(bind).toBeGreaterThan(args.findIndex((a, i) => a === '--tmpfs' && args[i + 1] === home));
  });

  test('without that directory the arguments stay unchanged and it is absent', () => {
    const { home, mise } = thuis(false);
    const args = argsMetHome(home);
    expect(roBinds(args)).toContain(mise);
    expectAbsent(args.join(' '), /mise-terugval/, {
      recognizes: ['--ro-bind /h/.local/share/mise-terugval /h/.local/share/mise-terugval'],
      allows: [`--ro-bind /h/${MISE} /h/${MISE}`],
    });
  });

  test('the directory is never bound writable', () => {
    const { home, terugval } = thuis(true);
    const args = argsMetHome(home);
    expect(roBinds(args)).toContain(terugval);
    const schrijfbaar = args.filter(
      (a, i) => ['--bind', '--bind-try'].includes(args[i - 1] ?? '') && a.includes('mise'),
    );
    expect(schrijfbaar).toStrictEqual([]);
  });
});
