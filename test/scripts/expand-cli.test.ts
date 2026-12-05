import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { conceptOf, dutchFlags, refuseBothNames, WORDS } from '../../rails/hooks/lib/bilingual.mjs';
import { bijhalenArgumenten } from '../../scripts/kit/bijhalen.mjs';
import { bilingualTableViolations, TIED_KINDS } from '../../scripts/kit/bilingual-table.mjs';
import { keepsCopy } from '../../scripts/kit/check-new-resource.mjs';
import { deelUitArgs } from '../../scripts/kit/gate-fast.mjs';
import { g2Copy } from '../../scripts/kit/g2-copy.mjs';
import { feitenAanroepen, scenarioFeiten } from '../../scripts/kit/leespad-feiten.mjs';
import { parseArgs as ontwerpArgs } from '../../scripts/kit/ontwerp-meten.mjs';
import { leesArgumenten } from '../../scripts/kit/pnpm-installeer.mjs';
import { argumentsFor } from '../../scripts/kit/pr-verify.mjs';
import { KINDS, renameMapViolations } from '../../scripts/kit/rename-map.mjs';
import { maakPakket } from '../../scripts/kit/reviewpakket.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { cli as metingCli, fixture as metingFixture } from '../rails/meting-semantiek-kit.ts';
import { GATES_TEMPLATE } from '../rails/schaduw-kit.ts';
import { draaiRulesetScript, ruimGhStubOp } from './helpers/gh-stub.ts';
import {
  draai as nieuweAppDraai,
  leesResultaat,
  maakFixture,
  psqlLog,
  ruimOp as nieuweAppOpruimen,
} from './nieuwe-app-kit.ts';

// Spec english-conversion-expand, deel G, PR 2 (the scripts): AC-19 every flag and subcommand reader gives the same result
// in English and in Dutch, AC-35 the canonical Dutch word in every result and both names at once, AC-36 the rename-map kind
// `cli-value`, AC-37 the double run of leespad with leespad-feiten. The Dutch and English words live in the fixture files of
// test/scripts/fixtures/english-conversion/expand/deel-g2/ (keymap.json is the list of pairs the main session builds to,
// concept per kind per CLI, named after the phase-8 English script name); this file holds none. Each test asserts its Dutch
// control first. A script that would act externally is tested at its argument parser or in a temporary repository with
// stubs; no test needs the network, docker or GitHub. PR 1 (the role gate, test/hooks/expand-cli-gate.test.ts) is on main
// before this part; the role gate refusing `--allow-changes` as it refuses `--sta-wijzigingen-toe` is tested there.
const ROOT = path.resolve(import.meta.dirname, '../..');
const FIXTURES = path.join(import.meta.dirname, 'fixtures/english-conversion/expand/deel-g2');
const read = (name: string): string => readFileSync(path.join(FIXTURES, name), 'utf8');
const json = (name: string): unknown => JSON.parse(read(name));

type Pair = [dutch: string, english: string];
interface ConceptRow {
  kind: string;
  reader: string | null;
  pairs: Pair[];
}
interface Cases {
  feiten: { chapter: string; path: string; unknownSection: string; dutchSections: string[] };
  prVerify: { number: string; watch: string; unknownFlag: string };
  sync: { ref: string; keep: string };
  pnpmInstall: { other: string; invalid: string; cloud: string };
  designMeasure: { source: string; name: string; out: string };
  newResource: { name: string; roles: string; otherRoles: string };
  newApp: { repo: string; visibility: string; tooLongDescription: number; unknownSubcommand: string };
  meting: { sessions: string[]; branch: string; unknownFlag: string };
  leespad: { ref: string; unknownFlag: string };
  reviewPacket: { unknownFlag: string };
  lessonEvidence: { unknownStep: string; emptyPlan: unknown };
  runner: { unknownSuite: string; migrations: string[] };
  ruleset: { repo: string; unknownFlag: string };
  dbGenerate: { pr: string };
  appInit: { slug: string; name: string; owner: string };
}
const KEYMAP = unsafeCast<{ concepts: Record<string, ConceptRow> }>(json('keymap.json'), 'keymap.json shape').concepts;
const CASES = unsafeCast<Cases>(json('cli-cases.json'), 'cli-cases.json shape');

/** The pair at `index` of a keymap concept. */
function pair(concept: string, index: number): Pair {
  const found = KEYMAP[concept]?.pairs[index];
  if (found === undefined) throw new Error(`keymap.json has no pair ${String(index)} of ${concept}`);
  return found;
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
function write(dir: string, name: string, content: string): void {
  mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
  writeFileSync(path.join(dir, name), content);
}

interface Out {
  status: number | null;
  stdout: string;
  stderr: string;
}
interface RunOptions {
  cwd?: string;
  env?: Record<string, string>;
  timeout?: number;
}
const GIT_ENV = {
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@example.com',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@example.com',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
};
/** A script as a process, with a quiet environment (no session markers, so the output depends on the arguments only). */
function node(script: string, args: string[], options: RunOptions = {}): Out {
  const env = { ...process.env, ...GIT_ENV, ...options.env };
  Reflect.deleteProperty(env, 'CLAUDECODE');
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd: options.cwd ?? ROOT,
    env,
    encoding: 'utf8',
    timeout: options.timeout ?? 60_000,
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}
const script = (rel: string): string => path.join(ROOT, rel);

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
}

/** The line AC-35 pins for a value flag, a repeated name or a boolean given under both names. */
const bothGiven = (file: string, dutch: string, english: string): string =>
  `${file}: flag "${dutch}" and "${english}" both given`;

// --- the keymap and the shared table -----------------------------------------------------------------------------------

const KIND_OF_SUFFIX: Record<string, string> = { Flags: 'cli-flag', Subcommands: 'subcommand', Values: 'cli-value' };

describe('english-conversion-expand/AC-19: the keymap and the shared table hold the deel G concepts', () => {
  test('english-conversion-expand/AC-19: the keymap names one concept per kind per CLI, with one translation per Dutch word', () => {
    const readers = new Set<string>();
    const translation = new Map<string, string>();
    for (const [name, { kind, reader, pairs }] of Object.entries(KEYMAP)) {
      const suffix = Object.keys(KIND_OF_SUFFIX).find((end) => name.endsWith(end));
      expect(KIND_OF_SUFFIX[suffix ?? ''], `${name} is named <script>${suffix ?? 'Flags|Subcommands|Values'}`).toBe(
        kind,
      );
      if (reader !== null) {
        expect(readers.has(`${reader} ${kind}`), `${name}: a second concept of ${kind} for ${reader}`).toBe(false);
        readers.add(`${reader} ${kind}`);
      }
      for (const [dutch, english] of pairs) {
        const key = `${kind} ${dutch}`;
        expect(translation.get(key) ?? english, `${key} has one translation`).toBe(english);
        translation.set(key, english);
      }
    }
  });

  test('english-conversion-expand/AC-19: the shared table holds each concept of the keymap with its kind and pairs', () => {
    for (const [name, { kind, pairs }] of Object.entries(KEYMAP)) {
      const concept = Object.entries(WORDS).find(([key]) => key === name)?.[1];
      expect(concept, `${name} is a concept of rails/hooks/lib/bilingual.mjs`).toBeDefined();
      expect(concept?.kind, `${name} kind`).toBe(kind);
      expect(concept?.pairs, `${name} pairs`).toStrictEqual(pairs);
    }
  });

  test('english-conversion-expand/AC-19: the table holds no other concept of a CLI kind', () => {
    const cli = new Set(['cli-flag', 'subcommand', 'cli-value']);
    const found = Object.entries(WORDS)
      .filter(([, concept]) => concept.kind !== undefined && cli.has(concept.kind))
      .map(([name]) => name)
      .sort();
    expect(found).toStrictEqual(Object.keys(KEYMAP).sort());
  });
});

// --- AC-36: the kind cli-value ---------------------------------------------------------------------------------------------

const GLOSSARY_HEAD = readFileSync(
  path.join(import.meta.dirname, 'fixtures/english-conversion/expand/glossary-head.md'),
  'utf8',
);
interface MapEntry {
  kind: string;
  old: string;
  new: string;
  state: string;
}
/** A template root with a glossary and a rename map, the way the bilingual-table tests build one. */
function templateRoot(rows: Pair[], entries: MapEntry[]): string {
  const dir = tmp('expand-cli-root-');
  write(dir, '.claude/gates.json', GATES_TEMPLATE);
  write(
    dir,
    'docs/glossary.md',
    GLOSSARY_HEAD + rows.map(([dutch, english]) => `| ${dutch} | ${english} |\n`).join(''),
  );
  write(dir, '.kit/rename-map.json', JSON.stringify({ version: 1, entries }));
  return dir;
}
const entryOf = (kind: string, [old, next]: Pair, state = 'both'): MapEntry => ({ kind, old, new: next, state });

describe('english-conversion-expand/AC-36: the rename-map kind cli-value', () => {
  const [worktree, genOrder] = [pair('pnpmInstallValues', 0), pair('runnerValues', 0)];
  const concepts = {
    pnpmInstallValues: { pairs: [worktree], kind: 'cli-value' },
    runnerValues: { pairs: [genOrder], kind: 'cli-value' },
  };

  test('english-conversion-expand/AC-36: the rename map accepts the kind cli-value, as it accepts cli-flag (control)', () => {
    const control = templateRoot([], [entryOf('cli-flag', worktree), entryOf('cli-flag', genOrder)]);
    expect(renameMapViolations(control)).toStrictEqual([]);
    expect(KINDS).toContain('cli-value');
    const root = templateRoot([], [entryOf('cli-value', worktree), entryOf('cli-value', genOrder)]);
    expect(renameMapViolations(root)).toStrictEqual([]);
  });

  test('english-conversion-expand/AC-36: cli-value is a tied kind of the bilingual table', () => {
    expect(TIED_KINDS).toContain('cli-flag');
    expect(TIED_KINDS).toContain('cli-value');
  });

  test('english-conversion-expand/AC-36: a cli-value concept with both entries and glossary rows is clean', () => {
    const root = templateRoot([worktree, genOrder], [entryOf('cli-value', worktree), entryOf('cli-value', genOrder)]);
    expect(bilingualTableViolations(root, concepts)).toStrictEqual([]);
  });

  test('english-conversion-expand/AC-36: a cli-value pair without its entry in state both is refused, as for the other tied kinds', () => {
    const root = templateRoot(
      [worktree, genOrder],
      [entryOf('cli-value', worktree), entryOf('cli-value', genOrder, 'planned')],
    );
    expect(bilingualTableViolations(root, concepts).map(({ message }) => message)).toStrictEqual([
      `bilingual table: runnerValues pair "${genOrder[0]}" / "${genOrder[1]}" has no rename map entry of kind cli-value in state both`,
    ]);
  });

  test('english-conversion-expand/AC-36: a cli-value entry in state both that is in no concept is refused', () => {
    const root = templateRoot([worktree, genOrder], [entryOf('cli-value', worktree), entryOf('cli-value', genOrder)]);
    expect(
      bilingualTableViolations(root, { runnerValues: concepts.runnerValues }).map(({ message }) => message),
    ).toStrictEqual([`bilingual table: rename map entry cli-value ${worktree[0]} in state both is in no concept`]);
  });

  test('english-conversion-expand/AC-36: a cli-value and a cli-flag of the same Dutch word are two names (no duplicate)', () => {
    const [flagDutch, flagEnglish] = pair('sandboxCageFlags', 0);
    const root = templateRoot(
      [],
      [entryOf('cli-flag', [flagDutch, flagEnglish]), entryOf('cli-value', [flagDutch, flagEnglish])],
    );
    expect(renameMapViolations(root)).toStrictEqual([]);
  });
});

// --- AC-19 and AC-35: scripts/kit/feiten.mjs ----------------------------------------------------------------------------------

describe(
  'english-conversion-expand/AC-19: feiten.mjs sections, pad, hoofdstuk and --alle',
  { timeout: 180_000 },
  () => {
    const feiten = (args: string[]): Out => node(script('scripts/kit/feiten.mjs'), args);
    const sections = KEYMAP['factsSubcommands']?.pairs.slice(2) ?? [];
    const [pad, chapter] = [pair('factsSubcommands', 0), pair('factsSubcommands', 1)];
    const [allDutch, allEnglish] = pair('factsFlags', 0);

    test.each(sections)(
      'english-conversion-expand/AC-19: %s and %s print the same section, under the Dutch key (AC-35)',
      (dutch, english) => {
        const control = feiten([dutch, '--json']);
        expect(control.status, control.stderr).toBe(0);
        expect(
          Object.keys(unsafeCast<object>(JSON.parse(control.stdout), 'feiten --json prints an object')),
        ).toStrictEqual([dutch]);
        const result = feiten([english, '--json']);
        expect(result.status, result.stderr).toBe(0);
        expect(
          Object.keys(unsafeCast<object>(JSON.parse(result.stdout), 'feiten --json prints an object')),
        ).toStrictEqual([dutch]);
        expect(result.stdout).toBe(control.stdout);
      },
    );

    test('english-conversion-expand/AC-19: pad and path print the same level of a path', () => {
      const control = feiten([pad[0], CASES.feiten.path]);
      expect(control.status, control.stderr).toBe(0);
      expect(control.stdout).toContain(CASES.feiten.path);
      expect(feiten([pad[1], CASES.feiten.path])).toStrictEqual(control);
    });

    test('english-conversion-expand/AC-19: hoofdstuk and chapter print the same chapter of the rulebook', () => {
      const control = feiten([chapter[0], CASES.feiten.chapter]);
      expect(control.status, control.stderr).toBe(0);
      expect(control.stdout.length).toBeGreaterThan(0);
      expect(feiten([chapter[1], CASES.feiten.chapter])).toStrictEqual(control);
    });

    test('english-conversion-expand/AC-19: --alle and --all give the same list', () => {
      const [phaseDutch, phaseEnglish] = pair('factsSubcommands', 7);
      const control = feiten([phaseDutch, allDutch, '--json']);
      expect(control.status, control.stderr).toBe(0);
      expect(feiten([phaseEnglish, allEnglish, '--json'])).toStrictEqual(control);
      expect(feiten([phaseDutch, allEnglish, '--json'])).toStrictEqual(control);
    });

    test('english-conversion-expand/AC-19: --alle and --all together count as the Dutch flag given twice (D23), which feiten accepts once', () => {
      const [phaseDutch] = pair('factsSubcommands', 7);
      const control = feiten([phaseDutch, allDutch, '--json']);
      expect(control.status, control.stderr).toBe(0);
      for (const flags of [
        [allDutch, allEnglish],
        [allEnglish, allDutch],
      ]) {
        const result = feiten([phaseDutch, ...flags, '--json']);
        expect(result.stderr).not.toContain('both given');
        expect(result).toStrictEqual(control);
      }
      expect(feiten([phaseDutch, allDutch, allDutch, '--json'])).toStrictEqual(control);
    });

    test('english-conversion-expand/AC-19: an unknown section gets the Dutch usage error, and an English section next to it is not named', () => {
      const control = feiten([CASES.feiten.unknownSection]);
      expect(control.status).toBe(2);
      expect(control.stderr).toContain(`: ${CASES.feiten.unknownSection}. `);
      const result = feiten([chapter[0] === '' ? '' : pair('factsSubcommands', 7)[1], CASES.feiten.unknownSection]);
      expect(result.status).toBe(2);
      expect(result.stderr).toBe(control.stderr);
    });

    test('english-conversion-expand/AC-19: the sections that are one word in both languages are unchanged', () => {
      for (const name of CASES.feiten.dutchSections) {
        const result = feiten([name, '--json']);
        expect(
          Object.keys(unsafeCast<object>(JSON.parse(result.stdout), 'feiten --json prints an object')),
          name,
        ).toStrictEqual([name]);
      }
    });
  },
);

// --- AC-19 and AC-35: scripts/kit/meting.mjs ------------------------------------------------------------------------------------

describe('english-conversion-expand/AC-19: meting.mjs --sessie, --schaduw and --pr-tabel', () => {
  const [sessionDutch, sessionEnglish] = pair('metricsFlags', 0);
  const [shadowDutch, shadowEnglish] = pair('metricsFlags', 1);
  const [tableDutch, tableEnglish] = pair('metricsFlags', 2);

  function withSessions() {
    const f = metingFixture();
    for (const name of CASES.meting.sessions) {
      const line = {
        t: '2026-10-15T10:00:00.000Z',
        a: 'hoofdsessie',
        e: 'PermissionRequest',
        s: name,
        b: 'x',
        k: `k-${name}`,
      };
      writeFileSync(path.join(f.opslag, `${name}.jsonl`), `${JSON.stringify(line)}\n`);
    }
    return f;
  }
  const names = (stdout: string): string[] =>
    Object.keys(unsafeCast<{ sessies: object }>(JSON.parse(stdout), 'meting --json prints sessies').sessies);

  test('english-conversion-expand/AC-19: --sessie and --session select the same session', () => {
    const f = withSessions();
    const control = metingCli(f, ['--json', sessionDutch, CASES.meting.sessions[1] ?? '']);
    expect(control.status, control.stderr).toBe(0);
    expect(names(control.stdout)).toStrictEqual([CASES.meting.sessions[1]]);
    const result = metingCli(f, ['--json', sessionEnglish, CASES.meting.sessions[1] ?? '']);
    expect(result.stdout).toBe(control.stdout);
  });

  test('english-conversion-expand/AC-35: --sessie a --session b is a usage error naming both', () => {
    const f = withSessions();
    const result = metingCli(f, ['--json', sessionDutch, 'a', sessionEnglish, 'b']);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(bothGiven('meting.mjs', sessionDutch, sessionEnglish));
  });

  test('english-conversion-expand/AC-19: --schaduw and --shadow list the shadow rows', () => {
    const f = withSessions();
    const control = metingCli(f, ['--json', shadowDutch]);
    expect(control.status, control.stderr).toBe(0);
    expect(Object.keys(unsafeCast<object>(JSON.parse(control.stdout), 'meting --json prints an object'))).toStrictEqual(
      ['schaduw'],
    );
    const result = metingCli(f, ['--json', shadowEnglish]);
    expect(result.stdout).toBe(control.stdout);
  });

  test('english-conversion-expand/AC-19: --pr-tabel and --pr-table print the same table, and both refuse a missing --branch alike', () => {
    const f = withSessions();
    const noBranch = metingCli(f, [tableDutch]);
    expect(noBranch.status).toBe(1);
    expect(noBranch.stderr).not.toBe('');
    expect(metingCli(f, [tableEnglish]).stderr.replace(tableEnglish, tableDutch)).toBe(noBranch.stderr);
    expect(metingCli(f, [tableEnglish]).status).toBe(1);
    const control = metingCli(f, [tableDutch, '--branch', CASES.meting.branch, '--json']);
    expect(control.status, control.stderr).toBe(0);
    expect(metingCli(f, [tableEnglish, '--branch', CASES.meting.branch, '--json']).stdout).toBe(control.stdout);
  });

  test('english-conversion-expand/AC-19: --schaduw and --shadow together behave as --schaduw given twice (D23)', () => {
    const f = withSessions();
    const control = metingCli(f, ['--json', shadowDutch, shadowDutch]);
    expect(control.status, control.stderr).toBe(0);
    for (const flags of [
      [shadowDutch, shadowEnglish],
      [shadowEnglish, shadowDutch],
    ]) {
      const result = metingCli(f, ['--json', ...flags]);
      expect(result.stderr).not.toContain('both given');
      expect(result.status).toBe(control.status);
      expect(result.stdout).toBe(control.stdout);
    }
  });

  test('english-conversion-expand/AC-19: --pr-tabel and --pr-table together behave as --pr-tabel given twice (D23)', () => {
    const f = withSessions();
    const control = metingCli(f, [tableDutch, tableDutch, '--branch', CASES.meting.branch, '--json']);
    expect(control.status, control.stderr).toBe(0);
    for (const flags of [
      [tableDutch, tableEnglish],
      [tableEnglish, tableDutch],
    ]) {
      const result = metingCli(f, [...flags, '--branch', CASES.meting.branch, '--json']);
      expect(result.stderr).not.toContain('both given');
      expect(result.status).toBe(control.status);
      expect(result.stdout).toBe(control.stdout);
    }
  });

  test('english-conversion-expand/AC-19: an unknown flag is ignored as before', () => {
    const f = withSessions();
    const plain = metingCli(f, ['--json']);
    expect(plain.status, plain.stderr).toBe(0);
    expect(metingCli(f, ['--json', CASES.meting.unknownFlag]).stdout).toBe(plain.stdout);
  });
});

// --- AC-19: codeowners, gate-fast, check-new-resource ------------------------------------------------------------------------------

describe('english-conversion-expand/AC-19: codeowners.mjs --schrijf', () => {
  const [writeDutch, writeEnglish] = pair('codeownersFlags', 0);

  /** The script and what it imports, in a temporary root with the real gates file: `--schrijf` writes below that root. */
  function copyRoot(): string {
    const dir = tmp('expand-cli-codeowners-');
    mkdirSync(path.join(dir, 'scripts/kit'), { recursive: true });
    cpSync(script('scripts/kit/codeowners.mjs'), path.join(dir, 'scripts/kit/codeowners.mjs'));
    cpSync(script('rails/hooks/lib'), path.join(dir, 'rails/hooks/lib'), { recursive: true });
    mkdirSync(path.join(dir, '.claude'), { recursive: true });
    mkdirSync(path.join(dir, '.github'), { recursive: true });
    cpSync(script('.claude/gates.json'), path.join(dir, '.claude/gates.json'));
    return dir;
  }
  const codeowners = (dir: string, args: string[]): Out =>
    node(path.join(dir, 'scripts/kit/codeowners.mjs'), args, { cwd: dir });

  test('english-conversion-expand/AC-19: --schrijf and --write write the same file; without a flag the text goes to stdout', () => {
    const dirs = [copyRoot(), copyRoot(), copyRoot()];
    const [nl, en, plain] = dirs.map((dir, index) =>
      codeowners(dir, index === 0 ? [writeDutch] : index === 1 ? [writeEnglish] : []),
    );
    expect(nl?.status, nl?.stderr).toBe(0);
    const file = '.github/CODEOWNERS';
    expect(existsSync(path.join(dirs[0] ?? '', file))).toBe(true);
    expect(readFileSync(path.join(dirs[0] ?? '', file), 'utf8')).toBe(plain?.stdout);
    expect(en?.status, en?.stderr).toBe(0);
    expect(existsSync(path.join(dirs[1] ?? '', file))).toBe(true);
    expect(readFileSync(path.join(dirs[1] ?? '', file), 'utf8')).toBe(plain?.stdout);
    expect(existsSync(path.join(dirs[2] ?? '', file))).toBe(false);
  });

  test('english-conversion-expand/AC-19: --schrijf and --write together behave as --schrijf given twice (D23), without a stack trace', () => {
    const [control, both, reversed] = [
      [writeDutch, writeDutch],
      [writeDutch, writeEnglish],
      [writeEnglish, writeDutch],
    ].map((args) => {
      const dir = copyRoot();
      const out = codeowners(dir, args);
      return { out, written: existsSync(path.join(dir, '.github/CODEOWNERS')) };
    });
    expect(control?.out.status, control?.out.stderr).toBe(0);
    expect(control?.written).toBe(true);
    for (const result of [both, reversed]) {
      expect(result?.out.stderr).not.toContain('both given');
      expect(result?.out.stderr).toBe('');
      expect(result?.out).toStrictEqual(control?.out);
      expect(result?.written).toBe(true);
    }
  });
});

describe('english-conversion-expand/AC-19: gate-fast.mjs and check-new-resource.mjs --deel and --bewaar', () => {
  const [partDutch, partEnglish] = pair('gateFastFlags', 0);
  const [keepDutch, keepEnglish] = pair('checkNewResourceFlags', 1);

  test('english-conversion-expand/AC-19: deelUitArgs reads --deel and --shard alike, a bad part as a null deel', () => {
    for (const name of ['checks', 'test-1', CASES.feiten.unknownSection]) {
      const control = deelUitArgs([partDutch, name]);
      expect(control?.naam, name).toBe(name);
      expect(deelUitArgs([partEnglish, name]), name).toStrictEqual(control);
    }
    expect(deelUitArgs([])).toBeNull();
    expect(deelUitArgs([CASES.feiten.unknownSection])).toBeNull();
    expect(deelUitArgs([`${partEnglish}=checks`])).toBeNull();
  });

  test('english-conversion-expand/AC-35: deelUitArgs refuses --deel and --shard together', () => {
    expect(() => deelUitArgs([partDutch, 'checks', partEnglish, 'test-1'])).toThrow(
      bothGiven('gate-fast.mjs', partDutch, partEnglish),
    );
  });

  test('english-conversion-expand/AC-19: check-new-resource refuses an unknown part under both names, before it starts any work', () => {
    const empty = tmp('expand-cli-empty-');
    const control = node(script('scripts/kit/check-new-resource.mjs'), [partDutch, CASES.feiten.unknownSection], {
      cwd: empty,
      timeout: 30_000,
    });
    expect(control.status).toBe(1);
    expect(control.stderr).toContain(CASES.feiten.unknownSection);
    const result = node(script('scripts/kit/check-new-resource.mjs'), [partEnglish, CASES.feiten.unknownSection], {
      cwd: empty,
      timeout: 30_000,
    });
    expect(result).toStrictEqual(control);
  });

  test('english-conversion-expand/AC-35: check-new-resource refuses --deel and --shard together', () => {
    const empty = tmp('expand-cli-empty-');
    const result = node(script('scripts/kit/check-new-resource.mjs'), [partDutch, 'checks', partEnglish, 'test-1'], {
      cwd: empty,
      timeout: 30_000,
    });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(bothGiven('check-new-resource.mjs', partDutch, partEnglish));
  });

  // The run itself copies the repository, so the flag is tested through `keepsCopy`, the function that reads it.
  test('english-conversion-expand/AC-19: keepsCopy is true for --bewaar and --keep, false for neither', () => {
    expect(keepsCopy([keepDutch])).toBe(true);
    expect(keepsCopy([keepEnglish])).toBe(true);
    expect(keepsCopy([partDutch, 'checks', keepEnglish])).toBe(true);
    expect(keepsCopy([])).toBe(false);
    expect(keepsCopy([partDutch, 'checks'])).toBe(false);
  });

  test('english-conversion-expand/AC-19: keepsCopy with --bewaar and --keep together is true, the boolean given twice (D23)', () => {
    expect(keepsCopy([keepDutch, keepEnglish])).toBe(true);
    expect(keepsCopy([keepEnglish, keepDutch])).toBe(true);
  });

  test('english-conversion-expand/AC-35: keepsCopy still refuses --deel and --shard together', () => {
    expect(() => keepsCopy([partDutch, 'checks', partEnglish, 'test-1'])).toThrow(
      bothGiven('check-new-resource.mjs', partDutch, partEnglish),
    );
  });
});

// --- AC-19 and AC-35: new-resource.mjs ---------------------------------------------------------------------------------------------

describe('english-conversion-expand/AC-19: new-resource.mjs --rollen', () => {
  const [rolesDutch, rolesEnglish] = pair('newResourceFlags', 0);
  const name = CASES.newResource.name;
  /**
   * A bare directory, never the repo root (the generator works on its cwd, and the CI job check:new-resource has already
   * generated this very resource there): it holds only the files the collision check reads, so without a spec the generator
   * is in its first phase and `--rollen` is refused, which changes nothing.
   */
  const run = (args: string[]): Out => {
    const dir = tmp('expand-cli-new-resource-');
    write(dir, 'src/shared/permissions.ts', 'export const permissions = {};\n');
    write(dir, 'src/web/copy/ui.ts', 'export const copy = {};\n');
    mkdirSync(path.join(dir, 'db/migrations'), { recursive: true });
    return node(script('scripts/kit/new-resource.mjs'), [name, ...args, '--dry-run'], { cwd: dir });
  };

  test('english-conversion-expand/AC-19: --rollen and --roles give the same result', () => {
    const control = run([rolesDutch, CASES.newResource.roles]);
    expect(control.status).toBe(1);
    expect(control.stderr).toContain(rolesDutch);
    expect(run([rolesEnglish, CASES.newResource.roles])).toStrictEqual(control);
  });

  test('english-conversion-expand/AC-35: --rollen=<list> and --roles=<list> are accepted alike', () => {
    const control = run([`${rolesDutch}=${CASES.newResource.roles}`]);
    expect(control.status).toBe(1);
    expect(control.stderr).toContain(rolesDutch);
    expect(run([`${rolesEnglish}=${CASES.newResource.roles}`])).toStrictEqual(control);
  });

  test('english-conversion-expand/AC-35: --rollen a --roles b is a usage error naming both', () => {
    const result = run([rolesDutch, CASES.newResource.roles, rolesEnglish, CASES.newResource.otherRoles]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(bothGiven('new-resource.mjs', rolesDutch, rolesEnglish));
  });

  test('english-conversion-expand/AC-19: an unknown flag is refused as before', () => {
    const control = run([CASES.reviewPacket.unknownFlag]);
    expect(control.status).toBe(1);
    expect(run([CASES.reviewPacket.unknownFlag])).toStrictEqual(control);
  });
});

// --- AC-19 and AC-35: app-init.mjs (no Dutch option; the English `=` form stays accepted) ---------------------------------------------

describe('english-conversion-expand/AC-19: app-init.mjs keeps its options', () => {
  test('english-conversion-expand/AC-35: --owner <x> and --owner=<x> read alike, an unknown flag is refused as before', () => {
    const { slug, name, owner } = CASES.appInit;
    const run = (args: string[]): Out =>
      node(script('scripts/kit/app-init.mjs'), [slug, name, ...args], { cwd: tmp('expand-cli-init-') });
    const control = run(['--owner', owner]);
    expect(control.status).toBe(1);
    expect(run([`--owner=${owner}`])).toStrictEqual(control);
    const unknown = run([CASES.reviewPacket.unknownFlag]);
    expect(unknown.status).toBe(1);
    expect(unknown.stderr).toContain(CASES.reviewPacket.unknownFlag);
  });
});

// --- AC-19 and AC-35: leespad.mjs and reviewpakket.mjs --basis and --sinds ---------------------------------------------------------

describe(
  'english-conversion-expand/AC-19: leespad.mjs and reviewpakket.mjs --basis and --sinds',
  { timeout: 120_000 },
  () => {
    const [baseDutch, baseEnglish] = pair('readingPathFlags', 0);
    const [sinceDutch, sinceEnglish] = pair('reviewPacketFlags', 1);

    /** A repository with a commit on `main` (as origin/main) and one more on a branch. */
    function twoCommits(): { dir: string; first: string; second: string } {
      const dir = tmp('expand-cli-repo-');
      git(dir, 'init', '-q', '-b', 'main');
      write(dir, 'package.json', '{}\n');
      git(dir, 'add', '-A');
      git(dir, 'commit', '-q', '-m', 'first');
      const first = git(dir, 'rev-parse', 'HEAD');
      git(dir, 'update-ref', 'refs/remotes/origin/main', first);
      git(dir, 'switch', '-q', '-c', 'feat/x');
      write(dir, 'extra.txt', 'extra\n');
      git(dir, 'add', '-A');
      git(dir, 'commit', '-q', '-m', 'second');
      return { dir, first, second: git(dir, 'rev-parse', 'HEAD') };
    }
    const packet = (dir: string, args: string[]): string => {
      const { rel } = maakPakket(args, dir);
      return readFileSync(path.join(dir, rel), 'utf8');
    };

    test('english-conversion-expand/AC-19: leespad --basis and --base measure against the same ref', () => {
      const { dir, first } = twoCommits();
      const control = node(script('scripts/kit/leespad.mjs'), ['--json', baseDutch, first], { cwd: dir });
      expect(control.status, control.stderr).toBe(0);
      expect(control.stdout).toContain(`"ref": "${first}"`);
      expect(node(script('scripts/kit/leespad.mjs'), ['--json', baseEnglish, first], { cwd: dir })).toStrictEqual(
        control,
      );
    });

    test('english-conversion-expand/AC-35: leespad --basis x --base y is a usage error naming both', () => {
      const { dir, first, second } = twoCommits();
      const result = node(script('scripts/kit/leespad.mjs'), ['--json', baseDutch, first, baseEnglish, second], {
        cwd: dir,
      });
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain(bothGiven('leespad.mjs', baseDutch, baseEnglish));
    });

    test('english-conversion-expand/AC-19: the reviewpakket reads --basis and --base, --sinds and --since alike', () => {
      const { dir, first } = twoCommits();
      const control = packet(dir, [baseDutch, first]);
      expect(control).toContain(first.slice(0, 7));
      expect(packet(dir, [baseEnglish, first])).toBe(control);
      const fixdiff = packet(dir, [sinceDutch, first]);
      expect(fixdiff).toContain('extra.txt');
      expect(packet(dir, [sinceEnglish, first])).toBe(fixdiff);
      expect(packet(dir, [baseEnglish, first, sinceEnglish, first])).toBe(
        packet(dir, [baseDutch, first, sinceDutch, first]),
      );
    });

    test('english-conversion-expand/AC-35: the reviewpakket refuses a value flag under both names', () => {
      const { dir, first, second } = twoCommits();
      expect(() => maakPakket([baseDutch, first, baseEnglish, second], dir)).toThrow(
        bothGiven('reviewpakket.mjs', baseDutch, baseEnglish),
      );
      expect(() => maakPakket([sinceDutch, first, sinceEnglish, second], dir)).toThrow(
        bothGiven('reviewpakket.mjs', sinceDutch, sinceEnglish),
      );
    });

    test('english-conversion-expand/AC-19: an unknown option is refused with the Dutch message and the raw word', () => {
      const { dir } = twoCommits();
      expect(() => maakPakket([CASES.reviewPacket.unknownFlag, 'x'], dir)).toThrow(CASES.reviewPacket.unknownFlag);
      const control = node(script('scripts/kit/leespad.mjs'), ['--json', CASES.leespad.unknownFlag], { cwd: dir });
      expect(control.status, control.stderr).toBe(0);
    });
  },
);

// --- AC-35 and D23: dutchFlags and refuseBothNames, booleans and value flags ---------------------------------------------------------

describe('english-conversion-expand/AC-35: dutchFlags and refuseBothNames on value flags and booleans (D23)', () => {
  const [sessionDutch, sessionEnglish] = pair('metricsFlags', 0);
  const [shadowDutch, shadowEnglish] = pair('metricsFlags', 1);
  const names = ['metricsFlags'];

  test('english-conversion-expand/AC-35: dutchFlags throws for a value flag under both names, in either order', () => {
    expect(() => dutchFlags('x.mjs', [sessionDutch, 'a', sessionEnglish, 'b'], names)).toThrow(
      bothGiven('x.mjs', sessionDutch, sessionEnglish),
    );
    expect(() => dutchFlags('x.mjs', [sessionEnglish, 'b', sessionDutch, 'a'], names)).toThrow(
      bothGiven('x.mjs', sessionDutch, sessionEnglish),
    );
    expect(() => dutchFlags('x.mjs', [`${sessionEnglish}=b`, sessionDutch, 'a'], names)).toThrow(
      bothGiven('x.mjs', sessionDutch, sessionEnglish),
    );
  });

  test('english-conversion-expand/AC-35: dutchFlags maps a boolean under both names to the Dutch name twice, without throwing', () => {
    expect(dutchFlags('x.mjs', [shadowDutch, shadowEnglish], names)).toStrictEqual([shadowDutch, shadowDutch]);
    expect(dutchFlags('x.mjs', [shadowEnglish, shadowDutch], names)).toStrictEqual([shadowDutch, shadowDutch]);
    expect(dutchFlags('x.mjs', [shadowEnglish], names)).toStrictEqual([shadowDutch]);
  });

  test('english-conversion-expand/AC-35: refuseBothNames throws for a value pair and for a boolean pair', () => {
    expect(() => {
      refuseBothNames('x.mjs', [sessionDutch, 'a', sessionEnglish, 'b'], names);
    }).toThrow(bothGiven('x.mjs', sessionDutch, sessionEnglish));
    expect(() => {
      refuseBothNames('x.mjs', [shadowDutch, shadowEnglish], names);
    }).toThrow(bothGiven('x.mjs', shadowDutch, shadowEnglish));
    expect(() => {
      refuseBothNames('x.mjs', [shadowEnglish, shadowDutch], names);
    }).toThrow(bothGiven('x.mjs', shadowDutch, shadowEnglish));
  });

  test('english-conversion-expand/AC-35: refuseBothNames lets one name, a repeated name and unrelated flags pass', () => {
    expect(() => {
      refuseBothNames('x.mjs', [shadowDutch, shadowDutch, sessionEnglish, 'a'], names);
    }).not.toThrow();
    expect(() => {
      refuseBothNames('x.mjs', [shadowEnglish], names);
    }).not.toThrow();
  });

  test('english-conversion-expand/AC-35: words after a bare -- are untouched by both functions', () => {
    const argv = [shadowEnglish, '--', sessionDutch, 'a', sessionEnglish, 'b', shadowDutch, shadowEnglish];
    expect(dutchFlags('x.mjs', argv, names)).toStrictEqual([shadowDutch, ...argv.slice(1)]);
    expect(() => {
      refuseBothNames('x.mjs', argv, names);
    }).not.toThrow();
  });

  test('english-conversion-expand/AC-35: the booleans of the committed table are Dutch flags of a cli-flag concept', () => {
    for (const [name, { booleans = [], kind, pairs }] of Object.entries(WORDS)) {
      if (booleans.length === 0) continue;
      expect(kind, name).toBe('cli-flag');
      for (const flag of booleans)
        expect(
          pairs.map(([dutch]) => dutch),
          `${name} ${flag}`,
        ).toContain(flag);
    }
  });
});

describe('english-conversion-expand/AC-36: the bilingual table checks the booleans of a cli-flag concept', () => {
  const [shadowDutch, shadowEnglish] = pair('metricsFlags', 1);
  const [sessionDutch, sessionEnglish] = pair('metricsFlags', 0);
  const [worktree] = [pair('pnpmInstallValues', 0)];
  const flagEntries = [
    entryOf('cli-flag', [sessionDutch, sessionEnglish]),
    entryOf('cli-flag', [shadowDutch, shadowEnglish]),
  ];
  const rows: Pair[] = [
    [sessionDutch, sessionEnglish],
    [shadowDutch, shadowEnglish],
  ];
  const flags = { pairs: rows, kind: 'cli-flag' };
  const booleanMessages = (concepts: Record<string, object>, root: string): string[] =>
    bilingualTableViolations(root, unsafeCast<typeof WORDS>(concepts, 'custom words with booleans'))
      .map(({ message }) => message)
      .filter((message) => message.includes('boolean'));
  const message = (concept: string, flag: string): string =>
    `bilingual table: ${concept} boolean "${flag}" is not a Dutch flag of a cli-flag pair`;

  test('english-conversion-expand/AC-36: the committed table has no boolean violation', () => {
    expect(
      bilingualTableViolations(ROOT)
        .map(({ key }) => key)
        .filter((key) => key.startsWith('bilingual-table:boolean:')),
    ).toStrictEqual([]);
  });

  test('english-conversion-expand/AC-36: a boolean that is the Dutch flag of a pair is clean (control)', () => {
    const root = templateRoot(rows, flagEntries);
    expect(booleanMessages({ metricsFlags: { ...flags, booleans: [shadowDutch] } }, root)).toStrictEqual([]);
  });

  test('english-conversion-expand/AC-36: a boolean that is no word of the concept is refused, named with its concept', () => {
    const root = templateRoot(rows, flagEntries);
    expect(booleanMessages({ metricsFlags: { ...flags, booleans: [worktree[0]] } }, root)).toStrictEqual([
      message('metricsFlags', worktree[0]),
    ]);
  });

  test('english-conversion-expand/AC-36: an English word as a boolean is refused', () => {
    const root = templateRoot(rows, flagEntries);
    expect(booleanMessages({ metricsFlags: { ...flags, booleans: [shadowEnglish] } }, root)).toStrictEqual([
      message('metricsFlags', shadowEnglish),
    ]);
  });

  test('english-conversion-expand/AC-36: booleans on a concept that is not a cli-flag are refused, and the violation key names concept and flag', () => {
    const root = templateRoot([worktree], [entryOf('cli-value', worktree)]);
    const concepts = { pnpmInstallValues: { pairs: [worktree], kind: 'cli-value', booleans: [worktree[0]] } };
    expect(booleanMessages(concepts, root)).toStrictEqual([message('pnpmInstallValues', worktree[0])]);
    expect(
      bilingualTableViolations(root, unsafeCast<typeof WORDS>(concepts, 'custom words with booleans')).map(
        ({ key }) => key,
      ),
    ).toContain(`bilingual-table:boolean:pnpmInstallValues:${worktree[0]}`);
  });
});

// --- AC-19: pr-verify.mjs -------------------------------------------------------------------------------------------------------------

describe('english-conversion-expand/AC-19: pr-verify.mjs --zonder-werkmap', () => {
  const [dutch, english] = pair('prVerifyFlags', 0);
  const { number, watch, unknownFlag } = CASES.prVerify;
  const message = (args: string[], cloud: boolean): string => {
    try {
      argumentsFor(args, cloud);
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
    return '';
  };

  test('english-conversion-expand/AC-19: --zonder-werkmap and --without-worktree give the same arguments', () => {
    const control = argumentsFor([number, dutch], true);
    expect(control).toStrictEqual({ number: Number(number), watch: false, zonderWerkmap: true });
    expect(argumentsFor([number, english], true)).toStrictEqual(control);
    expect(argumentsFor([number, watch, english], true)).toStrictEqual(argumentsFor([number, watch, dutch], true));
    expect(argumentsFor([number, english, watch], true)).toStrictEqual(argumentsFor([number, dutch, watch], true));
  });

  test('english-conversion-expand/AC-19: outside a cloud session the English flag is refused as the Dutch one is, with the Dutch message', () => {
    const control = message([number, dutch], false);
    expect(control).not.toBe('');
    expect(message([number, english], false)).toBe(control);
  });

  test('english-conversion-expand/AC-19: an unknown flag keeps the usage error', () => {
    const control = message([number, unknownFlag], true);
    expect(control).not.toBe('');
    expect(message([number, unknownFlag, english], true)).toBe(control);
  });

  test('english-conversion-expand/AC-19: both names count as the duplicate flag the Dutch reader refuses today', () => {
    const repeated = message([number, dutch, dutch], true);
    expect(repeated).not.toBe('');
    expect(message([number, dutch, english], true)).toBe(repeated);
    expect(message([number, english, dutch], true)).toBe(repeated);
    expect(message([number, english, english], true)).toBe(repeated);
  });
});

// --- AC-19 and AC-35: bijhalen.mjs ---------------------------------------------------------------------------------------------------

describe('english-conversion-expand/AC-19: bijhalen.mjs volg and terug', () => {
  const [followDutch, followEnglish] = pair('syncSubcommands', 0);
  const [backDutch, backEnglish] = pair('syncSubcommands', 1);
  const { ref, keep } = CASES.sync;

  test('english-conversion-expand/AC-35: follow and back are stored as the Dutch stand volg and terug', () => {
    expect(bijhalenArgumenten([followDutch, ref])).toStrictEqual({ stand: followDutch, ref });
    expect(bijhalenArgumenten([followEnglish, ref])).toStrictEqual({ stand: followDutch, ref });
    expect(bijhalenArgumenten([backDutch])).toStrictEqual({ stand: backDutch });
    expect(bijhalenArgumenten([backEnglish])).toStrictEqual({ stand: backDutch });
    expect(bijhalenArgumenten([keep])).toStrictEqual({ stand: keep });
  });

  test('english-conversion-expand/AC-19: the usage errors of the English forms are those of the Dutch forms', () => {
    const message = (args: string[]): string => {
      try {
        bijhalenArgumenten(args);
      } catch (error) {
        return error instanceof Error ? error.message : String(error);
      }
      return '';
    };
    for (const [dutch, english] of [
      [[followDutch], [followEnglish]],
      [
        [followDutch, `-${ref}`],
        [followEnglish, `-${ref}`],
      ],
      [
        [followDutch, ref, ref],
        [followEnglish, ref, ref],
      ],
      [
        [backDutch, ref],
        [backEnglish, ref],
      ],
    ] as const) {
      expect(message([...dutch]), dutch.join(' ')).not.toBe('');
      expect(message([...english]), english.join(' ')).toBe(message([...dutch]));
    }
  });
});

// --- AC-19, AC-35 and AC-36: pnpm-installeer.mjs --modus ----------------------------------------------------------------------------

describe('english-conversion-expand/AC-36: pnpm-installeer.mjs --modus and its values', () => {
  const [modusDutch, modusEnglish] = pair('pnpmInstallFlags', 0);
  const [worktreeDutch, worktreeEnglish] = pair('pnpmInstallValues', 0);
  const { other, invalid, cloud } = CASES.pnpmInstall;

  test('english-conversion-expand/AC-36: both values and both flag names give the same options', () => {
    const control = leesArgumenten([modusDutch, worktreeDutch]);
    expect(control).toStrictEqual({ modus: worktreeDutch, cloud: false });
    expect(leesArgumenten([modusDutch, worktreeEnglish])).toStrictEqual(control);
    expect(leesArgumenten([modusEnglish, worktreeDutch])).toStrictEqual(control);
    expect(leesArgumenten([modusEnglish, worktreeEnglish])).toStrictEqual(control);
    expect(leesArgumenten([modusEnglish, worktreeEnglish, cloud])).toStrictEqual({ modus: worktreeDutch, cloud: true });
  });

  test('english-conversion-expand/AC-19: the other mode and an invalid mode are read as before, under both flag names', () => {
    expect(leesArgumenten([modusDutch, other])).toStrictEqual({ modus: other, cloud: false });
    expect(leesArgumenten([modusEnglish, other])).toStrictEqual({ modus: other, cloud: false });
    expect(leesArgumenten([modusDutch, invalid])).toBeNull();
    expect(leesArgumenten([modusEnglish, invalid])).toBeNull();
    expect(leesArgumenten([modusEnglish])).toBeNull();
  });

  test('english-conversion-expand/AC-35: --modus a --mode b is a usage error naming both, with the usage exit code', () => {
    const usage = node(script('scripts/kit/pnpm-installeer.mjs'), [modusDutch, invalid]);
    expect(usage.status).toBe(2);
    const result = node(script('scripts/kit/pnpm-installeer.mjs'), [modusDutch, other, modusEnglish, other]);
    expect(result.status).toBe(usage.status);
    expect(result.stderr).toContain(bothGiven('pnpm-installeer.mjs', modusDutch, modusEnglish));
  });
});

// --- AC-19 and AC-35: ontwerp-meten.mjs ----------------------------------------------------------------------------------------------

describe('english-conversion-expand/AC-19: ontwerp-meten.mjs --naam and --uit', () => {
  const [nameDutch, nameEnglish] = pair('designMeasureFlags', 0);
  const [outDutch, outEnglish] = pair('designMeasureFlags', 1);
  const { source, name, out } = CASES.designMeasure;

  test('english-conversion-expand/AC-19: the English flags give the same options as the Dutch ones', () => {
    const control = ontwerpArgs([nameDutch, name, outDutch, out, source]);
    expect(control.ok).toBe(true);
    expect(ontwerpArgs([nameEnglish, name, outEnglish, out, source])).toStrictEqual(control);
    expect(ontwerpArgs([source, nameEnglish, name])).toStrictEqual(ontwerpArgs([source, nameDutch, name]));
  });

  test('english-conversion-expand/AC-35: the = form of the English names is accepted like the Dutch one', () => {
    const control = ontwerpArgs([`${nameDutch}=${name}`, `${outDutch}=${out}`, source]);
    expect(control.ok).toBe(true);
    expect(ontwerpArgs([`${nameEnglish}=${name}`, `${outEnglish}=${out}`, source])).toStrictEqual(control);
  });

  test('english-conversion-expand/AC-35: a value flag under both names is a usage error naming both', () => {
    const result = ontwerpArgs([nameDutch, name, nameEnglish, name, source]);
    expect(result.ok).toBe(false);
    expect(result).toMatchObject({
      ok: false,
      code: 2,
      melding: bothGiven('ontwerp-meten.mjs', nameDutch, nameEnglish),
    });
    expect(ontwerpArgs([outDutch, out, outEnglish, out, nameEnglish, name, source])).toMatchObject({
      ok: false,
      code: 2,
      melding: bothGiven('ontwerp-meten.mjs', outDutch, outEnglish),
    });
  });

  test('english-conversion-expand/AC-19: an unknown flag keeps the usage refusal', () => {
    const control = ontwerpArgs([nameDutch, name, CASES.reviewPacket.unknownFlag, source]);
    expect(control.ok).toBe(false);
    expect(ontwerpArgs([nameEnglish, name, CASES.reviewPacket.unknownFlag, source])).toStrictEqual(control);
  });
});

// --- AC-19 and AC-35: leerpunt-bewijs.mjs ------------------------------------------------------------------------------------------------

describe('english-conversion-expand/AC-19: leerpunt-bewijs.mjs voorbereiden, basis and draai', () => {
  const [prepareDutch, prepareEnglish] = pair('lessonEvidenceSubcommands', 0);
  const [baseDutch, baseEnglish] = pair('lessonEvidenceSubcommands', 1);
  const [runDutch, runEnglish] = pair('lessonEvidenceSubcommands', 2);
  const evidence = (args: string[], env: Record<string, string> = {}): Out =>
    node(script('scripts/kit/leerpunt-bewijs.mjs'), args, { cwd: tmp('expand-cli-evidence-'), env });

  /** A plan without runs: `basis` needs no worktree and reports `runs=false`, `draai` has nothing to run. */
  function plan(): { dir: string; planFile: string; output: string } {
    const dir = tmp('expand-cli-plan-');
    const planFile = path.join(dir, 'plan.json');
    write(dir, 'plan.json', JSON.stringify(CASES.lessonEvidence.emptyPlan));
    return { dir, planFile, output: path.join(dir, 'output') };
  }

  test('english-conversion-expand/AC-19: prepare and voorbereiden stop at the same missing variable', () => {
    const env = { REPO: '', GH_TOKEN: '' };
    const control = evidence([prepareDutch, 'out.json'], env);
    expect(control.status).not.toBe(0);
    expect(control.stderr).toContain('REPO');
    expect(control.stderr).not.toContain(CASES.lessonEvidence.unknownStep);
    const result = evidence([prepareEnglish, 'out.json'], env);
    expect(result.status).toBe(control.status);
    expect(result.stderr).toContain('REPO');
  });

  test('english-conversion-expand/AC-19: base and basis report the same output, run and draai the same exit', () => {
    const { dir, planFile, output } = plan();
    for (const word of [baseDutch, baseEnglish]) {
      rmSync(output, { force: true });
      const result = evidence([word, planFile, dir, path.join(dir, 'base')], { GITHUB_OUTPUT: output });
      expect(result.status, `${word}: ${result.stderr}`).toBe(0);
      expect(readFileSync(output, 'utf8'), word).toBe('runs=false\n');
    }
    const control = evidence([runDutch, planFile, dir, path.join(dir, 'base')]);
    expect(control.status, control.stderr).toBe(0);
    expect(evidence([runEnglish, planFile, dir, path.join(dir, 'base')])).toStrictEqual(control);
  });

  test('english-conversion-expand/AC-19: an unknown step keeps the Dutch usage error', () => {
    const control = evidence([CASES.lessonEvidence.unknownStep]);
    expect(control.status).not.toBe(0);
    expect(control.stderr).toContain(prepareDutch);
    expect(control.stderr).toContain(baseDutch);
  });
});

// --- AC-19 and AC-35: nieuwe-app.mjs -----------------------------------------------------------------------------------------------------

describe('english-conversion-expand/AC-19: nieuwe-app.mjs subcommands and flags', { timeout: 120_000 }, () => {
  afterEach(nieuweAppOpruimen);
  const [connectDutch, connectEnglish] = pair('newAppSubcommands', 0);
  const [portsDutch, portsEnglish] = pair('newAppSubcommands', 1);
  const [proofDutch, proofEnglish] = pair('newAppSubcommands', 2);
  const [settingsDutch, settingsEnglish] = pair('newAppSubcommands', 3);
  const [visibilityDutch, visibilityEnglish] = pair('newAppFlags', 0);
  const [descriptionDutch, descriptionEnglish] = pair('newAppFlags', 1);
  const [checkDutch, checkEnglish] = pair('newAppFlags', 2);
  const free = { NIEUWE_APP_BEZETTE_POORTEN: '' };

  /** The fixture's own template commit, full and short: its SHA depends on the clock, so two fixtures can differ. */
  const templateShas = (fx: { template: string }): string[] => [
    git(fx.template, 'rev-parse', 'HEAD'),
    git(fx.template, 'rev-parse', '--short', 'HEAD'),
  ];
  const maskShas = (text: string, shas: string[]): string =>
    shas.reduce((rest, sha) => rest.split(sha).join('<template-sha>'), text);

  /** What a result file says about the run, without the time and the head; the template SHA is masked. */
  const summary = (fx: { repo: string; template: string }, command: string): unknown => {
    const { commando, uitslag, dryRun, stappen } = leesResultaat(fx.repo, command);
    const masked = maskShas(JSON.stringify({ commando, uitslag, dryRun, stappen }), templateShas(fx));
    return JSON.parse(masked);
  };

  test('english-conversion-expand/AC-35: ports then db-proof find .template/nieuwe-app-poorten.json, and write the Dutch result files', () => {
    const control = maakFixture();
    const dutch = nieuweAppDraai(control, [portsDutch], { env: free });
    expect(dutch.status, dutch.uit).toBe(0);
    const pg = leesResultaat(control.repo, portsDutch).gegevens?.['pg'];
    expect(nieuweAppDraai(control, [proofDutch]).status).toBe(0);
    const fx = maakFixture();
    const result = nieuweAppDraai(fx, [portsEnglish], { env: free });
    expect(result.status, result.uit).toBe(0);
    expect(existsSync(path.join(fx.repo, '.template', `nieuwe-app-${portsDutch}.json`))).toBe(true);
    expect(existsSync(path.join(fx.repo, '.template', `nieuwe-app-${portsEnglish}.json`))).toBe(false);
    expect(leesResultaat(fx.repo, portsDutch).commando).toBe(portsDutch);
    expect(leesResultaat(fx.repo, portsDutch).gegevens?.['pg']).toBe(pg);
    const proof = nieuweAppDraai(fx, [proofEnglish]);
    expect(proof.status, proof.uit).toBe(0);
    expect(leesResultaat(fx.repo, proofDutch).commando).toBe(proofDutch);
    expect(new Set(psqlLog(fx).map((line) => line.poort))).toStrictEqual(new Set([String(pg)]));
    expect(summary(fx, proofDutch)).toStrictEqual(summary(control, proofDutch));
  });

  test('english-conversion-expand/AC-19: connect gives the same result as koppel', () => {
    const [control, fx] = [maakFixture(), maakFixture()];
    const dutch = nieuweAppDraai(control, [connectDutch]);
    const english = nieuweAppDraai(fx, [connectEnglish]);
    expect(english.status, english.uit).toBe(dutch.status);
    expect(maskShas(english.stdout, templateShas(fx))).toBe(maskShas(dutch.stdout, templateShas(control)));
    expect(summary(fx, connectDutch)).toStrictEqual(summary(control, connectDutch));
  });

  test('english-conversion-expand/AC-19: repo-settings with --check and repo-instellingen with --controleer give the same result', () => {
    const [control, fx] = [maakFixture(), maakFixture()];
    for (const f of [control, fx])
      git(f.repo, 'remote', 'add', 'origin', `https://github.com/${CASES.newApp.repo}.git`);
    const dutch = nieuweAppDraai(control, [settingsDutch, '--repo', CASES.newApp.repo, checkDutch]);
    const english = nieuweAppDraai(fx, [settingsEnglish, '--repo', CASES.newApp.repo, checkEnglish]);
    expect(english.status, english.uit).toBe(dutch.status);
    expect(maskShas(english.stdout, templateShas(fx))).toBe(maskShas(dutch.stdout, templateShas(control)));
    expect(summary(fx, settingsDutch)).toStrictEqual(summary(control, settingsDutch));
    expect(existsSync(path.join(fx.repo, '.template', `nieuwe-app-${settingsEnglish}.json`))).toBe(false);
  });

  test('english-conversion-expand/AC-19: --beschrijving and --description, also as --flag=value, are refused alike when too long', () => {
    const fx = maakFixture();
    const long = 'x'.repeat(CASES.newApp.tooLongDescription);
    const base = [settingsDutch, '--repo', CASES.newApp.repo];
    const control = nieuweAppDraai(fx, [...base, descriptionDutch, long]);
    expect(control.status).toBe(2);
    expect(control.stderr).toContain(String(CASES.newApp.tooLongDescription));
    const english = nieuweAppDraai(fx, [settingsEnglish, '--repo', CASES.newApp.repo, descriptionEnglish, long]);
    expect(english.status).toBe(2);
    expect(english.stderr).toContain(String(CASES.newApp.tooLongDescription));
    const equals = nieuweAppDraai(fx, [settingsEnglish, '--repo', CASES.newApp.repo, `${descriptionEnglish}=${long}`]);
    expect(equals.status).toBe(2);
    expect(equals.stderr).toContain(String(CASES.newApp.tooLongDescription));
    const dutchEquals = nieuweAppDraai(fx, [...base, `${descriptionDutch}=${long}`]);
    expect(dutchEquals.status).toBe(2);
  });

  test('english-conversion-expand/AC-19: --zichtbaarheid and --visibility refuse an invalid value alike', () => {
    const fx = maakFixture();
    const control = nieuweAppDraai(fx, ['preflight', visibilityDutch, CASES.newApp.visibility]);
    expect(control.status).toBe(2);
    expect(control.stderr).toContain(`${CASES.newApp.visibility}: `);
    const english = nieuweAppDraai(fx, ['preflight', visibilityEnglish, CASES.newApp.visibility]);
    expect(english.status).toBe(2);
    expect(english.stderr).toContain(`${CASES.newApp.visibility}: `);
    const equals = nieuweAppDraai(fx, ['preflight', `${visibilityEnglish}=${CASES.newApp.visibility}`]);
    expect(equals.status).toBe(2);
    expect(equals.stderr).toContain(`${CASES.newApp.visibility}: `);
  });

  test('english-conversion-expand/AC-35: a value flag under both names is a usage error naming both', () => {
    const fx = maakFixture();
    const result = nieuweAppDraai(fx, [
      settingsDutch,
      '--repo',
      CASES.newApp.repo,
      descriptionDutch,
      'a',
      descriptionEnglish,
      'b',
    ]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain(bothGiven('nieuwe-app.mjs', descriptionDutch, descriptionEnglish));
    const visibility = nieuweAppDraai(fx, ['preflight', visibilityDutch, 'public', visibilityEnglish, 'private']);
    expect(visibility.status).toBe(2);
    expect(visibility.stderr).toContain(bothGiven('nieuwe-app.mjs', visibilityDutch, visibilityEnglish));
  });

  test('english-conversion-expand/AC-19: an unknown subcommand keeps the Dutch usage error', () => {
    const fx = maakFixture();
    const control = nieuweAppDraai(fx, [CASES.newApp.unknownSubcommand]);
    expect(control.status).toBe(2);
    expect(control.stderr).toContain(portsDutch);
    expect(control.stderr).not.toContain(portsEnglish);
  });
});

// --- AC-19 and AC-36: the shell scripts, their case arms pinned to the table (D22) ---------------------------------------------------------

/** The patterns of every `<a>|<b>)` case arm at the start of a line of a shell script. */
function caseArms(source: string): string[][] {
  return source.split('\n').flatMap((line) => {
    const arm = /^\s*([^\s|()'"$]+(?:\s*\|\s*[^\s|()'"$]+)*)\)/.exec(line)?.[1];
    return arm === undefined ? [] : [arm.split('|').map((word) => word.trim())];
  });
}

describe('english-conversion-expand/AC-19: the case arms of the shell scripts equal the table (D22)', () => {
  const cases: [string, string, number][] = [
    ['runnerFlags', 'scripts/runner.sh', 0],
    ['runnerValues', 'scripts/runner.sh', 0],
    ['dbGenerateFlags', 'scripts/db-generate.sh', 0],
    ['githubRulesetFlags', 'scripts/github-ruleset.sh', 0],
  ];

  test.each(cases)(
    'english-conversion-expand/AC-19: %s is read by case arms that name exactly the table pair in %s',
    (concept, file, index) => {
      const [dutch, english] = pair(concept, index);
      const table = Object.entries(WORDS).find(([name]) => name === concept)?.[1];
      expect(table?.pairs[index], `${concept} in the shared table`).toStrictEqual([dutch, english]);
      const arms = caseArms(readFileSync(script(file), 'utf8')).filter(
        (words) => words.includes(dutch) || words.includes(english),
      );
      expect(arms.length, `a case arm names ${dutch}`).toBeGreaterThan(0);
      expect(new Set(arms.flat()), `the arms of ${dutch}`).toStrictEqual(new Set([dutch, english]));
    },
  );

  test('english-conversion-expand/AC-19: the arm parser finds the arms a script has today (control)', () => {
    const arms = caseArms(readFileSync(script('scripts/github-ruleset.sh'), 'utf8'));
    expect(arms).toContainEqual([pair('githubRulesetFlags', 0)[0]]);
    expect(caseArms(readFileSync(script('scripts/runner.sh'), 'utf8'))).toContainEqual([pair('runnerValues', 0)[0]]);
  });
});

describe('english-conversion-expand/AC-19: nieuwe-app.mjs inlines the table pairs (D22)', () => {
  // nieuwe-app.mjs stays node:-imports only and exports neither constant, so the source is parsed.
  const source = readFileSync(script('scripts/kit/nieuwe-app.mjs'), 'utf8');
  const literal = (name: string): string[][] => {
    const body = new RegExp(`const ${name} = (?:new Map\\()?\\[([\\s\\S]*?)\\n\\]`).exec(source)?.[1];
    if (body === undefined) throw new Error(`nieuwe-app.mjs has no ${name} literal`);
    return body.split('\n').flatMap((line) => {
      const words = [...line.matchAll(/'([^']+)'/g)].map((found) => found[1] ?? '');
      return words.length === 0 ? [] : [words];
    });
  };

  test('english-conversion-expand/AC-19 and D22: ENGELSE_DEELCOMMANDOS equals newAppSubcommands', () => {
    const inlined = literal('ENGELSE_DEELCOMMANDOS').map(([english, dutch]) => [dutch, english]);
    expect(inlined.length).toBeGreaterThan(0);
    expect(inlined).toStrictEqual(conceptOf('newAppSubcommands').pairs.map((words) => [...words]));
  });

  test('english-conversion-expand/AC-19 and D22: ENGELSE_VLAGGEN equals newAppFlags', () => {
    const inlined = literal('ENGELSE_VLAGGEN').map(([dutch, english]) => [dutch, english]);
    expect(inlined.length).toBeGreaterThan(0);
    expect(inlined).toStrictEqual(conceptOf('newAppFlags').pairs.map((words) => [...words]));
  });
});

describe('english-conversion-expand/AC-19: github-ruleset.sh --zonder-codeql', () => {
  afterEach(ruimGhStubOp);
  const [dutch, english] = pair('githubRulesetFlags', 0);

  test('english-conversion-expand/AC-19: --zonder-codeql and --without-codeql write the same ruleset and say the same', () => {
    const control = draaiRulesetScript([CASES.ruleset.repo, dutch]);
    expect(control.status, control.stderr).toBe(0);
    expect(control.payload).not.toBeNull();
    const result = draaiRulesetScript([CASES.ruleset.repo, english]);
    expect(result.status, result.stderr).toBe(0);
    expect(result.payload).toStrictEqual(control.payload);
    expect(result.stderr).toBe(control.stderr);
    expect(result.aanroepen).toStrictEqual(control.aanroepen);
    expect(draaiRulesetScript([CASES.ruleset.repo]).payload).not.toStrictEqual(control.payload);
  });

  test('english-conversion-expand/AC-19: an unknown flag keeps the usage error, also next to the English flag', () => {
    const control = draaiRulesetScript([CASES.ruleset.repo, CASES.ruleset.unknownFlag]);
    expect(control.status).not.toBe(0);
    expect(draaiRulesetScript([CASES.ruleset.repo, english, CASES.ruleset.unknownFlag])).toStrictEqual(
      draaiRulesetScript([CASES.ruleset.repo, dutch, CASES.ruleset.unknownFlag]),
    );
  });
});

describe('english-conversion-expand/AC-19: db-generate.sh --van-pr', () => {
  const [dutch, english] = pair('dbGenerateFlags', 0);

  /** The script with a stub for the helper it execs, so a run shows the arguments and needs no docker. */
  function root(): string {
    const dir = tmp('expand-cli-db-generate-');
    mkdirSync(path.join(dir, 'scripts/kit'), { recursive: true });
    cpSync(script('scripts/db-generate.sh'), path.join(dir, 'scripts/db-generate.sh'));
    write(
      dir,
      'scripts/kit/snapshot-van-ci.mjs',
      'process.stdout.write(`stub ${JSON.stringify(process.argv.slice(2))}\\n`);\n',
    );
    return dir;
  }
  const run = (dir: string, args: string[]): Out => {
    const result = spawnSync('bash', ['scripts/db-generate.sh', ...args], {
      cwd: dir,
      encoding: 'utf8',
      env: { HOME: dir, PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin` },
    });
    return { status: result.status, stdout: result.stdout, stderr: result.stderr };
  };

  test('english-conversion-expand/AC-19: --van-pr and --from-pr hand the same arguments to the helper', () => {
    const dir = root();
    const control = run(dir, [dutch, CASES.dbGenerate.pr]);
    expect(control.status, control.stderr).toBe(0);
    expect(control.stdout).toBe(`stub ${JSON.stringify([CASES.dbGenerate.pr])}\n`);
    expect(run(dir, [english, CASES.dbGenerate.pr])).toStrictEqual(control);
  });
});

describe('english-conversion-expand/AC-19 and AC-36: runner.sh suite and --sta-wijzigingen-toe', () => {
  const [suiteDutch, suiteEnglish] = pair('runnerValues', 0);
  const [flagDutch, flagEnglish] = pair('runnerFlags', 0);
  const [early, baseline] = CASES.runner.migrations;
  const renamed = `${baseline?.slice(0, 14) ?? ''}_early.sql`;

  /** The runner in a temporary repository with a docker stub that lists the migrations the container would see. */
  function fixture(): string {
    const dir = tmp('expand-cli-runner-');
    write(dir, 'scripts/runner.sh', readFileSync(script('scripts/runner.sh'), 'utf8'));
    write(
      dir,
      'scripts/kit/migratie-volgorde.mjs',
      `process.stdout.write(${JSON.stringify(`${early ?? ''} ${renamed}\n`)});\n`,
    );
    write(dir, 'package.json', '{}');
    write(dir, '.gitignore', 'node_modules/\n.runner-output/\nstubs/\n');
    for (const name of CASES.runner.migrations) write(dir, `db/migrations/${name}`, '-- migration\n');
    mkdirSync(path.join(dir, 'node_modules'));
    git(dir, 'init', '-q');
    git(dir, 'add', '.');
    write(
      dir,
      'stubs/docker',
      '#!/bin/bash\nif [[ "$*" == *" run --rm --build "* ]]; then ls "$RUNNER_INPUT_DIR/db/migrations" > "$STUB_DIR/migrations"; fi\n',
    );
    chmodSync(path.join(dir, 'stubs/docker'), 0o755);
    return dir;
  }
  const run = (dir: string, args: string[]): Out => {
    const result = spawnSync('bash', ['scripts/runner.sh', ...args], {
      cwd: dir,
      encoding: 'utf8',
      timeout: 30_000,
      env: {
        HOME: dir,
        TMPDIR: tmpdir(),
        PATH: `${dir}/stubs:${path.dirname(process.execPath)}:/usr/bin:/bin`,
        STUB_DIR: `${dir}/stubs`,
        ...GIT_ENV,
      },
    });
    return { status: result.status, stdout: result.stdout, stderr: result.stderr };
  };
  const seen = (dir: string): string[] | undefined => {
    const file = path.join(dir, 'stubs/migrations');
    return existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').toSorted() : undefined;
  };

  test('english-conversion-expand/AC-36: gen-volgorde and gen-order give the same result', () => {
    const [control, fx] = [fixture(), fixture()];
    expect(run(control, [suiteDutch, flagDutch]).status).toBe(0);
    const renamedNames = seen(control);
    expect(renamedNames).toStrictEqual([baseline, renamed].toSorted());
    const result = run(fx, [suiteEnglish, flagDutch]);
    expect(result.status, result.stderr).toBe(0);
    expect(seen(fx)).toStrictEqual(renamedNames);
  });

  test('english-conversion-expand/AC-19: --sta-wijzigingen-toe and --allow-changes skip the host check alike', () => {
    const [control, fx] = [fixture(), fixture()];
    const dutch = run(control, [suiteDutch, flagDutch]);
    expect(dutch.status, dutch.stderr).toBe(0);
    const english = run(fx, [suiteDutch, flagEnglish]);
    expect(english.status, english.stderr).toBe(0);
    expect(seen(fx)).toStrictEqual(seen(control));
    const both = run(fixture(), [suiteEnglish, flagEnglish]);
    expect(both.status, both.stderr).toBe(0);
  });

  test('english-conversion-expand/AC-19: an unknown suite keeps the Dutch usage line, which names the Dutch words', () => {
    const control = run(fixture(), [CASES.runner.unknownSuite]);
    expect(control.status).toBe(2);
    expect(control.stderr).toContain(suiteDutch);
    expect(control.stderr).toContain(flagDutch);
    expect(run(fixture(), [CASES.runner.unknownSuite, flagEnglish])).toStrictEqual(control);
  });
});

// --- AC-19: the corrections of .kit/parser-keywords.json (template only) -------------------------------------------------------------------

describe.runIf(inTemplate(ROOT))(
  'english-conversion-expand/AC-19: parser-keywords.json lists the CLI words as class cli',
  () => {
    interface KeywordEntry {
      literal: string;
      file: string;
      class: string;
    }
    const entries = unsafeCast<{ entries: KeywordEntry[] }>(
      JSON.parse(readFileSync(script('.kit/parser-keywords.json'), 'utf8')),
      'parser-keywords.json shape',
    ).entries;
    const classOf = (file: string, literal: string): string[] =>
      entries.filter((entry) => entry.file === file && entry.literal === literal).map((entry) => entry.class);

    const expected: [string, string, number[]][] = [
      ['newAppSubcommands', 'scripts/kit/nieuwe-app.mjs', [0, 1, 2, 3]],
      ['newAppFlags', 'scripts/kit/nieuwe-app.mjs', []],
      ['syncSubcommands', 'scripts/kit/bijhalen.mjs', [0, 1]],
      ['lessonEvidenceSubcommands', 'scripts/kit/leerpunt-bewijs.mjs', [0, 1, 2]],
    ];

    test.each(expected)(
      'english-conversion-expand/AC-19: the words of %s in %s are class cli',
      (concept, file, indexes) => {
        for (const index of indexes) {
          const [dutch] = pair(concept, index);
          expect(classOf(file, dutch), `${file} ${dutch}`).toStrictEqual(['cli']);
        }
      },
    );

    test('english-conversion-expand/AC-19: the feiten sections and the parseArgs option keys without -- are class cli', () => {
      for (const [dutch] of (KEYMAP['factsSubcommands']?.pairs ?? []).slice(2))
        expect(classOf('scripts/kit/feiten-secties.mjs', dutch), `feiten-secties ${dutch}`).toStrictEqual(['cli']);
      for (const [concept, file, index] of [
        ['newResourceFlags', 'scripts/kit/new-resource.mjs', 0],
        ['designMeasureFlags', 'scripts/kit/ontwerp-meten.mjs', 0],
        ['designMeasureFlags', 'scripts/kit/ontwerp-meten.mjs', 1],
        ['newAppFlags', 'scripts/kit/nieuwe-app.mjs', 0],
        ['newAppFlags', 'scripts/kit/nieuwe-app.mjs', 1],
        ['newAppFlags', 'scripts/kit/nieuwe-app.mjs', 2],
      ] as const) {
        const bare = pair(concept, index)[0].replace(/^--/, '');
        expect(classOf(file, bare), `${file} ${bare}`).toStrictEqual(['cli']);
      }
    });
  },
);

// --- AC-37: leespad-feiten and leespad in the three runs of the double run -----------------------------------------------------------------

type Lang = 'dutch' | 'english';
const RUNS: [Lang, Lang][] = [
  ['dutch', 'dutch'],
  ['english', 'english'],
  ['dutch', 'english'],
];
const FEITEN_CONCEPTS = ['factsFlags', 'factsSubcommands'].map((name) => {
  const row = KEYMAP[name];
  if (row === undefined) throw new Error(`keymap.json has no ${name}`);
  return { pairs: row.pairs };
});
const copyOf = (text: string, lang: Lang): string => (lang === 'dutch' ? text : g2Copy(text, FEITEN_CONCEPTS));
const runName = ([base, head]: [Lang, Lang]): string => `${base} base and ${head} head`;

interface CorpusExpectation {
  files: Record<string, { aanroepen: unknown[]; zonder: unknown[] }>;
  scenario: { secties: string[]; alle: boolean; zonder: string[] };
  englishWords: string[];
  dutchWords: string[];
}
const CORPUS = unsafeCast<CorpusExpectation>(json('corpus/expected.json'), 'corpus/expected.json shape');

describe('english-conversion-expand/AC-37: leespad-feiten reads the feiten calls of the English copy', () => {
  test('english-conversion-expand/AC-37: the copy of the corpus holds the English words and none of the Dutch ones (control of the copy)', () => {
    const text = Object.keys(CORPUS.files)
      .map((name) => read(`corpus/${name}`))
      .join('\n');
    const english = copyOf(text, 'english');
    for (const word of CORPUS.englishWords) expect(english, word).toContain(word);
    for (const word of CORPUS.dutchWords) expect(english, word).not.toContain(word);
    for (const word of CORPUS.dutchWords) expect(text, word).toContain(word);
  });

  test.each(Object.keys(CORPUS.files))(
    'english-conversion-expand/AC-37: feitenAanroepen reads %s alike in Dutch and in the copy',
    (name) => {
      const expected = CORPUS.files[name];
      const dutch = feitenAanroepen(read(`corpus/${name}`));
      expect(dutch).toStrictEqual(expected);
      expect(feitenAanroepen(copyOf(read(`corpus/${name}`), 'english'))).toStrictEqual(dutch);
    },
  );

  test.each(RUNS)(
    'english-conversion-expand/AC-37: scenarioFeiten gives the Dutch result in the run %s base and %s head',
    (...run) => {
      const files = Object.keys(CORPUS.files);
      const reader =
        (lang: Lang) =>
        (name: string): string | null =>
          files.includes(name) ? copyOf(read(`corpus/${name}`), lang) : null;
      const [base, head] = run;
      expect(scenarioFeiten(files, reader('dutch'))).toStrictEqual(CORPUS.scenario);
      expect(scenarioFeiten(files, reader(base)), runName(run)).toStrictEqual(CORPUS.scenario);
      expect(scenarioFeiten(files, reader(head)), runName(run)).toStrictEqual(CORPUS.scenario);
    },
  );
});

describe(
  'english-conversion-expand/AC-37: leespad compares base and head of the copy as Dutch against Dutch',
  { timeout: 180_000 },
  () => {
    interface Placement {
      scenarios: Record<string, { secties: string[]; alle: boolean }>;
      files: Record<string, string>;
    }
    const LEESPAD = unsafeCast<Placement>(json('leespad/expected.json'), 'leespad/expected.json shape');
    const REAL_PATHS = Object.entries(LEESPAD.files);

    /** A repository whose origin/main holds the corpus in the base language and whose working tree holds it in the head language. */
    function corpusRepo(base: Lang, head: Lang): string {
      const dir = tmp('expand-cli-leespad-');
      git(dir, 'init', '-q', '-b', 'main');
      write(dir, 'package.json', '{}\n');
      for (const [name, target] of REAL_PATHS) write(dir, target, copyOf(read(`leespad/${name}`), base));
      git(dir, 'add', '-A');
      git(dir, 'commit', '-q', '-m', 'base');
      git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
      for (const [name, target] of REAL_PATHS) write(dir, target, copyOf(read(`leespad/${name}`), head));
      return dir;
    }
    interface Feiten {
      bytes: number | null;
      secties: string[];
      alle: boolean;
    }
    /** The `feiten` part of every scenario, for the head (the working tree) and for the base (origin/main). */
    function feitenOf(dir: string): { head: Record<string, Feiten>; base: Record<string, Feiten> } {
      const result = node(script('scripts/kit/leespad.mjs'), ['--json'], { cwd: dir, timeout: 120_000 });
      expect(result.status, result.stderr).toBe(0);
      const data = unsafeCast<{
        scenarios: Record<string, { feiten: Feiten }>;
        basis: { scenarios?: Record<string, { feiten: Feiten }> };
      }>(JSON.parse(result.stdout), 'leespad --json shape');
      const pick = (scenarios: Record<string, { feiten: Feiten }> | undefined): Record<string, Feiten> =>
        Object.fromEntries(Object.entries(scenarios ?? {}).map(([name, { feiten }]) => [name, feiten]));
      return { head: pick(data.scenarios), base: pick(data.basis.scenarios) };
    }

    test('english-conversion-expand/AC-37: Dutch base and Dutch head read the feiten calls and measure them (control)', () => {
      const { head, base } = feitenOf(corpusRepo('dutch', 'dutch'));
      for (const [scenario, expected] of Object.entries(LEESPAD.scenarios)) {
        expect(head[scenario]?.secties, scenario).toStrictEqual(expected.secties);
        expect(head[scenario]?.alle, scenario).toBe(expected.alle);
        expect(typeof head[scenario]?.bytes, `${scenario} bytes`).toBe('number');
        expect(base[scenario], scenario).toStrictEqual(head[scenario]);
      }
    });

    test.each(RUNS.slice(1))(
      'english-conversion-expand/AC-37: the run %s base and %s head gives the result of Dutch against Dutch',
      (...run) => {
        const control = feitenOf(corpusRepo('dutch', 'dutch'));
        const result = feitenOf(corpusRepo(...run));
        expect(result.head, `${runName(run)}: head`).toStrictEqual(control.head);
        expect(result.base, `${runName(run)}: base`).toStrictEqual(control.base);
      },
    );
  },
);

// --- AC-19 and AC-35: template-release.mjs --datum -----------------------------------------------------------------------------

describe('english-conversion-expand/AC-19: template-release.mjs --datum', () => {
  const [dateDutch, dateEnglish] = pair('templateReleaseFlags', 0);
  const VERSION = '1.2.3';
  /** Arguments only: the cwd is an empty temporary directory, so a run that got past the arguments stops at "not a template" and writes nothing. */
  const release = (args: string[]): Out =>
    node(script('scripts/kit/template-release.mjs'), args, { cwd: tmp('expand-cli-release-'), timeout: 30_000 });

  test('english-conversion-expand/AC-19: --datum and --date give the same result (a bad date is refused alike)', () => {
    const control = release([VERSION, dateDutch, 'nonsense']);
    expect(control.status).toBe(1);
    expect(control.stderr).toContain('"nonsense"');
    expect(release([VERSION, dateEnglish, 'nonsense'])).toStrictEqual(control);
  });

  test('english-conversion-expand/AC-19: --datum and --date with a valid date get past the argument check alike', () => {
    const control = release([VERSION, dateDutch, '2026-01-02']);
    expect(control.stderr).not.toContain('onbekend argument');
    expect(control.stderr).not.toContain('heeft niet de vorm');
    expect(release([VERSION, dateEnglish, '2026-01-02'])).toStrictEqual(control);
  });

  test('english-conversion-expand/AC-35: --datum and --date together is a usage error', () => {
    const result = release([VERSION, dateDutch, '2026-01-02', dateEnglish, '2026-01-02']);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(bothGiven('template-release.mjs', dateDutch, dateEnglish));
  });

  test('english-conversion-expand/AC-19: an unknown flag is refused as before in both forms', () => {
    const result = release([VERSION, '--unknown-flag', '2026-01-02']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('onbekend argument "--unknown-flag"');
    expect(result.stderr).not.toContain('both given');
  });
});

// --- AC-19 and AC-35: kooi.mjs --werkmap, --streng and --proef ------------------------------------------------------------------

describe('english-conversion-expand/AC-19: kooi.mjs --werkmap, --streng and --proef (arguments only, no cage runs)', () => {
  const [workDutch, workEnglish] = pair('sandboxCageFlags', 0);
  const [strictDutch, strictEnglish] = pair('sandboxCageFlags', 1);
  const [trialDutch, trialEnglish] = pair('sandboxCageFlags', 2);
  // The repository root is no valid work directory: the call stops at the work-directory check, before any cage is built.
  const cage = (args: string[]): Out => node(script('scripts/kit/kooi.mjs'), args, { timeout: 30_000 });

  test('english-conversion-expand/AC-19: --werkmap and --worktree get past the usage check alike (refused at the work directory)', () => {
    const control = cage([workDutch, ROOT, '--', 'true']);
    expect(control.status).toBe(1);
    expect(control.stderr).toContain('kooi: werkmap');
    expect(cage([workEnglish, ROOT, '--', 'true'])).toStrictEqual(control);
  });

  test('english-conversion-expand/AC-19: --streng and --strict get past the usage check alike', () => {
    const control = cage([strictDutch, workDutch, ROOT, '--', 'true']);
    expect(control.status).toBe(1);
    expect(control.stderr).toContain('kooi: werkmap');
    expect(cage([strictEnglish, workEnglish, ROOT, '--', 'true'])).toStrictEqual(control);
  });

  test('english-conversion-expand/AC-35: --werkmap and --worktree together is a usage error', () => {
    const result = cage([workDutch, ROOT, workEnglish, ROOT, '--', 'true']);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(bothGiven('kooi.mjs', workDutch, workEnglish));
  });

  test('english-conversion-expand/AC-35: --streng and --strict together is a usage error', () => {
    const result = cage([strictDutch, strictEnglish, workDutch, ROOT, '--', 'true']);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(bothGiven('kooi.mjs', strictDutch, strictEnglish));
  });

  test('english-conversion-expand/AC-35: --proef and --trial together is a usage error (no proof is run)', () => {
    const result = cage([trialEnglish, trialDutch]);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(bothGiven('kooi.mjs', trialDutch, trialEnglish));
  });

  test('english-conversion-expand/AC-19: an unknown flag keeps the usage error (exit 2)', () => {
    const result = cage(['--unknown-flag']);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('gebruik: node scripts/kit/kooi.mjs');
  });

  // kooi refuses a repeated flag, so it refuses both names as well (D23); the Dutch repeat is the control. The two `--proef`
  // tests below would start the proof on a reader that accepts the extra argument, so they assert the refusal and no proof.
  test('english-conversion-expand/AC-19: --streng twice is refused with exit 2 (control for --streng and --strict, D23)', () => {
    const result = cage([strictDutch, strictDutch, workDutch, ROOT, '--', 'true']);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('gebruik: node scripts/kit/kooi.mjs');
  });

  test('english-conversion-expand/AC-19: --proef twice is refused with the usage line and exit 2, no proof runs (control for --proef and --trial, D23)', () => {
    const result = cage([trialDutch, trialDutch]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('gebruik: node scripts/kit/kooi.mjs --proef | ');
    expect(result.stdout).not.toContain('de proef schermt af');
  });

  test('english-conversion-expand/AC-19: --proef stands alone, anything after it is refused with exit 2 before the proof', () => {
    const result = cage([trialDutch, '--unknown-flag']);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('gebruik: node scripts/kit/kooi.mjs --proef | ');
    expect(result.stdout).not.toContain('de proef schermt af');
  });

  // `--proef` runs the bubblewrap self-test, so the English name is pinned in the source instead of run (as for --bewaar).
  test('english-conversion-expand/AC-19: kooi.mjs reads --proef and --trial through the shared table', () => {
    const source = readFileSync(script('scripts/kit/kooi.mjs'), 'utf8');
    expect(source).toContain('dutchFlags');
    expect(source).toContain('sandboxCageFlags');
  });
});
