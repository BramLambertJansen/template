// Review findings of PR #1342 on the `strings` kind (spec english-conversion-strings, part A): each case is a change
// that must be reported (red) or must pass (green). `stringsCompare` is called directly. Each test name spells its AC id
// whole, so the AC coverage finds it (D13, lesson #1285); the Dutch samples live in
// test/scripts/fixtures/english-conversion/strings-tools/review.json (D14).
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { ROOT } from './invariance-kit.ts';

type StringsCompare = (oldText: string, newText: string, opts: { file: string }) => string[] | null;
interface Samples {
  sqlComment: string;
  decimal: string;
  thousands: string;
  runEcho: string;
  runFalse: string;
  tomlValue: string;
  tomlKey: string;
  specRef: string;
  specProse: string;
}

const FIXTURE = path.join(import.meta.dirname, 'fixtures/english-conversion/strings-tools/review.json');
// Read only when present, so that on a base without the fixture the suite loads and fails on its assertions.
const nl: Samples = existsSync(FIXTURE)
  ? unsafeCast<Samples>(JSON.parse(readFileSync(FIXTURE, 'utf8')), 'fixture file shape is fixed')
  : {
      sqlComment: '',
      decimal: '',
      thousands: '',
      runEcho: '',
      runFalse: '',
      tomlValue: '',
      tomlKey: '',
      specRef: '',
      specProse: '',
    };

async function compare(file: string, oldText: string, newText: string): Promise<string[]> {
  const mod = unsafeCast<Record<string, unknown>>(
    await import(pathToFileURL(path.join(ROOT, 'scripts/kit/invariance-strings.mjs')).href),
    'dynamic import',
  );
  const stringsCompare = unsafeCast<StringsCompare>(mod.stringsCompare, 'exported by the module');
  return stringsCompare(oldText, newText, { file }) ?? [];
}

const WORKFLOW = '.github/workflows/ci.yml';
const sqlBody = (inner: string): string => `DO $$ BEGIN ${inner} END $$;\n`;
const message = (value: string): string => `export const message = ${JSON.stringify(value)};\n`;
const quotedRun = (command: string): string => `jobs:\n  a:\n    steps:\n      - run: "${command}"\n`;
const startsWith = (differences: readonly string[], prefix: string): boolean =>
  differences.some((line) => line.startsWith(prefix));

describe('english-conversion-strings/AC-2: review findings of PR 1342', () => {
  test('english-conversion-strings/AC-2: the review samples exist (precondition)', () => {
    expect(existsSync(FIXTURE), FIXTURE).toBe(true);
  });

  test('english-conversion-strings/AC-2: a SQL body comment between two identifiers keeps them apart', async () => {
    const differences = await compare(
      'db/x.sql',
      sqlBody(`PERFORM foo/* ${nl.sqlComment} */bar FROM t;`),
      sqlBody('PERFORM foobar FROM t;'),
    );
    expect(startsWith(differences, 'tokens:'), JSON.stringify(differences)).toBe(true);
  });

  test('english-conversion-strings/AC-1: a translated SQL body comment is still no change', async () => {
    const differences = await compare(
      'db/x.sql',
      sqlBody(`PERFORM foo /* ${nl.sqlComment} */ FROM t;`),
      sqlBody('PERFORM foo /* explanation */ FROM t;'),
    );
    expect(differences).toEqual([]);
  });

  test('english-conversion-strings/AC-2: a decimal comma becoming a decimal point is reported', async () => {
    const differences = await compare('src/a.ts', message(nl.decimal), message('wait 1.5 seconds'));
    expect(startsWith(differences, 'string references:'), JSON.stringify(differences)).toBe(true);
  });

  test('english-conversion-strings/AC-2: a thousands separator being dropped is reported', async () => {
    const differences = await compare('src/a.ts', message(nl.thousands), message('there are 1000 lines'));
    expect(startsWith(differences, 'string references:'), JSON.stringify(differences)).toBe(true);
  });

  test('english-conversion-strings/AC-2: a byte-equal number inside a translated literal is green', async () => {
    expect(await compare('src/a.ts', message(nl.decimal), message('wait 1,5 seconds'))).toEqual([]);
  });

  test('english-conversion-strings/AC-3: translating the echo message of a quoted YAML run is green', async () => {
    expect(await compare(WORKFLOW, quotedRun(nl.runEcho), quotedRun('echo new message'))).toEqual([]);
  });

  test('english-conversion-strings/AC-3: changing the command of a quoted YAML run is reported', async () => {
    const differences = await compare(WORKFLOW, quotedRun(nl.runEcho), quotedRun(nl.runFalse));
    expect(differences.length, JSON.stringify(differences)).toBeGreaterThan(0);
  });

  test('english-conversion-strings/AC-3: a TOML array element without a trailing comma is a string value', async () => {
    const before = `values = [${JSON.stringify(nl.tomlValue)}]\n`;
    expect(await compare('mise.toml', before, 'values = ["message"]\n')).toEqual([]);
  });

  test('english-conversion-strings/AC-3: a quoted TOML table key is still not a string value', async () => {
    const differences = await compare('mise.toml', `[${JSON.stringify(nl.tomlKey)}]\nx = 1\n`, '["key"]\nx = 1\n');
    expect(differences.length, JSON.stringify(differences)).toBeGreaterThan(0);
  });

  test('english-conversion-strings/AC-3: a quoted TOML table key holding `=` is still not a string value', async () => {
    const differences = await compare('mise.toml', '["a=b"]\nx = 1\n', '["a=c"]\nx = 1\n');
    expect(differences.length, JSON.stringify(differences)).toBeGreaterThan(0);
  });

  test('english-conversion-strings/AC-2: a spec reference with a one-word namespace is protected', async () => {
    const before = message(nl.specRef);
    const differences = await compare('src/a.ts', before, message('See (spec audit) for details'));
    expect(startsWith(differences, 'string references: spec'), JSON.stringify(differences)).toBe(true);
    expect(await compare('src/a.ts', before, message('See (spec privacy) for details'))).toEqual([]);
  });

  test('english-conversion-strings/AC-2: the word spec before an ordinary word is prose', async () => {
    expect(await compare('src/a.ts', message(nl.specProse), message('the spec says that'))).toEqual([]);
  });

  test('english-conversion-strings/AC-3: a quoted command word of a shell script stays unchanged', async () => {
    const differences = await compare('script.sh', '"echo" "hello"\n', '"false" "hello"\n');
    expect(differences.length, JSON.stringify(differences)).toBeGreaterThan(0);
  });
});
