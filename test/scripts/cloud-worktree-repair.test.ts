import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence.ts';
import { GIT_ENV } from '../support/git-env.ts';

// cloud-werkmap-herstel (docs/template/specs/cloud-werkmap-herstel.md): in a cloud session (CLAUDE_CODE_REMOTE=true)
// worktree-install also installs in the main checkout, with `--config.confirm-modules-purge=false`, and
// `pnpm pr:verify <nr> --without-worktree` fetches CI evidence on a PR head without a worktree. The modules are loaded
// dynamically, so that a missing export is a failing assertion and not an import error.
const REPO = path.join(import.meta.dirname, '../..');
const INSTALL_MODULE = '../../scripts/kit/worktree-install.mjs';
const VERIFY_MODULE = '../../scripts/kit/pr-verify.mjs';
const installMod: unknown = await import(INSTALL_MODULE);
const verifyMod: unknown = await import(VERIFY_MODULE);

const PURGE_FLAG = '--config.confirm-modules-purge=false';
const MAIN_CHECKOUT_MESSAGE =
  '✗ worktree-install refused: this is the main checkout; the owner sets it up with scripts/bootstrap.sh (docs/ENVIRONMENT.md)';
const USAGE = 'Usage: pnpm pr:verify <number> [--watch] [--without-worktree]';
const CLOUD_MESSAGE = '--without-worktree works only in a cloud session (CLAUDE_CODE_REMOTE=true)';

type Decision = { action: 'install' } | { action: 'refuse'; message: string };
type Command = { command: string; args: string[]; env: Record<string, string> };
type Facts = { worktree: boolean; nodeModules: string; changed: string[] };
type Outcome<T> = { ok: true; value: T } | { ok: false; error: string };

function field(raw: unknown): Record<string, unknown> {
  if (typeof raw !== 'object' || raw === null) throw new Error('object expected');
  return Object.fromEntries(Object.entries(raw));
}

function strings(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.filter((s): s is string => typeof s === 'string') : [];
}

function exportFn(mod: unknown, name: string): (...args: unknown[]) => unknown {
  const f: unknown = typeof mod === 'object' && mod !== null ? Reflect.get(mod, name) : undefined;
  // An assertion (no throw): a missing export is a failing test, not an import or type error.
  expect(typeof f, `export ${name}`).toBe('function');
  if (typeof f !== 'function') return () => undefined;
  return (...args) => {
    const out: unknown = Reflect.apply(f, mod, args);
    return out;
  };
}

function decision(facts: Record<string, unknown>): Decision {
  const raw = field(exportFn(installMod, 'worktreeInstallDecision')(facts));
  if (raw['action'] === 'install') return { action: 'install' };
  return { action: 'refuse', message: typeof raw['message'] === 'string' ? raw['message'] : '' };
}

function message(b: Decision): string {
  return b.action === 'refuse' ? b.message : '';
}

function command(base: string, ...cloud: boolean[]): Command {
  const raw = field(exportFn(installMod, 'worktreeInstallCommand')(base, ...cloud));
  const env = Object.fromEntries(
    Object.entries(field(raw['env'])).flatMap(([k, v]) => (typeof v === 'string' ? [[k, v]] : [])),
  );
  return { command: String(raw['command']), args: strings(raw['args']), env };
}

function facts(root: string, ...cloud: boolean[]): Facts {
  const raw = field(exportFn(installMod, 'worktreeInstallFacts')(root, ...cloud));
  return {
    worktree: raw['worktree'] === true,
    nodeModules: String(raw['nodeModules']),
    changed: strings(raw['changed']),
  };
}

function attemptQuery<T>(f: () => T): Outcome<T> {
  try {
    return { ok: true, value: f() };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

function argumentsFor(args: string[], cloud: boolean): Outcome<Record<string, unknown>> {
  const f = exportFn(verifyMod, 'argumentsFor');
  return attemptQuery(() => field(f(args, cloud)));
}

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tmp(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

const CONTENT: Record<string, string> = {
  'package.json': '{"name":"x","packageManager":"pnpm@11.0.0"}\n',
  'pnpm-lock.yaml': "lockfileVersion: '9.0'\n",
  'pnpm-workspace.yaml': 'packages: []\n',
  '.npmrc': 'strict-peer-dependencies=true\n',
};

function gitOutput(cwd: string, ...args: string[]): string {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}

// Main checkout (no linked worktree) with the managed files committed and the install script in it.
function mainCheckout(): string {
  const main = tmp('cwh-main-');
  gitOutput(main, 'init', '-q', '-b', 'main');
  for (const [name, content] of Object.entries(CONTENT)) writeFileSync(path.join(main, name), content);
  gitOutput(main, 'add', '.');
  gitOutput(main, 'commit', '-q', '-m', 'init');
  const kit = path.join(main, 'scripts/kit');
  mkdirSync(kit, { recursive: true });
  for (const name of readdirSync(path.join(REPO, 'scripts/kit')))
    if (name.endsWith('.mjs')) copyFileSync(path.join(REPO, 'scripts/kit', name), path.join(kit, name));
  return main;
}

// Fake pnpm: records the arguments and refuses an unknown option like the real pnpm. Only the options of the script
// plus the own flag `config.confirm-modules-purge` are allowed.
const PERMITTED = [
  'frozen-lockfile',
  'package-import-method',
  'store-dir',
  'cache-dir',
  'config.confirm-modules-purge',
];

function fakePnpm(): { bin: string; log: string } {
  const bin = tmp('cwh-bin-');
  const log = path.join(bin, 'aanroep.json');
  const lines = [
    `#!${process.execPath}`,
    `const allowed = ${JSON.stringify(PERMITTED)};`,
    'const args = process.argv.slice(2);',
    `require('node:fs').writeFileSync(${JSON.stringify(log)}, JSON.stringify({ args }));`,
    "const unknown = args.filter((a) => a.startsWith('-')).map((a) => a.replace(/^-+/, '').split('=')[0]).find((n) => !allowed.includes(n));",
    "if (unknown !== undefined) { process.stderr.write('[ERROR] Unknown option: \\'' + unknown + '\\'\\n'); process.exitCode = 1; }",
    '',
  ];
  writeFileSync(path.join(bin, 'pnpm'), lines.join('\n'));
  chmodSync(path.join(bin, 'pnpm'), 0o755);
  return { bin, log };
}

function pnpmArgs(log: string): string[] | null {
  try {
    return strings(field(JSON.parse(readFileSync(log, 'utf8')))['args']);
  } catch {
    return null;
  }
}

// The environment of the runner without CLAUDE_CODE_REMOTE (in a cloud session it is set): the test sets it itself.
function runScript(cwd: string, bin: string, cloud: boolean) {
  const base = Object.fromEntries(
    Object.entries(process.env).filter(
      ([k, v]) =>
        v !== undefined && !/^(XDG_|MISE_|npm_config_|pnpm_config_|CLAUDE_CODE_REMOTE$|NODE_OPTIONS$)/i.test(k),
    ),
  );
  return spawnSync(process.execPath, ['scripts/kit/worktree-install.mjs'], {
    cwd,
    encoding: 'utf8',
    env: {
      ...base,
      ...GIT_ENV,
      TMPDIR: tmp('cwh-tmpdir-'),
      PATH: [bin, process.env['PATH'] ?? ''].join(path.delimiter),
      ...(cloud ? { CLAUDE_CODE_REMOTE: 'true' } : {}),
    },
  });
}

describe('cloud-werkmap-herstel: worktreeInstallDecision', () => {
  const main = { worktree: false, nodeModules: 'absent', changed: [] };

  test.each(['absent', 'directory'])(
    'cloud-werkmap-herstel/AC-1: main checkout in the cloud with node_modules %s: install',
    (nodeModules) => {
      expect(decision({ ...main, nodeModules, cloud: true })).toStrictEqual({ action: 'install' });
    },
  );

  test.each(['absent', 'directory'])(
    'cloud-werkmap-herstel/AC-1: main checkout with cloud false or without cloud (node_modules %s): existing refusal',
    (nodeModules) => {
      const expected = { action: 'refuse', message: MAIN_CHECKOUT_MESSAGE };

      expect(decision({ ...main, nodeModules, cloud: false })).toStrictEqual(expected);
      expect(decision({ ...main, nodeModules })).toStrictEqual(expected);
    },
  );

  test('cloud-werkmap-herstel/AC-2: main checkout in the cloud with a symlink as node_modules: the same refusal as in a worktree', () => {
    const inCloud = decision({ ...main, nodeModules: 'symlink', cloud: true });
    const inWorktree = decision({ worktree: true, nodeModules: 'symlink', changed: [] });

    expect(inCloud.action).toBe('refuse');
    expect(message(inCloud)).toMatch(/symlink/i);
    expect(message(inCloud)).toBe(message(inWorktree));
    expectAbsent(message(inCloud), /main checkout/i, {
      recognizes: [MAIN_CHECKOUT_MESSAGE, 'Main checkout'],
      allows: ['node_modules is a symlink'],
    });
  });

  test('cloud-werkmap-herstel/AC-2: main checkout in the cloud with a changed package.json: the same refusal as in a worktree', () => {
    const changed = ['package.json'];
    const inCloud = decision({ ...main, changed, cloud: true });
    const inWorktree = decision({ worktree: true, nodeModules: 'absent', changed });

    expect(inCloud.action).toBe('refuse');
    expect(message(inCloud)).toContain('package.json');
    expect(message(inCloud)).toBe(message(inWorktree));
    expectAbsent(message(inCloud), /main checkout/i, {
      recognizes: [MAIN_CHECKOUT_MESSAGE, 'Main checkout'],
      allows: ['node_modules is a symlink'],
    });
  });
});

describe('cloud-werkmap-herstel: worktreeInstallCommand', () => {
  const base = path.join(tmpdir(), 'pnpm-wt');

  test('cloud-werkmap-herstel/AC-3: cloud true: --config.confirm-modules-purge=false is the last argument, the rest stays the same', () => {
    const inCloud = command(base, true);
    const plain = command(base);

    expect(inCloud.args.at(-1)).toBe(PURGE_FLAG);
    expect(inCloud.args.filter((a) => a === PURGE_FLAG)).toHaveLength(1);
    expect(inCloud.args.slice(0, -1)).toStrictEqual(plain.args);
    expect(inCloud.args.slice(0, 2)).toStrictEqual(['install', '--frozen-lockfile']);
  });

  test('cloud-werkmap-herstel/AC-3: without cloud or with cloud false: no purge flag and the current arguments', () => {
    const plain = command(base);
    const explicit = command(base, false);

    expect(plain.args.some((a) => a.includes('confirm-modules-purge'))).toBe(false);
    expect(explicit).toStrictEqual(plain);
    expect(plain.args).toStrictEqual([
      'install',
      '--frozen-lockfile',
      '--package-import-method=copy',
      expect.stringMatching(/^--store-dir=/),
      expect.stringMatching(/^--cache-dir=/),
    ]);
  });
});

describe('cloud-werkmap-herstel: worktreeInstallFacts (git fixture)', () => {
  test('cloud-werkmap-herstel/AC-4: main checkout with a differing package.json: with cloud true it is in gewijzigd, without cloud the list is empty', () => {
    const main = mainCheckout();
    writeFileSync(path.join(main, 'package.json'), '{"name":"x","packageManager":"pnpm@11.0.0","private":true}\n');

    const inCloud = facts(main, true);

    expect(inCloud.worktree).toBe(false);
    expect(inCloud.changed).toStrictEqual(['package.json']);
    expect(facts(main).changed).toStrictEqual([]);
    expect(facts(main, false).changed).toStrictEqual([]);
  });

  test('cloud-werkmap-herstel/AC-4: clean main checkout in the cloud: gewijzigd is empty', () => {
    const main = mainCheckout();

    expect(facts(main, true).changed).toStrictEqual([]);
  });
});

describe('cloud-werkmap-herstel: worktreeInstallFacts during a running merge (git fixture)', () => {
  const MERGE_PKG = '{"name":"x","packageManager":"pnpm@11.0.0","dependencies":{"a":"1"}}\n';
  const MERGE_LOCK = "lockfileVersion: '9.0'\n# new lockfile from main\n";

  // Uncommitted merge in `dir`: package.json and pnpm-lock.yaml are at the version of MERGE_HEAD.
  function startMerge(dir: string, baseBranch: string, update: () => void): void {
    gitOutput(dir, 'switch', '-q', '-c', 'zijtak');
    update();
    gitOutput(dir, 'add', '-A');
    gitOutput(dir, 'commit', '-q', '-m', 'zijtak');
    gitOutput(dir, 'switch', '-q', baseBranch);
    gitOutput(dir, 'merge', '--no-commit', '--no-ff', 'zijtak');
    expect(gitOutput(dir, 'rev-parse', '-q', '--verify', 'MERGE_HEAD')).toMatch(/^[0-9a-f]{40}$/);
  }

  function writeMergeVersions(dir: string): void {
    writeFileSync(path.join(dir, 'package.json'), MERGE_PKG);
    writeFileSync(path.join(dir, 'pnpm-lock.yaml'), MERGE_LOCK);
  }

  function withRunningMerge(): string {
    const main = mainCheckout();
    startMerge(main, 'main', () => {
      writeMergeVersions(main);
    });
    return main;
  }

  test('cloud-werkmap-herstel/AC-9: worktree equal to MERGE_HEAD but different from HEAD: gewijzigd is empty', () => {
    const main = withRunningMerge();

    expect(facts(main, true).changed).toStrictEqual([]);
  });

  test('cloud-werkmap-herstel/AC-9: managed file that differs from HEAD and MERGE_HEAD: is in gewijzigd', () => {
    const main = withRunningMerge();
    writeFileSync(path.join(main, 'package.json'), `${MERGE_PKG}# local\n`);

    expect(facts(main, true).changed).toStrictEqual(['package.json']);
  });

  test('cloud-werkmap-herstel/AC-9: the same merge without cloud: gewijzigd is empty', () => {
    const main = withRunningMerge();

    expect(facts(main).changed).toStrictEqual([]);
    expect(facts(main, false).changed).toStrictEqual([]);
  });

  test('cloud-werkmap-herstel/AC-9: linked worktree with a running merge: MERGE_HEAD does not count outside the cloud', () => {
    const main = mainCheckout();
    const wt = path.join(tmp('cwh-wt-'), 'wt');
    gitOutput(main, 'worktree', 'add', '-q', '-b', 'feat', wt);
    startMerge(wt, 'feat', () => {
      writeMergeVersions(wt);
    });

    expect(facts(wt).worktree).toBe(true);
    expect(facts(wt).changed).toStrictEqual(['package.json', 'pnpm-lock.yaml']);
    expect(facts(wt, false).changed).toStrictEqual(['package.json', 'pnpm-lock.yaml']);
  });

  test('cloud-werkmap-herstel/AC-9: .npmrc in HEAD, removed in MERGE_HEAD and absent during the merge: not in gewijzigd', () => {
    const main = mainCheckout();
    startMerge(main, 'main', () => gitOutput(main, 'rm', '-q', '.npmrc'));

    expect(existsSync(path.join(main, '.npmrc'))).toBe(false);
    expect(facts(main, true).changed).toStrictEqual([]);
  });
});

describe('cloud-werkmap-herstel: node scripts/kit/worktree-install.mjs (fake pnpm)', () => {
  test('cloud-werkmap-herstel/AC-5: CLAUDE_CODE_REMOTE=true in the main checkout: pnpm install with the purge flag as the last argument', () => {
    const main = mainCheckout();
    const { bin, log } = fakePnpm();

    const r = runScript(main, bin, true);

    expect(r.status, r.stderr).toBe(0);
    const args = pnpmArgs(log);
    expect(args?.slice(0, 2)).toStrictEqual(['install', '--frozen-lockfile']);
    expect(args?.at(-1)).toBe(PURGE_FLAG);
  });

  test('cloud-werkmap-herstel/AC-5: without CLAUDE_CODE_REMOTE in the main checkout: status 1, main checkout notice and pnpm not called', () => {
    const main = mainCheckout();
    const { bin, log } = fakePnpm();

    const r = runScript(main, bin, false);

    expect(r.status).toBe(1);
    expect(r.stderr).toContain(MAIN_CHECKOUT_MESSAGE);
    expect(pnpmArgs(log)).toBeNull();
  });
});

describe('cloud-werkmap-herstel: argumentsFor', () => {
  test.each([
    { args: ['12'], watch: false, withoutWorktree: false },
    { args: ['12', '--watch'], watch: true, withoutWorktree: false },
    { args: ['12', '--without-worktree'], watch: false, withoutWorktree: true },
    { args: ['12', '--watch', '--without-worktree'], watch: true, withoutWorktree: true },
    { args: ['12', '--without-worktree', '--watch'], watch: true, withoutWorktree: true },
  ])('cloud-werkmap-herstel/AC-6: valid in the cloud: $args', ({ args, watch, withoutWorktree }) => {
    expect(argumentsFor(args, true)).toStrictEqual({
      ok: true,
      value: { number: 12, watch, withoutWorktree },
    });
  });

  test.each([
    { name: 'no arguments', args: [] },
    { name: 'number missing, only a flag', args: ['--watch'] },
    { name: 'number after a flag', args: ['--watch', '12'] },
    { name: 'invalid number', args: ['0'] },
    { name: 'double --watch', args: ['12', '--watch', '--watch'] },
    { name: 'double --without-worktree', args: ['12', '--without-worktree', '--without-worktree'] },
    { name: 'second number', args: ['12', '13'] },
    { name: 'more than three arguments', args: ['12', '--watch', '--without-worktree', '--watch'] },
  ])('cloud-werkmap-herstel/AC-6: the usage message for $name', ({ args }) => {
    expect(argumentsFor(args, true)).toStrictEqual({ ok: false, error: USAGE });
    expect(argumentsFor(args, false)).toStrictEqual({ ok: false, error: USAGE });
  });

  test.each([
    { name: 'as the second argument', args: ['12', '--unknown'] },
    { name: 'as the third', args: ['12', '--watch', '--unknown'] },
  ])('cloud-werkmap-herstel/AC-6: an unknown flag $name is named', ({ args }) => {
    const error = 'pr-verify.mjs: unknown flag --unknown';
    expect(argumentsFor(args, true)).toStrictEqual({ ok: false, error });
    expect(argumentsFor(args, false)).toStrictEqual({ ok: false, error });
  });

  test.each([
    { name: 'only --without-worktree', args: ['12', '--without-worktree'] },
    { name: '--watch and --without-worktree', args: ['12', '--watch', '--without-worktree'] },
  ])('cloud-werkmap-herstel/AC-6: outside the cloud $name gives the cloud notice', ({ args }) => {
    expect(argumentsFor(args, false)).toStrictEqual({ ok: false, error: CLOUD_MESSAGE });
  });

  test('cloud-werkmap-herstel/AC-6: outside the cloud number and --watch keep working', () => {
    expect(argumentsFor(['12', '--watch'], false)).toStrictEqual({
      ok: true,
      value: { number: 12, watch: true, withoutWorktree: false },
    });
  });
});

describe('cloud-werkmap-herstel: prHeadMatches', () => {
  const SHA = 'a'.repeat(40);
  const OTHER_SHA = 'b'.repeat(40);
  const pr = { state: 'open', branch: 'feat/x', headSha: SHA };
  const matches = (p: Record<string, string>, expected: { branch: string; head: string }): unknown =>
    exportFn(verifyMod, 'prHeadMatches')(p, expected);

  test('cloud-werkmap-herstel/AC-7: open PR, same branch and same head SHA: true', () => {
    expect(matches(pr, { branch: 'feat/x', head: SHA })).toBe(true);
  });

  test('cloud-werkmap-herstel/AC-7: the head changes between two reads: false', () => {
    const recorded = { branch: 'feat/x', head: SHA };

    expect(matches(pr, recorded)).toBe(true);
    expect(matches({ ...pr, headSha: OTHER_SHA }, recorded)).toBe(false);
  });

  test('cloud-werkmap-herstel/AC-7: a PR that is not open or has another branch: false', () => {
    const expected = { branch: 'feat/x', head: SHA };
    const outcomes = [
      matches({ ...pr, state: 'closed' }, expected),
      matches({ ...pr, state: 'merged' }, expected),
      matches({ ...pr, state: '' }, expected),
      matches({ ...pr, branch: 'feat/y' }, expected),
    ];

    expect(outcomes).toStrictEqual([false, false, false, false]);
  });
});
