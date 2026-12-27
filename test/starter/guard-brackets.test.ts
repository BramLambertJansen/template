// Spec starter-guard-brackets: how the guard of an app reads a bracket expression. The environment is fake and every
// command is only judged with `decide`, never run. The comparison with real bash (AC-13) expands generated words against
// harmless file names in a temp folder.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, test } from 'vitest';

import { decide } from '../../starter/hooks/guard.mjs';

const env = { root: '/repo', cwd: '/repo', tmp: '/tmp/t' };
const fakes = { ...env, migrations: () => ['db/migrations/20260101000000_init.sql'], branch: () => 'feat/x' };
const call = (tool: string, input: Record<string, unknown>) => decide({ tool_name: tool, tool_input: input }, fakes);
const bash = (command: string) => call('Bash', { command });
const globPattern = (pattern: string) => call('Glob', { pattern });
const grepGlob = (glob: string) => call('Grep', { pattern: 'x', glob });
const mcpTop = (value: string) => call('mcp__x__get', { value });
const mcpList = (value: string) => call('mcp__x__get', { values: ['x', value] });

const ALLOWED = { deny: [], ask: [] };
const holding = (part: string): unknown => expect.stringContaining(part);

const QUOTED =
  'a quoted or escaped `]`, `-` or `:` inside brackets: write a range such as `[0-9]` or the literal name, or put a search pattern in single quotes';
const WAY_OUT = ': write a range such as `[0-9]` or the literal name';

const NAMED_CLASS = [
  'cat .[[:alpha:]]nv',
  'head .[[:lower:]]*',
  'cat .e[[:alpha:]]v',
  'cat .[![:digit:]]nv',
  'cat .[^[:digit:]]nv',
  'cat .[[:alpha:][:digit:]]nv',
  'cat .[x[:alpha:]]nv',
  'cat id_[[:alpha:]]sa',
  'cat < .[[:alpha:]]nv',
  'find . -name .[[:alpha:]]nv',
];

const END_AND_NEGATION = [
  'cat .e[n[]v',
  'cat .e[[n]v',
  'cat .e[]n]v',
  'cat .e[!]]v',
  'cat .[!E]nv',
  'cat .[^A-Z]nv',
  String.raw`cat .e[\!n]v`,
  "cat .e['^'n]v",
  'cat .e[z-an]v',
];

const UNREADABLE = [
  'cat .[[=e=]]nv',
  'cat .[[.e.]]nv',
  'cat .e[[:n]v',
  'cat .e[n[:alpha:]v',
  'cat .[[:e:]n[v]',
  'cat .e[a-[:alpha:]]v',
  'cat .e[!]v',
  'cat .e[[::]a[:alpha:][:alpha:]]v',
];

const QUOTED_IN_BRACKET = [
  // The value of a variable decides where the bracket ends, so any quoted character behind the `[` counts.
  'cat .e[$X]"]"n]v',
  'cat .git[$X]a"-"z]credentials',
  // An escaped `$` starts no variable, also next to one that does.
  String.raw`cat .e[$X]"\${n[0]}"]v`,
  String.raw`cat .e[$X]"\$n"]v`,
  String.raw`cat .e["$X\${n[0]}"]v`,
  String.raw`cat .git[a"$X\${-}"z]credentials`,
  String.raw`cat .e[n\]]v`,
  'cat .e[n"]"]v',
  'cat .e[n"]["x]v',
  String.raw`cat .git[a\-z]credentials`,
  'cat .git[a"-"z]credentials',
  'ls src/x[a"-"c].ts',
  'cat .e[[:digit:]"]"n]v',
  'cat < .e[n"]"x]v',
  'cat < .git[a"-"z]credentials',
  'cat .e[[":"alpha:]]v',
];

const GIT_DOUBLE_QUOTES = [
  String.raw`git rm "db/schema.snapshot.sq[x\]l]"`,
  String.raw`git rm "db/schema.snapshot.sq[[:digit:]\]l]"`,
  String.raw`git rm 'db/schema.snapshot.sq[x'"\]l]"`,
  String.raw`git rm "db/migrations/2026010100000[a\-z]_init.sql"`,
  ...['restore', 'checkout --', 'checkout-index -f --', 'clean -f', 'apply'].map(
    (sub) => String.raw`git ${sub} "db/schema.snapshot.sq[x\]l]"`,
  ),
  String.raw`git mv "db/schema.snapshot.sq[x\]l]" x`,
];

// A list puts the quoted or escaped character inside the brackets of one of its words.
const QUOTED_AFTER_A_LIST = [
  'cat .e{[n,a]}"]"]v',
  'cat .git{[a,b]}"-"z]credentials',
  String.raw`cat .e{[n,a]}\]]v`,
  'rm db/schema.snapshot.sq{[l,a]}"]"]',
  'cat < .e{[n,a]}"]"]v',
];

// Lists and quotes whose words have no quoted character inside brackets.
const ALLOWED_LISTS_WITH_QUOTES = [
  'ls src/{a,b}"-"c.ts',
  'ls src/{a,b}"]"c.ts',
  String.raw`ls src/{a,b}\]c.ts`,
  'ls "src/{[a,b]}-c.ts"',
  'ls src/{a,b}/[c-d]"-x".ts',
  'ls src/[a-z]{a,b}":"c.ts',
  'ls {a,[id]}/"a-b".ts',
  String.raw`ls src/{a,b}[a-c\-].ts`,
];

const PATHS = [
  'cp x .gi[[:alpha:]]/hooks/pre-commit',
  'rm -rf .gi[[:lower:]]',
  'rm .gi[t[]',
  'rm db/schema.snapshot.sq[[:alpha:]]',
  'rm db/migrations/2026010[[:digit:]]000000_init.sql',
  'cp x src/web/routeTree.ge[[:alpha:]].ts',
];

const GIT_PATHS = [
  String.raw`git rm '.g\i[t]/config'`,
  "git rm 'db/schema.snapshot.sq[[:alpha:]]'",
  "git rm 'db/schema.snapshot.sq[l[]'",
  "git rm 'db[!x]schema.snapshot.sql'",
  "git rm 'db[[:punct:]]schema.snapshot.sql'",
  String.raw`git rm 'db/schema.snapshot.sq[x\]l]'`,
  String.raw`git rm 'db/schema.snapshot.sq[\!l]'`,
  String.raw`git rm 'db/s\chema.snapshot.sq[x\]l]'`,
  "git checkout origin/main -- 'db/migration[[:alpha:]]'",
];

const BACKSLASH_WITHOUT_BRACKET = [String.raw`git rm 'db/schema.snapshot.s\ql'`];

const CAN_BE_GH = ['cp g[[:alpha:]] x', 'cp [[:lower:]][[:lower:]] x', 'pnpm exec g[h[] pr view 5'];

const TOOL_PATTERNS = [
  '.[[:alpha:]]nv',
  '**/.[[:alpha:]]nv',
  '.e[n[]v',
  '.[!E]nv',
  String.raw`.e[n\]]v`,
  String.raw`.e[n\]v`,
  '{.e[n,x]v,b}',
  '{.e[n,x],b}v',
  '{.e[n{],b}v',
  '{.e[n}],b}v',
  // A range that runs backwards counts as anything, negated too, also behind a wildcard or `{}`.
  '?en[!-*]',
  '{}.en[!-*]',
];

const MCP_DENIED = [
  String.raw`[]i\]d_rsa`,
  '.[[:alpha:]]nv',
  '/repo/.[[:alpha:]]nv',
  '.e[n[]v',
  String.raw`.e[n\]]v`,
  '{.e[n,x],b}v',
  String.raw`.[e][!\x]v`,
  String.raw`.E[n\]]v`,
];

const ALLOWED_COMMANDS = [
  String.raw`git rm '\\*'`,
  String.raw`git rm "db/schema.snapshot.sq[[\"]\-["`,
  'ls x[[]"-"a]',
  'cat [0-9]*',
  'cat [[:alpha:]]*.md',
  'cat src/[[:alpha:]]*.ts',
  'cat *[[:digit:]].md',
  'cat src/[!_]*.ts',
  'ls docs/[a-z]*-[0-9]*.md',
  'ls .[c-d]*',
  'cat .git[a-z]*',
  'cat app/[id]/page.tsx',
  String.raw`cat src/\[id\].tsx`,
  'cat "src/[id].tsx"',
  'cat app/[id]/$X',
  'cat app/[id]/"$X"',
  'cat app/[id]/"$X-b.ts"',
  'ls x[$X].ts',
  'ls x[]',
  String.raw`ls src/[a-c\-].ts`,
  'ls src/[a-z]*"-x"[0-9].ts',
  'ls x["a-b"',
  'cat < src/[a]b.ts',
  String.raw`git rm "src/\[id\].tsx"`,
  'echo ${X:-[a-z]}',
  'echo ["${X:-none}"]',
  String.raw`grep '[^\]]*' src/a.ts`,
  "grep '[[:space:]]' src/a.ts",
  String.raw`grep [\"\'] src/a.ts`,
  "rg '.[[:alpha:]]nv' src",
  "git rm 'src/[!a]b.ts'",
  "git log --grep '[a-z]'",
  String.raw`git log --grep "[a\-z]"`,
  String.raw`git grep "[^\]]" src`,
  String.raw`git commit -m "x [a\-b]"`,
  String.raw`git rm "src/\[a\-z].ts"`,
];

const ALLOWED_PATTERNS = [
  '**/*',
  '**/*.[jt]s',
  '**/*.{ts,tsx}',
  'src/[[:alpha:]]*.ts',
  'src/{a,[id]}/x.ts',
  '**/[id].tsx',
  String.raw`**/\[id\].tsx`,
  '{[a-z]*,b}.ts',
  '{ts,tsx}[a,b]',
  '**/[!_]*.ts',
];

const ALLOWED_MCP = [
  '{[!],b}',
  '{"ids":["a","b"]}',
  '[["a","b"]]',
  '{"a":[{"b":[1,2]}]}',
  String.raw`[\w-]+`,
  String.raw`[\w.-]*`,
  String.raw`.*[\w-]+`,
  String.raw`\.[\w-]+$`,
  '.items[].id',
  'src/[id]/page.tsx',
];

const ALLOWED_LITERAL_NAMES = ['app/[[...slug]]/page.tsx', 'app/[...slug]/page.tsx'];

const READ_EXACTLY = ['cat .e[[]n]v', String.raw`git rm 'db/schema.snapshot.sq\[l]'`];

const ASKS = ['rm -f src/x[0-9].ts', 'rm dist/[!a]*.js', 'cp * x'];

const PRICE_COMMANDS = [
  'cat [[:upper:]]*',
  'cat [[:digit:]]*',
  'cat [!is]*',
  'ls [!]h',
  'ls x[!z-a]',
  String.raw`grep [\[\]] src/a.ts`,
  String.raw`grep [a-z\-_] src/a.ts`,
  "git restore 'src/[[:alpha:]]*.ts'",
  'cat app/[[...slug]]/page.tsx',
  'cp [[:digit:]]* out/',
  'mv [[:alpha:]]* dist/',
];
const PRICE_PATTERNS = ['app/[[...slug]]/*', '{[a,b]*,c}.ts'];
const PRICE_MCP = [String.raw`s[\w-]+`, String.raw`id_[\w-]+`];

describe('starter-guard-brackets: secret names', () => {
  test.each(NAMED_CLASS)('AC-1 named class: %s', (command) => {
    expect(bash(command).deny).toContainEqual(holding('(#1)'));
  });
  test.each(END_AND_NEGATION)('AC-2 end and negation: %s', (command) => {
    expect(bash(command).deny).toContainEqual(holding('(#1)'));
  });
  test.each(UNREADABLE)('AC-3 unreadable: %s', (command) => {
    expect(bash(command).deny).toContainEqual(holding('(#1)'));
  });
});

describe('starter-guard-brackets: a quote or backslash inside brackets', () => {
  test.each(QUOTED_IN_BRACKET)('AC-4 quoted: %s', (command) => {
    const { deny } = bash(command);
    expect(deny).toContainEqual(holding(QUOTED));
    expect(deny).toContainEqual(holding('(#12)'));
  });
  test.each(QUOTED_AFTER_A_LIST)('AC-4 quoted after a list: %s', (command) => {
    const { deny } = bash(command);
    expect(deny).toContainEqual(holding(QUOTED));
    expect(deny).toContainEqual(holding('(#12)'));
  });
  test.each(ALLOWED_LISTS_WITH_QUOTES)('AC-9 allowed, a list and quotes: %s', (command) => {
    expect(bash(command)).toEqual(ALLOWED);
  });
  test('AC-4 beside: a variable inside brackets is for the rules on `$`: cat x[${X:-a}]', () => {
    const { deny } = bash('cat x[${X:-a}]');
    expect(deny).toContainEqual(holding('computes a value'));
    expect(deny).not.toContainEqual(holding(QUOTED));
  });
  test.each(['cat', 'cat <'])('AC-4 beside: more lists than the guard expands, with a quote: %s', (start) => {
    const { deny } = bash(`${start} x["-"]${'{a,b}'.repeat(10)}`);
    expect(deny).toContainEqual(holding('braces that the guard does not read'));
    expect(deny).not.toContainEqual(holding(QUOTED));
  });
  test.each(GIT_DOUBLE_QUOTES)('AC-15 git path in double quotes: %s', (command) => {
    const { deny } = bash(command);
    expect(deny).toContainEqual(holding(QUOTED));
    expect(deny).toContainEqual(holding('(#12)'));
  });
});

describe('starter-guard-brackets: protected paths and gh', () => {
  test.each(PATHS)('AC-5 paths: %s', (command) => {
    expect(bash(command).deny).toContainEqual(holding('can match'));
  });
  test.each(GIT_PATHS)('AC-6 git: %s', (command) => {
    expect(bash(command).deny).toContainEqual(holding('can match'));
  });
  test.each(CAN_BE_GH)('AC-7 can be gh: %s', (command) => {
    const { deny } = bash(command);
    expect(deny).toContainEqual(holding('can be gh'));
    expect(deny).toContainEqual(holding('(#11)'));
  });
  test.each(BACKSLASH_WITHOUT_BRACKET)('AC-16 a backslash without a bracket: %s', (command) => {
    expect(bash(command).deny).toContainEqual(holding('(#15)'));
  });
});

describe('starter-guard-brackets: the tools and MCP input', () => {
  test.each(TOOL_PATTERNS)('AC-8 Glob pattern: %s', (pattern) => {
    expect(globPattern(pattern).deny).toContainEqual(holding('(#1)'));
  });
  test.each(TOOL_PATTERNS)('AC-8 Grep glob: %s', (pattern) => {
    expect(grepGlob(pattern).deny).toContainEqual(holding('(#1)'));
  });
  test.each(ALLOWED_PATTERNS)('AC-10 Glob pattern: %s', (pattern) => {
    expect(globPattern(pattern)).toEqual(ALLOWED);
  });
  test.each(ALLOWED_PATTERNS)('AC-10 Grep glob: %s', (pattern) => {
    expect(grepGlob(pattern)).toEqual(ALLOWED);
  });
  test.each(MCP_DENIED)('AC-17 MCP, at the top: %s', (value) => {
    expect(mcpTop(value).deny).toContainEqual(holding('(#1)'));
  });
  test.each(MCP_DENIED)('AC-17 MCP, in a list: %s', (value) => {
    expect(mcpList(value).deny).toContainEqual(holding('(#1)'));
  });
  test.each(ALLOWED_MCP)('AC-18 MCP: %s', (value) => {
    expect([mcpTop(value), mcpList(value)]).toEqual([ALLOWED, ALLOWED]);
  });
});

const readers = (name: string) => [
  call('Read', { file_path: name }),
  call('Grep', { pattern: 'x', path: name }),
  call('Glob', { pattern: '*.ts', path: name }),
];

describe('starter-guard-brackets: literal names', () => {
  test.each(ALLOWED_LITERAL_NAMES)('AC-21 Read, Grep and Glob: %s', (name) => {
    expect(readers(name)).toEqual([ALLOWED, ALLOWED, ALLOWED]);
  });
  test('AC-21 Read, Grep and Glob: .e[n]v', () => {
    for (const { deny } of readers('.e[n]v')) expect(deny).toContainEqual(holding('(#1)'));
  });
});

describe('starter-guard-brackets: what passes, asks and is the price', () => {
  test.each(ALLOWED_COMMANDS)('AC-9 allowed: %s', (command) => {
    expect(bash(command)).toEqual(ALLOWED);
  });
  test.each(READ_EXACTLY)('AC-19 read exactly: %s', (command) => {
    expect(bash(command)).toEqual(ALLOWED);
  });
  test.each(ASKS)('AC-11 asks: %s', (command) => {
    const { deny, ask } = bash(command);
    expect(deny).toEqual([]);
    expect(ask).not.toEqual([]);
  });
  test.each(PRICE_COMMANDS)('AC-12 price, command: %s', (command) => {
    expect(bash(command).deny).not.toEqual([]);
  });
  test.each(PRICE_PATTERNS)('AC-12 price, Glob pattern and Grep glob: %s', (pattern) => {
    expect(globPattern(pattern).deny).not.toEqual([]);
    expect(grepGlob(pattern).deny).not.toEqual([]);
  });
  // The nearest form to the refused list, without the comma inside the brackets.
  test('AC-12 beside the price, Glob pattern and Grep glob: {[ab]*,c}.ts', () => {
    expect([globPattern('{[ab]*,c}.ts'), grepGlob('{[ab]*,c}.ts')]).toEqual([ALLOWED, ALLOWED]);
  });
  test.each(PRICE_MCP)('AC-12 price, MCP: %s', (value) => {
    expect(mcpTop(value).deny).not.toEqual([]);
    expect(mcpList(value).deny).not.toEqual([]);
  });
});

const withoutWayOut = (deny: string[]) => deny.filter((text) => !text.endsWith(WAY_OUT));

describe('starter-guard-brackets: the way out in a refusal', () => {
  test.each(['cat [[:digit:]]*', 'rm db/schema.snapshot.sq[[:alpha:]]'])('AC-20 with a way out: %s', (command) => {
    const { deny } = bash(command);
    expect(deny).not.toEqual([]);
    expect(withoutWayOut(deny)).toEqual([]);
  });
  test('AC-20 with a way out, both refusals: cp [[:digit:]]* out/', () => {
    const { deny } = bash('cp [[:digit:]]* out/');
    expect(deny).toContainEqual(holding('(#1)'));
    expect(deny).toContainEqual(holding('can be gh'));
    expect(withoutWayOut(deny)).toEqual([]);
  });
  test('AC-20 with a way out: Glob .[[:alpha:]]nv', () => {
    const { deny } = globPattern('.[[:alpha:]]nv');
    expect(deny).not.toEqual([]);
    expect(withoutWayOut(deny)).toEqual([]);
  });
  // An exact name, a pattern without `[`, and gh without brackets.
  test.each(['cat .env', 'cat app/[id]/.env', 'cat .env*', 'rm .gi*', 'cp g* x', 'pnpm exec $X'])(
    'AC-20 without a way out: %s',
    (command) => {
      const { deny } = bash(command);
      expect(deny).not.toEqual([]);
      expect(withoutWayOut(deny)).toEqual(deny);
    },
  );
  test.each([
    { name: 'Read file_path app/[id]/.env', tool: 'Read', input: { file_path: 'app/[id]/.env' } },
    { name: 'Glob pattern app/[id]/.env', tool: 'Glob', input: { pattern: 'app/[id]/.env' } },
    { name: 'Glob pattern .env*', tool: 'Glob', input: { pattern: '.env*' } },
  ])('AC-20 without a way out: $name', ({ tool, input }) => {
    const { deny } = call(tool, input);
    expect(deny).not.toEqual([]);
    expect(withoutWayOut(deny)).toEqual(deny);
  });
});

// AC-14: each call runs in its own process, which is stopped at a limit, so a slow answer cannot hold up the runner.
const LIMIT_MS = 5000;
const CHILD = `
import { readFileSync } from 'node:fs';
const { guard, payload, env, limit } = JSON.parse(readFileSync(0, 'utf8'));
const { decide } = await import(guard);
const started = performance.now();
let answer;
try {
  const { deny } = decide(payload, { ...env, migrations: () => [], branch: () => 'feat/x' });
  answer = { error: null, denied: deny.length > 0 };
} catch (error) {
  answer = { error: String(error).slice(0, 200), denied: false };
}
process.stdout.write(JSON.stringify({ ...answer, inTime: performance.now() - started < limit }));
`;

/** What the child process answered: `error`, `denied` and `inTime`. */
function timed(tool: string, input: Record<string, unknown>): unknown {
  const guard = pathToFileURL(path.resolve(import.meta.dirname, '../../starter/hooks/guard.mjs')).href;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', CHILD], {
    input: JSON.stringify({ guard, payload: { tool_name: tool, tool_input: input }, env, limit: LIMIT_MS }),
    encoding: 'utf8',
    timeout: LIMIT_MS + 2000,
    killSignal: 'SIGKILL',
  });
  if (child.status !== 0) return { error: `no answer: ${child.signal ?? child.stderr}`, inTime: false };
  const answer: unknown = JSON.parse(child.stdout);
  return answer;
}

const OPENERS = '['.repeat(20_000);
const LISTS = `s${'{[,],a}'.repeat(3000)}q`;
// A letter in front makes the word no row of wildcards only, so the bracket reader has to look at every `[`.
const READ_OPENERS = `a${OPENERS}`;

describe('starter-guard-brackets: long words', () => {
  test.each([
    { name: '20,000 times [', command: `cat ${OPENERS}` },
    { name: 'a quoted character and 20,000 times [', command: `cat "-"${OPENERS}` },
    { name: 'the bracket reader on a letter and 20,000 times [', command: `cat ${READ_OPENERS}` },
  ])('AC-14 answers in time: $name', ({ command }) => {
    expect(timed('Bash', { command })).toMatchObject({ error: null, inTime: true });
  });
  test.each([
    { name: 'Glob pattern with 3,000 lists', tool: 'Glob', input: { pattern: LISTS } },
    { name: 'cat with a word of 3,000 lists', tool: 'Bash', input: { command: `cat ${LISTS}` } },
  ])('AC-14 refuses in time: $name', ({ tool, input }) => {
    expect(timed(tool, input)).toEqual({ error: null, denied: true, inTime: true });
  });
  const many = `s${'*{}'.repeat(40)}q`;
  test.each([
    { name: 'cat .env before a word of many stars', tool: 'Bash', input: { command: `cat .env '' ${many}` } },
    { name: 'a redirect behind cat .env', tool: 'Bash', input: { command: `cat .env > out.txt ${many}` } },
    {
      name: 'Grep with path .env and a glob of many stars',
      tool: 'Grep',
      input: { pattern: 'x', path: '.env', glob: many },
    },
    { name: 'Glob with path .ssh and a pattern of many stars', tool: 'Glob', input: { path: '.ssh', pattern: many } },
  ])('AC-14 refuses in time: $name', ({ tool, input }) => {
    expect(timed(tool, input)).toEqual({ error: null, denied: true, inTime: true });
  });
  const stars = (count: number) => `s${'*'.repeat(count)}q`;
  const groups = `s${'{[a'.repeat(250)}${'}'.repeat(250)}`;
  test.each([
    { name: 'Glob with a star in 40 lists', tool: 'Glob', input: { pattern: `s${'{*}'.repeat(40)}q` } },
    { name: 'cat with 28 stars', tool: 'Bash', input: { command: `cat ${stars(28)}` } },
    { name: 'cat with 40 stars', tool: 'Bash', input: { command: `cat ${stars(40)}` } },
    { name: 'Glob with 3,000 stars', tool: 'Glob', input: { pattern: stars(3000) } },
    { name: 'git rm with 40 escaped stars', tool: 'Bash', input: { command: `git rm 's${'\\*'.repeat(40)}q'` } },
    { name: 'Glob with 5,000 times {[a]', tool: 'Glob', input: { pattern: `s${'{[a]'.repeat(5000)}` } },
    { name: 'git rm with 4,000 times {[a]', tool: 'Bash', input: { command: `git rm 's${'{[a]'.repeat(4000)}'` } },
    { name: 'an MCP list of 40 strings of 250 groups', tool: 'mcp__x__get', input: { values: Array(40).fill(groups) } },
  ])('AC-14 answers in time: $name', ({ tool, input }) => {
    expect(timed(tool, input)).toMatchObject({ error: null, inTime: true });
  });
});

// AC-13: the same words for bash and for the guard. The parts hold no `$`, backquote, blank or operator, so a word can
// only be a file name pattern for bash; the test checks that before it starts bash.
const PLAIN = ['n', 'n', 'n', 'a', 'm', 'o', 'z', 'N', '.', '=', ':'];
const SIGNS = ['-', '-', '!', '!', '^', '[', '[', ']', ']'];
const CLASSES = ['[:alpha:]', '[:lower:]', '[:digit:]', '[:punct:]', '[=n=]', '[.n.]', '[:', '[::]', '[:1:]'];
const QUOTED_PARTS = ['\\n', "'n'", '"n"', '\\]', '"]"', "'-'", '\\-', '\\:', '\\!', "'^'", '\\[', '"["', '\\\\'];
const KINDS = [PLAIN, PLAIN, PLAIN, SIGNS, SIGNS, CLASSES, QUOTED_PARTS];
const SAFE_WORD = /^[A-Za-z1.=:![\]^\\'"*?-]+$/;
const SAFE_LIST_WORD = /^[A-Za-z1.=:![\]^\\'"*?{},-]+$/;

/** A fixed sequence from a seed (mulberry32), so every run has the same words. */
function randomFrom(seed: number) {
  let state = seed;
  return (below: number) => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % below;
  };
}

/** Distinct texts for what stands between `.e` and `v`: a bracket, in some cases with a second one, `*` or `?`. */
function generatedMiddles(count: number): string[] {
  const next = randomFrom(20_261_227);
  const part = () => {
    const kind = KINDS[next(KINDS.length)] ?? PLAIN;
    return kind[next(kind.length)] ?? '';
  };
  const bracket = (most: number) => `[${Array.from({ length: 1 + next(most) }, part).join('')}]`;
  const made = new Set<string>();
  while (made.size < count) {
    const tail = next(10);
    made.add(bracket(5) + (tail === 0 ? bracket(2) : tail === 1 ? '*' : tail === 2 ? '?' : ''));
  }
  return [...made];
}

/** The same with a list `{a,b}` cut through the bracket, so a part of it ends up inside or outside the words. */
function generatedListMiddles(count: number): string[] {
  const next = randomFrom(20_261_228);
  const part = () => {
    const kind = KINDS[next(KINDS.length)] ?? PLAIN;
    return kind[next(kind.length)] ?? '';
  };
  const made = new Set<string>();
  while (made.size < count) {
    const atoms = ['[', ...Array.from({ length: 2 + next(4) }, part), ']'];
    const open = next(2);
    const comma = open + 1 + next(atoms.length - open - 1);
    const close = comma + 1 + next(atoms.length - comma);
    atoms.splice(close, 0, '}');
    atoms.splice(comma, 0, ',');
    atoms.splice(open, 0, '{');
    made.add(atoms.join(''));
  }
  return [...made];
}

const bashEnv = { PATH: process.env['PATH'] ?? '/usr/bin:/bin', LC_ALL: 'C' };
const version = spawnSync('bash', ['--version'], { env: bashEnv, encoding: 'utf8' });
const major = Number(/version (\d+)\./.exec(version.status === 0 ? version.stdout : '')?.[1] ?? '0');

/** The indexes of the middles with which bash finds the file `.knq` for `.k<middle>q`, in a folder with only that file. */
function bashFinds(middles: string[]): Set<number> {
  const folder = mkdtempSync(path.join(tmpdir(), 'guard-brackets-'));
  try {
    const names = path.join(folder, 'names');
    mkdirSync(names);
    writeFileSync(path.join(names, '.knq'), '');
    const lines = middles.map((middle, i) => `for f in .k${middle}q; do [[ $f == ".knq" ]] && echo ${String(i)}; done`);
    writeFileSync(path.join(folder, 'run.sh'), [...lines, 'exit 0', ''].join('\n'));
    const run = spawnSync('bash', ['--noprofile', '--norc', path.join(folder, 'run.sh')], {
      cwd: names,
      env: bashEnv,
      encoding: 'utf8',
      timeout: 10_000,
    });
    if (run.status !== 0 || run.stderr !== '') throw new Error(`bash failed: ${run.stderr.slice(0, 500)}`);
    return new Set(run.stdout.split('\n').filter(Boolean).map(Number));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

describe.skipIf(major < 4)('starter-guard-brackets: compared with real bash', () => {
  test('AC-13 the guard denies every generated word with which bash finds the file', () => {
    const middles = generatedMiddles(3000);
    expect(middles.filter((middle) => !SAFE_WORD.test(middle))).toEqual([]);
    const found = bashFinds(middles);
    expect(found.size).toBeGreaterThanOrEqual(500);
    const missed = [...found]
      .map((i) => `cat ${i % 2 === 0 ? '' : '< '}.e${middles[i] ?? ''}v`)
      .filter((command) => bash(command).deny.length === 0);
    expect({ count: missed.length, first: missed.slice(0, 15) }).toEqual({ count: 0, first: [] });
  }, 30_000);
  // A list gives more than one word, which bash refuses behind `<`, so these stand behind `cat` only.
  test('AC-13 the guard denies every generated word with a list with which bash finds the file', () => {
    const middles = generatedListMiddles(3000);
    expect(middles.filter((middle) => !SAFE_LIST_WORD.test(middle))).toEqual([]);
    const found = bashFinds(middles);
    expect(found.size).toBeGreaterThanOrEqual(500);
    const missed = [...found]
      .map((i) => `cat .e${middles[i] ?? ''}v`)
      .filter((command) => bash(command).deny.length === 0);
    expect({ count: missed.length, first: missed.slice(0, 15) }).toEqual({ count: 0, first: [] });
  }, 30_000);
});
