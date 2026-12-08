import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, test } from 'vitest';
import { expectNegativeTable } from '../support/negative-table.ts';

// Behaviour fix lesson #604: `tokenize` (rails/hooks/lib/shell.mjs) skipped only space and tab between words, while
// `readWord` stops on every `\s`: an empty word without progress, an endless loop. Wanted behaviour = bash: split words
// only on space, tab, `\n` (operator) and `;&|<>()`. `\r`, `\v`, `\f`, NBSP, U+2028 and U+2029 belong to the word. So a `#`
// after such a character does not start a comment, and a heredoc delimiter with CRLF is `EOF\r`. A `#` in the middle of a
// word (`a#b`) is no comment.
//
// The hang is caught by running every call in a child process with a hard timeout (spawnSync): a hanging
// implementation then fails on an assertion instead of blocking the suite.
const SHELL = pathToFileURL(fileURLToPath(new URL('../../rails/hooks/lib/shell.mjs', import.meta.url))).href;
const TIMEOUT_MS = 3000;

// The characters are given as code units, so the source holds no invisible literal characters.
const NBSP = String.fromCharCode(0x00a0);
const LS = String.fromCharCode(0x2028);
const PS = String.fromCharCode(0x2029);

type Functie = 'tokenize' | 'parseCommands' | 'tmpdirLetterlijk';

const KINDPROCES = `
const lib = await import(process.argv[1]);
const script = process.argv[3];
let uit;
if (process.argv[2] === 'tokenize') uit = lib.tokenize(script).map((token) => [token.kind, token.value]);
else if (process.argv[2] === 'parseCommands') uit = lib.parseCommands(script).map((command) => command.words);
else uit = lib.tmpdirLetterlijk(script);
process.stdout.write(JSON.stringify(uit));
`;

// A hang (timeout) or crash in the child process fails here on an assertion, with the function and the script in the message.
function draai(functie: Functie, script: string): unknown {
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', KINDPROCES, SHELL, functie, script], {
    encoding: 'utf8',
    timeout: TIMEOUT_MS,
  });
  const melding = `${functie}(${JSON.stringify(script)}) hangt of crasht: ${result.stderr}`;
  expect(result.error, melding).toBeUndefined();
  expect(result.status, melding).toBe(0);
  const uit: unknown = JSON.parse(result.stdout);
  return uit;
}

function eerste(woorden: unknown): unknown {
  if (!Array.isArray(woorden)) return undefined;
  const woord: unknown = woorden[0];
  return woord;
}

function programmas(script: string): unknown[] {
  const uit = draai('parseCommands', script);
  if (!Array.isArray(uit)) throw new Error('parseCommands gaf geen lijst');
  return uit.map(eerste);
}

// Whitespace other than space, tab and `\n`: in bash it belongs to the word.
const ZONDER_SCHEIDING: readonly (readonly [string, string])[] = [
  ['\\r (CR)', '\r'],
  ['\\v (VT)', '\v'],
  ['\\f (FF)', '\f'],
  ['U+00A0 (NBSP)', NBSP],
  ['U+2028 (LINE SEPARATOR)', LS],
  ['U+2029 (PARAGRAPH SEPARATOR)', PS],
];
const MET_SCHEIDING: readonly (readonly [string, string])[] = [
  ['spatie', ' '],
  ['tab', '\t'],
];

describe('tokenize: witruimte', () => {
  test.each(ZONDER_SCHEIDING)('%s scheidt geen woorden', (_naam, teken) => {
    const uit = draai('tokenize', `ls${teken}a`);
    expect(uit).toEqual([['word', `ls${teken}a`]]);
  });

  test.each(MET_SCHEIDING)('%s scheidt woorden', (_naam, teken) => {
    const uit = draai('tokenize', `ls${teken}a`);
    expect(uit).toEqual([
      ['word', 'ls'],
      ['word', 'a'],
    ]);
  });

  test('\\n blijft een op-token', () => {
    const uit = draai('tokenize', 'ls\na');
    expect(uit).toEqual([
      ['word', 'ls'],
      ['op', '\n'],
      ['word', 'a'],
    ]);
  });
});

describe('parseCommands: commentaar en heredoc', () => {
  test.each(ZONDER_SCHEIDING)('`#` na %s is geen commentaarbegin: rm blijft zichtbaar', (_naam, teken) => {
    expect(programmas(`true${teken}#; rm -rf src`)).toContain('rm');
  });

  test('`#` na een spatie is wel commentaar: geen rm', () => {
    expect(programmas('true #x; rm y')).not.toContain('rm');
  });

  test('`#` na een tab is wel commentaar: geen rm', () => {
    expect(programmas('true\t#x; rm y')).not.toContain('rm');
  });

  test('heredoc met CRLF: scheidingsteken is `EOF\\r`, het commando erna blijft zichtbaar', () => {
    expect(programmas('cat <<EOF\r\nbody\nEOF\r\nrm -rf src\n')).toContain('rm');
  });

  test('`#` midden in een woord is geen commentaar', () => {
    const uit = draai('tokenize', 'echo a#b');
    expect(uit).toEqual([
      ['word', 'echo'],
      ['word', 'a#b'],
    ]);
  });
});

describe('tmpdirLetterlijk: andere witruimte', () => {
  const letterlijk = (script: string): boolean => draai('tmpdirLetterlijk', script) === true;

  test('`$TMPDIR` gevolgd door `\\v` is niet letterlijk en hangt niet', () => {
    expectNegativeTable({
      base: 'ls $TMPDIR',
      check: letterlijk,
      cases: [{ name: '`\\v` achter `$TMPDIR`', change: (base) => `${base}\v` }],
    });
  });

  test('`\\v` voor `$TMPDIR/a` is niet letterlijk en hangt niet', () => {
    expectNegativeTable({
      base: 'ls x $TMPDIR/a',
      check: letterlijk,
      cases: [{ name: '`\\v` in plaats van de spatie voor `$TMPDIR/a`', change: (base) => base.replace('x ', 'x\v') }],
    });
  });
});
