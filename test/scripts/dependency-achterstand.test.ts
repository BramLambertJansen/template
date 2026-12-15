import { describe, expect, test } from 'vitest';
import { beoordeel, draai, leesIssue, leesPr, rapport } from '../../scripts/kit/dependency-achterstand.mjs';

// Spec dependency-achterstand: the assessment is pure over PRs, issues and `nu`; the API layer gets a fake fetch.
const REPO = 'owner/template';
const NU = Date.parse('2026-11-24T06:23:00Z');
const DAG = 86_400_000;

function pr(nummer: number, dagen: number, opties: { labels?: string[]; branch?: string; repo?: string } = {}) {
  return {
    number: nummer,
    title: `update ${String(nummer)}`,
    created_at: new Date(NU - dagen * DAG).toISOString(),
    head: {
      ref: opties.branch ?? `renovate/package-${String(nummer)}`,
      sha: `sha${String(nummer)}`,
      repo: { full_name: opties.repo ?? REPO },
    },
    labels: (opties.labels ?? ['dependencies']).map((name) => ({ name })),
  };
}

function issue(nummer: number, title: string, { body = '', login = 'renovate[bot]' } = {}) {
  return { number: nummer, title, body, user: { login } };
}

function oordeel(prs: unknown[], issues: unknown[] = []) {
  return beoordeel({ prs: prs.map(leesPr), issues: issues.map(leesIssue), repo: REPO, nu: NU });
}

describe('dependency-achterstand: limits per kind', () => {
  test('dependency-achterstand/AC-1: non-major reported after 15 days, not at 14, exit code 1', () => {
    const uit = oordeel([pr(1, 15), pr(2, 14)]);
    expect(uit.bevindingen).toStrictEqual(['#1 update 1: 15 days open, limit 14 (non-major)']);
    const r = rapport(uit);
    expect(r.code).toBe(1);
    expect(r.tekst).toContain(
      'Backlog in dependency updates: 1 finding(s). Merge, repair or close the PR with a reason.',
    );
  });

  test('dependency-achterstand/AC-1: part of a day does not count (floor)', () => {
    const bijna = { ...pr(3, 0), created_at: new Date(NU - 14 * DAG - DAG / 2).toISOString() };
    expect(oordeel([bijna]).bevindingen).toStrictEqual([]);
  });

  test('dependency-achterstand/AC-2: security after 8 days, also with label major', () => {
    const uit = oordeel([pr(4, 8, { labels: ['security'] }), pr(5, 8, { labels: ['security', 'major'] })]);
    expect(uit.bevindingen).toStrictEqual([
      '#4 update 4: 8 days open, limit 7 (security)',
      '#5 update 5: 8 days open, limit 7 (security)',
    ]);
  });

  test('dependency-achterstand/AC-3: major reported after 61 days, not at 60', () => {
    const uit = oordeel([pr(6, 61, { labels: ['major'] }), pr(7, 60, { labels: ['major'] })]);
    expect(uit.bevindingen).toStrictEqual(['#6 update 6: 61 days open, limit 60 (major)']);
  });
});

describe('dependency-achterstand: Renovate errors', () => {
  test('dependency-achterstand/AC-4: Action Required from renovate[bot] counts, from someone else not', () => {
    const uit = oordeel(
      [],
      [
        issue(10, 'Action Required: Fix Renovate Configuration'),
        issue(11, 'Action Required: fake', { login: 'someone' }),
      ],
    );
    expect(uit.bevindingen).toStrictEqual([
      'Renovate meldt een fout: Action Required: Fix Renovate Configuration (#10)',
    ]);
    expect(rapport(uit).code).toBe(1);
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
    const uit = oordeel(
      [],
      [issue(710, 'Dependency Dashboard', { body }), issue(711, 'Dependency Dashboard', { body, login: 'x' })],
    );
    expect(uit.bevindingen).toStrictEqual([
      'Dependency Dashboard (#710): section Repository Problems (1 line(s))',
      'Dependency Dashboard (#710): section Rate-Limited (2 line(s))',
      'Dependency Dashboard (#710): section pending approval (1 line(s))',
      'Dependency Dashboard (#710): section Errored (1 line(s))',
    ]);
  });

  test('dependency-achterstand/AC-6: within the limit, other branches and forks: green with count', () => {
    const uit = oordeel(
      [
        pr(20, 3),
        pr(21, 59, { labels: ['major'] }),
        pr(22, 400, { branch: 'feat/something' }),
        pr(23, 400, { repo: 'other/fork' }),
      ],
      [issue(710, 'Dependency Dashboard', { body: '## Open\n - [ ] x' })],
    );
    expect(rapport(uit)).toStrictEqual({
      code: 0,
      tekst: 'No backlog: 2 open update PR(s), all within the limit.',
    });
  });
});

type Antwoord = { status: number; body: string } | Error;

/** Fake fetch: per path prefix one response or a list of responses per call; logs every call. */
function nepFetch(antwoorden: Record<string, Antwoord | Antwoord[]>) {
  const log: { url: string; method: string }[] = [];
  const tellers: Record<string, number> = {};
  const fetch: typeof globalThis.fetch = (invoer, init) => {
    const url = invoer instanceof Request ? invoer.url : String(invoer);
    log.push({ url, method: init?.method ?? 'GET' });
    const sleutel = Object.keys(antwoorden).find((k) => url.includes(k)) ?? '';
    const waarde = antwoorden[sleutel] ?? { status: 404, body: '{}' };
    const n = tellers[sleutel] ?? 0;
    tellers[sleutel] = n + 1;
    const antwoord = Array.isArray(waarde) ? (waarde[n] ?? { status: 200, body: '[]' }) : waarde;
    if (antwoord instanceof Error) return Promise.reject(antwoord);
    return Promise.resolve(new Response(antwoord.body, { status: antwoord.status }));
  };
  return { fetch, log };
}

const ENV = { GITHUB_TOKEN: 't', GITHUB_REPOSITORY: REPO };
const LEEG = { status: 200, body: '[]' };

describe('dependency-achterstand: API layer', () => {
  test('dependency-achterstand/AC-6: draai reads PRs and issues (PRs from the issue list skipped) and is green', async () => {
    const { fetch, log } = nepFetch({
      '/pulls?': { status: 200, body: JSON.stringify([pr(1, 2)]) },
      '/issues?': { status: 200, body: JSON.stringify([{ ...issue(2, 'Action Required: x'), pull_request: {} }]) },
      // CHANGED (spec dependency-achterstand AC-9): per update PR the check now also reads the check runs on the head.
      '/check-runs?': { status: 200, body: '{"total_count":0,"check_runs":[]}' },
    });
    const uit = await draai({ env: ENV, fetch, nu: NU });
    expect(uit).toStrictEqual({ code: 0, tekst: 'No backlog: 1 open update PR(s), all within the limit.' });
    expect(log.map((r) => r.url)).toStrictEqual([
      `https://api.github.com/repos/${REPO}/pulls?state=open&per_page=100&page=1`,
      `https://api.github.com/repos/${REPO}/issues?state=open&per_page=100&page=1`,
      `https://api.github.com/repos/${REPO}/commits/sha1/check-runs?per_page=100&page=1`,
    ]);
  });

  test('dependency-achterstand/AC-7: HTTP error becomes exit code 2', async () => {
    const { fetch } = nepFetch({ '/pulls?': { status: 502, body: '' } });
    expect(await draai({ env: ENV, fetch, nu: NU })).toStrictEqual({
      code: 2,
      tekst: `GitHub-API: repos/${REPO}/pulls?state=open&per_page=100&page=1: HTTP 502`,
    });
  });

  test('dependency-achterstand/AC-7: fetch that throws becomes exit code 2', async () => {
    const { fetch } = nepFetch({ '/pulls?': new Error('network gone') });
    const uit = await draai({ env: ENV, fetch, nu: NU });
    expect(uit.code).toBe(2);
    expect(uit.tekst).toMatch(/^GitHub-API: .*: network gone$/);
  });

  test.each([
    ['no JSON', 'not json'],
    ['no list', '{"message":"x"}'],
  ])('dependency-achterstand/AC-7: %s becomes exit code 2', async (_naam, body) => {
    const { fetch } = nepFetch({ '/pulls?': LEEG, '/issues?': { status: 200, body } });
    const uit = await draai({ env: ENV, fetch, nu: NU });
    expect(uit.code).toBe(2);
    expect(uit.tekst).toMatch(/^GitHub-API: repos\/owner\/template\/issues\?/);
  });

  test.each(['GITHUB_TOKEN', 'GITHUB_REPOSITORY'])(
    'dependency-achterstand/AC-7: %s missing becomes exit code 2 without a call',
    async (naam) => {
      const { fetch, log } = nepFetch({});
      expect(await draai({ env: { ...ENV, [naam]: '' }, fetch, nu: NU })).toStrictEqual({
        code: 2,
        tekst: `${naam} is missing`,
      });
      const zonder = Object.fromEntries(Object.entries(ENV).filter(([k]) => k !== naam));
      expect(await draai({ env: zonder, fetch, nu: NU })).toStrictEqual({ code: 2, tekst: `${naam} is missing` });
      expect(log).toStrictEqual([]);
    },
  );

  test('dependency-achterstand/AC-7: ten full pages becomes exit code 2; nine full and a short one not', async () => {
    const vol = {
      status: 200,
      body: JSON.stringify(Array.from({ length: 100 }, (_x, i) => pr(i, 1, { branch: 'x' }))),
    };
    const tien = nepFetch({ '/pulls?': Array.from({ length: 10 }, () => vol), '/issues?': LEEG });
    expect(await draai({ env: ENV, fetch: tien.fetch, nu: NU })).toStrictEqual({
      code: 2,
      tekst: `GitHub-API: repos/${REPO}/pulls?state=open: more than 10 pages`,
    });
    const negen = nepFetch({ '/pulls?': [...Array.from({ length: 9 }, () => vol), LEEG], '/issues?': LEEG });
    expect((await draai({ env: ENV, fetch: negen.fetch, nu: NU })).code).toBe(0);
    expect(negen.log).toHaveLength(11);
  });

  test('dependency-achterstand/AC-8: every call is GET', async () => {
    const { fetch, log } = nepFetch({ '/pulls?': LEEG, '/issues?': LEEG });
    await draai({ env: ENV, fetch, nu: NU });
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
    async (conclusie) => {
      const { fetch } = nepFetch({
        '/pulls?': { status: 200, body: JSON.stringify([pr(1, 2)]) },
        '/issues?': LEEG,
        '/commits/sha1/check-runs?': checkRuns(run('lint', 'success'), run('test', conclusie)),
      });
      expect(await draai({ env: ENV, fetch, nu: NU })).toStrictEqual({
        code: 1,
        tekst: [
          '#1 update 1: CI rood (test)',
          'Backlog in dependency updates: 1 finding(s). Merge, repair or close the PR with a reason.',
        ].join('\n'),
      });
    },
  );

  test('dependency-achterstand/AC-9: too old and red gives two lines with the alphabetically first red check', async () => {
    const { fetch } = nepFetch({
      '/pulls?': { status: 200, body: JSON.stringify([pr(1, 15)]) },
      '/issues?': LEEG,
      '/commits/sha1/check-runs?': checkRuns(
        run('zod-test', 'failure'),
        run('gate:fast', 'cancelled'),
        run('build', 'success'),
      ),
    });
    const uit = await draai({ env: ENV, fetch, nu: NU });
    expect(uit.code).toBe(1);
    expect(uit.tekst.split('\n').slice(0, 2)).toStrictEqual([
      '#1 update 1: 15 days open, limit 14 (non-major)',
      '#1 update 1: CI rood (gate:fast)',
    ]);
  });

  test('dependency-achterstand/AC-9: passed, skipped, neutral and running checks give no CI notice', async () => {
    const { fetch } = nepFetch({
      '/pulls?': { status: 200, body: JSON.stringify([pr(1, 2)]) },
      '/issues?': LEEG,
      '/commits/sha1/check-runs?': checkRuns(
        run('a', 'success'),
        run('b', 'skipped'),
        run('c', 'neutral'),
        run('d', null, 'in_progress'),
        run('e', null, 'queued'),
      ),
    });
    expect(await draai({ env: ENV, fetch, nu: NU })).toStrictEqual({
      code: 0,
      tekst: 'No backlog: 1 open update PR(s), all within the limit.',
    });
  });

  test('dependency-achterstand/AC-9: only update PRs get a check-runs call, no fork or other branch', async () => {
    const { fetch, log } = nepFetch({
      '/pulls?': {
        status: 200,
        body: JSON.stringify([pr(1, 2), pr(2, 2, { branch: 'feat/x' }), pr(3, 2, { repo: 'other/fork' })]),
      },
      '/issues?': LEEG,
      '/check-runs?': checkRuns(run('test', 'failure')),
    });
    const uit = await draai({ env: ENV, fetch, nu: NU });
    expect(uit.tekst.split('\n')[0]).toBe('#1 update 1: CI rood (test)');
    expect(log.filter((r) => r.url.includes('/check-runs?')).map((r) => r.url)).toStrictEqual([
      `https://api.github.com/repos/${REPO}/commits/sha1/check-runs?per_page=100&page=1`,
    ]);
  });

  test('dependency-achterstand/AC-9: the pure assessment reports red next to age', () => {
    const uit = beoordeel({
      prs: [pr(6, 61, { labels: ['major'] })].map(leesPr),
      issues: [],
      repo: REPO,
      nu: NU,
      checks: { 6: [{ naam: 'osv', conclusie: 'failure' }] },
    });
    expect(uit.bevindingen).toStrictEqual([
      '#6 update 6: 61 days open, limit 60 (major)',
      '#6 update 6: CI rood (osv)',
    ]);
  });

  test.each([
    ['a non-2xx response', { status: 502, body: '' }, ': HTTP 502'],
    ['no check_runs list', { status: 200, body: '{"total_count":0}' }, ': response is not a list'],
  ])('dependency-achterstand/AC-9: %s on the check runs becomes exit code 2', async (_naam, antwoord, staart) => {
    const { fetch } = nepFetch({
      '/pulls?': { status: 200, body: JSON.stringify([pr(1, 2)]) },
      '/issues?': LEEG,
      '/check-runs?': antwoord,
    });
    expect(await draai({ env: ENV, fetch, nu: NU })).toStrictEqual({
      code: 2,
      tekst: `GitHub-API: repos/${REPO}/commits/sha1/check-runs?per_page=100&page=1${staart}`,
    });
  });

  test('dependency-achterstand/AC-9: ten full pages of check runs becomes exit code 2', async () => {
    const vol = checkRuns(...Array.from({ length: 100 }, (_x, i) => run(`c${String(i)}`, 'success')));
    const { fetch } = nepFetch({
      '/pulls?': { status: 200, body: JSON.stringify([pr(1, 2)]) },
      '/issues?': LEEG,
      '/check-runs?': Array.from({ length: 10 }, () => vol),
    });
    expect(await draai({ env: ENV, fetch, nu: NU })).toStrictEqual({
      code: 2,
      tekst: `GitHub-API: repos/${REPO}/commits/sha1/check-runs: more than 10 pages`,
    });
  });
});
