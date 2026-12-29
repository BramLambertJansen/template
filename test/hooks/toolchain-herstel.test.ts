import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { toolchainProblemIn } from '../../scripts/kit/toolchain.mjs';
import { GIT_ENV } from '../support/git-env.ts';

// Spec cloud-toolchain-zelfherstel (ADR 0112): the SessionStart hook `werkstraat toolchain-herstel`.
//
// Expected signatures (the module does not exist yet; the developer builds them exactly like this):
//   rails/hooks/lib/toolchain-herstel.mjs
//     export const INVOER: readonly string[]       pathspecs, each with `:(glob)` from the root (design point 5)
//     export const DEADLINE_MS: number             540_000 (< 600 s of the settings entry)
//     export const KILL_GRACE_MS: number           5_000 (between SIGTERM and SIGKILL)
//     export async function toolchainHerstel(payload: unknown, deps: HerstelDeps): Promise<{ stdout?: string; exit?: number }>
//   HerstelDeps = {
//     root: string;                                project root (git root); cwd of `bash scripts/cloud-setup.sh`
//     env: Record<string, string | undefined>;     environment of the hook: CLAUDE_CODE_REMOTE, HOME, PATH, RAILS_ANKER (anchor SHA)
//     deadlineMs?: number;                         default DEADLINE_MS
//     killGraceMs?: number;                        default KILL_GRACE_MS
//     pnpmTimeoutMs?: number;                      default 20_000 (PNPM_TIMEOUT_MS)
//   }
//   - payload.source must be 'startup' and env.CLAUDE_CODE_REMOTE 'true', otherwise no process, no output, exit 0.
//   - reads `process.version` (at the moment of the call, not when the module loads) for the Node check.
//   - starts commands via the PATH of `deps.env` (pnpm, git, bash); pnpm with cwd = deps.env.HOME.
//   - stdout is one line (ending in \n) or absent/empty; exit is always 0.
//   - log file: `<env.HOME>/.cache/werkstraat/toolchain-herstel.log` (stdout+stderr of the script).
//   rails/hooks/werkstraat.mjs: subcommand `toolchain-herstel` (runs toolchainHerstel with deps.root = project root,
//   deps.env = process.env); on an unexpected error it writes `✗ toolchain-herstel failed: <melding> (report this; the session starts as usual)`
//   to stdout and ends with exit 0.
const REPO = path.join(import.meta.dirname, '../..');
const EMPTY_RESULT = { stdout: undefined, exit: 0 };

interface RepairDeps {
  root: string;
  env: Record<string, string | undefined>;
  deadlineMs?: number;
  killGraceMs?: number;
  pnpmTimeoutMs?: number;
}
interface Result {
  stdout?: string;
  exit?: number;
}
interface RepairModule {
  INPUT: readonly string[];
  DEADLINE_MS: number;
  KILL_GRACE_MS: number;
  toolchainRepair: (payload: unknown, deps: RepairDeps) => Promise<Result>;
}

function isModule(mod: unknown): mod is RepairModule {
  return (
    typeof mod === 'object' &&
    mod !== null &&
    'INVOER' in mod &&
    Array.isArray(mod.INVOER) &&
    'DEADLINE_MS' in mod &&
    typeof mod.DEADLINE_MS === 'number' &&
    'KILL_GRACE_MS' in mod &&
    typeof mod.KILL_GRACE_MS === 'number' &&
    'toolchainHerstel' in mod &&
    typeof mod.toolchainHerstel === 'function'
  );
}

// Dynamic and via a variable: the module does not exist yet, and a static import would break the typecheck.
const MODULE_PATH = pathToFileURL(path.join(REPO, 'rails/hooks/lib/toolchain-herstel.mjs')).href;
async function load(): Promise<RepairModule> {
  const mod: unknown = await import(/* @vite-ignore */ MODULE_PATH);
  if (!isModule(mod))
    throw new Error(
      'rails/hooks/lib/toolchain-herstel.mjs does not export INVOER, DEADLINE_MS, KILL_GRACE_MS and toolchainHerstel',
    );
  return mod;
}

const dirs: string[] = [];

afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tmp(prefix: string): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), prefix)));
  dirs.push(dir);
  return dir;
}

function git(cwd: string, ...args: string[]): string {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}

function filePath(command: string): string {
  const found = (process.env['PATH'] ?? '')
    .split(path.delimiter)
    .map((dir) => path.join(dir, command))
    .find((candidate) => existsSync(candidate));
  return found ?? command;
}
const REAL = { git: filePath('git'), bash: filePath('bash') };

const PIN = { node: '26.13.0', pnpm: '12.21.0' };
const DEFAULT_SCRIPT = '#!/bin/bash\necho SCRIPT-STDOUT\necho SCRIPT-STDERR >&2\nexit "${SCRIPT_EXIT:-0}"\n';

type Markings = 'beide' | 'typescript-mist';
interface Options {
  nodePin?: string | null;
  packageManager?: string | null;
  markings?: Markings;
  script?: string;
  files?: Record<string, string>;
  pnpmVersion?: string;
}
interface Worktree {
  root: string;
  home: string;
  log: string;
  anchor: string;
  env: Record<string, string | undefined>;
  logFile: string;
}

/** A log stub: writes `naam<TAB>arg…<TAB>@cwd` to STUB_LOG and then runs `uitvoer`. */
function logStub(dir: string, name: string, output: string): void {
  const file = path.join(dir, name);
  const line = `printf '%s' ${name}; for a in "$@"; do printf '\\t%s' "$a"; done; printf '\\t@%s\\n' "$PWD" >> "$STUB_LOG"`;
  writeFileSync(file, `#!/bin/sh\n{ ${line.replace(' >> "$STUB_LOG"', '')}; } >> "$STUB_LOG"\n${output}\n`);
  chmodSync(file, 0o755);
}

/**
 * A temporary git repo with the install inputs checked in; the anchor is that commit. The pins are in the commit; the
 * deviation of the installed version comes from `process.version` and the pnpm stub.
 */
function makeWorktree(o: Options = {}): Worktree {
  const root = tmp('th-root-');
  const home = tmp('th-home-');
  const stubs = tmp('th-stubs-');
  const log = path.join(tmp('th-log-'), 'stub.log');
  writeFileSync(log, '');
  git(root, 'init', '-q', '-b', 'main');
  const nodePin = o.nodePin === undefined ? PIN.node : o.nodePin;
  const pm = o.packageManager === undefined ? `pnpm@${PIN.pnpm}` : o.packageManager;
  const files: Record<string, string> = {
    'package.json': JSON.stringify(pm === null ? { name: 'x' } : { name: 'x', packageManager: pm }),
    'mise.toml': nodePin === null ? '[tools]\npnpm = "12"\n' : `[tools]\nnode = "${nodePin}"\n`,
    'scripts/cloud-setup.sh': o.script ?? DEFAULT_SCRIPT,
    'scripts/kit/toolchain.mjs': '// kit\n',
    'src/x.ts': 'export const x = 1;\n',
    '.gitignore': 'node_modules/\nmise.local.toml\n',
    ...o.files,
  };
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), content);
  }
  chmodSync(path.join(root, 'scripts/cloud-setup.sh'), 0o755);
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'anchor');
  const anchor = git(root, 'rev-parse', 'HEAD');
  mkdirSync(path.join(root, 'node_modules'), { recursive: true });
  writeFileSync(path.join(root, 'node_modules/.modules.yaml'), '{}');
  if (o.markings !== 'typescript-mist') {
    mkdirSync(path.join(root, 'node_modules/typescript'), { recursive: true });
    writeFileSync(path.join(root, 'node_modules/typescript/package.json'), '{}');
  }
  logStub(stubs, 'pnpm', 'if [ -n "$PNPM_HANG" ]; then exec sleep 30; fi\nprintf "%s\\n" "$PNPM_VERSIE"');
  logStub(stubs, 'mise', 'exit 0');
  logStub(stubs, 'git', `exec ${REAL.git} "$@"`);
  logStub(stubs, 'bash', `exec ${REAL.bash} "$@"`);
  const env = {
    PATH: `${stubs}${path.delimiter}${process.env['PATH'] ?? ''}`,
    HOME: home,
    STUB_LOG: log,
    PNPM_VERSIE: o.pnpmVersion ?? '11.28.2',
    RAILS_ANKER: anchor,
    CLAUDE_CODE_REMOTE: 'true',
    ...GIT_ENV,
  };
  return { root, home, log, anchor, env, logFile: path.join(home, '.cache/werkstraat/toolchain-herstel.log') };
}

/** The calls the stubs recorded: `{ naam, args, cwd }`. */
function calls(w: Worktree): { name: string; args: string[]; cwd: string }[] {
  return readFileSync(w.log, 'utf8')
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => {
      const parts = line.split('\t');
      const cwd = (parts.pop() ?? '').slice(1);
      return { name: parts[0] ?? '', args: parts.slice(1), cwd };
    });
}
const scriptStarted = (w: Worktree) => calls(w).some((a) => a.name === 'bash');

const lines = (stdout: string | undefined) => (stdout ?? '').split('\n').filter((r) => r !== '');

/** Runs the hook with `process.version` injected as `node`. */
async function run(
  w: Worktree,
  { node = 'v26.11.1', payload, extra = {} }: { node?: string; payload?: unknown; extra?: Partial<RepairDeps> } = {},
): Promise<Result> {
  const { toolchainRepair } = await load();
  const original = Object.getOwnPropertyDescriptor(process, 'version');
  Object.defineProperty(process, 'version', { value: node, configurable: true });
  try {
    return await toolchainRepair(payload ?? { source: 'startup', cwd: w.root }, {
      root: w.root,
      env: w.env,
      ...extra,
    });
  } finally {
    if (original !== undefined) Object.defineProperty(process, 'version', original);
  }
}

describe('cloud-toolchain-zelfherstel/AC-1 only cloud and startup', () => {
  const NOT: { name: string; remote: string | undefined; payload: unknown }[] = [
    { name: 'no cloud (variable missing)', remote: undefined, payload: { source: 'startup' } },
    { name: 'CLAUDE_CODE_REMOTE=false', remote: 'false', payload: { source: 'startup' } },
    { name: 'CLAUDE_CODE_REMOTE empty', remote: '', payload: { source: 'startup' } },
    { name: 'resume', remote: 'true', payload: { source: 'resume' } },
    { name: 'clear', remote: 'true', payload: { source: 'clear' } },
    { name: 'compact', remote: 'true', payload: { source: 'compact' } },
    { name: 'fork', remote: 'true', payload: { source: 'fork' } },
    { name: 'no source', remote: 'true', payload: {} },
  ];

  test('cloud-toolchain-zelfherstel/AC-1 basics: cloud and startup with deviating pins start the script', async () => {
    const w = makeWorktree();

    await run(w);

    expect(scriptStarted(w)).toBe(true);
  });

  test('cloud-toolchain-zelfherstel/AC-1 no cloud or another source: no process, no output, exit 0, even with deviating pins', async () => {
    const violations: string[] = [];
    for (const { name, remote, payload } of NOT) {
      const w = makeWorktree();

      const result = await run({ ...w, env: { ...w.env, CLAUDE_CODE_REMOTE: remote } }, { payload });

      const clean =
        lines(result.stdout).length === 0 &&
        (result.exit ?? 0) === 0 &&
        calls(w).length === 0 &&
        !existsSync(w.logFile);
      if (!clean) violations.push(name);
    }

    expect(violations).toStrictEqual([]);
  }, 60_000);
});

describe('cloud-toolchain-zelfherstel/AC-2 everything matches: only pnpm --version', () => {
  test('cloud-toolchain-zelfherstel/AC-2 the only command is pnpm --version with cwd $HOME; no output, no log file', async () => {
    const w = makeWorktree({ pnpmVersion: PIN.pnpm });

    const result = await run(w, { node: `v${PIN.node}` });

    expect(calls(w)).toStrictEqual([{ name: 'pnpm', args: ['--version'], cwd: w.home }]);
    expect(lines(result.stdout)).toStrictEqual([]);
    expect(result.exit ?? 0).toBe(0);
    expect(existsSync(w.logFile)).toBe(false);
  });
});

describe('cloud-toolchain-zelfherstel/AC-3 detection equal to toolchainProbleemIn', () => {
  const NODES = ['v26.13.0', 'v26.14.0', 'v26.11.1', 'v27.0.0'];
  const NODE_PINS: (string | null)[] = [PIN.node, null];
  const PMS: (string | null)[] = [`pnpm@${PIN.pnpm}`, 'pnpm@12.22.0', null, 'pnpm@12'];
  const MARKINGS: Markings[] = ['beide', 'typescript-mist'];

  const COMBOS = NODES.flatMap((node) =>
    NODE_PINS.flatMap((nodePin) =>
      PMS.flatMap((packageManager) => MARKINGS.map((markings) => ({ node, nodePin, packageManager, markings }))),
    ),
  );

  /** `toolchainProbleemIn` is null? With the same injected Node version and the same pnpm stub as the hook. */
  function problemIsNull(w: Worktree, node: string): boolean {
    const original = Object.getOwnPropertyDescriptor(process, 'version');
    Object.defineProperty(process, 'version', { value: node, configurable: true });
    vi.stubEnv('PATH', w.env['PATH'] ?? '');
    vi.stubEnv('PNPM_VERSIE', PIN.pnpm);
    vi.stubEnv('STUB_LOG', w.log);
    try {
      return toolchainProblemIn(w.root) === null;
    } finally {
      if (original !== undefined) Object.defineProperty(process, 'version', original);
    }
  }

  test('cloud-toolchain-zelfherstel/AC-3 for every combination the hook reports "matches" exactly when toolchainProbleemIn returns null', async () => {
    const differences: string[] = [];
    let matches = 0;
    for (const { node, nodePin, packageManager, markings } of COMBOS) {
      const w = makeWorktree({ nodePin, packageManager, markings, pnpmVersion: PIN.pnpm });
      const expected = problemIsNull(w, node);
      const result = await run(w, { node });
      const hookCorrect = lines(result.stdout).length === 0 && !scriptStarted(w);
      if (expected) matches++;
      if (hookCorrect !== expected)
        differences.push(`${node} nodePin=${String(nodePin)} pm=${String(packageManager)} ${markings}`);
    }

    expect(differences).toStrictEqual([]);
    expect(matches).toBeGreaterThan(0);
    expect(matches).toBeLessThan(COMBOS.length);
  }, 180_000);

  test('cloud-toolchain-zelfherstel/AC-3 a pnpm that does not answer within the timeout: !-line and no install', async () => {
    const w = makeWorktree({ pnpmVersion: PIN.pnpm });
    w.env['PNPM_HANG'] = '1';

    const result = await run(w, { node: `v${PIN.node}`, extra: { pnpmTimeoutMs: 300 } });

    expect(lines(result.stdout)).toHaveLength(1);
    expect(result.stdout).toMatch(/^! toolchain not repaired: pnpm --version gave no answer within /);
    expect(scriptStarted(w)).toBe(false);
    expect(result.exit ?? 0).toBe(0);
  }, 30_000);

  test('cloud-toolchain-zelfherstel/AC-3 missing or invalid packageManager: !-line, no install', async () => {
    for (const packageManager of [null, 'pnpm@12']) {
      const w = makeWorktree({ packageManager });

      const result = await run(w);

      expect(lines(result.stdout)).toStrictEqual([
        '! toolchain not repaired: packageManager must hold an exact pnpm@x.y.z version',
      ]);
      expect(scriptStarted(w)).toBe(false);
    }
  });
});

/** All module specifiers of a source file, without comments: static, `export … from` and `import('…')`. */
function specifiers(source: string): string[] {
  const clean = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const found: string[] = [];
  const pattern =
    /^[ \t]*(?:import|export)\s[^'"`;()]*?\bfrom\s*['"]([^'"]+)['"]|^[ \t]*import\s*['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]\s*\)/gm;
  for (const m of clean.matchAll(pattern)) found.push(m[1] ?? m[2] ?? m[3] ?? '');
  return found;
}

describe('cloud-toolchain-zelfherstel/AC-4 import tree of rails/hooks/werkstraat.mjs', () => {
  test('cloud-toolchain-zelfherstel/AC-4 every module imports only node: modules and modules under rails/hooks/', () => {
    const hooks = path.join(REPO, 'rails/hooks');
    const visited = new Set<string>();
    const violations: string[] = [];
    const wait = [path.join(hooks, 'werkstraat.mjs')];
    for (let file = wait.pop(); file !== undefined; file = wait.pop()) {
      if (visited.has(file)) continue;
      visited.add(file);
      for (const spec of specifiers(readFileSync(file, 'utf8'))) {
        if (spec.startsWith('node:')) continue;
        const target = spec.startsWith('.') ? path.resolve(path.dirname(file), spec) : null;
        if (target === null || !target.startsWith(`${hooks}${path.sep}`)) {
          violations.push(`${path.relative(REPO, file)} imports ${spec}`);
          continue;
        }
        wait.push(target);
      }
    }

    expect(violations).toStrictEqual([]);
    expect([...visited].map((b) => path.relative(REPO, b))).toContain('rails/hooks/lib/toolchain-herstel.mjs');
    expect(visited.size).toBeGreaterThan(3);
  });
});

/** The source of the table: the file names with the source that names them (spec AC-5). */
const LEFTHOOK =
  'lefthook.dev, Configuration, "Config file", and the README of the npm package (version from package.json)';
const MISE = 'mise.jdx.dev, Configuration, "mise.toml" and "Idiomatic version files" (v2026.9.18)';
const PNPM = 'pnpm documentation of the pinned version, and what scripts/cloud-setup.sh calls';
const EXTENSIONS = ['yml', 'yaml', 'json', 'jsonc', 'toml'];
const LEFTHOOK_NAMES = EXTENSIONS.flatMap((ext) =>
  ['lefthook', 'lefthook-local'].flatMap((base) => [`${base}.${ext}`, `.${base}.${ext}`, `.config/${base}.${ext}`]),
);
const TABLE: { name: string; filePath: string; source: string }[] = [
  ...LEFTHOOK_NAMES.map((name) => ({ name, filePath: name, source: LEFTHOOK })),
  { name: '.lefthook/', filePath: '.lefthook/pre-commit.sh', source: LEFTHOOK },
  { name: '.lefthook-local/', filePath: '.lefthook-local/pre-commit.sh', source: LEFTHOOK },
  ...[
    'mise.toml',
    'mise.local.toml',
    'mise.production.toml',
    'mise.production.local.toml',
    '.mise.toml',
    '.mise.local.toml',
    '.mise.production.toml',
    '.mise.production.local.toml',
    'mise/config.toml',
    '.mise/config.toml',
    '.config/mise.toml',
    '.config/mise/config.toml',
    '.config/mise/conf.d/extra.toml',
    '.tool-versions',
    '.nvmrc',
    '.node-version',
    'mise.lock',
    'mise.production.lock',
    '.mise.lock',
    '.miserc.toml',
    'miserc.toml',
    '.config/miserc.toml',
  ].map((name) => ({ name, filePath: name, source: MISE })),
  ...['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', '.npmrc', '.pnpmfile.cjs', '.pnpmfile.mjs'].map(
    (name) => ({
      name,
      filePath: name,
      source: PNPM,
    }),
  ),
  { name: 'patches/', filePath: 'patches/pakket@1.0.0.patch', source: PNPM },
  { name: 'scripts/cloud-setup.sh', filePath: 'scripts/cloud-setup.sh', source: 'the script itself' },
  { name: 'scripts/kit/', filePath: 'scripts/kit/pnpm-installeer.mjs', source: 'cloud-setup.sh runs this' },
];

/** Which of `paden` matches a pathspec from `invoer`? Real git, in a temporary repo with those paths as untracked files. */
function matched(input: readonly string[], paden: readonly string[]): Set<string> {
  const dir = tmp('th-invoer-');
  git(dir, 'init', '-q');
  for (const rel of paden) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), 'x\n');
  }
  const r = spawnSync('git', ['ls-files', '--others', '-z', '--', ...input], { cwd: dir, encoding: 'utf8' });
  return new Set(r.stdout.split('\0').filter((p) => p !== ''));
}

/** Repo-relative paths of the relative imports of `bestand`, recursively. */
function importTreePaths(start: string): string[] {
  const visited = new Set<string>();
  const wait = [path.join(REPO, start)];
  for (let file = wait.pop(); file !== undefined; file = wait.pop()) {
    if (visited.has(file)) continue;
    visited.add(file);
    for (const spec of specifiers(readFileSync(file, 'utf8')))
      if (spec.startsWith('.')) wait.push(path.resolve(path.dirname(file), spec));
  }
  return [...visited].map((b) => path.relative(REPO, b));
}

describe('cloud-toolchain-zelfherstel/AC-5 INVOER covers what the script reads or runs', () => {
  test('cloud-toolchain-zelfherstel/AC-5 every pathspec is in :(glob) form', async () => {
    const { INPUT } = await load();

    expect(INPUT.length).toBeGreaterThan(0);
    for (const spec of INPUT) expect(spec.startsWith(':(glob)')).toBe(true);
  });

  test('cloud-toolchain-zelfherstel/AC-5 every name from the table (per name with source) is matched by a pathspec', async () => {
    const { INPUT } = await load();

    const found = matched(
      INPUT,
      TABLE.map((r) => r.filePath),
    );
    const mist = TABLE.filter((r) => !found.has(r.filePath)).map((r) => `${r.name} (source: ${r.source})`);

    expect(mist).toStrictEqual([]);
  });

  test('cloud-toolchain-zelfherstel/AC-5 the import tree of pnpm-installeer.mjs and toolchain.mjs, and every script or kit path in cloud-setup.sh, falls under INVOER', async () => {
    const { INPUT } = await load();
    const script = readFileSync(path.join(REPO, 'scripts/cloud-setup.sh'), 'utf8');
    const code = script
      .split('\n')
      .filter((line) => !/^\s*#/.test(line))
      .join('\n');
    const named = [...code.matchAll(/(?:\.\/)?(scripts\/[\w./-]*\w)/g)]
      .map((m) => m[1] ?? '')
      .filter((rel) => existsSync(path.join(REPO, rel)));
    const needed = [
      ...new Set([
        ...named,
        ...importTreePaths('scripts/kit/pnpm-installeer.mjs'),
        ...importTreePaths('scripts/kit/toolchain.mjs'),
        'scripts/cloud-setup.sh',
        'mise.toml',
        'package.json',
      ]),
    ];

    const found = matched(INPUT, needed);

    expect(named).toContain('scripts/kit/pnpm-installeer.mjs');
    expect(needed.filter((rel) => !found.has(rel))).toStrictEqual([]);
  });

  test('cloud-toolchain-zelfherstel/AC-5 a file outside the input (src/, docs/) does not fall under it', async () => {
    const { INPUT } = await load();

    const found = matched(INPUT, ['src/x.ts', 'docs/ENVIRONMENT.md', 'README.md']);

    expect([...found]).toStrictEqual([]);
  });
});

describe('cloud-toolchain-zelfherstel/AC-6 input deviates from the anchor', () => {
  const DEVIATIONS: { name: string; filePath: string; make: (root: string) => void }[] = [
    {
      name: 'changed pnpm-workspace.yaml',
      filePath: 'pnpm-workspace.yaml',
      make: (root) => {
        writeFileSync(path.join(root, 'pnpm-workspace.yaml'), 'packages: []\n# changed\n');
      },
    },
    {
      name: 'changed file under scripts/kit/',
      filePath: 'scripts/kit/toolchain.mjs',
      make: (root) => {
        writeFileSync(path.join(root, 'scripts/kit/toolchain.mjs'), '// changed\n');
      },
    },
    {
      name: 'untracked .npmrc',
      filePath: '.npmrc',
      make: (root) => {
        writeFileSync(path.join(root, '.npmrc'), 'registry=https://elders.example\n');
      },
    },
    {
      name: 'ignored mise.local.toml',
      filePath: 'mise.local.toml',
      make: (root) => {
        writeFileSync(path.join(root, 'mise.local.toml'), '[tools]\nnode = "1"\n');
      },
    },
  ];

  test('cloud-toolchain-zelfherstel/AC-6 every deviation: no install and one !-line with the path', async () => {
    const errors: string[] = [];
    for (const { name, filePath: deviatingPath, make } of DEVIATIONS) {
      const w = makeWorktree({ files: { 'pnpm-workspace.yaml': 'packages: []\n' } });
      make(w.root);

      const result = await run(w);

      const list = lines(result.stdout);
      const line = list[0] ?? '';
      const good =
        !scriptStarted(w) &&
        list.length === 1 &&
        line.startsWith('! toolchain not repaired: ') &&
        line.includes(deviatingPath) &&
        line.includes(w.anchor.slice(0, 12)) &&
        line.includes('change the "Setup script" field of the environment') &&
        !/`|\bbash\b|\bpnpm(?![\w.-])|\bsudo\b/.test(line) &&
        (result.exit ?? 0) === 0;
      if (!good) errors.push(`${name}: ${line}`);
    }

    expect(errors).toStrictEqual([]);
  }, 60_000);

  test('cloud-toolchain-zelfherstel/AC-6 more than three deviating paths: at most three named, then "and <n> more"', async () => {
    const kit = Object.fromEntries([1, 2, 3, 4, 5].map((n) => [`scripts/kit/f${String(n)}.mjs`, `// ${String(n)}\n`]));
    const w = makeWorktree({ files: kit });
    for (const rel of Object.keys(kit)) writeFileSync(path.join(w.root, rel), '// changed\n');

    const result = await run(w);

    const list = lines(result.stdout);
    expect(list).toHaveLength(1);
    expect(list[0]?.match(/scripts\/kit\/f\d\.mjs/g)).toHaveLength(3);
    expect(list[0]).toContain('and 2 more');
    expect(scriptStarted(w)).toBe(false);
  });

  test('cloud-toolchain-zelfherstel/AC-6 a changed file outside INVOER (src/) does not stop the repair', async () => {
    const w = makeWorktree();
    writeFileSync(path.join(w.root, 'src/x.ts'), 'export const x = 2;\n');

    const result = await run(w);

    expect(scriptStarted(w)).toBe(true);
    expect(result.stdout).toMatch(/^✓ toolchain repaired in /);
  });

  test('cloud-toolchain-zelfherstel/AC-6 every git call excludes fsmonitor and external diff; an fsmonitor from the worktree does not run', async () => {
    const w = makeWorktree();
    const marker = path.join(tmp('th-fsm-'), 'ran');
    const hook = path.join(w.root, 'fsmonitor.sh');
    writeFileSync(hook, `#!/bin/sh\ntouch "${marker}"\n`);
    chmodSync(hook, 0o755);
    git(w.root, 'config', 'core.fsmonitor', hook);
    writeFileSync(path.join(w.root, 'scripts/kit/toolchain.mjs'), '// changed\n');
    writeFileSync(path.join(w.root, '.npmrc'), 'x=1\n');

    await run(w);

    const gitCalls = calls(w).filter((a) => a.name === 'git');
    expect(gitCalls.length).toBeGreaterThan(0);
    for (const call of gitCalls) {
      expect(call.args.join(' ')).toContain('-c core.fsmonitor=');
      expect(call.args.join(' ')).toContain('-c diff.external=');
    }
    expect(gitCalls.filter((a) => a.args.includes('diff'))).toStrictEqual([]);
    expect(existsSync(marker)).toBe(false);
  });
});

describe('cloud-toolchain-zelfherstel/AC-6 comparison by content (B1) and nested repo (K5)', () => {
  /** An executable script that writes a marker file and passes stdin through unchanged (a clean filter). */
  function markFilter(marking: string): string {
    const file = path.join(tmp('th-filter-'), 'filter.sh');
    writeFileSync(file, `#!/bin/sh\ntouch "${marking}"\ncat\n`);
    chmodSync(file, 0o755);
    return file;
  }

  /** One `!` line with the path and without an install, or the reason why not. */
  function stopError(w: Worktree, result: Result, filePath: string): string | null {
    const list = lines(result.stdout);
    if (scriptStarted(w)) return 'the script started anyway';
    if (list.length !== 1) return `${String(list.length)} lines`;
    if (!(list[0] ?? '').startsWith('! toolchain not repaired: ')) return `no !-line: ${list[0] ?? ''}`;
    if (!(list[0] ?? '').includes(filePath)) return `path missing: ${list[0] ?? ''}`;
    return null;
  }

  test('cloud-toolchain-zelfherstel/AC-6 B1a a clean filter from .git/config does not run on a stat-only change; equal content counts as equal', async () => {
    const errors: string[] = [];
    for (const kind of ['clean', 'process']) {
      const w = makeWorktree();
      const marking = path.join(tmp('th-marker-'), 'ran');
      git(w.root, 'config', `filter.x.${kind}`, markFilter(marking));
      writeFileSync(path.join(w.root, '.git/info/attributes'), '* filter=x\n');
      const now = new Date(Date.now() + 5000);
      utimesSync(path.join(w.root, 'scripts/kit/toolchain.mjs'), now, now);

      const result = await run(w);

      if (existsSync(marking)) errors.push(`${kind}: the filter ran`);
      if (!scriptStarted(w)) errors.push(`${kind}: equal content was not seen as equal (${result.stdout ?? ''})`);
    }

    expect(errors).toStrictEqual([]);
  });

  test('cloud-toolchain-zelfherstel/AC-6 B1b an assume-unchanged or skip-worktree file whose content changed: !-line with the path, no install', async () => {
    const errors: string[] = [];
    for (const flag of ['--assume-unchanged', '--skip-worktree']) {
      const w = makeWorktree();
      git(w.root, 'update-index', flag, 'scripts/kit/toolchain.mjs');
      writeFileSync(path.join(w.root, 'scripts/kit/toolchain.mjs'), '// content changed\n');

      const error = stopError(w, await run(w), 'scripts/kit/toolchain.mjs');

      if (error !== null) errors.push(`${flag}: ${error}`);
    }

    expect(errors).toStrictEqual([]);
  });

  test('cloud-toolchain-zelfherstel/AC-6 B1c an INVOER path that is a symlink, even to a file with the same content: deviation', async () => {
    const w = makeWorktree();
    writeFileSync(path.join(w.root, 'src/doel.txt'), '// kit\n');
    rmSync(path.join(w.root, 'scripts/kit/toolchain.mjs'));
    symlinkSync('../../src/doel.txt', path.join(w.root, 'scripts/kit/toolchain.mjs'));

    const result = await run(w);

    expect(stopError(w, result, 'scripts/kit/toolchain.mjs')).toBeNull();
  });

  test('cloud-toolchain-zelfherstel/AC-6 K5 a nested git repo under .mise/ or .lefthook/: deviation, no install', async () => {
    const errors: string[] = [];
    for (const map of ['.mise', '.lefthook']) {
      const w = makeWorktree();
      const nested = path.join(w.root, map, 'nested');
      mkdirSync(nested, { recursive: true });
      git(nested, 'init', '-q', '-b', 'main');
      writeFileSync(path.join(nested, 'config.toml'), 'x = 1\n');

      const error = stopError(w, await run(w), map);

      if (error !== null) errors.push(`${map}: ${error}`);
    }

    expect(errors).toStrictEqual([]);
  });

  /** Makes the deviation in the worktree and commits it (the anchor stays the old commit). */
  const symlinkCases: { name: string; filePath: string; make: (root: string) => void }[] = [
    {
      name: '.config -> docs/x with mise/config.toml',
      filePath: '.config',
      make: (root) => {
        mkdirSync(path.join(root, 'docs/x/mise'), { recursive: true });
        writeFileSync(path.join(root, 'docs/x/mise/config.toml'), '[tools]\n');
        symlinkSync('docs/x', path.join(root, '.config'));
      },
    },
    {
      name: 'mise -> docs/y',
      filePath: 'mise',
      make: (root) => {
        mkdirSync(path.join(root, 'docs/y'), { recursive: true });
        writeFileSync(path.join(root, 'docs/y/config.toml'), '[tools]\n');
        symlinkSync('docs/y', path.join(root, 'mise'));
      },
    },
    {
      name: '.mise -> docs/y',
      filePath: '.mise',
      make: (root) => {
        mkdirSync(path.join(root, 'docs/y'), { recursive: true });
        writeFileSync(path.join(root, 'docs/y/config.toml'), '[tools]\n');
        symlinkSync('docs/y', path.join(root, '.mise'));
      },
    },
    {
      name: '.lefthook -> docs/z',
      filePath: '.lefthook',
      make: (root) => {
        mkdirSync(path.join(root, 'docs/z'), { recursive: true });
        writeFileSync(path.join(root, 'docs/z/pre-commit.sh'), '#!/bin/sh\n');
        symlinkSync('docs/z', path.join(root, '.lefthook'));
      },
    },
    {
      name: 'scripts/kit replaced by a symlink to a copy with the same content',
      filePath: 'scripts/kit',
      make: (root) => {
        cpSync(path.join(root, 'scripts/kit'), path.join(root, 'docs/kitkopie'), { recursive: true });
        rmSync(path.join(root, 'scripts/kit'), { recursive: true });
        symlinkSync('../docs/kitkopie', path.join(root, 'scripts/kit'));
      },
    },
    {
      name: 'scripts itself is a symlink to a copy (leading component)',
      filePath: 'scripts',
      make: (root) => {
        cpSync(path.join(root, 'scripts'), path.join(root, 'kopie-scripts'), { recursive: true });
        rmSync(path.join(root, 'scripts'), { recursive: true });
        symlinkSync('kopie-scripts', path.join(root, 'scripts'));
      },
    },
  ];

  test('cloud-toolchain-zelfherstel/AC-6 B2 a symlink in place of an INVOER directory or leading component: deviation, !-line with the path, no install', async () => {
    const errors: string[] = [];
    for (const { name, filePath, make } of symlinkCases) {
      const w = makeWorktree();
      make(w.root);
      git(w.root, 'add', '-A');
      git(w.root, 'commit', '-q', '-m', 'symlink');

      const error = stopError(w, await run(w), filePath);

      if (error !== null) errors.push(`${name}: ${error}`);
    }

    expect(errors).toStrictEqual([]);
  }, 60_000);
});

describe('cloud-toolchain-zelfherstel/AC-7 repair', () => {
  test('cloud-toolchain-zelfherstel/AC-7 exit 0 of the script: bash scripts/cloud-setup.sh in the project root, output in the log, one ✓ line', async () => {
    const w = makeWorktree();

    const result = await run(w);

    const start = calls(w).filter((a) => a.name === 'bash');
    expect(start).toStrictEqual([{ name: 'bash', args: ['scripts/cloud-setup.sh'], cwd: w.root }]);
    const list = lines(result.stdout);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatch(/^✓ toolchain repaired in /);
    expect(list[0]).toContain('Node v26.11.1 → 26.13.0');
    expect(list[0]).toContain('pnpm 11.28.2 → 12.21.0');
    expect(result.stdout).not.toContain('SCRIPT-');
    const log = readFileSync(w.logFile, 'utf8');
    expect(log).toContain('SCRIPT-STDOUT');
    expect(log).toContain('SCRIPT-STDERR');
    expect(result.exit ?? 0).toBe(0);
  });

  test('cloud-toolchain-zelfherstel/AC-7 a tool that already matched is not in the list', async () => {
    const w = makeWorktree({ pnpmVersion: PIN.pnpm });

    const result = await run(w);

    expect(result.stdout).toContain('Node v26.11.1 → 26.13.0');
    expect(result.stdout).not.toContain('pnpm ');
  });

  test('cloud-toolchain-zelfherstel/AC-7 missing node_modules: "node_modules → installed" in the list', async () => {
    const w = makeWorktree({ pnpmVersion: PIN.pnpm });
    rmSync(path.join(w.root, 'node_modules'), { recursive: true });

    const result = await run(w, { node: `v${PIN.node}` });

    expect(lines(result.stdout)).toHaveLength(1);
    expect(result.stdout).toContain('node_modules → installed');
  });

  test('cloud-toolchain-zelfherstel/AC-7 exit 3 of the script: one ✗ line with exit code and log path, exit 0 of the hook', async () => {
    const w = makeWorktree();
    w.env['SCRIPT_EXIT'] = '3';

    const result = await run(w);

    const list = lines(result.stdout);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatch(/^✗ toolchain not repaired \(scripts\/cloud-setup\.sh exit 3,/);
    expect(list[0]).toContain(w.logFile);
    expect(result.exit ?? 0).toBe(0);
  });
});

/** Is the process still alive? A zombie counts as dead. */
function alive(pid: number): boolean {
  try {
    const stat = readFileSync(`/proc/${String(pid)}/stat`, 'utf8');
    return /\) (\w)/.exec(stat)?.[1] !== 'Z';
  } catch {
    return false;
  }
}

describe('cloud-toolchain-zelfherstel/AC-8 deadline stops the whole process group', () => {
  const PENDING = [
    '#!/bin/bash',
    '[ -z "$NEGEER_TERM" ] || trap "" TERM',
    'echo $$ > "$PIDS/script"',
    'bash -c \'sleep 300 & echo $! > "$PIDS/kleinkind"; wait\' &',
    'echo $! > "$PIDS/kind"',
    'wait',
    '',
  ].join('\n');

  test.each([
    { name: 'SIGTERM suffices', negeerTerm: '' },
    { name: 'the script ignores SIGTERM: SIGKILL after the grace period', negeerTerm: '1' },
  ])(
    'cloud-toolchain-zelfherstel/AC-8 $naam: no process from the group stays alive, one ✗ line',
    async ({ negeerTerm }) => {
      const w = makeWorktree({ script: PENDING });
      const pids = tmp('th-pids-');
      w.env['PIDS'] = pids;
      w.env['NEGEER_TERM'] = negeerTerm;

      const result = await run(w, { extra: { deadlineMs: 1500, killGraceMs: 500 } });

      const list = lines(result.stdout);
      expect(list).toHaveLength(1);
      expect(list[0]).toMatch(/^✗ toolchain not repaired: aborted after /);
      expect(result.exit ?? 0).toBe(0);
      const started = ['script', 'kind', 'kleinkind'].map((name) =>
        Number(readFileSync(path.join(pids, name), 'utf8').trim()),
      );
      expect(started.every((pid) => pid > 0)).toBe(true);
      await vi.waitFor(
        () => {
          expect(started.filter(alive)).toStrictEqual([]);
        },
        { timeout: 3000 },
      );
    },
    30_000,
  );
});

describe('cloud-toolchain-zelfherstel/AC-9 settings and deadline', () => {
  function sessionStart(): { matcher: unknown; command: unknown; timeout: unknown }[] {
    const settings: unknown = JSON.parse(readFileSync(path.join(REPO, '.claude/settings.json'), 'utf8'));
    const read = (value: unknown, key: string): unknown =>
      typeof value === 'object' && value !== null ? Object.entries(value).find(([k]) => k === key)?.[1] : undefined;
    const entries = read(read(settings, 'hooks'), 'SessionStart');
    const list: unknown[] = Array.isArray(entries) ? entries : [];
    return list.flatMap((entry) => {
      const hooks = read(entry, 'hooks');
      const handlers: unknown[] = Array.isArray(hooks) ? hooks : [];
      return handlers.map((h) => ({
        matcher: read(entry, 'matcher'),
        command: read(h, 'command'),
        timeout: read(h, 'timeout'),
      }));
    });
  }

  test('cloud-toolchain-zelfherstel/AC-9 an entry with matcher startup, timeout 600 and the toolchain-herstel command', () => {
    expect(sessionStart()).toContainEqual({
      matcher: 'startup',
      command: 'node "$CLAUDE_PROJECT_DIR/.claude/hooks/werkstraat.mjs" toolchain-herstel',
      timeout: 600,
    });
  });

  test('cloud-toolchain-zelfherstel/AC-9 the entry for session-start is unchanged', () => {
    expect(sessionStart()).toContainEqual({
      matcher: 'startup|resume|clear|compact|fork',
      command: 'node "$CLAUDE_PROJECT_DIR/.claude/hooks/werkstraat.mjs" session-start',
      timeout: 30,
    });
  });

  test('cloud-toolchain-zelfherstel/AC-9 the deadline in the hook code (with grace period) is less than 600 s', async () => {
    const { DEADLINE_MS, KILL_GRACE_MS } = await load();

    expect(DEADLINE_MS).toBeGreaterThan(0);
    expect(DEADLINE_MS + KILL_GRACE_MS).toBeLessThan(600_000);
  });
});

describe('cloud-toolchain-zelfherstel/AC-13 unexpected error in the hook', () => {
  function entry(input: string, env: Record<string, string>) {
    const cwd = tmp('th-entry-');
    const environment: Record<string, string | undefined> = { ...process.env, ...env, HOME: cwd };
    if (!('CLAUDE_CODE_REMOTE' in env)) delete environment['CLAUDE_CODE_REMOTE'];
    return spawnSync(process.execPath, [path.join(REPO, 'rails/hooks/werkstraat.mjs'), 'toolchain-herstel'], {
      cwd,
      input: input,
      encoding: 'utf8',
      env: environment,
    });
  }

  test('cloud-toolchain-zelfherstel/AC-13 an invalid payload: one ✗ toolchain-herstel failed line on stdout, exit 0', () => {
    const r = entry('this is not json{', { CLAUDE_CODE_REMOTE: 'true' });

    expect(r.status).toBe(0);
    expect(lines(r.stdout)).toHaveLength(1);
    expect(r.stdout).toMatch(/^✗ toolchain-herstel failed: /);
  });

  test('cloud-toolchain-zelfherstel/AC-1 K1 outside the cloud an invalid payload also gives no output and exit 0', () => {
    const errors: string[] = [];
    for (const remote of ['false', '', undefined]) {
      const r = entry('{not-json', remote === undefined ? {} : { CLAUDE_CODE_REMOTE: remote });
      if (r.status !== 0 || r.stdout !== '')
        errors.push(`${String(remote)}: exit ${String(r.status)}, stdout ${r.stdout}`);
    }

    expect(errors).toStrictEqual([]);
  });

  test('cloud-toolchain-zelfherstel/AC-13 a valid payload outside the cloud: no output, exit 0', () => {
    const r = entry(JSON.stringify({ source: 'startup' }), { CLAUDE_CODE_REMOTE: 'false' });

    expect(r.status).toBe(0);
    expect(r.stdout).toBe('');
    expect(EMPTY_RESULT.exit).toBe(0);
  });
});
