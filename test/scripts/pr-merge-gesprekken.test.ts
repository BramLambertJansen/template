// Spec github-route/AC-11 (ADR 0120 point 3): the thread rule of `pnpm pr:merge`, through the pure functions
// `threadReasons` and `mergeVerdict` on a fake GitHub API per endpoint. No merge call is made here: `main()` merges only
// when `mergeVerdict` gives no reason, and the last test pins that it asks that function.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, test } from 'vitest';
import { eersteGoedkeurder } from '../../scripts/kit/codeowners.mjs';
import { nieuw, object } from '../rails/padtabel-kit';

const MODULE = path.join(import.meta.dirname, '../../scripts/kit/pr-merge.mjs');
const REPO = 'BramLambertJansen/template';
const HEAD = 'abcdef1234567890abcdef1234567890abcdef12';
const MAIN = 'b'.repeat(40);
const OWNER = 282014853;
const SECOND = 194213038;
const BOT = 999;
const UNREADABLE = 'the review threads cannot be read: the owner lands it';
const COMMENTS = `repos/${REPO}/pulls/7/comments`;
const GATES = `repos/${REPO}/contents/.claude/gates.json?ref=${MAIN}`;
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64');

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const imported: unknown = await import(MODULE);
const loaded = isRecord(imported) ? imported : {};

/** A throw of the function is an assertion failure: the thread rule never throws. */
function call(name: string, ...args: unknown[]): unknown {
  const fn = loaded[name];
  expect(typeof fn, `pr-merge.mjs exports ${name}`).toBe('function');
  if (typeof fn !== 'function') return undefined;
  try {
    const result: unknown = Reflect.apply(fn, undefined, args);
    return result;
  } catch (error) {
    expect.fail(`${name} threw: ${error instanceof Error ? error.message : String(error)}`);
  }
}

type World = Record<string, unknown>;

function fakeApi(w: World, calls: string[] = []) {
  return (endpoint: string) => {
    const page = /[?&]per_page=100&page=(\d+)$/.exec(endpoint)?.[1];
    const key = endpoint.replace(/[?&]per_page=100&page=\d+$/, '');
    calls.push(page === undefined ? key : `${key}#${page}`);
    if (!(key in w)) throw new Error(`unknown endpoint ${key}`);
    const answer = w[key];
    if (answer instanceof Error) throw answer;
    if (typeof answer === 'function') {
      const result: unknown = Reflect.apply(answer, undefined, [Number(page)]);
      return result;
    }
    if (Array.isArray(answer) && page !== undefined) {
      const items: unknown[] = answer;
      return items.slice((Number(page) - 1) * 100, Number(page) * 100);
    }
    return answer;
  };
}

const url = (id: number) => `https://github.com/${REPO}/pull/7#discussion_r${String(id)}`;

interface Extra {
  root?: number;
  user?: number;
  type?: string;
  subject?: string;
  line?: number | null;
}

/** A review comment as REST gives it: `created_at` rises with the id, a root has no `in_reply_to_id`. */
function comment(id: number, extra: Extra = {}) {
  const { root, user = BOT, type = user === BOT ? 'Bot' : 'User', subject = 'line', line = 10 } = extra;
  return {
    id,
    ...(root === undefined ? {} : { in_reply_to_id: root }),
    user: { id: user, type, login: type === 'Bot' ? 'review-bot' : 'BramLambertJansen' },
    subject_type: subject,
    line,
    created_at: new Date(Date.UTC(2026, 11, 20, 0, 0, id)).toISOString(),
    html_url: url(id),
  };
}

const ACCOUNTS = [
  { id: OWNER, login: 'BramLambertJansen' },
  { id: SECOND, login: 'Jan-Bramsen' },
];
const gates = (accounts: unknown = ACCOUNTS) => ({
  content: b64({ ...object(nieuw()), leerpunt: { accounts } }),
});

function world(comments: unknown = []): World {
  return { [`repos/${REPO}/branches/main`]: { commit: { sha: MAIN } }, [GATES]: gates(), [COMMENTS]: comments };
}

const reasons = (w: World, calls: string[] = []) => call('threadReasons', fakeApi(w, calls), { repo: REPO, nummer: 7 });

const open = (count: number, id: number) =>
  `review threads open: ${String(count)}, first ${url(id)} (root ${String(id)}): answer with pnpm pr:reply 7 ${String(id)} <body-file>`;

describe('thread rule: a thread that passes', () => {
  test('github-route/AC-11: no review comment at all gives no reason', () => {
    expect(reasons(world())).toStrictEqual([]);
  });

  test.each([
    ['answered, not outdated', [comment(1), comment(2, { root: 1, user: OWNER })]],
    ['answered by the second account', [comment(1), comment(2, { root: 1, user: SECOND })]],
    [
      'answered after the last of two bot comments',
      [comment(1), comment(2, { root: 1 }), comment(3, { root: 1, user: OWNER })],
    ],
    ['outdated, not answered', [comment(1, { line: null })]],
    ['outdated with a bot reply only', [comment(1, { line: null }), comment(2, { root: 1, line: null })]],
    [
      'a file-level thread with an answer',
      [comment(1, { subject: 'file', line: 1 }), comment(2, { root: 1, user: OWNER })],
    ],
  ])('github-route/AC-11: a bot thread %s gives no reason', (_name, comments) => {
    expect(reasons(world(comments))).toStrictEqual([]);
  });
});

describe('thread rule: an open thread', () => {
  test.each([
    ['without any answer', [comment(1)]],
    ['file-level without answer', [comment(1, { subject: 'file', line: 1 })]],
    ['file-level with line null', [comment(1, { subject: 'file', line: null })]],
    ['opened by a person, answered', [comment(1, { user: 5 }), comment(2, { root: 1, user: OWNER })]],
    ['opened by an account, outdated', [comment(1, { user: OWNER, line: null })]],
    ['with a later comment of a Bot only', [comment(1), comment(2, { root: 1 })]],
    ['with a later comment of another account', [comment(1), comment(2, { root: 1, user: 5 })]],
    [
      'with a bot comment after the answer',
      [comment(1), comment(2, { root: 1, user: OWNER }), comment(3, { root: 1 })],
    ],
  ])('github-route/AC-11: a thread %s gives the reason line with its root id', (_name, comments) => {
    expect(reasons(world(comments))).toStrictEqual([open(1, 1)]);
  });

  test('github-route/AC-11: two open threads among passing ones: the count and the first open root', () => {
    const comments = [
      comment(1),
      comment(2, { root: 1, user: OWNER }),
      comment(3),
      comment(4, { line: null }),
      comment(5),
    ];
    expect(reasons(world(comments))).toStrictEqual([open(2, 3)]);
  });

  test('github-route/AC-11: the accounts are those of gates.json on the tip of main', () => {
    const w = world([comment(1), comment(2, { root: 1, user: OWNER })]);
    w[GATES] = gates([{ id: SECOND, login: 'Jan-Bramsen' }]);
    expect(reasons(w)).toStrictEqual([open(1, 1)]);
  });

  test('github-route/AC-11, english-conversion-expand/AC-16: the English key lesson gives the same decision', () => {
    const answered = [comment(1), comment(2, { root: 1, user: OWNER })];
    const { leerpunt, ...rest } = { ...object(nieuw()), leerpunt: { accounts: ACCOUNTS } };
    const english = { content: b64({ ...rest, lesson: leerpunt }) };
    expect(reasons({ ...world(answered), [GATES]: english })).toStrictEqual([]);
    expect(reasons({ ...world([comment(1)]), [GATES]: english })).toStrictEqual([open(1, 1)]);
  });

  test('github-route/AC-11: an open thread on page 2 is found', () => {
    const outdated = Array.from({ length: 100 }, (_, i) => comment(i + 1, { line: null }));
    expect(reasons(world([...outdated, comment(101)]))).toStrictEqual([open(1, 101)]);
  });

  test('github-route/AC-11: an answer on page 2 answers a root on page 1', () => {
    const outdated = Array.from({ length: 99 }, (_, i) => comment(i + 2, { line: null }));
    const comments = [comment(1), ...outdated, comment(101, { root: 1, user: OWNER })];
    expect(reasons(world(comments))).toStrictEqual([]);
  });
});

const many = (count: number) => Array.from({ length: count }, (_, i) => comment(i + 1, { line: null }));
const failingSecondPage = (page: number) => {
  if (page > 1) throw new Error('boom');
  return many(100);
};

describe('thread rule: what cannot be read', () => {
  test('github-route/AC-11: 999 comments over ten pages are read', () => {
    expect(reasons(world(many(999)))).toStrictEqual([]);
  });

  test.each([1000, 1001])('github-route/AC-11: %i comments give one reason, after at most ten pages', (count) => {
    const calls: string[] = [];
    expect(reasons(world(many(count)), calls)).toStrictEqual([UNREADABLE]);
    expect(calls.filter((c) => c.startsWith(COMMENTS))).toHaveLength(10);
  });

  test.each([
    ['a failed read', new Error('boom')],
    ['a failed second page', failingSecondPage],
    ['a page that is no list', { message: 'nope' }],
    ['an item that is null', [null]],
    ['an item without id and user', [{ subject_type: 'line', line: null }]],
    ['an outdated root without html_url', [{ ...comment(1, { line: null }), html_url: undefined }]],
    ['an outdated root without created_at', [{ ...comment(1, { line: null }), created_at: undefined }]],
    ['a reply whose root is missing', [comment(2, { root: 1, user: OWNER })]],
  ])('github-route/AC-11: %s gives only the unreadable reason', (_name, comments) => {
    expect(reasons(world(comments))).toStrictEqual([UNREADABLE]);
  });

  test.each([
    ['an unreadable tip of main', `repos/${REPO}/branches/main`, new Error('boom')],
    ['a tip of main without a sha', `repos/${REPO}/branches/main`, { commit: {} }],
    ['a tip of main with a sha of another form', `repos/${REPO}/branches/main`, { commit: { sha: 'main' } }],
    ['an unreadable gates.json', GATES, new Error('boom')],
    ['gates.json without leerpunt', GATES, { content: b64({}) }],
    ['accounts that are no list', GATES, gates('BramLambertJansen')],
  ])('github-route/AC-11: %s gives only the unreadable reason', (_name, key, answer) => {
    const w = world([comment(1, { line: null })]);
    w[key] = answer;
    expect(reasons(w)).toStrictEqual([UNREADABLE]);
  });

  test('github-route/AC-11: the comments are read after the accounts', () => {
    const calls: string[] = [];
    reasons(world(many(101)), calls);
    expect(calls.slice(-3)).toStrictEqual([GATES, `${COMMENTS}#1`, `${COMMENTS}#2`]);
  });
});

// `mergeVerdict` on a PR that passes every other check: a documents-only PR with the one "not measured" notice.
const APPROVER = eersteGoedkeurder(nieuw()) ?? 'owner';
const REQUIRED = ['gate:fast', 'check-core'];
const RETRIED = 'refused then retried';
const NOTICE = `NOT MEASURED (ADR 0123): ${RETRIED}; accepted because the PR changes only documents`;
// minimum-route/AC-13: a package names its reviewed route.
const PACKAGE = `## Route\n\nChosen: lite: fixture\nminimum route: lite\n\n## Signals\n\n- tests changed: 0\n- ${RETRIED}: unknown (no measurement data)\n`;
const BODY = `Route: lite: fixture\n\n## Signals\n\n${RETRIED}: not measured\n`;
const FLOOR: unknown = JSON.parse(readFileSync(path.join(import.meta.dirname, '../../.kit/floor.json'), 'utf8'));
const DOEL = {
  repo: REPO,
  nummer: 7,
  head: HEAD,
  nu: new Date('2026-12-31T23:59:59Z'),
  branch: 'feat-x',
  pakketten: ['feat-x-abcdef1.md'],
  packageText: PACKAGE,
  // reviewer-verdict/AC-13: a reviewer approved this head with this package.
  verdicts: [{ verdict: 'approved', package: createHash('sha256').update(PACKAGE).digest('hex') }],
};

const check = (name: string, sha: string) => ({
  id: 1,
  name,
  head_sha: sha,
  status: 'completed',
  conclusion: 'success',
  app: { id: 15368 },
});

function landWorld(comments: unknown, draft = false): World {
  const content = (value: unknown) => ({ content: b64(value) });
  return {
    ...world(comments),
    [`repos/${REPO}/contents/.claude/decisions.json?ref=${MAIN}`]: content({ requiredChecks: REQUIRED }),
    [`repos/${REPO}/contents/.claude/gates.app.json?ref=${MAIN}`]: new Error('gh: Not Found (HTTP 404)'),
    [`repos/${REPO}/contents/.kit/floor.json?ref=${MAIN}`]: content(FLOOR),
    [`repos/${REPO}/pulls/7`]: {
      state: 'open',
      draft,
      base: { ref: 'main' },
      head: { sha: HEAD, repo: { full_name: REPO } },
      body: BODY,
    },
    [`repos/${REPO}/pulls/7/reviews`]: [{ id: 1, user: { login: APPROVER }, state: 'COMMENTED', commit_id: HEAD }],
    [`repos/${REPO}/pulls/7/files`]: [{ filename: 'docs/plans/a.md', status: 'modified' }],
    [`repos/${REPO}/commits/${HEAD}/check-runs`]: { check_runs: REQUIRED.map((name) => check(name, HEAD)) },
    [`repos/${REPO}/commits/${MAIN}/check-runs?filter=all`]: { check_runs: [check('gate:fast', MAIN)] },
  };
}

const verdict = (w: World, calls: string[] = []) => call('mergeVerdict', fakeApi(w, calls), DOEL);

describe('mergeVerdict: the thread rule on a PR that passes every other check', () => {
  test.each([
    ['answered but not outdated', [comment(1), comment(2, { root: 1, user: OWNER })]],
    ['outdated but not answered', [comment(1, { line: null })]],
  ])('github-route/AC-11: a bot thread %s: no reason, so it merges', (_name, comments) => {
    expect(verdict(landWorld(comments))).toStrictEqual({ redenen: [], notities: [NOTICE] });
  });

  test('github-route/AC-11: an open thread: its reason line and no notice, so no merge', () => {
    const w = landWorld([comment(1)]);
    expect(call('landVerdict', fakeApi(w), DOEL), 'every other check passes').toStrictEqual({
      redenen: [],
      notities: [NOTICE],
    });
    expect(verdict(w)).toStrictEqual({ redenen: [open(1, 1)], notities: [] });
  });

  test('github-route/AC-11: unreadable comments: no merge', () => {
    expect(verdict(landWorld(new Error('boom')))).toStrictEqual({ redenen: [UNREADABLE], notities: [] });
  });

  test('github-route/AC-11: the thread reason comes after the other reasons', () => {
    expect(verdict(landWorld([comment(1)], true))).toStrictEqual({
      redenen: ['the PR is a draft', open(1, 1)],
      notities: [],
    });
  });

  test('github-route/AC-11: the review comments are the last reads', () => {
    const calls: string[] = [];
    verdict(landWorld(many(101)), calls);
    expect(calls.slice(-2)).toStrictEqual([`${COMMENTS}#1`, `${COMMENTS}#2`]);
    expect(calls.filter((c) => c.startsWith(COMMENTS))).toHaveLength(2);
  });
});

/** The names of the functions that `name` in the module calls. */
function calledBy(name: string): string[] {
  const source = ts.createSourceFile(MODULE, readFileSync(MODULE, 'utf8'), ts.ScriptTarget.Latest, true);
  const declaration = source.statements.find(
    (statement): statement is ts.FunctionDeclaration =>
      ts.isFunctionDeclaration(statement) && statement.name?.text === name,
  );
  const names: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) names.push(node.expression.text);
    ts.forEachChild(node, visit);
  };
  if (declaration !== undefined) visit(declaration);
  return names;
}

describe('pr:merge asks mergeVerdict', () => {
  test('github-route/AC-11: main() decides on mergeVerdict', () => {
    expect(calledBy('main')).toContain('mergeVerdict');
  });
});
