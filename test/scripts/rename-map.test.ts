// Tests for deel A of docs/template/specs/english-conversion-tools.md: the `rename-map` strict channel and `aliasLines`.
// The module is loaded dynamically so a missing module or export is a failed assertion with a clear message.
//
// API pinned here (scripts/kit/rename-map.mjs):
//   renameMapViolations(root)   Violation[] | Promise<Violation[]>: strict channel `rename-map`, message
//                               `rename map: <reason> (<kind> <old>)`; reasons: `unknown kind`, `unknown state`,
//                               `duplicate old`, `old equals new`, `cycle`, `identifier without scope`
//   aliasLines(ids, root)       string[]: one `- R-<OLD>-<n> → R-<NEW>-<n>` line per id whose prefix is a `rid-prefix`
//                               entry of <root>/.kit/rename-map.json, in input order; none for other ids
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { strikt } from '../../scripts/kit/ratchet.mjs';
import { GATES_APP, GATES_TEMPLATE } from '../rails/schaduw-kit.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const MODULE = path.join(ROOT, 'scripts/kit/rename-map.mjs');
const FIXTURES = path.join(import.meta.dirname, 'fixtures/english-conversion/rename-map');
const MAP = '.kit/rename-map.json';

interface Violation {
  key: string;
  message: string;
}
interface RenameMapModule {
  renameMapViolations: (root: string) => Violation[] | Promise<Violation[]>;
  aliasLines: (ids: readonly string[], root: string) => string[];
}
interface Entry {
  kind: string;
  old: string;
  new: string;
  scope?: string;
  state: string;
}
interface MapFile {
  version: number;
  entries: Entry[];
}
interface AliasCases {
  ids: string[];
  expected: string[];
  subsetMap: MapFile;
  subsetExpected: string[];
}

async function load(): Promise<RenameMapModule> {
  expect(
    existsSync(MODULE),
    'scripts/kit/rename-map.mjs does not exist yet (spec english-conversion-tools deel A)',
  ).toBe(true);
  const mod = unsafeCast<Record<string, unknown>>(await import(pathToFileURL(MODULE).href), 'dynamic import');
  for (const name of ['renameMapViolations', 'aliasLines'])
    expect(typeof mod[name], `rename-map.mjs does not export ${name}`).toBe('function');
  return unsafeCast<RenameMapModule>(mod, 'shape checked above');
}

function fixtureText(name: string): unknown {
  return JSON.parse(readFileSync(path.join(FIXTURES, name), 'utf8'));
}

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A temporary repo directory with gates.json (template or app) and optionally a rename map. */
function repo(opts: { gates: string; map?: MapFile | string }): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'rename-map-'));
  dirs.push(dir);
  mkdirSync(path.join(dir, '.claude'), { recursive: true });
  writeFileSync(path.join(dir, '.claude/gates.json'), opts.gates);
  if (opts.map !== undefined) {
    mkdirSync(path.join(dir, '.kit'), { recursive: true });
    writeFileSync(
      path.join(dir, MAP),
      typeof opts.map === 'string' ? opts.map : `${JSON.stringify(opts.map, null, 2)}\n`,
    );
  }
  return dir;
}

const VALID = unsafeCast<MapFile>(fixtureText('valid.json'), 'fixture file shape is fixed');
const entry = (extra: Partial<Entry> & Pick<Entry, 'old' | 'new'>): Entry => ({
  kind: 'check',
  state: 'planned',
  ...extra,
});
const withEntries = (...extra: Entry[]): MapFile => ({ version: 1, entries: [...VALID.entries, ...extra] });

async function run(map: MapFile): Promise<Violation[]> {
  const mod = await load();
  return await mod.renameMapViolations(repo({ gates: GATES_TEMPLATE, map }));
}

describe('english-conversion-tools/AC-1: rename map strict channel', () => {
  test('english-conversion-tools/AC-1: the valid fixture map (every kind and state) is green', async () => {
    expect(await run(VALID)).toEqual([]);
  });

  test('english-conversion-tools/AC-1: the committed .kit/rename-map.json is green and holds the phase 1 rid-prefix entries', async () => {
    const mod = await load();
    expect(existsSync(path.join(ROOT, MAP)), `${MAP} is not committed yet`).toBe(true);
    expect(await mod.renameMapViolations(ROOT)).toEqual([]);
    const committed = unsafeCast<MapFile>(JSON.parse(readFileSync(path.join(ROOT, MAP), 'utf8')), 'committed map');
    expect(committed.version).toBe(1);
    const prefixes = committed.entries
      .filter((e) => e.kind === 'rid-prefix')
      .map((e) => `${e.old}>${e.new}:${e.state}`)
      .toSorted();
    // GEWIJZIGD (english-conversion-tools/AC-1): the R-id rename sets the rid-prefix entries to both
    // (docs/english-conversion.md). AC-tekst klopt.
    expect(prefixes).toEqual(
      ['WERK>WORK', 'PRINC>PRIN', 'LAAG>LAYER', 'ROL>ROLE', 'UIT>EXC', 'OPSL>STOR', 'FASE>PHASE']
        .map((pair) => `${pair}:both`)
        .toSorted(),
    );
  });

  // Each case adds exactly one defect to the valid map; the message names its reason and ends with `(<kind> <old>)`.
  const cases: { name: string; entries: Entry[]; reason: RegExp; suffix: string }[] = [
    {
      name: 'an unknown kind',
      entries: [entry({ kind: 'gadget', old: 'alpha', new: 'beta' })],
      reason: /unknown kind/,
      suffix: '(gadget alpha)',
    },
    {
      name: 'an unknown state',
      entries: [entry({ old: 'alpha', new: 'beta', state: 'half' })],
      reason: /unknown state/,
      suffix: '(check alpha)',
    },
    {
      name: 'a duplicate old',
      entries: [entry({ old: 'alpha', new: 'beta' }), entry({ old: 'alpha', new: 'gamma' })],
      reason: /duplicate old/,
      suffix: '(check alpha)',
    },
    {
      name: 'old equal to new',
      entries: [entry({ old: 'alpha', new: 'alpha' })],
      reason: /old equals new/,
      suffix: '(check alpha)',
    },
    {
      name: 'a cycle',
      entries: [entry({ old: 'alpha', new: 'beta' }), entry({ old: 'beta', new: 'alpha' })],
      reason: /cycle/,
      suffix: '(check ',
    },
    {
      name: 'an identifier entry without scope',
      entries: [entry({ kind: 'identifier', old: 'alpha', new: 'beta' })],
      reason: /identifier without scope/,
      suffix: '(identifier alpha)',
    },
  ];

  test.each(cases)(
    'english-conversion-tools/AC-1: $name is red with its own message',
    async ({ entries, reason, suffix }) => {
      const violations = await run(withEntries(...entries));
      expect(violations.length).toBeGreaterThan(0);
      for (const violation of violations) {
        expect(violation.message).toMatch(/^rename map: /);
        expect(violation.message).toMatch(reason);
        expect(violation.message).toContain(suffix);
        expect(violation.key).not.toBe('');
      }
    },
  );

  test('english-conversion-tools/AC-1: the six invalid cases give six different messages', async () => {
    const messages = new Set<string>();
    for (const { entries } of cases) {
      const violations = await run(withEntries(...entries));
      const first = violations[0];
      expect(first, 'an invalid map must give a violation').toBeDefined();
      messages.add(first?.message.replace(/\(.*\)$/, '') ?? '');
    }
    expect(messages.size).toBe(cases.length);
  });

  test('english-conversion-tools/AC-1: an identifier entry with a scope is not red for the scope', async () => {
    const violations = await run(
      withEntries(entry({ kind: 'identifier', old: 'alpha', new: 'beta', scope: 'src/x.ts' })),
    );
    expect(violations).toEqual([]);
  });
});

describe('english-conversion-tools/AC-1: fail closed in the template', () => {
  const good = { kind: 'check', old: 'alpha', new: 'beta', state: 'planned' };
  const cases: { name: string; map: string | undefined; reason: string }[] = [
    { name: 'a missing file', map: undefined, reason: 'missing' },
    { name: 'invalid JSON', map: '{ "version": 1, "entries": [', reason: 'not valid JSON' },
    { name: 'version 2', map: JSON.stringify({ version: 2, entries: [good] }), reason: 'not version 1' },
    {
      name: 'entries that are not an array',
      map: JSON.stringify({ version: 1, entries: {} }),
      reason: 'not version 1',
    },
    {
      name: 'an entry that is not an object',
      map: JSON.stringify({ version: 1, entries: ['alpha'] }),
      reason: 'entry is not an object',
    },
    {
      name: 'an entry without state',
      map: JSON.stringify({ version: 1, entries: [{ kind: 'check', old: 'alpha', new: 'beta' }] }),
      reason: 'entry without kind, old, new or state',
    },
    {
      name: 'an entry with an empty new',
      map: JSON.stringify({ version: 1, entries: [{ ...good, new: '' }] }),
      reason: 'entry with an empty name',
    },
    {
      name: 'an entry with a numeric scope',
      map: JSON.stringify({ version: 1, entries: [{ ...good, kind: 'identifier', scope: 3 }] }),
      reason: 'scope is not a string',
    },
  ];

  test.each(cases)('english-conversion-tools/AC-1: $name gives one file-level violation', async ({ map, reason }) => {
    const mod = await load();
    const root = repo({ gates: GATES_TEMPLATE, ...(map === undefined ? {} : { map }) });
    const violations = await mod.renameMapViolations(root);
    expect(violations.map((v) => v.message)).toEqual([`rename map: ${MAP} ${reason}`]);
  });
});

describe('english-conversion-tools/AC-1: namespace rule', () => {
  test('english-conversion-tools/AC-1: the same old in two different kinds is green', async () => {
    const violations = await run(
      withEntries(
        entry({ kind: 'check', old: 'alpha', new: 'beta' }),
        entry({ kind: 'label', old: 'alpha', new: 'gamma' }),
      ),
    );
    expect(violations).toEqual([]);
  });

  test('english-conversion-tools/AC-1: the same old for two identifier entries with different scopes is green', async () => {
    const violations = await run(
      withEntries(
        entry({ kind: 'identifier', old: 'alpha', new: 'beta', scope: 'src/a.ts' }),
        entry({ kind: 'identifier', old: 'alpha', new: 'gamma', scope: 'src/b.ts' }),
      ),
    );
    expect(violations).toEqual([]);
  });

  test('english-conversion-tools/AC-1: the same old, kind and scope is red as duplicate old', async () => {
    const violations = await run(
      withEntries(
        entry({ kind: 'identifier', old: 'alpha', new: 'beta', scope: 'src/a.ts' }),
        entry({ kind: 'identifier', old: 'alpha', new: 'gamma', scope: 'src/a.ts' }),
      ),
    );
    expect(violations.length).toBeGreaterThan(0);
    for (const violation of violations) expect(violation.message).toMatch(/duplicate old/);
  });

  // A scope separates names only for `identifier`; for every other kind the namespace is the kind alone.
  test('english-conversion-tools/AC-1: two token entries with the same old and different scopes are still duplicate old', async () => {
    const violations = await run(
      withEntries(
        entry({ kind: 'token', old: 'alpha', new: 'beta', scope: 'src/a.ts' }),
        entry({ kind: 'token', old: 'alpha', new: 'gamma', scope: 'src/b.ts' }),
      ),
    );
    expect(violations.length).toBeGreaterThan(0);
    for (const violation of violations) {
      expect(violation.message).toMatch(/duplicate old/);
      expect(violation.message).toContain('(token alpha)');
    }
  });

  test('english-conversion-tools/AC-1: a cycle across two scopes of a non-identifier kind is still a cycle', async () => {
    const violations = await run(
      withEntries(
        entry({ kind: 'token', old: 'alpha', new: 'beta', scope: 'src/a.ts' }),
        entry({ kind: 'token', old: 'beta', new: 'alpha', scope: 'src/b.ts' }),
      ),
    );
    expect(violations.length).toBeGreaterThan(0);
    for (const violation of violations) expect(violation.message).toMatch(/cycle/);
  });

  test('english-conversion-tools/AC-1: two identifier entries with the same old in different scopes stay green', async () => {
    const violations = await run(
      withEntries(
        entry({ kind: 'identifier', old: 'alpha', new: 'beta', scope: 'src/a.ts' }),
        entry({ kind: 'identifier', old: 'alpha', new: 'beta', scope: 'src/b.ts' }),
      ),
    );
    expect(violations).toEqual([]);
  });

  test('english-conversion-tools/AC-1: a chain that crosses kinds is green (no cycle)', async () => {
    const violations = await run(
      withEntries(
        entry({ kind: 'check', old: 'alpha', new: 'beta' }),
        entry({ kind: 'label', old: 'beta', new: 'alpha' }),
      ),
    );
    expect(violations).toEqual([]);
  });
});

describe('english-conversion-tools/AC-1: wiring', () => {
  test('english-conversion-tools/AC-1: rename-map is a strict channel of the ratchet', () => {
    expect(Object.keys(strikt)).toContain('rename-map');
  });
});

describe('english-conversion-tools/AC-2: aliasLines', () => {
  const cases = unsafeCast<AliasCases>(fixtureText('alias-cases.json'), 'fixture file shape is fixed');

  test('english-conversion-tools/AC-2: one alias line per renamed id and none for an id outside the map', async () => {
    const mod = await load();
    const root = repo({ gates: GATES_TEMPLATE, map: VALID });
    const lines = mod.aliasLines(cases.ids, root);
    expect(lines).toEqual(cases.expected);
    expect(lines.some((line) => line.includes('R-CODE-10'))).toBe(false);
    expect(lines.some((line) => line.includes('R-DB-05'))).toBe(false);
  });

  test('english-conversion-tools/AC-2: the prefixes come from the rid-prefix entries, not from a list in the module', async () => {
    const mod = await load();
    const root = repo({ gates: GATES_TEMPLATE, map: cases.subsetMap });
    expect(mod.aliasLines(cases.ids, root)).toEqual(cases.subsetExpected);
  });

  test('english-conversion-tools/AC-2: the committed map gives the same lines for the phase 1 prefixes', async () => {
    const mod = await load();
    expect(mod.aliasLines(cases.ids, ROOT)).toEqual(cases.expected);
  });

  test('english-conversion-tools/AC-2: a missing or malformed map throws an error naming the map', async () => {
    const mod = await load();
    for (const map of [undefined, '{ "version": ']) {
      const root = repo({ gates: GATES_TEMPLATE, ...(map === undefined ? {} : { map }) });
      expect(() => mod.aliasLines(['R-WERK-1'], root)).toThrow(/^rename map: \.kit\/rename-map\.json/);
    }
  });

  test('english-conversion-tools/AC-2: two rid-prefix entries for the same old still give one line per id', async () => {
    const mod = await load();
    const map: MapFile = {
      version: 1,
      entries: [
        { kind: 'rid-prefix', old: 'WERK', new: 'WORK', state: 'planned' },
        { kind: 'rid-prefix', old: 'WERK', new: 'TASK', state: 'planned' },
      ],
    };
    const lines = mod.aliasLines(['R-WERK-1', 'R-WERK-2'], repo({ gates: GATES_TEMPLATE, map }));
    expect(lines).toEqual(['- R-WERK-1 → R-WORK-1', '- R-WERK-2 → R-WORK-2']);
  });

  test('english-conversion-tools/AC-2: an empty id list gives no lines', async () => {
    const mod = await load();
    expect(mod.aliasLines([], repo({ gates: GATES_TEMPLATE, map: VALID }))).toEqual([]);
  });
});

describe('english-conversion-tools/AC-23: not the template', () => {
  test('english-conversion-tools/AC-23: an app without .kit/rename-map.json gives no hit and does not throw', async () => {
    const mod = await load();
    const root = repo({ gates: GATES_APP });
    expect(existsSync(path.join(root, MAP))).toBe(false);
    await expect(Promise.resolve().then(() => mod.renameMapViolations(root))).resolves.toEqual([]);
  });

  test('english-conversion-tools/AC-23: an app without .claude/gates.json gives no hit and does not throw', async () => {
    const mod = await load();
    const root = mkdtempSync(path.join(tmpdir(), 'rename-map-'));
    dirs.push(root);
    await expect(Promise.resolve().then(() => mod.renameMapViolations(root))).resolves.toEqual([]);
  });

  test('english-conversion-tools/AC-23: an app with an invalid rename map still gives no hit', async () => {
    const mod = await load();
    const root = repo({ gates: GATES_APP, map: withEntries(entry({ kind: 'gadget', old: 'alpha', new: 'alpha' })) });
    await expect(Promise.resolve().then(() => mod.renameMapViolations(root))).resolves.toEqual([]);
  });
});
