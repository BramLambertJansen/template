// Spec issue-leerpunt (ADR 0120): `pnpm issue:leerpunt` writes lesson issues through `gh api` REST, here against a stub `gh`.
import { Buffer } from 'node:buffer';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { commit, git, removeFixtures, write } from '../support/github-route-fixture.ts';
import { ghCalls, scriptEnv, scriptFixture, type Route, type ScriptFixture } from '../support/github-route-stub.ts';
import { expectAbsent } from '../support/absence.ts';
import { conceptOf } from '../../rails/hooks/lib/bilingual.mjs';
import { leesOpgelost } from '../../scripts/kit/leerpunt-check.mjs';

vi.setConfig({ testTimeout: 30_000 });
afterEach(removeFixtures);

const gates = z.object({
  template: z.object({ repository: z.string() }),
  leerpunt: z.object({ accounts: z.array(z.object({ id: z.number() })).min(1) }),
});
const { template, leerpunt } = gates.parse(JSON.parse(readFileSync('.claude/gates.json', 'utf8')));
const REPO = template.repository;
const ACCOUNT = leerpunt.accounts[0]?.id ?? 0;
const SHA = '0123456789abcdef0123456789abcdef01234567';
const ADR = 'docs/template/adr/0120-one-github-route.md';

const NEW_URL = `https://github.com/${REPO}/issues/7`;
const COMMENT_URL = `https://github.com/${REPO}/issues/5#issuecomment-9`;
const ISSUE = `GET repos/${REPO}/issues/5`;
const OTHER = `GET repos/${REPO}/issues/3`;
const CREATE = `POST repos/${REPO}/issues`;
const COMMENT = `POST repos/${REPO}/issues/5/comments`;
const PATCH = `PATCH repos/${REPO}/issues/5`;
const USER = 'GET user';
const PULL = `GET repos/${REPO}/pulls/12`;
const COMPARE = `GET repos/${REPO}/compare/main...${SHA}`;
const CONTENTS = `GET repos/${REPO}/contents/${ADR}`;
const NOT_FOUND: Route = { status: 404, body: { message: 'Not Found' } };
const adrFile = (text: string): Route => ({
  body: { type: 'file', content: `${Buffer.from(text).toString('base64')}\n` },
});
const ACCEPTED = adrFile('# 0120 — One route\n\nStatus: accepted\n\n## Context\n');
// Changed by issue-leerpunt/AC-11 (spec retro, ticket 69): title and body follow the lesson form, and the trusted base
// holds the issue form (R-TEST-02).
const FORM = '.github/ISSUE_TEMPLATE/leerpunt.yml';
const FORM_TEXT = readFileSync(FORM, 'utf8');
const TITLE = 'Lesson: Missed error: one sentence';
const SECTIONS: readonly (readonly [heading: string, value: string])[] = [
  ['Kind', 'Missed error'],
  ['Source', 'PR #12, third CI round'],
  ['Cost', 'unknown'],
  ['Generic reproduction', '1. Copy the template.'],
  ['Proposed place', 'Check'],
  ['Rationale', '_No response_'],
  ['Template SHA of the app', 'HEAD'],
  ['Earlier', '_No response_'],
];
const bodyOf = (sections: typeof SECTIONS) =>
  sections.map(([heading, value]) => `### ${heading}\n\n${value}\n`).join('\n');
const BODY = bodyOf(SECTIONS);

const patched = (state_reason: string): Route => ({
  body: { title: TITLE, state: 'closed', state_reason, body: 'SECRET-BODY' },
});

function issue(extra: Record<string, unknown> = {}): Route {
  const repository_url = `https://api.github.com/repos/${REPO}`;
  return { body: { state: 'open', labels: [{ name: 'leerpunt' }], repository_url, body: 'SECRET-BODY', ...extra } };
}
const pull = (merged: string | null = '2026-12-01T00:00:00Z', ref = 'main'): Route => ({
  body: { merged_at: merged, base: { ref }, body: 'SECRET-BODY' },
});

function lessonFixture({ form = true } = {}): ScriptFixture {
  const fixture = scriptFixture();
  write(fixture.root, 'title.txt', `${TITLE}\n`);
  write(fixture.root, 'body.txt', BODY);
  if (form) {
    write(fixture.root, FORM, FORM_TEXT);
    git(fixture.root, ['update-ref', 'refs/remotes/origin/main', commit(fixture.root, [FORM])]);
  }
  Object.assign(fixture.routes, {
    [ISSUE]: issue(),
    [OTHER]: issue(),
    [CREATE]: { body: { number: 7, html_url: NEW_URL, body: 'SECRET-BODY' } },
    [COMMENT]: { body: { html_url: COMMENT_URL, body: 'SECRET-BODY' } },
    [PATCH]: patched('completed'),
    [USER]: { body: { id: ACCOUNT, login: 'someone' } },
    [PULL]: pull(),
    [COMPARE]: { body: { status: 'behind' } },
    [CONTENTS]: ACCEPTED,
  });
  return fixture;
}

function runLesson(fixture: ScriptFixture, args: readonly string[]) {
  const result = spawnSync(process.execPath, [path.resolve('scripts/kit/issue-leerpunt.mjs'), ...args], {
    cwd: fixture.root,
    env: scriptEnv(fixture),
    encoding: 'utf8',
    timeout: 60_000,
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

const printed = (line: string) => ({ status: 0, stdout: `${line}\n`, stderr: '' });
const refused = (line: string) => ({ status: 1, stdout: '', stderr: `${line}\n` });
const calls = (fixture: ScriptFixture) => ghCalls(fixture).map((call) => `${call.method} ${call.endpoint}`);
const writes = (fixture: ScriptFixture) =>
  ghCalls(fixture)
    .filter((call) => call.method !== 'GET')
    .map((call): [string, unknown] => [`${call.method} ${call.endpoint}`, JSON.parse(call.input ?? 'null')]);

const CREATE_ARGS = ['create', 'title.txt', 'body.txt'];

describe('issue:leerpunt create, comment and update', () => {
  test('issue-leerpunt/AC-3: one issue in template.repository with the label leerpunt only, and the lesson line', () => {
    const fixture = lessonFixture();
    expect(runLesson(fixture, CREATE_ARGS)).toStrictEqual(printed(`lesson #7 ${NEW_URL}`));
    expect(calls(fixture)).toStrictEqual([CREATE]);
    expect(writes(fixture)).toStrictEqual([[CREATE, { title: TITLE, body: BODY, labels: ['leerpunt'] }]]);
  });

  test('issue-leerpunt/AC-7: comment posts the body and prints the comment line', () => {
    const fixture = lessonFixture();
    expect(runLesson(fixture, ['comment', '5', 'body.txt'])).toStrictEqual(printed(`comment on #5 ${COMMENT_URL}`));
    expect(calls(fixture)).toStrictEqual([ISSUE, COMMENT]);
    expect(writes(fixture)).toStrictEqual([[COMMENT, { body: BODY }]]);
  });

  test('issue-leerpunt/AC-7: update patches title and body and prints the updated line', () => {
    const fixture = lessonFixture();
    const result = runLesson(fixture, ['update', '5', 'title.txt', 'body.txt']);
    expect(result).toStrictEqual(printed('lesson #5 updated'));
    expect(writes(fixture)).toStrictEqual([[PATCH, { title: TITLE, body: BODY }]]);
  });
});

const ON_A_LESSON = [
  ['comment', '5', 'body.txt'],
  ['update', '5', 'title.txt', 'body.txt'],
  ['close-duplicate', '5', '3'],
  ['close-resolved', '5', '#12'],
];
const NOT_A_LESSON = [
  { name: 'gives 404', route: NOT_FOUND },
  { name: 'is a PR', route: issue({ pull_request: { url: 'u' } }) },
  { name: 'has no label leerpunt', route: issue({ labels: [{ name: 'bug' }] }) },
  { name: 'is closed', route: issue({ state: 'closed' }) },
  // GitHub answers a transferred issue with a redirect, which gh follows to the other repository.
  {
    name: 'moved to another repository',
    route: issue({ repository_url: 'https://api.github.com/repos/other/template' }),
  },
];

describe('issue:leerpunt target check', () => {
  test.each(NOT_A_LESSON.flatMap((row) => ON_A_LESSON.map((args) => ({ ...row, args, what: args[0] }))))(
    'issue-leerpunt/AC-4: $what on a number that $name writes nothing',
    ({ route, args }) => {
      const fixture = lessonFixture();
      fixture.routes[ISSUE] = route;
      expect(runLesson(fixture, args)).toStrictEqual(refused('issue:leerpunt: #5 is not an open lesson'));
      expect(writes(fixture)).toStrictEqual([]);
    },
  );
});

describe('issue:leerpunt close-duplicate', () => {
  test('issue-leerpunt/AC-5: the duplicate comment first, then the close as duplicate', () => {
    const fixture = lessonFixture();
    fixture.routes[PATCH] = patched('duplicate');
    const result = runLesson(fixture, ['close-duplicate', '5', '3']);
    expect(result).toStrictEqual(printed('lesson #5 closed as duplicate of #3'));
    expect(writes(fixture)).toStrictEqual([
      [COMMENT, { body: 'duplicaat van #3' }],
      [PATCH, { state: 'closed', state_reason: 'duplicate' }],
    ]);
  });

  test.each([
    { name: 'the number itself', target: '5', route: issue() },
    { name: 'a 404', target: '3', route: NOT_FOUND },
    { name: 'closed', target: '3', route: issue({ state: 'closed' }) },
    { name: 'no lesson', target: '3', route: issue({ labels: [] }) },
  ])('issue-leerpunt/AC-5: a target that is $name is refused without a write', ({ target, route }) => {
    const fixture = lessonFixture();
    if (target !== '5') fixture.routes[OTHER] = route;
    const line = `issue:leerpunt: #${target} is not an open lesson`;
    expect(runLesson(fixture, ['close-duplicate', '5', target])).toStrictEqual(refused(line));
    expect(writes(fixture)).toStrictEqual([]);
  });
});

const ACCOUNT_LINE = 'issue:leerpunt: account 1 is not in leerpunt.accounts; a closing would not count';

describe('issue:leerpunt closing account', () => {
  test.each([
    ['close-duplicate', '5', '3'],
    ['close-resolved', '5', '#12'],
  ])('issue-leerpunt/AC-5 and AC-6: %s by an account outside leerpunt.accounts writes nothing', (...args) => {
    const fixture = lessonFixture();
    fixture.routes[USER] = { body: { id: 1 } };
    expect(runLesson(fixture, args)).toStrictEqual(refused(ACCOUNT_LINE));
    expect(writes(fixture)).toStrictEqual([]);
  });
});

const EVIDENCE = [
  { reference: '#12', key: PULL, route: pull() },
  { reference: SHA, key: COMPARE, route: { body: { status: 'identical' } } },
  { reference: SHA, key: COMPARE, route: { body: { status: 'behind' } } },
  { reference: ADR, key: CONTENTS, route: ACCEPTED },
];
const NO_EVIDENCE = [
  { name: 'an unmerged PR', reference: '#12', key: PULL, route: pull(null) },
  { name: 'a PR merged into another branch', reference: '#12', key: PULL, route: pull('2026-12-01', 'release') },
  { name: 'a missing PR', reference: '#12', key: PULL, route: NOT_FOUND },
  { name: 'a SHA ahead of main', reference: SHA, key: COMPARE, route: { body: { status: 'ahead' } } },
  { name: 'a SHA beside main', reference: SHA, key: COMPARE, route: { body: { status: 'diverged' } } },
  { name: 'an unknown SHA', reference: SHA, key: COMPARE, route: NOT_FOUND },
  { name: 'an ADR that is not there', reference: ADR, key: CONTENTS, route: NOT_FOUND },
];

describe('issue:leerpunt close-resolved', () => {
  test.each(EVIDENCE)(
    'issue-leerpunt/AC-6: $reference on main: the comment, then the close as completed',
    ({ reference, key, route }) => {
      const fixture = lessonFixture();
      fixture.routes[key] = route;
      const line = `lesson #5 closed as completed: ${reference}`;
      expect(runLesson(fixture, ['close-resolved', '5', reference])).toStrictEqual(printed(line));
      expect(calls(fixture)).toContain(key);
      expect(writes(fixture)).toStrictEqual([
        [COMMENT, { body: `opgelost: ${reference === ADR ? 'ADR 0120' : reference}` }],
        [PATCH, { state: 'closed', state_reason: 'completed' }],
      ]);
    },
  );

  test.each(EVIDENCE)(
    'issue-leerpunt/AC-6: leerpunt-check reads the comment for $reference',
    ({ reference, key, route }) => {
      const fixture = lessonFixture();
      fixture.routes[key] = route;
      runLesson(fixture, ['close-resolved', '5', reference]);
      const comment = z.tuple([z.string(), z.object({ body: z.string() })]).parse(writes(fixture)[0]);
      expect(leesOpgelost(comment[1].body)).toHaveLength(1);
    },
  );

  test('issue-leerpunt/AC-6: the ADR is read on main', () => {
    const fixture = lessonFixture();
    runLesson(fixture, ['close-resolved', '5', ADR]);
    const read = ghCalls(fixture).find((call) => `${call.method} ${call.endpoint}` === CONTENTS);
    expect(read?.argv).toContain('ref=main');
  });

  test.each(NO_EVIDENCE)('issue-leerpunt/AC-6: $name is refused without a write', ({ reference, key, route }) => {
    const fixture = lessonFixture();
    fixture.routes[key] = route;
    const line = `issue:leerpunt: ${reference} is not on main`;
    expect(runLesson(fixture, ['close-resolved', '5', reference])).toStrictEqual(refused(line));
    expect(writes(fixture)).toStrictEqual([]);
  });
});

const NOT_ACCEPTED = [
  { name: 'proposed', route: adrFile('# x\n\nStatus: proposed\n') },
  { name: 'superseded', route: adrFile('# x\n\nStatus: superseded by 0121\n') },
  { name: 'accepted with more on the line', route: adrFile('# x\n\nStatus: accepted in part\n') },
  { name: 'without a Status line', route: adrFile('# x\n\nThe status is accepted.\n') },
  {
    name: 'proposed with an accepted line further on',
    route: adrFile('# x\n\nStatus: proposed\n\nStatus: accepted\n'),
  },
];

describe('issue:leerpunt close-resolved on an ADR', () => {
  test.each(NOT_ACCEPTED)('issue-leerpunt/AC-6: an ADR that is $name is refused without a write', ({ route }) => {
    const fixture = lessonFixture();
    fixture.routes[CONTENTS] = route;
    const line = `issue:leerpunt: ${ADR} is not an accepted ADR`;
    expect(runLesson(fixture, ['close-resolved', '5', ADR])).toStrictEqual(refused(line));
    expect(writes(fixture)).toStrictEqual([]);
  });

  test('issue-leerpunt/AC-6: an accepted ADR with CRLF line ends counts', () => {
    const fixture = lessonFixture();
    fixture.routes[CONTENTS] = adrFile('# x\r\n\r\nStatus: accepted\r\n');
    expect(runLesson(fixture, ['close-resolved', '5', ADR]).status).toBe(0);
  });
});

const MOVED: Route = { body: { message: 'Moved Permanently', url: 'u' } };
const UNAPPLIED = [
  { name: 'a redirect answer on update', args: ['update', '5', 'title.txt', 'body.txt'], route: MOVED },
  {
    name: 'another title on update',
    args: ['update', '5', 'title.txt', 'body.txt'],
    route: { body: { title: 'old' } },
  },
  { name: 'a redirect answer on a closing', args: ['close-resolved', '5', '#12'], route: MOVED },
  {
    name: 'an issue still open',
    args: ['close-resolved', '5', '#12'],
    route: { body: { state: 'open', state_reason: null } },
  },
  { name: 'another state_reason', args: ['close-duplicate', '5', '3'], route: patched('completed') },
];

describe('issue:leerpunt PATCH answer', () => {
  test.each(UNAPPLIED)('issue-leerpunt/AC-7: $name is exit 2, not a success line', ({ args, route }) => {
    const fixture = lessonFixture();
    fixture.routes[PATCH] = route;
    const stderr = 'issue:leerpunt: failed (Error)\n';
    expect(runLesson(fixture, args)).toStrictEqual({ status: 2, stdout: '', stderr });
  });

  // Recorded behaviour, no retry logic (spec, Edge cases): the comment is already there, a second run posts it again.
  test('issue-leerpunt/AC-7: a PATCH that fails after the comment leaves the comment, and a retry posts it again', () => {
    const fixture = lessonFixture();
    fixture.routes[PATCH] = { status: 503, body: { message: 'Unavailable' } };
    for (const attempt of [1, 2])
      expect(runLesson(fixture, ['close-duplicate', '5', '3']).status, String(attempt)).toBe(2);
    expect(writes(fixture).filter(([call]) => call === COMMENT)).toHaveLength(2);
  });
});

const USAGE =
  'issue:leerpunt: usage: pnpm issue:leerpunt create <title-file> <body-file> | comment <nr> <body-file> | ' +
  'update <nr> <title-file> <body-file> | close-duplicate <nr> <nr> | close-resolved <nr> <reference>';

describe('issue:leerpunt usage and file rules', () => {
  test.each([
    [[]],
    [['reopen', '5']],
    [['create', 'title.txt']],
    [['comment', '05', 'body.txt']],
    [['comment', '5/../6', 'body.txt']],
    [['close-duplicate', '5', '#3']],
    [['close-resolved', '5', '12']],
    [['close-resolved', '5', 'docs/template/adr/../0001-x.md']],
  ])('issue-leerpunt/AC-7: the usage line and no call for the arguments %j', (args) => {
    const fixture = lessonFixture();
    expect(runLesson(fixture, args)).toStrictEqual(refused(USAGE));
    expect(ghCalls(fixture)).toStrictEqual([]);
  });

  test('issue-leerpunt/AC-7: a file that breaks a file rule: the file-rule line and no call', () => {
    const fixture = lessonFixture();
    write(fixture.root, 'secret.txt', 'x\n');
    const line = 'issue:leerpunt: secret.txt is not allowed (a secret by its name)';
    expect(runLesson(fixture, ['comment', '5', 'secret.txt'])).toStrictEqual(refused(line));
    expect(ghCalls(fixture)).toStrictEqual([]);
  });
});

const ERRORS = [
  { args: CREATE_ARGS, key: CREATE, label: 'POST repos/{repo}/issues', status: 404 },
  { args: ['comment', '5', 'body.txt'], key: ISSUE, label: 'GET repos/{repo}/issues/{n}', status: 410 },
  { args: ['comment', '5', 'body.txt'], key: COMMENT, label: 'POST repos/{repo}/issues/{n}/comments', status: 422 },
  { args: ['update', '5', 'title.txt', 'body.txt'], key: PATCH, label: 'PATCH repos/{repo}/issues/{n}', status: 503 },
  { args: ['close-duplicate', '5', '3'], key: USER, label: 'GET user', status: 403 },
  { args: ['close-resolved', '5', '#12'], key: PULL, label: 'GET repos/{repo}/pulls/{n}', status: 500 },
];

describe('issue:leerpunt on a GitHub error', () => {
  test.each(ERRORS)('issue-leerpunt/AC-7: HTTP $status on $label is exit 2', ({ args, key, label, status }) => {
    const fixture = lessonFixture();
    fixture.routes[key] = { status, body: { message: 'SECRET-MESSAGE' } };
    const stderr = `issue:leerpunt: GitHub ${String(status)} on ${label}\n`;
    expect(runLesson(fixture, args)).toStrictEqual({ status: 2, stdout: '', stderr });
    expect(calls(fixture).at(-1)).toBe(key);
  });

  test('issue-leerpunt/AC-7: an answer that is no JSON gives one line without it', () => {
    const fixture = lessonFixture();
    fixture.routes[CREATE] = { raw: '<html>SECRET\n\n</html>' };
    const result = runLesson(fixture, CREATE_ARGS);
    expect({ status: result.status, stdout: result.stdout }).toStrictEqual({ status: 2, stdout: '' });
    expect(result.stderr).toMatch(/^issue:leerpunt: failed \(\w+\)\n$/);
    expectAbsent(result.stderr, /SECRET/, { recognizes: ['<html>SECRET'] });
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

describe('issue:leerpunt imports and script line', () => {
  test('issue-leerpunt/AC-7: issue-leerpunt.mjs reaches only node: modules, scripts/ and rails/', () => {
    expect(existsSync('scripts/kit/issue-leerpunt.mjs')).toBe(true);
    expect(outsideImports('scripts/kit/issue-leerpunt.mjs')).toStrictEqual([]);
  });

  test('issue-leerpunt/AC-3: package.json runs the script', () => {
    const { scripts } = z
      .object({ scripts: z.record(z.string(), z.string()) })
      .parse(JSON.parse(readFileSync('package.json', 'utf8')));
    expect(scripts['issue:leerpunt']).toBe('node scripts/kit/issue-leerpunt.mjs');
  });
});

const NOT_THE_FORM = 'issue:leerpunt: not the lesson form: ';
const BAD_TITLE = 'title must start with "Lesson: "';
const REQUIRED = ['Kind', 'Source', 'Cost', 'Generic reproduction', 'Proposed place', 'Template SHA of the app'];
const UPDATE_ARGS = ['update', '5', 'title.txt', 'body.txt'];

const without = (...headings: string[]) => bodyOf(SECTIONS.filter(([heading]) => !headings.includes(heading)));
const withValue = (values: Readonly<Record<string, string>>) =>
  bodyOf(SECTIONS.map(([heading, value]) => [heading, values[heading] ?? value] as const));

/** The full body with the Dutch headings and values of the shared word table (the form before the conversion). */
function dutchBody(): string {
  const toDutch = (concept: string, word: string) =>
    conceptOf(concept).pairs.find(([, english]) => english === word)?.[0] ?? word;
  return bodyOf(
    SECTIONS.map(([heading, value]) => {
      const concept = heading === 'Kind' ? 'lessonKind' : 'lessonPlace';
      const translated = heading === 'Kind' || heading === 'Proposed place' ? toDutch(concept, value) : value;
      return [toDutch('issueFormHeading', heading), translated] as const;
    }),
  );
}

function runForm(args: readonly string[], input: { title?: string; body?: string; form?: boolean }) {
  const fixture = lessonFixture({ form: input.form ?? true });
  if (input.title !== undefined) write(fixture.root, 'title.txt', `${input.title}\n`);
  if (input.body !== undefined) write(fixture.root, 'body.txt', input.body);
  fixture.routes[PATCH] = { body: { title: input.title ?? TITLE, state: 'open', state_reason: null } };
  return { fixture, result: runLesson(fixture, args) };
}

/** Refused with exactly this list of problems, in one line of at most 512 bytes, before any GitHub call. */
function expectRefused(args: readonly string[], input: Parameters<typeof runForm>[1], problems: readonly string[]) {
  const { fixture, result } = runForm(args, input);
  expect(result).toStrictEqual(refused(`${NOT_THE_FORM}${problems.join('; ')}`));
  expect(Buffer.byteLength(result.stderr)).toBeLessThanOrEqual(512);
  expect(ghCalls(fixture)).toStrictEqual([]);
}

describe('issue:leerpunt lesson form: accepted', () => {
  test.each([
    { case: 'a full English body', args: CREATE_ARGS, input: {} },
    {
      case: 'a body without Rationale and Earlier',
      args: CREATE_ARGS,
      input: { body: without('Rationale', 'Earlier') },
    },
    { case: 'a full Dutch body', args: CREATE_ARGS, input: { body: dutchBody() } },
    { case: 'a full Dutch body', args: UPDATE_ARGS, input: { body: dutchBody(), title: 'Leerpunt: one sentence' } },
    {
      case: 'a body shortened under its headings',
      args: UPDATE_ARGS,
      input: { body: withValue({ Source: 'open: x', Cost: '-', 'Generic reproduction': 'see above' }) },
    },
    {
      case: 'an explanation behind the place',
      args: UPDATE_ARGS,
      input: { body: withValue({ 'Proposed place': 'Check: in the lint step' }) },
    },
    { case: 'an empty value', args: UPDATE_ARGS, input: { body: withValue({ Cost: '' }) } },
  ])('issue-leerpunt/AC-11: $args.0 accepts $case', ({ args, input }) => {
    const { fixture, result } = runForm(args, input);
    expect({ status: result.status, stderr: result.stderr }).toStrictEqual({ status: 0, stderr: '' });
    expect(writes(fixture)).toHaveLength(1);
  });
});

describe('issue:leerpunt lesson form: refused before any GitHub call', () => {
  test.each(REQUIRED.flatMap((heading) => [CREATE_ARGS, UPDATE_ARGS].map((args) => ({ heading, args }))))(
    'issue-leerpunt/AC-11: $args.0 without the heading $heading',
    ({ heading, args }) => {
      expectRefused(args, { body: without(heading) }, [`missing: ${heading}`]);
    },
  );

  const remove = { 'Proposed place': 'Remove or simplify' };
  test.each([
    {
      case: 'an explanation behind the place',
      body: withValue({ 'Proposed place': 'Check: in the lint step' }),
      problems: ['unknown value: Proposed place'],
    },
    {
      case: 'a very long explanation behind the place',
      body: withValue({ 'Proposed place': `Check: ${'long explanation '.repeat(100)}` }),
      problems: ['unknown value: Proposed place'],
    },
    { case: 'an unknown kind', body: withValue({ Kind: 'Something else' }), problems: ['unknown value: Kind'] },
    {
      case: 'a place of more than one line',
      body: withValue({ 'Proposed place': 'Check\n\nin the lint step' }),
      problems: ['unknown value: Proposed place'],
    },
    {
      case: 'a value that looks like the double-heading message',
      body: withValue({ Kind: 'PLANTED "### x" both present' }),
      problems: ['unknown value: Kind'],
    },
    { case: 'an empty value', body: withValue({ Cost: '' }), problems: ['empty: Cost'] },
    {
      case: 'headings in the wrong order',
      body: bodyOf([...SECTIONS.slice(0, 1), ...SECTIONS.slice(1, 3).reverse(), ...SECTIONS.slice(3)]),
      problems: ['order: Cost'],
    },
    {
      case: 'a heading in both languages',
      body: `${BODY}\n### ${conceptOf('issueFormHeading').pairs[0]?.[0] ?? ''}\n\nMissed error\n`,
      problems: ['twice: Kind'],
    },
    {
      case: 'Remove or simplify without a rationale',
      body: withValue(remove),
      problems: ['rationale missing: Metrics', 'rationale missing: Takeover', 'rationale missing: Fallback'],
    },
  ])('issue-leerpunt/AC-11: create refuses $case, naming the heading and never the value', ({ body, problems }) => {
    expectRefused(CREATE_ARGS, { body }, problems);
  });

  test.each([
    { args: CREATE_ARGS, title: 'feat: the title' },
    { args: CREATE_ARGS, title: 'Lesson:' },
    { args: CREATE_ARGS, title: 'Leerpunt: one sentence' },
    { args: UPDATE_ARGS, title: 'feat: the title' },
  ])('issue-leerpunt/AC-11: $args.0 refuses the title $title', ({ args, title }) => {
    expectRefused(args, { title }, [BAD_TITLE]);
  });

  test('issue-leerpunt/AC-11: a wrong title and body are named together in one line', () => {
    expectRefused(CREATE_ARGS, { title: 'x', body: without('Cost') }, [BAD_TITLE, 'missing: Cost']);
  });

  test('issue-leerpunt/AC-11: a wrong title and all six headings missing fit in one uncut line', () => {
    const problems = [BAD_TITLE, ...REQUIRED.map((heading) => `missing: ${heading}`)];
    expectRefused(CREATE_ARGS, { title: 'x', body: 'no headings\n' }, problems);
  });

  test('issue-leerpunt/AC-11: a changed leerpunt.yml in the worktree changes nothing', () => {
    const fixture = lessonFixture();
    const optionalCost = FORM_TEXT.replace(/(label: Cost[\s\S]*?required: )true/, '$1false');
    expect(optionalCost).not.toBe(FORM_TEXT);
    write(fixture.root, FORM, optionalCost);
    write(fixture.root, 'body.txt', without('Cost'));
    expect(runLesson(fixture, CREATE_ARGS)).toStrictEqual(refused(`${NOT_THE_FORM}missing: Cost`));
    expect(ghCalls(fixture)).toStrictEqual([]);
  });

  test('issue-leerpunt/AC-11: without leerpunt.yml on the trusted base create is refused', () => {
    const { fixture, result } = runForm(CREATE_ARGS, { form: false });
    expect(result).toStrictEqual(refused(`issue:leerpunt: ${FORM} is not on main`));
    expect(ghCalls(fixture)).toStrictEqual([]);
  });

  test('issue-leerpunt/AC-11: comment and the closings are not checked against the form', () => {
    const fixture = lessonFixture({ form: false });
    write(fixture.root, 'body.txt', 'free text\n');
    expect(runLesson(fixture, ['comment', '5', 'body.txt']).status).toBe(0);
    expect(runLesson(fixture, ['close-resolved', '5', '#12']).status).toBe(0);
  });
});
