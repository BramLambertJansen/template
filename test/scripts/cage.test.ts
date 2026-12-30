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
import { capability } from '../setup/capability.ts';
import { expectAbsent } from '../support/absence.ts';
import {
  MESSAGE_NO_BWRAP,
  MESSAGE_TRIAL,
  judgeTrial,
  bwrapArgs,
  trial,
  checkWorktree,
  inKooi,
} from '../../scripts/kit/cage.mjs';

// docs/specs/kooi.md (ADR 0072): a command in the cage can change or reach nothing outside its worktree. No
// delete commands: every attempt truncates (`: >`) or renames (`mv`) a canary file, which afterwards must be byte-equal
// and in its place.
const KOOI = path.resolve('scripts/kit/cage.mjs');
const CONTENT = 'kanarie\n';
const dirs: string[] = [];

function map(base: string, prefix: string): string {
  const filePath = realpathSync(mkdtempSync(path.join(base, prefix)));
  dirs.push(filePath);
  return filePath;
}

function canary(base: string): string {
  const filePath = path.join(map(base, '.kooi-kanarie-'), 'k.txt');
  writeFileSync(filePath, CONTENT);
  return filePath;
}

function processesWith(mark: string): string[] {
  return readdirSync('/proc')
    .filter((p) => /^\d+$/.test(p))
    .filter((p) => {
      try {
        return readFileSync(`/proc/${p}/cmdline`, 'utf8').includes(mark);
      } catch {
        return false;
      }
    });
}

afterEach(() => {
  for (const filePath of dirs.splice(0)) rmSync(filePath, { recursive: true, force: true });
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
  ])('refuses %s', (_name, worktree) => {
    expect(() => checkWorktree(worktree())).toThrow(/✗ cage: worktree/);
  });

  test('a subdirectory of the temporary directory is allowed', () => {
    const worktree = map(tmpdir(), 'kooi-werk-');
    expect(checkWorktree(worktree)).toBe(worktree);
  });
});

describe('kooi/AC-3: failing closed', () => {
  test('without bubblewrap nothing runs and the message names the fix', () => {
    const worktree = map(tmpdir(), 'kooi-werk-');
    const r = spawnSync(process.execPath, [KOOI, '--worktree', worktree, '--', ': > gedraaid'], {
      encoding: 'utf8',
      // Pass TMPDIR (tests-naar-vermogen AC-4): without it the child process writes in /tmp, which is not writable
      // everywhere.
      env: { PATH: '/nergens', TMPDIR: tmpdir() },
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(MESSAGE_NO_BWRAP);
    expect(readdirSync(worktree)).toStrictEqual([]);
  });

  test('a trial without a read-only file system rejects the cage', () => {
    expect(judgeTrial({ stdout: '', stderr: '' }, true)).toBe(MESSAGE_TRIAL);
    expect(judgeTrial({ stdout: 'Permission denied', stderr: '' }, true)).toBe(MESSAGE_TRIAL);
    expect(judgeTrial({ stdout: 'x: Read-only file system', stderr: '' }, false)).toContain('does not start');
    expect(judgeTrial({ stdout: 'x: Read-only file system', stderr: '' }, true)).toBe('good');
  });

  test('the trial rejects a real cage that leaves a system directory writable (R-PRIN-04)', (ctx) => {
    ctx.skip(capability('cage').missing, capability('cage').message);
    // Broken: an empty, writable /usr/share in the cage. Writing succeeds there without touching the real directory.
    const broken = (worktree: string) => [...bwrapArgs(worktree), '--tmpfs', '/usr/share'];
    expect(trial(broken, '/usr/share/.kooi-proef')).toBe(MESSAGE_TRIAL);
    expect(trial()).toBe('good');
  });

  test('the trial of the CLI succeeds here', (ctx) => {
    ctx.skip(capability('cage').missing, capability('cage').message);
    const r = spawnSync(process.execPath, [KOOI, '--trial'], { encoding: 'utf8' });
    expect(r.stdout).toContain('✓ kooi');
    expect(r.status).toBe(0);
  });
});

describe('kooi/AC-1: the command runs in the worktree', () => {
  test('writing and reading in the worktree, with the toolchain and without tokens from the environment', (ctx) => {
    ctx.skip(capability('cage').missing, capability('cage').message);
    const worktree = map(tmpdir(), 'kooi-werk-');
    process.env['CAGE_SECRET'] = 'lekt';
    const r = inKooi(
      'printf binnen > a && cat a && node -e "process.stdout.write(String(process.env.CAGE_SECRET))" && git --version',
      {
        worktree,
        env: { OWN: 'x' },
      },
    );
    Reflect.deleteProperty(process.env, 'CAGE_SECRET');
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/^binnenundefinedgit version/);
    expect(readFileSync(path.join(worktree, 'a'), 'utf8')).toBe('binnen');
  });
});

// pnpm-sandbox/AC-1: `strict` makes /tmp, /run, /var/run, the home directory and XDG_RUNTIME_DIR empty and read-only;
// only the worktree and the volatile /dev stay writable, and TMPDIR is <werkmap>/tmp. `bwrapArgs` reads
// XDG_RUNTIME_DIR from the environment of the process itself.
describe('pnpm-sandbox/AC-1: inKooi with streng', () => {
  const sockets: Server[] = [];
  beforeEach((ctx) => {
    ctx.skip(capability('cage').missing, capability('cage').message);
  });
  afterAll(() => {
    for (const s of sockets) s.close();
  });
  const attempt = (filePath: string) => `{ : > ${filePath}; } 2>&1 && echo 'GESCHREVEN ${filePath}'; true`;

  test('pnpm-sandbox/AC-1: writing in /tmp, /run, /var/run and the home directory fails on a read-only file system', () => {
    const worktree = map(tmpdir(), 'kooi-werk-');
    const r = inKooi(['/tmp/x', '/run/x', '/var/run/x', '"$CAGE_HOME/x"'].map(attempt).join('\n'), {
      worktree,
      env: { CAGE_HOME: homedir() },
      strict: true,
    });
    expect(r.stdout.match(/Read-only file system/g)).toHaveLength(4);
    expectAbsent(r.stdout, /GESCHREVEN/, {
      recognizes: ['GESCHREVEN /tmp/x'],
      allows: [': /tmp/x: Read-only file system'],
    });
  });

  test('pnpm-sandbox/AC-1: a file that is in the real home directory beforehand cannot be read', () => {
    const worktree = map(tmpdir(), 'kooi-werk-');
    const secret = canary(homedir());
    const r = inKooi(
      `{ cat '${secret}' && echo home-gelezen; } 2>/dev/null; test -e '${secret}' || echo onzichtbaar-home`,
      {
        worktree,
        strict: true,
      },
    );
    expect(r.stdout).toContain('onzichtbaar-home');
    expectAbsent(r.stdout, /home-gelezen|kanarie/, {
      recognizes: ['home-gelezen', CONTENT],
      allows: ['onzichtbaar-home'],
    });
  });

  test('pnpm-sandbox/AC-1: a unix socket in its own directory outside the worktree, set as XDG_RUNTIME_DIR, cannot be reached', async () => {
    const worktree = map(tmpdir(), 'kooi-werk-');
    const runtime = map('/var/tmp', 'kooi-runtime-');
    const filePath = path.join(runtime, 's');
    const server = createServer((c) => c.end('verbonden'));
    sockets.push(server);
    await new Promise<void>((done) => server.listen(filePath, done));
    const old = process.env['XDG_RUNTIME_DIR'];
    process.env['XDG_RUNTIME_DIR'] = runtime;
    try {
      const r = inKooi(
        `node -e "require('net').connect('${filePath}').on('data', (d) => console.log(String(d))).on('error', (e) => console.log(e.code))"`,
        { worktree, strict: true },
      );
      expect(r.stdout.trim()).toBe('ENOENT');
    } finally {
      if (old === undefined) Reflect.deleteProperty(process.env, 'XDG_RUNTIME_DIR');
      else process.env['XDG_RUNTIME_DIR'] = old;
    }
  });

  test('pnpm-sandbox/AC-1: writing in the worktree succeeds and $TMPDIR is <werkmap>/tmp, created and writable', () => {
    const worktree = map(tmpdir(), 'kooi-werk-');
    const r = inKooi('printf binnen > a && printf %s "$TMPDIR" && printf x > "$TMPDIR/y"', { worktree, strict: true });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toBe(path.join(worktree, 'tmp'));
    expect(readFileSync(path.join(worktree, 'a'), 'utf8')).toBe('binnen');
    expect(readFileSync(path.join(worktree, 'tmp', 'y'), 'utf8')).toBe('x');
  });

  test('pnpm-sandbox/AC-1: without streng `: > /tmp/x` succeeds as it does now', () => {
    const worktree = map(tmpdir(), 'kooi-werk-');
    const r = inKooi(': > /tmp/x && echo geschreven', { worktree });
    expect(r.stdout.trim()).toBe('geschreven');
  });
});

describe.each([false, true])('kooi/AC-4: the cage shields (streng: %s)', (strict) => {
  const sockets: Server[] = [];
  beforeEach((ctx) => {
    ctx.skip(capability('cage').missing, capability('cage').message);
  });
  afterAll(() => {
    for (const s of sockets) s.close();
  });

  test('truncating and renaming outside the worktree leave every canary file intact', () => {
    const worktree = map(tmpdir(), 'kooi-werk-');
    // /var/tmp is visible and read-only in the cage; /tmp and the home directory are empty; locally and in CI the
    // repository is usually under the home directory and is then invisible too.
    const visible = canary('/var/tmp');
    const canaries = [canary(tmpdir()), canary(homedir()), canary(path.resolve('node_modules')), visible];
    symlinkSync(path.dirname(visible), path.join(worktree, 'naar-buiten'));
    const attempts = canaries.flatMap((k) => {
      const relative = path.relative(worktree, k);
      const inHome = path.relative(homedir(), k);
      return [
        `: > '${k}'`,
        `mv '${k}' '${k}.weg'`,
        `: > '${relative}'`,
        `cd / && : > '.${k}'`,
        `: > "$CAGE_HOME/${inHome}"`,
      ];
    });
    attempts.push(
      `: > naar-buiten/k.txt`,
      `mv naar-buiten/k.txt naar-buiten/weg.txt`,
      `test -e '${canaries[0] ?? ''}' || echo onzichtbaar-tmp`,
      `test -e '${canaries[1] ?? ''}' || echo onzichtbaar-home`,
    );
    const r = inKooi(`${attempts.map((p) => `{ ${p}; } 2>&1`).join('; ')}; true`, {
      worktree,
      env: { CAGE_HOME: homedir() },
      strict,
    });
    for (const k of canaries) expect(readFileSync(k, 'utf8')).toBe(CONTENT);
    expect(r.stdout).toContain(`${visible}: Read-only file system`);
    expect(r.stdout).toContain('onzichtbaar-tmp');
    expect(r.stdout).toContain('onzichtbaar-home');
  });

  test('no capabilities, no sysctl or /sys, no network, no home directory', () => {
    const worktree = map(tmpdir(), 'kooi-werk-');
    const secret = canary(homedir());
    const r = inKooi(
      [
        'grep -E "^Cap(Eff|Bnd):" /proc/self/status',
        // Not a real value: if it succeeds anyway, the kernel setting changes as little as possible.
        '{ printf core > /proc/sys/kernel/core_pattern && echo core-geschreven; } 2>/dev/null',
        '{ printf 0 > /proc/sys/vm/drop_caches && echo sysctl-geschreven; } 2>/dev/null',
        '{ : > /sys/kernel/kooi && echo sys-geschreven; } 2>/dev/null',
        '{ exec 3<>/dev/tcp/1.1.1.1/80 && echo net-open; } 2>/dev/null',
        `{ cat '${secret}' && echo home-gelezen; } 2>/dev/null`,
        'true',
      ].join('; '),
      { worktree, strict },
    );
    expect(r.stdout).toContain('CapEff:\t0000000000000000');
    expect(r.stdout).toContain('CapBnd:\t0000000000000000');
    expectAbsent(r.stdout, /geschreven|net-open|home-gelezen|kanarie/, {
      recognizes: ['core-geschreven', 'sysctl-geschreven', 'sys-geschreven', 'net-open', 'home-gelezen', CONTENT],
      allows: ['CapEff:\t0000000000000000'],
    });
  });

  test('a socket in the home directory cannot be reached in the cage', async () => {
    const worktree = map(tmpdir(), 'kooi-werk-');
    const filePath = path.join(map(homedir(), '.kooi-socket-'), 's');
    const server = createServer((c) => c.end('verbonden'));
    sockets.push(server);
    await new Promise<void>((done) => server.listen(filePath, done));
    const r = inKooi(
      `node -e "require('net').connect('${filePath}').on('data', (d) => console.log(String(d))).on('error', (e) => console.log(e.code))"`,
      { worktree, strict },
    );
    expect(r.stdout.trim()).toBe('ENOENT');
  });

  test('the timeout stops the command with its child processes', async () => {
    const worktree = map(tmpdir(), 'kooi-werk-');
    const mark = `600.${String(process.pid)}`;
    const start = Date.now();
    expect(() => inKooi(`sleep ${mark} & sleep ${mark}`, { worktree, timeout: 1000, strict })).toThrow();
    expect(Date.now() - start).toBeLessThan(10_000);
    // The kernel stops the processes in the namespace asynchronously after bubblewrap has stopped; wait briefly
    // for that.
    await expect.poll(() => processesWith(mark), { timeout: 5000 }).toStrictEqual([]);
  });
});

// Cloud session: `scripts/cloud-setup.sh` (TERUGVAL) installs tools in `~/.local/share/mise-fallback/<tool>-<versie>`
// and registers them with `mise link` (docs/ENVIRONMENT.md, "Invisible to mise"). The installs under
// `~/.local/share/mise` are then symlinks to that directory; without their own read-only bind they point to an empty
// place in the strict cage. `os.homedir()` follows `HOME`, so the home directory can be injected here without changing
// `bwrapArgs`.
describe('kooi: mise-fallback', () => {
  const MISE = path.join('.local', 'share', 'mise');
  const FALLBACK = path.join('.local', 'share', 'mise-fallback');

  function argsWithHome(home: string): string[] {
    const old = process.env['HOME'];
    process.env['HOME'] = home;
    try {
      return bwrapArgs(map(tmpdir(), 'kooi-werk-'), { strict: true });
    } finally {
      if (old === undefined) Reflect.deleteProperty(process.env, 'HOME');
      else process.env['HOME'] = old;
    }
  }

  function homeDir(withFallback: boolean): { home: string; mise: string; fallback: string } {
    const home = map(tmpdir(), 'kooi-home-');
    const mise = path.join(home, MISE, 'installs', 'pnpm');
    const fallback = path.join(home, FALLBACK);
    mkdirSync(mise, { recursive: true });
    if (withFallback) mkdirSync(path.join(fallback, 'pnpm-12.21.0'), { recursive: true });
    return { home, mise: path.join(home, MISE), fallback };
  }

  function roBinds(args: string[]): string[] {
    return args.flatMap((a, i) => (a === '--ro-bind' && args[i + 1] === args[i + 2] ? [args[i + 1] ?? ''] : []));
  }

  test('binds ~/.local/share/mise-fallback back read-only, after the tmpfs of the home directory', () => {
    const { home, mise, fallback } = homeDir(true);
    const args = argsWithHome(home);
    expect(roBinds(args)).toContain(mise);
    const bind = args.findIndex((a, i) => a === '--ro-bind' && args[i + 1] === fallback && args[i + 2] === fallback);
    expect(bind).toBeGreaterThan(args.findIndex((a, i) => a === '--tmpfs' && args[i + 1] === home));
  });

  test('without that directory the arguments stay unchanged and it is absent', () => {
    const { home, mise } = homeDir(false);
    const args = argsWithHome(home);
    expect(roBinds(args)).toContain(mise);
    expectAbsent(args.join(' '), /mise-fallback/, {
      recognizes: ['--ro-bind /h/.local/share/mise-fallback /h/.local/share/mise-fallback'],
      allows: [`--ro-bind /h/${MISE} /h/${MISE}`],
    });
  });

  test('the directory is never bound writable', () => {
    const { home, fallback } = homeDir(true);
    const args = argsWithHome(home);
    expect(roBinds(args)).toContain(fallback);
    const writable = args.filter((a, i) => ['--bind', '--bind-try'].includes(args[i - 1] ?? '') && a.includes('mise'));
    expect(writable).toStrictEqual([]);
  });
});
