import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { WORDS } from '../../rails/hooks/lib/bilingual.mjs';
import {
  BESLUIT,
  PADEN_NAAST_OUD,
  SCHRIJVEN,
  afgeleid,
  padNiveau,
  padenVan,
  rijFouten,
  samengevoegd,
} from '../../rails/hooks/lib/padtabel.mjs';
import { rolhekContext } from '../../rails/hooks/lib/rolhek-context.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { trustedMerge } from '../../rails/hooks/lib/runner-authority.mjs';
import { planAppInit } from '../../scripts/kit/app-init.mjs';
import { migratieOordeel } from '../../scripts/kit/check-migrations.mjs';
import { isTemplateRepo } from '../../scripts/kit/check-core.mjs';
import { driftVanRepo } from '../../scripts/kit/check-docs-drift.mjs';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';
import { codeownersTekst, eersteGoedkeurder } from '../../scripts/kit/codeowners.mjs';
import { onderhoudRepo } from '../../scripts/kit/leerpunt-check.mjs';
import { beschermdPad, mergeDoor } from '../../scripts/kit/merge-door.mjs';
import { schaduwOverzicht, schaduwTekst } from '../../scripts/kit/meting-schaduw.mjs';
import { leesModus, padRedenen } from '../../scripts/kit/pr-merge.mjs';
import { werkmapNegeer } from '../../scripts/kit/pr-verify.mjs';
import { brengUit, inTemplate, isTemplate } from '../../scripts/kit/template-release.mjs';
import { templateStand } from '../../scripts/kit/template-status.mjs';
import { envWith } from '../support/env-pairs.ts'; // GEWIJZIGD (english-conversion-expand/AC-44)
import { git, laad, maakRepo, ruimOp } from './schaduw-kit';

// Spec english-conversion-expand, deel F (config keys and values): AC-16 the readers of .claude/gates.json accept the English
// names, AC-17 both names of one key in one file or row is an error, AC-18 the shadow register in the three runs of
// "Double run" and the inlined pairs of padtabel.mjs, AC-40 the two readers of the shadow register outside the ratchet
// (meting-schaduw.mjs and the release refusal of template-release.mjs). The Dutch and English test data lives in the
// fixture files of test/scripts/fixtures/english-conversion/expand/deel-f/; the English side is derived from the real Dutch
// .claude/gates.json with keymap.json, so this file holds no second copy of the word list.
//
// API ASSUMED HERE (all existing exports, they must accept the English names; nothing new is imported):
//   loadConfig(text, appText) and decide(payload, ctx)            rails/hooks/lib/rolhek.mjs
//   afgeleid, padNiveau, padenVan, samengevoegd, rijFouten        rails/hooks/lib/padtabel.mjs
//   rolhekContext(root, cwd).config                               rails/hooks/lib/rolhek-context.mjs (also the source of werkstraat testpaden)
//   trustedMerge(root, { sha, read })                             rails/hooks/lib/runner-authority.mjs
//   isTemplate(root), inTemplate(root), brengUit(root, argv)      scripts/kit/template-release.mjs (brengUit runs weigerSchaduw)
//   isTemplateRepo, driftVanRepo, docsViolations, onderhoudRepo, beschermdPad, mergeDoor, leesModus, padRedenen, werkmapNegeer,
//   codeownersTekst, eersteGoedkeurder, planAppInit, templateStand, migratieOordeel  the check-* and pr-* modules of scripts/kit
//   registerViolations, termijnViolations (via laad())            scripts/kit/schaduw.mjs
//   schaduwOverzicht(dir, root, branch), schaduwTekst(rijen)      scripts/kit/meting-schaduw.mjs
// Readers that only go through the shared loader (loadConfig) are reached through it: recept-rolhek, werkstraat (its testpaden
// getter reads rolhekContext), zelfladend, the pr-resolve mode (leesModus). check-roadmap (reads the script's own
// .claude/gates.json), draai-proef and mapindeling (private guard, or the guard is passed in) cannot be fed a fixture file
// without a new seam; see the report of the tester.
const ROOT = path.resolve(import.meta.dirname, '../..');
const FIXTURES = path.join(ROOT, 'test/scripts/fixtures/english-conversion/expand/deel-f');
const fixture = (name: string): unknown => JSON.parse(readFileSync(path.join(FIXTURES, name), 'utf8'));

type Json = Record<string, unknown>;
interface KeyMap {
  keys: Record<string, string>;
  rowKeys: Record<string, string>;
  rowValues: Record<string, string>;
  mergeValues: Record<string, string>;
  actorValues: Record<string, string>;
  shadowKeys: Record<string, string>;
  shadowThresholdKeys: Record<string, string>;
  shadowValues: Record<string, string>;
}
interface DecisionCase {
  name: string;
  key?: string;
  agent?: string;
  tool: string;
  file?: string;
  command?: string;
  expect?: 'deny' | 'ask';
}
interface DocsCase {
  name: string;
  patch: Json;
  expect: string | null;
  wholeOnly?: boolean;
  /** The repository needs .claude/settings.json, or check-docs returns before the template-maintenance check. */
  withSettings?: boolean;
}
interface Cases {
  configPatch: Json;
  existing: string[];
  committed: string[];
  decisions: DecisionCase[];
  protected: DecisionCase[];
  protectPaths: string[];
  docs: DocsCase[];
  merge: string[];
  appRepository: string;
  templateRepository: string;
  approver: string;
  worktreeIgnore: string[];
}
interface ShadowCase {
  name: string;
  base: Json | null;
  head: Json;
  violation: boolean;
}
interface Shadow {
  row: Json;
  cases: ShadowCase[];
}

const KEYMAP = unsafeCast<KeyMap>(fixture('keymap.json'), 'keymap.json has the shape of KeyMap');
const CASES = unsafeCast<Cases>(fixture('cases.json'), 'cases.json has the shape of Cases');
const SHADOW = unsafeCast<Shadow>(fixture('shadow.json'), 'shadow.json has the shape of Shadow');
const DUTCH_REAL = unsafeCast<Json>(
  JSON.parse(readFileSync(path.join(ROOT, '.claude/gates.json'), 'utf8')),
  'the committed gates.json is an object',
);
const DUTCH: Json = { ...DUTCH_REAL, ...CASES.configPatch };

// --- the English side, derived from the Dutch file ----------------------------------------------------------------------

type Rows = 'none' | 'keys' | 'values' | 'all';
interface Spelling {
  /** The Dutch top-level keys that get their English name, or all of them. */
  keys?: readonly string[] | 'all';
  /** Whether the rows of the path table get English column names and/or values. */
  rows?: Rows;
}
const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function englishRow(row: unknown, rows: Rows): unknown {
  if (!isObject(row)) return row;
  const renameKeys = rows === 'keys' || rows === 'all';
  const renameValues = rows === 'values' || rows === 'all';
  return Object.fromEntries(
    Object.entries(row).map(([key, value]) => [
      renameKeys ? (KEYMAP.rowKeys[key] ?? key) : key,
      renameValues && typeof value === 'string' ? (KEYMAP.rowValues[value] ?? value) : value,
    ]),
  );
}

/** The gates file with the English names of the selected keys, values and row columns; everything else stays as it was. */
function english(gates: Json, { keys = 'all', rows = keys === 'all' ? 'all' : 'none' }: Spelling = {}): Json {
  const selected = (name: string): boolean => keys === 'all' || keys.includes(name);
  return Object.fromEntries(
    Object.entries(gates).map(([name, value]) => {
      const table = name === 'paden' && isObject(value) && rows !== 'none';
      const content = table
        ? Object.fromEntries(Object.entries(value).map(([glob, row]) => [glob, englishRow(row, rows)]))
        : value;
      const mergeMode =
        name === 'merge' && typeof value === 'string' && (rows === 'values' || rows === 'all')
          ? (KEYMAP.mergeValues[value] ?? value)
          : content;
      return [selected(name) ? (KEYMAP.keys[name] ?? name) : name, mergeMode];
    }),
  );
}
const text = (gates: Json): string => JSON.stringify(gates, null, 2);

/** The outcome of a reader as a value, so a reader that throws on the English input fails an assertion, not the run. */
type Outcome<T> = { value: T } | { error: string };
function settle<T>(run: () => T): Outcome<T> {
  try {
    return { value: run() };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

const dirs: string[] = [];
afterEach(() => {
  ruimOp();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function folder(files: Record<string, string>): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'expand-config-'));
  dirs.push(dir);
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), content);
  }
  return dir;
}

/** A git repo with a base commit that origin/main points at and a second commit on top. */
function repoWith(base: Record<string, string>, head: Record<string, string>): string {
  const dir = folder(base);
  git(dir, undefined, 'init', '-q', '-b', 'main');
  git(dir, undefined, 'add', '-A');
  git(dir, undefined, 'commit', '-qm', 'base');
  git(dir, undefined, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  for (const [file, content] of Object.entries(head)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), content);
  }
  git(dir, undefined, 'add', '-A');
  git(dir, undefined, 'commit', '-q', '--allow-empty', '-m', 'head');
  return dir;
}

// --- AC-16: the word table holds the pairs ------------------------------------------------------------------------------

type Pair = readonly [string, string];
function tablePair(kind: string, dutch: string): Pair | undefined {
  return Object.values(WORDS)
    .filter((concept) => concept.kind === kind)
    .flatMap((concept) => concept.pairs)
    .find(([word]) => word === dutch);
}

describe('english-conversion-expand/AC-16: the shared word table holds the gates pairs', () => {
  const keyPairs: Pair[] = [...Object.entries(KEYMAP.keys), ...Object.entries(KEYMAP.rowKeys)];
  test.each(keyPairs)('english-conversion-expand/AC-16: the table pairs the key %s with %s', (dutch, englishWord) => {
    expect(tablePair('config-key', dutch)).toStrictEqual([dutch, englishWord]);
  });

  const valuePairs: Pair[] = [
    ...Object.entries(KEYMAP.rowValues),
    ...Object.entries(KEYMAP.mergeValues),
    ...Object.entries(KEYMAP.actorValues),
  ];
  test.each(valuePairs)(
    'english-conversion-expand/AC-16: the table pairs the value %s with %s',
    (dutch, englishWord) => {
      expect(tablePair('config-value', dutch)).toStrictEqual([dutch, englishWord]);
    },
  );
});

describe('english-conversion-expand/AC-18: the shared word table holds the shadow register pairs', () => {
  const keyPairs: Pair[] = [...Object.entries(KEYMAP.shadowKeys), ...Object.entries(KEYMAP.shadowThresholdKeys)];
  test.each(keyPairs)('english-conversion-expand/AC-18: the table pairs the key %s with %s', (dutch, englishWord) => {
    expect(tablePair('config-key', dutch)).toStrictEqual([dutch, englishWord]);
  });

  test.each(Object.entries(KEYMAP.shadowValues))(
    'english-conversion-expand/AC-18: the table pairs the value %s with %s',
    (dutch, englishWord) => {
      expect(tablePair('config-value', dutch)).toStrictEqual([dutch, englishWord]);
    },
  );
});

// --- AC-16: the config load of the role gate ----------------------------------------------------------------------------

describe('english-conversion-expand/AC-16: loadConfig reads the English names', () => {
  const dutch = settle(() => loadConfig(text(DUTCH)));

  test('english-conversion-expand/AC-16: the Dutch control loads', () => {
    expect(dutch).toHaveProperty('value');
  });

  // The keys loadConfig reads; the other keys have their own readers below.
  const LOADED = [
    'paden',
    'onderhoud',
    'testpaden',
    'gegenereerd',
    'migraties',
    'mcpLezen',
    'schrijfrecht',
    'zelfladend',
  ];
  test.each(LOADED)('english-conversion-expand/AC-16: only the key %s in English gives the Dutch config', (key) => {
    const rows = key === 'paden' ? 'keys' : 'none';
    expect(settle(() => loadConfig(text(english(DUTCH, { keys: [key], rows }))))).toStrictEqual(dutch);
  });

  test.each(['keys', 'values'] as const)(
    'english-conversion-expand/AC-16: the English path-table %s alone give the Dutch config',
    (rows) => {
      expect(settle(() => loadConfig(text(english(DUTCH, { keys: [], rows }))))).toStrictEqual(dutch);
    },
  );

  test('english-conversion-expand/AC-16: every key and value in English gives the Dutch config', () => {
    expect(settle(() => loadConfig(text(english(DUTCH))))).toStrictEqual(dutch);
  });

  test('english-conversion-expand/AC-16: the English app file gives the same merged table as the Dutch one', () => {
    const app = { $comment: 'app rows', paden: { 'app/**': { schrijven: 'gate', besluit: 'eigenaar' } } };
    const dutchApp = settle(() => loadConfig(text(DUTCH), JSON.stringify(app)));
    expect(dutchApp).toHaveProperty('value');
    expect(settle(() => loadConfig(text(english(DUTCH)), JSON.stringify(english(app))))).toStrictEqual(dutchApp);
  });
});

// --- AC-16: the path table -----------------------------------------------------------------------------------------------

describe('english-conversion-expand/AC-16: padtabel reads the English path table', () => {
  const dutchLists = settle(() => afgeleid(DUTCH));
  const englishGates = english(DUTCH);

  test('english-conversion-expand/AC-16: the derived lists equal the Dutch ones', () => {
    expect(settle(() => afgeleid(englishGates))).toStrictEqual(dutchLists);
  });

  test.each(CASES.protectPaths)('english-conversion-expand/AC-16: the level of %s equals the Dutch level', (file) => {
    const dutch = settle(() => padNiveau(file, DUTCH));
    expect(dutch).toHaveProperty('value');
    expect(settle(() => padNiveau(file, englishGates))).toStrictEqual(dutch);
  });

  test('english-conversion-expand/AC-16: padenVan finds the table under its English name', () => {
    expect(settle(() => Object.keys(padenVan(englishGates) ?? {}))).toStrictEqual(
      settle(() => Object.keys(padenVan(DUTCH) ?? {})),
    );
  });

  test('english-conversion-expand/AC-16: an English app file merges as the Dutch one does', () => {
    const app = {
      paden: {
        'app/**': { schrijven: 'voorReview', besluit: 'besluit-pr' },
        'src/core/**': { schrijven: 'altijdVragen' },
      },
    };
    const dutch = settle(() => afgeleid(samengevoegd(DUTCH, app)));
    expect(dutch).toHaveProperty('value');
    expect(settle(() => afgeleid(samengevoegd(englishGates, english(app))))).toStrictEqual(dutch);
    expect(settle(() => afgeleid(samengevoegd(DUTCH, english(app))))).toStrictEqual(dutch);
  });

  test.each([
    ['write', { write: 'gate' }, { schrijven: 'gate' }],
    ['decision', { decision: 'agent' }, { besluit: 'agent' }],
    ['beforeReview', { write: 'beforeReview' }, { schrijven: 'voorReview' }],
    ['alwaysAsk', { write: 'alwaysAsk' }, { schrijven: 'altijdVragen' }],
    ['owner', { decision: 'owner' }, { besluit: 'eigenaar' }],
    ['decision-pr', { decision: 'decision-pr' }, { besluit: 'besluit-pr' }],
  ])(
    'english-conversion-expand/AC-16: a row with %s has no errors, as the Dutch row has none',
    (_name, row, dutchRow) => {
      expect(rijFouten(dutchRow)).toStrictEqual([]);
      expect(rijFouten(row)).toStrictEqual([]);
    },
  );

  // Randgevallen "vrij as a written value": vrij is the default write level and never written in a row; `free` is refused
  // the same way, with the raw word it read (an English input that a reader refuses gets the same message as the Dutch input).
  test.each([
    ['free', { write: 'free' }, 'free'],
    ['vrij under the English key', { write: 'vrij' }, 'vrij'],
  ])('english-conversion-expand/AC-16: a row with write value %s is an unknown value', (_name, row, raw) => {
    expect(rijFouten({ schrijven: raw }), 'the Dutch control').toStrictEqual([`unknown value ${raw}`]);
    expect(settle(() => rijFouten(row))).toStrictEqual({ value: [`unknown value ${raw}`] });
    expect(rijFouten({ schrijven: 'free' })).toStrictEqual(['unknown value free']);
  });

  // The old list keys stay refused by check-docs; alwaysAsk and beforeReview are values only (no English list key exists).
  test('english-conversion-expand/AC-16: check-docs still refuses the old list key voorReview beside the English path table', async () => {
    const gates = { ...english(DUTCH), voorReview: ['docs/x.md'] };
    const violations = await docsViolations(maakRepo({ gates: text(gates), register: [] }));
    expect(violations.map((violation) => violation.message)).toContain(PADEN_NAAST_OUD);
  });
});

// --- AC-18: the inlined pairs of padtabel.mjs equal the table --------------------------------------------------------------

/** The English word of a Dutch config word, from the table; a word equal in both languages has no pair and stays. */
function tableWord(dutch: string): string {
  const pair = tablePair('config-key', dutch) ?? tablePair('config-value', dutch);
  // gate and agent are equal in both languages and have no pair; every other word must be in the table.
  expect(pair !== undefined || dutch === 'gate' || dutch === 'agent', `the table pairs ${dutch}`).toBe(true);
  return pair?.[1] ?? dutch;
}

describe('english-conversion-expand/AC-18: the inlined pairs of padtabel.mjs equal the table', () => {
  const rowWith = (key: string, value: string): Json => ({
    [tableWord('paden')]: { 'a/**': { [tableWord(key)]: value } },
  });
  const dutchRow = (key: string, value: string): Json => ({ paden: { 'a/**': { [key]: value } } });

  test.each(SCHRIJVEN.filter((value) => value !== 'vrij'))(
    'english-conversion-expand/AC-18: padtabel reads the table spelling of the write value %s',
    (value) => {
      const dutch = settle(() => padNiveau('a/x.ts', dutchRow('schrijven', value)));
      expect(dutch).toHaveProperty('value');
      expect(settle(() => padNiveau('a/x.ts', rowWith('schrijven', tableWord(value))))).toStrictEqual(dutch);
    },
  );

  test.each(BESLUIT)(
    'english-conversion-expand/AC-18: padtabel reads the table spelling of the decision value %s',
    (value) => {
      const dutch = settle(() => padNiveau('a/x.ts', dutchRow('besluit', value)));
      expect(dutch).toHaveProperty('value');
      expect(settle(() => padNiveau('a/x.ts', rowWith('besluit', tableWord(value))))).toStrictEqual(dutch);
    },
  );

  test.each([
    ['config-key', ['paden', 'schrijven', 'besluit']],
    ['config-value', ['voorReview', 'altijdVragen', 'eigenaar', 'besluit-pr']],
  ] as const)('english-conversion-expand/AC-18: the table pairs the %s words padtabel reads', (kind, words) => {
    for (const word of words) expect(tablePair(kind, word), `the table pairs ${word}`).toBeDefined();
  });

  test('english-conversion-expand/AC-18: padtabel reads no English word that the table does not pair', () => {
    expect(rijFouten({ write: 'gate' }), 'the paired English row is read').toStrictEqual([]);
    for (const [name, row] of [
      ['an unpaired key', { schrijf: 'gate' }],
      ['an unpaired value', { write: 'review-first' }],
    ] as const)
      expect(
        settle(() => rijFouten(row)),
        name,
      ).not.toStrictEqual({ value: [] });
  });
});

// --- AC-16: decisions of the role gate -------------------------------------------------------------------------------

const ROLE_ROOT = '/repo';
type Config = ReturnType<typeof loadConfig>;

function decision(config: Config, testCase: DecisionCase) {
  const agent = testCase.agent === undefined ? {} : { agent_type: testCase.agent };
  const input =
    testCase.tool === 'Bash'
      ? { command: testCase.command }
      : testCase.file === undefined
        ? {}
        : { file_path: `${ROLE_ROOT}/${testCase.file}`, content: 'x' };
  return decide(
    { tool_name: testCase.tool, tool_input: input, ...agent },
    {
      root: ROLE_ROOT,
      cwd: ROLE_ROOT,
      config,
      read: (rel: string) => (CASES.existing.includes(rel) ? 'x' : null),
      committed: (rel: string) => CASES.committed.includes(rel),
      isDir: () => false,
      branch: 'feat/x',
    },
  );
}

describe('english-conversion-expand/AC-16: the role gate decides as for the Dutch file', () => {
  test.each(CASES.decisions)('english-conversion-expand/AC-16: $name', (testCase) => {
    const dutch = settle(() => decision(loadConfig(text(DUTCH)), testCase));
    expect(dutch).toHaveProperty('value');
    expect(settle(() => decision(loadConfig(text(english(DUTCH))), testCase))).toStrictEqual(dutch);
  });

  test.each(CASES.protected)('english-conversion-expand/AC-16: $name', (testCase) => {
    const key = testCase.key ?? '';
    const control = decision(loadConfig(text(DUTCH)), testCase);
    expect(testCase.expect === 'ask' ? control.ask : control.deny, 'the Dutch control protects').not.toStrictEqual([]);

    const rows = key === 'paden' ? 'all' : 'none';
    const gates = text(english(DUTCH, { keys: [key], rows }));
    const found = settle(() => {
      const result = decision(loadConfig(gates), testCase);
      return testCase.expect === 'ask' ? result.ask : result.deny;
    });
    expect(found).toStrictEqual({ value: testCase.expect === 'ask' ? control.ask : control.deny });
  });
});

// --- AC-16: the template guard of every template-only channel ----------------------------------------------------------

describe('english-conversion-expand/AC-16: an English-only maintenance key keeps every template-only channel active', () => {
  const dutchGates = text(DUTCH);
  const englishOnly = text(english(DUTCH, { keys: ['onderhoud'], rows: 'none' }));
  const app = text(Object.fromEntries(Object.entries(DUTCH).filter(([name]) => name !== 'onderhoud')));

  test('english-conversion-expand/AC-16: isTemplate and inTemplate say template for the Dutch and the English key, app for none', () => {
    for (const [gates, expected] of [
      [dutchGates, true],
      [englishOnly, true],
      [app, false],
    ] as const) {
      const root = folder({ '.claude/gates.json': gates });
      expect(settle(() => isTemplate(root))).toStrictEqual({ value: expected });
      expect(settle(() => inTemplate(root))).toStrictEqual({ value: expected });
    }
  });

  test('english-conversion-expand/AC-16: check-core takes the English key as the template itself', () => {
    expect(isTemplateRepo(dutchGates, CASES.templateRepository)).toBe(true);
    expect(isTemplateRepo(englishOnly, CASES.templateRepository)).toBe(true);
    expect(isTemplateRepo(app, CASES.templateRepository)).toBe(false);
  });

  test('english-conversion-expand/AC-16: the lesson check reads the maintenance repository', () => {
    expect(onderhoudRepo(dutchGates)).toBe(CASES.templateRepository);
    expect(onderhoudRepo(englishOnly)).toBe(CASES.templateRepository);
  });

  test('english-conversion-expand/AC-16: docs-drift warns about a missing changelog fragment in the English-only template', () => {
    const changed = { 'package.json': '{"scripts":{"a":"b"}}\n' };
    const warning = (gates: string) =>
      settle(() => driftVanRepo(repoWith({ '.claude/gates.json': gates, 'package.json': '{}\n' }, changed)));
    const control = warning(dutchGates);
    expect('value' in control ? control.value : null, 'the Dutch template warns').toContain(
      'docs/template-changelog.d/',
    );
    expect(warning(englishOnly)).toStrictEqual(control);
  });

  test('english-conversion-expand/AC-16: template:status reports the template form for the English-only key', () => {
    const files = { 'src/core/shared/template-version.ts': "export const TEMPLATE_VERSION = '1.2.3';\n" };
    const stand = (gates: string) => settle(() => templateStand(folder({ ...files, '.claude/gates.json': gates })));
    const control = stand(dutchGates);
    expect(control).toHaveProperty('value');
    expect(stand(englishOnly)).toStrictEqual(control);
    expect(stand(app), 'an app reads differently from the template').not.toStrictEqual(control);
  });

  test('english-conversion-expand/AC-16: the shadow register is checked in the English-only template and skipped in an app', async () => {
    const { registerViolations } = await laad();
    const broken = 'not a register';
    const violations = async (gates: string) =>
      (await registerViolations(maakRepo({ gates, register: broken }))).map((violation) => violation.key);
    const control = await violations(dutchGates);
    expect(control, 'the Dutch template reports the broken register').not.toStrictEqual([]);
    expect(await violations(englishOnly)).toStrictEqual(control);
  });
});

// --- AC-16: the other readers of the keys ---------------------------------------------------------------------------------

describe('english-conversion-expand/AC-16: the script readers give the Dutch result for the English file', () => {
  const englishGates = english(DUTCH);

  test.each(CASES.merge)('english-conversion-expand/AC-16: merge-door protects %s as for the Dutch table', (file) => {
    for (const repository of [CASES.templateRepository, CASES.appRepository]) {
      const dutch = settle(() => beschermdPad(file, DUTCH, repository));
      expect(dutch).toHaveProperty('value');
      expect(
        settle(() => beschermdPad(file, englishGates, repository)),
        repository,
      ).toStrictEqual(dutch);
    }
  });

  test('english-conversion-expand/AC-16: codeowners derives the first approver and the CODEOWNERS text', () => {
    expect(eersteGoedkeurder(DUTCH)).toBe(CASES.approver);
    expect(eersteGoedkeurder(englishGates)).toBe(CASES.approver);
    const dutch = settle(() => codeownersTekst(DUTCH, CASES.approver));
    expect(dutch).toHaveProperty('value');
    expect(settle(() => codeownersTekst(englishGates, CASES.approver))).toStrictEqual(dutch);
  });

  test('english-conversion-expand/AC-16: pr:verify reads the worktree-ignore list from the base', () => {
    const list = (gates: Json) =>
      settle(() => werkmapNegeer(repoWith({ '.claude/gates.json': text(gates) }, {}), 'HEAD'));
    const dutch = list({ ...DUTCH, werkmapNegeer: CASES.worktreeIgnore });
    expect(dutch).toStrictEqual({ value: CASES.worktreeIgnore });
    expect(list(english({ ...DUTCH, werkmapNegeer: CASES.worktreeIgnore }))).toStrictEqual(dutch);
  });

  test('english-conversion-expand/AC-16: the review package leaves a generated file of the English list out of the diff', () => {
    const generated = 'src/gen.ts';
    const pakket = (gates: Json) => {
      const dir = repoWith({ '.claude/gates.json': text(gates), [generated]: 'export const a = 1;\n' }, {});
      git(dir, undefined, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
      writeFileSync(path.join(dir, generated), 'export const a = 2;\n');
      git(dir, undefined, 'add', '-A');
      git(dir, undefined, 'commit', '-qm', 'change');
      const run = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kit/reviewpakket.mjs')], {
        cwd: dir,
        encoding: 'utf8',
        env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null' },
      });
      return run.status === 0 ? readFileSync(path.join(dir, run.stdout.trim()), 'utf8') : `exit ${String(run.status)}`;
    };
    const dutch = pakket({ ...DUTCH, gegenereerd: [generated] });
    expect(dutch).toContain(`Weggelaten (gegenereerd, staat in Stat): ${generated}`);
    expect(pakket(english({ ...DUTCH, gegenereerd: [generated] }))).toContain(
      `Weggelaten (gegenereerd, staat in Stat): ${generated}`,
    );
  });

  test('english-conversion-expand/AC-16: app:init removes the maintenance line and sets the approvers of the English file', () => {
    const files = (gates: string): Record<string, string> => ({
      'package.json': '{\n  "name": "app-template",\n  "type": "module"\n}\n',
      'README.md': '# App-template\n\nFundering.\n\n## Nieuwe app starten\n\nSetup.\n\n## Lokaal draaien\n\nStart.\n',
      'CHANGELOG.md': '# Changelog\n\n## [Unreleased]\n\n- Template.\n\n## [0.1.0]\n\n- Basis.\n',
      'src/shared/app.ts': "export const APP_NAME = 'App-template';\n",
      'src/web/index.html': '<!doctype html><html lang="nl"><head><title>App-template</title></head></html>\n',
      '.github/CODEOWNERS': '/AGENTS.md @owner\n',
      '.claude/gates.json': gates,
    });
    const spell = (dutch: string, language: 'dutch' | 'english'): string =>
      language === 'dutch' ? dutch : (KEYMAP.keys[dutch] ?? dutch);
    const gatesText = (language: 'dutch' | 'english'): string =>
      [
        '{\n',
        `  "template": { "repository": "${CASES.appRepository}" },\n`,
        `  "${spell('paden', language)}": {},\n`,
        `  "${spell('onderhoud', language)}": { "repository": "${CASES.appRepository}" },\n`,
        `  "${spell('goedkeurders', language)}": ["${CASES.approver}"]\n`,
        '}\n',
      ].join('');
    interface Change {
      pad: string;
      inhoud: string;
    }
    const plan = (language: 'dutch' | 'english'): Outcome<Change[]> =>
      settle(() =>
        unsafeCast<Change[]>(
          planAppInit(folder(files(gatesText(language))), {
            slug: 'uren',
            name: 'Uren',
            sha: 'abc1234',
            owner: 'acme/beheer',
          }),
          'planAppInit returns a list of changes',
        ),
      );
    const changed = (outcome: Outcome<Change[]>, file: string): string =>
      'value' in outcome ? (outcome.value.find((change) => change.pad === file)?.inhoud ?? '') : '';
    const dutch = plan('dutch');
    const found = plan('english');
    expect(dutch).toHaveProperty('value');
    expect(found).toHaveProperty('value');
    const after = unsafeCast<Json>(
      JSON.parse(changed(found, '.claude/gates.json') || '{}'),
      'the changed gates file is an object',
    );
    expect(Object.keys(after)).not.toContain(spell('onderhoud', 'english'));
    expect(after[spell('goedkeurders', 'english')]).toStrictEqual(['acme/beheer']);
    expect(changed(found, '.github/CODEOWNERS')).toBe(changed(dutch, '.github/CODEOWNERS'));
  });
});

// --- AC-16: check-docs ---------------------------------------------------------------------------------------------------

describe('english-conversion-expand/AC-16: check-docs reads the English file as the Dutch one', () => {
  const keys = async (gates: Json, withSettings = false) =>
    (
      await docsViolations(
        maakRepo({
          gates: text(gates),
          register: [],
          extraBestanden: withSettings ? { '.claude/settings.json': '{}\n' } : {},
        }),
      )
    )
      .map((violation) => violation.key)
      .sort();

  test.each(CASES.docs)('english-conversion-expand/AC-16: $name gives the same keys', async (testCase) => {
    const gates = { ...DUTCH, ...testCase.patch };
    const dutch = await keys(gates, testCase.withSettings === true);
    if (testCase.expect !== null)
      expect(
        dutch.some((key) => key.startsWith(testCase.expect ?? '')),
        `the Dutch control reports ${testCase.expect}`,
      ).toBe(true);
    expect(await keys(english(gates), testCase.withSettings === true)).toStrictEqual(dutch);
  });

  // Each case changes one key; with only that key in English the reader must still see the change.
  test.each(CASES.docs.filter((testCase) => Object.keys(testCase.patch).length > 0 && testCase.wholeOnly !== true))(
    'english-conversion-expand/AC-16: $name, with only the changed key in English, gives the same keys',
    async (testCase) => {
      const gates = { ...DUTCH, ...testCase.patch };
      const dutch = await keys(gates);
      if (testCase.expect !== null)
        expect(
          dutch.some((key) => key.startsWith(testCase.expect ?? '')),
          `the Dutch control reports ${testCase.expect}`,
        ).toBe(true);
      expect(await keys(english(gates, { keys: Object.keys(testCase.patch), rows: 'none' }))).toStrictEqual(dutch);
    },
  );
});

// --- AC-16: the readers that are reached through the shared loader or take the table ----------------------------------

function headSha(dir: string): string {
  return spawnSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).stdout.trim();
}

describe('english-conversion-expand/AC-16: the remaining readers give the Dutch result for the English file', () => {
  const englishGates = english(DUTCH);

  test.each(['niet-kritiek'])(
    'english-conversion-expand/AC-16: merge-door names who merges as for the Dutch table with merge mode %s',
    (mode) => {
      for (const file of CASES.merge) {
        const dutch = settle(() => mergeDoor(file, { ...DUTCH, merge: mode }));
        expect(dutch, file).toHaveProperty('value');
        expect(
          settle(() => mergeDoor(file, english({ ...DUTCH, merge: mode }))),
          file,
        ).toStrictEqual(dutch);
      }
    },
  );

  test('english-conversion-expand/AC-16: pr:merge and pr:resolve read the merge mode owner and non-critical', () => {
    expect(leesModus({ merge: KEYMAP.mergeValues['niet-kritiek'] })).toBe(leesModus({ merge: 'niet-kritiek' }));
    expect(leesModus({ merge: KEYMAP.mergeValues['eigenaar'] })).toBe(leesModus({ merge: 'eigenaar' }));
    expect(leesModus({ merge: 'non-critical' }), 'the modes differ').not.toBe(leesModus({ merge: 'owner' }));
  });

  test.each([CASES.templateRepository, CASES.appRepository])(
    'english-conversion-expand/AC-16: the pr:merge path check on %s gives the Dutch reasons',
    (repo) => {
      const api =
        (files: readonly string[]) =>
        (endpoint: string): unknown => {
          if (endpoint.includes('gates.app.json')) throw new Error('HTTP 404');
          if (endpoint.includes('/files')) return files.map((filename) => ({ filename }));
          throw new Error(`unexpected endpoint ${endpoint}`);
        };
      const reasons = (gates: Json) =>
        settle(() => padRedenen(api(CASES.merge), { repo, nummer: 1, mainSha: 'a'.repeat(40), gates }));
      const dutch = reasons(DUTCH);
      expect(JSON.stringify(dutch), 'the Dutch control names a protected path').toContain('raakt een beschermd pad');
      expect(reasons(englishGates)).toStrictEqual(dutch);
    },
  );

  test('english-conversion-expand/AC-16: a merge without a prompt needs the mode non-critical, as the Dutch mode niet-kritiek', () => {
    const trust = (gates: Json) => {
      const root = repoWith({ '.claude/gates.json': text(gates) }, {});
      const basis = unsafeCast<Parameters<typeof trustedMerge>[1]>(
        { sha: headSha(root), read: () => text(gates) },
        'a trusted base is a sha and a reader of the anchor files',
      );
      return settle(() => trustedMerge(root, basis));
    };
    expect(trust({ ...DUTCH, merge: 'niet-kritiek' }), 'the Dutch control trusts').toStrictEqual({ value: true });
    expect(trust(english({ ...DUTCH, merge: 'niet-kritiek' }))).toStrictEqual({ value: true });
    expect(trust(english({ ...DUTCH, merge: 'eigenaar' }))).toStrictEqual({ value: false });
  });

  test('english-conversion-expand/AC-16: rolhekContext loads the same config from the English files', () => {
    const app = { paden: { 'app/**': { schrijven: 'voorReview', besluit: 'besluit-pr' } } };
    const config = (gates: Json, appRows: Json) =>
      settle(() => {
        const root = repoWith({ '.claude/gates.json': text(gates), '.claude/gates.app.json': text(appRows) }, {});
        return rolhekContext(root, root).config;
      });
    const dutch = config(DUTCH, app);
    expect(dutch).toHaveProperty('value');
    expect(config(englishGates, english(app))).toStrictEqual(dutch);
  });

  test('english-conversion-expand/AC-16: werkstraat takes the test paths of the anchor from the English file', () => {
    const testPaths = (gates: Json) =>
      settle(() => {
        const root = repoWith({ '.claude/gates.json': text(gates) }, {});
        return rolhekContext(root, root).config.testpaden;
      });
    expect(testPaths(DUTCH)).toStrictEqual({ value: DUTCH['testpaden'] });
    expect(testPaths(englishGates)).toStrictEqual({ value: DUTCH['testpaden'] });
  });

  test('english-conversion-expand/AC-16: check:migrations treats the English maintenance key as the template', () => {
    // A migration added with a version older than the newest one is red in the template; an app may import it from the template.
    const files = { 'db/migrations/20260102000000_a.sql': 'select 1;\n' };
    const added = { 'db/migrations/20260101000000_b.sql': 'select 2;\n' };
    const errors = (gates: string) =>
      settle(() =>
        migratieOordeel(
          repoWith({ ...files, '.claude/gates.json': gates }, added),
          'refs/remotes/origin/main',
          'refs/remotes/template/main',
        ),
      );
    const control = errors(text(DUTCH));
    expect(JSON.stringify(control), 'the Dutch template is red on the older version').toContain('niet later dan');
    expect(errors(text(english(DUTCH, { keys: ['onderhoud'], rows: 'none' })))).toStrictEqual(control);
  });

  test.each(['AGENTS.md', 'package.json', 'src/web/pagina.ts'])(
    'english-conversion-expand/AC-16: feiten pad %s prints the Dutch line for the English file',
    (file) => {
      const run = (gates: Json) => {
        const dir = folder({ '.claude/gates.json': text(gates) });
        const result = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kit/feiten.mjs'), 'pad', file], {
          cwd: dir,
          encoding: 'utf8',
        });
        return { status: result.status, stdout: result.stdout };
      };
      const dutch = run(DUTCH);
      expect(dutch.status).toBe(0);
      expect(dutch.stdout).toContain(`${file}: schrijven `);
      expect(run(englishGates)).toStrictEqual(dutch);
    },
  );
});

// --- AC-17: both names of one key ---------------------------------------------------------------------------------------

/** Every message a reader gives for a gates file: the violations of check-docs, or the error it threw. */
async function docsMessages(gates: Json): Promise<string[]> {
  try {
    return (await docsViolations(maakRepo({ gates: text(gates), register: [] }))).map((violation) => violation.message);
  } catch (error) {
    return [error instanceof Error ? error.message : String(error)];
  }
}

/** The message loadConfig throws for a gates file and an optional app file, or a marker when it does not throw. */
function loadMessage(gates: Json, app: Json | null = null): string {
  try {
    loadConfig(text(gates), app === null ? null : text(app));
    return 'loadConfig did not throw';
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

const both = (dutch: string, englishName: string): string => `key "${dutch}" and "${englishName}" both present`;
const READ_BY_LOADCONFIG = [
  'paden',
  'onderhoud',
  'testpaden',
  'gegenereerd',
  'migraties',
  'mcpLezen',
  'schrijfrecht',
  'zelfladend',
];

describe('english-conversion-expand/AC-17: both names of one key is an error naming both', () => {
  test.each(READ_BY_LOADCONFIG)(
    'english-conversion-expand/AC-17: loadConfig refuses the gates key %s beside its English name',
    (dutch) => {
      const englishName = KEYMAP.keys[dutch] ?? dutch;
      const message = loadMessage({ ...DUTCH, [englishName]: DUTCH[dutch] });
      expect(message).toBe(`.claude/gates.json: ${both(dutch, englishName)}`);
    },
  );

  test.each(Object.entries(KEYMAP.keys))(
    'english-conversion-expand/AC-17: check-docs reports the gates key %s beside %s',
    async (dutch, englishName) => {
      const messages = await docsMessages({ ...DUTCH, [englishName]: DUTCH[dutch] });
      expect(messages.some((message) => message.includes(`.claude/gates.json: ${both(dutch, englishName)}`))).toBe(
        true,
      );
    },
  );

  test('english-conversion-expand/AC-17: the app file with paden and paths is an error naming the app file', () => {
    const app = { paden: { 'app/**': { schrijven: 'gate' } }, paths: { 'app/**': { write: 'gate' } } };
    expect(loadMessage(DUTCH, app)).toBe(`.claude/gates.app.json: ${both('paden', 'paths')}`);
  });

  test.each(Object.entries(KEYMAP.rowKeys))(
    'english-conversion-expand/AC-17: a gates.json row with %s beside %s is an error naming the glob',
    (dutch, englishName) => {
      const rows = {
        ...unsafeCast<Json>(DUTCH['paden'], 'paden is an object'),
        'a/**': { [dutch]: 'gate', [englishName]: 'gate' },
      };
      expect(loadMessage({ ...DUTCH, paden: rows })).toBe(
        `.claude/gates.json: row "a/**": ${both(dutch, englishName)}`,
      );
    },
  );

  test.each(Object.entries(KEYMAP.rowKeys))(
    'english-conversion-expand/AC-17: an app file row with %s beside %s is an error naming the app file and the glob',
    (dutch, englishName) => {
      const app = { paden: { 'app/**': { [dutch]: 'gate', [englishName]: 'gate' } } };
      expect(loadMessage(DUTCH, app)).toBe(`.claude/gates.app.json: row "app/**": ${both(dutch, englishName)}`);
    },
  );

  test.each(Object.entries(KEYMAP.rowKeys))(
    'english-conversion-expand/AC-17: check-docs reports a row with %s beside %s under its glob',
    async (dutch, englishName) => {
      const rows = {
        ...unsafeCast<Json>(DUTCH['paden'], 'paden is an object'),
        'a/**': { [dutch]: 'gate', [englishName]: 'gate' },
      };
      const messages = await docsMessages({ ...DUTCH, paden: rows });
      expect(messages.some((message) => message.includes(`row "a/**": ${both(dutch, englishName)}`))).toBe(true);
    },
  );

  test.each(Object.entries(KEYMAP.rowKeys))(
    'english-conversion-expand/AC-17: rijFouten names both keys of a row with %s beside %s',
    (dutch, englishName) => {
      expect(rijFouten({ [dutch]: 'gate', [englishName]: 'gate' })).toContain(both(dutch, englishName));
    },
  );

  test.each(Object.entries(KEYMAP.shadowKeys))(
    'english-conversion-expand/AC-17: a shadow row with %s beside %s is an error naming the shadow name',
    async (dutch, englishName) => {
      const { registerViolations } = await laad();
      const row = { ...SHADOW.row, [englishName]: SHADOW.row[dutch] };
      const messages = (await registerViolations(maakRepo({ register: [row] }))).map((violation) => violation.message);
      expect(
        messages.some((message) => message.includes(`.kit/schaduw.json: row "proef": ${both(dutch, englishName)}`)),
        messages.join('\n'),
      ).toBe(true);
    },
  );

  test.each(Object.entries(KEYMAP.shadowThresholdKeys))(
    'english-conversion-expand/AC-17: a shadow threshold with %s beside %s is an error naming the shadow name',
    async (dutch, englishName) => {
      const { registerViolations } = await laad();
      const threshold = {
        ...unsafeCast<Json>(SHADOW.row['drempel'], 'the fixture row has a threshold'),
        [englishName]: 'x',
      };
      const row = { ...SHADOW.row, drempel: threshold };
      const messages = (await registerViolations(maakRepo({ register: [row] }))).map((violation) => violation.message);
      expect(
        messages.some((message) => message.includes(`.kit/schaduw.json: row "proef": ${both(dutch, englishName)}`)),
        messages.join('\n'),
      ).toBe(true);
    },
  );
});

// --- AC-18: the shadow register in the three runs ------------------------------------------------------------------------

/** The register row with English field names, threshold keys and the kind value included. */
function englishRowOf(row: Json): Json {
  return Object.fromEntries(
    Object.entries(row).map(([key, value]) => {
      const content =
        key === 'drempel' && isObject(value)
          ? Object.fromEntries(
              Object.entries(value).map(([name, words]) => [KEYMAP.shadowThresholdKeys[name] ?? name, words]),
            )
          : key === 'soort' && typeof value === 'string'
            ? (KEYMAP.shadowValues[value] ?? value)
            : value;
      return [KEYMAP.shadowKeys[key] ?? key, content];
    }),
  );
}

/** The row with only one Dutch key (or threshold key) in English, every other word Dutch. */
function onlyRenamed(row: Json, dutch: string): Json {
  const threshold = dutch in KEYMAP.shadowThresholdKeys;
  return Object.fromEntries(
    Object.entries(row).map(([key, value]) => {
      if (threshold && key === 'drempel' && isObject(value))
        return [
          key,
          Object.fromEntries(
            Object.entries(value).map(([name, words]) => [
              name === dutch ? (KEYMAP.shadowThresholdKeys[name] ?? name) : name,
              words,
            ]),
          ),
        ];
      return [key === dutch ? (KEYMAP.shadowKeys[key] ?? key) : key, value];
    }),
  );
}

/** A violation key with the English words of the register fields put back to Dutch, so the runs compare. */
function canonicalKey(key: string): string {
  const back = new Map(
    [...Object.entries(KEYMAP.shadowKeys), ...Object.entries(KEYMAP.shadowThresholdKeys)].map(([dutch, name]) => [
      name,
      dutch,
    ]),
  );
  return key.replace(/\b[a-zA-Z]+\b/g, (word) => back.get(word) ?? word);
}

describe('english-conversion-expand/AC-18: the shadow register in the three runs', { timeout: 60_000 }, () => {
  const dutchRow = (patch: Json | null): Json | null => (patch === null ? null : { ...SHADOW.row, ...patch });

  async function keysOf(base: Json | null, head: Json, languages: 'dd' | 'ee' | 'de'): Promise<string[]> {
    const { registerViolations } = await laad();
    const english = (row: Json | null) => (row === null ? null : englishRowOf(row));
    const [baseRow, headRow] =
      languages === 'dd'
        ? [base, head]
        : languages === 'ee'
          ? [english(base), englishRowOf(head)]
          : [base, englishRowOf(head)];
    const opzet = {
      register: [headRow],
      basis: baseRow === null ? [] : [baseRow],
    };
    return (await registerViolations(maakRepo(opzet))).map((violation) => canonicalKey(violation.key)).sort();
  }

  test.each(SHADOW.cases)('english-conversion-expand/AC-18: $name', async (testCase) => {
    const base = dutchRow(testCase.base);
    const head = dutchRow(testCase.head) ?? SHADOW.row;
    const control = await keysOf(base, head, 'dd');
    if (testCase.violation) expect(control, 'the Dutch against Dutch control is red').not.toStrictEqual([]);
    else expect(control, 'the Dutch against Dutch control is green').toStrictEqual([]);
    expect(await keysOf(base, head, 'ee'), 'English base and English head').toStrictEqual(control);
    expect(await keysOf(base, head, 'de'), 'Dutch base and English head').toStrictEqual(control);
  });

  test('english-conversion-expand/AC-18: the English keys, the threshold keys and the lint-rule kind give a green row', async () => {
    const { registerViolations } = await laad();
    const row = englishRowOf({ ...SHADOW.row, soort: 'lintregel' });
    expect(row).toHaveProperty('threshold.adjust');
    expect(row).toHaveProperty('kind', 'lint-rule');
    expect((await registerViolations(maakRepo({ register: [row] }))).map((violation) => violation.key)).toStrictEqual(
      [],
    );
  });

  test.each([...Object.keys(KEYMAP.shadowKeys), ...Object.keys(KEYMAP.shadowThresholdKeys)])(
    'english-conversion-expand/AC-18: a row with only the key %s in English is read as the Dutch row',
    async (dutch) => {
      const { registerViolations } = await laad();
      const row = onlyRenamed(SHADOW.row, dutch);
      expect(row, 'the key is renamed').not.toStrictEqual(SHADOW.row);
      expect((await registerViolations(maakRepo({ register: [row] }))).map((violation) => violation.key)).toStrictEqual(
        [],
      );
    },
  );

  test('english-conversion-expand/AC-18: the term check reads the English end date and the lint-rule kind', async () => {
    const { termijnViolations } = await laad();
    const keys = async (row: Json, datum: string) =>
      (await termijnViolations(maakRepo({ register: [row], datum }), {})).map((violation) => violation.key).sort();
    const late = '2026-11-12T12:00:00Z';
    expect(await keys(SHADOW.row, late), 'the Dutch control has expired').toStrictEqual(['proef']);
    expect(await keys(englishRowOf(SHADOW.row), late)).toStrictEqual(['proef']);
    const lint = { ...SHADOW.row, soort: 'lintregel' };
    const early = '2026-11-05T12:00:00Z';
    expect(await keys(lint, early), 'the Dutch lint rule needs a runner').toStrictEqual(['proef:geen uitvoerder']);
    expect(await keys(englishRowOf(lint), early)).toStrictEqual(await keys(lint, early));
  });
});

// --- AC-40: the readers of the shadow register outside the ratchet -----------------------------------------------------

describe('english-conversion-expand/AC-40: meting-schaduw and the release refusal read the English register', () => {
  const hit = {
    t: '2026-11-08T10:00:00.000Z',
    a: 'hoofdsessie',
    e: 'Schaduw',
    s: 's-1',
    b: 'feat-x',
    c: 'proef',
    k: 'git push',
  };
  const store = (): string => folder({ 's-1.jsonl': `${JSON.stringify(hit)}\n` });
  const register = (rows: readonly Json[]): string => folder({ '.kit/schaduw.json': `${JSON.stringify(rows)}\n` });
  const overview = (rows: readonly Json[]) => {
    const rijen = schaduwOverzicht(store(), register(rows), undefined);
    return { rijen, tekst: schaduwTekst(rijen) };
  };

  test('english-conversion-expand/AC-40: the overview lists the English row as the Dutch row', () => {
    const dutch = overview([SHADOW.row]);
    expect(dutch.tekst, 'the Dutch control lists the row').toBe(
      'schaduw proef: 1 treffers, 1 sleutels, 1 sessies, eind 2026-11-10\n',
    );
    expect(overview([englishRowOf(SHADOW.row)])).toStrictEqual(dutch);
  });

  test('english-conversion-expand/AC-40: the overview reads the name and the end date each in its own language', () => {
    const dutch = overview([SHADOW.row]);
    const nameOnly = overview([onlyRenamed(SHADOW.row, 'naam')]);
    const endOnly = overview([onlyRenamed(SHADOW.row, 'eind')]);
    expect(nameOnly).toStrictEqual(dutch);
    expect(endOnly).toStrictEqual(dutch);
  });

  test('english-conversion-expand/AC-40: pnpm meting --schaduw prints the same lines for the English register', () => {
    const run = (rows: readonly Json[]) => {
      const dir = register(rows);
      mkdirSync(path.join(dir, '.git'));
      writeFileSync(path.join(dir, '.git/HEAD'), 'ref: refs/heads/feat-x\n');
      const gh = path.join(folder({ gh: '#!/usr/bin/env node\nprocess.stdout.write("[]");\n' }), 'gh');
      chmodSync(gh, 0o755);
      const result = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kit/meting.mjs'), '--schaduw'], {
        cwd: dir,
        encoding: 'utf8',
        env: envWith(process.env, { METING_DIR: store(), METING_GH: gh, METING_GH_TIMEOUT_MS: undefined }), // GEWIJZIGD (english-conversion-expand/AC-44)
      });
      return { status: result.status, stdout: result.stdout };
    };
    const dutch = run([SHADOW.row]);
    expect(dutch.stdout.split('\n')).toContain('schaduw proef: 1 treffers, 1 sleutels, 1 sessies, eind 2026-11-10');
    expect(run([englishRowOf(SHADOW.row)])).toStrictEqual(dutch);
  });

  // The release goes through isTemplate first, so the template gates file is Dutch or has only the English maintenance key.
  const release = (gates: string, rows: readonly Json[] | string): string => {
    const root = folder({
      '.claude/gates.json': gates,
      '.kit/schaduw.json': typeof rows === 'string' ? rows : `${JSON.stringify(rows)}\n`,
    });
    try {
      return brengUit(root, ['2.0.0']);
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  };
  const refusal = '.kit/schaduw.json bevat 1 controle(s) (proef); een app krijgt geen controle in schaduw';

  test('english-conversion-expand/AC-40: a filled English register refuses a release as the Dutch one does', () => {
    expect(release(text(DUTCH), [SHADOW.row]), 'the Dutch control refuses').toContain(refusal);
    expect(release(text(DUTCH), [englishRowOf(SHADOW.row)])).toContain(refusal);
  });

  test('english-conversion-expand/AC-40: a filled English register refuses a release in a template with only the English maintenance key', () => {
    const gates = text(english(DUTCH, { keys: ['onderhoud'], rows: 'none' }));
    expect(release(gates, [englishRowOf(SHADOW.row)])).toContain(refusal);
  });

  test('english-conversion-expand/AC-40: an empty register does not refuse the release', () => {
    const message = release(text(english(DUTCH, { keys: ['onderhoud'], rows: 'none' })), []);
    expect(message).not.toContain('alleen in de template');
    expect(message).not.toContain('controle(s)');
  });
});
