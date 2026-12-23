// Spec github-route AC-24: title and body files directly in an ignored `.pr-text/`, for `pr:create` and `pr:reply`.
import { spawnSync } from 'node:child_process';
import { linkSync, readFileSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { verifyWorktree } from '../../scripts/kit/pr-verify.mjs';
import { commit, removeFixtures, REPOSITORY, worktree, write } from '../support/github-route-fixture.ts';
import { GIT_ENV } from '../support/git-env.ts';
import {
  ghCalls,
  PR_URL,
  REF,
  refRoute,
  runCreate,
  scriptEnv,
  scriptFixture,
  type ScriptFixture,
} from '../support/github-route-stub.ts';

vi.setConfig({ testTimeout: 30_000 });
afterEach(removeFixtures);

const OPENED = { status: 0, stdout: `PR #12 ${PR_URL}\n`, stderr: '' };
const REPLY_URL = `https://github.com/${REPOSITORY}/pull/12#discussion_r99`;
const REPLIED = { status: 0, stdout: `reply on #12 ${REPLY_URL}\n`, stderr: '' };
const payload = z.looseObject({ title: z.string().optional(), body: z.string() });

/** `.gitignore` of the branch in `dir` also ignores `.pr-text/`; returns the new head. */
function ignorePrText(dir: string): string {
  write(dir, '.gitignore', `${readFileSync(path.join(dir, '.gitignore'), 'utf8')}.pr-text/\n`);
  return commit(dir, ['.gitignore']);
}

/** The fixture of the script tests with `.pr-text/` ignored and pushed, and a bot thread 34 on PR 12. */
function textFixture(): ScriptFixture {
  const fixture = scriptFixture();
  fixture.routes[`${REF}feat/x`] = refRoute(ignorePrText(fixture.root));
  fixture.routes[`GET repos/${REPOSITORY}/pulls/comments/34`] = {
    body: {
      id: 34,
      pull_request_url: `https://api.github.com/repos/${REPOSITORY}/pulls/12`,
      user: { type: 'Bot', id: 5 },
    },
  };
  fixture.routes[`GET repos/${REPOSITORY}/pulls/12`] = { body: { number: 12, state: 'open', base: { ref: 'main' } } };
  fixture.routes[`POST repos/${REPOSITORY}/pulls/12/comments/34/replies`] = { body: { id: 99, html_url: REPLY_URL } };
  return fixture;
}

function runReply(fixture: ScriptFixture, file: string) {
  const script = path.resolve('scripts/kit/pr-reply.mjs');
  const result = spawnSync(process.execPath, [script, '12', '34', file], {
    cwd: fixture.root,
    env: scriptEnv(fixture),
    encoding: 'utf8',
    timeout: 60_000,
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

const sent = (fixture: ScriptFixture) =>
  ghCalls(fixture)
    .filter((call) => call.method === 'POST')
    .map((call) => payload.parse(JSON.parse(call.input ?? 'null')));

describe('.pr-text/ files are accepted', () => {
  test('github-route/AC-24: pr:create sends title and body from .pr-text/', () => {
    const fixture = textFixture();
    write(fixture.root, '.pr-text/title.txt', 'feat: from pr-text\n');
    write(fixture.root, '.pr-text/body.md', 'Body from pr-text.\n');
    expect(runCreate(fixture, ['.pr-text/title.txt', '.pr-text/body.md'])).toStrictEqual(OPENED);
    expect(sent(fixture)).toMatchObject([{ title: 'feat: from pr-text', body: 'Body from pr-text.\n' }]);
  });

  test('github-route/AC-24: pr:reply sends the body from .pr-text/', () => {
    const fixture = textFixture();
    write(fixture.root, '.pr-text/reply.md', 'Reply from pr-text.\n');
    expect(runReply(fixture, '.pr-text/reply.md')).toStrictEqual(REPLIED);
    expect(sent(fixture)).toStrictEqual([{ body: 'Reply from pr-text.\n' }]);
  });

  test('github-route/AC-24: pr:create accepts the .pr-text/ of a worktree root', () => {
    const fixture = textFixture();
    const tree = worktree(fixture, 'w');
    fixture.routes[`${REF}feat/w`] = refRoute(ignorePrText(tree));
    write(tree, '.pr-text/title.txt', 'feat: from the worktree\n');
    write(tree, '.pr-text/body.md', 'Body.\n');
    expect(runCreate(fixture, ['.pr-text/title.txt', '.pr-text/body.md'], { cwd: tree })).toStrictEqual(OPENED);
    expect(sent(fixture)).toMatchObject([{ head: 'feat/w', title: 'feat: from the worktree' }]);
  });
});

interface Case {
  name: string;
  /** Makes the bad file and returns it as the argument. */
  make: (fixture: ScriptFixture) => string;
}

function file(name: string) {
  return ({ root }: ScriptFixture) => {
    write(root, name, 'a line\n');
    return name;
  };
}

const IN_PR_TEXT: Case[] = [
  {
    name: 'is a link in .pr-text/',
    make: ({ root }) => {
      write(root, '.pr-text/real.txt', 'a line\n');
      symlinkSync('real.txt', path.join(root, '.pr-text/link.txt'));
      return '.pr-text/link.txt';
    },
  },
  {
    name: 'has nlink 2',
    make: ({ root }) => {
      write(root, '.pr-text/one.txt', 'a line\n');
      linkSync(path.join(root, '.pr-text/one.txt'), path.join(root, '.pr-text/two.txt'));
      return '.pr-text/two.txt';
    },
  },
  { name: 'is named .env', make: file('.pr-text/.env') },
  { name: 'is named .env.local', make: file('.pr-text/.env.local') },
  { name: 'is named *secret*', make: file('.pr-text/my-secret.txt') },
  {
    name: 'lies in a .pr-text that is a link inside the worktree',
    make: ({ root }) => {
      write(root, 'notes/text.txt', 'a line\n');
      symlinkSync('notes', path.join(root, '.pr-text'));
      return '.pr-text/text.txt';
    },
  },
  {
    name: 'lies in a .pr-text that is a link to outside',
    make: ({ root, outside }) => {
      write(outside, 'text.txt', 'PRIVATE\n');
      symlinkSync(outside, path.join(root, '.pr-text'));
      return '.pr-text/text.txt';
    },
  },
];

// Neither listed by git nor directly in the `.pr-text/` of the root: the line names the place (Edge cases).
const ELSEWHERE: Case[] = [
  { name: 'in a subdirectory of .pr-text/', make: file('.pr-text/sub/text.txt') },
  { name: 'ignored elsewhere', make: file('ignored.txt') },
  { name: 'in a .pr-text/ below the root', make: file('notes/.pr-text/text.txt') },
];

const SCRIPTS = [
  { script: 'pr:create', run: (fixture: ScriptFixture, bad: string) => runCreate(fixture, ['title.txt', bad]) },
  { script: 'pr:reply', run: runReply },
];

describe('.pr-text/ keeps the other file rules', () => {
  test.each(SCRIPTS.flatMap((entry) => IN_PR_TEXT.map((bad) => ({ ...entry, ...bad }))))(
    'github-route/AC-24: $script refuses a file that $name, without a call',
    ({ script, run, make }) => {
      const fixture = textFixture();
      const bad = make(fixture);
      const result = run(fixture, bad);
      const start = `${script}: ${bad} is not allowed (`;
      expect({ status: result.status, stdout: result.stdout }).toStrictEqual({ status: 1, stdout: '' });
      expect(result.stderr.slice(0, start.length)).toBe(start);
      expect(result.stderr.slice(start.length)).toMatch(/^[^\n]+\)\n$/);
      expect(ghCalls(fixture)).toStrictEqual([]);
    },
  );

  test.each(SCRIPTS.flatMap((entry) => ELSEWHERE.map((bad) => ({ ...entry, ...bad }))))(
    'github-route/AC-24: $script refuses a file $name and names .pr-text/, without a call',
    ({ script, run, make }) => {
      const fixture = textFixture();
      const bad = make(fixture);
      expect(run(fixture, bad)).toStrictEqual({
        status: 1,
        stdout: '',
        stderr: `${script}: ${bad} is not allowed (not a file of the worktree; put it in .pr-text/)\n`,
      });
      expect(ghCalls(fixture)).toStrictEqual([]);
    },
  );
});

describe('.gitignore of this repository', () => {
  test('github-route/AC-24: .gitignore ignores .pr-text/', () => {
    const result = spawnSync('git', ['check-ignore', '-v', '.pr-text/title.txt'], {
      encoding: 'utf8',
      env: { ...process.env, ...GIT_ENV },
    });
    expect(result.stdout).toMatch(/^\.gitignore:\d+:[^\t]+\t\.pr-text\/title\.txt\n$/);
  });

  test('github-route/AC-24: verifyWorktree of pr:verify passes with the files in place under this .gitignore', () => {
    const fixture = scriptFixture();
    // The fixture's own untracked files go, so that only the `.pr-text/` files are left to judge.
    write(fixture.root, '.gitignore', readFileSync('.gitignore', 'utf8'));
    const head = commit(fixture.root, ['.gitignore', 'title.txt', 'body.txt']);
    write(fixture.root, '.pr-text/title.txt', 'feat: a title\n');
    write(fixture.root, '.pr-text/body.md', 'Body.\n');
    expect(() => {
      verifyWorktree({ root: fixture.root, base: head });
    }).not.toThrow();
  });
});
