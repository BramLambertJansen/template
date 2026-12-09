// Review findings of PR #1342 on the `strings` kind (spec english-conversion-strings, part A): each case is a change
// that must be reported (red) or must pass (green). `stringsCompare` is called directly.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { ROOT } from './invariance-kit.ts';

type StringsCompare = (oldText: string, newText: string, opts: { file: string }) => string[] | null;

async function compare(file: string, oldText: string, newText: string): Promise<string[]> {
  const mod = unsafeCast<Record<string, unknown>>(
    await import(pathToFileURL(path.join(ROOT, 'scripts/kit/invariance-strings.mjs')).href),
    'dynamic import',
  );
  const stringsCompare = unsafeCast<StringsCompare>(mod.stringsCompare, 'exported by the module');
  return stringsCompare(oldText, newText, { file }) ?? [];
}

const NS = 'english-conversion-strings';
const WORKFLOW = '.github/workflows/ci.yml';
const sqlBody = (inner: string): string => `DO $$ BEGIN ${inner} END $$;\n`;
const message = (value: string): string => `export const message = ${JSON.stringify(value)};\n`;

describe(`${NS}/AC-2: review findings of PR 1342`, () => {
  test(`${NS}/AC-2: a SQL body comment between two identifiers keeps them apart`, async () => {
    const differences = await compare(
      'db/x.sql',
      sqlBody('PERFORM foo/* uitleg */bar FROM t;'),
      sqlBody('PERFORM foobar FROM t;'),
    );
    expect(
      differences.some((line) => line.startsWith('tokens:')),
      JSON.stringify(differences),
    ).toBe(true);
  });

  test(`${NS}/AC-1: a translated SQL body comment is still no change`, async () => {
    const differences = await compare(
      'db/x.sql',
      sqlBody('PERFORM foo /* uitleg */ FROM t;'),
      sqlBody('PERFORM foo /* explanation */ FROM t;'),
    );
    expect(differences).toEqual([]);
  });

  test.each([
    ['a decimal comma becoming a decimal point', 'wacht 1,5 seconden', 'wait 1.5 seconds'],
    ['a thousands separator being dropped', 'er zijn 1.000 regels', 'there are 1000 lines'],
  ])(`${NS}/AC-2: %s is reported`, async (_name, before, after) => {
    const differences = await compare('src/a.ts', message(before), message(after));
    expect(
      differences.some((line) => line.startsWith('string references:')),
      JSON.stringify(differences),
    ).toBe(true);
  });

  test(`${NS}/AC-2: a byte-equal number inside a translated literal is green`, async () => {
    expect(await compare('src/a.ts', message('wacht 1,5 seconden'), message('wait 1,5 seconds'))).toEqual([]);
  });

  const quotedRun = (command: string): string => `jobs:\n  a:\n    steps:\n      - run: "${command}"\n`;

  test(`${NS}/AC-3: translating the echo message of a quoted YAML run is green`, async () => {
    expect(await compare(WORKFLOW, quotedRun('echo oud bericht'), quotedRun('echo new message'))).toEqual([]);
  });

  test(`${NS}/AC-3: changing the command of a quoted YAML run is reported`, async () => {
    const differences = await compare(WORKFLOW, quotedRun('echo oud bericht'), quotedRun('false oud bericht'));
    expect(differences.length, JSON.stringify(differences)).toBeGreaterThan(0);
  });

  test(`${NS}/AC-3: a TOML array element without a trailing comma is a string value`, async () => {
    expect(await compare('mise.toml', 'values = ["bericht"]\n', 'values = ["message"]\n')).toEqual([]);
  });

  test(`${NS}/AC-3: a quoted TOML table key is still not a string value`, async () => {
    const differences = await compare('mise.toml', '["sleutel"]\nx = 1\n', '["key"]\nx = 1\n');
    expect(differences.length, JSON.stringify(differences)).toBeGreaterThan(0);
  });

  test(`${NS}/AC-2: a spec reference with a one-word namespace is protected`, async () => {
    const before = message('Zie (spec privacy) voor details');
    const differences = await compare('src/a.ts', before, message('See (spec audit) for details'));
    expect(
      differences.some((line) => line.startsWith('string references: spec')),
      JSON.stringify(differences),
    ).toBe(true);
    expect(await compare('src/a.ts', before, message('See (spec privacy) for details'))).toEqual([]);
  });

  test(`${NS}/AC-2: the word spec before an ordinary word is prose`, async () => {
    expect(await compare('src/a.ts', message('de spec zegt dat'), message('the spec says that'))).toEqual([]);
  });

  test(`${NS}/AC-3: a quoted command word of a shell script stays unchanged`, async () => {
    const differences = await compare('script.sh', '"echo" "hello"\n', '"false" "hello"\n');
    expect(differences.length, JSON.stringify(differences)).toBeGreaterThan(0);
  });
});
