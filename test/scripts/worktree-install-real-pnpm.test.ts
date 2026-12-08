import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence.ts';

// Lesson at #630/#631: the fake pnpm in worktree-install.test.ts accepted `--state-dir`, real pnpm refuses
// it with `Unknown option`. These tests run the same args of `worktreeInstallCommando` against the REAL pnpm, without
// network (unreachable registry, only a local `file:` dependency). If pnpm does not start, the test fails; nothing is
// skipped.
// Limits: the test checks the option contract with the pnpm found here (`npm_execpath` or `pnpm` in PATH), not
// necessarily with the pnpm version package.json pins; the fixture pins that found version, otherwise pnpm switches and
// downloads. The repo settings from pnpm-workspace.yaml (strictDepBuilds, minimumReleaseAge, trustPolicy,
// verifyDepsBeforeRun) are outside this test.
// Note: the assertion that pnpm writes its cache under `--cache-dir` depends on an internal pnpm file name
// (`lockfile-verified.jsonl`, measured with pnpm 11.28.5 and 12.21.0). If that test is red after a pnpm bump, first
// check whether that file name still holds before you suspect the implementation or the script.
const MODULE_PAD = '../../scripts/kit/worktree-install.mjs';
const mod: unknown = await import(MODULE_PAD);
const PNPM = process.env['npm_execpath'] ?? 'pnpm';
const TIMEOUT = 20_000;
// Up to three pnpm calls per test (version, lockfile, install), each with `TIMEOUT`; vitest.config sets testTimeout to
// 15 s.
const TEST_TIMEOUT = 3 * TIMEOUT + 10_000;
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function veld(raw: unknown): Record<string, unknown> {
  if (typeof raw !== 'object' || raw === null) throw new Error('object verwacht');
  return Object.fromEntries(Object.entries(raw));
}

function commando(tmp: string): { args: string[]; env: Record<string, string> } {
  const f: unknown = typeof mod === 'object' && mod !== null ? Reflect.get(mod, 'worktreeInstallCommando') : undefined;
  expect(typeof f, 'export worktreeInstallCommando').toBe('function');
  if (typeof f !== 'function') return { args: [], env: {} };
  const raw = veld(Reflect.apply(f, mod, [tmp]));
  const args = Array.isArray(raw['args']) ? raw['args'].filter((a): a is string => typeof a === 'string') : [];
  const env = Object.fromEntries(
    Object.entries(veld(raw['env'])).flatMap(([k, v]) => (typeof v === 'string' ? [[k, v]] : [])),
  );
  return { args, env };
}

// Absolute path from the caller's environment; empty or relative counts as unset.
function absoluut(naam: string): string | undefined {
  const waarde = process.env[naam];
  return waarde !== undefined && path.isAbsolute(waarde) ? waarde : undefined;
}

// MISE_* directories with their original value (from the caller, otherwise derived from the original XDG_* or HOME),
// because in the test XDG_* points to tmp and HOME to an empty directory; this keeps any mise shim reachable.
function miseMappen(): Record<string, string> {
  const thuis = absoluut('HOME') ?? userInfo().homedir;
  return {
    MISE_DATA_DIR:
      absoluut('MISE_DATA_DIR') ?? path.join(absoluut('XDG_DATA_HOME') ?? path.join(thuis, '.local/share'), 'mise'),
    MISE_STATE_DIR:
      absoluut('MISE_STATE_DIR') ?? path.join(absoluut('XDG_STATE_HOME') ?? path.join(thuis, '.local/state'), 'mise'),
  };
}

// The caller's environment without npm_config_/pnpm_config_/NODE_OPTIONS (like the script), without
// CLAUDE_CODE_REMOTE (cloud-werkmap-herstel: that variable puts the install in cloud mode) and without CI (that would
// make --frozen-lockfile implicit). Then: an unreachable registry and no update notifier, so nothing touches the
// network.
function basisEnv(): Record<string, string> {
  const schoon = Object.entries(process.env).flatMap(([k, v]): [string, string][] =>
    v === undefined || /^((npm|pnpm)_config_|NODE_OPTIONS$|CI$|CLAUDE_CODE_REMOTE$)/i.test(k) ? [] : [[k, v]],
  );
  return {
    ...Object.fromEntries(schoon),
    npm_config_registry: 'http://127.0.0.1:9/',
    pnpm_config_registry: 'http://127.0.0.1:9/',
    npm_config_update_notifier: 'false',
    pnpm_config_update_notifier: 'false',
  };
}

function pnpm(cwd: string, args: string[], env: Record<string, string>) {
  return spawnSync(PNPM, args, { cwd, env, encoding: 'utf8', timeout: TIMEOUT });
}

// Error message for a failed pnpm: the start error (missing binary, timeout) is in it too.
function uitvoer(r: SpawnSyncReturns<string>): string {
  return [r.error?.message, r.stdout, r.stderr].filter((deel) => deel !== undefined && deel !== '').join('\n');
}

// The fixture has no packageManager pin: a different pin makes pnpm switch version and download, and pnpm 12 fetches
// registry metadata even with an equal pin to record its own version in the lockfile (ERR_PNPM_BAD_CONFIG_DEP
// without network, measured with 12.21.0). But first check that the found pnpm starts.
function pnpmStart(cwd: string, env: Record<string, string>): void {
  const r = pnpm(cwd, ['--version'], env);
  expect(r.status, uitvoer(r)).toBe(0);
}

function tmp(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

// Small fixture with a lockfile; the own temporary directory `eigen` holds store, cache and XDG directories, `home` is
// an empty fake home.
function fixture() {
  const base = tmp('wti-real-pnpm-');
  const dir = path.join(base, 'project');
  const dependency = path.join(base, 'dependency');
  const eigen = path.join(base, 'eigen');
  const home = path.join(base, 'home');
  for (const map of [dir, dependency, eigen, home]) mkdirSync(map);
  writeFileSync(path.join(dependency, 'package.json'), JSON.stringify({ name: 'local', version: '1.0.0' }));
  const { args, env } = commando(eigen);
  // The MISE_* directories are derived before HOME is replaced. HOME points to an empty directory: if pnpm still leaks
  // to the home besides XDG_*, --store-dir and --cache-dir, you see it there.
  const uitvoerEnv = { ...basisEnv(), ...miseMappen(), HOME: home, ...env };
  // The script itself creates the runtime directory (store lock of pnpm 12) before pnpm starts; so here too.
  if (env['XDG_RUNTIME_DIR'] !== undefined) mkdirSync(env['XDG_RUNTIME_DIR'], { recursive: true, mode: 0o700 });
  pnpmStart(eigen, uitvoerEnv);
  writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({
      name: 'worktree-install-fixture',
      version: '1.0.0',
      private: true,
      dependencies: { local: 'file:../dependency' },
    }),
  );
  const lock = pnpm(
    dir,
    ['install', '--lockfile-only', '--offline', `--store-dir=${path.join(eigen, 'store')}`],
    uitvoerEnv,
  );
  expect(lock.status, uitvoer(lock)).toBe(0);
  expect(existsSync(path.join(dir, 'pnpm-lock.yaml'))).toBe(true);
  return { dir, eigen, home, args, env: uitvoerEnv };
}

describe('worktreeInstallCommando tegen de echte pnpm', () => {
  test(
    'de args en env van het script worden door echte pnpm geaccepteerd; store onder de eigen tmp-map, home blijft leeg',
    { timeout: TEST_TIMEOUT },
    () => {
      const { dir, eigen, home, args, env } = fixture();
      expect(args).toContain('--frozen-lockfile');

      const r = pnpm(dir, args, env);

      expect(r.error, uitvoer(r)).toBeUndefined();
      expectAbsent(r.stderr, /Unknown option/, {
        recognizes: ["[ERROR] Unknown option: 'state-dir'", 'ERR_PNPM_UNKNOWN_OPTION: Unknown option: state-dir'],
        allows: ['Lockfile is up to date, resolution step is skipped'],
      });
      expect(r.status, uitvoer(r)).toBe(0);
      expect(existsSync(path.join(dir, 'node_modules/local/package.json'))).toBe(true);
      // Checked: the store (via --store-dir) is under the own directory and filled, and the fake home stays empty.
      expect(existsSync(path.join(eigen, 'store')), 'store onder tmp').toBe(true);
      expect(readdirSync(path.join(eigen, 'store')).length).toBeGreaterThan(0);
      expect(readdirSync(home), 'niets in de home van de gebruiker').toStrictEqual([]);
      // Measured with pnpm 11.28.5: even a frozen install with only a `file:` dependency writes a
      // `lockfile-verified.jsonl` in the cache directory (the path from `--cache-dir`); that is the only thing this
      // fixture demonstrably lands there.
      const cacheDir = args.find((a) => a.startsWith('--cache-dir='))?.slice('--cache-dir='.length);
      expect(cacheDir, '--cache-dir in de args van het script').toBeDefined();
      expect(
        path.relative(eigen, path.resolve(cacheDir ?? '')).startsWith('..'),
        'cache-dir onder de eigen tmp-map',
      ).toBe(false);
      expect(
        existsSync(path.join(cacheDir ?? '', 'lockfile-verified.jsonl')),
        'pnpm schreef zijn cache in --cache-dir',
      ).toBe(true);
    },
  );
});

describe('contract van echte pnpm (bewaakt dat de test zelf geloofwaardig blijft)', () => {
  // Measured with pnpm 11.28.2, 11.28.5 and 12.21.0: `install` accepts --cache-dir (exit 0), although it is not in the
  // help.
  test('accepteert --cache-dir als installoptie en schrijft zijn cache daar', { timeout: TEST_TIMEOUT }, () => {
    const { dir, eigen, env } = fixture();
    const cache = path.join(eigen, 'proef-cache');

    const r = pnpm(dir, ['install', '--frozen-lockfile', `--cache-dir=${cache}`], env);

    expect(r.error, uitvoer(r)).toBeUndefined();
    expectAbsent(r.stderr, /Unknown option/, {
      recognizes: ["[ERROR] Unknown option: 'cache-dir'"],
      allows: ['Lockfile is up to date, resolution step is skipped'],
    });
    expect(r.status, uitvoer(r)).toBe(0);
    expect(existsSync(path.join(cache, 'lockfile-verified.jsonl'))).toBe(true);
  });

  // Changed with pnpm 12: --state-dir became a valid install option there (12.21.0, `pnpm help install`), so this
  // contract now tests a truly unknown option. pnpm 11 reported `Unknown option` (exit 1), pnpm 12
  // `unexpected argument` (exit 2); the fake pnpm in worktree-install.test.ts refuses likewise with a non-zero exit.
  test('weigert een onbekende installoptie met een foutmelding en niet-nul exit', { timeout: TEST_TIMEOUT }, () => {
    const { dir, eigen, env } = fixture();

    const r = pnpm(dir, ['install', '--frozen-lockfile', `--geen-pnpm-optie=${path.join(eigen, 'x')}`], env);

    expect(r.error, uitvoer(r)).toBeUndefined();
    expect(r.status, uitvoer(r)).not.toBe(0);
    expect(r.stderr).toMatch(/Unknown option|unexpected argument/);
  });
});
