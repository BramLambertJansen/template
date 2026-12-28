import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { decide, parseBash } from '../../starter/hooks/guard.mjs';

// Spec guard-one-reader (docs/template/specs/guard-one-reader.md), AC-5 to AC-8, AC-12 and AC-13: what the guard of an
// app reads and judges once it takes its borders from the exact reader. The environment is fake and every command is
// data: it is only read or judged, never run. `⏎` of the spec is `\n` here.

const env = {
  root: '/repo',
  cwd: '/repo',
  tmp: '/tmp/t',
  migrations: () => ['db/migrations/20260101000000_init.sql'],
  branch: () => 'feat/x',
  ownRoot: () => true,
};

function judged(tool: string, input: Record<string, unknown>, role?: string) {
  return decide({ tool_name: tool, tool_input: input, ...(role === undefined ? {} : { agent_type: role }) }, env);
}

const bash = (command: string, role?: string) => judged('Bash', { command }, role);

function verdictOf({ deny, ask }: ReturnType<typeof decide>): 'deny' | 'ask' | 'allow' {
  if (deny.length > 0) return 'deny';
  return ask.length > 0 ? 'ask' : 'allow';
}

const refusal = (reason: string): string => `unparsable command, refused: ${reason} (#12)`;

// ---------- AC-5: what parseBash returns ----------

/** A word without a glob, a variable or a line continuation. */
const w = (t: string, other: Record<string, unknown> = {}) => ({
  t,
  glob: false,
  dollar: false,
  cont: false,
  gitEscape: false,
  ...other,
});

const redirect = (op: string, t: string) => ({ op, word: w(t) });

const command = (program: string, other: Record<string, unknown> = {}) => ({
  program,
  args: [],
  assigns: [],
  outs: [],
  ins: [],
  redirects: [],
  sep: '',
  depth: 0,
  ...other,
});

function read(script: string) {
  const { cmds, unparsable, opaque } = parseBash(script);
  const commands = cmds.map(({ program, args, assigns, outs, ins, redirects, sep, depth }) => {
    return { program, args, assigns, outs, ins, redirects, sep, depth };
  });
  return { unparsable, opaque, commands };
}

const READ = [
  {
    script: 'FOO=1 cat "a b" $X >o 2>&1 <i',
    commands: [
      command('cat', {
        args: [w('a b'), w('$X', { dollar: true, bare: '' })],
        assigns: [{ name: 'FOO', value: '1' }],
        outs: [w('o')],
        ins: [w('i')],
        redirects: [redirect('>', 'o'), redirect('>&', '1'), redirect('<', 'i')],
      }),
    ],
  },
  {
    script: 'a && (b | c); d &',
    commands: [
      command('a', { sep: '&&' }),
      command('b', { sep: '|', depth: 1 }),
      command('c', { sep: ')', depth: 1 }),
      command('d', { sep: '&' }),
    ],
  },
  {
    script: "cat <<'E'\nit's $(x)\nE\nls",
    commands: [command('cat', { redirects: [redirect('<<', 'E')], sep: '\n' }), command('ls')],
  },
  { script: 'cat <<-E\n\tx\n\tE', commands: [command('cat', { redirects: [redirect('<<-', 'E')], sep: '\n' })] },
  { script: "ls # it's", commands: [command('ls')] },
  {
    script: '((i>3))',
    opaque: ['(('],
    commands: [command('i', { outs: [w('3')], redirects: [redirect('>', '3')], sep: ')', depth: 2 })],
  },
  {
    script: 'echo {a,b}"{c,d}"',
    commands: [command('echo', { args: [w('a{c,d}', { glob: true }), w('b{c,d}', { glob: true })] })],
  },
  { script: 'ls "" \'\'', commands: [command('ls', { args: [w(''), w('')] })] },
  {
    script: 'ls 2>&1<a.txt',
    commands: [command('ls', { ins: [w('a.txt')], redirects: [redirect('>&', '1'), redirect('<', 'a.txt')] })],
  },
  { script: 'cat <&x', commands: [command('cat', { ins: [w('x')], redirects: [redirect('<&', 'x')] })] },
  { script: 'ls 2>&-', commands: [command('ls', { redirects: [redirect('>&', '-')] })] },
  {
    script: 'rm >2> x',
    commands: [command('rm', { outs: [w(''), w('x')], redirects: [redirect('>', ''), redirect('>', 'x')] })],
  },
];

describe('guard-one-reader/AC-5 parseBash returns the commands of a line', () => {
  test.each(READ)('guard-one-reader/AC-5 $script', ({ script, commands, opaque }) => {
    expect(read(script)).toStrictEqual({ unparsable: null, opaque: opaque ?? [], commands });
  });
});

// ---------- AC-6: what gets stricter ----------

const SPEC = path.join(import.meta.dirname, '../../docs/template/specs/guard-one-reader.md');

/** The texts of the code spans of one line of markdown, `⏎` as a newline. */
function codeSpans(line: string): string[] {
  return [...line.matchAll(/(`+)(.+?)(?<!`)\1(?!`)/g)].map((found) => {
    const text = found[2] ?? '';
    const padded = text.startsWith(' ') && text.endsWith(' ');
    return (padded ? text.slice(1, -1) : text).replaceAll('⏎', '\n');
  });
}

/** The table under "What gets stricter": the first span of a row is the reason, the others are commands. */
function stricter(): { reason: string; command: string }[] {
  const section = readFileSync(SPEC, 'utf8').split('### What gets stricter')[1]?.split('\n### ')[0] ?? '';
  const rows = section.split('\n').filter((line) => line.startsWith('| `'));
  return rows.flatMap((line) => {
    const [reason = '', ...commands] = codeSpans(line);
    return commands.map((one) => ({ reason, command: one }));
  });
}

const STRICTER = stricter();

describe('guard-one-reader/AC-6 the table of the spec', () => {
  test('guard-one-reader/AC-6 holds 13 reasons and 28 commands', () => {
    expect(new Set(STRICTER.map(({ reason }) => reason)).size).toBe(13);
    expect(STRICTER).toHaveLength(28);
    expect(STRICTER).toContainEqual({ reason: '`{` inside `${ }`', command: 'cat <<EOF\n${X:-{}\nEOF' });
    expect(STRICTER).toContainEqual({
      reason: 'a quoted number in front of a redirect',
      command: 'echo 2\\\n>out.txt',
    });
  });
});

const TOO_DEEP = 'more than 20 times `((` in each other';
const arithmetic = (times: number): string => `${'(('.repeat(times)}x${'))'.repeat(times)}`;

describe('guard-one-reader/AC-6 what is refused from now on', () => {
  test.each(STRICTER)('guard-one-reader/AC-6 $command: $reason', ({ reason, command: script }) => {
    expect(bash(script).deny).toContain(refusal(reason));
  });

  // A `#` in `(( ))` hides nothing of the line.
  test('guard-one-reader/AC-6 (( #)); git status is refused, as ((1)); git status is', () => {
    expect(verdictOf(bash('((1)); git status'))).toBe('deny');
    expect(verdictOf(bash('(( #)); git status'))).toBe('deny');
  });

  test('guard-one-reader/AC-6 21 times (( in each other is refused, 20 times asks', () => {
    expect(bash(arithmetic(21)).deny).toContain(refusal(TOO_DEEP));
    expect(verdictOf(bash(arithmetic(20)))).toBe('ask');
  });
});

describe('guard-one-reader/AC-6 the neighbours keep their verdict', () => {
  test.each([
    '[[ a =~ (b) ]]',
    '((i++))',
    '((16#ff))',
    '((1\n))',
    "cat <<'E'\nx\nE\n((1\n))",
    'case a in a) ls;; esac',
    'a=(b c)',
  ])('guard-one-reader/AC-6 %s asks', (script) => {
    expect(verdictOf(bash(script))).toBe('ask');
  });

  test.each([
    'echo x >&out.txt',
    "echo x >&'out.txt'",
    'echo a#b',
    'echo "${X:-a}"',
    'ls 2>out.txt',
    'ls 2>&1<a.txt',
    "echo '>&' 2>out.txt",
    'echo "2" >out.txt',
    'ls >',
    "cat <<'EOF'\n$(x) `y` it's\nEOF",
  ])('guard-one-reader/AC-6 %s is allowed', (script) => {
    expect(bash(script)).toStrictEqual({ deny: [], ask: [] });
  });
});

// ---------- AC-7 and AC-8 ----------

describe('guard-one-reader/AC-7 what the guard does not read stays refused', () => {
  test.each([
    'echo `ls`',
    'echo "$(ls)"',
    'echo $((1+2))',
    "echo $'a'",
    'echo $"a"',
    'cat <(ls)',
    'ls >(cat)',
    'echo ${X:-a b}',
    'cat <<EOF\n$(x)\nEOF',
    'cat <<EOF\n`x`\nEOF',
    "cat <<-'E'; ((1\nE\n))\ngit push origin main\nE",
    'cat <<EOF\n${X:=a}\nEOF',
    'cat <<EOF\na\\\nb\nEOF',
    'cat <<EOF\na\\',
    'a[1 2]=3',
    "cat <<'E'; ((1\nE\n))\ngit push origin main\nE",
    'cat <<E"O"F\nx\nEOF',
    'echo a |\\\n| b',
    'echo a >\\\nb',
    '((1<<2))',
    'ls\r',
  ])('guard-one-reader/AC-7 %s', (script) => {
    expect(verdictOf(bash(script))).toBe('deny');
  });
});

describe('guard-one-reader/AC-8 what stands in (( )) is still judged', () => {
  test.each([
    { inside: 'git push origin main', reason: 'push to main is refused: use a branch and a pull request (#7)' },
    { inside: 'x > .env', reason: 'secrets and .env files are not read or written (#1)' },
  ])('guard-one-reader/AC-8 (($inside))', ({ inside, reason }) => {
    const alone = bash(inside).deny;

    expect(alone).toContain(reason);
    expect(bash(`((${inside}))`).deny).toStrictEqual(expect.arrayContaining(alone));
  });
});

// ---------- AC-12: a write to the reader is held as one to the guard ----------

const ROLES = [
  { who: 'the main session', role: undefined, held: 'ask' },
  { who: 'the developer', role: 'developer', held: 'ask' },
  { who: 'the tester', role: 'tester', held: 'deny' },
  { who: 'the reviewer', role: 'reviewer', held: 'deny' },
];

const READER = '.claude/hooks/lib/shell-exact.mjs';
const GUARD = '.claude/hooks/guard.mjs';

const WRITES = [
  {
    form: `Edit of ${READER}`,
    reader: (role?: string) => judged('Edit', { file_path: `/repo/${READER}` }, role),
    guard: (role?: string) => judged('Edit', { file_path: `/repo/${GUARD}` }, role),
  },
  {
    form: `echo x > ${READER}`,
    reader: (role?: string) => bash(`echo x > ${READER}`, role),
    guard: (role?: string) => bash(`echo x > ${GUARD}`, role),
  },
  {
    form: 'rm -rf .claude/hooks/lib',
    reader: (role?: string) => bash('rm -rf .claude/hooks/lib', role),
    guard: (role?: string) => bash('rm -rf .claude/hooks', role),
  },
];

describe('guard-one-reader/AC-12 a write to the reader is held as one to the guard', () => {
  const cases = WRITES.flatMap((write) => ROLES.map((one) => ({ ...write, ...one })));

  test.each(cases)('guard-one-reader/AC-12 $form by $who: $held', ({ reader, guard, role, held }) => {
    expect(verdictOf(guard(role))).toBe(held);
    expect(verdictOf(reader(role))).toBe(held);
    // Also the roles that may not write get the question about the hooks, so the refusal is not the only guard of it.
    const question: unknown = expect.stringContaining("holds the agent's hooks or settings: confirm the change");
    expect(guard(role).ask).toContainEqual(question);
    expect(reader(role).ask).toContainEqual(question);
  });
});

// ---------- AC-13: time ----------

/** The answer and the milliseconds it took. */
function timed(script: string): { found: ReturnType<typeof parseBash>; ms: number } {
  const start = performance.now();
  const found = parseBash(script);
  return { found, ms: performance.now() - start };
}

type Read = ReturnType<typeof parseBash>;
const argsOfFirst = ({ cmds }: Read): number => cmds[0]?.args.length ?? -1;
const commandsNamed =
  (program: string) =>
  ({ cmds }: Read): number =>
    cmds.filter((one) => one.program === program).length;

/** `count` shows that the whole text was read, not given up on. */
const LARGE = [
  { form: '50,000 words', script: () => `echo${' a'.repeat(49_999)}`, count: argsOfFirst, holds: 49_999 },
  { form: '20,000 times ls;', script: () => 'ls;'.repeat(20_000), count: commandsNamed('ls'), holds: 20_000 },
  {
    form: '20,000 redirects',
    script: () => `ls${' >a'.repeat(20_000)}`,
    count: ({ cmds }: Read) => cmds[0]?.outs.length ?? -1,
    holds: 20_000,
  },
  { form: '20,000 quoted words', script: () => `echo${' "a"'.repeat(20_000)}`, count: argsOfFirst, holds: 20_000 },
  { form: '5,000 times ((1));', script: () => '((1));'.repeat(5_000), count: commandsNamed('1'), holds: 5_000 },
  {
    form: '20,000 line continuations',
    script: () => `echo${' a \\\n'.repeat(20_000)}`,
    count: argsOfFirst,
    holds: 20_000,
  },
  {
    form: '500 times (( of 20 deep around x',
    script: () => `${arithmetic(20)};`.repeat(500),
    count: commandsNamed('x'),
    holds: 500,
  },
  {
    form: 'a here-document of 50,000 lines',
    script: () => `cat <<E\n${'x\n'.repeat(50_000)}E`,
    count: commandsNamed('cat'),
    holds: 1,
  },
  {
    form: 'one word with 50,000 line continuations before a ]',
    script: () => `echo a${'\\\n]'.repeat(50_000)}`,
    count: argsOfFirst,
    holds: 1,
  },
  {
    form: '50,000 times ( around x, each closed by itself',
    script: () => `${'('.repeat(50_000)}x${' )'.repeat(50_000)}`,
    count: commandsNamed('x'),
    holds: 1,
  },
];

describe('guard-one-reader/AC-13 parseBash answers within five seconds', () => {
  test.each(LARGE)(
    'guard-one-reader/AC-13 $form',
    ({ script, count, holds }) => {
      const { found, ms } = timed(script());

      expect(ms).toBeLessThan(5_000);
      expect(found.unparsable).toBeNull();
      expect(count(found)).toBe(holds);
    },
    20_000,
  );

  // This deep the answer may also be a refusal, so only the time counts.
  test('guard-one-reader/AC-13 2,000 times (( around x', () => {
    const { found, ms } = timed(arithmetic(2_000));

    expect(ms).toBeLessThan(5_000);
    expect(found.cmds.length > 0 || found.unparsable !== null).toBe(true);
  }, 20_000);
});
