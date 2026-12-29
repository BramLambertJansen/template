// Tests for the tool of docs/template/specs/english-conversion-identifiers.md, part A: AC-6, AC-7 and AC-33. The command
// is pinned in rename-identifiers-kit.ts.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { cleanUp, commit, rangeFromBase, runCli, type CliResult } from './invariance-kit.ts';
import { changed, makeProject, outputLines, read, runTool, typecheck, type Entry } from './rename-identifiers-kit.ts';

const lines = (...items: string[]): string => `${items.join('\n')}\n`;
const TRAILER = 'Invariance: rename: names';
const SETUP_TIMEOUT = 120_000;

afterAll(cleanUp);

describe('english-conversion-identifiers/AC-6: the tool renames declarations, references, imports and JSDoc names', () => {
  const REGELS = 'src/shared/regels.ts';
  const regels = (type: string, key: string, count: string): string =>
    lines(
      `export interface ${type} {`,
      `  ${key}: string;`,
      '}',
      `export function ${count}(all: readonly ${type}[]): number {`,
      '  return all.length;',
      '}',
    );
  const groet = (fn: string, name: string): string =>
    lines(
      '/** @param {string} ' + name + ' */',
      `export function ${fn}(${name}) {`,
      `  return \`hi \${${name}}\`;`,
      '}',
    );
  interface Names {
    type: string;
    key: string;
    count: string;
    fn: string;
  }
  const script = ({ type, key, count, fn }: Names): string =>
    lines(
      `import { ${fn} } from '../src/shared/groet.mjs';`,
      `import { ${count} } from '../src/shared/regels.ts';`,
      '',
      `/** @type {import('../src/shared/regels.ts').${type}} */`,
      `const first = { ${key}: 'a' };`,
      '',
      `export const total = ${count}([first]) + ${fn}(first.${key}).length;`,
    );
  const page = ({ type, key, count, fn }: Names): string =>
    lines(
      `import { ${fn} } from '../shared/groet.mjs';`,
      `import { ${count}, type ${type} } from '../shared/regels.ts';`,
      '',
      `const ${key} = 'b';`,
      `export const all: ${type}[] = [{ ${key} }];`,
      `export const head = \`\${${fn}('c')} \${String(${count}(all))}\`;`,
    );
  const OLD: Names = { type: 'Regel', key: 'naam', count: 'telRegels', fn: 'groet' };
  const NEW: Names = { type: 'Row', key: 'name', count: 'countRows', fn: 'greet' };
  const KEEP = lines("export const naam = 'kept';");
  const expected = {
    [REGELS]: regels('Row', 'name', 'countRows'),
    'src/shared/groet.mjs': groet('greet', 'name'),
    'scripts/use.mjs': script(NEW),
    'src/web/page.ts': page(NEW),
    'src/api/keep.ts': KEEP,
  };
  const list: Entry[] = [
    { in: REGELS, old: 'Regel', new: 'Row' },
    { in: REGELS, old: 'telRegels', new: 'countRows' },
    { in: 'src/shared/groet.mjs', old: 'groet', new: 'greet' },
    { in: 'src/', old: 'naam', new: 'name' },
    // The longest `in` wins, and `old` equal to `new` means the name stays.
    { in: 'src/api/keep.ts', old: 'naam', new: 'naam' },
  ];
  let dir = '';
  let run: CliResult;

  beforeAll(() => {
    dir = makeProject({
      [REGELS]: regels('Regel', 'naam', 'telRegels'),
      'src/shared/groet.mjs': groet('groet', 'naam'),
      'scripts/use.mjs': script(OLD),
      'src/web/page.ts': page(OLD),
      'src/api/keep.ts': KEEP,
    });
  }, SETUP_TIMEOUT);

  test(
    'english-conversion-identifiers/AC-6: every declaration, reference, import and JSDoc name has the new name, without an alias',
    () => {
      const before = typecheck(dir);
      expect(before.status, before.output).toBe(0);
      run = runTool(dir, list);
      expect(run.status, run.output).toBe(0);
      for (const [file, content] of Object.entries(expected)) expect(read(dir, file), file).toBe(content);
    },
    SETUP_TIMEOUT,
  );

  test(
    'english-conversion-identifiers/AC-6: check:invariance on the commit is green and typecheck passes',
    () => {
      expect(changed(dir), 'the tool changed the project').not.toEqual([]);
      commit(dir, {}, TRAILER);
      const invariance = runCli(dir, rangeFromBase(dir), '--require-trailer');
      expect(invariance.status, invariance.output).toBe(0);
      const after = typecheck(dir);
      expect(after.status, after.output).toBe(0);
    },
    SETUP_TIMEOUT,
  );
});

const ROWS = 'src/shared/rows.ts';
const rows = (count: string): string => lines(`export function ${count}(): number {`, '  return 1;', '}');
const caller = (from: string, count: string): string =>
  lines(`import { ${count} } from '${from}';`, `export const total = ${count}();`);
const RENAME: Entry = { in: ROWS, old: 'telRows', new: 'countRows' };
const base = {
  [ROWS]: rows('telRows'),
  'src/web/page.ts': caller('../shared/rows.ts', 'telRows'),
};

describe('english-conversion-identifiers/AC-7: the tool writes nothing when it cannot prove every file', () => {
  test(
    'english-conversion-identifiers/AC-7: an entry without a declaration exits 1, names it and writes no file',
    () => {
      const dir = makeProject(base);
      const run = runTool(dir, [RENAME, { in: 'src/', old: 'bestaatNiet', new: 'missing' }]);
      expect(run.output).toContain('rename-identifiers: no declaration "bestaatNiet" in src/');
      expect(run.status, run.output).toBe(1);
      expect(changed(dir)).toEqual([]);
    },
    SETUP_TIMEOUT,
  );

  test(
    'english-conversion-identifiers/AC-7: a new name that makes A5 red in one file exits 1 and writes no file at all',
    () => {
      const shadow = lines(
        'export const aantal = 2;',
        'export function add(count: number): number {',
        '  return aantal + count;',
        '}',
      );
      const dir = makeProject({ ...base, 'src/api/shadow.ts': shadow });
      const run = runTool(dir, [RENAME, { in: 'src/api/shadow.ts', old: 'aantal', new: 'count' }]);
      expect(run.output).toContain('"count" does not point to the declaration of "aantal"');
      expect(run.output).toContain('src/api/shadow.ts');
      expect(run.status, run.output).toBe(1);
      expect(changed(dir)).toEqual([]);
    },
    SETUP_TIMEOUT,
  );

  test(
    'english-conversion-identifiers/AC-7: --dry-run exits 0 and writes no file',
    () => {
      const dir = makeProject(base);
      const run = runTool(dir, [RENAME], '--dry-run');
      expect(run.status, run.output).toBe(0);
      expect(changed(dir)).toEqual([]);
    },
    SETUP_TIMEOUT,
  );

  test(
    'english-conversion-identifiers/AC-7: edits under .claude/ and test/setup/ are printed, not written, and prove with the rest',
    () => {
      const hook = '.claude/hooks/use.mjs';
      const setupFile = 'test/setup/use.ts';
      const indented = lines(
        "import { telRows } from '../../src/shared/rows.ts';",
        'export function total(): number {',
        '  return telRows();',
        '}',
      );
      const dir = makeProject({
        ...base,
        [hook]: caller('../../src/shared/rows.ts', 'telRows'),
        [setupFile]: indented,
      });
      const run = runTool(dir, [RENAME]);
      expect(run.status, run.output).toBe(0);
      expect(read(dir, ROWS)).toBe(rows('countRows'));
      expect(read(dir, 'src/web/page.ts')).toBe(caller('../shared/rows.ts', 'countRows'));
      expect(read(dir, hook)).toBe(caller('../../src/shared/rows.ts', 'telRows'));
      expect(read(dir, setupFile)).toBe(indented);
      const printed = outputLines(run).filter((line) => line.startsWith('edit by hand: '));
      expect(printed.toSorted()).toEqual([
        `edit by hand: ${hook}:1: import { countRows } from '../../src/shared/rows.ts';`,
        `edit by hand: ${hook}:2: export const total = countRows();`,
        `edit by hand: ${setupFile}:1: import { countRows } from '../../src/shared/rows.ts';`,
        `edit by hand: ${setupFile}:3:   return countRows();`,
      ]);
      for (const line of printed) {
        const [, file = '', at = '', text = ''] = /^edit by hand: (.+?):(\d+): (.*)$/.exec(line) ?? [];
        const content = read(dir, file).split('\n');
        content[Number(at) - 1] = text;
        writeFileSync(path.join(dir, file), content.join('\n'));
      }
      commit(dir, {}, TRAILER);
      const invariance = runCli(dir, rangeFromBase(dir), '--require-trailer');
      expect(invariance.status, invariance.output).toBe(0);
    },
    SETUP_TIMEOUT,
  );
});

describe('english-conversion-identifiers/AC-33: the list of places read as text', () => {
  const SOURCE = 'src/shared/rows.ts';
  const project = {
    [SOURCE]: lines(
      'export interface Row {',
      '  rol?: string;',
      '  tabel: string;',
      '}',
      'export function telRows(): number {',
      '  return 1;',
      '}',
      "export type Scope = 'eigenaar' | 'admin';",
    ),
    'src/api/strings.ts': lines(
      "export const message = 'the rol of a row';",
      'export const call = `run ${1} telRows now`;',
      "export const scope = 'eigenaar';",
    ),
    'data/rows.json': lines('{', '  "rol": "x"', '}'),
    'data/rows.yaml': lines('rows:', '  rol: x'),
    'src/api/untyped.ts': lines("const data = JSON.parse('{}');", 'export const value = data.rol;'),
    'eslint.config.js': lines("export default [{ rules: { telRows: 'off' } }];"),
    'starter/scripts/run.mjs': lines('export const run = () => telRows();'),
    'test/rails/fixtures/a.ts': lines('export const rol = 1;'),
    'scripts/new.ts.tmpl': lines('export const count = telRows();'),
    'scripts/run.sh': lines('#!/bin/sh', 'echo "$rol"'),
    'docs/guide.md': lines('# Guide', '', 'Give `rol` to a sample.'),
    'docs/adr/0001-old.md': lines('# Old', '', 'Uses `rol`.'),
    'docs/template/adr/0002-old.md': lines('# Old', '', 'Uses `rol`.'),
    // An object that holds the old optional field and is spread into the renamed type: typecheck stays green.
    'src/api/spread.ts': lines(
      "import type { Row } from '../shared/rows.ts';",
      '',
      "const extra = { rol: 'x' };",
      "export const sample: Row = { tabel: 'a', ...extra };",
    ),
    'src/api/local.ts': lines('export function f(): number {', '  const rol = 1;', '  return rol + 1;', '}'),
  };
  const list: Entry[] = [
    { in: SOURCE, old: 'rol', new: 'role' },
    { in: SOURCE, old: 'telRows', new: 'countRows' },
    { value: 'eigenaar', new: 'owner' },
  ];
  let printed: string[] = [];
  let run: CliResult;
  let written: string[] = [];

  beforeAll(() => {
    try {
      const dir = makeProject(project);
      run = runTool(dir, list, '--dry-run');
      written = changed(dir);
      printed = outputLines(run);
    } catch (error) {
      run = { status: null, output: String(error) };
    }
  }, SETUP_TIMEOUT);

  const asText = (old: string, next: string, at: string): string => `read as text: "${old}" -> "${next}" ${at}`;

  test.each<[string, string]>([
    ['a whole word in a string', asText('rol', 'role', 'src/api/strings.ts:1')],
    ['a whole word in a template', asText('telRows', 'countRows', 'src/api/strings.ts:2')],
    ['a string that is a listed value', asText('eigenaar', 'owner', 'src/api/strings.ts:3')],
    ['a key in JSON', asText('rol', 'role', 'data/rows.json:2')],
    ['a key in YAML', asText('rol', 'role', 'data/rows.yaml:2')],
    ['a property on a value without a known type', asText('rol', 'role', 'src/api/untyped.ts:2')],
    ['a code file that typecheck does not read', asText('telRows', 'countRows', 'eslint.config.js:1')],
    ['code of the starter', asText('telRows', 'countRows', 'starter/scripts/run.mjs:1')],
    ['a rails fixture', asText('rol', 'role', 'test/rails/fixtures/a.ts:1')],
    ['a .tmpl file', asText('telRows', 'countRows', 'scripts/new.ts.tmpl:1')],
    ['a shell file', asText('rol', 'role', 'scripts/run.sh:2')],
    ['a code span of a living doc', asText('rol', 'role', 'docs/guide.md:3')],
    [
      'a property of another declaration that is spread into the renamed type',
      'other declaration: "rol" src/api/spread.ts: 1 time(s), first at line 3',
    ],
  ])('english-conversion-identifiers/AC-33: %s is listed', (_kind, line) => {
    expect(printed, run.output).toContain(line);
  });

  test('english-conversion-identifiers/AC-33: a local variable with the same name and an ADR are not listed', () => {
    expect(printed, run.output).toContain(asText('rol', 'role', 'docs/guide.md:3'));
    expect(printed.filter((line) => line.includes('src/api/local.ts'))).toEqual([]);
    expect(printed.filter((line) => line.includes('adr/'))).toEqual([]);
  });

  test('english-conversion-identifiers/AC-33: the list comes with exit 0 and a dry run writes nothing', () => {
    expect(run.status, run.output).toBe(0);
    expect(written).toEqual([]);
  });
});
