// Spec retro (docs/template/specs/retro.md) AC-11, AC-12 and AC-13: `signal-search.mjs` against a stub `gh`, no network.
// The script runs as a child process, so a missing script fails on the assertions and not on an import.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { expectAbsent } from '../support/absence.ts';
import { commit, git, removeFixtures, REPOSITORY, write } from '../support/github-route-fixture.ts';
import {
  ghCalls,
  scriptEnv,
  scriptFixture,
  searchRoute,
  type Route,
  type ScriptFixture,
} from '../support/github-route-stub.ts';

vi.setConfig({ testTimeout: 90_000 });
afterEach(removeFixtures);

const SCRIPT = 'scripts/kit/signal-search.mjs';
const gates = z.object({ template: z.object({ repository: z.string() }) });
const TEMPLATE = gates.parse(JSON.parse(readFileSync('.claude/gates.json', 'utf8'))).template.repository;
const NAME = 'R-SEC-09';
const USAGE =
  'signal-search: usage: node scripts/kit/signal-search.mjs <name>; one name of 2 to 80 letters, digits, spaces ' +
  'or . _ / @ # + -, in quotes when it has a space; write + for :, and pr+merge for a pnpm or gh command';
const LINE = `- signal: ${NAME}; docs/x.md:3; PR #5 needed a second round`;

const pullQuery = (name: string) => `repo:${REPOSITORY} is:pr is:merged in:body "signal: ${name}"`;
// CHANGED (english-conversion-names, rule 5 point 7): the lesson read names both labels.
const lessonQuery = (name: string) =>
  `repo:${TEMPLATE} is:issue is:open label:lesson,leerpunt in:body "signal: ${name}"`;

const item = (number: number, body: string | null) => ({
  number,
  title: `PLANTED-TITLE ${String(number)}`,
  body,
  html_url: 'https://example.test/PLANTED-URL',
});
type Item = ReturnType<typeof item>;

function answer(items: Item[], extra: { total_count?: number; incomplete_results?: boolean } = {}): Route {
  return { body: { total_count: items.length, incomplete_results: false, items, ...extra } };
}

interface Answers {
  name?: string;
  pulls?: Route;
  lessons?: Route;
}

function searchFixture({ name = NAME, pulls = answer([]), lessons = answer([]) }: Answers = {}): ScriptFixture {
  const fixture = scriptFixture();
  fixture.routes[searchRoute(pullQuery(name))] = pulls;
  fixture.routes[searchRoute(lessonQuery(name))] = lessons;
  return fixture;
}

function search(fixture: ScriptFixture, args: readonly string[]) {
  const result = spawnSync(process.execPath, [path.resolve(SCRIPT), ...args], {
    cwd: fixture.root,
    env: scriptEnv(fixture),
    encoding: 'utf8',
    timeout: 80_000,
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

const pr = (number: number) => `PR #${String(number)} https://github.com/${REPOSITORY}/pull/${String(number)}`;
const lesson = (number: number) => `lesson #${String(number)} https://github.com/${TEMPLATE}/issues/${String(number)}`;
const count = (name: string, pulls: number, lessons: number) =>
  `${String(pulls + lessons)} hits for ${name}: ${String(pulls)} merged PRs in ${REPOSITORY}, ` +
  `${String(lessons)} open lessons in ${TEMPLATE}`;

/** The outcome of a full search: the hit lines (their order is not specified) and the count line, exit 0. */
function full(result: ReturnType<typeof search>) {
  const lines = result.stdout.split('\n');
  return {
    status: result.status,
    stderr: result.stderr,
    end: lines.at(-1),
    count: lines.at(-2),
    hits: lines.slice(0, -2).sort(),
  };
}
const found = (name: string, pulls: number[], lessons: number[]) => ({
  status: 0,
  stderr: '',
  end: '',
  count: count(name, pulls.length, lessons.length),
  hits: [...pulls.map(pr), ...lessons.map(lesson)].sort(),
});

function expectNoPlanted(result: ReturnType<typeof search>): void {
  expectAbsent(result.stdout + result.stderr, /PLANTED/, { recognizes: ['PLANTED-TITLE 1', 'PLANTED-BODY'] });
}

const body = (...lines: string[]) => ['PLANTED-BODY', '## Retro', ...lines, 'PLANTED-BODY'].join('\n');

describe('signal-search: the two reads and the hit rule', () => {
  test('retro/AC-11: exactly two GET search/issues reads with the fixed query, page size and order', () => {
    const fixture = searchFixture();
    expect(full(search(fixture, [NAME]))).toStrictEqual(found(NAME, [], []));
    const calls = ghCalls(fixture);
    expect(calls.map((call) => `${call.method} ${call.endpoint}`)).toStrictEqual([
      'GET search/issues',
      'GET search/issues',
    ]);
    const fields = calls.map((call) => call.argv.filter((_, at) => call.argv[at - 1] === '-f').sort());
    const expected = [pullQuery(NAME), lessonQuery(NAME)].map((q) =>
      [`q=${q}`, 'per_page=100', 'sort=created', 'order=desc'].sort(),
    );
    expect(fields.sort()).toStrictEqual(expected.sort());
  });

  test('retro/AC-11: one merged PR, with a URL built from the repository and the number', () => {
    const fixture = searchFixture({ pulls: answer([item(5, body(LINE))]) });
    const result = search(fixture, [NAME]);
    expect(full(result)).toStrictEqual(found(NAME, [5], []));
    expectNoPlanted(result);
  });

  test('retro/AC-11: one PR and one open lesson', () => {
    const fixture = searchFixture({
      pulls: answer([item(5, body(LINE))]),
      lessons: answer([item(9, body(LINE))]),
    });
    const result = search(fixture, [NAME]);
    expect(full(result)).toStrictEqual(found(NAME, [5], [9]));
    expectNoPlanted(result);
  });

  test('retro/AC-11: an item with two matching lines counts once', () => {
    const fixture = searchFixture({ pulls: answer([item(5, body(LINE, LINE))]) });
    expect(full(search(fixture, [NAME]))).toStrictEqual(found(NAME, [5], []));
  });

  test.each([
    { case: 'CRLF line ends', text: body(LINE).replaceAll('\n', '\r\n') },
    { case: 'a `; ` inside the evidence', text: body(`- signal: ${NAME}; docs/x.md; first; second`) },
  ])('retro/AC-11: a hit with $case', ({ text }) => {
    const fixture = searchFixture({ pulls: answer([item(5, text)]) });
    const result = search(fixture, [NAME]);
    expect(full(result)).toStrictEqual(found(NAME, [5], []));
    expectNoPlanted(result);
  });

  test.each([
    { case: 'a longer name', name: 'git push', text: body('- signal: git push origin; a.ts; evidence') },
    { case: 'a shorter name', name: 'git push origin', text: body('- signal: git push; a.ts; evidence') },
    { case: 'another case', name: NAME, text: body('- signal: r-sec-09; a.ts; evidence') },
    { case: 'an indented line', name: NAME, text: body(`  ${LINE}`) },
    { case: 'a quoted line', name: NAME, text: body(`> ${LINE}`) },
    { case: 'a line without evidence', name: NAME, text: body(`- signal: ${NAME}; docs/x.md`) },
    { case: 'empty evidence', name: NAME, text: body(`- signal: ${NAME}; docs/x.md; `) },
    { case: 'an empty place', name: NAME, text: body(`- signal: ${NAME}; ; evidence`) },
    { case: 'the name only in prose', name: NAME, text: body(`we saw signal: ${NAME} again`) },
    { case: 'a null body', name: NAME, text: null },
  ])('retro/AC-11: no hit for $case', ({ name, text }) => {
    const fixture = searchFixture({ name, pulls: answer([item(5, text)]), lessons: answer([item(9, text)]) });
    const result = search(fixture, [name]);
    expect(full(result)).toStrictEqual(found(name, [], []));
    expectNoPlanted(result);
  });
});

describe('signal-search: never a false "no hits"', () => {
  test.each([
    { case: 'no name', args: [] },
    { case: 'a second argument', args: [NAME, 'other'] },
    { case: 'an empty name', args: [''] },
    { case: 'one character', args: ['a'] },
    { case: '81 characters', args: ['a'.repeat(81)] },
    { case: 'a leading hyphen', args: ['-ab'] },
    { case: 'a leading space', args: [' ab'] },
    { case: 'a trailing space', args: ['ab '] },
    { case: 'a double space', args: ['a  b'] },
    { case: 'a tab', args: ['a\tb'] },
    { case: 'a newline', args: ['a\nb'] },
    { case: 'a double quote', args: ['a"b'] },
    { case: 'a semicolon', args: ['a;b'] },
    { case: 'a colon', args: ['pr:merge'] },
    { case: 'an angle bracket', args: ['a<b'] },
  ])('retro/AC-12: $case is refused with the usage line and no call', ({ args }) => {
    const fixture = searchFixture();
    expect(search(fixture, args)).toStrictEqual({ status: 1, stdout: '', stderr: `${USAGE}\n` });
    expect(ghCalls(fixture)).toStrictEqual([]);
  });

  test.each(['ab', 'a'.repeat(80), 'x .y_/@#+-z', 'pr+merge'])('retro/AC-12: the name %j is searched', (name) => {
    const fixture = searchFixture({ name });
    expect(full(search(fixture, [name]))).toStrictEqual(found(name, [], []));
    expect(ghCalls(fixture)).toHaveLength(2);
  });

  const partial = (hits: number, returned: number, total: number) =>
    `signal-search: at least ${String(hits)} hits for ${NAME}; GitHub returned ${String(returned)} of ` +
    `${String(total)} results, so this is not a full count\n`;

  test.each([
    { case: 'total_count above the returned items', extra: { total_count: 101 }, total: 101 },
    { case: 'incomplete_results', extra: { incomplete_results: true }, total: 2 },
  ])('retro/AC-12: $case on the PR read prints the found hits, then the partial line, exit 1', ({ extra, total }) => {
    const fixture = searchFixture({ pulls: answer([item(5, body(LINE)), item(6, body('nothing'))], extra) });
    const result = search(fixture, [NAME]);
    expect(result).toStrictEqual({ status: 1, stdout: `${pr(5)}\n`, stderr: partial(1, 2, total) });
    expect(ghCalls(fixture)).toHaveLength(2);
    expectNoPlanted(result);
  });

  test('retro/AC-12: a partial lesson read is no full count either', () => {
    const fixture = searchFixture({ lessons: answer([item(9, body(LINE))], { total_count: 7 }) });
    expect(search(fixture, [NAME])).toStrictEqual({ status: 1, stdout: `${lesson(9)}\n`, stderr: partial(1, 1, 7) });
  });

  test('retro/AC-12: a partial answer without a hit does not report a full count', () => {
    const fixture = searchFixture({ pulls: answer([], { incomplete_results: true }) });
    const result = search(fixture, [NAME]);
    expect({ status: result.status, stdout: result.stdout }).toStrictEqual({ status: 1, stdout: '' });
    expect(result.stderr).toMatch(/^signal-search: at least .* this is not a full count\n$/);
  });

  const failing: Route = { status: 403, body: { message: 'PLANTED-MESSAGE' } };
  const hit = answer([item(5, body(LINE))]);

  test.each([
    { case: 'the PR read fails', answers: { pulls: failing, lessons: hit } },
    { case: 'the lesson read fails after PR hits', answers: { pulls: hit, lessons: failing } },
  ])('retro/AC-12: $case: nothing on stdout, the GitHub line, exit 2', ({ answers }) => {
    const fixture = searchFixture(answers);
    const result = search(fixture, [NAME]);
    const stderr = 'signal-search: GitHub 403 on GET search/issues\n';
    expect(result).toStrictEqual({ status: 2, stdout: '', stderr });
  });

  test('retro/AC-12: a timeout of the second read gives the GitHub line, exit 2', () => {
    const fixture = searchFixture({ pulls: hit, lessons: { sleepMs: 40_000, body: {} } });
    const stderr = 'signal-search: GitHub timeout on GET search/issues\n';
    expect(search(fixture, [NAME])).toStrictEqual({ status: 2, stdout: '', stderr });
  });

  test('retro/AC-12: an answer that is no JSON is another error, exit 2, without its text', () => {
    const fixture = searchFixture({ pulls: hit, lessons: { raw: '<html>PLANTED</html>' } });
    const result = search(fixture, [NAME]);
    expect({ status: result.status, stdout: result.stdout }).toStrictEqual({ status: 2, stdout: '' });
    expect(result.stderr).toMatch(/^signal-search: failed \(\w+\)\n$/);
    expectNoPlanted(result);
  });

  test('retro/AC-12: an origin that is not the pinned repository is refused, exit 1, no call', () => {
    const fixture = searchFixture();
    git(fixture.root, ['config', 'remote.origin.url', 'https://github.com/other/widget.git']);
    const stderr = 'signal-search: origin is not the repository that .claude/gates.json on main names\n';
    expect(search(fixture, [NAME])).toStrictEqual({ status: 1, stdout: '', stderr });
    expect(ghCalls(fixture)).toStrictEqual([]);
  });

  test('retro/AC-12: without template.repository on main the search is refused, exit 1, no call', () => {
    const fixture = searchFixture();
    const file = path.join(fixture.root, '.claude/gates.json');
    const config = z.record(z.string(), z.unknown()).parse(JSON.parse(readFileSync(file, 'utf8')));
    delete config['template'];
    write(fixture.root, '.claude/gates.json', JSON.stringify(config));
    git(fixture.root, ['update-ref', 'refs/remotes/origin/main', commit(fixture.root, ['.claude/gates.json'])]);
    const result = search(fixture, [NAME]);
    expect({ status: result.status, stdout: result.stdout }).toStrictEqual({ status: 1, stdout: '' });
    // The prefix of this line is not fixed by the spec (the reader is shared with issue:leerpunt).
    expect(result.stderr).toMatch(/^[\w:-]+: \.claude\/gates\.json on main names no template\.repository\n$/);
    expect(ghCalls(fixture)).toStrictEqual([]);
  });
});

/** Every module reached from `entry` through relative imports, with the specifiers that leave the allowed set. */
function outsideImports(entry: string): string[] {
  const seen = new Set<string>();
  const bad: string[] = [];
  const queue = [path.resolve(entry)];
  for (let current = queue.pop(); current !== undefined; current = queue.pop()) {
    if (seen.has(current) || !existsSync(current)) continue;
    seen.add(current);
    for (const { fileName } of ts.preProcessFile(readFileSync(current, 'utf8'), true, true).importedFiles) {
      if (fileName.startsWith('node:')) continue;
      const target = path.resolve(path.dirname(current), fileName);
      const inside = /^(?:scripts|rails)\//.test(path.relative('.', target));
      if (fileName.startsWith('.') && inside && existsSync(target)) queue.push(target);
      else bad.push(`${path.relative('.', current)}: ${fileName}`);
    }
  }
  return bad;
}

describe('signal-search: outside the sandbox, read only', () => {
  test('retro/AC-13: imports only node: modules, scripts/ and rails/', () => {
    expect(existsSync(SCRIPT)).toBe(true);
    expect(outsideImports(SCRIPT)).toStrictEqual([]);
  });

  test('retro/AC-13: the source calls GitHub only with GET', () => {
    const source = existsSync(SCRIPT) ? readFileSync(SCRIPT, 'utf8') : '';
    expect([...source.matchAll(/method:\s*['"`](\w+)/g)].map((match) => match[1])).toContain('GET');
    expectAbsent(source, /['"`](?:POST|PATCH|PUT|DELETE)['"`]|node:child_process/, {
      recognizes: ["method: 'POST'", "from 'node:child_process'"],
      allows: ["method: 'GET'"],
    });
  });

  test('retro/AC-13: a branch that changes scripts/ and gates.json still searches the repositories of origin/main', () => {
    const fixture = searchFixture();
    const file = path.join(fixture.root, '.claude/gates.json');
    write(fixture.root, '.claude/gates.json', readFileSync(file, 'utf8').replaceAll(TEMPLATE, 'other/template'));
    write(fixture.root, 'scripts/kit/github-rest.mjs', '// changed on the branch\n');
    commit(fixture.root, ['.claude/gates.json', 'scripts/kit/github-rest.mjs']);
    expect(full(search(fixture, [NAME]))).toStrictEqual(found(NAME, [], []));
    expect(ghCalls(fixture)).toHaveLength(2);
  });
});
