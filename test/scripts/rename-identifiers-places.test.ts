// english-conversion-identifiers/AC-38: the list "read as text" of the tool against places of this repository, frozen
// before the tool was built (fixtures/english-conversion/identifiers/places.json: made with `git grep -w`, read by hand,
// one place per name and kind of reader that the AC needs). The test builds a project of those lines and a module that
// declares every name, so it does not drift when the repository is renamed.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { cleanUp, FIXTURES } from './invariance-kit.ts';
import { makeProject, outputLines, runTool, type Entry } from './rename-identifiers-kit.ts';

interface SourceLine {
  from: number;
  text: string;
  found: string[];
}
interface Places {
  goalNames: string[];
  fields: Record<string, string>;
  values: Record<string, string>;
  noPlace: Record<string, string>;
  otherDeclarations: { old: string; file: string; from: number[] }[];
  files: Record<string, (string | SourceLine)[]>;
}

const places = unsafeCast<Places>(
  JSON.parse(readFileSync(path.join(FIXTURES, '../identifiers/places.json'), 'utf8')),
  'fixture file shape is fixed',
);

/** Items the tool does not have to list, as `<old> <file>:<line in the repository>` with the reason. None yet. */
const EXCEPTIONS: Readonly<Record<string, string>> = {};

const FROZEN_ITEMS = 91;
const DECLARING = 'src/shared/names.ts';
const TYPES = new Set(['ResourceRegel', 'RouteKlasse', 'Actie', 'AfrondContext']);
const names = [...new Set([...places.goalNames, ...Object.keys(places.fields)])].filter(
  (name) => places.values[name] === undefined,
);
const newName = (old: string): string => places.values[old] ?? places.fields[old] ?? `${old}Renamed`;

const declarations = [
  'export interface Names {',
  ...names.filter((name) => !TYPES.has(name)).map((name) => `  ${name}?: string;`),
  '}',
  ...names.filter((name) => TYPES.has(name)).map((name) => `export type ${name} = string;`),
  '',
].join('\n');

const list: Entry[] = [
  ...names.map((old) => ({ in: DECLARING, old, new: newName(old) })),
  ...Object.entries(places.values).map(([value, next]) => ({ value, new: next })),
];

/** Every item of the fixture with the line the tool has to print. */
const items = Object.entries(places.files).flatMap(([file, rows]) =>
  rows.flatMap((row, index) =>
    typeof row === 'string'
      ? []
      : row.found.map((old) => ({
          old,
          id: `${old} ${file}:${String(row.from)}`,
          line: `read as text: "${old}" -> "${newName(old)}" ${file}:${String(index + 1)}`,
        })),
  ),
);
const others = places.otherDeclarations.map(({ old, file, from }) => {
  const rows = places.files[file] ?? [];
  const first = rows.findIndex((row) => typeof row !== 'string' && row.from === from[0]) + 1;
  return {
    old,
    id: `${old} ${file} (other declaration)`,
    line: `other declaration: "${old}" ${file}: ${String(from.length)} time(s), first at line ${String(first)}`,
  };
});

afterAll(cleanUp);

describe('english-conversion-identifiers/AC-38: the list finds the places of this repository', () => {
  let printed: string[] = [];
  let output = '';

  beforeAll(() => {
    try {
      const files = Object.fromEntries(
        Object.entries(places.files).map(([file, rows]) => [
          file,
          `${rows.map((row) => (typeof row === 'string' ? row : row.text)).join('\n')}\n`,
        ]),
      );
      const run = runTool(makeProject({ ...files, [DECLARING]: declarations }), list, '--dry-run');
      output = run.output;
      printed = outputLines(run);
    } catch (error) {
      output = String(error);
    }
  }, 120_000);

  test('english-conversion-identifiers/AC-38: every name has an item or a reason why it has no place', () => {
    const covered = new Set([...items, ...others].map((item) => item.old));
    const all = [...new Set([...places.goalNames, ...Object.keys(places.fields), ...Object.keys(places.values)])];
    expect(all.filter((name) => !covered.has(name)).toSorted()).toEqual(Object.keys(places.noPlace).toSorted());
    expect(items).toHaveLength(FROZEN_ITEMS);
    expect(Object.keys(EXCEPTIONS).filter((id) => ![...items, ...others].some((item) => item.id === id))).toEqual([]);
  });

  test.each([...items, ...others].filter((item) => EXCEPTIONS[item.id] === undefined))(
    'english-conversion-identifiers/AC-38: $id is listed',
    ({ line }) => {
      expect(printed, output.slice(0, 2000)).toContain(line);
    },
  );
});
