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
let out;
if (process.argv[2] === 'tokenize') out = lib.tokenize(script).map((token) => [token.kind, token.value]);
else if (process.argv[2] === 'parseCommands') out = lib.parseCommands(script).map((command) => command.words);
else out = lib.tmpdirLetterlijk(script);
process.stdout.write(JSON.stringify(out));
`;

// A hang (timeout) or crash in the child process fails here on an assertion, with the function and the script in the message.
function draai(functie: Functie, script: string): unknown {
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', KINDPROCES, SHELL, functie, script], {
    encoding: 'utf8',
    timeout: TIMEOUT_MS,
  });
  const melding = `${functie}(${JSON.stringify(script)}) hangs or crashes: ${result.stderr}`;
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
  if (!Array.isArray(uit)) throw new Error('parseCommands returned no list');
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
  ['space', ' '],
  ['tab', '\t'],
];

describe('tokenize: whitespace', () => {
  test.each(ZONDER_SCHEIDING)('%s does not split words', (_naam, teken) => {
    const uit = draai('tokenize', `ls${teken}a`);
    expect(uit).toEqual([['word', `ls${teken}a`]]);
  });

  test.each(MET_SCHEIDING)('%s splits words', (_naam, teken) => {
    const uit = draai('tokenize', `ls${teken}a`);
    expect(uit).toEqual([
      ['word', 'ls'],
      ['word', 'a'],
    ]);
  });

  test('\\n stays an op token', () => {
    const uit = draai('tokenize', 'ls\na');
    expect(uit).toEqual([
      ['word', 'ls'],
      ['op', '\n'],
      ['word', 'a'],
    ]);
  });
});

describe('parseCommands: comment and heredoc', () => {
  test.each(ZONDER_SCHEIDING)('`#` after %s is no comment start: rm stays visible', (_naam, teken) => {
    expect(programmas(`true${teken}#; rm -rf src`)).toContain('rm');
  });

  test('`#` after a space is a comment: no rm', () => {
    expect(programmas('true #x; rm y')).not.toContain('rm');
  });

  test('`#` after a tab is a comment: no rm', () => {
    expect(programmas('true\t#x; rm y')).not.toContain('rm');
  });

  test('heredoc with CRLF: the delimiter is `EOF\\r`, the command after it stays visible', () => {
    expect(programmas('cat <<EOF\r\nbody\nEOF\r\nrm -rf src\n')).toContain('rm');
  });

  test('`#` in the middle of a word is no comment', () => {
    const uit = draai('tokenize', 'echo a#b');
    expect(uit).toEqual([
      ['word', 'echo'],
      ['word', 'a#b'],
    ]);
  });
});

describe('tmpdirLetterlijk: other whitespace', () => {
  const letterlijk = (script: string): boolean => draai('tmpdirLetterlijk', script) === true;

  test('`$TMPDIR` followed by `\\v` is not literal and does not hang', () => {
    expectNegativeTable({
      base: 'ls $TMPDIR',
      check: letterlijk,
      cases: [{ name: '`\\v` after `$TMPDIR`', change: (base) => `${base}\v` }],
    });
  });

  test('`\\v` before `$TMPDIR/a` is not literal and does not hang', () => {
    expectNegativeTable({
      base: 'ls x $TMPDIR/a',
      check: letterlijk,
      cases: [{ name: '`\\v` instead of the space before `$TMPDIR/a`', change: (base) => base.replace('x ', 'x\v') }],
    });
  });
});
