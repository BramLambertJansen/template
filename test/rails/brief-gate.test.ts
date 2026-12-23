import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, assert, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { snelleGates } from '../../scripts/kit/gate-fast.mjs';
import { gates } from '../../scripts/kit/gates.mjs';

// Spec brief-gate: `scripts/kit/brief-gate.mjs` (`pnpm check:brief`) ties every "Done when" line of the brief in the PR
// body to a live test. API the tests expect: briefItems(body) -> string[] | null; briefGate({ body, read }) ->
// { errors, criteria } (errors without the `check:brief: ` prefix); liveTitles(text, file, { testsOnly: true }).

const ROOT = path.join(import.meta.dirname, '../..');
const SCRIPT = path.join(ROOT, 'scripts/kit/brief-gate.mjs');
const FLOOR_TESTS = path.join(ROOT, 'scripts/kit/floor-tests.mjs');
// Loaded dynamically and parsed, so this file compiles and lints before the module and the option exist.
const mod: unknown = await import(SCRIPT).catch(() => null);
const floorTests: unknown = await import(FLOOR_TESTS);

function call(source: unknown, name: string, ...args: unknown[]): unknown {
  const fn: unknown = typeof source === 'object' && source !== null ? Reflect.get(source, name) : undefined;
  if (typeof fn !== 'function') assert.fail(`${name} is not exported (module missing or incomplete)`);
  return Reflect.apply(fn, undefined, args);
}

const itemsShape = z.array(z.string()).nullable();
const gateShape = z.strictObject({
  errors: z.array(z.string()),
  criteria: z.number().nullable(),
  spec: z.string().optional(),
});
const titlesShape = z.instanceof(Set);
const briefItems = (body: string | null) => itemsShape.parse(call(mod, 'briefItems', body));
const liveTitles = (text: string, file: string, ...options: unknown[]) =>
  [...titlesShape.parse(call(floorTests, 'liveTitles', text, file, ...options))].map(String).toSorted();

type Files = Record<string, string>;
function gate(body: string | null, files: Files = {}) {
  const reads: string[] = [];
  const read = (file: string): string | null => {
    reads.push(file);
    return files[file] ?? null;
  };
  return { ...gateShape.parse(call(mod, 'briefGate', { body, read })), reads };
}

const lines = (...parts: string[]) => parts.join('\n');
const brief = (...done: string[]) => lines('## Spec', '', 'Goal: g', '', 'Done when:', ...done);
const FILE = 'test/a.test.ts';
const item = (criterion: string, file = FILE) => `- ${criterion} — \`${file}\``;
const tests = (...titles: string[]) => titles.map((title) => `test(${JSON.stringify(title)}, () => {});`).join('\n');

const noTitle = (criterion: string, file = FILE) => `"${criterion}": no live test in ${file} has this title`;
const taken = (criterion: string, file = FILE) => `"${criterion}": its test in ${file} already proves another line`;
const writeAs = (line: string) => `"${line}": write it as - <criterion> — <test file in backticks>`;
const notTestFile = (criterion: string, file: string) => `"${criterion}": ${file} is not a test file`;
const missing = (criterion: string, file: string) => `"${criterion}": ${file} does not exist`;
const unparsed = (criterion: string, file: string) => `"${criterion}": ${file} cannot be parsed`;
const EMPTY = 'the brief has no criteria under "Done when:"';

describe('brief-gate/AC-1: briefItems finds the brief', () => {
  const found: [string, string, string[]][] = [
    ['a plain brief', brief('- a'), ['a']],
    ['a \\r\\n body', brief('- a', '- b').replaceAll('\n', '\r\n'), ['a', 'b']],
    ['a lower case heading with more text', lines('## spec and brief', 'Goal: g', 'Done when:', '- a'), ['a']],
    ['text before the heading', lines('## Summary', 'Done when:', '- no', brief('- a')), ['a']],
    ['a section that ends at ##', lines(brief('- a'), '## Other', '- no', 'Done when:', '- no'), ['a']],
    ['a section that ends at #', lines(brief('- a'), '# Other', '- no'), ['a']],
    ['only the first ## Spec', lines(brief('- a'), '## Spec', 'Done when:', '- no'), ['a']],
    ['a closed HTML comment', brief('- a', '<!-- - no', '- no -->', '- b'), ['a', 'b']],
    ['an unclosed HTML comment', brief('- a', '<!--', '- no', '- no'), ['a']],
    ['labels in any case', lines('## SPEC', 'GOAL: g', 'done WHEN:', '- a'), ['a']],
    ['bold labels, colon inside', lines('## Spec', '**Goal:** g', '**Done when:**', '- a'), ['a']],
    ['bold labels, colon outside', lines('## Spec', '**Goal**: g', '**Done when**:', '- a'), ['a']],
    ['### headings without a colon', lines('## Spec', '### Goal', 'g', '### Done when', '- a'), ['a']],
    ['#### headings', lines('## Spec', '#### Goal', 'g', '#### Done when', '- a'), ['a']],
    ['Goal without Done when', lines('## Spec', 'Goal: g', '- a'), []],
    ['Done when without Goal', lines('## Spec', 'Done when:', '- a'), ['a']],
    ['nothing under Done when', lines(brief(), '', 'Paths: x'), []],
    ['indented labels only', lines('## Spec', '    Goal: g', '    Done when:', '    - a'), []],
    ['a list marker before Goal only', lines('## Spec', '- Goal: g'), []],
    ['list-marked labels only', lines('## Spec', '- Goal: g', '- Done when:', '- a'), []],
  ];
  test.each(found)('brief-gate/AC-1: reads %s', (_name, body, expected) => {
    expect(briefItems(body)).toEqual(expected);
  });

  const none: [string, string | null][] = [
    ['a null body', null],
    ['an empty body', ''],
    ['no ## Spec heading', lines('Goal: g', 'Done when:', '- a')],
    ['a ### Spec heading only', lines('### Spec', 'Goal: g', 'Done when:', '- a')],
    ['no Goal and no Done when label', lines('## Spec', 'docs/specs/x.md', '- a')],
    ['label names without a colon', lines('## Spec', 'Goal', 'Done when', '- a')],
    ['labels only after the section', lines('## Spec', 'x', '## Other', 'Goal: g', 'Done when:', '- a')],
    ['a brief under the second ## Spec', lines('## Spec', 'x', brief('- a'))],
    ['a brief inside a comment', lines('<!--', brief('- a'), '-->')],
    ['a brief after an unclosed comment', lines('<!--', brief('- a'))],
  ];
  test.each(none)('brief-gate/AC-1: gives null for %s', (_name, body) => {
    expect(briefItems(body)).toBeNull();
  });
});

describe('brief-gate/AC-2: nothing under Done when is lost', () => {
  const rows: [string, string[], string[]][] = [
    ['- and * markers', ['- a', '* b'], ['a', 'b']],
    ['up to three spaces before a marker', [' - a', '  - b', '   * c'], ['a', 'b', 'c']],
    ['check boxes', ['- [ ] a', '- [x] b', '* [x] c'], ['a', 'b', 'c']],
    ['blank lines', ['', '- a', '', '', '- b', ''], ['a', 'b']],
    ['indented continuation lines', ['- a', '  more', '    and more', '- b'], ['a more and more', 'b']],
    ['a marker after four spaces', ['- a', '    - sub'], ['a - sub']],
    ['an indented label', ['- a', '  Paths: src', '- b'], ['a Paths: src', 'b']],
    ['a list-marked label', ['- Tests: x', '- b'], ['Tests: x', 'b']],
    ['a plain line', ['- a', 'loose text', '- b'], ['a', '? loose text', 'b']],
    ['a numbered item', ['1. first'], ['? 1. first']],
    ['a marker without a space', ['-a'], ['? -a']],
    ['an unknown label', ['- a', 'Notes: n'], ['a', '? Notes: n']],
    ['a heading that is no label', ['- a', '### Other'], ['a', '? ### Other']],
    ['a fence opened in the list', ['- a', '```', 'code', '```', '- b'], ['a', '? ```', '? code', '? ```', 'b']],
    ['a second Done when', ['- a', 'Paths: p', '- no', 'Done when:', '- b'], ['a', 'b']],
    ['a second Done when with text', ['- a', 'Done when: also'], ['a', '? also']],
  ];
  test.each(rows)('brief-gate/AC-2: keeps %s', (_name, done, expected) => {
    expect(briefItems(brief(...done))).toEqual(expected);
  });

  test('brief-gate/AC-2: keeps an indented line without an entry before it, with a question mark', () => {
    expect(briefItems(brief('    - deep', '- a'))).toEqual([expect.stringMatching(/^\? +- deep$/), 'a']);
  });

  const inline: [string, string][] = [
    ['a plain label', 'Done when: none'],
    ['a bold label', '**Done when:** none'],
    ['a heading label', '### Done when: none'],
  ];
  test.each(inline)('brief-gate/AC-2: keeps text after the colon of %s', (_name, label) => {
    expect(briefItems(lines('## Spec', 'Goal: g', label, '- a'))).toEqual(['? none', 'a']);
  });

  const ends = [
    'Paths: p',
    'Tests that change: none',
    'layers: l',
    '**Also affects:** x',
    '**Living specs**: x',
    'Choices: none',
    'Out of scope: x',
    'Goal: again',
    '### Paths',
  ];
  test.each(ends)('brief-gate/AC-2: the list stops at the label %s', (label) => {
    expect(briefItems(brief('- a', label, '- no'))).toEqual(['a']);
  });

  test('brief-gate/AC-2: the closing fence of a block opened before Done when ends the list', () => {
    const body = lines('## Spec', '```', 'Goal: g', 'Done when:', '- a', '```', 'prose after', '- no');
    expect(briefItems(body)).toEqual(['a']);
  });

  test('brief-gate/AC-2: code in backticks on one line opens no block', () => {
    const body = lines('## Spec', '```x``` text', 'Done when:', '- a', '```', '- b');
    expect(briefItems(body)).toEqual(['a', '? ```', 'b']);
  });
});

describe('brief-gate/AC-3: briefGate and the shape of an entry', () => {
  const proof = { [FILE]: tests('shows x') };

  test('brief-gate/AC-3: without a brief there are no errors and criteria is null', () => {
    expect(gate(null)).toMatchObject({ errors: [], criteria: null });
    expect(gate('## Spec\ndocs/specs/x.md')).toMatchObject({ errors: [], criteria: null });
  });

  test('brief-gate/AC-3: an empty list is an error and criteria is 0', () => {
    expect(gate(brief())).toMatchObject({ errors: [EMPTY], criteria: 0 });
    expect(gate('## Spec\nGoal: g')).toMatchObject({ errors: [EMPTY], criteria: 0 });
  });

  const valid: [string, string][] = [
    ['an em dash', `- shows x — \`${FILE}\``],
    ['an en dash', `- shows x – \`${FILE}\``],
    ['two hyphens', `- shows x -- \`${FILE}\``],
    ['one hyphen', `- shows x - \`${FILE}\``],
    ['(new)', `- shows x — \`${FILE}\` (new)`],
    ['a full stop', `- shows x — \`${FILE}\`.`],
    ['(new) and a full stop', `- shows x — \`${FILE}\` (new).`],
  ];
  test.each(valid)('brief-gate/AC-3: accepts an entry with %s', (_name, entry) => {
    expect(gate(brief(entry), proof)).toEqual({ errors: [], criteria: 1, reads: [FILE] });
  });

  test('brief-gate/AC-3: the last dash splits, so a criterion may hold a dash', () => {
    const files = { [FILE]: tests('shows a - b — c') };
    expect(gate(brief(item('shows a - b — c')), files)).toMatchObject({ errors: [], criteria: 1 });
  });

  const invalid: [string, string][] = [
    ['shows x', 'shows x'],
    [`shows x \`${FILE}\``, `shows x \`${FILE}\``],
    [`shows x—\`${FILE}\``, `shows x—\`${FILE}\``],
    [`shows x —\`${FILE}\``, `shows x —\`${FILE}\``],
    [`shows x— \`${FILE}\``, `shows x— \`${FILE}\``],
    [`shows x — ${FILE}`, `shows x — ${FILE}`],
    [`shows x — \`${FILE}\`, \`test/b.test.ts\``, `shows x — \`${FILE}\`, \`test/b.test.ts\``],
    [`shows x — \`${FILE}\` and more`, `shows x — \`${FILE}\` and more`],
    [`shows x — \`${FILE}\` — later`, `shows x — \`${FILE}\` — later`],
    [`— \`${FILE}\``, `— \`${FILE}\``],
  ];
  test.each(invalid)('brief-gate/AC-3: asks to rewrite the entry %s', (entry, printed) => {
    expect(gate(brief(`- ${entry}`), proof)).toEqual({ errors: [writeAs(printed)], criteria: 1, reads: [] });
  });

  test('brief-gate/AC-3: a line kept with a question mark is always an error, printed without it', () => {
    const line = `shows x — \`${FILE}\``;
    expect(gate(brief(line), proof)).toEqual({ errors: [writeAs(line)], criteria: 1, reads: [] });
  });

  test('brief-gate/AC-3: every bad entry gives its own error and criteria counts all entries', () => {
    const { errors, criteria } = gate(brief(item('shows x'), '- one', 'two'), proof);
    expect(errors.toSorted()).toEqual([writeAs('one'), writeAs('two')]);
    expect(criteria).toBe(3);
  });
});

describe('brief-gate/AC-4: the path', () => {
  const refused = [
    '/abs/test/a.test.ts',
    'test/../a.test.ts',
    '../test/a.test.ts',
    'src/a.ts',
    'test/a.js',
    'src/a.test.js',
    'test/a.md',
    'docs/a.test.md',
    './test/a.test.ts',
    'test/./a.test.ts',
    'test//a.test.ts',
  ];
  test.each(refused)('brief-gate/AC-4: %s is not a test file and is not read', (file) => {
    const result = gate(brief(item('shows x', file)), { [file]: tests('shows x') });
    expect(result).toEqual({ errors: [notTestFile('shows x', file)], criteria: 1, reads: [] });
  });

  const accepted = [
    'src/x/a.test.ts',
    'src/x/a.test.tsx',
    'src/a.spec.ts',
    'e2e/a.ts',
    'test/support/a.ts',
    'test/a..b.test.ts',
  ];
  test.each(accepted)('brief-gate/AC-4: %s is read and can prove a line', (file) => {
    const result = gate(brief(item('shows x', file)), { [file]: tests('shows x') });
    expect(result).toEqual({ errors: [], criteria: 1, reads: [file] });
  });

  test.each([FILE, 'db/tests/a.sql'])('brief-gate/AC-4: a missing %s does not exist', (file) => {
    expect(gate(brief(item('shows x', file)))).toMatchObject({ errors: [missing('shows x', file)], reads: [file] });
  });
});

describe('brief-gate/AC-5: titles in TS files', () => {
  const run = (criterion: string, source: string, file = FILE) =>
    gate(brief(item(criterion, file)), { [file]: source }).errors;

  const proven: [string, string, string][] = [
    ['an equal title', 'shows x', tests('shows x')],
    ['a title with a prefix', 'shows x', tests('brief/AC-1: shows x')],
    ['backticks and stars on both sides', 'shows `x` in **bold**', tests('shows *x* in `bold`')],
    ['another case', 'Shows X', tests('shows x')],
    ['other white space', 'shows   the x', tests('shows the\n\tx')],
    ['a full stop on the line', 'shows x.', tests('shows x')],
    ['a full stop on the title', 'shows x', tests('shows x.')],
    ['a test.each title with %s', 'shows %s', "test.each(['a'])('shows %s', () => {});"],
    ['an it title without substitution', 'shows x', 'it(`shows x`, () => {});'],
  ];
  test.each(proven)('brief-gate/AC-5: proves a line by %s', (_name, criterion, source) => {
    expect(run(criterion, source)).toEqual([]);
  });

  test('brief-gate/AC-5: reads a .tsx file', () => {
    expect(run('shows x', "const a = <b />;\ntest('shows x', () => {});", 'src/a.test.tsx')).toEqual([]);
  });

  const unproven: [string, string, string][] = [
    ['a title that goes on', 'shows x', tests('shows x and y')],
    ['a title with a prefix without colon and space', 'shows x', tests('it shows x', 'p:shows x')],
    ['a title that holds less', 'brief: shows x', tests('shows x')],
    ['a title built with ${…}', 'shows x', 'const x = "x";\ntest(`shows ${x}`, () => {});'],
    ['the value a test.each title would get', 'shows a', "test.each(['a'])('shows %s', () => {});"],
  ];
  test.each(unproven)('brief-gate/AC-5: does not prove a line by %s', (_name, criterion, source) => {
    expect(run(criterion, source)).toEqual([noTitle(criterion)]);
  });
});

const body = '() => {}';
const notTests: [string, string][] = [
  ['describe', `describe('t', ${body});`],
  ['suite', `suite('t', ${body});`],
  ['test.describe', `test.describe('t', ${body});`],
  ['describe.each', `describe.each([1])('t', ${body});`],
  ['a line comment', "// test('t', () => {});"],
  ['a block comment', "/* test('t', () => {}); */"],
  ['test.skip', `test.skip('t', ${body});`],
  ['it.todo', "it.todo('t');"],
  ['test.fixme', `test.fixme('t', ${body});`],
  ['test.fails', `test.fails('t', ${body});`],
  ['xit', `xit('t', ${body});`],
  ['xtest', `xtest('t', ${body});`],
  ['test.skip.each', `test.skip.each([1])('t', ${body});`],
  ['a test in describe.skip', `describe.skip('s', () => { test('t', ${body}); });`],
  ['a test in describe.todo', `describe.todo('s', () => { test('t', ${body}); });`],
  ['a test in xdescribe', `xdescribe('s', () => { test('t', ${body}); });`],
  ['a test in suite.skip', `suite.skip('s', () => { test('t', ${body}); });`],
  ['a test in test.describe.skip', `test.describe.skip('s', () => { test('t', ${body}); });`],
  ['a test in test.describe.fixme', `test.describe.fixme('s', () => { test('t', ${body}); });`],
  ['a nested test in test.describe.skip', `test.describe.skip('s', () => { describe('i', () => { it('t'); }); });`],
];
const liveOnes: [string, string][] = [
  ['test', `test('t', ${body});`],
  ['test.only', `test.only('t', ${body});`],
  ['test.skipIf', `test.skipIf(process.env.X)('t', ${body});`],
  ['a test in describe', `describe('s', () => { test('t', ${body}); });`],
  ['a test in test.describe', `test.describe('s', () => { test('t', ${body}); });`],
];

describe('brief-gate/AC-6: only a live test counts', () => {
  test.each(notTests)('brief-gate/AC-6: %s gives no live title with testsOnly', (_name, source) => {
    expect(liveTitles(source, FILE, { testsOnly: true })).toEqual([]);
  });

  test.each(liveOnes)('brief-gate/AC-6: %s gives its title with testsOnly', (_name, source) => {
    expect(liveTitles(source, FILE, { testsOnly: true })).toEqual(['t']);
  });

  test.each(notTests)('brief-gate/AC-6: the gate does not take %s as proof', (_name, source) => {
    expect(gate(brief(item('t')), { [FILE]: source }).errors).toEqual([noTitle('t')]);
  });

  test('brief-gate/AC-6: without the option liveTitles gives what it gave before', () => {
    const source = lines(
      "describe('d', () => {});",
      "suite('s', () => {});",
      "test.describe.skip('p', () => { test('inside', () => {}); });",
      "describe.skip('off', () => { test('gone', () => {}); });",
      "test.skip('skipped', () => {});",
    );
    expect(liveTitles(source, FILE)).toEqual(['d', 'inside', 's']);
  });
});

describe('brief-gate/AC-7: SQL files', () => {
  const SQL = 'db/tests/a.sql';
  const run = (criterion: string, source: string) => gate(brief(item(criterion, SQL)), { [SQL]: source }).errors;

  const proven: [string, string, string][] = [
    ['an equal string', 'a reader sees x', "select ok(true, 'a reader sees x');"],
    ['a string with a prefix', 'a reader sees x', "select ok(true, 'x_read: A reader sees `x`.');"],
    ['a doubled quote', "reads the user's row", "select ok(true, 'reads the user''s row');"],
    ['a string after a skip call', 'x', "select skip('why', 1);\nselect ok(true, 'x');"],
  ];
  test.each(proven)('brief-gate/AC-7: proves a line by %s', (_name, criterion, source) => {
    expect(run(criterion, source)).toEqual([]);
  });

  const unproven: [string, string][] = [
    ['a line comment', "-- select ok(true, 'x');\nselect 1;"],
    ['a block comment', "/* select ok(true, 'x'); */ select 1;"],
    ['a dollar quote', "select $$ select ok(true, 'x') $$;"],
    ['a tagged dollar quote', "do $body$ begin perform ok(true, 'x'); end $body$;"],
    ['an escape string', "select ok(true, E'x');"],
    ['a quoted name', 'select 1 as "x";'],
    ['the argument of skip', "select skip('x', 1);"],
    ['the argument of SKIP in capitals', "select SKIP ('x', 1);"],
    ['the argument of todo', "select todo('x', 1);"],
    ['the argument of todo_start', "select todo_start('x');"],
    ['a later argument of skip', "select skip(1, 'x');"],
    ['a nested argument of skip', "select skip(format('%s', 'x'), 1);"],
  ];
  test.each(unproven)('brief-gate/AC-7: does not prove a line by %s', (_name, source) => {
    expect(run('x', source)).toEqual([noTitle('x', SQL)]);
  });

  const broken: [string, string][] = [
    ['an unterminated string', "select ok(true, 'x');\nselect 'open;"],
    ['an unterminated comment', "select ok(true, 'x'); /* open"],
    ['a setting that changes strings', "set standard_conforming_strings = off;\nselect ok(true, 'x');"],
  ];
  test.each(broken)('brief-gate/AC-7: %s cannot be parsed', (_name, source) => {
    expect(run('x', source)).toEqual([unparsed('x', SQL)]);
  });
});

describe('brief-gate/AC-8: one test proves one line', () => {
  const run = (criteria: string[], files: Files) => gate(brief(...criteria.map((c) => item(c))), files).errors;

  test('brief-gate/AC-8: a second line with the same criterion needs its own test', () => {
    expect(run(['shows x', 'shows x'], { [FILE]: tests('shows x') })).toEqual([taken('shows x')]);
    expect(run(['shows x', 'Shows X.'], { [FILE]: tests('p: shows x') })).toEqual([taken('Shows X.')]);
  });

  test('brief-gate/AC-8: two equal lines pass with two titles', () => {
    expect(run(['shows x', 'shows x'], { [FILE]: tests('p: shows x', 'shows x') })).toEqual([]);
    expect(run(['shows x', 'shows x'], { [FILE]: tests('p: shows x', 'q: shows x') })).toEqual([]);
  });

  test('brief-gate/AC-8: equal titles are taken before titles with a prefix', () => {
    const criteria = ['shows x', 'a: shows x'];
    expect(run(criteria, { [FILE]: tests('a: shows x', 'b: shows x') })).toEqual([]);
    expect(run(criteria, { [FILE]: tests('a: shows x') })).toEqual([taken('shows x')]);
  });

  test('brief-gate/AC-8: a title in one file does not take the title of another file', () => {
    const other = 'test/b.test.ts';
    const result = gate(brief(item('shows x'), item('shows x', other)), {
      [FILE]: tests('shows x'),
      [other]: tests('shows x'),
    });
    expect(result).toMatchObject({ errors: [], criteria: 2 });
  });
});

const temp: string[] = [];
afterAll(() => {
  for (const dir of temp) rmSync(dir, { recursive: true, force: true });
});

function fixture(files: Files): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'brief-gate-'));
  temp.push(dir);
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), content);
  }
  return dir;
}

// Never process.env as a whole: CI sets PR_BODY for the unit tests too.
function cli(cwd: string, prBody: string | null, ...args: string[]) {
  const env = { PATH: process.env['PATH'] ?? '/usr/bin:/bin', HOME: cwd };
  const result = spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd,
    encoding: 'utf8',
    env: prBody === null ? env : { ...env, PR_BODY: prBody },
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

const green = (line: string) => ({ status: 0, stdout: `check:brief: ${line}\n`, stderr: '' });
const good = brief(item('shows x'), item('shows y'));
const bad = brief(item('shows z'), '- loose');
const proofs = { [FILE]: tests('shows x', 'shows y') };

describe('brief-gate/AC-9: pnpm check:brief', () => {
  const quiet: [string, string | null, string][] = [
    ['no PR_BODY', null, 'no PR body, nothing to check'],
    ['an empty PR_BODY', '', 'no PR body, nothing to check'],
    ['a body without a brief', '## Spec\ndocs/specs/x.md', 'no brief under ## Spec, nothing to check'],
    ['a complete brief', good, '2 done criteria, each with its test'],
  ];
  test.each(quiet)('brief-gate/AC-9: exits 0 on %s', (_name, prBody, line) => {
    expect(cli(fixture(proofs), prBody)).toEqual(green(line));
  });

  test('brief-gate/AC-9: exits 1 with every error on stderr', () => {
    const result = cli(fixture(proofs), bad);
    expect(result.status).toBe(1);
    expect(result.stderr.trimEnd().split('\n').toSorted()).toEqual(
      [`check:brief: ${noTitle('shows z')}`, `check:brief: ${writeAs('loose')}`].toSorted(),
    );
    expect(result.stdout).toBe('');
  });

  test('brief-gate/AC-9: a body file is read instead of PR_BODY', () => {
    const dir = fixture({ ...proofs, 'good.md': good, 'bad.md': bad });
    expect(cli(dir, bad, 'good.md')).toEqual(green('2 done criteria, each with its test'));
    const result = cli(dir, good, 'bad.md');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`check:brief: ${writeAs('loose')}`);
  });

  test.each(['absent.md', '.'])('brief-gate/AC-9: exits 1 on the body file %s that cannot be read', (file) => {
    const result = cli(fixture(proofs), good, file);
    expect(result).toEqual({ status: 1, stdout: '', stderr: `check:brief: ${file}: cannot be read\n` });
  });

  const controls: [string, string][] = [
    ['a criterion', item('shows \u001b[31m')],
    ['a line to rewrite', '- loose \u001b[31m'],
    ['a path', item('shows x', 'test/\u001b[31m.test.ts')],
  ];
  test.each(controls)('brief-gate/AC-9: prints a control character in %s escaped', (_name, entry) => {
    const result = cli(fixture(proofs), brief(entry));
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/^check:brief: /);
    expect(result.stderr).toContain('\\u001b');
    expect(result.stderr).not.toContain('\u001b');
  });
});

describe('brief-gate/AC-10: registry and CI', () => {
  test('brief-gate/AC-10: check:brief is a package script and a fast gate, and CI gives it PR_BODY', () => {
    const scripts = z
      .object({ scripts: z.record(z.string(), z.string()) })
      .parse(JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'))).scripts;
    expect(scripts['check:brief']).toBe('node scripts/kit/brief-gate.mjs');
    expect(gates.find((g) => g.script === 'check:brief')?.snel).toBe(true);
    expect(snelleGates()).toContain('check:brief');
    const ci = readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8');
    expect(ci).toMatch(/pnpm gate:fast[\s\S]{0,600}PR_BODY: \$\{\{ github\.event\.pull_request\.body \}\}/);
  });
});

const NEEDS = 'Route: full needs a brief ("Goal:", "Done when:") or an existing spec in backticks under ## Spec';
const FULL = 'Route: full: a new gate';
const SPEC_FILE = 'docs/specs/x.md';
const routed = (route: string, ...spec: string[]) => lines(route, '', '## Spec', '', ...spec);

describe('brief-gate/AC-11: full needs a brief or a spec', () => {
  const without: [string, string][] = [
    ['an empty ## Spec', routed(FULL)],
    ['no ## Spec at all', lines(FULL, '', '## Summary', 'text')],
    ['prose under ## Spec', routed(FULL, 'none needed')],
    ['a list-marked Route line', routed(`- ${FULL}`, 'none')],
  ];
  test.each(without)('brief-gate/AC-11: is an error on full with %s', (_name, text) => {
    expect(gate(text)).toMatchObject({ errors: [NEEDS], criteria: null });
  });

  const others: [string, string][] = [
    ['lite', routed('Route: lite: a small fix')],
    ['ultra', routed('Route: ultra: safeguards')],
    ['a malformed line', routed('Route: full')],
    ['a bold line', routed('**Route:** full: x')],
    ['two lines', routed(lines(FULL, FULL))],
    ['no line', routed('')],
    ['a line in a comment', routed(`<!-- ${FULL} -->`)],
  ];
  test.each(others)('brief-gate/AC-11: gives no error for %s', (_name, text) => {
    expect(gate(text)).toEqual({ errors: [], criteria: null, reads: [] });
  });

  test('brief-gate/AC-11: a brief on full satisfies it and is checked as usual', () => {
    const body = lines(FULL, brief(item('shows x')));
    expect(gate(body, { [FILE]: tests('shows x') })).toMatchObject({ errors: [], criteria: 1 });
    expect(gate(lines(FULL, brief()))).toMatchObject({ errors: [EMPTY], criteria: 0 });
  });

  test('brief-gate/AC-11: pnpm check:brief exits 1 with that line', () => {
    expect(cli(fixture(proofs), routed(FULL))).toEqual({ status: 1, stdout: '', stderr: `check:brief: ${NEEDS}\n` });
  });
});

describe('brief-gate/AC-12: a spec in place of the brief', () => {
  const named: [string, string, string][] = [
    ['a path in backticks', `Spec: \`${SPEC_FILE}\`, approved.`, SPEC_FILE],
    ['a template spec', 'See `docs/template/specs/brief-gate.md`.', 'docs/template/specs/brief-gate.md'],
    ['a link target', `[the spec](${SPEC_FILE})`, SPEC_FILE],
    ['digits and hyphens in the name', '`docs/specs/Gate-2.md`', 'docs/specs/Gate-2.md'],
  ];
  test.each(named)('brief-gate/AC-12: takes %s', (_name, text, file) => {
    const result = gate(routed(FULL, text), { [file]: '# spec\n' });
    expect(result).toMatchObject({ errors: [], criteria: null, spec: file });
  });

  test('brief-gate/AC-12: returns the first path for which read gives text', () => {
    const files = { 'docs/specs/b.md': 'b', 'docs/specs/c.md': 'c' };
    const text = '`docs/specs/a.md` [b](docs/specs/b.md) `docs/specs/c.md`';
    expect(gate(routed(FULL, text), files)).toMatchObject({ errors: [], spec: 'docs/specs/b.md' });
  });

  const not: [string, string, string][] = [
    ['a plain path', `Spec: ${SPEC_FILE}`, SPEC_FILE],
    ['a path in a comment', `<!-- \`${SPEC_FILE}\` -->`, SPEC_FILE],
    ['a path in an unclosed comment', `<!-- \`${SPEC_FILE}\``, SPEC_FILE],
    ['a missing file', '`docs/specs/absent.md`', SPEC_FILE],
    ['an underscore name', '`docs/specs/_template.md`', 'docs/specs/_template.md'],
    ['a subdirectory', '`docs/specs/a/b.md`', 'docs/specs/a/b.md'],
    ['another directory', '`docs/adr/x.md`', 'docs/adr/x.md'],
    [
      'a brief with labels it cannot read',
      `**Goal** - x\n**Done when** - y\nLiving specs: \`${SPEC_FILE}\``,
      SPEC_FILE,
    ],
    ['a path outside ## Spec', `text\n## Summary\n\`${SPEC_FILE}\``, SPEC_FILE],
  ];
  test.each(not)('brief-gate/AC-12: does not take %s', (_name, text, file) => {
    const result = gate(routed(FULL, text), { [file]: '# spec\n' });
    expect(result.errors).toEqual([NEEDS]);
    expect(result).not.toHaveProperty('spec');
  });

  const elsewhere: [string, string][] = [
    ['lite', 'Route: lite: a small fix'],
    ['ultra', 'Route: ultra: safeguards'],
    ['a malformed line', 'Route: full'],
    ['no line', ''],
  ];
  test.each(elsewhere)('brief-gate/AC-12: returns no spec for %s', (_name, route) => {
    const body = routed(route, `\`${SPEC_FILE}\``);
    expect(gate(body, { [SPEC_FILE]: '# spec\n' })).toMatchObject({ errors: [], criteria: null });
    expect(gate(body, { [SPEC_FILE]: '# spec\n' })).not.toHaveProperty('spec');
    expect(cli(fixture({ [SPEC_FILE]: '# spec\n' }), body)).toEqual(green('no brief under ## Spec, nothing to check'));
  });

  test('brief-gate/AC-12: a spec beside a brief does not replace it', () => {
    const body = lines(FULL, brief(item('shows z'), '', `Living specs: \`${SPEC_FILE}\``));
    const result = gate(body, { [SPEC_FILE]: '# spec\n', [FILE]: tests('shows x') });
    expect(result).toMatchObject({ errors: [noTitle('shows z')], criteria: 1 });
    expect(result).not.toHaveProperty('spec');
  });

  test('brief-gate/AC-12: pnpm check:brief prints the spec instead', () => {
    const dir = fixture({ [SPEC_FILE]: '# spec\n' });
    const body = routed(FULL, `\`${SPEC_FILE}\``);
    expect(cli(dir, body)).toEqual(green(`no brief under ## Spec, a spec instead: ${SPEC_FILE}`));
  });
});
