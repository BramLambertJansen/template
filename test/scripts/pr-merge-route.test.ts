import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { eersteGoedkeurder } from '../../scripts/kit/codeowners.mjs';
import { nieuw } from '../rails/padtabel-kit';

// Spec minimum-route/AC-2: `mergeVerdict` of `pr-merge.mjs` reads the `Route:` line of the PR description. A fake GitHub
// API per endpoint, as in pr-merge-gesprekken.test.ts; every case runs with the temporary exception active (`nu`).
const MODULE = path.join(import.meta.dirname, '../../scripts/kit/pr-merge.mjs');
const REPO = 'BramLambertJansen/template';
const HEAD = 'abcdef1234567890abcdef1234567890abcdef12';
const MAIN = 'b'.repeat(40);
const BOT = 999;
const APPROVER = eersteGoedkeurder(nieuw()) ?? 'owner';
const REQUIRED = ['gate:fast', 'check-core'];
const COMMENTS = `repos/${REPO}/pulls/7/comments`;
const PULL = `repos/${REPO}/pulls/7`;
const FLOOR: unknown = JSON.parse(readFileSync(path.join(import.meta.dirname, '../../.kit/floor.json'), 'utf8'));
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64');

const ULTRA = 'the route of the PR is ultra: the owner lands it';
const MISSING = 'the PR description has no Route: line: add "Route: <lite|full|ultra>: <reason>" outside a comment';
const MALFORMED = 'the PR description has a malformed Route: line: use "Route: <lite|full|ultra>: <reason>"';
const DOUBLE = 'the PR description has more than one Route: line: keep one';
const UNREADABLE = 'the route of the PR cannot be read: the owner lands it';
const SIGNALS_UNREADABLE = 'the Signals answers or the reviews of the PR cannot be read: the owner lands it';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const imported: unknown = await import(MODULE);
const loaded = isRecord(imported) ? imported : {};

type World = Record<string, unknown>;

function fakeApi(w: World, calls: string[] = []) {
  return (endpoint: string) => {
    const page = /[?&]per_page=100&page=(\d+)$/.exec(endpoint)?.[1];
    const key = endpoint.replace(/[?&]per_page=100&page=\d+$/, '');
    calls.push(page === undefined ? key : `${key}#${page}`);
    if (!(key in w)) throw new Error(`unknown endpoint ${key}`);
    const answer = w[key];
    if (answer instanceof Error) throw answer;
    return answer;
  };
}

const check = (name: string, sha: string) => ({
  id: 1,
  name,
  head_sha: sha,
  status: 'completed',
  conclusion: 'success',
  app: { id: 15368 },
});

const pull = (extra: Record<string, unknown>) => ({
  state: 'open',
  draft: false,
  base: { ref: 'main' },
  head: { sha: HEAD, repo: { full_name: REPO } },
  ...extra,
});

type Options = { pr?: unknown; file?: string; comments?: unknown[] };

function world({ pr, file = 'docs/plans/a.md', comments = [] }: Options): World {
  const content = (value: unknown) => ({ content: b64(value) });
  return {
    [`repos/${REPO}/branches/main`]: { commit: { sha: MAIN } },
    [`repos/${REPO}/contents/.claude/gates.json?ref=${MAIN}`]: content({
      ...nieuw(),
      leerpunt: { accounts: [{ id: 282014853, login: 'BramLambertJansen' }] },
    }),
    [`repos/${REPO}/contents/.claude/decisions.json?ref=${MAIN}`]: content({ requiredChecks: REQUIRED }),
    [`repos/${REPO}/contents/.claude/gates.app.json?ref=${MAIN}`]: new Error('gh: Not Found (HTTP 404)'),
    [`repos/${REPO}/contents/.kit/floor.json?ref=${MAIN}`]: content(FLOOR),
    [PULL]: pr,
    [`${PULL}/reviews`]: [{ id: 1, user: { login: APPROVER }, state: 'COMMENTED', commit_id: HEAD }],
    [`${PULL}/files`]: [{ filename: file, status: 'modified' }],
    [COMMENTS]: comments,
    [`repos/${REPO}/commits/${HEAD}/check-runs`]: { check_runs: REQUIRED.map((name) => check(name, HEAD)) },
    [`repos/${REPO}/commits/${MAIN}/check-runs?filter=all`]: { check_runs: [check('gate:fast', MAIN)] },
  };
}

const DOEL = {
  repo: REPO,
  nummer: 7,
  head: HEAD,
  nu: new Date('2026-12-31T23:59:59Z'),
  branch: 'feat-x',
  pakketten: ['feat-x-abcdef1.md'],
  packageText: '## Signals\n\n- tests changed: 0\n',
};

type Verdict = { redenen: string[]; notities: string[] };

function verdict(w: World, calls: string[] = []): Verdict {
  const fn = loaded['mergeVerdict'];
  if (typeof fn !== 'function') throw new Error('pr-merge.mjs exports mergeVerdict');
  const result: unknown = Reflect.apply(fn, undefined, [fakeApi(w, calls), DOEL]);
  if (!isRecord(result) || !Array.isArray(result['redenen']) || !Array.isArray(result['notities']))
    throw new Error('mergeVerdict gave no verdict');
  return { redenen: result['redenen'].map(String), notities: result['notities'].map(String) };
}

const described = (body: unknown, options: Options = {}) => world({ ...options, pr: pull({ body }) });

const openThread = {
  id: 1,
  user: { id: BOT, type: 'Bot' },
  subject_type: 'line',
  line: 10,
  created_at: '2026-12-20T00:00:00Z',
  html_url: 'https://github.com/x/pull/7#discussion_r1',
};

const REFUSED: [string, string | null, string][] = [
  ['an ultra route', 'Route: ultra: touches auth', ULTRA],
  ['no line', 'Some text.', MISSING],
  ['a null description', null, MISSING],
  ['a line only in a comment', '<!-- Route: full: x -->', MISSING],
  ['a malformed line', 'Route: <lite|full|ultra>: <reason>', MALFORMED],
  ['two lines', 'Route: lite: a\nRoute: full: b', DOUBLE],
];

describe('minimum-route/AC-2: the route reason', () => {
  test.each(REFUSED)('minimum-route/AC-2: %s gives its reason and no notice', (_name, body, reason) => {
    expect(verdict(described(body))).toStrictEqual({ redenen: [reason], notities: [] });
  });

  test.each(['lite', 'full'])('minimum-route/AC-2: route %s adds nothing, while ultra on the same PR does', (route) => {
    expect(verdict(described('Route: ultra: x')).redenen).toStrictEqual([ULTRA]);
    expect(verdict(described(`Route: ${route}: a reason`))).toStrictEqual({ redenen: [], notities: [] });
  });

  test.each([
    ['a body that is missing', pull({})],
    ['a body that is a number', pull({ body: 42 })],
    ['a body that is an object', pull({ body: {} })],
  ])('minimum-route/AC-2: %s gives the unreadable route reason', (_name, pr) => {
    expect(verdict(world({ pr }))).toStrictEqual({ redenen: [SIGNALS_UNREADABLE, UNREADABLE], notities: [] });
  });

  test('minimum-route/AC-2: a failed read of the PR gives the unreadable route reason last', () => {
    const { redenen } = verdict(world({ pr: new Error('boom') }));

    expect(redenen.at(-1)).toBe(UNREADABLE);
    expect(redenen.filter((reason) => reason === UNREADABLE)).toHaveLength(1);
  });
});

describe('minimum-route/AC-2: order and the temporary exception', () => {
  test('minimum-route/AC-2: after the reasons of landVerdict and before the thread reason', () => {
    const w = world({ pr: pull({ body: 'Route: ultra: x', draft: true }), comments: [openThread] });

    const { redenen } = verdict(w);

    expect(redenen).toHaveLength(3);
    expect(redenen.slice(0, 2)).toStrictEqual(['the PR is a draft', ULTRA]);
    expect(redenen[2]).toMatch(/^review threads open: 1,/);
  });

  test('minimum-route/AC-2: the thread rule stays the last read', () => {
    const calls: string[] = [];

    const { redenen } = verdict(described('Route: ultra: x'), calls);

    expect(redenen).toStrictEqual([ULTRA]);
    expect(calls.at(-1)).toBe(`${COMMENTS}#1`);
    expect(calls.lastIndexOf(PULL)).toBeLessThan(calls.indexOf(`${COMMENTS}#1`));
  });

  // An owner path that the temporary exception lifts (a notice, no reason).
  const OWNER_PATH = 'package.json';

  test.each(REFUSED)(
    'minimum-route/AC-2: the temporary exception lifts an owner path, not %s',
    (_name, body, reason) => {
      expect(verdict(described(body, { file: OWNER_PATH }))).toStrictEqual({ redenen: [reason], notities: [] });
    },
  );

  test('minimum-route/AC-2: a lifted owner path with a lite line passes, the same PR on ultra does not', () => {
    const passing = verdict(described('Route: lite: a typo', { file: OWNER_PATH }));

    expect(passing.redenen).toStrictEqual([]);
    expect(passing.notities).toStrictEqual([expect.stringMatching(/TEMPORARY EXCEPTION until 2027-01-01/)]);
    expect(verdict(described('Route: ultra: x', { file: OWNER_PATH })).redenen).toStrictEqual([ULTRA]);
  });
});
