// Tests for the tool of docs/template/specs/english-conversion-identifiers.md, part A: AC-6, AC-7 and AC-33. The command
// is pinned in rename-identifiers-kit.ts.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import prettier from 'prettier';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { cleanUp, commit, rangeFromBase, runCli, type CliResult } from './invariance-kit.ts';
import { changed, makeProject, outputLines, read, runTool, typecheck, type Entry } from './rename-identifiers-kit.ts';

const lines = (...items: string[]): string => `${items.join('\n')}\n`;
const TRAILER = 'Invariance: rename: names';
const SETUP_TIMEOUT = 120_000;

afterAll(cleanUp);

describe('english-conversion-identifiers/AC-6: the tool renames declarations, references, imports and JSDoc names', () => {
  const RULES_FILE = 'src/shared/regels.ts';
  const rulesSource = (type: string, key: string, count: string): string =>
    lines(
      `export interface ${type} {`,
      `  ${key}: string;`,
      '}',
      `export function ${count}(all: readonly ${type}[]): number {`,
      '  return all.length;',
      '}',
    );
  const greeting = (fn: string, name: string): string =>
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
  // A re-export and an export list: the forms where the language service would offer an `as` alias.
  const barrel = (count: string): string => lines(`export { ${count} } from './regels.ts';`);
  const limit = (max: string): string => lines(`const ${max} = 5;`, `export { ${max} };`);
  const room = (count: string, max: string): string =>
    lines(
      `import { ${count} } from '../src/shared/barrel.ts';`,
      `import { ${max} } from '../src/shared/limit.ts';`,
      '',
      `export const room = ${max} - ${count}([]);`,
    );
  const expected = {
    [RULES_FILE]: rulesSource('Row', 'name', 'countRows'),
    'src/shared/barrel.ts': barrel('countRows'),
    'src/shared/limit.ts': limit('maximum'),
    'scripts/room.mjs': room('countRows', 'maximum'),
    'src/shared/groet.mjs': greeting('greet', 'name'),
    'scripts/use.mjs': script(NEW),
    'src/web/page.ts': page(NEW),
    'src/api/keep.ts': KEEP,
  };
  const list: Entry[] = [
    { in: RULES_FILE, old: 'Regel', new: 'Row' },
    { in: RULES_FILE, old: 'telRegels', new: 'countRows' },
    { in: 'src/shared/limit.ts', old: 'maximaal', new: 'maximum' },
    { in: 'src/shared/groet.mjs', old: 'groet', new: 'greet' },
    { in: 'src/', old: 'naam', new: 'name' },
    // The longest `in` wins, and `old` equal to `new` means the name stays.
    { in: 'src/api/keep.ts', old: 'naam', new: 'naam' },
  ];
  let dir = '';
  let run: CliResult;

  beforeAll(() => {
    dir = makeProject({
      [RULES_FILE]: rulesSource('Regel', 'naam', 'telRegels'),
      'src/shared/groet.mjs': greeting('groet', 'naam'),
      'scripts/use.mjs': script(OLD),
      'src/web/page.ts': page(OLD),
      'src/api/keep.ts': KEEP,
      'src/shared/barrel.ts': barrel('telRegels'),
      'src/shared/limit.ts': limit('maximaal'),
      'scripts/room.mjs': room('telRegels', 'maximaal'),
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

  test(
    'english-conversion-identifiers/AC-7: an edit by hand that A5 refuses stops the whole run',
    () => {
      const captured = lines(
        "import { telRows } from '../../src/shared/rows.ts';",
        'export function total(countRows: number): number {',
        '  return telRows() + countRows;',
        '}',
      );
      const dir = makeProject({ ...base, 'test/setup/use.ts': captured });
      const run = runTool(dir, [RENAME]);
      expect(run.output).toContain('"countRows" does not point to the declaration of "telRows"');
      expect(run.output).toContain('test/setup/use.ts');
      expect(run.status, run.output).toBe(1);
      expect(changed(dir)).toEqual([]);
    },
    SETUP_TIMEOUT,
  );
});

describe('english-conversion-identifiers/AC-6: half a shorthand, a wrapped line and the list without --dry-run', () => {
  const TYPE = 'src/shared/row.ts';
  const row = (key: string, count: string): string =>
    lines(
      'export interface Row {',
      `  ${key}: string;`,
      '}',
      `export function ${count}(): number {`,
      '  return 1;',
      '}',
      `export const message = 'telRows';`,
    );
  const short = (entry: string): string =>
    lines(
      "import type { Row } from '../shared/row.ts';",
      '',
      "const naam = 'b';",
      `export const row: Row = { ${entry} };`,
    );
  const LONG = 'countEveryRowOfTheWholeTableForTheOverviewPage';
  const call = (count: string): string =>
    `export const total = optellen(eersteWaarde, tweedeWaarde, derdeWaarde, vierdeWaarde, ${count}());`;
  const from = (count: string): string => `import { ${count} } from '../../src/shared/row.ts';`;
  const unwrapped = (count: string): string => lines(from(count), call(count));
  const wrapped = lines(
    from(LONG),
    'export const total = optellen(',
    '  eersteWaarde,',
    '  tweedeWaarde,',
    '  derdeWaarde,',
    '  vierdeWaarde,',
    `  ${LONG}(),`,
    ');',
  );
  const WRITTEN = 'src/api/total.ts';
  const BY_HAND = 'test/setup/total.ts';
  let dir = '';
  let run: CliResult = { status: null, output: '' };

  beforeAll(() => {
    dir = makeProject({
      [TYPE]: row('naam', 'telRows'),
      'src/web/short.ts': short('naam'),
      [WRITTEN]: unwrapped('telRows'),
      [BY_HAND]: unwrapped('telRows'),
    });
    run = runTool(dir, [
      { in: TYPE, old: 'naam', new: 'name' },
      { in: TYPE, old: 'telRows', new: LONG },
    ]);
  }, SETUP_TIMEOUT);

  test('english-conversion-identifiers/AC-6: renaming only the property writes a shorthand as `name: naam`', () => {
    expect(run.status, run.output).toBe(0);
    expect(read(dir, 'src/web/short.ts')).toBe(short('name: naam'));
  });

  test('english-conversion-identifiers/AC-6: a written file is formatted when a longer name wraps a line', () => {
    expect(read(dir, WRITTEN)).toBe(wrapped);
  });

  test('english-conversion-identifiers/AC-33: the list is printed without --dry-run too', () => {
    expect(outputLines(run), run.output).toContain(`read as text: "telRows" -> "${LONG}" ${TYPE}:7`);
  });

  test(
    'english-conversion-identifiers/AC-7: a by-hand file that wraps is named, and after the edit and a format all is green',
    async () => {
      expect(outputLines(run), run.output).toContain(`format after the edit: ${BY_HAND}`);
      const content = read(dir, BY_HAND).split('\n');
      for (const line of outputLines(run).filter((item) => item.startsWith(`edit by hand: ${BY_HAND}:`))) {
        const [, at = '', text = ''] = /:(\d+): (.*)$/.exec(line) ?? [];
        content[Number(at) - 1] = text;
      }
      const filepath = path.join(dir, BY_HAND);
      const options = await prettier.resolveConfig(path.join(dir, '.prettierrc.json'));
      writeFileSync(filepath, await prettier.format(content.join('\n'), { ...options, filepath }));
      expect(read(dir, BY_HAND)).toBe(wrapped);
      commit(dir, {}, TRAILER);
      const invariance = runCli(dir, rangeFromBase(dir), '--require-trailer');
      expect(invariance.status, invariance.output).toBe(0);
    },
    SETUP_TIMEOUT,
  );
});

const OUTCOMES = [1, 2];

describe('english-conversion-identifiers/AC-42: a list that the tool must refuse writes nothing', () => {
  /** Refused: exit 1 or 2, a reason that matches, no file written. */
  function expectRefused(files: Record<string, string>, list: readonly unknown[], reason: RegExp): void {
    const dir = makeProject(files);
    const run = runTool(dir, unsafeCast<Entry[]>(list, 'a list the tool must refuse'));
    expect(OUTCOMES, run.output).toContain(run.status);
    expect(run.output).toMatch(reason);
    expect(changed(dir)).toEqual([]);
  }

  test.each([
    { extra: 'in', item: { value: 'eigenaar', new: 'owner', in: 'src/' } },
    { extra: 'old', item: { value: 'eigenaar', new: 'owner', old: 'telRows' } },
  ])(
    'english-conversion-identifiers/AC-42: an item with both `value` and `$extra`',
    ({ item }) => {
      expectRefused(base, [RENAME, item], /eigenaar/);
    },
    SETUP_TIMEOUT,
  );

  const shape = {
    'src/shared/shape.ts': lines('export interface Shape {', '  naam: string;', '}'),
    'src/api/box.ts': lines(
      "import type { Shape } from '../shared/shape.ts';",
      'export class Box implements Shape {',
      "  naam = 'x';",
      '}',
    ),
  };
  test.each([
    { case: 'two new names', first: 'name', second: 'title' },
    { case: 'a name that has to stay and a new one', first: 'naam', second: 'title' },
  ])(
    'english-conversion-identifiers/AC-42: one place gets $case',
    ({ first, second }) => {
      const either = `("${first}" and "${second}"|"${second}" and "${first}")`;
      expectRefused(
        shape,
        [
          { in: 'src/shared/shape.ts', old: 'naam', new: first },
          { in: 'src/api/box.ts', old: 'naam', new: second },
        ],
        new RegExp(`rename-identifiers: src/\\S+:\\d+ gets both ${either}`),
      );
    },
    SETUP_TIMEOUT,
  );

  test(
    'english-conversion-identifiers/AC-42: two entries with the same `in` and `old` and two new names',
    () => {
      expectRefused(base, [RENAME, { ...RENAME, new: 'sumRows' }], /countRows.*sumRows|sumRows.*countRows/);
    },
    SETUP_TIMEOUT,
  );

  test(
    'english-conversion-identifiers/AC-42: a name that TypeScript cannot rename is named with its place',
    () => {
      // `global` is the declared name of a global augmentation: a keyword to the language service.
      const bound = lines('export {};', 'declare global {', '  interface Own {', '    n: number;', '  }', '}');
      const dir = makeProject({ ...base, 'src/shared/bound.ts': bound });
      const run = runTool(dir, [{ in: 'src/shared/bound.ts', old: 'global', new: 'everywhere' }]);
      expect(run.output).toContain('rename-identifiers: cannot rename "global" in src/shared/bound.ts:2');
      expect(run.status, run.output).toBe(1);
      expect(changed(dir)).toEqual([]);
    },
    SETUP_TIMEOUT,
  );

  test(
    'english-conversion-identifiers/AC-42: a tsconfig with errors',
    () => {
      const broken = JSON.stringify({
        extends: './missing.json',
        compilerOptions: { module: 'ESNext', moduleResolution: 'bundler', allowImportingTsExtensions: true },
        include: ['src/api', 'src/shared'],
      });
      expectRefused({ ...base, 'tsconfig.node.json': `${broken}\n` }, [RENAME], /tsconfig|missing\.json/);
    },
    SETUP_TIMEOUT,
  );

  test.each([
    { how: 'does not parse', config: '{ not json\n', reason: /\.prettierrc\.json/ },
    { how: 'holds a bad value', config: '{ "printWidth": "wide" }\n', reason: /printWidth|\.prettierrc\.json/ },
  ])(
    'english-conversion-identifiers/AC-42: a Prettier config that $how is an error, not an unformatted file',
    ({ config, reason }) => {
      expectRefused({ ...base, '.prettierrc.json': config }, [RENAME], reason);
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
    // Keys of a module mock and an untyped access of a renamed export: typecheck reads neither.
    'test/mock.test.ts': lines(
      "vi.mock('../src/shared/rows.ts', () => ({ telRows: () => 2 }));",
      "vi.doMock('../src/shared/rows.ts', () => ({",
      '  telRows: () => 3,',
      '}));',
      "export const loose = JSON.parse('{}').telRows;",
    ),
    'scripts/scope.mjs': lines("/** @typedef {'eigenaar' | 'admin'} Scope */", 'export const none = null;'),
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
    ['a key in the object of vi.mock', asText('telRows', 'countRows', 'test/mock.test.ts:1')],
    ['a key in the object of vi.doMock', asText('telRows', 'countRows', 'test/mock.test.ts:3')],
    ['an untyped access of a renamed export', asText('telRows', 'countRows', 'test/mock.test.ts:5')],
    ['a string in a JSDoc type', asText('eigenaar', 'owner', 'scripts/scope.mjs:1')],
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
