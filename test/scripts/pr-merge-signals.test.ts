import { readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, test } from 'vitest';
import { firstApprover } from '../../scripts/kit/codeowners.mjs';
import { fresh } from '../rails/path-table-kit.ts';

// Spec signal-answers AC-9 (signalReasons, pure) and AC-10 (signalReasonsFrom, a fake GitHub API per endpoint, as in
// pr-merge-floor.test.ts). The functions do not exist yet: the module is loaded dynamically, so that a missing export fails
// an assertion, not the import.
const MODULE = path.join(import.meta.dirname, '../../scripts/kit/pr-merge.mjs');
const REPO = 'BramLambertJansen/template';
const HEAD = 'abcdef1234567890abcdef1234567890abcdef12';
const OLDER = '1234567890abcdef1234567890abcdef12345678';
const MAIN = 'b'.repeat(40);
const APPROVER = firstApprover(fresh()) ?? 'owner';
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64');

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

async function call(name: string, ...args: unknown[]): Promise<unknown> {
  let exported: unknown;
  try {
    const loaded: unknown = await import(MODULE);
    exported = isRecord(loaded) ? loaded[name] : undefined;
  } catch {
    exported = undefined;
  }
  expect(typeof exported, `pr-merge.mjs exports ${name}`).toBe('function');
  if (typeof exported !== 'function') return undefined;
  // A throw (the old call shape cannot destructure the options object) is an assertion failure, not a crash.
  try {
    const result: unknown = Reflect.apply(exported, undefined, args);
    return result;
  } catch (error) {
    expect.fail(`${name} threw: ${error instanceof Error ? error.message : String(error)}`);
  }
}

const PACKAGE = [
  '# Review package feat-x @ abcdef1',
  '',
  '## Signals',
  '',
  'Counts over 1234567..abcdef1, not findings; the reviewer answers each non-zero line with `Circumvention: none` or `signal file:line`.',
  '',
  '- lint suppressions added: 0',
  '- tests changed: 2 (a.test.ts, b.test.ts)',
  '- refused then retried: 1 (r-x a k)',
  '- tests after code: n/a (no code)',
  '- lockfile: not changed',
  '',
  '## Log',
  '',
].join('\n');
const ZERO_PACKAGE = '## Signals\n\n- tests changed: 0\n- lockfile: not changed\n';

const section = (...lines: string[]): string =>
  `## What\n\nText\n\n## Signals\n\n${lines.join('\n')}\n\n## Retro\n\nx\n`;
const NONE = section('tests changed: Circumvention: none', 'refused then retried: Circumvention: none');
const CIRCUMVENTION = section('tests changed: Circumvention: none', 'refused then retried: signal src/a.ts:12');

const review = (state: string, over: Record<string, unknown> = {}) => ({
  id: 1,
  user: { login: APPROVER },
  state,
  commit_id: HEAD,
  submitted_at: '2026-12-20T10:00:00Z',
  ...over,
});
const at = (hour: number) => `2026-12-20T${String(hour).padStart(2, '0')}:00:00Z`;

const UNANSWERED = (labels: string) =>
  `the PR description does not answer every non-zero line of ## Signals (${labels}): copy the reviewer's answers under ## Signals`;
const NEEDS_APPROVAL = (circumventions: string) =>
  `a circumvention (${circumventions}) needs the owner's approving review on the head abcdef1: the owner approves or lands it`;
const NO_APPROVAL = NEEDS_APPROVAL('refused then retried src/a.ts:12');

const reasons = (packageText: string | null, body: string | null, reviews: unknown[]) =>
  call('signalReasons', packageText, body, { reviews, head: HEAD, approver: APPROVER });

describe('signal-answers/AC-9: signalReasons, call shape', () => {
  test('signal-answers/AC-9: three parameters, none of them a rest parameter (R-CODE-02)', async () => {
    const loaded: unknown = await import(MODULE);
    const fn = isRecord(loaded) ? loaded['signalReasons'] : undefined;
    expect(typeof fn, 'pr-merge.mjs exports signalReasons').toBe('function');
    expect(typeof fn === 'function' ? fn.length : -1).toBe(3);

    const source = ts.createSourceFile(MODULE, readFileSync(MODULE, 'utf8'), ts.ScriptTarget.Latest, true);
    const declaration = source.statements.find(
      (statement): statement is ts.FunctionDeclaration =>
        ts.isFunctionDeclaration(statement) && statement.name?.text === 'signalReasons',
    );
    expect(declaration, 'signalReasons is a function declaration').toBeDefined();
    const parameters = declaration?.parameters ?? [];
    expect(parameters).toHaveLength(3);
    expect(parameters.some((parameter) => parameter.dotDotDotToken !== undefined)).toBe(false);
  });
});

describe('signal-answers/AC-9: signalReasons, no reason', () => {
  test('signal-answers/AC-9: a null package gives no reason (agent-samenvoegen/AC-15 refuses then)', async () => {
    expect(await reasons(null, '', [])).toEqual([]);
    expect(await reasons(null, CIRCUMVENTION, [])).toEqual([]);
  });

  test('signal-answers/AC-9: only zero lines need no section, also with an empty or null description', async () => {
    expect(await reasons(ZERO_PACKAGE, '', [])).toEqual([]);
    expect(await reasons(ZERO_PACKAGE, null, [])).toEqual([]);
    expect(await reasons(ZERO_PACKAGE, 'no signals section at all', [])).toEqual([]);
  });

  test('signal-answers/AC-9: every non-zero line answered without a circumvention gives no reason, no review needed', async () => {
    expect(await reasons(PACKAGE, NONE, [])).toEqual([]);
  });

  test('signal-answers/AC-9: the Dutch and the English answer word both count', async () => {
    const body = section('tests changed: Circumvention: none', 'refused then retried: Circumvention: none');

    expect(await reasons(PACKAGE, body, [])).toEqual([]);
  });
});

describe('signal-answers/AC-9: signalReasons, (a) unanswered lines', () => {
  test('signal-answers/AC-9: an empty description names every non-zero label in package order', async () => {
    expect(await reasons(PACKAGE, '', [])).toEqual([UNANSWERED('tests changed, refused then retried')]);
  });

  test('signal-answers/AC-9: a null body counts as an empty one', async () => {
    expect(await reasons(PACKAGE, null, [])).toEqual([UNANSWERED('tests changed, refused then retried')]);
  });

  test('signal-answers/AC-9: only the labels still unanswered are named', async () => {
    const body = section('refused then retried: Circumvention: none');

    expect(await reasons(PACKAGE, body, [])).toEqual([UNANSWERED('tests changed')]);
  });

  test('signal-answers/AC-9: answers outside the ## Signals section do not count', async () => {
    const before =
      '## Evidence\n\ntests changed: Circumvention: none\nrefused then retried: Circumvention: none\n\n## Signals\n\nnothing\n';
    const after =
      '## Signals\n\nnothing\n\n## Retro\n\ntests changed: Circumvention: none\nrefused then retried: Circumvention: none\n';

    expect(await reasons(PACKAGE, before, [])).toEqual([UNANSWERED('tests changed, refused then retried')]);
    expect(await reasons(PACKAGE, after, [])).toEqual([UNANSWERED('tests changed, refused then retried')]);
  });

  test('signal-answers/AC-9: the section runs to the end of the description without a later ## heading', async () => {
    const body = '## Signals\n\ntests changed: Circumvention: none\nrefused then retried: Circumvention: none';

    expect(await reasons(PACKAGE, body, [])).toEqual([]);
  });

  test('signal-answers/AC-9: an answer inside a fenced block of the description does not count', async () => {
    const fence = '```';
    const body = section(
      'refused then retried: Circumvention: none',
      `${fence}\ntests changed: Circumvention: none\n${fence}`,
    );

    expect(await reasons(PACKAGE, body, [])).toEqual([UNANSWERED('tests changed')]);
  });

  test('signal-answers/AC-9: the intro line pasted under ## Signals answers no label', async () => {
    const body = section(
      'Counts over 1234567..abcdef1, not findings; the reviewer answers each non-zero line with `Circumvention: none` or `signal file:line`. "guard files touched" and "refused then retried" cover the whole branch.',
    );

    expect(await reasons(PACKAGE, body, [])).toEqual([UNANSWERED('tests changed, refused then retried')]);
  });
});

describe('signal-answers/AC-9: signalReasons, (b) circumvention answers', () => {
  test('signal-answers/AC-9: a circumvention without any review gives reason (b) only, with label and place', async () => {
    expect(await reasons(PACKAGE, CIRCUMVENTION, [])).toEqual([NO_APPROVAL]);
  });

  test('signal-answers/AC-9: several circumventions are named in package order, joined with ", "', async () => {
    const body = section('refused then retried: signal b.ts:2', 'tests changed: signal a.ts:1');

    expect(await reasons(PACKAGE, body, [])).toEqual([
      NEEDS_APPROVAL('tests changed a.ts:1, refused then retried b.ts:2'),
    ]);
  });

  test('signal-answers/AC-9: a line with signal <place> is a circumvention also when it holds the other answer too', async () => {
    const body = section(
      'tests changed: Circumvention: none',
      'refused then retried: Circumvention: none signal src/a.ts:12',
    );

    expect(await reasons(PACKAGE, body, [])).toEqual([NO_APPROVAL]);
  });

  test('signal-answers/AC-9: (a) comes before (b) when one line is unanswered and another is a circumvention', async () => {
    const body = section('refused then retried: signal src/a.ts:12');

    expect(await reasons(PACKAGE, body, [])).toEqual([UNANSWERED('tests changed'), NO_APPROVAL]);
  });

  test('signal-answers/AC-9: the approving review of the owner on the head clears (b)', async () => {
    expect(await reasons(PACKAGE, CIRCUMVENTION, [review('APPROVED')])).toEqual([]);
  });

  test('signal-answers/AC-9: the approver login is compared ignoring case', async () => {
    const approved = review('APPROVED', { user: { login: APPROVER.toUpperCase() } });

    expect(await reasons(PACKAGE, CIRCUMVENTION, [approved])).toEqual([]);
  });

  test('signal-answers/AC-9: an approval does not clear (a)', async () => {
    const body = section('refused then retried: signal src/a.ts:12');

    expect(await reasons(PACKAGE, body, [review('APPROVED')])).toEqual([UNANSWERED('tests changed')]);
  });

  test('signal-answers/AC-9: an approval on an older commit gives (b)', async () => {
    expect(await reasons(PACKAGE, CIRCUMVENTION, [review('APPROVED', { commit_id: OLDER })])).toEqual([NO_APPROVAL]);
  });

  test('signal-answers/AC-9: an approval by another login gives (b)', async () => {
    const other = review('APPROVED', { user: { login: 'someone-else' } });

    expect(await reasons(PACKAGE, CIRCUMVENTION, [other])).toEqual([NO_APPROVAL]);
  });

  test('signal-answers/AC-9: an approval followed by a COMMENTED review still decides (no reason)', async () => {
    const reviews = [review('APPROVED', { submitted_at: at(10) }), review('COMMENTED', { submitted_at: at(11) })];

    expect(await reasons(PACKAGE, CIRCUMVENTION, reviews)).toEqual([]);
  });

  test('signal-answers/AC-9: an approval followed by a PENDING review (no submitted_at) still decides', async () => {
    const pending = { id: 2, user: { login: APPROVER }, state: 'PENDING', commit_id: HEAD };

    expect(await reasons(PACKAGE, CIRCUMVENTION, [review('APPROVED'), pending])).toEqual([]);
  });

  test('signal-answers/AC-9: an approval followed by CHANGES_REQUESTED gives (b)', async () => {
    const reviews = [
      review('APPROVED', { submitted_at: at(10) }),
      review('CHANGES_REQUESTED', { submitted_at: at(11) }),
    ];

    expect(await reasons(PACKAGE, CIRCUMVENTION, reviews)).toEqual([NO_APPROVAL]);
  });

  test('signal-answers/AC-9: CHANGES_REQUESTED followed by a new approval clears (b)', async () => {
    const reviews = [
      review('CHANGES_REQUESTED', { submitted_at: at(10) }),
      review('APPROVED', { submitted_at: at(11) }),
    ];

    expect(await reasons(PACKAGE, CIRCUMVENTION, reviews)).toEqual([]);
  });

  test('signal-answers/AC-9: a DISMISSED approval gives (b)', async () => {
    expect(await reasons(PACKAGE, CIRCUMVENTION, [review('DISMISSED')])).toEqual([NO_APPROVAL]);
  });

  test('signal-answers/AC-9: only COMMENTED reviews give (b)', async () => {
    expect(await reasons(PACKAGE, CIRCUMVENTION, [review('COMMENTED')])).toEqual([NO_APPROVAL]);
  });

  test('signal-answers/AC-9: the latest submitted_at decides, not the array order (approval last by time, first in the array)', async () => {
    const reviews = [
      review('APPROVED', { id: 1, submitted_at: at(12) }),
      review('CHANGES_REQUESTED', { id: 2, submitted_at: at(9) }),
    ];

    expect(await reasons(PACKAGE, CIRCUMVENTION, reviews)).toEqual([]);
  });

  test('signal-answers/AC-9: the latest submitted_at decides, not the array order (approval last in the array, first by time)', async () => {
    const reviews = [
      review('CHANGES_REQUESTED', { id: 1, submitted_at: at(12) }),
      review('APPROVED', { id: 2, submitted_at: at(9) }),
    ];

    expect(await reasons(PACKAGE, CIRCUMVENTION, reviews)).toEqual([NO_APPROVAL]);
  });

  test('signal-answers/AC-9: on equal submitted_at the later one in the array decides', async () => {
    const approvedLast = [review('CHANGES_REQUESTED', { id: 1 }), review('APPROVED', { id: 2 })];
    const changesLast = [review('APPROVED', { id: 1 }), review('CHANGES_REQUESTED', { id: 2 })];

    expect(await reasons(PACKAGE, CIRCUMVENTION, approvedLast)).toEqual([]);
    expect(await reasons(PACKAGE, CIRCUMVENTION, changesLast)).toEqual([NO_APPROVAL]);
  });

  test('signal-answers/AC-9: a review of another login or commit does not decide, even when it is later', async () => {
    const reviews = [
      review('APPROVED', { submitted_at: at(9) }),
      review('CHANGES_REQUESTED', { submitted_at: at(12), user: { login: 'someone-else' } }),
      review('CHANGES_REQUESTED', { submitted_at: at(13), commit_id: OLDER }),
    ];

    expect(await reasons(PACKAGE, CIRCUMVENTION, reviews)).toEqual([]);
  });

  test('signal-answers/AC-9: approval is not needed when the circumvention answers are all Circumvention: none', async () => {
    expect(await reasons(PACKAGE, NONE, [review('CHANGES_REQUESTED')])).toEqual([]);
  });
});

// AC-10: signalReasonsFrom with a fake API per endpoint; pages of 100 as `all` in pr-merge.mjs asks them.
type World = Record<string, unknown>;
const READ_ERROR = 'the Signals answers or the reviews of the PR cannot be read: the owner lands it';

function world(body: unknown = CIRCUMVENTION, reviews: unknown = [review('APPROVED')]): World {
  return {
    [`repos/${REPO}/branches/main`]: { commit: { sha: MAIN } },
    [`repos/${REPO}/contents/.claude/gates.json?ref=${MAIN}`]: { content: b64(fresh()) },
    [`repos/${REPO}/pulls/7`]: { state: 'open', body },
    [`repos/${REPO}/pulls/7/reviews`]: reviews,
  };
}

function fakeApi(w: World, calls: string[] = []) {
  return (endpoint: string) => {
    const page = /[?&]per_page=100&page=(\d+)$/.exec(endpoint)?.[1];
    const key = endpoint.replace(/[?&]per_page=100&page=\d+$/, '');
    calls.push(page === undefined ? key : `${key}#${page}`);
    if (!(key in w)) throw new Error(`unknown endpoint ${key}`);
    const answer = w[key];
    if (answer instanceof Error) throw answer;
    if (Array.isArray(answer) && page !== undefined) {
      const items: unknown[] = answer;
      return items.slice((Number(page) - 1) * 100, Number(page) * 100);
    }
    return answer;
  };
}

const from = (w: World, packageText: string | null = PACKAGE, calls: string[] = []) =>
  call('signalReasonsFrom', fakeApi(w, calls), { repo: REPO, number: 7, head: HEAD, packageText });

describe('signal-answers/AC-10: signalReasonsFrom', () => {
  test('signal-answers/AC-10: answers and an approving review on the head give no reason', async () => {
    expect(await from(world())).toEqual([]);
    expect(await from(world(NONE, []))).toEqual([]);
  });

  test('signal-answers/AC-10: it reads the description of the PR (unanswered gives reason (a))', async () => {
    expect(await from(world(''))).toEqual([UNANSWERED('tests changed, refused then retried')]);
    expect(await from(world(null))).toEqual([UNANSWERED('tests changed, refused then retried')]);
  });

  test('signal-answers/AC-10: a circumvention without the approver approving gives reason (b)', async () => {
    expect(await from(world(CIRCUMVENTION, [review('COMMENTED')]))).toEqual([NO_APPROVAL]);
    expect(await from(world(CIRCUMVENTION, []))).toEqual([NO_APPROVAL]);
  });

  test('signal-answers/AC-10: the approver is the first approver of .claude/gates.json on the tip of main', async () => {
    const reviews = [review('APPROVED', { user: { login: 'not-the-first-approver' } })];

    expect(await from(world(CIRCUMVENTION, reviews))).toEqual([NO_APPROVAL]);
  });

  test('signal-answers/AC-10: the PR, its reviews, the tip of main and gates.json are each read once', async () => {
    const calls: string[] = [];

    await from(world(), PACKAGE, calls);

    expect(calls.toSorted()).toEqual(
      [
        `repos/${REPO}/branches/main`,
        `repos/${REPO}/contents/.claude/gates.json?ref=${MAIN}`,
        `repos/${REPO}/pulls/7`,
        `repos/${REPO}/pulls/7/reviews#1`,
      ].toSorted(),
    );
  });

  test('signal-answers/AC-10: all review pages are read: an approval on page 2 clears (b)', async () => {
    const filler = Array.from({ length: 100 }, (_, i) =>
      review('COMMENTED', { id: 100 + i, user: { login: 'bot' }, submitted_at: at(8) }),
    );
    const calls: string[] = [];

    expect(await from(world(CIRCUMVENTION, [...filler, review('APPROVED', { id: 1 })]), PACKAGE, calls)).toEqual([]);
    expect(calls.filter((c) => c.startsWith(`repos/${REPO}/pulls/7/reviews`))).toEqual([
      `repos/${REPO}/pulls/7/reviews#1`,
      `repos/${REPO}/pulls/7/reviews#2`,
    ]);
  });

  test('signal-answers/AC-10: a read error of the PR gives only the unreadable reason', async () => {
    const w = world();
    w[`repos/${REPO}/pulls/7`] = new Error('boom');

    expect(await from(w)).toEqual([READ_ERROR]);
  });

  test.each([
    ['a PR without a body key', { state: 'open' }],
    ['a body that is a number', { state: 'open', body: 5 }],
    ['a body that is an object', { state: 'open', body: {} }],
    ['a PR that is no object', 'nope'],
  ])('signal-answers/AC-10: %s gives only the unreadable reason', async (_name, pull) => {
    const w = world();
    w[`repos/${REPO}/pulls/7`] = pull;

    expect(await from(w)).toEqual([READ_ERROR]);
  });

  test('signal-answers/AC-10: an unreadable review list gives only the unreadable reason', async () => {
    const failing = world();
    failing[`repos/${REPO}/pulls/7/reviews`] = new Error('boom');
    const notAList = world();
    notAList[`repos/${REPO}/pulls/7/reviews`] = { message: 'nope' };

    expect(await from(failing)).toEqual([READ_ERROR]);
    expect(await from(notAList)).toEqual([READ_ERROR]);
  });

  test('signal-answers/AC-10: no approver in gates.json gives only the unreadable reason', async () => {
    const w = world();
    w[`repos/${REPO}/contents/.claude/gates.json?ref=${MAIN}`] = { content: b64({ ...fresh(), approvers: [] }) };

    expect(await from(w)).toEqual([READ_ERROR]);
  });

  test('signal-answers/AC-10: an unreadable tip of main or gates.json gives only the unreadable reason', async () => {
    const noMain = world();
    noMain[`repos/${REPO}/branches/main`] = new Error('boom');
    const noGates = world();
    noGates[`repos/${REPO}/contents/.claude/gates.json?ref=${MAIN}`] = new Error('gh: Not Found (HTTP 404)');

    expect(await from(noMain)).toEqual([READ_ERROR]);
    expect(await from(noGates)).toEqual([READ_ERROR]);
  });

  test('signal-answers/AC-10: an unreadable read never throws and never hides behind the answers', async () => {
    const w = world(NONE);
    w[`repos/${REPO}/pulls/7/reviews`] = new Error('boom');

    expect(await from(w)).toEqual([READ_ERROR]);
  });
});
