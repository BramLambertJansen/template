// english-conversion-identifiers/AC-40: the proof of `check:invariance` across files. TypeScript reads the code before
// and after a run of `rename` commits: a changed import or property still means the same declaration. One repository
// holds every red case, each in a file of its own, and one holds the green output of the tool.
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { cleanUp, commit, rangeFromBase, runCli, type CliResult } from './invariance-kit.ts';
import { makeProject, outputLines, read, runTool, typecheck } from './rename-identifiers-kit.ts';

const lines = (...items: string[]): string => `${items.join('\n')}\n`;
const TRAILER = 'Invariance: rename: names';
const SETUP_TIMEOUT = 120_000;

afterAll(cleanUp);

const ROLES = 'src/shared/roles.ts';
const RANGE = 'src/shared/range.ts';
const TYPES = 'src/shared/types.ts';
const USE_TYPE = "import type { Options, User } from '../shared/types.ts';";
const roles = lines(
  'export function hasRole(role: string): boolean {',
  "  return role === 'admin';",
  '}',
  'export function isMember(role: string): boolean {',
  "  return role !== '';",
  '}',
);
const types = lines(
  'export interface User {',
  '  naam: string;',
  '  name: string;',
  '}',
  'export interface Options {',
  '  aantal?: number;',
  '  count?: number;',
  '}',
);
const range = (first: string, second: string): string =>
  lines(`export const ${first} = 1;`, `export const ${second} = 2;`);
const imported = (name: string): string =>
  lines(`import { ${name} } from '../shared/roles.ts';`, `export const allowed = ${name}('x');`);
const access = (name: string): string => lines(USE_TYPE, `export const read = (u: User): string => u.${name};`);
const key = (name: string): string => lines(USE_TYPE, `export const options: Options = { ${name}: 1 };`);
const pattern = (name: string): string =>
  lines(USE_TYPE, `export const read = ({ ${name}: n }: Options): number | undefined => n;`);
const importer = (first: string, second: string): string =>
  lines(`import { ${first}, ${second} } from '../shared/range.ts';`, `export const width = ${first} - ${second};`);
const untyped = (name: string): string => lines("const data = JSON.parse('{}');", `export const value = data.${name};`);

describe('english-conversion-identifiers/AC-40: a changed name still means the same declaration', () => {
  let run: CliResult = { status: null, output: '' };

  beforeAll(() => {
    const dir = makeProject({
      [ROLES]: roles,
      [TYPES]: types,
      [RANGE]: range('van', 'tot'),
      'src/api/import.ts': imported('hasRole'),
      'src/api/access.ts': access('naam'),
      'src/api/key.ts': key('aantal'),
      'src/api/pattern.ts': pattern('aantal'),
      'src/api/importer.ts': importer('van', 'tot'),
      'src/api/untyped.ts': untyped('aantal'),
    });
    const write = {
      [RANGE]: range('from', 'until'),
      'src/api/import.ts': imported('isMember'),
      'src/api/access.ts': access('name'),
      'src/api/key.ts': key('count'),
      'src/api/pattern.ts': pattern('count'),
      // The exporter pairs `van` with `from`; the importer pairs it with `until`.
      'src/api/importer.ts': importer('until', 'from'),
      'src/api/untyped.ts': untyped('count'),
    };
    commit(dir, { write }, TRAILER);
    run = runCli(dir, rangeFromBase(dir), '--require-trailer');
  }, SETUP_TIMEOUT);

  const found = (file: string, message: RegExp): string[] =>
    outputLines(run).filter((line) => line.includes(` ${file} A5: `) && message.test(line));
  const means = (next: string, old: string, at: string): RegExp =>
    new RegExp(`rename: line \\d+: "${next}" means ${at}:\\d+, "${old}" meant ${at}:\\d+$`);

  test.each([
    { what: 'an import', file: 'src/api/import.ts', next: 'isMember', old: 'hasRole', at: ROLES },
    { what: 'a property access', file: 'src/api/access.ts', next: 'name', old: 'naam', at: TYPES },
    { what: 'an object key', file: 'src/api/key.ts', next: 'count', old: 'aantal', at: TYPES },
    { what: 'a destructuring key', file: 'src/api/pattern.ts', next: 'count', old: 'aantal', at: TYPES },
  ])(
    'english-conversion-identifiers/AC-40: $what that goes to another name of the same type is red',
    ({ file, next, old, at }) => {
      expect(found(file, means(next, old, at)), run.output).not.toEqual([]);
      expect(run.status, run.output).toBe(1);
    },
  );

  test('english-conversion-identifiers/AC-40: an exporter and an importer that pair two names differently are red', () => {
    const message = /rename: line 1: "until" means src\/shared\/range\.ts:2, "van" meant src\/shared\/range\.ts:1$/;
    expect(found('src/api/importer.ts', message), run.output).not.toEqual([]);
    expect(
      outputLines(run).filter((line) => line.includes(` ${RANGE} `)),
      run.output,
    ).toEqual([]);
  });

  test('english-conversion-identifiers/AC-40: a changed property on untyped data is red', () => {
    const message = /rename: line 2: "aantal" -> "count" has no declaration that TypeScript knows$/;
    expect(found('src/api/untyped.ts', message), run.output).not.toEqual([]);
  });
});

describe('english-conversion-identifiers/AC-37: no export takes a name that the same run renames away', () => {
  const PAIR = 'src/shared/pair.ts';
  const LOW = 'src/shared/low.ts';
  const MIDDLE = 'src/shared/middle.ts';
  const LOCAL = 'src/api/local.ts';
  const one = (name: string): string => lines(`export const ${name} = 1;`);
  const local = (name: string): string => lines(`const ${name} = 3;`, `export const total = ${name} + 1;`);
  let run: CliResult = { status: null, output: '' };

  beforeAll(() => {
    const dir = makeProject({
      [PAIR]: range('first', 'second'),
      'src/api/reader.ts': lines("import { first } from '../shared/pair.ts';", 'export const value = first;'),
      [LOW]: one('low'),
      [MIDDLE]: one('middle'),
      [LOCAL]: local('seed'),
    });
    const write = {
      [PAIR]: range('second', 'first'),
      [LOW]: one('middle'),
      [MIDDLE]: one('high'),
      [LOCAL]: local('middle'),
    };
    commit(dir, { write }, TRAILER);
    run = runCli(dir, rangeFromBase(dir), '--require-trailer');
  }, SETUP_TIMEOUT);

  const taken = (file: string, message: RegExp): string[] =>
    outputLines(run).filter((line) => line.includes(` ${file} A5: `) && message.test(line));
  const takes = (old: string, next: string): string =>
    `"${old}" takes the name "${next}", which this run renames away$`;

  test.each([
    {
      what: 'two exports that trade places while their importer stays',
      file: PAIR,
      message: new RegExp(`rename: line \\d+: (${takes('first', 'second')}|${takes('second', 'first')})`),
    },
    {
      what: 'a chain of two exports across files',
      file: LOW,
      message: new RegExp(`rename: line 1: ${takes('low', 'middle')}`),
    },
  ])('english-conversion-identifiers/AC-37: $what is red', ({ file, message }) => {
    expect(taken(file, message), run.output).not.toEqual([]);
    expect(run.status, run.output).toBe(1);
  });

  test('english-conversion-identifiers/AC-37: a local variable may take a name that an export gives up', () => {
    expect(
      outputLines(run).filter((line) => line.includes(` ${LOCAL} `)),
      run.output,
    ).toEqual([]);
  });
});

describe('english-conversion-identifiers/AC-40: what the tool writes stays green', () => {
  const ROWS = 'src/shared/rows.ts';
  const BARREL = 'src/shared/barrel.ts';
  const LIMIT = 'src/shared/limit.ts';
  const OUTSIDE = 'starter/scripts/run.mjs';
  const PAGE = 'src/web/page.ts';
  const rows = (count: string, total: string): string =>
    lines(
      'export interface Row {',
      `  ${total}: number;`,
      '}',
      `export function ${count}(): number {`,
      '  return 1;',
      '}',
    );
  const barrel = (count: string): string => lines(`export { ${count} } from './rows.ts';`);
  const limit = (name: string): string => lines(`const ${name} = 5;`, `export { ${name} };`);
  const page = (count: string, total: string, max: string): string =>
    lines(
      `import { ${count} } from '../shared/barrel.ts';`,
      `import { ${max} } from '../shared/limit.ts';`,
      "import type { Row } from '../shared/rows.ts';",
      '',
      `export const row: Row = { ${total}: ${count}() + ${max} };`,
      `export const read = ({ ${total} }: Row): number => ${total};`,
    );
  const outside = (count: string): string =>
    lines(`import { ${count} } from '../../src/shared/rows.ts';`, `export const n = ${count}();`);
  let run: CliResult = { status: null, output: '' };
  let dir = '';
  let tool: CliResult = { status: null, output: '' };
  let checked: CliResult = { status: null, output: '' };

  beforeAll(() => {
    dir = makeProject({
      [ROWS]: rows('telRows', 'aantal'),
      [BARREL]: barrel('telRows'),
      [LIMIT]: limit('maximaal'),
      [PAGE]: page('telRows', 'aantal', 'maximaal'),
      [OUTSIDE]: outside('telRows'),
    });
    tool = runTool(dir, [
      { in: ROWS, old: 'telRows', new: 'countRows' },
      { in: ROWS, old: 'aantal', new: 'amount' },
      { in: LIMIT, old: 'maximaal', new: 'maximum' },
    ]);
    // A file outside typecheck changes with Edit.
    commit(dir, { write: { [OUTSIDE]: outside('countRows') } }, TRAILER);
    checked = typecheck(dir);
    run = runCli(dir, rangeFromBase(dir), '--require-trailer', '--names');
  }, SETUP_TIMEOUT);

  test('english-conversion-identifiers/AC-40: a re-export, an export list and a file outside typecheck are green', () => {
    expect(tool.status, tool.output).toBe(0);
    expect(read(dir, BARREL)).toBe(barrel('countRows'));
    expect(read(dir, LIMIT)).toBe(limit('maximum'));
    expect(checked.status, checked.output).toBe(0);
    expect(run.status, run.output).toBe(0);
  });

  test('english-conversion-identifiers/AC-40: --names prints the changed file outside typecheck, and no other', () => {
    expect(
      outputLines(run).filter((line) => line.includes(OUTSIDE)),
      run.output,
    ).not.toEqual([]);
    for (const file of [ROWS, BARREL, LIMIT, PAGE])
      expect(
        outputLines(run).filter((line) => line.includes(file)),
        run.output,
      ).toEqual([]);
  });
});
