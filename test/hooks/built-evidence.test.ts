import { describe, expect, test } from 'vitest';
import { checkedCommit } from '../../rails/hooks/lib/built-evidence.mjs';
import { parseCheckRun, parsePullRequest } from '../../scripts/kit/github-evidence.mjs';

// CHANGED (spec gebouwd-zonder-nummer, ADR 0095): `canRecordBuilt` and its cases are gone with `pnpm docs:status`;
// the types now come from the parsers that stay.
type CheckRun = ReturnType<typeof parseCheckRun>;
type PullRequest = ReturnType<typeof parsePullRequest>;

// Authoritative facts as input for pure validators; these tests do not replace a GitHub or application check.
const REPOSITORY = 'BramLambertJansen/template';
const BRANCH = 'feat/built-evidence';
const VALIDATED_SHA = 'a'.repeat(40);
const CURRENT_SHA = 'b'.repeat(40);
const REQUIRED = { names: ['gate:fast', 'gate:slow'], sha: VALIDATED_SHA };

function check(overrides: Partial<CheckRun> = {}): CheckRun {
  return {
    id: 101,
    name: 'gate:fast',
    headSha: VALIDATED_SHA,
    status: 'completed',
    conclusion: 'success',
    appId: 15368,
    ...overrides,
  };
}

function pullRequest(overrides: Partial<PullRequest> = {}): PullRequest {
  return {
    number: 123,
    repository: REPOSITORY,
    branch: BRANCH,
    headSha: CURRENT_SHA,
    state: 'open',
    merged: false,
    mergeSha: null,
    baseBranch: 'main',
    ...overrides,
  };
}

function evidence(): { checks: CheckRun[] } {
  return { checks: [check(), check({ id: 102, name: 'gate:slow' })] };
}

function rawPullRequest(overrides: Record<string, unknown> = {}) {
  return {
    number: 123,
    base: { ref: 'main', repo: { full_name: REPOSITORY } },
    head: { repo: { full_name: REPOSITORY }, ref: BRANCH, sha: CURRENT_SHA },
    state: 'open',
    merged: false,
    ...overrides,
  };
}

function rawCheckRun(overrides: Record<string, unknown> = {}) {
  return {
    id: 101,
    name: 'gate:fast',
    head_sha: VALIDATED_SHA,
    status: 'completed',
    conclusion: 'success',
    app: { id: 15368 },
    ...overrides,
  };
}

function withoutKey(value: object, key: string) {
  return Object.fromEntries(Object.entries(value).filter(([name]) => name !== key));
}

describe('checkedCommit: latest required GitHub Actions checks on exactly the validated SHA', () => {
  test('all required checks on the same validated commit give evidence', () => {
    expect(checkedCommit(evidence().checks, REQUIRED)).toBe(true);
  });

  test('an additional non-required check does not change the evidence', () => {
    const checks = [...evidence().checks, check({ id: 500, name: 'extra-check', conclusion: 'failure', appId: 1 })];

    expect(checkedCommit(checks, REQUIRED)).toBe(true);
  });

  test('the newest run on the right SHA can repair an older red run', () => {
    const checks = [check({ id: 99, conclusion: 'failure' }), ...evidence().checks];

    expect(checkedCommit(checks, REQUIRED)).toBe(true);
  });

  test.each([
    { name: 'newer failure', latest: { id: 200, conclusion: 'failure' } },
    { name: 'newer running run', latest: { id: 200, status: 'in_progress', conclusion: null } },
    { name: 'newer queued run', latest: { id: 200, status: 'queued', conclusion: null } },
    { name: 'newer cancelled run', latest: { id: 200, conclusion: 'cancelled' } },
  ])('$name withdraws earlier green evidence, regardless of list order', ({ latest }) => {
    const newest = check(latest);
    const older = evidence().checks;

    expect(checkedCommit([...older, newest], REQUIRED)).toBe(false);
    expect(checkedCommit([newest, ...older], REQUIRED)).toBe(false);
  });

  test.each([
    { name: 'empty check list', checks: [] },
    { name: 'slow is missing', checks: [check()] },
    { name: 'only a similar name', checks: [check({ name: 'gate:fast-extra' }), check({ name: 'gate:slow' })] },
    {
      name: 'checks of the current status commit',
      checks: evidence().checks.map((item) => ({ ...item, headSha: CURRENT_SHA })),
    },
    { name: 'slow on another SHA', checks: [check(), check({ name: 'gate:slow', headSha: CURRENT_SHA })] },
    { name: 'fast not completed', checks: [check({ status: 'in_progress' }), check({ name: 'gate:slow' })] },
    { name: 'fast without a conclusion', checks: [check({ conclusion: null }), check({ name: 'gate:slow' })] },
    { name: 'fast skipped', checks: [check({ conclusion: 'skipped' }), check({ name: 'gate:slow' })] },
    { name: 'fast neutral', checks: [check({ conclusion: 'neutral' }), check({ name: 'gate:slow' })] },
    { name: 'forged app with the same name', checks: [check({ appId: 1 }), check({ name: 'gate:slow' })] },
  ])('$name yields no evidence', ({ checks }) => {
    expect(checkedCommit(checks, REQUIRED)).toBe(false);
  });

  test('a forged run with the same name is refused also beside a real green run', () => {
    const forged = check({ id: 50, appId: 1 });

    expect(checkedCommit([forged, ...evidence().checks], REQUIRED)).toBe(false);
    expect(checkedCommit([...evidence().checks, forged], REQUIRED)).toBe(false);
  });

  test('a later run on another commit does not replace the evidence of the chosen commit', () => {
    const otherCommit = check({ id: 500, headSha: CURRENT_SHA, conclusion: 'failure' });

    expect(checkedCommit([...evidence().checks, otherCommit], REQUIRED)).toBe(true);
  });

  test.each(['', 'a'.repeat(39), 'a'.repeat(41), 'g'.repeat(40)])(
    'invalid validated SHA %s gives no evidence',
    (sha) => {
      expect(checkedCommit(evidence().checks, { names: REQUIRED.names, sha })).toBe(false);
    },
  );

  test('an empty list of required checks cannot yield a green validation', () => {
    expect(checkedCommit(evidence().checks, { names: [], sha: VALIDATED_SHA })).toBe(false);
  });
});

describe('parsePullRequest: convert unknown GitHub JSON into required PR facts', () => {
  test('the real REST field structure yields the PR identity', () => {
    expect(parsePullRequest(rawPullRequest())).toStrictEqual(pullRequest());
  });

  // Changed by gebouwd-na-merge: a merged PR carries its `merge_commit_sha` as `mergeSha`.
  test('the merged flag stays an explicit boolean fact', () => {
    const raw = rawPullRequest({ state: 'closed', merged: true, merge_commit_sha: 'c'.repeat(40) });
    expect(parsePullRequest(raw)).toStrictEqual(
      pullRequest({ state: 'closed', merged: true, mergeSha: 'c'.repeat(40) }),
    );
  });

  test.each([null, [], {}, 123, 'PR'])('incomplete JSON %j is refused', (raw) => {
    expect(() => parsePullRequest(raw)).toThrow();
  });

  test.each(['number', 'base', 'head', 'state', 'merged'])('missing PR field %s is refused', (key) => {
    expect(() => parsePullRequest(withoutKey(rawPullRequest(), key))).toThrow();
  });

  test.each([
    { name: 'base.repo is missing', raw: rawPullRequest({ base: {} }) },
    { name: 'base.repo.full_name is missing', raw: rawPullRequest({ base: { ref: 'main', repo: {} } }) },
    { name: 'base.ref is missing', raw: rawPullRequest({ base: { repo: { full_name: REPOSITORY } } }) },
    { name: 'base.ref as a number', raw: rawPullRequest({ base: { ref: 1, repo: { full_name: REPOSITORY } } }) },
    { name: 'head.repo is missing', raw: rawPullRequest({ head: withoutKey(rawPullRequest().head, 'repo') }) },
    { name: 'head.repo.full_name is missing', raw: rawPullRequest({ head: { ...rawPullRequest().head, repo: {} } }) },
    { name: 'head.ref is missing', raw: rawPullRequest({ head: withoutKey(rawPullRequest().head, 'ref') }) },
    { name: 'head.sha is missing', raw: rawPullRequest({ head: withoutKey(rawPullRequest().head, 'sha') }) },
    { name: 'PR number as text', raw: rawPullRequest({ number: '123' }) },
    { name: 'PR number zero', raw: rawPullRequest({ number: 0 }) },
    { name: 'negative PR number', raw: rawPullRequest({ number: -1 }) },
    { name: 'fractional PR number', raw: rawPullRequest({ number: 1.5 }) },
    { name: 'state as a number', raw: rawPullRequest({ state: 1 }) },
    { name: 'branch as a number', raw: rawPullRequest({ head: { ...rawPullRequest().head, ref: 1 } }) },
    { name: 'SHA as a number', raw: rawPullRequest({ head: { ...rawPullRequest().head, sha: 1 } }) },
    { name: 'merged as text', raw: rawPullRequest({ merged: 'true' }) },
    { name: 'merged as null', raw: rawPullRequest({ merged: null }) },
  ])('$name is refused', ({ raw }) => {
    expect(() => parsePullRequest(raw)).toThrow();
  });

  test('a fork head cannot yield evidence for the base repository', () => {
    const raw = rawPullRequest({ head: { ...rawPullRequest().head, repo: { full_name: 'other/template' } } });

    expect(() => parsePullRequest(raw)).toThrow();
  });
});

describe('parseCheckRun: convert unknown GitHub JSON into required check facts', () => {
  test('the real REST field structure keeps SHA, app identity and run id', () => {
    expect(parseCheckRun(rawCheckRun())).toStrictEqual(check());
  });

  test('a check still running with a null conclusion can be read, but is no green evidence', () => {
    const running = parseCheckRun(rawCheckRun({ status: 'in_progress', conclusion: null }));

    expect(running).toStrictEqual(check({ status: 'in_progress', conclusion: null }));
    expect(checkedCommit([running, check({ name: 'gate:slow' })], REQUIRED)).toBe(false);
  });

  test.each([null, [], {}, 123, 'check'])('incomplete JSON %j is refused', (raw) => {
    expect(() => parseCheckRun(raw)).toThrow();
  });

  test.each(['id', 'name', 'head_sha', 'status', 'conclusion', 'app'])('missing check field %s is refused', (key) => {
    expect(() => parseCheckRun(withoutKey(rawCheckRun(), key))).toThrow();
  });

  test.each([
    { name: 'app.id is missing', raw: rawCheckRun({ app: {} }) },
    { name: 'app is missing as an object', raw: rawCheckRun({ app: null }) },
    { name: 'app.id as text', raw: rawCheckRun({ app: { id: '15368' } }) },
    { name: 'app.id zero', raw: rawCheckRun({ app: { id: 0 } }) },
    { name: 'id as text', raw: rawCheckRun({ id: '101' }) },
    { name: 'id zero', raw: rawCheckRun({ id: 0 }) },
    { name: 'negative id', raw: rawCheckRun({ id: -1 }) },
    { name: 'fractional id', raw: rawCheckRun({ id: 1.5 }) },
    { name: 'name as a number', raw: rawCheckRun({ name: 1 }) },
    { name: 'SHA as a number', raw: rawCheckRun({ head_sha: 1 }) },
    { name: 'status as a number', raw: rawCheckRun({ status: 1 }) },
    { name: 'conclusion as a boolean', raw: rawCheckRun({ conclusion: true }) },
  ])('$name is refused', ({ raw }) => {
    expect(() => parseCheckRun(raw)).toThrow();
  });

  test('another app identity is kept and refused by the evidence validator', () => {
    const forged = parseCheckRun(rawCheckRun({ app: { id: 1 } }));

    expect(forged.appId).toBe(1);
    expect(checkedCommit([forged, check({ name: 'gate:slow' })], REQUIRED)).toBe(false);
  });
});
