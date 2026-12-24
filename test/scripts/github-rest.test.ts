// Spec github-route (ADR 0120): the shared helper of the GitHub kit scripts — file rules, errors, the one output line and
// the imports — through `pr-create.mjs` and a stub `gh`.
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, linkSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { removeFixtures, write } from '../support/github-route-fixture.ts';
import { expectAbsent } from '../support/absence.ts';
import {
  CREATE,
  ghCalls,
  LIST,
  PR_URL,
  REF,
  runCreate,
  scriptEnv,
  scriptFixture,
  type ScriptFixture,
} from '../support/github-route-stub.ts';

vi.setConfig({ testTimeout: 30_000 });
afterEach(removeFixtures);

type Result = ReturnType<typeof runCreate>;

/** Exit 1, the file-rule line for `file` and no call at all. */
function notAllowed(fixture: ScriptFixture, result: Result, file: string): void {
  const start = `pr:create: ${file} is not allowed (`;
  expect({ status: result.status, stdout: result.stdout }).toStrictEqual({ status: 1, stdout: '' });
  expect(result.stderr.slice(0, start.length)).toBe(start);
  expect(result.stderr.slice(start.length)).toMatch(/^[^\n]+\)\n$/);
  expect(ghCalls(fixture)).toStrictEqual([]);
}

interface Case {
  name: string;
  /** Writes the bad file and returns it as the argument. */
  make: (fixture: ScriptFixture) => string;
  env?: (fixture: ScriptFixture) => Record<string, string>;
}

function file(name: string, text: string | Uint8Array = 'a title\n') {
  return (fixture: ScriptFixture) => {
    write(fixture.root, name, text);
    return name;
  };
}

const PATH_RULES: Case[] = [
  {
    name: 'is a link',
    make: ({ root }) => {
      symlinkSync('title.txt', path.join(root, 'link.txt'));
      return 'link.txt';
    },
  },
  {
    name: 'passes through a link',
    make: ({ root }) => {
      write(root, 'notes/title.txt', 'a title\n');
      symlinkSync('notes', path.join(root, 'shortcut'));
      return 'shortcut/title.txt';
    },
  },
  {
    name: 'has nlink 2',
    make: ({ root }) => {
      linkSync(path.join(root, 'title.txt'), path.join(root, 'second.txt'));
      return 'second.txt';
    },
  },
  { name: 'lies under .git/', make: file('.git/title.txt') },
  { name: 'is ignored', make: file('ignored.txt') },
  { name: 'is named .env', make: file('.env') },
  { name: 'is named .env.local', make: file('.env.local') },
  { name: 'is named *secret*', make: file('my-secret-title.txt') },
  {
    name: 'lies under /tmp, outside the worktree',
    make: ({ outside }) => {
      write(outside, 'title.txt', 'a title\n');
      return path.join(outside, 'title.txt');
    },
  },
  {
    name: 'lies outside the worktree, relative',
    make: ({ outside }) => {
      write(outside, 'title.txt', 'a title\n');
      return '../outside/title.txt';
    },
  },
  {
    name: 'lies under a TMPDIR inside the worktree',
    make: file('scratch/title.txt'),
    env: ({ root }) => ({ TMPDIR: path.join(root, 'scratch') }),
  },
];

const TITLE_RULES: Case[] = [
  { name: 'has a second line', make: file('bad.txt', 'one\ntwo\n') },
  { name: 'ends in two newlines', make: file('bad.txt', 'one\n\n') },
  { name: 'is empty', make: file('bad.txt', '\n') },
  { name: 'holds a control character', make: file('bad.txt', 'bell\u0007\n') },
  { name: 'holds a tab', make: file('bad.txt', 'a\ttitle\n') },
  { name: 'has 257 characters', make: file('bad.txt', `${'a'.repeat(257)}\n`) },
];

const BODY_RULES: Case[] = [
  { name: 'has 65,537 bytes', make: file('bad.txt', 'a'.repeat(65_537)) },
  { name: 'has 65,538 bytes in two-byte characters', make: file('bad.txt', 'é'.repeat(32_769)) },
  { name: 'is not UTF-8', make: file('bad.txt', Uint8Array.from([0x61, 0xff, 0xfe, 0x0a])) },
  { name: 'is named *secret*', make: file('secret-body.txt') },
  {
    name: 'is a link',
    make: ({ root }) => {
      symlinkSync('body.txt', path.join(root, 'link.txt'));
      return 'link.txt';
    },
  },
];

describe('file rules', () => {
  test.each([...PATH_RULES, ...TITLE_RULES])('github-route/AC-8: a title file that $name', ({ make, env }) => {
    const fixture = scriptFixture();
    const bad = make(fixture);
    notAllowed(fixture, runCreate(fixture, [bad, 'body.txt'], { env: env?.(fixture) ?? {} }), bad);
  });

  test('github-route/AC-8: a directory of the path swapped for a link after the check', () => {
    const fixture = scriptFixture();
    write(fixture.root, 'notes/body.txt', 'inside\n');
    write(fixture.outside, 'notes/body.txt', 'PRIVATE\n');
    const real = (process.env['PATH'] ?? '')
      .split(':')
      .map((dir) => path.join(dir, 'git'))
      .find((git) => existsSync(git));
    const swap = `case "$*" in *notes/body.txt) mv notes old; ln -s '${path.join(fixture.outside, 'notes')}' notes ;; esac`;
    write(fixture.stub, 'bin/git', `#!/bin/sh\n"${String(real)}" "$@"; code=$?\n${swap}\nexit $code\n`);
    chmodSync(path.join(fixture.stub, 'bin/git'), 0o755);
    const result = runCreate(fixture, ['title.txt', 'notes/body.txt']);
    expect(existsSync(path.join(fixture.root, 'old')), 'the swap ran').toBe(true);
    notAllowed(fixture, result, 'notes/body.txt');
  });

  test('github-route/AC-8: a TMPDIR that does not exist does not refuse a valid file', () => {
    const fixture = scriptFixture();
    const env = { TMPDIR: path.join(fixture.outside, 'gone') };
    expect(runCreate(fixture, ['title.txt', 'body.txt'], { env }).status).toBe(0);
  });

  test.each(BODY_RULES)('github-route/AC-8: a body file that $name', ({ make }) => {
    const fixture = scriptFixture();
    const bad = make(fixture);
    notAllowed(fixture, runCreate(fixture, ['title.txt', bad]), bad);
  });

  test.each([
    { name: 'a title with one trailing newline', title: 'one line\n', sent: 'one line', body: 'b' },
    { name: 'a title of 256 characters', title: 'é'.repeat(256), sent: 'é'.repeat(256), body: 'b' },
    { name: 'a body of 65,536 bytes', title: 't\n', sent: 't', body: 'a'.repeat(65_536) },
  ])('github-route/AC-8: accepts $name', ({ title, sent, body }) => {
    const fixture = scriptFixture();
    write(fixture.root, 'title.txt', title);
    write(fixture.root, 'body.txt', body);
    expect(runCreate(fixture, ['title.txt', 'body.txt']).status).toBe(0);
    const post = ghCalls(fixture).find((call) => call.method === 'POST');
    expect(JSON.parse(post?.input ?? 'null')).toMatchObject({ title: sent, body });
  });
});

const TEMPLATES = {
  ref: { key: `${REF}feat/x`, label: 'GET repos/{repo}/git/ref/heads/{branch}', calls: 1 },
  list: { key: LIST, label: 'GET repos/{repo}/pulls', calls: 2 },
  create: { key: CREATE, label: 'POST repos/{repo}/pulls', calls: 3 },
};

// A 404 on the ref is a refusal (AC-7), so it is not here.
const ERRORS = [
  { at: TEMPLATES.ref, status: 403 },
  { at: TEMPLATES.ref, status: 502 },
  { at: TEMPLATES.list, status: 404 },
  { at: TEMPLATES.list, status: 500 },
  { at: TEMPLATES.create, status: 404 },
  { at: TEMPLATES.create, status: 422 },
  { at: TEMPLATES.create, status: 503 },
];

const stubGh = z.object({ github: z.boolean(), status: z.unknown(), message: z.string() });

/** `call` in its own process, so that PATH holds the stub before the module is loaded. */
function callInChild(fixture: ScriptFixture, timeoutMs: number) {
  const helper = pathToFileURL(path.resolve('scripts/kit/github-rest.mjs')).href;
  const code = `
    import { call, GitHubError } from ${JSON.stringify(helper)};
    try {
      call({ method: 'GET', template: 'repos/{repo}/pulls', params: { repo: 'acme/widget' }, jq: '.', timeoutMs: ${String(timeoutMs)} });
      console.log(JSON.stringify({ github: false, status: null, message: 'returned' }));
    } catch (error) {
      console.log(JSON.stringify({ github: error instanceof GitHubError, status: error.status ?? null, message: error.message }));
    }
  `;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: fixture.root,
    env: scriptEnv(fixture),
    encoding: 'utf8',
    timeout: 15_000,
  });
  return stubGh.parse(JSON.parse(result.stdout));
}

describe('GitHub errors', () => {
  test('github-route/AC-9: harness control, the stub gh fails as gh does', () => {
    const fixture = scriptFixture();
    const result = spawnSync('gh', ['api', 'repos/acme/widget/nothing', '--jq', '.x'], {
      env: scriptEnv(fixture),
      encoding: 'utf8',
    });
    expect([result.status, result.stdout, result.stderr]).toStrictEqual([
      1,
      '{"message":"Not Found"}',
      'gh: Not Found (HTTP 404)\n',
    ]);
  });

  test.each(ERRORS)('github-route/AC-9: HTTP $status on $at.label stops with exit 2', ({ at, status }) => {
    const fixture = scriptFixture();
    fixture.routes[at.key] = { status, body: { message: 'SECRET-MESSAGE' } };
    expect(runCreate(fixture, ['title.txt', 'body.txt'])).toStrictEqual({
      status: 2,
      stdout: '',
      stderr: `pr:create: GitHub ${String(status)} on ${at.label}\n`,
    });
    expect(ghCalls(fixture)).toHaveLength(at.calls);
  });

  test('github-route/AC-9, issue-leerpunt/AC-7: a call past its timeout is a GitHubError with status timeout, without retry', () => {
    const fixture = scriptFixture();
    fixture.routes[LIST] = { sleepMs: 10_000, body: [] };
    expect(callInChild(fixture, 1_000)).toStrictEqual({
      github: true,
      status: 'timeout',
      message: 'GitHub timeout on GET repos/{repo}/pulls',
    });
    expect(ghCalls(fixture)).toHaveLength(1);
  });
});

const SHAPES = [
  /^PR #\d+ https:\/\/\S+\n$/,
  /^pr:create: [^\n]+ is not allowed \([^\n]+\)\n$/,
  /^pr:create: no PR from main, a detached HEAD or an invalid branch\n$/,
  /^pr:create: push the branch first \(git push origin [^\n ]+\)\n$/,
  /^pr:create: PR #\d+ is already open for [^\n ]+\n$/,
  /^pr:create: GitHub (?:\d{3}|timeout) on (?:GET|POST) repos\/\{repo\}\/\S+\n$/,
  /^pr:create: failed \(\w+\)\n$/,
];

function oneLine({ stdout, stderr }: Result): string {
  const output = `${stdout}${stderr}`;
  expect(output).toMatch(/^[^\n]+\n$/);
  expect(Buffer.byteLength(output)).toBeLessThanOrEqual(512);
  expectAbsent(output, /SECRET|"message"|\bat .+:\d+:\d+/, {
    recognizes: ['SECRET-BODY', '{"message":"Not Found"}', '    at run (file:///a/github-rest.mjs:3:9)'],
    allows: [`PR #12 ${PR_URL}`, 'pr:create: GitHub 422 on POST repos/{repo}/pulls'],
  });
  return output;
}

interface Outcome {
  name: string;
  exit: number;
  args?: string[];
  arrange?: (fixture: ScriptFixture) => void;
}

const OUTCOMES: Outcome[] = [
  { name: 'success', exit: 0 },
  { name: 'a file refusal', exit: 1, args: ['.env', 'body.txt'] },
  {
    name: 'an open PR',
    exit: 1,
    arrange: ({ routes }) => {
      routes[LIST] = { body: [{ number: 7, body: 'SECRET-BODY' }] };
    },
  },
  {
    name: 'an error body',
    exit: 2,
    arrange: ({ routes }) => {
      routes[CREATE] = {
        status: 422,
        body: { message: 'SECRET-MESSAGE', errors: [{ message: 'SECRET' }], url: PR_URL },
      };
    },
  },
  {
    name: 'an answer that is no JSON',
    exit: 2,
    arrange: ({ routes }) => {
      routes[LIST] = { raw: '<html>SECRET\n\n</html>' };
    },
  },
];

describe('output', () => {
  test.each(OUTCOMES)('github-route/AC-12: one line of a known shape on $name', ({ exit, args, arrange }) => {
    const fixture = scriptFixture();
    arrange?.(fixture);
    const result = runCreate(fixture, args ?? ['title.txt', 'body.txt']);
    const line = oneLine(result);
    expect(
      SHAPES.some((shape) => shape.test(line)),
      line,
    ).toBe(true);
    expect(result.status).toBe(exit);
    expect(exit === 0 ? result.stderr : result.stdout).toBe('');
  });

  test('github-route/AC-12: a very long file argument still gives at most 512 bytes', () => {
    const fixture = scriptFixture();
    const result = runCreate(fixture, [`${'long-directory/'.repeat(60)}title.txt`, 'body.txt']);
    expect(oneLine(result).slice(0, 11)).toBe('pr:create: ');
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

describe('imports', () => {
  test.each(['scripts/kit/github-rest.mjs', 'scripts/kit/pr-create.mjs'])(
    'github-route/AC-13: %s reaches only node: modules, scripts/ and rails/',
    (entry) => {
      expect(outsideImports(entry)).toStrictEqual([]);
    },
  );

  test('github-route/AC-13: the check sees a package import', () => {
    const fixture = scriptFixture();
    const probe = path.join(fixture.outside, 'probe.mjs');
    writeFileSync(probe, "import 'zod';\nawait import('typescript');\n");
    expect(outsideImports(probe)).toHaveLength(2);
  });
});
