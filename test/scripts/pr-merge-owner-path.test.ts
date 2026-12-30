import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { judgeMerge, landReasons } from '../../scripts/kit/pr-merge.mjs';
import { fresh } from '../rails/path-table-kit.ts';

// Spec agent-samenvoegen/AC-18: the owner lands a PR with an owner path or a changed spec status line, whatever else holds.
// Fake API like test/scripts/pr-merge-path-table.test.ts.
const REPO = 'BramLambertJansen/template';
const HEAD = 'a'.repeat(40);
const MAIN = 'b'.repeat(40);
const ACTIONS = 15368;
const REQUIRED = ['gate:fast', 'check-core'];
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64');

type World = Record<string, unknown>;

const check = (name: string, sha: string, conclusion = 'success') => ({
  id: 1,
  name,
  head_sha: sha,
  status: 'completed',
  conclusion,
  app: { id: ACTIONS },
});

function world(file: string): World {
  return {
    [`repos/${REPO}/branches/main`]: { commit: { sha: MAIN } },
    [`repos/${REPO}/contents/.claude/gates.json?ref=${MAIN}`]: { content: b64(fresh()) },
    [`repos/${REPO}/contents/.claude/decisions.json?ref=${MAIN}`]: { content: b64({ requiredChecks: REQUIRED }) },
    [`repos/${REPO}/pulls/7`]: {
      state: 'open',
      draft: false,
      base: { ref: 'main' },
      head: { sha: HEAD, repo: { full_name: REPO } },
    },
    [`repos/${REPO}/contents/.claude/gates.app.json?ref=${MAIN}`]: new Error('gh: Not Found (HTTP 404)'),
    [`repos/${REPO}/pulls/7/files`]: [{ filename: file, status: 'modified' }],
    [`repos/${REPO}/commits/${HEAD}/check-runs`]: { check_runs: REQUIRED.map((n) => check(n, HEAD)) },
    [`repos/${REPO}/commits/${MAIN}/check-runs?filter=all`]: { check_runs: [check('gate:fast', MAIN)] },
  };
}

function api(w: World) {
  return (endpoint: string) => {
    const key = endpoint.replace(/[?&]per_page=100&page=\d+$/, '');
    if (!(key in w)) throw new Error(`unknown endpoint ${key}`);
    const answer = w[key];
    if (answer instanceof Error) throw answer;
    return answer;
  };
}

const judge = (w: World, head = HEAD) => judgeMerge(api(w), { repo: REPO, number: 7, head });
const OWNER_PATH = '.claude/settings.json';
const SPEC = 'docs/template/specs/x.md';
const PATCH_STATUS = '@@ -1,4 +1,4 @@\n ---\n-status: voorstel\n+status: goedgekeurd # #796\n namespace: x';
const pathReason = (paths: string) => `touches a protected path (${paths}): the owner lands it`;
const SPEC_REASON = `changes the status line of a spec (${SPEC}): the owner lands it`;

function withFiles(files: Record<string, unknown>[]): World {
  const w = world(OWNER_PATH);
  w[`repos/${REPO}/pulls/7/files`] = files;
  return w;
}

describe('agent-samenvoegen/AC-18: an owner path is refused, whatever the date', () => {
  test('a spec status line change is refused, next to its owner path', () => {
    const w = withFiles([{ filename: SPEC, status: 'modified', changes: 2, patch: PATCH_STATUS }]);
    // the spec path is also an owner path in the table
    expect(judge(w)).toEqual({ reasons: [pathReason(SPEC), SPEC_REASON] });
  });

  test('a PR with both reasons names both files, then the status line', () => {
    const w = withFiles([
      { filename: OWNER_PATH, status: 'modified' },
      { filename: SPEC, status: 'modified', changes: 2, patch: PATCH_STATUS },
    ]);
    expect(judge(w)).toEqual({ reasons: [pathReason(`${OWNER_PATH}, ${SPEC}`), SPEC_REASON] });
  });

  test('a PR without protected paths gives no reason and no notice', () => {
    expect(judge(world('src/web/x.tsx'))).toEqual({ reasons: [] });
  });

  test('an owner path is refused', () => {
    expect(judge(world(OWNER_PATH))).toEqual({ reasons: [pathReason(OWNER_PATH)] });
  });
});

describe('agent-samenvoegen/AC-18: an owner path next to another refusal', () => {
  test('red required check on the head', () => {
    const w = world(OWNER_PATH);
    w[`repos/${REPO}/commits/${HEAD}/check-runs`] = {
      check_runs: [check('gate:fast', HEAD, 'failure'), check('check-core', HEAD)],
    };
    expect(judge(w)).toEqual({ reasons: [pathReason(OWNER_PATH), expect.stringMatching(/gate:fast/)] });
  });

  test('draft PR', () => {
    const w = world(OWNER_PATH);
    w[`repos/${REPO}/pulls/7`] = {
      state: 'open',
      draft: true,
      base: { ref: 'main' },
      head: { sha: HEAD, repo: { full_name: REPO } },
    };
    expect(judge(w)).toEqual({ reasons: [expect.stringMatching(/the PR is a draft/), pathReason(OWNER_PATH)] });
  });

  test('stale head', () => {
    const w = world(OWNER_PATH);
    const other = 'c'.repeat(40);
    w[`repos/${REPO}/commits/${other}/check-runs`] = { check_runs: REQUIRED.map((n) => check(n, other)) };
    expect(judge(w, other)).toEqual({
      reasons: [expect.stringMatching(/is not the local HEAD/), pathReason(OWNER_PATH)],
    });
  });

  test('fork', () => {
    const w = world(OWNER_PATH);
    w[`repos/${REPO}/pulls/7`] = {
      state: 'open',
      draft: false,
      base: { ref: 'main' },
      head: { sha: HEAD, repo: { full_name: 'someone/fork' } },
    };
    expect(judge(w)).toEqual({ reasons: [expect.stringMatching(/\(fork\)/), pathReason(OWNER_PATH)] });
  });

  test('red main', () => {
    const w = world(OWNER_PATH);
    w[`repos/${REPO}/commits/${MAIN}/check-runs?filter=all`] = { check_runs: [check('gate:fast', MAIN, 'failure')] };
    expect(judge(w)).toEqual({ reasons: [pathReason(OWNER_PATH), expect.stringMatching(/main is not green/)] });
  });

  test('mode on main is not niet-kritiek', () => {
    const w = world(OWNER_PATH);
    w[`repos/${REPO}/contents/.claude/gates.json?ref=${MAIN}`] = { content: b64({ ...fresh(), merge: 'eigenaar' }) };
    expect(judge(w)).toEqual({ reasons: ['the mode on main is not "niet-kritiek": the owner lands it'] });
  });

  test('an unreadable file list still refuses', () => {
    const w = world(OWNER_PATH);
    w[`repos/${REPO}/pulls/7/files`] = new Error('boom');
    expect(judge(w)).toEqual({
      reasons: ['the files of the PR or the path table on main cannot be read: the owner lands it'],
    });
  });
});

// The table "What refuses and what lands" of the spec, on `landReasons` with the path table of this repository: the
// fixture `nieuw()` protects fewer paths.
const readJson = (file: string): unknown =>
  JSON.parse(readFileSync(path.join(import.meta.dirname, '../..', file), 'utf8'));
const GATES = readJson('.claude/gates.json');
const FLOOR = readJson('.kit/floor.json');
/** The same table without `maintenance`: an app. */
const APP_GATES =
  typeof GATES === 'object' && GATES !== null
    ? Object.fromEntries(Object.entries(GATES).filter(([key]) => key !== 'maintenance'))
    : {};

const PACKAGE = [`feat-x-${HEAD.slice(0, 7)}.md`];
const statusReason = (file: string) => `changes the status line of a spec (${file}): the owner lands it`;
const floorReason = (file: string) => `touches a floor file (${file}): the owner lands it`;
const testReason = (file: string) => `deletes a test (${file}): the owner lands it`;
const settingsReason = (file: string) => `changes settings, hooks or workflows (${file}): the owner lands it`;
const PATCH_TEXT = '@@ -10,3 +10,3 @@\n context\n-old words\n+new words\n context';

const modified = (filename: string) => ({ filename, status: 'modified' });

function land(file: Record<string, unknown>, gates: unknown = GATES) {
  const w = world(OWNER_PATH);
  w[`repos/${REPO}/contents/.claude/gates.json?ref=${MAIN}`] = { content: b64(gates) };
  w[`repos/${REPO}/contents/.kit/floor.json?ref=${MAIN}`] = { content: b64(FLOOR) };
  w[`repos/${REPO}/pulls/7/files`] = [file];
  return landReasons(api(w), { repo: REPO, number: 7, head: HEAD, branch: 'feat/x', packages: PACKAGE });
}

describe('agent-samenvoegen/AC-18: what refuses and what lands, on landReasons', () => {
  test.each([
    'AGENTS.md',
    'docs/framework.md',
    'docs/operations/agent-walkthrough.md',
    'src/core/api/auth/x.ts',
    'db/init/x.sql',
    'db/migrations/1_x.sql',
    'package.json',
    'mise.toml',
    'compose.yaml',
    'scripts/x.mjs',
    'src/x.test.ts',
    'docs/template/adr/x.md',
  ])('%s gives only the path reason', (file) => {
    expect(land(modified(file))).toStrictEqual({ reasons: [pathReason(file)] });
  });

  test('a spec without a changed status line gives only the path reason', () => {
    const file = { filename: SPEC, status: 'modified', changes: 2, patch: PATCH_TEXT };
    expect(land(file)).toStrictEqual({ reasons: [pathReason(SPEC)] });
  });

  test('a spec with a changed status line gives path and status', () => {
    const file = { filename: SPEC, status: 'modified', changes: 2, patch: PATCH_STATUS };
    expect(land(file)).toStrictEqual({ reasons: [pathReason(SPEC), statusReason(SPEC)] });
  });

  test('in an app a changed spec status line gives only the status reason', () => {
    const spec = 'docs/specs/x.md';
    const file = { filename: spec, status: 'modified', changes: 2, patch: PATCH_STATUS };
    expect(land(file, APP_GATES)).toStrictEqual({ reasons: [statusReason(spec)] });
  });

  test('a floor file gives path and floor', () => {
    const file = 'scripts/kit/floor.mjs';
    expect(land(modified(file))).toStrictEqual({ reasons: [pathReason(file), floorReason(file)] });
  });

  test('a deleted test gives path and test', () => {
    const file = 'src/web/x.test.ts';
    expect(land({ filename: file, status: 'removed' })).toStrictEqual({
      reasons: [pathReason(file), testReason(file)],
    });
  });

  test.each(['.claude/settings.json', '.github/x', 'rails/hooks/a.mjs', 'lefthook.yml'])(
    '%s gives path and settings',
    (file) => {
      expect(land(modified(file))).toStrictEqual({ reasons: [pathReason(file), settingsReason(file)] });
    },
  );

  test.each(['src/web/x.tsx', 'docs/plans/a.md'])('%s lands, without a notice', (file) => {
    expect(land(modified(file))).toStrictEqual({ reasons: [] });
  });
});
