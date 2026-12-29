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
const attribute = (name: string): string =>
  lines(
    'function K(_: { naam?: number; name?: number }): null {',
    '  return null;',
    '}',
    `export const k = <K ${name}={1} />;`,
  );
const union = (name: string): string =>
  lines(
    "type Shape = { kind: 'a'; aantal?: number; count?: number } | { kind: 'b'; other: number };",
    `export const shape: Shape = { kind: 'a', ${name}: 1 };`,
  );
const passed = (name: string): string => lines(`export { ${name} } from '../shared/roles.ts';`);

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
      'src/web/attribute.tsx': attribute('naam'),
      'src/api/union.ts': union('aantal'),
      'src/api/passed.ts': passed('hasRole'),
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
      'src/web/attribute.tsx': attribute('name'),
      'src/api/union.ts': union('count'),
      'src/api/passed.ts': passed('isMember'),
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
    { what: 'a JSX attribute', file: 'src/web/attribute.tsx', next: 'name', old: 'naam', at: 'src/web/attribute.tsx' },
    {
      what: 'a key that fills a union',
      file: 'src/api/union.ts',
      next: 'count',
      old: 'aantal',
      at: 'src/api/union.ts',
    },
    { what: 'a re-export', file: 'src/api/passed.ts', next: 'isMember', old: 'hasRole', at: ROLES },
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

describe('english-conversion-identifiers/AC-35: a changed key that no type knows is marked', () => {
  const RECORD = 'src/api/record.ts';
  const PARAMETER = 'src/api/parameter.ts';
  const INFERRED = 'src/api/inferred.ts';
  const record = (name: string): string => lines(`export const counts: Record<string, number> = { ${name}: 1 };`);
  const parameter = (name: string): string =>
    lines('declare function send(body: any): void;', `send({ ${name}: 1 });`, 'export {};');
  const inferred = (name: string): string => lines(`const row = { ${name}: 1 };`, `export const read = row.${name};`);
  let plain: CliResult = { status: null, output: '' };
  let named: CliResult = { status: null, output: '' };

  beforeAll(() => {
    const dir = makeProject({
      [RECORD]: record('aantal'),
      [PARAMETER]: parameter('totaal'),
      [INFERRED]: inferred('maximaal'),
      // Every referenced project needs a file of its own; the web project holds src/shared.
      'src/shared/unit.ts': lines('export const unit = 1;'),
    });
    const write = { [RECORD]: record('count'), [PARAMETER]: parameter('total'), [INFERRED]: inferred('maximum') };
    commit(dir, { write }, TRAILER);
    plain = runCli(dir, rangeFromBase(dir), '--require-trailer');
    named = runCli(dir, rangeFromBase(dir), '--require-trailer', '--names');
  }, SETUP_TIMEOUT);

  const pair = (old: string, next: string): string =>
    outputLines(named).find((line) => line.includes(`"${old}" -> "${next}"`)) ?? '';

  test.each([
    { what: 'a `Record`', old: 'aantal', next: 'count' },
    { what: 'an `any` parameter', old: 'totaal', next: 'total' },
  ])('english-conversion-identifiers/AC-35: a changed key that fills $what is marked', ({ old, next }) => {
    expect(pair(old, next), named.output).toContain('mark');
  });

  test('english-conversion-identifiers/AC-35: a key of a literal with an inferred type has no mark', () => {
    expect(pair('maximaal', 'maximum'), named.output).toContain('file(s)');
    expect(pair('maximaal', 'maximum'), named.output).not.toContain('mark');
  });

  test('english-conversion-identifiers/AC-35: the mark for an unknown key leaves the exit code', () => {
    expect([plain.status, named.status], named.output).toEqual([0, 0]);
  });
});

describe('english-conversion-identifiers/AC-40: a key in an assignment that takes an object apart', () => {
  const SPAN = 'src/shared/span.ts';
  const span = lines(
    'export interface Span {',
    '  van: number;',
    '  tot: number;',
    '}',
    'export const span: Span = { van: 1, tot: 2 };',
    'export const spans: Span[] = [span];',
    'export const box: { inner: Span } = { inner: span };',
  );
  const from = (name: string, ...rest: string[]): string =>
    lines(`import { ${name} } from '../shared/span.ts';`, '', ...rest, 'export {};');
  const forms = [
    {
      what: 'a named target',
      file: 'src/api/named.ts',
      code: (key: string) => from('span', 'let a = 0;', `({ ${key}: a } = span);`),
    },
    {
      what: 'a shorthand target',
      file: 'src/api/short.ts',
      code: (key: string) => from('span', `let ${key} = 0;`, `({ ${key} } = span);`),
    },
    {
      what: 'a nested pattern',
      file: 'src/api/nested.ts',
      code: (key: string) => from('box', 'let a = 0;', '({', `  inner: { ${key}: a },`, '} = box);'),
    },
    {
      what: 'a `for … of` pattern',
      file: 'src/api/loop.ts',
      code: (key: string) => from('spans', 'let a = 0;', `for ({ ${key}: a } of spans) a += 1;`),
    },
    {
      what: 'a nested pattern with a default',
      file: 'src/api/default.ts',
      code: (key: string) =>
        from('box', 'let a = 0;', '({', `  inner: { ${key}: a } = { van: 1, tot: 2 },`, '} = box);'),
    },
    {
      what: 'a pattern in an array',
      file: 'src/api/list.ts',
      code: (key: string) => from('spans', 'let a = 0;', `[{ ${key}: a }] = spans;`),
    },
  ];
  let run: CliResult = { status: null, output: '' };

  beforeAll(() => {
    const dir = makeProject({
      [SPAN]: span,
      ...Object.fromEntries(forms.map(({ file, code }) => [file, code('van')])),
    });
    commit(dir, { write: Object.fromEntries(forms.map(({ file, code }) => [file, code('tot')])) }, TRAILER);
    run = runCli(dir, rangeFromBase(dir), '--require-trailer');
  }, SETUP_TIMEOUT);

  test.each(forms)(
    'english-conversion-identifiers/AC-40: $what that reads another property of the same type is red',
    ({ file }) => {
      const named = outputLines(run).filter(
        (line) => line.includes(` ${file} A5: rename: line `) && line.includes('"van"') && line.includes('"tot"'),
      );
      expect(named, run.output).not.toEqual([]);
      expect(run.status, run.output).toBe(1);
    },
  );
});

describe('english-conversion-identifiers/AC-40: a correct rename through an assignment or an export is green', () => {
  const RUN = 'src/shared/run.ts';
  const ASSIGN = 'src/api/assign.ts';
  const SOURCE = 'src/shared/source.ts';
  const TAKEN = 'src/shared/taken.ts';
  const IMPORTER = 'src/api/importer.ts';
  const runner = (failed: string): string =>
    lines(`export const run = (): Promise<{ ${failed}: number }> => Promise.resolve({ ${failed}: 1 });`);
  const assign = (failed: string): string =>
    lines(
      "import { run } from '../shared/run.ts';",
      '',
      'export async function count(): Promise<number> {',
      '  let x = 0;',
      `  ({ ${failed}: x } = await run());`,
      '  return x;',
      '}',
    );
  const taken = (pattern: string): string =>
    lines("import { source } from './source.ts';", '', `export const { ${pattern} } = source;`);
  const importing = (name: string): string =>
    lines(`import { ${name} } from '../shared/taken.ts';`, `export const value = ${name};`);
  let run: CliResult = { status: null, output: '' };

  beforeAll(() => {
    const dir = makeProject({
      [RUN]: runner('mislukt'),
      [ASSIGN]: assign('mislukt'),
      [SOURCE]: lines("export const source = { naam: 'a' };"),
      [TAKEN]: taken('naam'),
      [IMPORTER]: importing('naam'),
    });
    const write = {
      [RUN]: runner('failed'),
      [ASSIGN]: assign('failed'),
      [TAKEN]: taken('naam: name'),
      [IMPORTER]: importing('name'),
    };
    commit(dir, { write }, TRAILER);
    run = runCli(dir, rangeFromBase(dir), '--require-trailer');
  }, SETUP_TIMEOUT);

  test.each([
    { what: 'a rename through an assignment of an awaited result', files: [RUN, ASSIGN] },
    { what: 'an exported destructured name with its importer', files: [TAKEN, IMPORTER] },
  ])('english-conversion-identifiers/AC-40: $what is green', ({ files }) => {
    expect(
      outputLines(run).filter((line) => files.some((file) => line.includes(` ${file} `))),
      run.output,
    ).toEqual([]);
  });

  test('english-conversion-identifiers/AC-40: both together exit 0', () => {
    expect(run.status, run.output).toBe(0);
  });
});

// The node project of this tsconfig matches no file, so nothing it should prove or rename is loaded.
const EMPTY_PROJECT = JSON.stringify({
  compilerOptions: { module: 'ESNext', moduleResolution: 'bundler', allowImportingTsExtensions: true, noEmit: true },
  include: ['zzz-none'],
});

describe('english-conversion-identifiers/AC-42: a referenced tsconfig that matches no file', () => {
  const FILE = 'src/shared/total.ts';
  const total = (name: string): string => lines(`export const ${name} = 1;`);

  test(
    'english-conversion-identifiers/AC-42: the tool refuses it and writes nothing',
    () => {
      const dir = makeProject({ [FILE]: total('aantal'), 'tsconfig.node.json': `${EMPTY_PROJECT}\n` });
      const run = runTool(dir, [{ in: FILE, old: 'aantal', new: 'count' }]);
      expect(run.output).toContain('tsconfig.node.json');
      expect([1, 2], run.output).toContain(run.status);
      expect(read(dir, FILE)).toBe(total('aantal'));
    },
    SETUP_TIMEOUT,
  );

  test(
    'english-conversion-identifiers/AC-41: check:invariance says so and is not green',
    () => {
      const dir = makeProject({ [FILE]: total('aantal'), 'tsconfig.node.json': `${EMPTY_PROJECT}\n` });
      commit(dir, { write: { [FILE]: total('count') } }, TRAILER);
      const run = runCli(dir, rangeFromBase(dir), '--require-trailer');
      expect(run.output).toContain('tsconfig.node.json');
      expect(run.status, run.output).not.toBe(0);
    },
    SETUP_TIMEOUT,
  );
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
  // A declaring file with a shorthand before the declarations: written by hand, its names move one place up.
  const BASE = 'src/shared/base.ts';
  const SHAPE = 'src/shared/shape.ts';
  const READER = 'src/api/reader.ts';
  const shape = (entry: string, key: string): string =>
    lines(
      "import { naam } from './base.ts';",
      `export const sample = (): Shape => ({ ${entry} });`,
      'export interface Shape {',
      `  ${key}: string;`,
      '}',
    );
  const reader = (key: string): string =>
    lines("import type { Shape } from '../shared/shape.ts';", `export const read = (s: Shape): string => s.${key};`);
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
      [BASE]: lines("export const naam = 'a';"),
      [SHAPE]: shape('naam', 'naam'),
      [READER]: reader('naam'),
    });
    tool = runTool(dir, [
      { in: ROWS, old: 'telRows', new: 'countRows' },
      { in: ROWS, old: 'aantal', new: 'amount' },
      { in: LIMIT, old: 'maximaal', new: 'maximum' },
    ]);
    // A file outside typecheck changes with Edit.
    const write = {
      [OUTSIDE]: outside('countRows'),
      [SHAPE]: shape('name: naam', 'name'),
      [READER]: reader('name'),
    };
    commit(dir, { write }, TRAILER);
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

  test('english-conversion-identifiers/AC-40: a declaring file with a shorthand before the declaration is green', () => {
    expect(
      outputLines(run).filter((line) => line.includes(' A5: ')),
      run.output,
    ).toEqual([]);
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
