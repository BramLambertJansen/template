// Spec github-route (ADR 0120): `pnpm pr:reply` answers a bot thread through `gh api` REST, here against a stub `gh`.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { git, removeFixtures, REPOSITORY, worktree, write } from '../support/github-route-fixture.ts';
import { ghCalls, scriptEnv, scriptFixture, type Route, type ScriptFixture } from '../support/github-route-stub.ts';
import { expectAbsent } from '../support/absence.ts';

vi.setConfig({ testTimeout: 30_000 });
afterEach(removeFixtures);

const ARGS = ['12', '34', 'body.txt'];
const COMMENT = `GET repos/${REPOSITORY}/pulls/comments/34`;
const PULL = `GET repos/${REPOSITORY}/pulls/12`;
const POST = `POST repos/${REPOSITORY}/pulls/12/comments/34/replies`;
const URL = `https://github.com/${REPOSITORY}/pull/12#discussion_r99`;
const ANSWERED = { status: 0, stdout: `reply on #12 ${URL}\n`, stderr: '' };
const USAGE = 'pr:reply: usage: pnpm pr:reply <nr> <id> <body-file>\n';
const NO_PR = 'pr:reply: #12 is not an open PR on main\n';
const NO_THREAD = 'pr:reply: 34 is not a bot thread of #12\n';
const NOT_FOUND: Route = { status: 404, body: { message: 'Not Found' } };

function root(extra: Record<string, unknown> = {}): Route {
  const comment = {
    id: 34,
    pull_request_url: `https://api.github.com/repos/${REPOSITORY}/pulls/12`,
    user: { type: 'Bot', id: 5 },
    body: 'SECRET-BODY',
  };
  return { body: { ...comment, ...extra } };
}

const pull = (state = 'open', ref = 'main'): Route => ({ body: { number: 12, state, base: { ref } } });

function fixtureWithThread(): ScriptFixture {
  const fixture = scriptFixture();
  fixture.routes[COMMENT] = root();
  fixture.routes[PULL] = pull();
  fixture.routes[POST] = { body: { id: 99, html_url: URL, body: 'SECRET-BODY' } };
  return fixture;
}

interface Options {
  cwd?: string;
  env?: Readonly<Record<string, string>>;
}

/** `node <repo>/scripts/kit/pr-reply.mjs …` in the fixture (the tests run from the repository root). */
function runReply(fixture: ScriptFixture, args: readonly string[], { cwd, env }: Options = {}) {
  const result = spawnSync(process.execPath, [path.resolve('scripts/kit/pr-reply.mjs'), ...args], {
    cwd: cwd ?? fixture.root,
    env: scriptEnv(fixture, env),
    encoding: 'utf8',
    timeout: 60_000,
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

type Result = ReturnType<typeof runReply>;

const calls = (fixture: ScriptFixture) => ghCalls(fixture).map((call) => `${call.method} ${call.endpoint}`);
const writes = (fixture: ScriptFixture) => ghCalls(fixture).filter((call) => call.method !== 'GET');
const sent = z.strictObject({ body: z.string() });

describe('pr:reply answers a bot thread', () => {
  test.each([
    { where: 'locally', env: {} },
    { where: 'in the cloud', env: { CLAUDE_CODE_REMOTE: 'true' } },
  ])('github-route/AC-10: $where one POST to the replies of the root and the reply line', ({ env }) => {
    const fixture = fixtureWithThread();
    expect(runReply(fixture, ARGS, { env })).toStrictEqual(ANSWERED);
    expect(calls(fixture).toSorted()).toStrictEqual([COMMENT, PULL, POST].toSorted());
    expect(writes(fixture).map((call) => sent.parse(JSON.parse(call.input ?? 'null')))).toStrictEqual([
      { body: 'The body.\n\nSecond paragraph.\n' },
    ]);
  });

  test('github-route/AC-10: from a worktree the body file of that worktree is sent', () => {
    const fixture = fixtureWithThread();
    const tree = worktree(fixture, 'w');
    write(tree, 'answer.md', 'From the worktree.\n');
    expect(runReply(fixture, ['12', '34', 'answer.md'], { cwd: tree })).toStrictEqual(ANSWERED);
    expect(writes(fixture).map((call) => sent.parse(JSON.parse(call.input ?? 'null')))).toStrictEqual([
      { body: 'From the worktree.\n' },
    ]);
  });
});

describe('pr:reply checks the repository first', () => {
  test('github-route/AC-10: origin is not the repository that the anchor names: no call at all', () => {
    const fixture = fixtureWithThread();
    git(fixture.root, ['config', 'remote.origin.url', 'https://github.com/other/widget.git']);
    const stderr = 'pr:reply: origin is not the repository that .claude/gates.json on main names\n';
    expect(runReply(fixture, ARGS)).toStrictEqual({ status: 1, stdout: '', stderr });
    expect(calls(fixture)).toStrictEqual([]);
  });

  test('github-route/AC-10: no readable origin/main: exit 2 and no call at all', () => {
    const fixture = fixtureWithThread();
    git(fixture.root, ['update-ref', '-d', 'refs/remotes/origin/main']);
    const stderr = 'pr:reply: failed (Error)\n';
    expect(runReply(fixture, ARGS)).toStrictEqual({ status: 2, stdout: '', stderr });
    expect(calls(fixture)).toStrictEqual([]);
  });
});

interface Refusal {
  name: string;
  key: string;
  route: Route;
  line: string;
}

const otherPull = (number: number) =>
  root({ pull_request_url: `https://api.github.com/repos/${REPOSITORY}/pulls/${String(number)}` });

const REFUSALS: Refusal[] = [
  { name: 'a reply comment', key: COMMENT, route: root({ in_reply_to_id: 30 }), line: NO_THREAD },
  { name: 'a comment of PR 13', key: COMMENT, route: otherPull(13), line: NO_THREAD },
  { name: 'a comment of PR 112', key: COMMENT, route: otherPull(112), line: NO_THREAD },
  { name: 'a comment of PR 120', key: COMMENT, route: otherPull(120), line: NO_THREAD },
  { name: 'a root of a person', key: COMMENT, route: root({ user: { type: 'User', id: 5 } }), line: NO_THREAD },
  { name: 'a root without its PR', key: COMMENT, route: root({ pull_request_url: undefined }), line: NO_THREAD },
  { name: 'a comment 404', key: COMMENT, route: NOT_FOUND, line: NO_THREAD },
  { name: 'a PR 404', key: PULL, route: NOT_FOUND, line: NO_PR },
  { name: 'a closed PR', key: PULL, route: pull('closed'), line: NO_PR },
  { name: 'a PR onto another base', key: PULL, route: pull('open', 'release'), line: NO_PR },
];

describe('pr:reply refuses without a write', () => {
  test.each(REFUSALS)('github-route/AC-10: $name', ({ key, route, line }) => {
    const fixture = fixtureWithThread();
    fixture.routes[key] = route;
    expect(runReply(fixture, ARGS)).toStrictEqual({ status: 1, stdout: '', stderr: line });
    expect(writes(fixture)).toStrictEqual([]);
  });

  test.each([
    [[]],
    [['12']],
    [['12', '34']],
    [['12', '34', 'body.txt', 'extra']],
    [['0', '34', 'body.txt']],
    [['12', '034', 'body.txt']],
    [['x', '34', 'body.txt']],
    [['12', '34/../..', 'body.txt']],
    [['12', '123456789012345678901', 'body.txt']],
  ])('github-route/AC-12: the usage line and no call for the arguments %j', (args) => {
    const fixture = fixtureWithThread();
    expect(runReply(fixture, args)).toStrictEqual({ status: 1, stdout: '', stderr: USAGE });
    expect(ghCalls(fixture)).toStrictEqual([]);
  });
});

const BAD_FILES = [
  {
    name: 'is a link',
    make: ({ root: dir }: ScriptFixture) => {
      symlinkSync('body.txt', path.join(dir, 'link.txt'));
      return 'link.txt';
    },
  },
  {
    name: 'is named *secret*',
    make: ({ root: dir }: ScriptFixture) => {
      write(dir, 'secret-reply.txt', 'x\n');
      return 'secret-reply.txt';
    },
  },
  {
    name: 'lies outside the worktree',
    make: ({ outside }: ScriptFixture) => {
      write(outside, 'reply.txt', 'PRIVATE\n');
      return path.join(outside, 'reply.txt');
    },
  },
  {
    name: 'has 65,537 bytes',
    make: ({ root: dir }: ScriptFixture) => {
      write(dir, 'big.txt', 'a'.repeat(65_537));
      return 'big.txt';
    },
  },
];

describe('pr:reply file rules', () => {
  test.each(BAD_FILES)('github-route/AC-8: a body file that $name gives the file-rule line and no call', ({ make }) => {
    const fixture = fixtureWithThread();
    const bad = make(fixture);
    const result = runReply(fixture, ['12', '34', bad]);
    const start = `pr:reply: ${bad} is not allowed (`;
    expect({ status: result.status, stdout: result.stdout }).toStrictEqual({ status: 1, stdout: '' });
    expect(result.stderr.slice(0, start.length)).toBe(start);
    expect(result.stderr.slice(start.length)).toMatch(/^[^\n]+\)\n$/);
    expect(ghCalls(fixture)).toStrictEqual([]);
  });
});

const TEMPLATES = {
  comment: { key: COMMENT, label: 'GET repos/{repo}/pulls/comments/{id}' },
  pull: { key: PULL, label: 'GET repos/{repo}/pulls/{n}' },
  post: { key: POST, label: 'POST repos/{repo}/pulls/{n}/comments/{id}/replies' },
};
// A 404 on the two reads is a refusal (AC-10), so it is not here.
const ERRORS = [
  { at: TEMPLATES.comment, status: 403 },
  { at: TEMPLATES.comment, status: 502 },
  { at: TEMPLATES.pull, status: 500 },
  { at: TEMPLATES.post, status: 404 },
  { at: TEMPLATES.post, status: 422 },
  { at: TEMPLATES.post, status: 503 },
];

describe('pr:reply on a GitHub error', () => {
  test.each(ERRORS)('github-route/AC-9: HTTP $status on $at.label stops with exit 2', ({ at, status }) => {
    const fixture = fixtureWithThread();
    fixture.routes[at.key] = { status, body: { message: 'SECRET-MESSAGE' } };
    expect(runReply(fixture, ARGS)).toStrictEqual({
      status: 2,
      stdout: '',
      stderr: `pr:reply: GitHub ${String(status)} on ${at.label}\n`,
    });
    const made = calls(fixture);
    expect(made.at(-1)).toBe(at.key);
    expect(made.filter((call) => call === at.key)).toHaveLength(1);
  });
});

const SHAPES = [
  /^reply on #\d+ https:\/\/\S+\n$/,
  /^pr:reply: usage: pnpm pr:reply <nr> <id> <body-file>\n$/,
  /^pr:reply: [^\n]+ is not allowed \([^\n]+\)\n$/,
  /^pr:reply: #\d+ is not an open PR on main\n$/,
  /^pr:reply: \d+ is not a bot thread of #\d+\n$/,
  /^pr:reply: GitHub (?:\d{3}|timeout) on (?:GET|POST) repos\/\{repo\}\/\S+\n$/,
  /^pr:reply: failed \(\w+\)\n$/,
];

function oneLine({ stdout, stderr }: Result): string {
  const output = `${stdout}${stderr}`;
  expect(output).toMatch(/^[^\n]+\n$/);
  expect(Buffer.byteLength(output)).toBeLessThanOrEqual(512);
  expectAbsent(output, /SECRET|"message"|\bat .+:\d+:\d+/, {
    recognizes: ['SECRET-BODY', '{"message":"Not Found"}', '    at run (file:///a/github-rest.mjs:3:9)'],
    allows: [`reply on #12 ${URL}`, 'pr:reply: GitHub 422 on POST repos/{repo}/pulls/{n}/comments/{id}/replies'],
  });
  return output;
}

interface Outcome {
  name: string;
  exit: number;
  args?: string[];
  arrange?: (fixture: ScriptFixture) => void;
  /** The call this outcome comes from, so that a script that never gets there does not pass. */
  reaches?: string;
}

const OUTCOMES: Outcome[] = [
  { name: 'success', exit: 0 },
  { name: 'a usage error', exit: 1, args: ['12'] },
  { name: 'a file refusal', exit: 1, args: ['12', '34', '.env'] },
  {
    name: 'a thread that is no bot thread',
    exit: 1,
    arrange: ({ routes }) => {
      routes[COMMENT] = root({ user: { type: 'User' } });
    },
  },
  {
    name: 'an error body',
    exit: 2,
    reaches: POST,
    arrange: ({ routes }) => {
      routes[POST] = { status: 422, body: { message: 'SECRET-MESSAGE', errors: [{ message: 'SECRET' }] } };
    },
  },
  {
    name: 'an answer that is no JSON',
    exit: 2,
    reaches: POST,
    arrange: ({ routes }) => {
      routes[POST] = { raw: '<html>SECRET\n\n</html>' };
    },
  },
];

describe('pr:reply output', () => {
  test.each(OUTCOMES)('github-route/AC-12: one line of a known shape on $name', ({ exit, args, arrange, reaches }) => {
    const fixture = fixtureWithThread();
    arrange?.(fixture);
    const result = runReply(fixture, args ?? ARGS);
    const line = oneLine(result);
    expect(
      SHAPES.some((shape) => shape.test(line)),
      line,
    ).toBe(true);
    expect(result.status).toBe(exit);
    expect(exit === 0 ? result.stderr : result.stdout).toBe('');
    expect(calls(fixture)).toEqual(expect.arrayContaining(reaches === undefined ? [] : [reaches]));
  });

  test('github-route/AC-12: a very long file argument still gives at most 512 bytes', () => {
    const fixture = fixtureWithThread();
    const result = runReply(fixture, ['12', '34', `${'long-directory/'.repeat(60)}body.txt`]);
    expect(oneLine(result).slice(0, 10)).toBe('pr:reply: ');
    expect(result.status).toBe(1);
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

describe('pr:reply imports', () => {
  test('github-route/AC-13: pr-reply.mjs reaches only node: modules, scripts/ and rails/', () => {
    expect(existsSync('scripts/kit/pr-reply.mjs')).toBe(true);
    expect(outsideImports('scripts/kit/pr-reply.mjs')).toStrictEqual([]);
  });
});
