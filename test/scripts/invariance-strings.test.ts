// Tests for part A of docs/template/specs/english-conversion-strings.md, check rules 1 and 2: the `strings` kind of
// `check:invariance` (AC-1 code files, AC-2 references inside a literal, AC-3 other file types). The many small cases
// call `stringsCompare` of scripts/kit/invariance-strings.mjs directly; a few run the CLI in a temporary repo. Lines
// are asserted on their stable prefix only. Dutch samples live in
// test/scripts/fixtures/english-conversion/strings-tools/strings.json (D14). A missing module is a failed assertion.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import {
  ROOT,
  cleanUp,
  commit,
  loadChecks,
  makeRepo,
  rangeFromBase,
  runCli,
  text,
  type CliResult,
  type RenameEntry,
} from './invariance-kit.ts';

type Expectation = 'green' | 'unchecked' | string[];
interface CompareCase {
  id: string;
  ac: number;
  name: string;
  file: string;
  old: string[];
  new: string[];
  prefixes?: RenameEntry[];
  expect: Expectation;
}
interface Variant {
  file: string;
  old: string[];
  kept: string[];
  changed: string[];
}
interface StringsFixture {
  compare: CompareCase[];
  scriptPrefix: Variant;
}
type StringsCompare = (
  oldText: string,
  newText: string,
  opts: { file: string; prefixes?: RenameEntry[] },
) => string[] | null;

const FIXTURE = path.join(import.meta.dirname, 'fixtures/english-conversion/strings-tools/strings.json');
const f = unsafeCast<StringsFixture>(JSON.parse(readFileSync(FIXTURE, 'utf8')), 'fixture file shape is fixed');
const STRINGS_MODULE = path.join(ROOT, 'scripts/kit/invariance-strings.mjs');
const TRAILER = 'Invariance: strings: translate strings';

afterEach(cleanUp);

async function loadStringsCompare(): Promise<StringsCompare> {
  expect(
    existsSync(STRINGS_MODULE),
    'scripts/kit/invariance-strings.mjs does not exist yet (spec english-conversion-strings part A)',
  ).toBe(true);
  const mod = unsafeCast<Record<string, unknown>>(await import(pathToFileURL(STRINGS_MODULE).href), 'dynamic import');
  expect(typeof mod.stringsCompare, 'invariance-strings.mjs does not export stringsCompare').toBe('function');
  return unsafeCast<StringsCompare>(mod.stringsCompare, 'shape checked above');
}

const casesOf = (ac: number): CompareCase[] => f.compare.filter((item) => item.ac === ac);
const greenOf = (ac: number): CompareCase[] => casesOf(ac).filter((item) => item.expect === 'green');
const redOf = (ac: number): CompareCase[] => casesOf(ac).filter((item) => Array.isArray(item.expect));
const prefixesOf = (item: CompareCase): string[] => (Array.isArray(item.expect) ? item.expect : []);

function byId(id: string): CompareCase {
  const found = f.compare.find((item) => item.id === id);
  expect(found, `fixture case ${id} exists`).toBeDefined();
  return found ?? { id, ac: 0, name: '', file: '', old: [], new: [], expect: 'green' };
}

/** stringsCompare over one fixture case. */
async function compare(item: CompareCase): Promise<string[] | null> {
  const stringsCompare = await loadStringsCompare();
  return stringsCompare(text(item.old), text(item.new), { file: item.file, prefixes: item.prefixes ?? [] });
}

/** Whether some difference starts with one of the expected prefixes. */
function startsWithOne(differences: readonly string[], prefixes: readonly string[]): boolean {
  return differences.some((difference) => prefixes.some((prefix) => difference.startsWith(prefix)));
}

async function expectRed(item: CompareCase): Promise<void> {
  const differences = await compare(item);
  expect(differences, `${item.file}: a file type with a check returns a list`).not.toBeNull();
  const label = `expected a difference starting with ${prefixesOf(item).join(' or ')}; got ${JSON.stringify(differences)}`;
  expect(startsWithOne(differences ?? [], prefixesOf(item)), label).toBe(true);
}

interface Run extends CliResult {
  sha: string;
}

/** A repo whose base holds the old side of `items` (and `extra`) and one `strings` commit with their new side. */
function cliRun(items: readonly CompareCase[], extra: Record<string, string> = {}, map: RenameEntry[] = []): Run {
  const before = Object.fromEntries(items.map((item) => [item.file, text(item.old)]));
  const after = Object.fromEntries(items.map((item) => [item.file, text(item.new)]));
  const dir = makeRepo({ ...before, ...extra }, map);
  const sha = commit(dir, { write: after }, TRAILER);
  return { ...runCli(dir, rangeFromBase(dir), '--require-trailer'), sha };
}

const line = (sha: string, file: string, rest: string): string => `${sha} ${file} ${rest}`;

describe('english-conversion-strings/AC-1: string literals of a code file under `strings`', () => {
  test.each(greenOf(1))('english-conversion-strings/AC-1: $name reports nothing', async (item) => {
    expect(await compare(item)).toEqual([]);
  });

  test.each(redOf(1))('english-conversion-strings/AC-1: $name is an A4 difference', async (item) => {
    await expectRed(item);
  });

  test('english-conversion-strings/AC-1: the CLI exits 0 for a commit that only translates literals, template parts, test names and regex bodies', () => {
    const run = cliRun(greenOf(1));
    expect(run.status, run.output).toBe(0);
    expect(run.output).not.toContain(run.sha);
  });

  test('english-conversion-strings/AC-1: the CLI names a changed token as an A4 tokens line and exits 1', () => {
    const item = byId('token');
    const run = cliRun([item]);
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(line(run.sha, item.file, 'A4: tokens:'));
  });

  test('english-conversion-strings/AC-1: the CLI names changed JSX text as UI text and exits 1', () => {
    const item = byId('jsx');
    const run = cliRun([item]);
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(line(run.sha, item.file, 'A4: JSX text is UI text (spec ui-language)'));
  });

  test('english-conversion-strings/AC-1: the CLI names changed regex flags and exits 1', () => {
    const item = byId('flags');
    const run = cliRun([item]);
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(line(run.sha, item.file, 'A4: regex flags changed: "u" -> "iu"'));
  });
});

// Prettier side effects of a translated literal's new length or content: a trailing comma added or dropped before a
// closing `)`, `]` or `}`, and a switch between `"…"` and `'…'`. Only these two pass under `strings`; an array hole, a
// template literal, a real token change next to a reflow and a non-trailing comma stay differences, and kind `comments`
// (tokenCompare with references) stays byte-strict. Samples are neutral English: the subject is not Dutch input (D14).
interface ReflowCase {
  name: string;
  old: string;
  new: string;
}

const REFLOW_GREEN: ReflowCase[] = [
  {
    name: 'a call that collapses to one line and drops its trailing comma',
    old: "f(\n  'a long sample sentence that no longer fits on a single line of eighty columns',\n  x,\n);",
    new: "f('short', x);",
  },
  {
    name: 'a call that breaks over lines and gains a trailing comma',
    old: "f('short', x);",
    new: "f(\n  'a long sample sentence that no longer fits on a single line of eighty columns',\n  x,\n);",
  },
  {
    name: 'an array that collapses to one line and drops its trailing comma',
    old: "const a = [\n  'a long sample sentence that no longer fits on a single line of eighty columns',\n  x,\n];",
    new: "const a = ['short', x];",
  },
  {
    name: 'an array that breaks over lines and gains a trailing comma',
    old: "const a = ['short', x];",
    new: "const a = [\n  'a long sample sentence that no longer fits on a single line of eighty columns',\n  x,\n];",
  },
  {
    name: 'an object literal that collapses to one line and drops its trailing comma',
    old: "const o = {\n  label: 'a long sample sentence that no longer fits on a single line of eighty columns',\n  x,\n};",
    new: "const o = { label: 'short', x };",
  },
  {
    name: 'an object literal that breaks over lines and gains a trailing comma',
    old: "const o = { label: 'short', x };",
    new: "const o = {\n  label: 'a long sample sentence that no longer fits on a single line of eighty columns',\n  x,\n};",
  },
  {
    name: 'a double-quoted literal with an apostrophe that becomes single-quoted',
    old: 'const s = "the turn\'s text";',
    new: "const s = 'turn text';",
  },
  {
    name: 'a single-quoted literal that becomes double-quoted with an apostrophe',
    old: "const s = 'plain';",
    new: 'const s = "it\'s plain";',
  },
];

const REFLOW_RED: ReflowCase[] = [
  { name: 'a string literal that becomes a template literal', old: "const s = 'text';", new: 'const s = `text`;' },
  { name: 'a template literal that becomes a string literal', old: 'const s = `text`;', new: "const s = 'text';" },
  { name: 'an array hole `[a,,]` that becomes `[a]`', old: 'const a = [x, ,];', new: 'const a = [x];' },
  { name: 'an array hole `[a,,]` that becomes `[a,]`', old: 'const a = [x, ,];', new: 'const a = [x,];' },
  { name: 'an array hole `[,]` that becomes `[]`', old: 'const a = [,];', new: 'const a = [];' },
  {
    name: 'a dropped trailing comma together with a removed argument',
    old: "f(\n  'a long sample sentence that no longer fits on a single line of eighty columns',\n  x,\n  y,\n);",
    new: "f('short', x);",
  },
  {
    name: 'a dropped trailing comma together with a renamed argument',
    old: "f(\n  'a long sample sentence that no longer fits on a single line of eighty columns',\n  x,\n);",
    new: "f('short', y);",
  },
  {
    name: 'a removed comma and element that are not trailing',
    old: "const a = ['text', x];",
    new: "const a = ['text'];",
  },
  {
    name: 'a removed non-trailing comma inside a call when only the last one may go',
    old: "f('text', g(x, y), z);",
    new: "f('text', g(x), z);",
  },
];

async function stringsOn(item: ReflowCase): Promise<string[] | null> {
  const stringsCompare = await loadStringsCompare();
  return stringsCompare(`${item.old}\n`, `${item.new}\n`, { file: 'src/a.ts', prefixes: [] });
}

describe('english-conversion-strings/AC-1: Prettier reflow of a translated literal under `strings`', () => {
  test.each(REFLOW_GREEN)('english-conversion-strings/AC-1: $name reports nothing', async (item) => {
    expect(await stringsOn(item)).toEqual([]);
  });

  test.each(REFLOW_RED)('english-conversion-strings/AC-1: $name is an A4 tokens difference', async (item) => {
    const differences = await stringsOn(item);
    expect(differences, 'a .ts file has a check under `strings`').not.toBeNull();
    const label = `expected a difference starting with tokens:; got ${JSON.stringify(differences)}`;
    expect(startsWithOne(differences ?? [], ['tokens:']), label).toBe(true);
  });

  // Pure reflows without a literal text change, so only the comma or the delimiter can make these red.
  const PURE_REFLOW: ReflowCase[] = [
    { name: 'a dropped trailing comma in a call', old: 'f(\n  x,\n  y,\n);', new: 'f(x, y);' },
    { name: 'an added trailing comma in an array', old: 'const a = [x, y];', new: 'const a = [\n  x,\n  y,\n];' },
    { name: 'a dropped trailing comma in an object', old: 'const o = {\n  x,\n  y,\n};', new: 'const o = { x, y };' },
    {
      name: 'a double-quoted literal that becomes single-quoted',
      old: 'const s = "plain";',
      new: "const s = 'plain';",
    },
    {
      name: 'a single-quoted literal that becomes double-quoted',
      old: "const s = 'plain';",
      new: 'const s = "plain";',
    },
  ];

  test.each(PURE_REFLOW)('english-conversion-strings/AC-1: $name reports nothing under `strings`', async (item) => {
    expect(await stringsOn(item)).toEqual([]);
  });

  test('english-conversion-strings/AC-1: a binding-pattern hole `[a, ,]` that becomes `[a]` stays red', async () => {
    const differences = await stringsOn({ name: '', old: 'const [x, ,] = y;', new: 'const [x] = y;' });
    expect(startsWithOne(differences ?? [], ['tokens:'])).toBe(true);
  });

  test('english-conversion-strings/AC-1: an object inside a template substitution may lose its trailing comma', async () => {
    expect(await stringsOn({ name: '', old: 'const s = `${f({ x, })}`;', new: 'const s = `${f({ x })}`;' })).toEqual(
      [],
    );
  });

  test('english-conversion-strings/AC-1: a directive after a dropped trailing comma stays at its place', async () => {
    const old = "f(\n  'a long sample sentence',\n  x,\n);\n// @ts-expect-error\ng();";
    expect(await stringsOn({ name: '', old, new: "f('short', x);\n// @ts-expect-error\ng();" })).toEqual([]);
  });

  test('english-conversion-strings/AC-1: a directive moved past a dropped trailing comma stays red', async () => {
    const old = "// @ts-expect-error\nf(\n  'a long sample sentence',\n  x,\n);\ng();";
    const differences = await stringsOn({ name: '', old, new: "f('short', x);\n// @ts-expect-error\ng();" });
    expect(startsWithOne(differences ?? [], ['directive'])).toBe(true);
  });

  test('english-conversion-strings/AC-1: a JSX attribute switching its quotes reports nothing', async () => {
    const stringsCompare = await loadStringsCompare();
    const options = { file: 'src/a.tsx', prefixes: [] };
    expect(stringsCompare('const e = <B title="it\'s" />;\n', "const e = <B title='its' />;\n", options)).toEqual([]);
  });

  test.each(PURE_REFLOW)(
    'english-conversion-strings/AC-1: under kind `comments` $name stays a tokens difference',
    async (item) => {
      const checks = await loadChecks();
      const differences = checks.tokenCompare(`${item.old}\n`, `${item.new}\n`, { file: 'src/a.ts', references: true });
      const label = `expected a difference starting with tokens:; got ${JSON.stringify(differences)}`;
      expect(startsWithOne(differences, ['tokens:']), label).toBe(true);
    },
  );
});

describe('english-conversion-strings/AC-2: references, placeholders, symbols and prefixes inside a literal', () => {
  test.each(greenOf(2))('english-conversion-strings/AC-2: $name is green', async (item) => {
    expect(await compare(item)).toEqual([]);
  });

  test.each(redOf(2))('english-conversion-strings/AC-2: $name is reported', async (item) => {
    await expectRed(item);
  });

  test('english-conversion-strings/AC-2: a changed placeholder names the old and the new placeholder', async () => {
    const differences = await compare(byId('percentS'));
    expect(differences ?? []).toContain('placeholder changed: "%s" -> "%d"');
  });

  test('english-conversion-strings/AC-2: the CLI names a changed `check:invariance:` prefix (a package.json script name) and exits 1', () => {
    const v = f.scriptPrefix;
    const item: CompareCase = { id: 'p', ac: 2, name: '', file: v.file, old: v.old, new: v.changed, expect: [] };
    const pkg = { 'package.json': `${JSON.stringify({ scripts: { 'check:invariance': 'node x.mjs' } })}\n` };
    const run = cliRun([item], pkg);
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(line(run.sha, v.file, 'A4: symbol or prefix changed:'));
  });

  test('english-conversion-strings/AC-2: the CLI exits 0 when the `check:invariance:` prefix stays byte-equal', () => {
    const v = f.scriptPrefix;
    const item: CompareCase = { id: 'p', ac: 2, name: '', file: v.file, old: v.old, new: v.kept, expect: 'green' };
    const pkg = { 'package.json': `${JSON.stringify({ scripts: { 'check:invariance': 'node x.mjs' } })}\n` };
    const run = cliRun([item], pkg);
    expect(run.status, run.output).toBe(0);
  });

  test('english-conversion-strings/AC-2: the CLI accepts an R-id under its new name once .kit/rename-map.json has its prefix as `both`', () => {
    const item = byId('ridBoth');
    const run = cliRun([item], {}, item.prefixes ?? []);
    expect(run.status, run.output).toBe(0);
  });

  test('english-conversion-strings/AC-2: the CLI names an R-id under its new name while its prefix is `planned`', () => {
    const item = byId('ridPlanned');
    const run = cliRun([item], {}, item.prefixes ?? []);
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(line(run.sha, item.file, 'A4: string references:'));
  });
});

describe('english-conversion-strings/AC-3: .json, .sql, `#` files and file types without a check', () => {
  test.each(greenOf(3))('english-conversion-strings/AC-3: $name reports nothing', async (item) => {
    expect(await compare(item)).toEqual([]);
  });

  test.each(redOf(3))('english-conversion-strings/AC-3: $name is an A4 tokens difference', async (item) => {
    await expectRed(item);
  });

  test.each(casesOf(3).filter((item) => item.expect === 'unchecked'))(
    'english-conversion-strings/AC-3: stringsCompare has no check for $name',
    async (item) => {
      expect(await compare(item)).toBeNull();
    },
  );

  test('english-conversion-strings/AC-3: the CLI exits 0 for a commit that only translates .json, .sql, .sh and .yml values', () => {
    const run = cliRun(greenOf(3));
    expect(run.status, run.output).toBe(0);
    expect(run.output).not.toContain(run.sha);
  });

  test('english-conversion-strings/AC-3: the CLI names a changed .sh command, .json key and SQL token as A4 tokens lines', () => {
    const items = ['shCommand', 'jsonKey', 'sqlToken'].map(byId);
    const run = cliRun(items);
    expect(run.status, run.output).toBe(1);
    for (const item of items) expect(run.output).toContain(line(run.sha, item.file, 'A4: tokens:'));
  });

  test('english-conversion-strings/AC-3: the CLI reports .md, .tmpl and unknown file types with `strings: no check for this file type`', () => {
    const items = casesOf(3).filter((item) => item.expect === 'unchecked');
    expect(items.length).toBe(3);
    const run = cliRun(items);
    expect(run.status, run.output).toBe(1);
    for (const item of items)
      expect(run.output).toContain(line(run.sha, item.file, 'strings: no check for this file type'));
  });
});
