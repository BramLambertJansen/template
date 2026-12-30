import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { parseCommands, tokensBoth } from '../../rails/hooks/lib/shell.mjs';
import { readExactly } from '../../rails/hooks/lib/shell-exact.mjs';
import { inKooi } from '../../scripts/kit/cage.mjs';
import { capability } from '../setup/capability.ts';

// Spec gate-launchers (docs/template/specs/gate-launchers.md): the exact reader. Every expected value stands here
// literally. Only the rows of AC-33 run in bash, inside the cage (R-TOOL-03). `⏎` of the spec is `\n` here.

type Tokens = ReturnType<typeof readExactly>['tokens'];

const wordsOf = (tokens: Tokens): string[] => tokens.filter(({ kind }) => kind === 'word').map(({ value }) => value);

// ---------- AC-32: the fields of `readExactly` ----------

describe('gate-launchers/AC-32 inner holds the texts that bash runs, one level deep and in order', () => {
  test.each([
    { script: 'a "$(b "$(c)")" `d` <(e $(f))', inner: ['b "$(c)"', 'd', 'f'] },
    { script: 'cat <<E\n$(a)\nE', inner: ['a'] },
    { script: "cat <<'E'\n$(a)\nE", inner: [] },
    { script: "echo '$(a)'", inner: [] },
    { script: 'echo a # $(a)', inner: [] },
  ])('gate-launchers/AC-32 $script', ({ script, inner }) => {
    const found = readExactly(script);

    expect(found.unsure).toBeNull();
    expect(wordsOf(found.tokens)).not.toStrictEqual([]);
    expect(found.inner).toStrictEqual(inner);
  });
});

describe('gate-launchers/AC-32 the words are what bash makes of them', () => {
  test.each([
    { script: `$'\\x41\\t' "a\\\nb" 'c'`, words: ['A\t', 'ab', 'c'] },
    { script: '"a\\\\\nb"', words: ['a\\\nb'] },
    { script: `a $$'\\' b`, words: ['a', '$$\\', 'b'] },
    { script: 'a "$$(a " b', words: ['a', '$$(a ', 'b'] },
  ])('gate-launchers/AC-32 $script', ({ script, words }) => {
    const found = readExactly(script);

    expect(found.unsure).toBeNull();
    expect(wordsOf(found.tokens)).toStrictEqual(words);
    expect(found.inner).toStrictEqual([]);
  });
});

describe('gate-launchers/AC-32 a code point beyond the range does not drop out of a word', () => {
  test("gate-launchers/AC-32 git$'\\U00110000' is not the word git", () => {
    const found = readExactly("git$'\\U00110000'");
    const words = wordsOf(found.tokens);

    expect(found.unsure).toBeNull();
    expect(words).toHaveLength(1);
    expect(words[0]).not.toBe('git');
  });
});

const UNCLOSED = 'a quote or bracket that does not close';
const IN_ARITHMETIC = 'a quote, backslash or backtick inside `((`';
const QUOTE_IN_BRACES = 'a quote inside `${ }` in a quoted text';
const CASE_IN_SUBSTITUTION = '`case` inside `$( )`';
const HASH_IN_PATTERN = '`#` or `<<` in a pattern with brackets';
const IN_ANSI = "a control character, a zero or `\\x{` in `$'…'`";
const TOO_DEEP = 'more than 20 substitutions in each other';
const NO_PLAIN_DELIMITER = 'a here-document delimiter that is no plain name';
const CONTINUED_BODY = 'a line continuation in a here-document without quotes around its delimiter';

const refused = (reason: string): ReturnType<typeof readExactly> => ({ tokens: [], inner: [], unsure: reason });

/** The table of reasons, the last two also without `$( )`, and the further forms of AC-32. */
const UNFOLLOWED: readonly { script: string; reason: string }[] = [
  { script: 'echo "a', reason: UNCLOSED },
  { script: 'echo $(ls', reason: UNCLOSED },
  { script: 'echo $(cat <<EOF)\nx\nEOF', reason: 'a here-document that starts on the last line of `$( )`' },
  { script: 'echo $(cat <<EOF\nx\nEOF)', reason: 'a here-document that ends on the line of the `)`' },
  { script: 'echo $((1 + "2"))', reason: IN_ARITHMETIC },
  { script: 'echo $[(1+2)*3]', reason: '`$[ ]` with more than numbers and names; write `$(( ))`' },
  { script: 'echo ${ ls; }', reason: '`${` that runs a command' },
  { script: 'echo "${X:-{a}}"', reason: '`{` inside `${ }`' },
  { script: 'echo "${X:-\'a}\'}"', reason: QUOTE_IN_BRACES },
  { script: 'cat <<EOF\n${X:-"a"}\nEOF', reason: QUOTE_IN_BRACES },
  { script: 'a[1 ]=2', reason: '`name[` without its `]` in the same word' },
  { script: 'a=(b >c)', reason: 'a redirect inside `name=( )`' },
  { script: 'echo $(case a in a) ls;; esac)', reason: CASE_IN_SUBSTITUTION },
  { script: 'echo $(time -- case a in a) ls;; esac)', reason: CASE_IN_SUBSTITUTION },
  { script: 'echo $(function f case a in a) ls;; esac; f)', reason: CASE_IN_SUBSTITUTION },
  { script: 'echo $(coproc N case a in a) ls;; esac)', reason: CASE_IN_SUBSTITUTION },
  { script: 'echo $([[ a =~ (b) ]])', reason: '`=~` inside `$( )`' },
  { script: 'echo ${X:-<(ls)}', reason: '`<( )` or `>( )` inside `${ }`' },
  { script: '[[ a =~ (#) ]]', reason: HASH_IN_PATTERN },
  { script: '[[ a == @(<<E) ]]', reason: HASH_IN_PATTERN },
  { script: '[[ a =~ a|#b ]]', reason: HASH_IN_PATTERN },
  { script: 'echo @(b)#c', reason: HASH_IN_PATTERN },
  { script: "echo $'\\x{67}'", reason: IN_ANSI },
  { script: "echo $'a\\0b'", reason: IN_ANSI },
  { script: "echo $'\\ca'", reason: IN_ANSI },
  { script: `${'$('.repeat(21)}a${')'.repeat(21)}`, reason: TOO_DEEP },
  { script: 'echo $(cat <<E+F\nx\nE+F\n)', reason: NO_PLAIN_DELIMITER },
  { script: 'cat <<E+F\nx\nE+F', reason: NO_PLAIN_DELIMITER },
  { script: 'echo $(cat <<EOF\na\\\nb\nEOF\n)', reason: CONTINUED_BODY },
  { script: 'cat <<EOF\na\\\nb\nEOF', reason: CONTINUED_BODY },
  // With a line continuation the same reasons hold.
  { script: 'echo $(ca\\\nse a in a) ls;; esac)', reason: CASE_IN_SUBSTITUTION },
  { script: '[\\\n[ a =~ (<<E) ]]', reason: HASH_IN_PATTERN },
  { script: '[[ a == @(b)\\\n#c ]]', reason: HASH_IN_PATTERN },
  { script: '[[ a =~ a|\\\n#b ]]', reason: HASH_IN_PATTERN },
  { script: 'a\\\n[1 #]=2', reason: '`name[` without its `]` in the same word' },
  { script: 'a=\\\n([x #]=1)', reason: '`name[` without its `]` in the same word' },
];

describe('gate-launchers/AC-32 a text that the reader cannot follow gives its reason and nothing else', () => {
  test.each(UNFOLLOWED)('gate-launchers/AC-32 $script', ({ script, reason }) => {
    expect(readExactly(script)).toStrictEqual(refused(reason));
  });
});

/** The answer and the milliseconds it took. */
function timed(script: string): { found: ReturnType<typeof readExactly>; ms: number } {
  const start = performance.now();
  const found = readExactly(script);
  return { found, ms: performance.now() - start };
}

describe('gate-launchers/AC-32 20 substitutions in each other are still followed', () => {
  test('gate-launchers/AC-32 20 times `$(` around `a`', () => {
    const found = readExactly(`${'$('.repeat(20)}a${')'.repeat(20)}`);

    expect(found.unsure).toBeNull();
    expect(found.inner).toStrictEqual([`${'$('.repeat(19)}a${')'.repeat(19)}`]);
  });
});

describe('gate-launchers/AC-32 very deep nesting gets an answer within a second', () => {
  test('gate-launchers/AC-32 18 times `$(( … ) )` in each other', () => {
    const script = `echo ${'$(( '.repeat(18)}a${' ) )'.repeat(18)}`;
    const { found, ms } = timed(script);

    expect(ms).toBeLessThan(1000);
    expect(found.unsure).toBeNull();
    expect(found.inner).toStrictEqual([`( ${'$(( '.repeat(17)}a${' ) )'.repeat(17)} ) `]);
  }, 10_000);

  // Two levels more, and a tighter bound: a reader that reads each level again takes over a second here.
  test('gate-launchers/AC-32 20 times `$(( … ) )` in each other', () => {
    const { found, ms } = timed(`echo ${'$(( '.repeat(20)}a${' ) )'.repeat(20)}`);

    expect(ms).toBeLessThan(250);
    expect(found.unsure).toBeNull();
  }, 20_000);

  test('gate-launchers/AC-32 a word of 100,000 letters at the start of a command', () => {
    const word = 'a'.repeat(100_000);
    const { found, ms } = timed(word);

    expect(ms).toBeLessThan(1000);
    expect(found.unsure).toBeNull();
    expect(wordsOf(found.tokens)).toStrictEqual([word]);
  }, 20_000);

  test.each([
    { form: '20,000 times `$(`', script: '$('.repeat(20_000) },
    { form: '5,000 times `"${a:-`', script: '"${a:-'.repeat(5_000) },
  ])(
    'gate-launchers/AC-32 $form gets the reason on nesting',
    ({ script }) => {
      const { found, ms } = timed(script);

      expect(found).toStrictEqual(refused(TOO_DEEP));
      expect(ms).toBeLessThan(1000);
    },
    10_000,
  );
});

// ---------- AC-33: differential against real bash ----------

/** `runs`: the markers that bash must run; `never`: those it does not run. */
interface Row {
  readonly text: string;
  readonly runs: readonly string[];
  readonly never: readonly string[];
}

const row = (text: string, runs: string, never = ''): Row => ({
  text,
  runs: runs.split(' '),
  never: never === '' ? [] : never.split(' '),
});

const ROWS: readonly Row[] = [
  row('m1 $(m2 ")")\nm3 ")"', 'm1 m2 m3'),
  row('m1 "$(m2 "\'")"\nm3 "\'"', 'm1 m2 m3'),
  row('m1 "${X:-"\'"}"\nm2 "\'"', 'm1 m2'),
  row('m1 "${X:-$(m2)}"', 'm1 m2'),
  row("m1 $'\\''\nm2 $'\\''", 'm1 m2'),
  row("m1 $(m2 <<'E'\n)' $(x1)\nE\n)\nm3 \"'\"", 'm1 m2 m3', 'x1'),
  row('m1 <<E\n$(m2) `m3` ${X:-$(m4)}\nE\nm5', 'm1 m2 m3 m4 m5'),
  row('m1 `m2 \\`m3\\` `\nm4', 'm1 m2 m3 m4'),
  row('m1 $((1+$(m2)+(2)))\nm3', 'm1 m2 m3'),
  row('((m1) )\nm2', 'm1 m2'),
  // A `#` right behind a process substitution goes on the word, so it starts no comment. Not the last row: `m2` can
  // write late.
  row('m1 <(m2)#; m3', 'm1 m2 m3'),
  row("m1 a#b # $(x1) '\nm2", 'm1 m2', 'x1'),
  row('m1 $(m2 # ) x1\n)\nm3', 'm1 m2 m3', 'x1'),
  row('m1 "a\\\nb"\n"m\\\n2"', 'm1 m2'),
  row('a[$(m1)0]=1\nm2', 'm1 m2'),
  row('[[ a =~ (b|c) ]]\nm1', 'm1'),
  row('m1 "$$(x1)"\nm2', 'm1 m2', 'x1'),
  row('m1 <<A $(m2\nm3)\nx1\nA\nm4', 'm1 m2 m3 m4', 'x1'),
  row("m1 $$'\\'\nm2", 'm1 m2'),
  row('for ((i=0;i<1;i++)); do m1; done; m2', 'm1 m2'),
  row('case "$(m1 ")")" in *) m2;; esac; m3', 'm1 m2 m3'),
];

const SEPARATORS: ReadonlySet<string> = new Set([';', '&&', '||', '|', '&', '|&', '\n', '(', ')']);
const KEYWORDS: ReadonlySet<string> = new Set(['if', 'then', 'elif', 'else', 'do', 'while', 'until', '{', '!', 'time']);
const ASSIGNMENT = /^[A-Za-z_]\w*(?:\[[^]*\])?\+?=/;

/** The words that stand first after a separator or a shell keyword; a redirect target and an assignment do not count. */
function firstWords(tokens: Tokens): string[] {
  const first: string[] = [];
  let atStart = true;
  let target = false;
  for (const { kind, value } of tokens) {
    if (kind === 'op') {
      // The `(` of `<( )` ends the redirect: what stands in it is a command, not a target.
      target = !SEPARATORS.has(value);
      if (!target) atStart = true;
    } else if (target) target = false;
    else if (atStart && !ASSIGNMENT.test(value)) {
      first.push(value);
      atStart = KEYWORDS.has(value);
    }
  }
  return first;
}

/** The first words of the text and, level by level, of every inner text. */
function readerNames(text: string): string[] {
  const { tokens, inner } = readExactly(text);
  return [...firstWords(tokens), ...inner.flatMap(readerNames)];
}

describe('gate-launchers/AC-33 the helper that reads the first words', () => {
  test('gate-launchers/AC-33 counts words after separators and keywords, not arguments, targets or assignments', () => {
    const op = (value: string): Tokens[number] => ({ kind: 'op', value });
    const word = (value: string): Tokens[number] => ({ kind: 'word', value });
    const tokens = [
      ...[word('A=1'), word('m1'), word('x1'), op(';'), word('do'), word('m2'), op('\n')],
      ...[op('<'), word('x2'), word('m3'), op('&&'), word('a[$(m9)0]=1'), op('|'), word('m4')],
      ...[op('<'), op('('), word('m5'), op(')')],
    ];

    expect(firstWords(tokens)).toStrictEqual(['m1', 'do', 'm2', 'm3', 'm4', 'm5']);
  });
});

describe('gate-launchers/AC-33 the reader holds every command that bash runs', () => {
  test.each(ROWS)('gate-launchers/AC-33 $text', ({ text, runs, never }) => {
    const names = readerNames(text);

    expect(readExactly(text).unsure).toBeNull();
    expect(runs.filter((marker) => !names.includes(marker))).toStrictEqual([]);
    expect(never.filter((marker) => names.includes(marker))).toStrictEqual([]);
  });
});

// ---------- AC-33: the rows are what bash does (cage) ----------

const bashVersion = spawnSync('bash', ['--version'], { encoding: 'utf8' }).stdout.split('\n')[0] ?? 'bash unknown';
const bashMajor = Number(/version (\d+)\./.exec(bashVersion)?.[1] ?? '0');

/**
 * Bash reads this before it enters restricted mode (BASH_ENV): builtins off, and every command name that it cannot find
 * goes to file descriptor 3, so that a name inside a substitution reaches it too. The shape of
 * `shell-words-bash.test.ts`.
 */
const PRELUDE = `for __n in $(compgen -b); do
  case $__n in
    builtin|enable|trap|set|shopt|return|printf) ;;
    *) enable -n "$__n" ;;
  esac
done
command_not_found_handle() {
  if [[ -n $__nf ]]; then return 127; fi
  __nf=1
  printf '%s\\0' "$1" >&3
  return "$HANDLER_STATUS"
}
`;

const STATUSES = ['0', '1'] as const;

/** Every row twice (a marker that succeeds and one that fails), with an empty PATH for the innermost bash. */
function driver(dir: string): string {
  return [
    'BASHPATH=$(command -v bash)',
    `for row in ${dir}/rows/*; do`,
    '  n=${row##*/}',
    `  for status in ${STATUSES.join(' ')}; do`,
    `    env -i PATH=${dir}/empty BASH_ENV=${dir}/prelude.sh HANDLER_STATUS=$status "$BASHPATH" --restricted --noprofile --norc "$row" 3> "${dir}/out/$n.$status" > /dev/null 2>&1 < /dev/null`,
    '  done',
    'done',
    'exit 0',
  ].join('\n');
}

/** Per row the union of both runs: every command name that bash tried to start, sorted. */
function bashRuns(rows: readonly Row[]): string[][] {
  const dir = mkdtempSync(path.join(tmpdir(), 'shell-exact-'));
  try {
    for (const sub of ['rows', 'out', 'empty']) mkdirSync(path.join(dir, sub));
    writeFileSync(path.join(dir, 'prelude.sh'), PRELUDE);
    const file = (index: number): string => `r${String(index).padStart(3, '0')}.sh`;
    for (const [index, { text }] of rows.entries()) writeFileSync(path.join(dir, 'rows', file(index)), `${text}\n`);
    inKooi(driver(dir), { worktree: dir, timeout: 60_000 });
    return rows.map((_, index) => {
      const names = STATUSES.flatMap((status) =>
        readFileSync(path.join(dir, 'out', `${file(index)}.${status}`), 'utf8')
          .split('\u0000')
          .slice(0, -1),
      );
      return [...new Set(names)].sort();
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('gate-launchers/AC-33 against real bash (cage)', () => {
  test(`gate-launchers/AC-33 bash runs exactly the markers of each row (${bashVersion})`, (ctx) => {
    ctx.skip(capability('cage').missing, capability('cage').message);
    ctx.skip(bashMajor < 5, `bash older than version 5 (${bashVersion})`);
    const found = bashRuns(ROWS);

    expect(ROWS.map(({ text }, at) => ({ text, runs: found[at] }))).toStrictEqual(
      ROWS.map(({ text, runs }) => ({ text, runs: [...runs].sort() })),
    );
  }, 90_000);
});

// ---------- AC-35: parseCommands and tokensBoth ----------

describe('gate-launchers/AC-35 parseCommands and tokensBoth add the exact reading', () => {
  const script = "echo $'\\''\nls a\necho $'\\''";

  test('gate-launchers/AC-35 parseCommands holds ls as the first word of a segment', () => {
    expect(parseCommands(script).map(({ words }) => words[0])).toContain('ls');
  });

  test('gate-launchers/AC-35 tokensBoth holds ls as the first word after a separator', () => {
    const tokens = tokensBoth(script);
    const afterSeparator = tokens.filter((token, at) => {
      const before = tokens[at - 1];
      return token.kind === 'word' && before?.kind === 'op' && SEPARATORS.has(before.value);
    });

    expect(afterSeparator.map(({ value }) => value)).toContain('ls');
  });

  test('gate-launchers/AC-35 an equal reading drops out, a repeated segment within one reading does not', () => {
    expect(parseCommands('ls a; ls a').map(({ words }) => words)).toStrictEqual([
      ['ls', 'a'],
      ['ls', 'a'],
    ]);
  });
});
