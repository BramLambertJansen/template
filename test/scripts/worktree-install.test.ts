import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence.ts';

// claude-sandbox-werkstraat/AC-10 (ADR 0085): `node scripts/kit/worktree-install.mjs` installs in a linked worktree
// without (complete) node_modules, with store, cache and state under os.tmpdir(), and refuses in all other cases.
// Contract of the module (pure core, no real pnpm in the unit tests):
//   worktreeInstallBesluit({ worktree: boolean, nodeModules: 'afwezig' | 'map' | 'symlink', gewijzigd: string[] })
//     -> { actie: 'installeren' } | { actie: 'weigeren', melding: string }
//     'map' does install (owner decision: an idempotent frozen install completes a half installation).
//   worktreeInstallCommando(tmp: string) -> { command: 'pnpm', args: string[], env: Record<string, string> }
//     args = ['install', '--frozen-lockfile', '--package-import-method=copy', '--store-dir=<p>', '--cache-dir=<q>'],
//     <p> and <q> under tmp (and different), and no other option at all. This is our own choice (the only options the
//     script passes); their validity was measured with real pnpm 11.28.x (see worktree-install-real-pnpm.test.ts): pnpm
//     refuses `--state-dir` with `Unknown option` (exit 1), `--cache-dir` is accepted. Own choice: the cache goes via a
//     CLI flag, because a CLI flag takes precedence over a global pnpm config of the user and XDG_CACHE_HOME does not.
//     The state has no flag and goes via XDG_STATE_HOME: env sets XDG_DATA_HOME, XDG_CACHE_HOME and XDG_STATE_HOME
//     under tmp.
//   worktreeInstallFeiten(root: string) -> { worktree, nodeModules, gewijzigd } from the real file system and git;
//     gewijzigd = managed files that differ from HEAD in the worktree (modified, deleted or untracked).
// The module is loaded dynamically, so that the typecheck passes before the implementation too and the tests fail on an
// assertion.
const REPO = path.join(import.meta.dirname, '../..');
const MODULE_PAD = '../../scripts/kit/worktree-install.mjs';
const mod: unknown = await import(MODULE_PAD);
// pnpm-sandbox: the pure core (pnpm arguments and XDG directories) lives in scripts/kit/pnpm-installeer.mjs.
const installMod: unknown = await import('../../scripts/kit/pnpm-installeer.mjs');

type Besluit = { actie: 'installeren' } | { actie: 'weigeren'; melding: string };
type Commando = { command: string; args: string[]; env: Record<string, string> };
type Feiten = { worktree: boolean; nodeModules: string; gewijzigd: string[] };

function veld(raw: unknown): Record<string, unknown> {
  if (typeof raw !== 'object' || raw === null) throw new Error('object expected');
  return Object.fromEntries(Object.entries(raw));
}

function strings(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.filter((s): s is string => typeof s === 'string') : [];
}

function exportFn(naam: string, bron: unknown = mod): (...args: unknown[]) => unknown {
  const f: unknown = typeof bron === 'object' && bron !== null ? Reflect.get(bron, naam) : undefined;
  // An assertion (no throw): a missing export is a failing test, not an import or type error.
  expect(typeof f, `export ${naam}`).toBe('function');
  if (typeof f !== 'function') return () => undefined;
  return (...args) => {
    const uit: unknown = Reflect.apply(f, bron, args);
    return uit;
  };
}

function worktreeInstallBesluit(feiten: { worktree: boolean; nodeModules: string; gewijzigd: string[] }): Besluit {
  const raw = veld(exportFn('worktreeInstallBesluit')(feiten));
  if (raw['actie'] === 'installeren') return { actie: 'installeren' };
  return { actie: 'weigeren', melding: typeof raw['melding'] === 'string' ? raw['melding'] : '' };
}

function worktreeInstallCommando(basis: string): Commando {
  const raw = veld(exportFn('pnpmInstallCommando', installMod)(basis, { modus: 'werkmap' }));
  const env = Object.fromEntries(
    Object.entries(veld(raw['env'])).flatMap(([k, v]) => (typeof v === 'string' ? [[k, v]] : [])),
  );
  return { command: String(raw['command']), args: strings(raw['args']), env };
}

function worktreeInstallFeiten(root: string): Feiten {
  const raw = veld(exportFn('worktreeInstallFeiten')(root));
  return {
    worktree: raw['worktree'] === true,
    nodeModules: String(raw['nodeModules']),
    gewijzigd: strings(raw['gewijzigd']),
  };
}

const GIT_ENV = {
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@example.com',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@example.com',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
};
const INHOUD: Record<string, string> = {
  'package.json': '{"name":"x","packageManager":"pnpm@11.0.0"}\n',
  'pnpm-lock.yaml': "lockfileVersion: '9.0'\n",
  'pnpm-workspace.yaml': 'packages: []\n',
  '.npmrc': 'strict-peer-dependencies=true\n',
  '.pnpmfile.cjs': 'module.exports = {};\n',
  '.pnpmfile.mjs': 'export default {};\n',
};
const BEHEERD = Object.keys(INHOUD);
const ALLEEN_UNTRACKED = ['.npmrc', '.pnpmfile.cjs', '.pnpmfile.mjs'];
// Own choice: the only options worktreeInstallCommando may pass (the state goes via XDG_STATE_HOME). Their validity
// was measured with real pnpm 11.28.x; only `--state-dir` is refused by pnpm.
const PNPM_INSTALL_OPTIES = ['frozen-lockfile', 'package-import-method', 'store-dir', 'cache-dir'];
// XDG_RUNTIME_DIR: pnpm 12 takes its store lock there, otherwise hard in /tmp (pnpm#16390, measured with 12.21.0).
const XDG = ['XDG_DATA_HOME', 'XDG_CACHE_HOME', 'XDG_STATE_HOME', 'XDG_RUNTIME_DIR'];
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tmp(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

function gitUit(cwd: string, ...args: string[]): string {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}

function kopieerKit(root: string): void {
  const kit = path.join(root, 'scripts/kit');
  mkdirSync(kit, { recursive: true });
  for (const naam of readdirSync(path.join(REPO, 'scripts/kit')))
    if (naam.endsWith('.mjs')) copyFileSync(path.join(REPO, 'scripts/kit', naam), path.join(kit, naam));
}

// Main checkout with the managed files committed (except `zonderInHead`), plus a linked worktree next to it.
function fixture(zonderInHead: string[] = []): { main: string; wt: string } {
  const main = tmp('wti-main-');
  gitUit(main, 'init', '-q', '-b', 'main');
  for (const [naam, inhoud] of Object.entries(INHOUD))
    if (!zonderInHead.includes(naam)) writeFileSync(path.join(main, naam), inhoud);
  gitUit(main, 'add', '.');
  gitUit(main, 'commit', '-q', '-m', 'init');
  const wt = path.join(tmp('wti-wt-'), 'wt');
  gitUit(main, 'worktree', 'add', '-q', '-b', 'feat', wt);
  kopieerKit(main);
  kopieerKit(wt);
  return { main, wt };
}

// Fake pnpm at the front of PATH: records arguments and the complete environment, installs nothing, ends with `exit`.
// Like the real pnpm it refuses an unknown option (allowlist PNPM_INSTALL_OPTIES): `Unknown option` on stderr, exit 1
// (measured with pnpm 11.28.5).
function nepPnpm(exit = 0): { bin: string; log: string } {
  const bin = tmp('wti-bin-');
  const log = path.join(bin, 'call.json');
  const regels = [
    `#!${process.execPath}`,
    `const allowed = ${JSON.stringify(PNPM_INSTALL_OPTIES)};`,
    'const args = process.argv.slice(2);',
    "const runtime = process.env.XDG_RUNTIME_DIR ?? '';",
    "const runtimeExists = runtime !== '' && require('node:fs').statSync(runtime, { throwIfNoEntry: false })?.isDirectory() === true;",
    `require('node:fs').writeFileSync(${JSON.stringify(log)}, JSON.stringify({ args, env: process.env, runtimeExists }));`,
    "const unknown = args.filter((a) => a.startsWith('-')).map((a) => a.replace(/^-+/, '').split('=')[0]).find((n) => !allowed.includes(n));",
    "if (unknown !== undefined) { process.stderr.write('[ERROR] Unknown option: \\'' + unknown + '\\'\\n'); process.exitCode = 1; }",
    `else process.exitCode = ${String(exit)};`,
    '',
  ];
  writeFileSync(path.join(bin, 'pnpm'), regels.join('\n'));
  chmodSync(path.join(bin, 'pnpm'), 0o755);
  return { bin, log };
}

// PATH directory with only git (a wrapper around the real git), without pnpm.
function alleenGit(): string {
  const echt = (process.env['PATH'] ?? '')
    .split(path.delimiter)
    .map((dir) => path.join(dir, 'git'))
    .find((kandidaat) => existsSync(kandidaat));
  expect(echt, 'git in PATH').toBeDefined();
  const bin = tmp('wti-gitbin-');
  writeFileSync(path.join(bin, 'git'), `#!/bin/sh\nexec ${echt ?? 'git'} "$@"\n`);
  chmodSync(path.join(bin, 'git'), 0o755);
  return bin;
}

const SCRIPT = 'scripts/kit/worktree-install.mjs';
// Variables the tests set themselves: never leak from the environment of the test runner.
const EIGEN_ENV =
  /^(XDG_|MISE_|npm_config_|pnpm_config_|CLAUDE_CODE_REMOTE$|GIT_(DIR|WORK_TREE|INDEX_FILE|OBJECT_DIRECTORY)$|NODE_OPTIONS$)/i;

interface Opties {
  env?: Record<string, string>;
  tmpdir?: string;
  script?: string;
  pathDirs?: string[];
}

// The CLI gets its own TMPDIR (os.tmpdir() reads TMPDIR), so that nothing stays behind in the real tmpdir.
function draai(cwd: string, bin: string | null, opties: Opties = {}) {
  const tb = opties.tmpdir ?? tmp('wti-tmpdir-');
  const basis = Object.fromEntries(
    Object.entries(process.env).filter(([k, v]) => v !== undefined && !EIGEN_ENV.test(k)),
  );
  const dirsInPath = opties.pathDirs ?? [...(bin === null ? [] : [bin]), process.env['PATH'] ?? ''];
  return spawnSync(process.execPath, [opties.script ?? SCRIPT], {
    cwd,
    encoding: 'utf8',
    env: { ...basis, ...GIT_ENV, TMPDIR: tb, PATH: dirsInPath.join(path.delimiter), ...opties.env },
  });
}

function basisMap(tb: string): string {
  return path.join(tb, `pnpm-worktree-${String(process.getuid?.() ?? 'gebruiker')}`);
}

function gitMetEnv(cwd: string, env: Record<string, string>, ...args: string[]): void {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV, ...env } });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
}

function aangeroepen(log: string): boolean {
  try {
    readFileSync(log);
    return true;
  } catch {
    return false;
  }
}

function logUit(log: string): { args: string[]; env: Record<string, string>; xdg: Record<string, string> } {
  const raw = veld(JSON.parse(readFileSync(log, 'utf8')));
  const env = Object.fromEntries(
    Object.entries(veld(raw['env'])).flatMap(([k, v]) => (typeof v === 'string' ? [[k, v]] : [])),
  );
  return { args: strings(raw['args']), env, xdg: Object.fromEntries(XDG.map((k) => [k, env[k] ?? ''])) };
}

function vlagWaarde(args: string[], vlag: string): string | undefined {
  const voorvoegsel = `--${vlag}=`;
  return args.find((a) => a.startsWith(voorvoegsel))?.slice(voorvoegsel.length);
}

function optieNamen(args: string[]): string[] {
  return args.slice(1).map((a) => a.replace(/^-+/, '').split('=')[0] ?? '');
}

function onder(basis: string, pad: string | undefined): boolean {
  return pad !== undefined && !path.relative(basis, path.resolve(pad)).startsWith('..');
}

describe('worktreeInstallBesluit', () => {
  const schoon = { worktree: true, nodeModules: 'afwezig', gewijzigd: [] };

  test('linked worktree, no node_modules, clean managed files: install', () => {
    expect(worktreeInstallBesluit(schoon)).toStrictEqual({ actie: 'installeren' });
  });

  // Reversed relative to the first version of this test (which did not let 'map' install): owner decision, the spec
  // drives this.
  test('existing (empty or half) node_modules directory: does install', () => {
    expect(worktreeInstallBesluit({ ...schoon, nodeModules: 'map' })).toStrictEqual({ actie: 'installeren' });
  });

  test('refusal on changed files names a next step (commit or owner)', () => {
    const besluit = worktreeInstallBesluit({ ...schoon, gewijzigd: ['pnpm-lock.yaml'] });

    expect('melding' in besluit ? besluit.melding : '').toMatch(/commit|owner/i);
  });

  test('main checkout: refuse with a message', () => {
    const besluit = worktreeInstallBesluit({ ...schoon, worktree: false });

    expect(besluit.actie).toBe('weigeren');
    expect('melding' in besluit ? besluit.melding : '').toMatch(/main checkout/i);
  });

  test('node_modules is a symlink: refuse with a message', () => {
    const besluit = worktreeInstallBesluit({ ...schoon, nodeModules: 'symlink' });

    expect(besluit.actie).toBe('weigeren');
    expect('melding' in besluit ? besluit.melding : '').toMatch(/symlink/i);
  });

  test.each(BEHEERD)('uncommitted change in %s: refuse and name the file', (bestand) => {
    const besluit = worktreeInstallBesluit({ ...schoon, gewijzigd: [bestand] });

    expect(besluit.actie).toBe('weigeren');
    expect('melding' in besluit ? besluit.melding : '').toContain(bestand);
  });
});

describe('worktreeInstallCommando', () => {
  // Changed relative to #630: --state-dir does not exist as a pnpm install option (measured with pnpm 11.28.x), the
  // state goes via XDG_STATE_HOME. --cache-dir does, and it is deliberately in the args (own choice): a CLI flag takes
  // precedence over a global pnpm config of the user, XDG_CACHE_HOME does not. XDG_CACHE_HOME stays under tmp as a
  // safety net.
  test('measured pnpm 11.28.5 contract: frozen lockfile, copy import, --store-dir and --cache-dir under tmp; state and safety net via XDG_*', () => {
    const basis = path.join(tmpdir(), 'pnpm-wt');
    const { command, args, env } = worktreeInstallCommando(basis);

    expect(command).toBe('pnpm');
    expect(args.slice(0, 2)).toStrictEqual(['install', '--frozen-lockfile']);
    expect(args).not.toContain('--no-frozen-lockfile');
    expect(args).not.toContain('--force');
    expect(args).toContain('--package-import-method=copy');
    expect(onder(basis, vlagWaarde(args, 'store-dir')), 'store-dir').toBe(true);
    expect(onder(basis, vlagWaarde(args, 'cache-dir')), 'cache-dir').toBe(true);
    for (const naam of XDG) expect(onder(basis, env[naam]), naam).toBe(true);
    // No reference to a global pnpm directory of the user.
    expectAbsent(JSON.stringify({ args, env }), /\.local\/share\/pnpm|\.cache\/pnpm|\.local\/state\/pnpm/, {
      recognizes: ['/home/u/.local/share/pnpm/store', '/home/u/.cache/pnpm', '/home/u/.local/state/pnpm'],
      allows: ['/tmp/pnpm-wt/store'],
    });
  });

  // Allowlist: our own choice of options, validity measured with pnpm 11.28.x; a new flag stands out here and must
  // first be measured against real pnpm and added to PNPM_INSTALL_OPTIES.
  test('own choice: only --frozen-lockfile, --package-import-method, --store-dir and --cache-dir (measured valid with pnpm 11.28.x); no --state-dir', () => {
    const basis = path.join(tmpdir(), 'pnpm-wt');
    const { args, env } = worktreeInstallCommando(basis);

    expect(args[0]).toBe('install');
    expect(args.slice(1).every((a) => a.startsWith('--'))).toBe(true);
    expect([...optieNamen(args)].sort()).toStrictEqual([...PNPM_INSTALL_OPTIES].sort());
    expect(onder(basis, vlagWaarde(args, 'cache-dir')), 'cache-dir').toBe(true);
    expect(vlagWaarde(args, 'cache-dir')).not.toBe(vlagWaarde(args, 'store-dir'));
    expectAbsent(args.join(' '), /--state-dir/, {
      recognizes: ['--state-dir=/x'],
      allows: ['--store-dir=/x', '--cache-dir=/x'],
    });
    // The state has no flag and accordingly comes under tmp only via the environment (cache: also as a safety net).
    for (const naam of XDG) expect(onder(basis, env[naam]), naam).toBe(true);
    expect(new Set(XDG.map((naam) => env[naam])).size).toBe(XDG.length);
  });
});

describe('fake pnpm (test helper)', () => {
  test('refuses an unknown option like the real pnpm: exit 1 and `Unknown option` on stderr', () => {
    const { bin } = nepPnpm();

    const r = spawnSync(path.join(bin, 'pnpm'), ['install', '--frozen-lockfile', '--state-dir=/x'], {
      encoding: 'utf8',
    });

    expect(r.status).toBe(1);
    expect(r.stderr).toContain("Unknown option: 'state-dir'");
  });

  test.each(PNPM_INSTALL_OPTIES)('accepts the valid option --%s', (optie) => {
    const { bin } = nepPnpm();

    const r = spawnSync(path.join(bin, 'pnpm'), ['install', '--' + optie + '=x'], { encoding: 'utf8' });

    expect(r.status, r.stderr).toBe(0);
  });
});

describe('worktreeInstallFeiten (real git fixture)', () => {
  test('linked worktree without node_modules and clean files', () => {
    const { wt } = fixture();

    expect(worktreeInstallFeiten(wt)).toStrictEqual({ worktree: true, nodeModules: 'afwezig', gewijzigd: [] });
  });

  test('main checkout: worktree false', () => {
    const { main } = fixture();

    expect(worktreeInstallFeiten(main).worktree).toBe(false);
  });

  test('node_modules as a symlink is recognized as a symlink', () => {
    const { wt } = fixture();
    symlinkSync(tmp('wti-target-'), path.join(wt, 'node_modules'));

    expect(worktreeInstallFeiten(wt).nodeModules).toBe('symlink');
  });

  test('empty node_modules directory is recognized as a directory', () => {
    const { wt } = fixture();
    mkdirSync(path.join(wt, 'node_modules'));

    expect(worktreeInstallFeiten(wt).nodeModules).toBe('map');
  });

  test.each(BEHEERD)('changed %s is in gewijzigd', (bestand) => {
    const { wt } = fixture();
    writeFileSync(path.join(wt, bestand), `${INHOUD[bestand] ?? ''}# changed\n`);

    expect(worktreeInstallFeiten(wt).gewijzigd).toStrictEqual([bestand]);
  });

  test.each(BEHEERD)('deleted %s is in gewijzigd', (bestand) => {
    const { wt } = fixture();
    rmSync(path.join(wt, bestand));

    expect(worktreeInstallFeiten(wt).gewijzigd).toStrictEqual([bestand]);
  });

  test.each(ALLEEN_UNTRACKED)('untracked %s (not in HEAD) is in gewijzigd', (bestand) => {
    const { wt } = fixture([bestand]);
    writeFileSync(path.join(wt, bestand), 'new\n');

    expect(worktreeInstallFeiten(wt).gewijzigd).toStrictEqual([bestand]);
  });

  test('staged change of pnpm-lock.yaml is in gewijzigd', () => {
    const { wt } = fixture();
    writeFileSync(path.join(wt, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\n# staged\n");
    gitUit(wt, 'add', 'pnpm-lock.yaml');

    expect(worktreeInstallFeiten(wt).gewijzigd).toStrictEqual(['pnpm-lock.yaml']);
  });

  test('staged as changed but restored in the worktree: not changed relative to HEAD', () => {
    const { wt } = fixture();
    writeFileSync(path.join(wt, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\n# staged\n");
    gitUit(wt, 'add', 'pnpm-lock.yaml');
    writeFileSync(path.join(wt, 'pnpm-lock.yaml'), INHOUD['pnpm-lock.yaml'] ?? '');

    expect(worktreeInstallFeiten(wt).gewijzigd).toStrictEqual([]);
  });

  // The content is compared with HEAD, so a change hidden from the index still counts.
  test.each(['--assume-unchanged', '--skip-worktree'])(
    'pnpm-lock.yaml changed but hidden with %s: is in gewijzigd',
    (vlag) => {
      const { wt } = fixture();
      gitUit(wt, 'update-index', vlag, 'pnpm-lock.yaml');
      writeFileSync(path.join(wt, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\n# hidden\n");

      expect(worktreeInstallFeiten(wt).gewijzigd).toStrictEqual(['pnpm-lock.yaml']);
    },
  );
});

describe('node scripts/kit/worktree-install.mjs (fake pnpm)', () => {
  // Changed relative to #630: the old assertion required --cache-dir and --state-dir under tmpdir; real pnpm 11.28.x
  // refuses --state-dir (state goes via XDG_STATE_HOME), but accepts --cache-dir, and that is back in the args (own
  // choice: a CLI flag takes precedence over a global pnpm config, XDG_CACHE_HOME does not).
  test('linked worktree: pnpm install with only valid options, store, cache and XDG directories under tmpdir; lockfile unchanged', () => {
    const { wt } = fixture();
    const { bin, log } = nepPnpm();
    const lockVoor = readFileSync(path.join(wt, 'pnpm-lock.yaml'), 'utf8');

    const tb = tmp('wti-tmpdir-');

    const r = draai(wt, bin, { tmpdir: tb });

    expect(r.status, r.stderr).toBe(0);
    expectAbsent(r.stderr, /Unknown option/, {
      recognizes: ["[ERROR] Unknown option: 'x'"],
      allows: ['install done'],
    });
    const { args, xdg } = logUit(log);
    expect(args.slice(0, 2)).toStrictEqual(['install', '--frozen-lockfile']);
    expect([...optieNamen(args)].sort()).toStrictEqual([...PNPM_INSTALL_OPTIES].sort());
    expect(onder(tb, vlagWaarde(args, 'store-dir')), 'store-dir').toBe(true);
    expect(onder(tb, vlagWaarde(args, 'cache-dir')), 'cache-dir').toBe(true);
    for (const naam of XDG) expect(onder(tb, xdg[naam]), naam).toBe(true);
    expect(readFileSync(path.join(wt, 'pnpm-lock.yaml'), 'utf8')).toBe(lockVoor);
  });

  test.each([
    { naam: 'empty directory', bestanden: new Array<string>() },
    { naam: 'half install (only .modules.yaml)', bestanden: ['.modules.yaml'] },
  ])('node_modules is a real $naam: pnpm install --frozen-lockfile is called', ({ bestanden }) => {
    const { wt } = fixture();
    mkdirSync(path.join(wt, 'node_modules'));
    for (const naam of bestanden) writeFileSync(path.join(wt, 'node_modules', naam), 'layoutVersion: 5\n');
    const { bin, log } = nepPnpm();

    const r = draai(wt, bin);

    expect(r.status, r.stderr).toBe(0);
    expect(logUit(log).args.slice(0, 2)).toStrictEqual(['install', '--frozen-lockfile']);
  });

  test('staged as changed and restored in the worktree: install', () => {
    const { wt } = fixture();
    writeFileSync(path.join(wt, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\n# staged\n");
    gitUit(wt, 'add', 'pnpm-lock.yaml');
    writeFileSync(path.join(wt, 'pnpm-lock.yaml'), INHOUD['pnpm-lock.yaml'] ?? '');
    const { bin, log } = nepPnpm();

    const r = draai(wt, bin);

    expect(r.status, r.stderr).toBe(0);
    expect(logUit(log).args.slice(0, 2)).toStrictEqual(['install', '--frozen-lockfile']);
  });

  test('main checkout: status 1, message, pnpm not called', () => {
    const { main } = fixture();
    const { bin, log } = nepPnpm();

    const r = draai(main, bin);

    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/main checkout/i);
    expect([aangeroepen(log)]).not.toContain(true);
  });

  test('node_modules is a symlink: status 1 and pnpm not called', () => {
    const { wt } = fixture();
    symlinkSync(tmp('wti-target-'), path.join(wt, 'node_modules'));
    const { bin, log } = nepPnpm();

    const r = draai(wt, bin);

    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/symlink/i);
    expect([aangeroepen(log)]).not.toContain(true);
  });

  test.each(BEHEERD)('changed %s: status 1, file named, pnpm not called', (bestand) => {
    const { wt } = fixture();
    writeFileSync(path.join(wt, bestand), `${INHOUD[bestand] ?? ''}# local\n`);
    const { bin, log } = nepPnpm();

    const r = draai(wt, bin);

    expect(r.status).toBe(1);
    expect(r.stderr).toContain(bestand);
    expect([aangeroepen(log)]).not.toContain(true);
  });

  test.each(BEHEERD)('deleted %s: status 1, file named, pnpm not called', (bestand) => {
    const { wt } = fixture();
    rmSync(path.join(wt, bestand));
    const { bin, log } = nepPnpm();

    const r = draai(wt, bin);

    expect(r.status).toBe(1);
    expect(r.stderr).toContain(bestand);
    expect([aangeroepen(log)]).not.toContain(true);
  });

  test.each(ALLEEN_UNTRACKED)('untracked %s: status 1, file named, pnpm not called', (bestand) => {
    const { wt } = fixture([bestand]);
    writeFileSync(path.join(wt, bestand), 'new\n');
    const { bin, log } = nepPnpm();

    const r = draai(wt, bin);

    expect(r.status).toBe(1);
    expect(r.stderr).toContain(bestand);
    expect([aangeroepen(log)]).not.toContain(true);
  });

  test('staged change of pnpm-lock.yaml: status 1 and pnpm not called', () => {
    const { wt } = fixture();
    writeFileSync(path.join(wt, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\n# staged\n");
    gitUit(wt, 'add', 'pnpm-lock.yaml');
    const { bin, log } = nepPnpm();

    const r = draai(wt, bin);

    expect(r.status).toBe(1);
    expect(r.stderr).toContain('pnpm-lock.yaml');
    expect([aangeroepen(log)]).not.toContain(true);
  });

  test('git diff fails (corrupt index): status 1, message without stack trace, pnpm not called', () => {
    const { wt } = fixture();
    const gitDir = path.resolve(wt, gitUit(wt, 'rev-parse', '--git-dir'));
    writeFileSync(path.join(gitDir, 'index'), 'not a valid index');
    const { bin, log } = nepPnpm();

    const r = draai(wt, bin);

    expect(r.status).toBe(1);
    expect(r.stderr.trim()).not.toBe('');
    expectAbsent(r.stderr, /\n\s+at\s/, {
      recognizes: ['Error: x\n    at foo (a.mjs:1:1)'],
      allows: ['git diff fails'],
    });
    expect([aangeroepen(log)]).not.toContain(true);
  });

  // K2: the check runs on the worktree root; from a subdirectory that is not a main checkout but a wrong cwd.
  test('started in a subdirectory of the worktree: refuse with "from the worktree root", not "main checkout"', () => {
    const { wt } = fixture();
    mkdirSync(path.join(wt, 'src'));
    const { bin, log } = nepPnpm();

    const r = draai(path.join(wt, 'src'), bin, { script: path.join(wt, SCRIPT) });

    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/worktree root/i);
    expectAbsent(r.stderr, /main checkout/i, {
      recognizes: ['this is the main checkout', 'Main checkout'],
      allows: ['run it from the worktree root'],
    });
    expect([aangeroepen(log)]).not.toContain(true);
  });

  test('refusal on a changed file names a next step (commit or owner)', () => {
    const { wt } = fixture();
    writeFileSync(path.join(wt, 'pnpm-lock.yaml'), 'different\n');
    const { bin } = nepPnpm();

    const r = draai(wt, bin);

    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/commit|owner/i);
  });
});

describe('node scripts/kit/worktree-install.mjs: base directory, environment and error paths', () => {
  test('base directory is a symlink: status 1 and pnpm not called', () => {
    const { wt } = fixture();
    const tb = tmp('wti-tmpdir-');
    symlinkSync(tmp('wti-target-'), basisMap(tb));
    const { bin, log } = nepPnpm();

    const r = draai(wt, bin, { tmpdir: tb });

    expect(r.status).toBe(1);
    expect(r.stderr.trim()).not.toBe('');
    expect([aangeroepen(log)]).not.toContain(true);
  });

  test('base directory with mode 0755: status 1 and pnpm not called', () => {
    const { wt } = fixture();
    const tb = tmp('wti-tmpdir-');
    mkdirSync(basisMap(tb));
    chmodSync(basisMap(tb), 0o755);
    const { bin, log } = nepPnpm();

    const r = draai(wt, bin, { tmpdir: tb });

    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/0700|accessible/i);
    expect([aangeroepen(log)]).not.toContain(true);
  });

  test('a new base directory is created with mode 0700 and under the given TMPDIR', () => {
    const { wt } = fixture();
    const tb = tmp('wti-tmpdir-');
    const { bin } = nepPnpm();

    const r = draai(wt, bin, { tmpdir: tb });

    expect(r.status, r.stderr).toBe(0);
    expect(lstatSync(basisMap(tb)).mode & 0o777).toBe(0o700);
  });

  test('pnpm is missing in PATH: status 1 and the message names scripts/bootstrap.sh', () => {
    const { wt } = fixture();

    const r = draai(wt, null, { pathDirs: [alleenGit()] });

    expect(r.status).toBe(1);
    expect(r.stderr).toContain('scripts/bootstrap.sh');
  });

  test('git is missing in PATH: status 1, message and pnpm not called', () => {
    const { wt } = fixture();
    const { bin, log } = nepPnpm();

    const r = draai(wt, null, { pathDirs: [bin] });

    expect(r.status).toBe(1);
    expect(r.stderr.trim()).not.toBe('');
    expect([aangeroepen(log)]).not.toContain(true);
  });

  test('a non-zero exit status of pnpm is passed on', () => {
    const { wt } = fixture();
    const { bin, log } = nepPnpm(3);

    const r = draai(wt, bin);

    expect(aangeroepen(log)).toBe(true);
    expect(r.status).toBe(3);
  });

  test('npm_config_*, NPM_CONFIG_*, pnpm_config_* and NODE_OPTIONS from the environment of the caller do not reach pnpm', () => {
    const { wt } = fixture();
    const { bin, log } = nepPnpm();
    const env = {
      npm_config_store_dir: '/elsewhere/store',
      NPM_CONFIG_REGISTRY: 'http://registry.example.invalid/',
      pnpm_config_ignore_scripts: 'false',
      NODE_OPTIONS: '--no-warnings',
      HARMLOOS: 'stays',
    };

    const r = draai(wt, bin, { env });

    expect(r.status, r.stderr).toBe(0);
    const doorgegeven = logUit(log).env;
    expect(Object.keys(doorgegeven).filter((k) => /^(npm|pnpm)_config_/i.test(k) || k === 'NODE_OPTIONS')).toEqual([]);
    expect(doorgegeven['HARMLOOS']).toBe('stays');
  });

  test('MISE_DATA_DIR and MISE_STATE_DIR of the caller are kept, XDG_* under tmp', () => {
    const { wt } = fixture();
    const tb = tmp('wti-tmpdir-');
    const { bin, log } = nepPnpm();

    const r = draai(wt, bin, {
      tmpdir: tb,
      env: {
        MISE_DATA_DIR: '/m/data',
        MISE_STATE_DIR: '/m/state',
        XDG_DATA_HOME: '/x/data',
        XDG_STATE_HOME: '/x/state',
      },
    });

    expect(r.status, r.stderr).toBe(0);
    const { env, xdg } = logUit(log);
    expect(env['MISE_DATA_DIR']).toBe('/m/data');
    expect(env['MISE_STATE_DIR']).toBe('/m/state');
    for (const naam of XDG) expect(onder(tb, xdg[naam]), naam).toBe(true);
  });

  // pnpm 12 does not create XDG_RUNTIME_DIR itself and then falls back on /tmp, which the sandbox may not write.
  test('XDG_RUNTIME_DIR is under tmp and already exists when pnpm starts (mode 0700)', () => {
    const { wt } = fixture();
    const tb = tmp('wti-tmpdir-');
    const { bin, log } = nepPnpm();

    const r = draai(wt, bin, { tmpdir: tb, env: { XDG_RUNTIME_DIR: '/run/user/elsewhere' } });

    expect(r.status, r.stderr).toBe(0);
    const raw = veld(JSON.parse(readFileSync(log, 'utf8')));
    expect(raw['runtimeExists']).toBe(true);
    const runtime = logUit(log).xdg['XDG_RUNTIME_DIR'] ?? '';
    expect(onder(tb, runtime), runtime).toBe(true);
    expect(statSync(runtime).mode & 0o777).toBe(0o700);
  });

  test('without MISE_*: derived from the original XDG_DATA_HOME and XDG_STATE_HOME', () => {
    const { wt } = fixture();
    const tb = tmp('wti-tmpdir-');
    const { bin, log } = nepPnpm();

    const r = draai(wt, bin, { tmpdir: tb, env: { XDG_DATA_HOME: '/x/data', XDG_STATE_HOME: '/x/state' } });

    expect(r.status, r.stderr).toBe(0);
    const { env, xdg } = logUit(log);
    expect(env['MISE_DATA_DIR']).toBe('/x/data/mise');
    expect(env['MISE_STATE_DIR']).toBe('/x/state/mise');
    for (const naam of XDG) expect(onder(tb, xdg[naam]), naam).toBe(true);
  });

  test('without MISE_* and XDG_*: derived from $HOME/.local/{share,state}/mise', () => {
    const { wt } = fixture();
    const tb = tmp('wti-tmpdir-');
    const thuis = tmp('wti-home-');
    const { bin, log } = nepPnpm();

    const r = draai(wt, bin, { tmpdir: tb, env: { HOME: thuis } });

    expect(r.status, r.stderr).toBe(0);
    const { env, xdg } = logUit(log);
    expect(env['MISE_DATA_DIR']).toBe(path.join(thuis, '.local/share/mise'));
    expect(env['MISE_STATE_DIR']).toBe(path.join(thuis, '.local/state/mise'));
    for (const naam of XDG) expect(onder(tb, xdg[naam]), naam).toBe(true);
  });

  // I5: Git environment variables of the caller may not redirect the comparison with HEAD.
  // The alternative index hides the change (assume-unchanged); the real index does not. Without scrubbing
  // GIT_INDEX_FILE the script would therefore not see the change.
  test('GIT_INDEX_FILE to an index that hides the lockfile change: still refuse', () => {
    const { wt } = fixture();
    const gitDir = path.resolve(wt, gitUit(wt, 'rev-parse', '--git-dir'));
    const alt = path.join(tmp('wti-idx-'), 'index');
    copyFileSync(path.join(gitDir, 'index'), alt);
    gitMetEnv(wt, { GIT_INDEX_FILE: alt }, 'update-index', '--assume-unchanged', 'pnpm-lock.yaml');
    writeFileSync(path.join(wt, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\n# changed\n");
    const { bin, log } = nepPnpm();

    const r = draai(wt, bin, { env: { GIT_INDEX_FILE: alt } });

    expect(r.status).toBe(1);
    expect(r.stderr).toContain('pnpm-lock.yaml');
    expect([aangeroepen(log)]).not.toContain(true);
  });

  // Point 1: a change hidden from the index still counts; the content is compared with HEAD.
  test.each(['--assume-unchanged', '--skip-worktree'])(
    'pnpm-lock.yaml changed but hidden with %s: CLI refuses and pnpm not called',
    (vlag) => {
      const { wt } = fixture();
      gitUit(wt, 'update-index', vlag, 'pnpm-lock.yaml');
      writeFileSync(path.join(wt, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\n# hidden\n");
      const { bin, log } = nepPnpm();

      const r = draai(wt, bin);

      expect(r.status).toBe(1);
      expect(r.stderr).toContain('pnpm-lock.yaml');
      expect([aangeroepen(log)]).not.toContain(true);
    },
  );

  // Point 2: `.git` is checked first; a broken git state in the main checkout does not change the refusal.
  test('main checkout with a broken index: main checkout refusal, not "git diff fails"', () => {
    const { main } = fixture();
    writeFileSync(path.join(main, '.git/index'), 'not a valid index');
    const { bin, log } = nepPnpm();

    const r = draai(main, bin);

    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/main checkout/i);
    expectAbsent(r.stderr, /git (diff|ls-files) fails/, {
      recognizes: ['git diff fails: index', 'git ls-files fails: x'],
      allows: ['this is the main checkout'],
    });
    expect([aangeroepen(log)]).not.toContain(true);
  });

  test('main checkout without a commit (HEAD unborn): main checkout refusal, not "git diff fails"', () => {
    const leeg = tmp('wti-empty-');
    gitUit(leeg, 'init', '-q', '-b', 'main');
    kopieerKit(leeg);
    const { bin, log } = nepPnpm();

    const r = draai(leeg, bin);

    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/main checkout/i);
    expectAbsent(r.stderr, /git (diff|ls-files|rev-parse) fails/, {
      recognizes: ['git diff fails: x', 'git rev-parse fails: y'],
      allows: ['this is the main checkout'],
    });
    expect([aangeroepen(log)]).not.toContain(true);
  });

  // Point 3: empty or relative values count as unset; MISE_* paths are always absolute.
  test('empty XDG_DATA_HOME, XDG_STATE_HOME: derived from $HOME', () => {
    const { wt } = fixture();
    const thuis = tmp('wti-home-');
    const { bin, log } = nepPnpm();

    const r = draai(wt, bin, { env: { HOME: thuis, XDG_DATA_HOME: '', XDG_STATE_HOME: '' } });

    expect(r.status, r.stderr).toBe(0);
    const { env } = logUit(log);
    expect(env['MISE_DATA_DIR']).toBe(path.join(thuis, '.local/share/mise'));
    expect(env['MISE_STATE_DIR']).toBe(path.join(thuis, '.local/state/mise'));
  });

  test('relative XDG_* and MISE_* values count as unset: derived absolute path', () => {
    const { wt } = fixture();
    const thuis = tmp('wti-home-');
    const { bin, log } = nepPnpm();

    const r = draai(wt, bin, {
      env: {
        HOME: thuis,
        XDG_DATA_HOME: 'rel/data',
        XDG_STATE_HOME: 'rel/state',
        MISE_DATA_DIR: 'rel/mise-data',
        MISE_STATE_DIR: 'rel/mise-state',
      },
    });

    expect(r.status, r.stderr).toBe(0);
    const { env } = logUit(log);
    expect(env['MISE_DATA_DIR']).toBe(path.join(thuis, '.local/share/mise'));
    expect(env['MISE_STATE_DIR']).toBe(path.join(thuis, '.local/state/mise'));
  });

  // Chosen: with an empty HOME and an empty XDG the script falls back on os.homedir() (the home dir from the user
  // database).
  test('empty HOME and empty XDG_*: fallback to os.homedir()', () => {
    const { wt } = fixture();
    const { bin, log } = nepPnpm();

    const r = draai(wt, bin, { env: { HOME: '', XDG_DATA_HOME: '', XDG_STATE_HOME: '' } });

    expect(r.status, r.stderr).toBe(0);
    const { env } = logUit(log);
    expect(env['MISE_DATA_DIR']).toBe(path.join(userInfo().homedir, '.local/share/mise'));
    expect(env['MISE_STATE_DIR']).toBe(path.join(userInfo().homedir, '.local/state/mise'));
    expect(path.isAbsolute(env['MISE_DATA_DIR'] ?? '')).toBe(true);
  });

  test('GIT_DIR and GIT_WORK_TREE to another repo whose HEAD holds the change: still refuse', () => {
    const { wt } = fixture();
    const wijziging = "lockfileVersion: '9.0'\n# changed\n";
    writeFileSync(path.join(wt, 'pnpm-lock.yaml'), wijziging);
    const andere = tmp('wti-other-');
    gitUit(andere, 'init', '-q', '-b', 'main');
    for (const [naam, inhoud] of Object.entries(INHOUD))
      writeFileSync(path.join(andere, naam), naam === 'pnpm-lock.yaml' ? wijziging : inhoud);
    gitUit(andere, 'add', '.');
    gitUit(andere, 'commit', '-q', '-m', 'other');
    const { bin, log } = nepPnpm();

    const r = draai(wt, bin, { env: { GIT_DIR: path.join(andere, '.git'), GIT_WORK_TREE: wt } });

    expect(r.status).toBe(1);
    expect(r.stderr).toContain('pnpm-lock.yaml');
    expect([aangeroepen(log)]).not.toContain(true);
  });
});
