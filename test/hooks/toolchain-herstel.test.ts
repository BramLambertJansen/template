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
import { toolchainProbleemIn } from '../../scripts/kit/toolchain.mjs';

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
const LEEG_RESULTAAT = { stdout: undefined, exit: 0 };

interface HerstelDeps {
  root: string;
  env: Record<string, string | undefined>;
  deadlineMs?: number;
  killGraceMs?: number;
  pnpmTimeoutMs?: number;
}
interface Uitslag {
  stdout?: string;
  exit?: number;
}
interface HerstelModule {
  INVOER: readonly string[];
  DEADLINE_MS: number;
  KILL_GRACE_MS: number;
  toolchainHerstel: (payload: unknown, deps: HerstelDeps) => Promise<Uitslag>;
}

function isModule(mod: unknown): mod is HerstelModule {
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
const MODULE_PAD = pathToFileURL(path.join(REPO, 'rails/hooks/lib/toolchain-herstel.mjs')).href;
async function laad(): Promise<HerstelModule> {
  const mod: unknown = await import(/* @vite-ignore */ MODULE_PAD);
  if (!isModule(mod))
    throw new Error(
      'rails/hooks/lib/toolchain-herstel.mjs does not export INVOER, DEADLINE_MS, KILL_GRACE_MS and toolchainHerstel',
    );
  return mod;
}

const dirs: string[] = [];
const GIT_ENV = {
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@example.com',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@example.com',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
};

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

function pad(commando: string): string {
  const gevonden = (process.env['PATH'] ?? '')
    .split(path.delimiter)
    .map((dir) => path.join(dir, commando))
    .find((kandidaat) => existsSync(kandidaat));
  return gevonden ?? commando;
}
const ECHT = { git: pad('git'), bash: pad('bash') };

const PIN = { node: '26.13.0', pnpm: '12.21.0' };
const STANDAARD_SCRIPT = '#!/bin/bash\necho SCRIPT-STDOUT\necho SCRIPT-STDERR >&2\nexit "${SCRIPT_EXIT:-0}"\n';

type Markeringen = 'beide' | 'typescript-mist';
interface Opties {
  nodePin?: string | null;
  packageManager?: string | null;
  markeringen?: Markeringen;
  script?: string;
  bestanden?: Record<string, string>;
  pnpmVersie?: string;
}
interface Werkmap {
  root: string;
  home: string;
  log: string;
  anker: string;
  env: Record<string, string | undefined>;
  logbestand: string;
}

/** A log stub: writes `naam<TAB>arg…<TAB>@cwd` to STUB_LOG and then runs `uitvoer`. */
function logStub(dir: string, naam: string, uitvoer: string): void {
  const bestand = path.join(dir, naam);
  const lijn = `printf '%s' ${naam}; for a in "$@"; do printf '\\t%s' "$a"; done; printf '\\t@%s\\n' "$PWD" >> "$STUB_LOG"`;
  writeFileSync(bestand, `#!/bin/sh\n{ ${lijn.replace(' >> "$STUB_LOG"', '')}; } >> "$STUB_LOG"\n${uitvoer}\n`);
  chmodSync(bestand, 0o755);
}

/**
 * A temporary git repo with the install inputs checked in; the anchor is that commit. The pins are in the commit; the
 * deviation of the installed version comes from `process.version` and the pnpm stub.
 */
function maakWerkmap(o: Opties = {}): Werkmap {
  const root = tmp('th-root-');
  const home = tmp('th-home-');
  const stubs = tmp('th-stubs-');
  const log = path.join(tmp('th-log-'), 'stub.log');
  writeFileSync(log, '');
  git(root, 'init', '-q', '-b', 'main');
  const nodePin = o.nodePin === undefined ? PIN.node : o.nodePin;
  const pm = o.packageManager === undefined ? `pnpm@${PIN.pnpm}` : o.packageManager;
  const bestanden: Record<string, string> = {
    'package.json': JSON.stringify(pm === null ? { name: 'x' } : { name: 'x', packageManager: pm }),
    'mise.toml': nodePin === null ? '[tools]\npnpm = "12"\n' : `[tools]\nnode = "${nodePin}"\n`,
    'scripts/cloud-setup.sh': o.script ?? STANDAARD_SCRIPT,
    'scripts/kit/toolchain.mjs': '// kit\n',
    'src/x.ts': 'export const x = 1;\n',
    '.gitignore': 'node_modules/\nmise.local.toml\n',
    ...o.bestanden,
  };
  for (const [rel, inhoud] of Object.entries(bestanden)) {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), inhoud);
  }
  chmodSync(path.join(root, 'scripts/cloud-setup.sh'), 0o755);
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'anchor');
  const anker = git(root, 'rev-parse', 'HEAD');
  mkdirSync(path.join(root, 'node_modules'), { recursive: true });
  writeFileSync(path.join(root, 'node_modules/.modules.yaml'), '{}');
  if (o.markeringen !== 'typescript-mist') {
    mkdirSync(path.join(root, 'node_modules/typescript'), { recursive: true });
    writeFileSync(path.join(root, 'node_modules/typescript/package.json'), '{}');
  }
  logStub(stubs, 'pnpm', 'if [ -n "$PNPM_HANG" ]; then exec sleep 30; fi\nprintf "%s\\n" "$PNPM_VERSIE"');
  logStub(stubs, 'mise', 'exit 0');
  logStub(stubs, 'git', `exec ${ECHT.git} "$@"`);
  logStub(stubs, 'bash', `exec ${ECHT.bash} "$@"`);
  const env = {
    PATH: `${stubs}${path.delimiter}${process.env['PATH'] ?? ''}`,
    HOME: home,
    STUB_LOG: log,
    PNPM_VERSIE: o.pnpmVersie ?? '11.28.2',
    RAILS_ANKER: anker,
    CLAUDE_CODE_REMOTE: 'true',
    ...GIT_ENV,
  };
  return { root, home, log, anker, env, logbestand: path.join(home, '.cache/werkstraat/toolchain-herstel.log') };
}

/** The calls the stubs recorded: `{ naam, args, cwd }`. */
function aanroepen(w: Werkmap): { naam: string; args: string[]; cwd: string }[] {
  return readFileSync(w.log, 'utf8')
    .split('\n')
    .filter((regel) => regel !== '')
    .map((regel) => {
      const delen = regel.split('\t');
      const cwd = (delen.pop() ?? '').slice(1);
      return { naam: delen[0] ?? '', args: delen.slice(1), cwd };
    });
}
const scriptGestart = (w: Werkmap) => aanroepen(w).some((a) => a.naam === 'bash');

const regels = (stdout: string | undefined) => (stdout ?? '').split('\n').filter((r) => r !== '');

/** Runs the hook with `process.version` injected as `node`. */
async function draai(
  w: Werkmap,
  { node = 'v26.11.1', payload, extra = {} }: { node?: string; payload?: unknown; extra?: Partial<HerstelDeps> } = {},
): Promise<Uitslag> {
  const { toolchainHerstel } = await laad();
  const origineel = Object.getOwnPropertyDescriptor(process, 'version');
  Object.defineProperty(process, 'version', { value: node, configurable: true });
  try {
    return await toolchainHerstel(payload ?? { source: 'startup', cwd: w.root }, {
      root: w.root,
      env: w.env,
      ...extra,
    });
  } finally {
    if (origineel !== undefined) Object.defineProperty(process, 'version', origineel);
  }
}

describe('cloud-toolchain-zelfherstel/AC-1 only cloud and startup', () => {
  const NIET: { naam: string; remote: string | undefined; payload: unknown }[] = [
    { naam: 'no cloud (variable missing)', remote: undefined, payload: { source: 'startup' } },
    { naam: 'CLAUDE_CODE_REMOTE=false', remote: 'false', payload: { source: 'startup' } },
    { naam: 'CLAUDE_CODE_REMOTE empty', remote: '', payload: { source: 'startup' } },
    { naam: 'resume', remote: 'true', payload: { source: 'resume' } },
    { naam: 'clear', remote: 'true', payload: { source: 'clear' } },
    { naam: 'compact', remote: 'true', payload: { source: 'compact' } },
    { naam: 'fork', remote: 'true', payload: { source: 'fork' } },
    { naam: 'no source', remote: 'true', payload: {} },
  ];

  test('cloud-toolchain-zelfherstel/AC-1 basics: cloud and startup with deviating pins start the script', async () => {
    const w = maakWerkmap();

    await draai(w);

    expect(scriptGestart(w)).toBe(true);
  });

  test('cloud-toolchain-zelfherstel/AC-1 no cloud or another source: no process, no output, exit 0, even with deviating pins', async () => {
    const overtredingen: string[] = [];
    for (const { naam, remote, payload } of NIET) {
      const w = maakWerkmap();

      const uitslag = await draai({ ...w, env: { ...w.env, CLAUDE_CODE_REMOTE: remote } }, { payload });

      const schoon =
        regels(uitslag.stdout).length === 0 &&
        (uitslag.exit ?? 0) === 0 &&
        aanroepen(w).length === 0 &&
        !existsSync(w.logbestand);
      if (!schoon) overtredingen.push(naam);
    }

    expect(overtredingen).toStrictEqual([]);
  }, 60_000);
});

describe('cloud-toolchain-zelfherstel/AC-2 everything matches: only pnpm --version', () => {
  test('cloud-toolchain-zelfherstel/AC-2 the only command is pnpm --version with cwd $HOME; no output, no log file', async () => {
    const w = maakWerkmap({ pnpmVersie: PIN.pnpm });

    const uitslag = await draai(w, { node: `v${PIN.node}` });

    expect(aanroepen(w)).toStrictEqual([{ naam: 'pnpm', args: ['--version'], cwd: w.home }]);
    expect(regels(uitslag.stdout)).toStrictEqual([]);
    expect(uitslag.exit ?? 0).toBe(0);
    expect(existsSync(w.logbestand)).toBe(false);
  });
});

describe('cloud-toolchain-zelfherstel/AC-3 detection equal to toolchainProbleemIn', () => {
  const NODES = ['v26.13.0', 'v26.14.0', 'v26.11.1', 'v27.0.0'];
  const NODE_PINS: (string | null)[] = [PIN.node, null];
  const PMS: (string | null)[] = [`pnpm@${PIN.pnpm}`, 'pnpm@12.22.0', null, 'pnpm@12'];
  const MARKERINGEN: Markeringen[] = ['beide', 'typescript-mist'];

  const COMBOS = NODES.flatMap((node) =>
    NODE_PINS.flatMap((nodePin) =>
      PMS.flatMap((packageManager) =>
        MARKERINGEN.map((markeringen) => ({ node, nodePin, packageManager, markeringen })),
      ),
    ),
  );

  /** `toolchainProbleemIn` is null? With the same injected Node version and the same pnpm stub as the hook. */
  function probleemIsNull(w: Werkmap, node: string): boolean {
    const origineel = Object.getOwnPropertyDescriptor(process, 'version');
    Object.defineProperty(process, 'version', { value: node, configurable: true });
    vi.stubEnv('PATH', w.env['PATH'] ?? '');
    vi.stubEnv('PNPM_VERSIE', PIN.pnpm);
    vi.stubEnv('STUB_LOG', w.log);
    try {
      return toolchainProbleemIn(w.root) === null;
    } finally {
      if (origineel !== undefined) Object.defineProperty(process, 'version', origineel);
    }
  }

  test('cloud-toolchain-zelfherstel/AC-3 for every combination the hook reports "matches" exactly when toolchainProbleemIn returns null', async () => {
    const afwijkingen: string[] = [];
    let klopt = 0;
    for (const { node, nodePin, packageManager, markeringen } of COMBOS) {
      const w = maakWerkmap({ nodePin, packageManager, markeringen, pnpmVersie: PIN.pnpm });
      const verwacht = probleemIsNull(w, node);
      const uitslag = await draai(w, { node });
      const hookKlopt = regels(uitslag.stdout).length === 0 && !scriptGestart(w);
      if (verwacht) klopt++;
      if (hookKlopt !== verwacht)
        afwijkingen.push(`${node} nodePin=${String(nodePin)} pm=${String(packageManager)} ${markeringen}`);
    }

    expect(afwijkingen).toStrictEqual([]);
    expect(klopt).toBeGreaterThan(0);
    expect(klopt).toBeLessThan(COMBOS.length);
  }, 180_000);

  test('cloud-toolchain-zelfherstel/AC-3 a pnpm that does not answer within the timeout: !-line and no install', async () => {
    const w = maakWerkmap({ pnpmVersie: PIN.pnpm });
    w.env['PNPM_HANG'] = '1';

    const uitslag = await draai(w, { node: `v${PIN.node}`, extra: { pnpmTimeoutMs: 300 } });

    expect(regels(uitslag.stdout)).toHaveLength(1);
    expect(uitslag.stdout).toMatch(/^! toolchain not repaired: pnpm --version gave no answer within /);
    expect(scriptGestart(w)).toBe(false);
    expect(uitslag.exit ?? 0).toBe(0);
  }, 30_000);

  test('cloud-toolchain-zelfherstel/AC-3 missing or invalid packageManager: !-line, no install', async () => {
    for (const packageManager of [null, 'pnpm@12']) {
      const w = maakWerkmap({ packageManager });

      const uitslag = await draai(w);

      expect(regels(uitslag.stdout)).toStrictEqual([
        '! toolchain not repaired: packageManager must hold an exact pnpm@x.y.z version',
      ]);
      expect(scriptGestart(w)).toBe(false);
    }
  });
});

/** All module specifiers of a source file, without comments: static, `export … from` and `import('…')`. */
function specifiers(bron: string): string[] {
  const schoon = bron.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const gevonden: string[] = [];
  const patroon =
    /^[ \t]*(?:import|export)\s[^'"`;()]*?\bfrom\s*['"]([^'"]+)['"]|^[ \t]*import\s*['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]\s*\)/gm;
  for (const m of schoon.matchAll(patroon)) gevonden.push(m[1] ?? m[2] ?? m[3] ?? '');
  return gevonden;
}

describe('cloud-toolchain-zelfherstel/AC-4 import tree of rails/hooks/werkstraat.mjs', () => {
  test('cloud-toolchain-zelfherstel/AC-4 every module imports only node: modules and modules under rails/hooks/', () => {
    const hooks = path.join(REPO, 'rails/hooks');
    const bezocht = new Set<string>();
    const overtredingen: string[] = [];
    const wacht = [path.join(hooks, 'werkstraat.mjs')];
    for (let bestand = wacht.pop(); bestand !== undefined; bestand = wacht.pop()) {
      if (bezocht.has(bestand)) continue;
      bezocht.add(bestand);
      for (const spec of specifiers(readFileSync(bestand, 'utf8'))) {
        if (spec.startsWith('node:')) continue;
        const doel = spec.startsWith('.') ? path.resolve(path.dirname(bestand), spec) : null;
        if (doel === null || !doel.startsWith(`${hooks}${path.sep}`)) {
          overtredingen.push(`${path.relative(REPO, bestand)} imports ${spec}`);
          continue;
        }
        wacht.push(doel);
      }
    }

    expect(overtredingen).toStrictEqual([]);
    expect([...bezocht].map((b) => path.relative(REPO, b))).toContain('rails/hooks/lib/toolchain-herstel.mjs');
    expect(bezocht.size).toBeGreaterThan(3);
  });
});

/** The source of the table: the file names with the source that names them (spec AC-5). */
const LEFTHOOK =
  'lefthook.dev, Configuration, "Config file", and the README of the npm package (version from package.json)';
const MISE = 'mise.jdx.dev, Configuration, "mise.toml" and "Idiomatic version files" (v2026.9.18)';
const PNPM = 'pnpm documentation of the pinned version, and what scripts/cloud-setup.sh calls';
const EXTENSIES = ['yml', 'yaml', 'json', 'jsonc', 'toml'];
const LEFTHOOK_NAMEN = EXTENSIES.flatMap((ext) =>
  ['lefthook', 'lefthook-local'].flatMap((basis) => [`${basis}.${ext}`, `.${basis}.${ext}`, `.config/${basis}.${ext}`]),
);
const TABEL: { naam: string; pad: string; bron: string }[] = [
  ...LEFTHOOK_NAMEN.map((naam) => ({ naam, pad: naam, bron: LEFTHOOK })),
  { naam: '.lefthook/', pad: '.lefthook/pre-commit.sh', bron: LEFTHOOK },
  { naam: '.lefthook-local/', pad: '.lefthook-local/pre-commit.sh', bron: LEFTHOOK },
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
  ].map((naam) => ({ naam, pad: naam, bron: MISE })),
  ...['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', '.npmrc', '.pnpmfile.cjs', '.pnpmfile.mjs'].map(
    (naam) => ({
      naam,
      pad: naam,
      bron: PNPM,
    }),
  ),
  { naam: 'patches/', pad: 'patches/pakket@1.0.0.patch', bron: PNPM },
  { naam: 'scripts/cloud-setup.sh', pad: 'scripts/cloud-setup.sh', bron: 'the script itself' },
  { naam: 'scripts/kit/', pad: 'scripts/kit/pnpm-installeer.mjs', bron: 'cloud-setup.sh runs this' },
];

/** Which of `paden` matches a pathspec from `invoer`? Real git, in a temporary repo with those paths as untracked files. */
function gematcht(invoer: readonly string[], paden: readonly string[]): Set<string> {
  const dir = tmp('th-invoer-');
  git(dir, 'init', '-q');
  for (const rel of paden) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), 'x\n');
  }
  const r = spawnSync('git', ['ls-files', '--others', '-z', '--', ...invoer], { cwd: dir, encoding: 'utf8' });
  return new Set(r.stdout.split('\0').filter((p) => p !== ''));
}

/** Repo-relative paths of the relative imports of `bestand`, recursively. */
function importboomPaden(start: string): string[] {
  const bezocht = new Set<string>();
  const wacht = [path.join(REPO, start)];
  for (let bestand = wacht.pop(); bestand !== undefined; bestand = wacht.pop()) {
    if (bezocht.has(bestand)) continue;
    bezocht.add(bestand);
    for (const spec of specifiers(readFileSync(bestand, 'utf8')))
      if (spec.startsWith('.')) wacht.push(path.resolve(path.dirname(bestand), spec));
  }
  return [...bezocht].map((b) => path.relative(REPO, b));
}

describe('cloud-toolchain-zelfherstel/AC-5 INVOER covers what the script reads or runs', () => {
  test('cloud-toolchain-zelfherstel/AC-5 every pathspec is in :(glob) form', async () => {
    const { INVOER } = await laad();

    expect(INVOER.length).toBeGreaterThan(0);
    for (const spec of INVOER) expect(spec.startsWith(':(glob)')).toBe(true);
  });

  test('cloud-toolchain-zelfherstel/AC-5 every name from the table (per name with source) is matched by a pathspec', async () => {
    const { INVOER } = await laad();

    const gevonden = gematcht(
      INVOER,
      TABEL.map((r) => r.pad),
    );
    const mist = TABEL.filter((r) => !gevonden.has(r.pad)).map((r) => `${r.naam} (source: ${r.bron})`);

    expect(mist).toStrictEqual([]);
  });

  test('cloud-toolchain-zelfherstel/AC-5 the import tree of pnpm-installeer.mjs and toolchain.mjs, and every script or kit path in cloud-setup.sh, falls under INVOER', async () => {
    const { INVOER } = await laad();
    const script = readFileSync(path.join(REPO, 'scripts/cloud-setup.sh'), 'utf8');
    const code = script
      .split('\n')
      .filter((regel) => !/^\s*#/.test(regel))
      .join('\n');
    const genoemd = [...code.matchAll(/(?:\.\/)?(scripts\/[\w./-]*\w)/g)]
      .map((m) => m[1] ?? '')
      .filter((rel) => existsSync(path.join(REPO, rel)));
    const nodig = [
      ...new Set([
        ...genoemd,
        ...importboomPaden('scripts/kit/pnpm-installeer.mjs'),
        ...importboomPaden('scripts/kit/toolchain.mjs'),
        'scripts/cloud-setup.sh',
        'mise.toml',
        'package.json',
      ]),
    ];

    const gevonden = gematcht(INVOER, nodig);

    expect(genoemd).toContain('scripts/kit/pnpm-installeer.mjs');
    expect(nodig.filter((rel) => !gevonden.has(rel))).toStrictEqual([]);
  });

  test('cloud-toolchain-zelfherstel/AC-5 a file outside the input (src/, docs/) does not fall under it', async () => {
    const { INVOER } = await laad();

    const gevonden = gematcht(INVOER, ['src/x.ts', 'docs/ENVIRONMENT.md', 'README.md']);

    expect([...gevonden]).toStrictEqual([]);
  });
});

describe('cloud-toolchain-zelfherstel/AC-6 input deviates from the anchor', () => {
  const AFWIJKINGEN: { naam: string; pad: string; maak: (root: string) => void }[] = [
    {
      naam: 'changed pnpm-workspace.yaml',
      pad: 'pnpm-workspace.yaml',
      maak: (root) => {
        writeFileSync(path.join(root, 'pnpm-workspace.yaml'), 'packages: []\n# changed\n');
      },
    },
    {
      naam: 'changed file under scripts/kit/',
      pad: 'scripts/kit/toolchain.mjs',
      maak: (root) => {
        writeFileSync(path.join(root, 'scripts/kit/toolchain.mjs'), '// changed\n');
      },
    },
    {
      naam: 'untracked .npmrc',
      pad: '.npmrc',
      maak: (root) => {
        writeFileSync(path.join(root, '.npmrc'), 'registry=https://elders.example\n');
      },
    },
    {
      naam: 'ignored mise.local.toml',
      pad: 'mise.local.toml',
      maak: (root) => {
        writeFileSync(path.join(root, 'mise.local.toml'), '[tools]\nnode = "1"\n');
      },
    },
  ];

  test('cloud-toolchain-zelfherstel/AC-6 every deviation: no install and one !-line with the path', async () => {
    const fouten: string[] = [];
    for (const { naam, pad: afwijkendPad, maak } of AFWIJKINGEN) {
      const w = maakWerkmap({ bestanden: { 'pnpm-workspace.yaml': 'packages: []\n' } });
      maak(w.root);

      const uitslag = await draai(w);

      const lijst = regels(uitslag.stdout);
      const regel = lijst[0] ?? '';
      const goed =
        !scriptGestart(w) &&
        lijst.length === 1 &&
        regel.startsWith('! toolchain not repaired: ') &&
        regel.includes(afwijkendPad) &&
        regel.includes(w.anker.slice(0, 12)) &&
        regel.includes('change the "Setup script" field of the environment') &&
        !/`|\bbash\b|\bpnpm(?![\w.-])|\bsudo\b/.test(regel) &&
        (uitslag.exit ?? 0) === 0;
      if (!goed) fouten.push(`${naam}: ${regel}`);
    }

    expect(fouten).toStrictEqual([]);
  }, 60_000);

  test('cloud-toolchain-zelfherstel/AC-6 more than three deviating paths: at most three named, then "and <n> more"', async () => {
    const kit = Object.fromEntries([1, 2, 3, 4, 5].map((n) => [`scripts/kit/f${String(n)}.mjs`, `// ${String(n)}\n`]));
    const w = maakWerkmap({ bestanden: kit });
    for (const rel of Object.keys(kit)) writeFileSync(path.join(w.root, rel), '// changed\n');

    const uitslag = await draai(w);

    const lijst = regels(uitslag.stdout);
    expect(lijst).toHaveLength(1);
    expect(lijst[0]?.match(/scripts\/kit\/f\d\.mjs/g)).toHaveLength(3);
    expect(lijst[0]).toContain('and 2 more');
    expect(scriptGestart(w)).toBe(false);
  });

  test('cloud-toolchain-zelfherstel/AC-6 a changed file outside INVOER (src/) does not stop the repair', async () => {
    const w = maakWerkmap();
    writeFileSync(path.join(w.root, 'src/x.ts'), 'export const x = 2;\n');

    const uitslag = await draai(w);

    expect(scriptGestart(w)).toBe(true);
    expect(uitslag.stdout).toMatch(/^✓ toolchain repaired in /);
  });

  test('cloud-toolchain-zelfherstel/AC-6 every git call excludes fsmonitor and external diff; an fsmonitor from the worktree does not run', async () => {
    const w = maakWerkmap();
    const marker = path.join(tmp('th-fsm-'), 'ran');
    const hook = path.join(w.root, 'fsmonitor.sh');
    writeFileSync(hook, `#!/bin/sh\ntouch "${marker}"\n`);
    chmodSync(hook, 0o755);
    git(w.root, 'config', 'core.fsmonitor', hook);
    writeFileSync(path.join(w.root, 'scripts/kit/toolchain.mjs'), '// changed\n');
    writeFileSync(path.join(w.root, '.npmrc'), 'x=1\n');

    await draai(w);

    const gitCalls = aanroepen(w).filter((a) => a.naam === 'git');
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
  function markeerFilter(markering: string): string {
    const bestand = path.join(tmp('th-filter-'), 'filter.sh');
    writeFileSync(bestand, `#!/bin/sh\ntouch "${markering}"\ncat\n`);
    chmodSync(bestand, 0o755);
    return bestand;
  }

  /** One `!` line with the path and without an install, or the reason why not. */
  function stopFout(w: Werkmap, uitslag: Uitslag, pad: string): string | null {
    const lijst = regels(uitslag.stdout);
    if (scriptGestart(w)) return 'the script started anyway';
    if (lijst.length !== 1) return `${String(lijst.length)} lines`;
    if (!(lijst[0] ?? '').startsWith('! toolchain not repaired: ')) return `no !-line: ${lijst[0] ?? ''}`;
    if (!(lijst[0] ?? '').includes(pad)) return `path missing: ${lijst[0] ?? ''}`;
    return null;
  }

  test('cloud-toolchain-zelfherstel/AC-6 B1a a clean filter from .git/config does not run on a stat-only change; equal content counts as equal', async () => {
    const fouten: string[] = [];
    for (const soort of ['clean', 'process']) {
      const w = maakWerkmap();
      const markering = path.join(tmp('th-marker-'), 'ran');
      git(w.root, 'config', `filter.x.${soort}`, markeerFilter(markering));
      writeFileSync(path.join(w.root, '.git/info/attributes'), '* filter=x\n');
      const nu = new Date(Date.now() + 5000);
      utimesSync(path.join(w.root, 'scripts/kit/toolchain.mjs'), nu, nu);

      const uitslag = await draai(w);

      if (existsSync(markering)) fouten.push(`${soort}: the filter ran`);
      if (!scriptGestart(w)) fouten.push(`${soort}: equal content was not seen as equal (${uitslag.stdout ?? ''})`);
    }

    expect(fouten).toStrictEqual([]);
  });

  test('cloud-toolchain-zelfherstel/AC-6 B1b an assume-unchanged or skip-worktree file whose content changed: !-line with the path, no install', async () => {
    const fouten: string[] = [];
    for (const vlag of ['--assume-unchanged', '--skip-worktree']) {
      const w = maakWerkmap();
      git(w.root, 'update-index', vlag, 'scripts/kit/toolchain.mjs');
      writeFileSync(path.join(w.root, 'scripts/kit/toolchain.mjs'), '// content changed\n');

      const fout = stopFout(w, await draai(w), 'scripts/kit/toolchain.mjs');

      if (fout !== null) fouten.push(`${vlag}: ${fout}`);
    }

    expect(fouten).toStrictEqual([]);
  });

  test('cloud-toolchain-zelfherstel/AC-6 B1c an INVOER path that is a symlink, even to a file with the same content: deviation', async () => {
    const w = maakWerkmap();
    writeFileSync(path.join(w.root, 'src/doel.txt'), '// kit\n');
    rmSync(path.join(w.root, 'scripts/kit/toolchain.mjs'));
    symlinkSync('../../src/doel.txt', path.join(w.root, 'scripts/kit/toolchain.mjs'));

    const uitslag = await draai(w);

    expect(stopFout(w, uitslag, 'scripts/kit/toolchain.mjs')).toBeNull();
  });

  test('cloud-toolchain-zelfherstel/AC-6 K5 a nested git repo under .mise/ or .lefthook/: deviation, no install', async () => {
    const fouten: string[] = [];
    for (const map of ['.mise', '.lefthook']) {
      const w = maakWerkmap();
      const geneste = path.join(w.root, map, 'nested');
      mkdirSync(geneste, { recursive: true });
      git(geneste, 'init', '-q', '-b', 'main');
      writeFileSync(path.join(geneste, 'config.toml'), 'x = 1\n');

      const fout = stopFout(w, await draai(w), map);

      if (fout !== null) fouten.push(`${map}: ${fout}`);
    }

    expect(fouten).toStrictEqual([]);
  });

  /** Makes the deviation in the worktree and commits it (the anchor stays the old commit). */
  const symlinkGevallen: { naam: string; pad: string; maak: (root: string) => void }[] = [
    {
      naam: '.config -> docs/x with mise/config.toml',
      pad: '.config',
      maak: (root) => {
        mkdirSync(path.join(root, 'docs/x/mise'), { recursive: true });
        writeFileSync(path.join(root, 'docs/x/mise/config.toml'), '[tools]\n');
        symlinkSync('docs/x', path.join(root, '.config'));
      },
    },
    {
      naam: 'mise -> docs/y',
      pad: 'mise',
      maak: (root) => {
        mkdirSync(path.join(root, 'docs/y'), { recursive: true });
        writeFileSync(path.join(root, 'docs/y/config.toml'), '[tools]\n');
        symlinkSync('docs/y', path.join(root, 'mise'));
      },
    },
    {
      naam: '.mise -> docs/y',
      pad: '.mise',
      maak: (root) => {
        mkdirSync(path.join(root, 'docs/y'), { recursive: true });
        writeFileSync(path.join(root, 'docs/y/config.toml'), '[tools]\n');
        symlinkSync('docs/y', path.join(root, '.mise'));
      },
    },
    {
      naam: '.lefthook -> docs/z',
      pad: '.lefthook',
      maak: (root) => {
        mkdirSync(path.join(root, 'docs/z'), { recursive: true });
        writeFileSync(path.join(root, 'docs/z/pre-commit.sh'), '#!/bin/sh\n');
        symlinkSync('docs/z', path.join(root, '.lefthook'));
      },
    },
    {
      naam: 'scripts/kit replaced by a symlink to a copy with the same content',
      pad: 'scripts/kit',
      maak: (root) => {
        cpSync(path.join(root, 'scripts/kit'), path.join(root, 'docs/kitkopie'), { recursive: true });
        rmSync(path.join(root, 'scripts/kit'), { recursive: true });
        symlinkSync('../docs/kitkopie', path.join(root, 'scripts/kit'));
      },
    },
    {
      naam: 'scripts itself is a symlink to a copy (leading component)',
      pad: 'scripts',
      maak: (root) => {
        cpSync(path.join(root, 'scripts'), path.join(root, 'kopie-scripts'), { recursive: true });
        rmSync(path.join(root, 'scripts'), { recursive: true });
        symlinkSync('kopie-scripts', path.join(root, 'scripts'));
      },
    },
  ];

  test('cloud-toolchain-zelfherstel/AC-6 B2 a symlink in place of an INVOER directory or leading component: deviation, !-line with the path, no install', async () => {
    const fouten: string[] = [];
    for (const { naam, pad, maak } of symlinkGevallen) {
      const w = maakWerkmap();
      maak(w.root);
      git(w.root, 'add', '-A');
      git(w.root, 'commit', '-q', '-m', 'symlink');

      const fout = stopFout(w, await draai(w), pad);

      if (fout !== null) fouten.push(`${naam}: ${fout}`);
    }

    expect(fouten).toStrictEqual([]);
  }, 60_000);
});

describe('cloud-toolchain-zelfherstel/AC-7 repair', () => {
  test('cloud-toolchain-zelfherstel/AC-7 exit 0 of the script: bash scripts/cloud-setup.sh in the project root, output in the log, one ✓ line', async () => {
    const w = maakWerkmap();

    const uitslag = await draai(w);

    const start = aanroepen(w).filter((a) => a.naam === 'bash');
    expect(start).toStrictEqual([{ naam: 'bash', args: ['scripts/cloud-setup.sh'], cwd: w.root }]);
    const lijst = regels(uitslag.stdout);
    expect(lijst).toHaveLength(1);
    expect(lijst[0]).toMatch(/^✓ toolchain repaired in /);
    expect(lijst[0]).toContain('Node v26.11.1 → 26.13.0');
    expect(lijst[0]).toContain('pnpm 11.28.2 → 12.21.0');
    expect(uitslag.stdout).not.toContain('SCRIPT-');
    const log = readFileSync(w.logbestand, 'utf8');
    expect(log).toContain('SCRIPT-STDOUT');
    expect(log).toContain('SCRIPT-STDERR');
    expect(uitslag.exit ?? 0).toBe(0);
  });

  test('cloud-toolchain-zelfherstel/AC-7 a tool that already matched is not in the list', async () => {
    const w = maakWerkmap({ pnpmVersie: PIN.pnpm });

    const uitslag = await draai(w);

    expect(uitslag.stdout).toContain('Node v26.11.1 → 26.13.0');
    expect(uitslag.stdout).not.toContain('pnpm ');
  });

  test('cloud-toolchain-zelfherstel/AC-7 missing node_modules: "node_modules → installed" in the list', async () => {
    const w = maakWerkmap({ pnpmVersie: PIN.pnpm });
    rmSync(path.join(w.root, 'node_modules'), { recursive: true });

    const uitslag = await draai(w, { node: `v${PIN.node}` });

    expect(regels(uitslag.stdout)).toHaveLength(1);
    expect(uitslag.stdout).toContain('node_modules → installed');
  });

  test('cloud-toolchain-zelfherstel/AC-7 exit 3 of the script: one ✗ line with exit code and log path, exit 0 of the hook', async () => {
    const w = maakWerkmap();
    w.env['SCRIPT_EXIT'] = '3';

    const uitslag = await draai(w);

    const lijst = regels(uitslag.stdout);
    expect(lijst).toHaveLength(1);
    expect(lijst[0]).toMatch(/^✗ toolchain not repaired \(scripts\/cloud-setup\.sh exit 3,/);
    expect(lijst[0]).toContain(w.logbestand);
    expect(uitslag.exit ?? 0).toBe(0);
  });
});

/** Is the process still alive? A zombie counts as dead. */
function leeft(pid: number): boolean {
  try {
    const stat = readFileSync(`/proc/${String(pid)}/stat`, 'utf8');
    return /\) (\w)/.exec(stat)?.[1] !== 'Z';
  } catch {
    return false;
  }
}

describe('cloud-toolchain-zelfherstel/AC-8 deadline stops the whole process group', () => {
  const HANGEND = [
    '#!/bin/bash',
    '[ -z "$NEGEER_TERM" ] || trap "" TERM',
    'echo $$ > "$PIDS/script"',
    'bash -c \'sleep 300 & echo $! > "$PIDS/kleinkind"; wait\' &',
    'echo $! > "$PIDS/kind"',
    'wait',
    '',
  ].join('\n');

  test.each([
    { naam: 'SIGTERM suffices', negeerTerm: '' },
    { naam: 'the script ignores SIGTERM: SIGKILL after the grace period', negeerTerm: '1' },
  ])(
    'cloud-toolchain-zelfherstel/AC-8 $naam: no process from the group stays alive, one ✗ line',
    async ({ negeerTerm }) => {
      const w = maakWerkmap({ script: HANGEND });
      const pids = tmp('th-pids-');
      w.env['PIDS'] = pids;
      w.env['NEGEER_TERM'] = negeerTerm;

      const uitslag = await draai(w, { extra: { deadlineMs: 1500, killGraceMs: 500 } });

      const lijst = regels(uitslag.stdout);
      expect(lijst).toHaveLength(1);
      expect(lijst[0]).toMatch(/^✗ toolchain not repaired: aborted after /);
      expect(uitslag.exit ?? 0).toBe(0);
      const gestart = ['script', 'kind', 'kleinkind'].map((naam) =>
        Number(readFileSync(path.join(pids, naam), 'utf8').trim()),
      );
      expect(gestart.every((pid) => pid > 0)).toBe(true);
      await vi.waitFor(
        () => {
          expect(gestart.filter(leeft)).toStrictEqual([]);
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
    const lees = (waarde: unknown, sleutel: string): unknown =>
      typeof waarde === 'object' && waarde !== null
        ? Object.entries(waarde).find(([k]) => k === sleutel)?.[1]
        : undefined;
    const entries = lees(lees(settings, 'hooks'), 'SessionStart');
    const lijst: unknown[] = Array.isArray(entries) ? entries : [];
    return lijst.flatMap((entry) => {
      const hooks = lees(entry, 'hooks');
      const handlers: unknown[] = Array.isArray(hooks) ? hooks : [];
      return handlers.map((h) => ({
        matcher: lees(entry, 'matcher'),
        command: lees(h, 'command'),
        timeout: lees(h, 'timeout'),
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
    const { DEADLINE_MS, KILL_GRACE_MS } = await laad();

    expect(DEADLINE_MS).toBeGreaterThan(0);
    expect(DEADLINE_MS + KILL_GRACE_MS).toBeLessThan(600_000);
  });
});

describe('cloud-toolchain-zelfherstel/AC-13 unexpected error in the hook', () => {
  function entry(invoer: string, env: Record<string, string>) {
    const cwd = tmp('th-entry-');
    const omgeving: Record<string, string | undefined> = { ...process.env, ...env, HOME: cwd };
    if (!('CLAUDE_CODE_REMOTE' in env)) delete omgeving['CLAUDE_CODE_REMOTE'];
    return spawnSync(process.execPath, [path.join(REPO, 'rails/hooks/werkstraat.mjs'), 'toolchain-herstel'], {
      cwd,
      input: invoer,
      encoding: 'utf8',
      env: omgeving,
    });
  }

  test('cloud-toolchain-zelfherstel/AC-13 an invalid payload: one ✗ toolchain-herstel failed line on stdout, exit 0', () => {
    const r = entry('this is not json{', { CLAUDE_CODE_REMOTE: 'true' });

    expect(r.status).toBe(0);
    expect(regels(r.stdout)).toHaveLength(1);
    expect(r.stdout).toMatch(/^✗ toolchain-herstel failed: /);
  });

  test('cloud-toolchain-zelfherstel/AC-1 K1 outside the cloud an invalid payload also gives no output and exit 0', () => {
    const fouten: string[] = [];
    for (const remote of ['false', '', undefined]) {
      const r = entry('{not-json', remote === undefined ? {} : { CLAUDE_CODE_REMOTE: remote });
      if (r.status !== 0 || r.stdout !== '')
        fouten.push(`${String(remote)}: exit ${String(r.status)}, stdout ${r.stdout}`);
    }

    expect(fouten).toStrictEqual([]);
  });

  test('cloud-toolchain-zelfherstel/AC-13 a valid payload outside the cloud: no output, exit 0', () => {
    const r = entry(JSON.stringify({ source: 'startup' }), { CLAUDE_CODE_REMOTE: 'false' });

    expect(r.status).toBe(0);
    expect(r.stdout).toBe('');
    expect(LEEG_RESULTAAT.exit).toBe(0);
  });
});
