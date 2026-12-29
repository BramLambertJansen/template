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
import { pnpmInstallCommand, stdioFor } from '../../scripts/kit/pnpm-installeer.mjs';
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

const children: ChildProcess[] = [];
const stubPidFiles: string[] = [];

afterEach(() => {
  for (const kind of children.splice(0)) kind.kill('SIGKILL');
  // A red test may not leave a `sleep 60` behind.
  for (const file of stubPidFiles.splice(0)) {
    const pid = Number.parseInt(existsSync(file) ? readFileSync(file, 'utf8').trim() : '', 10);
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

describe('pnpm-sandbox/AC-4: the pure core pnpmInstallCommando', () => {
  const base = '/base';
  const xdg = {
    XDG_DATA_HOME: '/base/data',
    XDG_CACHE_HOME: '/base/xdg-cache',
    XDG_STATE_HOME: '/base/xdg-state',
    XDG_RUNTIME_DIR: '/base/xdg-run',
  };
  const worktreeArgs = [
    'install',
    '--frozen-lockfile',
    '--package-import-method=copy',
    '--store-dir=/base/store',
    '--cache-dir=/base/cache',
  ];
  const purge = '--config.confirm-modules-purge=false';

  test('pnpm-sandbox/AC-4: werkmap gives the arguments and environment of worktree-install', () => {
    expect(pnpmInstallCommand(base, { mode: 'werkmap' })).toStrictEqual({
      command: 'pnpm',
      args: worktreeArgs,
      env: xdg,
    });
  });

  test('pnpm-sandbox/AC-4: setup installs with the regular store and sets only XDG_RUNTIME_DIR', () => {
    expect(pnpmInstallCommand(base, { mode: 'setup' })).toStrictEqual({
      command: 'pnpm',
      args: ['install', '--frozen-lockfile'],
      env: { XDG_RUNTIME_DIR: '/base/xdg-run' },
    });
  });

  test('pnpm-sandbox/AC-4: cloud adds --config.confirm-modules-purge=false as the last argument, in both modes', () => {
    expect(pnpmInstallCommand(base, { mode: 'werkmap', cloud: true })).toStrictEqual({
      command: 'pnpm',
      args: [...worktreeArgs, purge],
      env: xdg,
    });
    expect(pnpmInstallCommand(base, { mode: 'setup', cloud: true })).toStrictEqual({
      command: 'pnpm',
      args: ['install', '--frozen-lockfile', purge],
      env: { XDG_RUNTIME_DIR: '/base/xdg-run' },
    });
  });
});

// The rule of AC-5. Quoted text and comments (`#` at the start of a word, up to the end of the line) are removed first;
// a comment with an apostrophe thus falls under the comment, because that starts earlier.
const SH_TEXT = /'[^']*'|"(?:\\.|[^"\\])*"|^#[^\n]*|(?<=\s)#[^\n]*/gm;
const SH_CALL = /(?:^|[;&|]|\b(?:then|do)\b|\bmise\s+exec\s+--)\s*pnpm\s+install\b/m;
const JS_CALL = /(['"])pnpm\1[\s\S]{0,200}(['"])install\2/;

function startPnpmInstall(file: string, text: string): boolean {
  if (file.endsWith('.sh')) return SH_CALL.test(text.replace(SH_TEXT, (m) => (m.startsWith('#') ? '' : 'Q')));
  return JS_CALL.test(text);
}

function scriptFiles(): string[] {
  return readdirSync(path.join(REPO, 'scripts'), { recursive: true })
    .map(String)
    .filter((p) => !p.split(path.sep).includes('node_modules') && /\.(sh|mjs|ts)$/.test(p))
    .sort();
}

describe('pnpm-sandbox/AC-5: only scripts/kit/pnpm-installeer.mjs starts a pnpm install', () => {
  test('pnpm-sandbox/AC-5: the rule recognizes the calls from the spec', () => {
    const recognized: [string, string][] = [
      ['a.sh', 'mise exec -- pnpm install --frozen-lockfile'],
      ['a.sh', 'cd x && pnpm install'],
      ['a.sh', 'pnpm install'],
      ['a.sh', 'build; pnpm install'],
      ['a.sh', 'build || pnpm install'],
      ['a.sh', 'build | pnpm install'],
      ['a.sh', 'if x; then pnpm install; fi'],
      ['a.sh', 'for x in y; do pnpm install; done'],
      ['a.mjs', "{ command: 'pnpm', args: ['install'] }"],
      ['a.ts', 'spawnSync("pnpm", ["install", "--frozen-lockfile"])'],
    ];
    for (const [file, text] of recognized) expect(startPnpmInstall(file, text), text).toBe(true);
  });

  test('pnpm-sandbox/AC-5: the rule leaves comments, messages and step names alone', () => {
    const permitted: [string, string][] = [
      ['a.sh', '# pnpm install'],
      ['a.sh', 'build # pnpm install'],
      ['a.sh', "printf '✗ pnpm install failed'"],
      ['a.sh', "'pnpm install --frozen-lockfile'"],
      ['a.sh', 'fail "run pnpm install first"'],
      ['a.sh', 'mise exec -- pnpm exec lefthook install'],
      ['a.mjs', "'pnpm install --frozen-lockfile'"],
      ['a.mjs', "console.error('run pnpm install first')"],
    ];
    expect(permitted.filter(([file, text]) => startPnpmInstall(file, text))).toStrictEqual([]);
  });

  test('pnpm-sandbox/AC-5: in the current scripts/ scripts/kit/pnpm-installeer.mjs is the only hit', () => {
    const hits = scriptFiles().filter((p) => startPnpmInstall(p, readFileSync(path.join(REPO, 'scripts', p), 'utf8')));

    expect(hits).toStrictEqual(['kit/pnpm-installeer.mjs']);
  });

  test('pnpm-sandbox/AC-5: worktree-install.mjs imports installeer from the module', () => {
    const source = readFileSync(path.join(REPO, 'scripts/kit/worktree-install.mjs'), 'utf8');

    expect(source).toMatch(/import\s*\{[^}]*\binstalleer\b[^}]*\}\s*from\s*['"]\.\/pnpm-installeer\.mjs['"]/);
  });

  test('pnpm-sandbox/AC-5: the module never imports worktree-install.mjs (the direction is one-way)', () => {
    const source = readFileSync(CLI, 'utf8');

    expectAbsent(source, /from\s+['"][^'"]*worktree-install/, {
      recognizes: ["import { x } from './worktree-install.mjs';", 'import y from "../kit/worktree-install"'],
      allows: ['// worktree-install.mjs calls this module', "import path from 'node:path';"],
    });
  });
});

// A pnpm stub on PATH. The CLI starts the stub as `pnpm`; the log file gets the arguments, the marker file proves a
// start.
function pnpmStub(body: string): { bin: string; log: string; marker: string } {
  const bin = tmp('pnpm-stub-');
  const log = path.join(bin, 'args.log');
  const marker = path.join(bin, 'started');
  writeFileSync(path.join(bin, 'pnpm'), `#!/bin/sh\necho "$@" >> "${log}"\n: > "${marker}"\n${body}\n`);
  chmodSync(path.join(bin, 'pnpm'), 0o755);
  return { bin, log, marker };
}

function runCli(mode: 'werkmap' | 'setup', bin: string, extra: { cloud?: boolean; tmpdir?: string } = {}) {
  return spawnSync(process.execPath, [CLI, '--modus', mode, ...(extra.cloud === true ? ['--cloud'] : [])], {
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
const LOCK_ERROR = "echo 'ERR_PNPM_STORE_DIR_OPEN_OPERATION_LOCK' >&2; exit 1";
const NETWORK_LINE = '✗ pnpm install failed (exit 1): probably no network → docs/ENVIRONMENT.md, Problemen.';
const TRUSTED_LINE =
  '  → is the network access of the environment set to Trusted (claude.ai/code)? Is the proxy reachable?';

describe('pnpm-sandbox/AC-6: the message after a failed install', () => {
  test.each(MODI)(
    'pnpm-sandbox/AC-6: lock error (%s): exit 1, "see the pnpm error above", not "no network"',
    (mode) => {
      const { bin } = pnpmStub(LOCK_ERROR);

      const r = runCli(mode, bin);

      expect(r.status, r.stderr).toBe(1);
      expect(r.stderr).toContain('ERR_PNPM_STORE_DIR_OPEN_OPERATION_LOCK');
      expect(r.stderr).toContain(
        '✗ pnpm install failed (exit 1): see the pnpm error above → docs/ENVIRONMENT.md, Problemen.',
      );
      expectAbsent(r.stderr, /probably no network/, {
        recognizes: [NETWORK_LINE],
        allows: ['✗ pnpm install failed (exit 1): see the pnpm error above → docs/ENVIRONMENT.md, Problemen.'],
      });
    },
  );

  test.each(['ERR_PNPM_FETCH_404', 'ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN'])(
    'pnpm-sandbox/AC-6: %s is a network error; without --cloud no second line',
    (code) => {
      const { bin } = pnpmStub(`echo '${code}' >&2; exit 1`);

      const r = runCli('werkmap', bin);

      expect(r.status, r.stderr).toBe(1);
      expect(r.stderr).toContain(NETWORK_LINE);
      expectAbsent(r.stderr, /Trusted/, {
        recognizes: [TRUSTED_LINE],
        allows: [NETWORK_LINE],
      });
    },
  );

  test('pnpm-sandbox/AC-6: with --cloud an indented second line about Trusted and the proxy follows the network message', () => {
    const { bin } = pnpmStub("echo 'ERR_PNPM_FETCH_404' >&2; exit 1");

    const r = runCli('setup', bin, { cloud: true });

    expect(r.status, r.stderr).toBe(1);
    expect(r.stderr).toContain(`${NETWORK_LINE}\n${TRUSTED_LINE}\n`);
  });

  test('pnpm-sandbox/AC-6: the exit code of pnpm comes back in the message and as the exit code of the CLI', () => {
    const { bin } = pnpmStub("echo 'something else' >&2; exit 3");

    const r = runCli('werkmap', bin);

    expect(r.status, r.stderr).toBe(3);
    expect(r.stderr).toContain('✗ pnpm install failed (exit 3): see the pnpm error above');
  });

  test('pnpm-sandbox/AC-6: a successful install gives exit 0 and no message; --cloud ends the arguments with the purge flag', () => {
    const { bin, log } = pnpmStub('exit 0');

    const r = runCli('setup', bin, { cloud: true });

    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr).not.toContain('✗');
    expect(readFileSync(log, 'utf8').trim()).toBe('install --frozen-lockfile --config.confirm-modules-purge=false');
  });
});

describe('pnpm-sandbox/AC-7: the base directory cannot be created', () => {
  test.each(MODI)(
    'pnpm-sandbox/AC-7: TMPDIR under /proc/none (%s): exit 1, base directory message, pnpm not started',
    (mode) => {
      const { bin, marker } = pnpmStub('exit 0');

      const r = runCli(mode, bin, { tmpdir: '/proc/none' });

      expect(r.status, r.stderr).toBe(1);
      expect(r.stderr).toMatch(/^✗ pnpm-installeer: \/proc\/none\S* cannot be created \(.+\); check TMPDIR$/m);
      // On every start the stub writes a log file and a marker file beside itself: so only `pnpm` is there.
      expect(readdirSync(path.dirname(marker)), 'pnpm was started').toStrictEqual(['pnpm']);
    },
  );
});

// The cage tests (AC-2, AC-3): a fixture project in a working directory under os.tmpdir(), installed with the real pnpm in the
// strict cage. The lockfile is a valid file for zero dependencies: the first document of the lockfile of the repo (the
// pnpm pin) plus an empty project document.
const packageName: unknown = JSON.parse(readFileSync(path.join(REPO, 'package.json'), 'utf8'));
const manager: unknown =
  typeof packageName === 'object' && packageName !== null ? Reflect.get(packageName, 'packageManager') : undefined;
const PACKAGE_MANAGER = typeof manager === 'string' ? manager : '';
const PIN = /^pnpm@([^+]+)/.exec(PACKAGE_MANAGER)?.[1] ?? '';

function fixtureLock(): string {
  const [, env] = readFileSync(path.join(REPO, 'pnpm-lock.yaml'), 'utf8').split(/^---\n/m);
  const project =
    "lockfileVersion: '9.0'\n\nsettings:\n  autoInstallPeers: true\n  excludeLinksFromLockfile: false\n\nimporters:\n\n  .: {}\n";
  return `---\n${env ?? ''}---\n${project}`;
}

// Outside the cage: the real pnpm binary (`mise which pnpm`, otherwise `which pnpm`, after realpath).
function realPnpm(): string {
  for (const [command, args] of [
    ['mise', ['which', 'pnpm']],
    ['which', ['pnpm']],
  ] as const) {
    const r = spawnSync(command, args, { cwd: REPO, encoding: 'utf8' });
    const filePath = r.stdout.trim();
    if (r.status === 0 && filePath !== '') return realpathSync(filePath);
  }
  throw new Error('✗ no pnpm found: neither `mise which pnpm` nor `which pnpm` gives a path');
}

function kooiFixture(): { worktree: string; filePath: string } {
  const bin = path.dirname(realPnpm());
  const version = spawnSync(path.join(bin, 'pnpm'), ['--version'], {
    cwd: tmpdir(),
    encoding: 'utf8',
    timeout: 30_000,
  }).stdout.trim();
  // Red, not skipped: in the cage pnpm would want to fetch another version without a network.
  expect(version, `pnpm in ${bin} is ${version}, the pin in package.json is ${PIN}`).toBe(PIN);
  const worktree = tmp('pnpm-kooi-');
  writeFileSync(
    path.join(worktree, 'package.json'),
    `${JSON.stringify({ name: 'fixture', version: '0.0.0', private: true, packageManager: PACKAGE_MANAGER })}\n`,
  );
  writeFileSync(path.join(worktree, 'pnpm-lock.yaml'), fixtureLock());
  // In CI the repo is under the home directory and invisible in the cage: the module travels along in the working directory.
  copyFileSync(CLI, path.join(worktree, 'pnpm-installeer.mjs'));
  // pnpm-installeer.mjs imports the shared word-table loader; without rails/ next to it the loader gives null.
  copyFileSync(path.join(REPO, 'scripts/kit/woordtabel.mjs'), path.join(worktree, 'woordtabel.mjs'));
  return { worktree, filePath: `${bin}:${path.dirname(process.execPath)}:${process.env['PATH'] ?? '/usr/bin:/bin'}` };
}

describe('pnpm-sandbox/AC-2 and AC-3: installing in the strict cage', () => {
  test(
    'pnpm-sandbox/AC-2: pnpm-installeer.mjs --modus werkmap installs the fixture project: status 0 and node_modules/.modules.yaml',
    (ctx) => {
      ctx.skip(vermogen('kooi').missing, vermogen('kooi').message);
      const { worktree, filePath } = kooiFixture();

      const r = inKooi('node pnpm-installeer.mjs --modus werkmap', {
        worktree,
        env: { PATH: filePath },
        timeout: LOCK_TIMEOUT,
        strict: true,
      });

      expect(r.status, `${r.stdout}${r.stderr}`).toBe(0);
      expect(existsSync(path.join(worktree, 'node_modules/.modules.yaml'))).toBe(true);
    },
    LOCK_TIMEOUT + 30_000,
  );

  test(
    'pnpm-sandbox/AC-3: pnpm install with the environment of werkmap but without XDG_RUNTIME_DIR fails in the cage (ADR 0110)',
    (ctx) => {
      ctx.skip(vermogen('kooi').missing, vermogen('kooi').message);
      const { worktree, filePath } = kooiFixture();
      const base = path.join(worktree, 'base');
      const { args, env } = pnpmInstallCommand(base, { mode: 'werkmap' });
      const withoutRuntime = Object.fromEntries(Object.entries(env).filter(([name]) => name !== 'XDG_RUNTIME_DIR'));

      const r = inKooi(`mkdir -p '${base}' && pnpm ${args.join(' ')}`, {
        worktree,
        env: { PATH: filePath, ...withoutRuntime },
        timeout: LOCK_TIMEOUT,
        strict: true,
      });

      expect(r.status, `${r.stdout}${r.stderr}`).not.toBe(0);
      // Not every error counts: it must be the lock outside the working directory that the cage stops.
      expect(`${r.stdout}${r.stderr}`).toMatch(/ERR_PNPM_STORE_DIR_OPEN_OPERATION_LOCK|Read-only file system|EROFS/);
    },
    LOCK_TIMEOUT + 30_000,
  );
});

describe('pnpm-sandbox/AC-8: terminal or module output', () => {
  test('pnpm-sandbox/AC-8: stdioVoor(true) inherits everything, stdioVoor(false) routes stdout and stderr through the module', () => {
    expect(stdioFor(true)).toStrictEqual(['inherit', 'inherit', 'inherit']);
    expect(stdioFor(false)).toStrictEqual(['inherit', 'pipe', 'pipe']);
  });

  test('pnpm-sandbox/AC-8: the stub sees a terminal under script -qec (pseudo-terminal) and not without script', (ctx) => {
    ctx.skip(
      spawnSync('which', ['script']).status !== 0,
      '`script` is missing (which script): pseudo-terminal test skipped',
    );
    const { bin } = pnpmStub('if [ -t 1 ]; then echo TERMINAL; else echo NO-TERMINAL; fi');
    const env = {
      PATH: `${bin}:${path.dirname(process.execPath)}:/usr/bin:/bin`,
      HOME: tmp('pnpm-home-'),
      TMPDIR: tmp('pnpm-tmpdir-'),
    };
    const call = `'${process.execPath}' '${CLI}' --modus setup`;

    const withTerminal = spawnSync('script', ['-qec', call, '/dev/null'], {
      cwd: tmp('pnpm-project-'),
      encoding: 'utf8',
      timeout: 30_000,
      env,
    });
    const withoutTerminal = spawnSync(process.execPath, [CLI, '--modus', 'setup'], {
      cwd: tmp('pnpm-project-'),
      encoding: 'utf8',
      timeout: 30_000,
      env,
    });

    expect(withTerminal.stdout, withTerminal.stderr).toMatch(/(^|\n|\r)TERMINAL\r?\n/);
    expect(withoutTerminal.stdout, withoutTerminal.stderr).toContain('NO-TERMINAL');
  });
});

interface SignalResult {
  code: number | null;
  signal: NodeJS.Signals | null;
  stderr: string;
  time: number;
  pid: number;
  tmpdir: string;
}

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

async function sendSignal(signal: 'SIGTERM' | 'SIGINT' | 'SIGHUP'): Promise<SignalResult> {
  const pidDir = tmp('pnpm-pid-');
  const pidFile = path.join(pidDir, 'pid');
  stubPidFiles.push(pidFile);
  const { bin } = pnpmStub(`echo $$ > "${pidFile}"\nexec sleep 60`);
  const ownTmp = tmp('pnpm-tmpdir-');
  const kind = spawn(process.execPath, [CLI, '--modus', 'setup'], {
    cwd: tmp('pnpm-project-'),
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { PATH: `${bin}:${path.dirname(process.execPath)}:/usr/bin:/bin`, HOME: tmp('pnpm-home-'), TMPDIR: ownTmp },
  });
  children.push(kind);
  let stderr = '';
  kind.stderr.on('data', (piece: Buffer) => {
    stderr += piece.toString('utf8');
  });
  kind.stdout.resume();
  const exit = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((done) =>
    kind.on('close', (code, sig) => {
      done({ code, signal: sig });
    }),
  );
  for (let i = 0; i < 100 && !existsSync(pidFile); i++) await wait(50);
  await wait(100);
  const pid = Number.parseInt(readFileSync(pidFile, 'utf8').trim(), 10);
  const start = Date.now();
  kind.kill(signal);
  const end = await Promise.race([exit, wait(5000).then(() => ({ code: -1, signal: null }))]);
  return { ...end, stderr, time: Date.now() - start, pid, tmpdir: ownTmp };
}

async function doesNotExist(pid: number): Promise<boolean> {
  for (let i = 0; i < 20; i++) {
    try {
      process.kill(pid, 0);
    } catch (error) {
      return error instanceof Error && Reflect.get(error, 'code') === 'ESRCH';
    }
    await wait(100);
  }
  return false;
}

describe('pnpm-sandbox/AC-9: signals pass on to pnpm and the CLI cleans up', () => {
  test.each([
    ['SIGTERM', 143],
    ['SIGINT', 130],
    ['SIGHUP', 129],
  ] as const)(
    'pnpm-sandbox/AC-9: %s: exit code %i, message, stub gone and no pnpm-setup- directory',
    async (signal, exitcode) => {
      const r = await sendSignal(signal);

      expect(r.signal, r.stderr).toBeNull();
      expect(r.code, r.stderr).toBe(exitcode);
      expect(r.time).toBeLessThan(5000);
      expect(r.stderr).toContain(`✗ pnpm install stopped by ${signal}`);
      expect(await doesNotExist(r.pid), 'stub process still running').toBe(true);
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
