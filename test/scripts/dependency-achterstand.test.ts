import { describe, expect, test } from 'vitest';
import { judge, runCheck, readIssue, readPr, report } from '../../scripts/kit/dependency-achterstand.mjs';

// Spec dependency-achterstand: the assessment is pure over PRs, issues and `nu`; the API layer gets a fake fetch.
const REPO = 'owner/template';
const NOW = Date.parse('2026-11-24T06:23:00Z');
const DAY = 86_400_000;

function pr(number: number, days: number, options: { labels?: string[]; branch?: string; repo?: string } = {}) {
  return {
    number: number,
    title: `update ${String(number)}`,
    created_at: new Date(NOW - days * DAY).toISOString(),
    head: {
      ref: options.branch ?? `renovate/package-${String(number)}`,
      sha: `sha${String(number)}`,
      repo: { full_name: options.repo ?? REPO },
    },
    labels: (options.labels ?? ['dependencies']).map((name) => ({ name })),
  };
}

function issue(number: number, title: string, { body = '', login = 'renovate[bot]' } = {}) {
  return { number: number, title, body, user: { login } };
}

function verdict(prs: unknown[], issues: unknown[] = []) {
  return judge({ prs: prs.map(readPr), issues: issues.map(readIssue), repo: REPO, now: NOW });
}

describe('dependency-achterstand: limits per kind', () => {
  test('dependency-achterstand/AC-1: non-major reported after 15 days, not at 14, exit code 1', () => {
    const out = verdict([pr(1, 15), pr(2, 14)]);
    expect(out.findings).toStrictEqual(['#1 update 1: 15 days open, limit 14 (non-major)']);
    const r = report(out);
    expect(r.code).toBe(1);
    expect(r.text).toContain(
      'Backlog in dependency updates: 1 finding(s). Merge, repair or close the PR with a reason.',
    );
  });

  test('dependency-achterstand/AC-1: part of a day does not count (floor)', () => {
    const almost = { ...pr(3, 0), created_at: new Date(NOW - 14 * DAY - DAY / 2).toISOString() };
    expect(verdict([almost]).findings).toStrictEqual([]);
  });

  test('dependency-achterstand/AC-2: security after 8 days, also with label major', () => {
    const out = verdict([pr(4, 8, { labels: ['security'] }), pr(5, 8, { labels: ['security', 'major'] })]);
    expect(out.findings).toStrictEqual([
      '#4 update 4: 8 days open, limit 7 (security)',
      '#5 update 5: 8 days open, limit 7 (security)',
    ]);
  });

  test('dependency-achterstand/AC-3: major reported after 61 days, not at 60', () => {
    const out = verdict([pr(6, 61, { labels: ['major'] }), pr(7, 60, { labels: ['major'] })]);
    expect(out.findings).toStrictEqual(['#6 update 6: 61 days open, limit 60 (major)']);
  });
});

describe('dependency-achterstand: Renovate errors', () => {
  test('dependency-achterstand/AC-4: Action Required from renovate[bot] counts, from someone else not', () => {
    const out = verdict(
      [],
      [
        issue(10, 'Action Required: Fix Renovate Configuration'),
        issue(11, 'Action Required: fake', { login: 'someone' }),
      ],
    );
    expect(out.findings).toStrictEqual(['Renovate meldt een fout: Action Required: Fix Renovate Configuration (#10)']);
    expect(report(out).code).toBe(1);
  });

  test('dependency-achterstand/AC-5: reported dashboard headings with their list lines; waiting states do not count', () => {
    const body = [
      '## Repository Problems',
      '',
      ' - WARN: Package lookup failures',
      '## Rate-Limited',
      ' - [ ] <!-- unlimit-branch=renovate/a -->update a',
      ' - [ ] <!-- unlimit-branch=renovate/b -->update b',
      '## pending approval',
      ' - [ ] <!-- approve-branch=renovate/c -->update c',
      '## Errored',
      ' - [ ] <!-- retry-branch=renovate/d -->update d',
      '## Awaiting Schedule',
      ' - [ ] waiting for Monday',
      '## Open',
      ' - [ ] open PR',
      '## PR Edited (Blocked)',
      ' - [ ] edited',
    ].join('\n');
    const out = verdict(
      [],
      [issue(710, 'Dependency Dashboard', { body }), issue(711, 'Dependency Dashboard', { body, login: 'x' })],
    );
    expect(out.findings).toStrictEqual([
      'Dependency Dashboard (#710): section Repository Problems (1 line(s))',
      'Dependency Dashboard (#710): section Rate-Limited (2 line(s))',
      'Dependency Dashboard (#710): section pending approval (1 line(s))',
      'Dependency Dashboard (#710): section Errored (1 line(s))',
    ]);
  });

  test('dependency-achterstand/AC-6: within the limit, other branches and forks: green with count', () => {
    const out = verdict(
      [
        pr(20, 3),
        pr(21, 59, { labels: ['major'] }),
        pr(22, 400, { branch: 'feat/something' }),
        pr(23, 400, { repo: 'other/fork' }),
      ],
      [issue(710, 'Dependency Dashboard', { body: '## Open\n - [ ] x' })],
    );
    expect(report(out)).toStrictEqual({
      code: 0,
      text: 'No backlog: 2 open update PR(s), all within the limit.',
    });
  });
});

type Answer = { status: number; body: string } | Error;

/** Fake fetch: per path prefix one response or a list of responses per call; logs every call. */
function fakeFetch(answers: Record<string, Answer | Answer[]>) {
  const log: { url: string; method: string }[] = [];
  const counters: Record<string, number> = {};
  const fetch: typeof globalThis.fetch = (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    log.push({ url, method: init?.method ?? 'GET' });
    const key = Object.keys(answers).find((k) => url.includes(k)) ?? '';
    const value = answers[key] ?? { status: 404, body: '{}' };
    const n = counters[key] ?? 0;
    counters[key] = n + 1;
    const answer = Array.isArray(value) ? (value[n] ?? { status: 200, body: '[]' }) : value;
    if (answer instanceof Error) return Promise.reject(answer);
    return Promise.resolve(new Response(answer.body, { status: answer.status }));
  };
  return { fetch, log };
}

const ENV = { GITHUB_TOKEN: 't', GITHUB_REPOSITORY: REPO };
const EMPTY = { status: 200, body: '[]' };

describe('dependency-achterstand: API layer', () => {
  test('dependency-achterstand/AC-6: draai reads PRs and issues (PRs from the issue list skipped) and is green', async () => {
    const { fetch, log } = fakeFetch({
      '/pulls?': { status: 200, body: JSON.stringify([pr(1, 2)]) },
      '/issues?': { status: 200, body: JSON.stringify([{ ...issue(2, 'Action Required: x'), pull_request: {} }]) },
      // CHANGED (spec dependency-achterstand AC-9): per update PR the check now also reads the check runs on the head.
      '/check-runs?': { status: 200, body: '{"total_count":0,"check_runs":[]}' },
    });
    const out = await runCheck({ env: ENV, fetch, now: NOW });
    expect(out).toStrictEqual({ code: 0, text: 'No backlog: 1 open update PR(s), all within the limit.' });
    expect(log.map((r) => r.url)).toStrictEqual([
      `https://api.github.com/repos/${REPO}/pulls?state=open&per_page=100&page=1`,
      `https://api.github.com/repos/${REPO}/issues?state=open&per_page=100&page=1`,
      `https://api.github.com/repos/${REPO}/commits/sha1/check-runs?per_page=100&page=1`,
    ]);
  });

  test('dependency-achterstand/AC-7: HTTP error becomes exit code 2', async () => {
    const { fetch } = fakeFetch({ '/pulls?': { status: 502, body: '' } });
    expect(await runCheck({ env: ENV, fetch, now: NOW })).toStrictEqual({
      code: 2,
      text: `GitHub-API: repos/${REPO}/pulls?state=open&per_page=100&page=1: HTTP 502`,
    });
  });

  test('dependency-achterstand/AC-7: fetch that throws becomes exit code 2', async () => {
    const { fetch } = fakeFetch({ '/pulls?': new Error('network gone') });
    const out = await runCheck({ env: ENV, fetch, now: NOW });
    expect(out.code).toBe(2);
    expect(out.text).toMatch(/^GitHub-API: .*: network gone$/);
  });

  test.each([
    ['no JSON', 'not json'],
    ['no list', '{"message":"x"}'],
  ])('dependency-achterstand/AC-7: %s becomes exit code 2', async (_name, body) => {
    const { fetch } = fakeFetch({ '/pulls?': EMPTY, '/issues?': { status: 200, body } });
    const out = await runCheck({ env: ENV, fetch, now: NOW });
    expect(out.code).toBe(2);
    expect(out.text).toMatch(/^GitHub-API: repos\/owner\/template\/issues\?/);
  });

  test.each(['GITHUB_TOKEN', 'GITHUB_REPOSITORY'])(
    'dependency-achterstand/AC-7: %s missing becomes exit code 2 without a call',
    async (name) => {
      const { fetch, log } = fakeFetch({});
      expect(await runCheck({ env: { ...ENV, [name]: '' }, fetch, now: NOW })).toStrictEqual({
        code: 2,
        text: `${name} is missing`,
      });
      const without = Object.fromEntries(Object.entries(ENV).filter(([k]) => k !== name));
      expect(await runCheck({ env: without, fetch, now: NOW })).toStrictEqual({ code: 2, text: `${name} is missing` });
      expect(log).toStrictEqual([]);
    },
  );

  test('dependency-achterstand/AC-7: ten full pages becomes exit code 2; nine full and a short one not', async () => {
    const fullPath = {
      status: 200,
      body: JSON.stringify(Array.from({ length: 100 }, (_x, i) => pr(i, 1, { branch: 'x' }))),
    };
    const ten = fakeFetch({ '/pulls?': Array.from({ length: 10 }, () => fullPath), '/issues?': EMPTY });
    expect(await runCheck({ env: ENV, fetch: ten.fetch, now: NOW })).toStrictEqual({
      code: 2,
      text: `GitHub-API: repos/${REPO}/pulls?state=open: more than 10 pages`,
    });
    const nine = fakeFetch({ '/pulls?': [...Array.from({ length: 9 }, () => fullPath), EMPTY], '/issues?': EMPTY });
    expect((await runCheck({ env: ENV, fetch: nine.fetch, now: NOW })).code).toBe(0);
    expect(nine.log).toHaveLength(11);
  });

  test('dependency-achterstand/AC-8: every call is GET', async () => {
    const { fetch, log } = fakeFetch({ '/pulls?': EMPTY, '/issues?': EMPTY });
    await runCheck({ env: ENV, fetch, now: NOW });
    expect(log.every((r) => r.method === 'GET')).toBe(true);
  });
});

function run(name: string, conclusion: string | null, status = 'completed') {
  return { name, status, conclusion };
}

function checkRuns(...runs: unknown[]) {
  return { status: 200, body: JSON.stringify({ total_count: runs.length, check_runs: runs }) };
}

describe('dependency-achterstand: red CI on an update PR', () => {
  test.each(['failure', 'timed_out', 'cancelled', 'action_required'])(
    'dependency-achterstand/AC-9: conclusion %s within the limit becomes CI red, exit code 1',
    async (conclusion) => {
      const { fetch } = fakeFetch({
        '/pulls?': { status: 200, body: JSON.stringify([pr(1, 2)]) },
        '/issues?': EMPTY,
        '/commits/sha1/check-runs?': checkRuns(run('lint', 'success'), run('test', conclusion)),
      });
      expect(await runCheck({ env: ENV, fetch, now: NOW })).toStrictEqual({
        code: 1,
        text: [
          '#1 update 1: CI rood (test)',
          'Backlog in dependency updates: 1 finding(s). Merge, repair or close the PR with a reason.',
        ].join('\n'),
      });
    },
  );

  test('dependency-achterstand/AC-9: too old and red gives two lines with the alphabetically first red check', async () => {
    const { fetch } = fakeFetch({
      '/pulls?': { status: 200, body: JSON.stringify([pr(1, 15)]) },
      '/issues?': EMPTY,
      '/commits/sha1/check-runs?': checkRuns(
        run('zod-test', 'failure'),
        run('gate:fast', 'cancelled'),
        run('build', 'success'),
      ),
    });
    const out = await runCheck({ env: ENV, fetch, now: NOW });
    expect(out.code).toBe(1);
    expect(out.text.split('\n').slice(0, 2)).toStrictEqual([
      '#1 update 1: 15 days open, limit 14 (non-major)',
      '#1 update 1: CI rood (gate:fast)',
    ]);
  });

  test('dependency-achterstand/AC-9: passed, skipped, neutral and running checks give no CI notice', async () => {
    const { fetch } = fakeFetch({
      '/pulls?': { status: 200, body: JSON.stringify([pr(1, 2)]) },
      '/issues?': EMPTY,
      '/commits/sha1/check-runs?': checkRuns(
        run('a', 'success'),
        run('b', 'skipped'),
        run('c', 'neutral'),
        run('d', null, 'in_progress'),
        run('e', null, 'queued'),
      ),
    });
    expect(await runCheck({ env: ENV, fetch, now: NOW })).toStrictEqual({
      code: 0,
      text: 'No backlog: 1 open update PR(s), all within the limit.',
    });
  });

  test('dependency-achterstand/AC-9: only update PRs get a check-runs call, no fork or other branch', async () => {
    const { fetch, log } = fakeFetch({
      '/pulls?': {
        status: 200,
        body: JSON.stringify([pr(1, 2), pr(2, 2, { branch: 'feat/x' }), pr(3, 2, { repo: 'other/fork' })]),
      },
      '/issues?': EMPTY,
      '/check-runs?': checkRuns(run('test', 'failure')),
    });
    const out = await runCheck({ env: ENV, fetch, now: NOW });
    expect(out.text.split('\n')[0]).toBe('#1 update 1: CI rood (test)');
    expect(log.filter((r) => r.url.includes('/check-runs?')).map((r) => r.url)).toStrictEqual([
      `https://api.github.com/repos/${REPO}/commits/sha1/check-runs?per_page=100&page=1`,
    ]);
  });

  test('dependency-achterstand/AC-9: the pure assessment reports red next to age', () => {
    const out = judge({
      prs: [pr(6, 61, { labels: ['major'] })].map(readPr),
      issues: [],
      repo: REPO,
      now: NOW,
      checks: { 6: [{ name: 'osv', conclusion: 'failure' }] },
    });
    expect(out.findings).toStrictEqual(['#6 update 6: 61 days open, limit 60 (major)', '#6 update 6: CI rood (osv)']);
  });

  test.each([
    ['a non-2xx response', { status: 502, body: '' }, ': HTTP 502'],
    ['no check_runs list', { status: 200, body: '{"total_count":0}' }, ': response is not a list'],
  ])('dependency-achterstand/AC-9: %s on the check runs becomes exit code 2', async (_name, answer, tail) => {
    const { fetch } = fakeFetch({
      '/pulls?': { status: 200, body: JSON.stringify([pr(1, 2)]) },
      '/issues?': EMPTY,
      '/check-runs?': answer,
    });
    expect(await runCheck({ env: ENV, fetch, now: NOW })).toStrictEqual({
      code: 2,
      text: `GitHub-API: repos/${REPO}/commits/sha1/check-runs?per_page=100&page=1${tail}`,
    });
  });

  test('dependency-achterstand/AC-9: ten full pages of check runs becomes exit code 2', async () => {
    const fullPath = checkRuns(...Array.from({ length: 100 }, (_x, i) => run(`c${String(i)}`, 'success')));
    const { fetch } = fakeFetch({
      '/pulls?': { status: 200, body: JSON.stringify([pr(1, 2)]) },
      '/issues?': EMPTY,
      '/check-runs?': Array.from({ length: 10 }, () => fullPath),
    });
    expect(await runCheck({ env: ENV, fetch, now: NOW })).toStrictEqual({
      code: 2,
      text: `GitHub-API: repos/${REPO}/commits/sha1/check-runs: more than 10 pages`,
    });
  });
});
