import { createHash } from 'node:crypto';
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
  // minimum-route/AC-13: a package names its reviewed route; `lite` is below no route line.
  packageText: '## Route\n\nChosen: lite: fixture\nminimum route: lite\n\n## Signals\n\n- tests changed: 0\n',
};

type Verdict = { redenen: string[]; notities: string[] };

function verdict(w: World, calls: string[] = [], doel: Record<string, unknown> = DOEL): Verdict {
  const fn = loaded['mergeVerdict'];
  if (typeof fn !== 'function') throw new Error('pr-merge.mjs exports mergeVerdict');
  // reviewer-verdict/AC-13: a reviewer approved this head with the package that the case gives.
  const reviewed = createHash('sha256').update(String(doel['packageText'])).digest('hex');
  const verdicts = [{ verdict: 'approved', package: reviewed }];
  const result: unknown = Reflect.apply(fn, undefined, [fakeApi(w, calls), { verdicts, ...doel }]);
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

// Spec minimum-route/AC-13: the route line against `## Route` of the review package of the head.
const MIN_ULTRA = 'the minimum route is ultra: the owner lands it';
const NO_ROUTE = 'the review package of the head names no route: package it again with --route';
const lower = (line: string, reviewed: string) =>
  `the route line (${line}) is lower than the reviewed route (${reviewed}): the route goes up, never down`;
const NONE = 'none (no --route given): blocking';

const packaged = (chosen: string, minimum = 'full') =>
  `## Spec\n\nno spec in the diff\n\n## Route\n\nChosen: ${chosen}\nminimum route: ${minimum}\n\n## Signals\n\n- tests changed: 0\n`;

const reviewed = (body: unknown, packageText: string | null | undefined) =>
  verdict(described(body), [], { ...DOEL, packageText }).redenen;

describe('minimum-route/AC-13: the route line against the reviewed route', () => {
  test.each([
    ['lite', 'full'],
    ['lite', 'ultra'],
    ['full', 'ultra'],
  ])('minimum-route/AC-13: line %s below the reviewed route %s is refused', (line, chosen) => {
    expect(reviewed(`Route: ${line}: x`, packaged(`${chosen}: y`))).toStrictEqual([lower(line, chosen)]);
  });

  test.each([
    ['full', 'full'],
    ['full', 'lite'],
  ])('minimum-route/AC-13: line %s on reviewed %s adds nothing, one step lower does', (line, chosen) => {
    expect(reviewed('Route: lite: x', packaged('full: y'))).toStrictEqual([lower('lite', 'full')]);
    expect(reviewed(`Route: ${line}: x`, packaged(`${chosen}: y`))).toStrictEqual([]);
  });

  test('minimum-route/AC-13: an ultra line on a lower reviewed route gives only the ultra line reason', () => {
    expect(reviewed('Route: ultra: x', packaged('full: y'))).toStrictEqual([ULTRA]);
    expect(reviewed('Route: full: x', packaged('ultra: y'))).toStrictEqual([lower('full', 'ultra')]);
  });

  test.each([
    ['Chosen: none', packaged(NONE)],
    ['no ## Route section', '## Signals\n\n- tests changed: 0\n'],
  ])('minimum-route/AC-13: a package with %s names no route', (_name, packageText) => {
    expect(reviewed('Route: full: x', packageText)).toStrictEqual([NO_ROUTE]);
  });

  test.each([
    ['without a cause, the way down used', packaged('lite: y', 'ultra')],
    ['with a cause', packaged('lite: y', 'ultra (floor list unreadable)')],
    ['above the line', packaged('ultra: y', 'ultra')],
    ['and no chosen route', packaged(NONE, 'ultra')],
  ])('minimum-route/AC-13: an ultra minimum %s gives only its own reason', (_name, packageText) => {
    expect(reviewed('Route: lite: x', packageText)).toStrictEqual([MIN_ULTRA]);
  });

  test('minimum-route/AC-13: without a valid route line the comparison is left out, the ultra minimum is not', () => {
    expect(reviewed('Some text.', packaged('full: y'))).toStrictEqual([MISSING]);
    expect(reviewed('Some text.', packaged('lite: y', 'ultra')).toSorted()).toStrictEqual(
      [MIN_ULTRA, MISSING].toSorted(),
    );
  });

  test('minimum-route/AC-13: no package or an unreadable one adds nothing', () => {
    expect(reviewed('Route: lite: x', packaged(NONE))).toStrictEqual([NO_ROUTE]);
    expect(reviewed('Route: lite: x', null)).toStrictEqual([]);
    expect(reviewed('Route: lite: x', undefined)).toStrictEqual([SIGNALS_UNREADABLE]);
  });

  test('minimum-route/AC-13: only ## Route counts, not the same lines elsewhere in the package', () => {
    const elsewhere = '## Log\n\nChosen: ultra: x\nminimum route: ultra\n\n## Diff\n\n+Chosen: ultra: x\n';

    expect(reviewed('Route: lite: x', `${packaged('full: y')}\n${elsewhere}`)).toStrictEqual([lower('lite', 'full')]);
    expect(reviewed('Route: lite: x', `## Signals\n\n- tests changed: 0\n\n${elsewhere}`)).toStrictEqual([NO_ROUTE]);
  });

  test('minimum-route/AC-13: the thread reason stays last', () => {
    const w = world({ pr: pull({ body: 'Route: lite: x' }), comments: [openThread] });

    const { redenen } = verdict(w, [], { ...DOEL, packageText: packaged('full: y') });

    expect(redenen).toStrictEqual([lower('lite', 'full'), expect.stringMatching(/^review threads open: 1,/)]);
  });
});

describe('minimum-route/AC-13: a package without a readable minimum', () => {
  test.each([
    ['no minimum line', '## Route\n\nChosen: full: y\n\n## Signals\n\n- tests changed: 0\n'],
    ['an unknown minimum', packaged('full: y', 'huge')],
  ])('minimum-route/AC-13: a valid Chosen with %s names no route', (_name, packageText) => {
    expect(reviewed('Route: full: x', packageText)).toStrictEqual([NO_ROUTE]);
  });
});
