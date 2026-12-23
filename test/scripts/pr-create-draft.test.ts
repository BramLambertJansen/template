// Spec github-route AC-23 (ADR 0120): `pnpm pr:create … --draft` opens a draft, here against a stub `gh`.
import { afterEach, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { removeFixtures } from '../support/github-route-fixture.ts';
import {
  branch,
  CREATE,
  ghCalls,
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
const posted = z.record(z.string(), z.unknown());
const DRAFT = { title: 'feat: the title', body: 'The body.\n\nSecond paragraph.\n', base: 'main', draft: true };

function writes(fixture: ScriptFixture) {
  return ghCalls(fixture)
    .filter((call) => call.method !== 'GET')
    .map((call) => ({ to: `${call.method} ${call.endpoint}`, body: posted.parse(JSON.parse(call.input ?? 'null')) }));
}

describe('pr:create --draft', () => {
  test('github-route/AC-23: without <branch> posts the checked-out branch as a draft and prints the PR line', () => {
    const fixture = scriptFixture();
    expect(runCreate(fixture, [...FILES, '--draft'])).toStrictEqual(OPENED);
    expect(writes(fixture)).toStrictEqual([{ to: CREATE, body: { ...DRAFT, head: 'feat/x' } }]);
  });

  test('github-route/AC-23: with <branch> posts that branch as a draft and prints the PR line', () => {
    const fixture = scriptFixture();
    branch(fixture, 'feat/other');
    fixture.routes[`${REF}feat/other`] = refRoute(fixture.head);
    expect(runCreate(fixture, [...FILES, 'feat/other', '--draft'])).toStrictEqual(OPENED);
    expect(writes(fixture)).toStrictEqual([{ to: CREATE, body: { ...DRAFT, head: 'feat/other' } }]);
  });

  test('github-route/AC-23: too many arguments give the usage line with [--draft] and no call', () => {
    const fixture = scriptFixture();
    expect(runCreate(fixture, [...FILES, 'feat/x', 'extra', '--draft'])).toStrictEqual({
      status: 1,
      stdout: '',
      stderr: 'pr:create: usage: pnpm pr:create <title-file> <body-file> [<branch>] [--draft]\n',
    });
    expect(ghCalls(fixture)).toStrictEqual([]);
  });
});
