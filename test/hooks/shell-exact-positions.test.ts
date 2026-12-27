import { describe, expect, test } from 'vitest';
import { readExactly } from '../../rails/hooks/lib/shell-exact.mjs';

// Spec guard-one-reader (docs/template/specs/guard-one-reader.md), AC-1 and AC-2: the place of each token in the text,
// and the number behind `>&` and `<&`. Every expected value stands here literally. `⏎` of the spec is `\n` here.

type Token = ReturnType<typeof readExactly>['tokens'][number];

function tokensOf(script: string): Token[] {
  const { tokens, unsure } = readExactly(script);
  expect(unsure).toBeNull();
  return tokens;
}

const slices = (script: string, tokens: readonly Token[]): string[] =>
  tokens.map(({ at, end }) => script.slice(at, end));

/** Per token what is wrong with its place; empty when the places hold what AC-1 asks. */
function faults(script: string, tokens: readonly Token[]): string[] {
  let before = 0;
  return tokens.flatMap(({ kind, value, raw, at, end }) => {
    if (at === undefined || end === undefined) return [`${value}: no place`];
    const text = script.slice(at, end);
    const found: string[] = [];
    if (at < before) found.push(`${value}: starts before the end of the one before it`);
    if (end <= at || end > script.length) found.push(`${value}: end ${String(end)} is not behind at or in the text`);
    if (kind === 'word' && text !== raw) found.push(`${value}: the text is ${text}, not raw`);
    if (kind === 'op' && !text.endsWith(value)) found.push(`${value}: the text is ${text}`);
    before = end;
    return found;
  });
}

/** `parts`: the text of each token as typed. */
const PLACED = [
  { script: 'git push 2>&1 origin "a b"*', parts: ['git', 'push', '2>&', '1', 'origin', '"a b"*'] },
  { script: "cat <<'E' >o\nx\nE\nls", parts: ['cat', '<<', "'E'", '>', 'o', '\n', 'ls'] },
  { script: '((i>3)) && ls', parts: ['(', '(', ')', ')', '&&', 'ls'] },
  { script: 'cat <(ls "a b") c', parts: ['cat', '<', '(', 'ls', '"a b"', ')', 'c'] },
  { script: 'a=(b c); ls', parts: ['a=', '(', 'b', 'c', ')', ';', 'ls'] },
  { script: 'ls a\\\nb # c', parts: ['ls', 'a\\\nb'] },
  { script: 'echo a\\', parts: ['echo', 'a\\'] },
];

describe('guard-one-reader/AC-1 every token has its place in the text', () => {
  test.each(PLACED)('guard-one-reader/AC-1 $script', ({ script, parts }) => {
    const tokens = tokensOf(script);

    expect(faults(script, tokens)).toStrictEqual([]);
    expect(slices(script, tokens)).toStrictEqual(parts);
  });

  test('guard-one-reader/AC-1 the end behind a last backslash is the length of the text', () => {
    expect(tokensOf('echo a\\').at(-1)?.end).toBe(7);
  });

  test('guard-one-reader/AC-1 the gap between the second and third bracket of (( )) is what stands in it', () => {
    const script = '((i>3))';
    const [, second, third] = tokensOf(script);

    expect(script.slice(second?.end ?? -1, third?.at ?? -1)).toBe('i>3');
  });
});

describe('guard-one-reader/AC-2 behind >& and <& a number is the target', () => {
  test.each([
    { script: 'ls 2>&1<a.txt', values: ['ls', '>&', '1', '<', 'a.txt'] },
    { script: 'ls >& 1<a.txt', values: ['ls', '>&', '1', '<', 'a.txt'] },
    { script: 'ls <& 1<a.txt', values: ['ls', '<&', '1', '<', 'a.txt'] },
    // Not behind `>&`: the number belongs to the redirect.
    { script: 'ls 2>b 1<a.txt', values: ['ls', '>', 'b', '<', 'a.txt'] },
  ])('guard-one-reader/AC-2 $script', ({ script, values }) => {
    expect(tokensOf(script).map(({ value }) => value)).toStrictEqual(values);
  });

  test("guard-one-reader/AC-2 echo '>&' 2>out.txt: behind a quoted word the number belongs to the redirect", () => {
    const script = "echo '>&' 2>out.txt";
    const tokens = tokensOf(script);

    expect(tokens.map(({ value }) => value)).toStrictEqual(['echo', '>&', '>', 'out.txt']);
    expect(slices(script, tokens)[2]).toBe('2>');
  });
});
