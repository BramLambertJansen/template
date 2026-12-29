// Tests for A5 (rename compare) of docs/template/specs/english-conversion-tools.md, deel C, AC-11, and of
// docs/template/specs/english-conversion-identifiers.md, part A (AC-2, AC-3, AC-32, AC-37), which rewrites AC-11.
// API pinned in test/scripts/invariance-kit.ts (header): `renameCompare` of scripts/kit/invariance-checks.mjs.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import prettier from 'prettier';
import { afterEach, describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import {
  cleanUp,
  commit,
  fixture,
  loadChecks,
  makeRepo,
  rangeFromBase,
  ROOT,
  runCli,
  text,
  type Pair,
  type RenameEntry,
} from './invariance-kit.ts';

interface Fixture {
  entries: RenameEntry[];
  green: Pair[];
  red: Pair[];
}
const cases = unsafeCast<Fixture>(fixture('rename.json'), 'fixture file shape is fixed');

describe('english-conversion-tools/AC-11: A5 rename compare', () => {
  test.each(cases.green)('english-conversion-tools/AC-11: $name is green', async ({ old, new: next, file }) => {
    const checks = await loadChecks();
    const opts = { file: file ?? 'src/a.ts', entries: [] };
    expect(await checks.renameCompare(text(old), text(next), opts)).toEqual([]);
  });

  test.each(cases.red)('english-conversion-tools/AC-11: $name is red', async ({ old, new: next, file }) => {
    const checks = await loadChecks();
    const opts = { file: file ?? 'src/a.ts', entries: [] };
    const differences = await checks.renameCompare(text(old), text(next), opts);
    expect(differences.length, 'must be reported').toBeGreaterThan(0);
    for (const line of differences) expect(line).toMatch(/^rename: /);
  });

  // CHANGED (english-conversion-identifiers/AC-2, ADR 0135): an empty map made every identifier change red; A5 reads
  // the names from the diff now. The same holds for the four green cases of rename.json that carry `changed`.
  test('english-conversion-tools/AC-11: a rename needs no map', async () => {
    const checks = await loadChecks();
    const pair = cases.green[0];
    const differences = await checks.renameCompare(text(pair?.old ?? []), text(pair?.new ?? []), {
      file: 'src/a.ts',
      entries: [],
    });
    expect(differences).toEqual([]);
  });
});

describe('english-conversion-tools/AC-11: A5 shorthand properties and destructuring', () => {
  const compare = (old: string, next: string) =>
    loadChecks().then((checks) => checks.renameCompare(`${old}\n`, `${next}\n`, { file: 'src/a.ts', entries: [] }));

  // CHANGED (english-conversion-identifiers/AC-2): `{ aantal }` to `{ count }` was red under the map, now green.
  test('english-conversion-tools/AC-11: a shorthand property renamed to `{ count }` is green', async () => {
    expect(await compare('const aantal = 1;\nconst o = { aantal };', 'const count = 1;\nconst o = { count };')).toEqual(
      [],
    );
  });

  // CHANGED (english-conversion-identifiers/AC-2): the pattern `{ aantal }` to `{ count }` was red, now green.
  test('english-conversion-tools/AC-11: a destructured property renamed to `{ count }` is green', async () => {
    expect(await compare('const { aantal } = o;', 'const { count } = o;')).toEqual([]);
  });

  test('english-conversion-tools/AC-11: `{ aantal: aantal }` to `{ aantal: count }` is green', async () => {
    expect(
      await compare(
        'const aantal = 1;\nconst o = { aantal: aantal };',
        'const count = 1;\nconst o = { aantal: count };',
      ),
    ).toEqual([]);
  });

  test('english-conversion-tools/AC-11: an unchanged `{ aantal: a }` pattern is green (the property name is untouched)', async () => {
    expect(await compare('const { aantal: a } = o;', 'const { aantal: a } = o;')).toEqual([]);
  });

  test('english-conversion-tools/AC-11: a shorthand left unchanged while its binding is renamed is red', async () => {
    const differences = await compare(
      'const aantal = 1;\nconst o = { aantal };',
      'const count = 1;\nconst o = { aantal };',
    );
    expect(differences.length, 'the shorthand now refers to a name that is gone').toBeGreaterThan(0);
    // CHANGED (english-conversion-identifiers, "Visible text"): the message no longer names the shorthand.
    expect(differences.join('\n')).toContain('does not point to the declaration of "aantal"');
  });

  test('english-conversion-tools/AC-11: a destructuring shorthand left unchanged while its use is renamed is red', async () => {
    const differences = await compare('const { aantal } = o;\nuse(aantal);', 'const { aantal } = o;\nuse(count);');
    expect(differences.length, 'the destructured name is unchanged but its use was renamed').toBeGreaterThan(0);
  });

  test('english-conversion-tools/AC-11: a rest element renamed together with its use is green (a rest has no property key)', async () => {
    expect(await compare('const { ...aantal } = o;\nuse(aantal);', 'const { ...count } = o;\nuse(count);')).toEqual([]);
  });

  test('english-conversion-tools/AC-11: a rest element left unchanged while its use is renamed is red', async () => {
    const differences = await compare(
      'const { ...aantal } = o;\nuse(aantal);',
      'const { ...aantal } = o;\nuse(count);',
    );
    expect(differences.length, 'the rest binding is unchanged but its use was renamed').toBeGreaterThan(0);
  });
});

// --- part A of docs/template/specs/english-conversion-identifiers.md: A5 reads the renames from the diff ----------------
// `entries: []` throughout: A5 takes no names from the rename map (D1). A green case also proves that its new text is
// what Prettier writes here, so a red line never comes from a badly formatted sample.

type Lines = readonly string[];
const rename = async (old: Lines, next: Lines, file = 'src/a.ts') => {
  const checks = await loadChecks();
  return checks.renameCompare(text(old), text(next), { file, entries: [] });
};
async function formatted(lines: Lines, file = 'src/a.ts'): Promise<string> {
  const filepath = path.join(ROOT, file);
  return prettier.format(text(lines), { ...(await prettier.resolveConfig(filepath)), filepath });
}
async function expectGreen(old: Lines, next: Lines, file = 'src/a.ts'): Promise<void> {
  expect(await formatted(next, file), 'the sample is formatted').toBe(text(next));
  expect(await rename(old, next, file)).toEqual([]);
}
async function expectRed([old, next]: [Lines, Lines], line: RegExp | string, file = 'src/a.ts'): Promise<void> {
  const differences = await rename(old, next, file);
  expect(differences.join('\n'), 'differences').toMatch(line);
}

const RIJ_TYPE = "import type { Rij } from './rij.ts';";
const reader = (name: string): Lines => [
  RIJ_TYPE,
  'export function lees(rij: Rij): number {',
  `  const { ${name}: n } = rij;`,
  `  return n + rij.${name};`,
  '}',
  `export const leeg: Rij = { ${name}: 0 };`,
];

describe('english-conversion-identifiers/AC-2: a renamed property and the three shorthand forms are green', () => {
  test('english-conversion-identifiers/AC-2: a key, an access and a destructuring key of a type from another file', async () => {
    await expectGreen(reader('aantal'), reader('count'));
  });

  test('english-conversion-identifiers/AC-2: the old name stays on another type while this one is renamed', async () => {
    const both = (name: string): Lines => [
      "import type { Doos, Rij } from './rij.ts';",
      'export function som(a: Rij, b: Doos): number {',
      `  return a.${name} + b.aantal;`,
      '}',
    ];
    await expectGreen(both('aantal'), both('count'));
  });

  test('english-conversion-identifiers/AC-2: a type member, a class member and a method', async () => {
    const members = (amount: string, read: string): Lines => [
      'export interface Rij {',
      `  ${amount}: number;`,
      '}',
      'export class Teller {',
      `  ${amount} = 0;`,
      `  ${read}(): number {`,
      `    return this.${amount};`,
      '  }',
      '}',
    ];
    await expectGreen(members('aantal', 'lees'), members('count', 'read'));
  });

  test('english-conversion-identifiers/AC-2: a JSX attribute', async () => {
    const card = (name: string): Lines => [
      "import { Kaart } from './kaart.tsx';",
      `export const x = <Kaart ${name}="Naam" />;`,
    ];
    await expectGreen(card('titel'), card('title'), 'src/a.tsx');
  });

  const literal = (variable: string, entry: string): Lines => [
    `export function maak(${variable}: string): object {`,
    `  return { ${entry} };`,
    '}',
  ];
  const pattern = (entry: string, variable: string): Lines => [
    "import { bron } from './bron.ts';",
    `export const { ${entry} } = bron;`,
    `export const kop = ${variable}.length;`,
  ];
  test.each<[string, Lines, Lines]>([
    ['`{ naam }` to `{ name }`', literal('naam', 'naam'), literal('name', 'name')],
    ['`{ naam }` to `{ naam: name }`', literal('naam', 'naam'), literal('name', 'naam: name')],
    ['`{ naam }` to `{ name: naam }`', literal('naam', 'naam'), literal('naam', 'name: naam')],
    ['the pattern `{ naam }` to `{ name }`', pattern('naam', 'naam'), pattern('name', 'name')],
    ['the pattern `{ naam }` to `{ naam: name }`', pattern('naam', 'naam'), pattern('naam: name', 'name')],
    ['the pattern `{ naam }` to `{ name: naam }`', pattern('naam', 'naam'), pattern('name: naam', 'naam')],
  ])('english-conversion-identifiers/AC-2: %s is green', async (_form, old, next) => {
    await expectGreen(old, next);
  });

  test.each<[string, Lines, Lines]>([
    ['`{ name: name }`', literal('naam', 'naam'), literal('name', 'name: name')],
    ['`{ naam: naam }`', literal('naam', 'naam'), literal('naam', 'naam: naam')],
    ['a spread', literal('naam', 'naam'), literal('name', '...name')],
  ])('english-conversion-identifiers/AC-2: a shorthand written as %s is red', async (_form, old, next) => {
    await expectRed([old, next], /^rename: line \d+: /);
  });
});

const sum = (name: string, label: string, expression: string): Lines => [
  `export const ${name} = 1;`,
  `export const label = '${label}';`,
  `export const som = ${name} ${expression};`,
];
const noted = (note: string, name: string): Lines => [`// ${note}`, `export const ${name} = 1;`];

describe('english-conversion-identifiers/AC-3: a change beyond the renamed names is red', () => {
  test.each([
    { what: 'a string', next: sum('count', 'one', '+ 2'), found: `line 2: changed beyond a name: "'een'" -> "'one'"` },
    { what: 'a number', next: sum('count', 'een', '+ 3'), found: 'line 3: changed beyond a name: "2" -> "3"' },
    { what: 'an operator', next: sum('count', 'een', '- 2'), found: 'line 3: changed beyond a name: "+" -> "-"' },
  ])('english-conversion-identifiers/AC-3: a changed $what', async ({ next, found }) => {
    expect(await rename(sum('aantal', 'een', '+ 2'), next)).toContain(`rename: ${found}`);
  });

  test.each<[string, Lines, Lines]>([
    ['translated while no name changes', noted('de oude telling', 'x'), noted('the old count', 'x')],
    ['changed to another word than the pair', noted('aantal', 'aantal'), noted('amount', 'count')],
    ['changed inside a longer word', noted('aantallen', 'aantal'), noted('counts', 'count')],
  ])('english-conversion-identifiers/AC-3: a comment %s', async (_what, old, next) => {
    await expectRed([old, next], /^rename: line 1: comment changed beyond a renamed name: ".+" -> ".+"$/m);
  });

  test('english-conversion-identifiers/AC-3: a comment word that follows a renamed name is green', async () => {
    await expectGreen(noted('The aantal of rows.', 'aantal'), noted('The count of rows.', 'count'));
  });

  test('english-conversion-identifiers/AC-3: JSDoc names and types that follow a renamed name are green in .mjs', async () => {
    const jsdoc = (type: string, name: string): Lines => [
      `/** @typedef {{ n: number }} ${type} */`,
      '',
      `/** @param {${type}} ${name} */`,
      `export function lees(${name}) {`,
      `  return ${name}.n;`,
      '}',
    ];
    await expectGreen(jsdoc('Regel', 'regel'), jsdoc('Row', 'row'), 'scripts/a.mjs');
  });

  const call = (name: string): Lines => [
    "import { optellen } from './optellen.ts';",
    `const ${name} = 5;`,
    `export const resultaat = optellen(eersteWaarde, tweedeWaarde, derdeWaarde, vierdeWaarde, ${name});`,
  ];
  const LONG = 'theFifthValueWithAVeryLongName';
  const wrapped: Lines = [
    ...call(LONG).slice(0, 2),
    'export const resultaat = optellen(',
    '  eersteWaarde,',
    '  tweedeWaarde,',
    '  derdeWaarde,',
    '  vierdeWaarde,',
    `  ${LONG},`,
    ');',
  ];

  test('english-conversion-identifiers/AC-3: a line that Prettier wraps after a longer name is green', async () => {
    await expectGreen(call('n'), wrapped);
  });

  test('english-conversion-identifiers/AC-3: a file that Prettier ignores is compared without formatting', async () => {
    const file = 'rails/hooks/a.mjs';
    expect(await rename(call('n'), call(LONG), file)).toEqual([]);
    await expectRed([call('n'), wrapped], /^rename: line \d+: /, file);
  });
});

const added = (name: string, use: string, parameter = 'b'): Lines => [
  `const ${name} = 1;`,
  `export function toon(${parameter}: number): number {`,
  `  return ${use} + ${parameter};`,
  '}',
];

describe('english-conversion-identifiers/AC-32: variables, types and imports keep their declaration', () => {
  test('english-conversion-identifiers/AC-32: one reference to a variable that keeps the old name is red', async () => {
    await expectRed(
      [added('aantal', 'aantal'), added('count', 'aantal')],
      'does not point to the declaration of "aantal"',
    );
  });

  test('english-conversion-identifiers/AC-32: one reference to a type that keeps the old name is red', async () => {
    const typed = (type: string, use: string): Lines => [
      `export interface ${type} {`,
      '  n: number;',
      '}',
      `export const leeg: ${use} = { n: 0 };`,
    ];
    await expectRed([typed('Regel', 'Regel'), typed('Row', 'Regel')], 'does not point to the declaration of "Regel"');
  });

  test('english-conversion-identifiers/AC-32: one reference to an import that keeps the old name is red', async () => {
    const imported = (name: string, use: string): Lines => [
      `import { ${name} } from './b.ts';`,
      `export const x = ${use}();`,
    ];
    await expectRed([imported('tel', 'tel'), imported('count', 'tel')], 'does not point to the declaration of "tel"');
  });

  test('english-conversion-identifiers/AC-32: a new name caught by another declaration in scope is red', async () => {
    await expectRed(
      [added('aantal', 'aantal', 'count'), added('count', 'count', 'count')],
      /^rename: line 3: "count" does not point to the declaration of "aantal"$/m,
    );
  });

  test('english-conversion-identifiers/AC-32: a changed global is red', async () => {
    const global = (name: string): Lines => [`export const x = ${name}({ n: 1 });`];
    const differences = await rename(global('structuredClone'), global('deepCopy'));
    expect(differences.join('\n')).toMatch(/^rename: line 1: /);
    expect(differences.join('\n')).toContain('deepCopy');
    expect(differences.join('\n')).toContain('structuredClone');
  });

  test('english-conversion-identifiers/AC-32: a global caught by a renamed declaration is red', async () => {
    const copy = (name: string): Lines => [
      `const ${name} = (n: number): number => n;`,
      `export const x = structuredClone(${name}(1));`,
    ];
    await expectRed([copy('kopie'), copy('structuredClone')], 'does not point to the declaration of "structuredClone"');
  });

  test('english-conversion-identifiers/AC-32: a JSDoc type that keeps the old name in .mjs is red', async () => {
    const typed = (type: string, use: string): Lines => [
      `/** @typedef {{ n: number }} ${type} */`,
      '',
      `/** @param {${use}} row */`,
      'export function lees(row) {',
      '  return row.n;',
      '}',
    ];
    await expectRed(
      [typed('Regel', 'Regel'), typed('Row', 'Regel')],
      'does not point to the declaration of "Regel"',
      'scripts/a.mjs',
    );
  });

  test('english-conversion-identifiers/AC-32: the same new name in two separate functions is green', async () => {
    const twice = (first: string, second: string): Lines => [
      `export function a(${first}: number): number {`,
      `  return ${first};`,
      '}',
      `export function b(${second}: number): number {`,
      `  return ${second};`,
      '}',
    ];
    await expectGreen(twice('aantal', 'getal'), twice('count', 'count'));
  });
});

const span = (from: string, to: string, access: string): Lines => [
  `export function maak(${from}: number, ${to}: number) {`,
  `  return { ${from}, ${to} };`,
  '}',
  `export const start = maak(1, 2).${access};`,
];
const pair = (first: string, second: string): Lines => [
  "import type { Bereik } from './bereik.ts';",
  'export function lees(a: Bereik): number {',
  `  return a.${first} + a.${second};`,
  '}',
];

describe('english-conversion-identifiers/AC-37: no property is swapped or split', () => {
  test('english-conversion-identifiers/AC-37: `{ van, tot }` to `{ from, to }` with the access to match is green', async () => {
    await expectGreen(span('van', 'tot', 'van'), span('from', 'to', 'from'));
  });

  test('english-conversion-identifiers/AC-37: `{ van, tot }` to `{ from, to }` with `x.van` to `x.to` is red', async () => {
    await expectRed(
      [span('van', 'tot', 'van'), span('from', 'to', 'to')],
      /^rename: line 4: property "van" becomes both "from" and "to"$/m,
    );
  });

  test('english-conversion-identifiers/AC-37: two old property names that become one new name are red', async () => {
    await expectRed(
      [pair('van', 'begin'), pair('from', 'from')],
      /^rename: line 3: properties "van" and "begin" both become "from"$/m,
    );
  });

  test('english-conversion-identifiers/AC-37: two imported names that trade places everywhere are red', async () => {
    const imported = (first: string, second: string): Lines => [
      `import { ${first}, ${second} } from './bereik.ts';`,
      `export const lengte = ${second}() - ${first}();`,
    ];
    await expectRed(
      [imported('van', 'tot'), imported('tot', 'van')],
      /^rename: line 1: "(van" takes the name "tot|tot" takes the name "van)", which this file renames away$/m,
    );
  });

  test('english-conversion-identifiers/AC-37: two properties of a type from another file that trade places are red', async () => {
    await expectRed(
      [pair('van', 'tot'), pair('tot', 'van')],
      /^rename: line 3: "(van" takes the name "tot|tot" takes the name "van)", which this file renames away$/m,
    );
  });

  test('english-conversion-identifiers/AC-37: a local variable may take the name another scope gave up', async () => {
    const scopes = (first: string, second: string): Lines => [
      `export function a(${first}: number): number {`,
      `  return ${first};`,
      '}',
      `export function b(${second}: number): number {`,
      `  return ${second};`,
      '}',
    ];
    await expectGreen(scopes('aantal', 'getal'), scopes('count', 'aantal'));
  });
});

describe('english-conversion-identifiers/AC-3: a comment pair comes from the whole run', () => {
  afterEach(cleanUp);
  const PRETTIER = readFileSync(path.join(ROOT, '.prettierrc.json'), 'utf8');
  const files = { '.prettierrc.json': PRETTIER, 'src/a.ts': 'export const aantal = 1;\n', 'src/b.ts': '// aantal\n' };
  const TRAILER = 'Invariance: rename: aantal to count';

  test('english-conversion-identifiers/AC-3: a comment in another file or commit of the run follows the pair', () => {
    const dir = makeRepo(files);
    commit(dir, { write: { 'src/a.ts': 'export const count = 1;\n' } }, TRAILER);
    commit(dir, { write: { 'src/b.ts': '// count\n' } }, TRAILER);
    const run = runCli(dir, rangeFromBase(dir), '--require-trailer');
    expect(run.status, run.output).toBe(0);
  });

  test('english-conversion-identifiers/AC-3: a comment word that no code of the run renames is red', () => {
    const dir = makeRepo(files);
    const sha = commit(dir, { write: { 'src/b.ts': '// count\n' } }, TRAILER);
    const run = runCli(dir, rangeFromBase(dir), '--require-trailer');
    expect(run.output).toContain(
      `${sha} src/b.ts A5: rename: line 1: comment changed beyond a renamed name: "aantal" -> "count"`,
    );
    expect(run.status, run.output).toBe(1);
  });
});
