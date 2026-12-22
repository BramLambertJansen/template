// Spec github-route (ADR 0120): `pnpm pr:create` opens a PR through `gh api` REST, here against a stub `gh`.
import { afterEach, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { commit, git, removeFixtures, worktree, write } from '../support/github-route-fixture.ts';
import {
  branch,
  CREATE,
  ghCalls,
  LIST,
  PR_URL,
  REF,
  refRoute,
  runCreate,
  scriptFixture,
  type ScriptFixture,
} from '../support/github-route-stub.ts';

vi.setConfig({ testTimeout: 30_000 });
afterEach(removeFixtures);

const FILES = ['title.txt', 'body.txt'];
const OPENED = { status: 0, stdout: `PR #12 ${PR_URL}\n`, stderr: '' };
const posted = z.strictObject({
  title: z.string(),
  body: z.string(),
  head: z.string(),
  base: z.string(),
  draft: z.literal(false).optional(),
});

function writes(fixture: ScriptFixture) {
  return ghCalls(fixture).filter((call) => call.method !== 'GET');
}

function onlyPost(fixture: ScriptFixture) {
  const all = writes(fixture);
  expect(all.map((call) => `${call.method} ${call.endpoint}`)).toStrictEqual([CREATE]);
  return posted.parse(JSON.parse(all[0]?.input ?? 'null'));
}

describe('pr:create opens a PR', () => {
  test('github-route/AC-6: posts one PR from the checked-out branch onto main and prints the PR line', () => {
    const fixture = scriptFixture();
    expect(runCreate(fixture, FILES)).toStrictEqual(OPENED);
    expect(onlyPost(fixture)).toStrictEqual({
      title: 'feat: the title',
      body: 'The body.\n\nSecond paragraph.\n',
      head: 'feat/x',
      base: 'main',
    });
  });

  test('github-route/AC-6: reads the remote ref and the open PRs of this head before it writes', () => {
    const fixture = scriptFixture();
    expect(runCreate(fixture, FILES)).toStrictEqual(OPENED);
    const calls = ghCalls(fixture);
    expect(calls.map((call) => `${call.method} ${call.endpoint}`)).toStrictEqual([`${REF}feat/x`, LIST, CREATE]);
    expect(calls[1]?.argv).toContain('head=acme:feat/x');
    expect(calls[1]?.argv).toContain('state=open');
  });

  test('github-route/AC-6: a branch argument that is not checked out is the head', () => {
    const fixture = scriptFixture();
    branch(fixture, 'feat/other');
    fixture.routes[`${REF}feat/other`] = refRoute(fixture.head);
    expect(runCreate(fixture, [...FILES, 'feat/other'])).toStrictEqual(OPENED);
    expect(onlyPost(fixture).head).toBe('feat/other');
  });

  test('github-route/AC-6: from a worktree the head is the branch of that worktree', () => {
    const fixture = scriptFixture();
    const tree = worktree(fixture, 'w');
    write(tree, 'w.txt', 'w\n');
    fixture.routes[`${REF}feat/w`] = refRoute(commit(tree, ['w.txt']));
    write(tree, 'title.txt', 'feat: from the worktree\n');
    write(tree, 'body.txt', 'Body.\n');
    expect(runCreate(fixture, FILES, { cwd: tree })).toStrictEqual(OPENED);
    expect(onlyPost(fixture)).toStrictEqual({
      title: 'feat: from the worktree',
      body: 'Body.\n',
      head: 'feat/w',
      base: 'main',
    });
  });
});

const NO_PR = 'pr:create: no PR from main, a detached HEAD or an invalid branch\n';
const PUSH = 'pr:create: push the branch first (git push origin feat/x)\n';

function refused(fixture: ScriptFixture, args: readonly string[], line: string): void {
  expect(runCreate(fixture, args)).toStrictEqual({ status: 1, stdout: '', stderr: line });
  expect(writes(fixture)).toStrictEqual([]);
}

describe('pr:create refuses without a write', () => {
  test('github-route/AC-7: branch main checked out', () => {
    const fixture = scriptFixture();
    git(fixture.root, ['switch', '-q', 'main']);
    fixture.routes[`${REF}main`] = refRoute(fixture.sha);
    refused(fixture, FILES, NO_PR);
  });

  test('github-route/AC-7: a detached HEAD without a branch argument', () => {
    const fixture = scriptFixture();
    git(fixture.root, ['switch', '-q', '--detach']);
    refused(fixture, FILES, NO_PR);
  });

  test.each(['main', 'bad..name', '-x', 'a~1'])('github-route/AC-7: invalid branch argument %s', (name) => {
    const fixture = scriptFixture();
    refused(fixture, [...FILES, name], NO_PR);
  });

  test('github-route/AC-7: the remote ref does not exist (404)', () => {
    const fixture = scriptFixture();
    fixture.routes[`${REF}feat/x`] = { status: 404, body: { message: 'Not Found' } };
    refused(fixture, FILES, PUSH);
  });

  test('github-route/AC-7: the remote ref is at another commit', () => {
    const fixture = scriptFixture();
    fixture.routes[`${REF}feat/x`] = refRoute(fixture.sha);
    refused(fixture, FILES, PUSH);
  });

  test('github-route/AC-7: origin is not the repository that the anchor names', () => {
    const fixture = scriptFixture();
    git(fixture.root, ['config', 'remote.origin.url', 'https://github.com/other/widget.git']);
    const result = runCreate(fixture, ['title.txt', 'body.txt']);
    const stderr = 'pr:create: origin is not the repository that .claude/gates.json on main names\n';
    expect(result).toStrictEqual({ status: 1, stdout: '', stderr });
    expect(ghCalls(fixture)).toStrictEqual([]);
  });

  test('github-route/AC-7: an open PR from the branch', () => {
    const fixture = scriptFixture();
    fixture.routes[LIST] = { body: [{ number: 7, title: 'open already' }] };
    refused(fixture, FILES, 'pr:create: PR #7 is already open for feat/x\n');
  });
});
