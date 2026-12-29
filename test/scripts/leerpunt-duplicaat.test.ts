import { describe, expect, test } from 'vitest';
import * as check from '../../scripts/kit/leerpunt-check.mjs';
import { LABEL_WITHOUT_EVIDENCE, readEvent, stepsFor, toCheck } from '../../scripts/kit/leerpunt-check.mjs';
import { exported } from '../rails/template-repo-kit';

// Spec leerlus-bewijs AC-13, ADR 0101 point 2: closing as a duplicate counts as evidence. The tester assumes this
// extension of the existing API (the developer builds it; see the report):
//
//   leesGebeurtenis(...).reden            — `issue.state_reason` from the payload (also with `issue_comment`), else ''.
//   beoordeelSluiting(nummer, bron, haalDoel): Promise<'bewijs' | 'achterhaald' | 'duplicaat' | 'zonder-bewijs'>
//     bron   = { prs, comments, reden } (prs and comments as with `sluitOordeel` from leerpunt.mjs,
//              reden = state_reason)
//     haalDoel(doelnummer) = Promise of the REST body of `repos/<repo>/issues/<doelnummer>` (`labels: [{ name }]`,
//              optional `pull_request`), or `null` on a 404 error. No network in the test; the workflow passes the
//              real fetch here.
//     Evidence and achterhaald take precedence (like `sluitOordeel`); `stappen({ oordeel: 'duplicaat' })` removes
//     the label.
const judgeClosing = (...args: unknown[]) => Promise.resolve(exported(check, 'beoordeelSluiting')(...args));

const NR = 9;
const LESSON = { number: 7, labels: [{ name: 'leerpunt' }, { name: 'leerpunt-onvolledig' }] };
// CHANGED (leerlus-bewijs/AC-22, ADR 0101 Revised 2026-11-24): a duplicate comment counts only from an id in
// leerpunt.accounts, no longer on author_association; comments get an id and the source gets the list.
const ID_PRIVATE = 282014853;
const ID_WORK = 194213038;
const ACCOUNTS = [
  { id: ID_PRIVATE, login: 'BramLambertJansen' },
  { id: ID_WORK, login: 'Jan-Bramsen' },
];
const OWNER = { body: 'duplicaat van #7', association: 'OWNER', id: ID_PRIVATE };

/** A target lookup without network: number → REST body or null (404); an unknown number is a 404. */
function targets(table: Record<number, unknown>) {
  const requested: number[] = [];
  const fetchTarget = (number: number): Promise<unknown> => {
    requested.push(number);
    return Promise.resolve(table[number] ?? null);
  };
  return { fetchTarget, requested };
}

const verdict = async (
  source: { reason?: string; comments: unknown[]; prs?: unknown[] },
  table: Record<number, unknown>,
) => judgeClosing(NR, { prs: [], reason: 'duplicate', accounts: ACCOUNTS, ...source }, targets(table).fetchTarget);

describe('leerlus-bewijs/AC-13 the closing reason comes from the payload', () => {
  test.each([
    { name: 'issues', action: 'closed', reason: 'duplicate' },
    { name: 'issues', action: 'closed', reason: 'completed' },
    { name: 'issues', action: 'closed', reason: 'not_planned' },
    { name: 'issue_comment', action: 'created', reason: 'duplicate' },
  ])('leerlus-bewijs/AC-13: $naam $actie with state_reason $reden from the payload', ({ name, action, reason }) => {
    const event = {
      action: action,
      issue: { number: NR, state: 'closed', state_reason: reason, body: '', labels: [{ name: 'leerpunt' }] },
    };
    expect(readEvent(event, name)).toMatchObject({ reason });
  });

  test('leerlus-bewijs/AC-13: without state_reason the reason is empty', () => {
    const event = {
      action: 'closed',
      issue: { number: NR, state: 'closed', body: '', labels: [{ name: 'leerpunt' }] },
    };
    expect(readEvent(event, 'issues')).toMatchObject({ reason: '' });
  });

  test('leerlus-bewijs/AC-13: a comment on a closed lesson and the closing itself check the closing evidence', () => {
    const issue = { number: NR, state: 'closed', labels: [{ name: 'leerpunt' }] };
    expect(toCheck(readEvent({ action: 'created', issue }, 'issue_comment'))).toMatchObject({ close: true });
    expect(toCheck(readEvent({ action: 'closed', issue }, 'issues'))).toMatchObject({ close: true });
  });
});

describe('leerlus-bewijs/AC-13 a duplicate counts as evidence', () => {
  test.each([
    ['owner, target is a lesson', { comments: [OWNER] }, { 7: LESSON }],
    [
      'work account from the list (MEMBER)',
      { comments: [{ body: 'duplicaat van #7', association: 'MEMBER', id: ID_WORK }] },
      { 7: LESSON },
    ],
    [
      'work account from the list (COLLABORATOR)',
      { comments: [{ body: 'duplicaat van #7', association: 'COLLABORATOR', id: ID_WORK }] },
      { 7: LESSON },
    ],
    [
      'text after the reference',
      { comments: [{ body: 'duplicaat van #7: same reproduction', association: 'OWNER', id: ID_PRIVATE }] },
      { 7: LESSON },
    ],
    [
      'target is closed (counts, open or closed)',
      { comments: [OWNER] },
      { 7: { ...LESSON, state: 'closed', state_reason: 'completed' } },
    ],
    [
      'target with only the label leerpunt',
      { comments: [OWNER] },
      { 7: { number: 7, labels: [{ name: 'leerpunt' }] } },
    ],
    [
      'comment posted before the closing: all comments count, also the first',
      { comments: [OWNER, { body: 'done, go ahead and close', association: 'OWNER', id: ID_PRIVATE }] },
      { 7: LESSON },
    ],
    [
      'an invalid comment before, a valid one after',
      {
        comments: [
          { body: 'duplicaat van #7', association: 'NONE', id: 1 },
          { body: 'duplicaat van #8', association: 'OWNER', id: ID_PRIVATE },
          OWNER,
        ],
      },
      { 7: LESSON, 8: { number: 8, labels: [{ name: 'bug' }] } },
    ],
  ])('leerlus-bewijs/AC-13: %s', async (_name, source, table) => {
    expect(await verdict(source, table)).toBe('duplicaat');
  });

  test('leerlus-bewijs/AC-13: the target is requested with the number from the comment', async () => {
    const { fetchTarget, requested } = targets({ 7: LESSON });
    await judgeClosing(NR, { prs: [], reason: 'duplicate', comments: [OWNER], accounts: ACCOUNTS }, fetchTarget);
    expect(requested).toContain(7);
  });

  test('leerlus-bewijs/AC-13: a merged PR with a line or an achterhaald comment comes before a duplicate', async () => {
    const pr = { merged: true, body: `## Leerpunt\n\n- #${String(NR)}: trede Check; bewijs test/a.test.ts` };
    expect(await verdict({ prs: [pr], comments: [] }, {})).toBe('bewijs');
    const outdated = { body: 'achterhaald: solved by #520', association: 'OWNER', id: ID_PRIVATE };
    expect(await verdict({ comments: [outdated] }, {})).toBe('achterhaald');
  });
});

describe('leerlus-bewijs/AC-13 does not count: label as in AC-6, the job does not crash', () => {
  test.each([
    ['another closing reason: completed', { reason: 'completed', comments: [OWNER] }, { 7: LESSON }],
    ['another closing reason: not_planned', { reason: 'not_planned', comments: [OWNER] }, { 7: LESSON }],
    ['no closing reason', { reason: '', comments: [OWNER] }, { 7: LESSON }],
    [
      'comment from another author (CONTRIBUTOR)',
      { comments: [{ body: 'duplicaat van #7', association: 'CONTRIBUTOR', id: 2 }] },
      { 7: LESSON },
    ],
    [
      'comment from an author without a tie (NONE)',
      { comments: [{ body: 'duplicaat van #7', association: 'NONE', id: 1 }] },
      { 7: LESSON },
    ],
    [
      'reference to itself',
      { comments: [{ body: `duplicaat van #${String(NR)}`, association: 'OWNER', id: ID_PRIVATE }] },
      { [NR]: LESSON },
    ],
    [
      'target without the label leerpunt',
      { comments: [OWNER] },
      { 7: { number: 7, labels: [{ name: 'bug' }, { name: 'leerpunt-onvolledig' }] } },
    ],
    ['target without labels', { comments: [OWNER] }, { 7: { number: 7, labels: [] } }],
    [
      'target is a PR (field pull_request)',
      { comments: [OWNER] },
      { 7: { ...LESSON, pull_request: { url: 'https://api.github.com/repos/o/r/pulls/7' } } },
    ],
    ['target does not exist (404)', { comments: [OWNER] }, {}],
    [
      'comment does not start with duplicaat van',
      { comments: [{ body: 'see also: duplicaat van #7', association: 'OWNER', id: ID_PRIVATE }] },
      { 7: LESSON },
    ],
    [
      'duplicaat van without #number',
      { comments: [{ body: 'duplicaat van 7', association: 'OWNER', id: ID_PRIVATE }] },
      { 7: LESSON },
    ],
    ['no comments', { comments: [] }, { 7: LESSON }],
  ])('leerlus-bewijs/AC-13: %s', async (_name, source, table) => {
    expect(await verdict(source, table)).toBe('zonder-bewijs');
  });

  test('leerlus-bewijs/AC-13: target 404 gives no error but zonder-bewijs', async () => {
    await expect(verdict({ comments: [OWNER] }, {})).resolves.toBe('zonder-bewijs');
  });
});

describe('leerlus-bewijs/AC-13 label on or off', () => {
  test('leerlus-bewijs/AC-13: verdict duplicaat removes the label, also on issue_comment after the closing', () => {
    expect(stepsFor({ errors: null, verdict: 'duplicaat', reopened: false })).toMatchObject([
      { label: LABEL_WITHOUT_EVIDENCE, on: false, comment: null },
    ]);
    const afterClosing = readEvent(
      {
        action: 'created',
        issue: {
          number: NR,
          state: 'closed',
          state_reason: 'duplicate',
          labels: [{ name: 'leerpunt' }, { name: LABEL_WITHOUT_EVIDENCE }],
        },
      },
      'issue_comment',
    );
    expect(toCheck(afterClosing)).toMatchObject({ close: true });
  });

  test('leerlus-bewijs/AC-13: without evidence the label stays on, as in AC-6', () => {
    expect(stepsFor({ errors: null, verdict: 'zonder-bewijs', reopened: false })).toMatchObject([
      { label: LABEL_WITHOUT_EVIDENCE, on: true },
    ]);
  });
});
