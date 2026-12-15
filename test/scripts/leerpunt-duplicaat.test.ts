import { describe, expect, test } from 'vitest';
import * as check from '../../scripts/kit/leerpunt-check.mjs';
import { LABEL_ZONDER_BEWIJS, leesGebeurtenis, stappen, teToetsen } from '../../scripts/kit/leerpunt-check.mjs';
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
const beoordeelSluiting = (...args: unknown[]) => Promise.resolve(exported(check, 'beoordeelSluiting')(...args));

const NR = 9;
const LEERPUNT = { number: 7, labels: [{ name: 'leerpunt' }, { name: 'leerpunt-onvolledig' }] };
// CHANGED (leerlus-bewijs/AC-22, ADR 0101 Revised 2026-11-24): a duplicate comment counts only from an id in
// leerpunt.accounts, no longer on author_association; comments get an id and the source gets the list.
const ID_PRIVE = 282014853;
const ID_WERK = 194213038;
const ACCOUNTS = [
  { id: ID_PRIVE, login: 'BramLambertJansen' },
  { id: ID_WERK, login: 'Jan-Bramsen' },
];
const OWNER = { body: 'duplicaat van #7', association: 'OWNER', id: ID_PRIVE };

/** A target lookup without network: number → REST body or null (404); an unknown number is a 404. */
function doelen(tabel: Record<number, unknown>) {
  const aangevraagd: number[] = [];
  const haalDoel = (nummer: number): Promise<unknown> => {
    aangevraagd.push(nummer);
    return Promise.resolve(tabel[nummer] ?? null);
  };
  return { haalDoel, aangevraagd };
}

const oordeel = async (
  bron: { reden?: string; comments: unknown[]; prs?: unknown[] },
  tabel: Record<number, unknown>,
) => beoordeelSluiting(NR, { prs: [], reden: 'duplicate', accounts: ACCOUNTS, ...bron }, doelen(tabel).haalDoel);

describe('leerlus-bewijs/AC-13 the closing reason comes from the payload', () => {
  test.each([
    { naam: 'issues', actie: 'closed', reden: 'duplicate' },
    { naam: 'issues', actie: 'closed', reden: 'completed' },
    { naam: 'issues', actie: 'closed', reden: 'not_planned' },
    { naam: 'issue_comment', actie: 'created', reden: 'duplicate' },
  ])('leerlus-bewijs/AC-13: $naam $actie with state_reason $reden from the payload', ({ naam, actie, reden }) => {
    const event = {
      action: actie,
      issue: { number: NR, state: 'closed', state_reason: reden, body: '', labels: [{ name: 'leerpunt' }] },
    };
    expect(leesGebeurtenis(event, naam)).toMatchObject({ reden });
  });

  test('leerlus-bewijs/AC-13: without state_reason the reason is empty', () => {
    const event = {
      action: 'closed',
      issue: { number: NR, state: 'closed', body: '', labels: [{ name: 'leerpunt' }] },
    };
    expect(leesGebeurtenis(event, 'issues')).toMatchObject({ reden: '' });
  });

  test('leerlus-bewijs/AC-13: a comment on a closed lesson and the closing itself check the closing evidence', () => {
    const issue = { number: NR, state: 'closed', labels: [{ name: 'leerpunt' }] };
    expect(teToetsen(leesGebeurtenis({ action: 'created', issue }, 'issue_comment'))).toMatchObject({ sluiten: true });
    expect(teToetsen(leesGebeurtenis({ action: 'closed', issue }, 'issues'))).toMatchObject({ sluiten: true });
  });
});

describe('leerlus-bewijs/AC-13 a duplicate counts as evidence', () => {
  test.each([
    ['owner, target is a lesson', { comments: [OWNER] }, { 7: LEERPUNT }],
    [
      'work account from the list (MEMBER)',
      { comments: [{ body: 'duplicaat van #7', association: 'MEMBER', id: ID_WERK }] },
      { 7: LEERPUNT },
    ],
    [
      'work account from the list (COLLABORATOR)',
      { comments: [{ body: 'duplicaat van #7', association: 'COLLABORATOR', id: ID_WERK }] },
      { 7: LEERPUNT },
    ],
    [
      'text after the reference',
      { comments: [{ body: 'duplicaat van #7: same reproduction', association: 'OWNER', id: ID_PRIVE }] },
      { 7: LEERPUNT },
    ],
    [
      'target is closed (counts, open or closed)',
      { comments: [OWNER] },
      { 7: { ...LEERPUNT, state: 'closed', state_reason: 'completed' } },
    ],
    [
      'target with only the label leerpunt',
      { comments: [OWNER] },
      { 7: { number: 7, labels: [{ name: 'leerpunt' }] } },
    ],
    [
      'comment posted before the closing: all comments count, also the first',
      { comments: [OWNER, { body: 'done, go ahead and close', association: 'OWNER', id: ID_PRIVE }] },
      { 7: LEERPUNT },
    ],
    [
      'an invalid comment before, a valid one after',
      {
        comments: [
          { body: 'duplicaat van #7', association: 'NONE', id: 1 },
          { body: 'duplicaat van #8', association: 'OWNER', id: ID_PRIVE },
          OWNER,
        ],
      },
      { 7: LEERPUNT, 8: { number: 8, labels: [{ name: 'bug' }] } },
    ],
  ])('leerlus-bewijs/AC-13: %s', async (_naam, bron, tabel) => {
    expect(await oordeel(bron, tabel)).toBe('duplicaat');
  });

  test('leerlus-bewijs/AC-13: the target is requested with the number from the comment', async () => {
    const { haalDoel, aangevraagd } = doelen({ 7: LEERPUNT });
    await beoordeelSluiting(NR, { prs: [], reden: 'duplicate', comments: [OWNER], accounts: ACCOUNTS }, haalDoel);
    expect(aangevraagd).toContain(7);
  });

  test('leerlus-bewijs/AC-13: a merged PR with a line or an achterhaald comment comes before a duplicate', async () => {
    const pr = { merged: true, body: `## Leerpunt\n\n- #${String(NR)}: trede Check; bewijs test/a.test.ts` };
    expect(await oordeel({ prs: [pr], comments: [] }, {})).toBe('bewijs');
    const achterhaald = { body: 'achterhaald: solved by #520', association: 'OWNER', id: ID_PRIVE };
    expect(await oordeel({ comments: [achterhaald] }, {})).toBe('achterhaald');
  });
});

describe('leerlus-bewijs/AC-13 does not count: label as in AC-6, the job does not crash', () => {
  test.each([
    ['another closing reason: completed', { reden: 'completed', comments: [OWNER] }, { 7: LEERPUNT }],
    ['another closing reason: not_planned', { reden: 'not_planned', comments: [OWNER] }, { 7: LEERPUNT }],
    ['no closing reason', { reden: '', comments: [OWNER] }, { 7: LEERPUNT }],
    [
      'comment from another author (CONTRIBUTOR)',
      { comments: [{ body: 'duplicaat van #7', association: 'CONTRIBUTOR', id: 2 }] },
      { 7: LEERPUNT },
    ],
    [
      'comment from an author without a tie (NONE)',
      { comments: [{ body: 'duplicaat van #7', association: 'NONE', id: 1 }] },
      { 7: LEERPUNT },
    ],
    [
      'reference to itself',
      { comments: [{ body: `duplicaat van #${String(NR)}`, association: 'OWNER', id: ID_PRIVE }] },
      { [NR]: LEERPUNT },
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
      { 7: { ...LEERPUNT, pull_request: { url: 'https://api.github.com/repos/o/r/pulls/7' } } },
    ],
    ['target does not exist (404)', { comments: [OWNER] }, {}],
    [
      'comment does not start with duplicaat van',
      { comments: [{ body: 'see also: duplicaat van #7', association: 'OWNER', id: ID_PRIVE }] },
      { 7: LEERPUNT },
    ],
    [
      'duplicaat van without #number',
      { comments: [{ body: 'duplicaat van 7', association: 'OWNER', id: ID_PRIVE }] },
      { 7: LEERPUNT },
    ],
    ['no comments', { comments: [] }, { 7: LEERPUNT }],
  ])('leerlus-bewijs/AC-13: %s', async (_naam, bron, tabel) => {
    expect(await oordeel(bron, tabel)).toBe('zonder-bewijs');
  });

  test('leerlus-bewijs/AC-13: target 404 gives no error but zonder-bewijs', async () => {
    await expect(oordeel({ comments: [OWNER] }, {})).resolves.toBe('zonder-bewijs');
  });
});

describe('leerlus-bewijs/AC-13 label on or off', () => {
  test('leerlus-bewijs/AC-13: verdict duplicaat removes the label, also on issue_comment after the closing', () => {
    expect(stappen({ fouten: null, oordeel: 'duplicaat', heropend: false })).toMatchObject([
      { label: LABEL_ZONDER_BEWIJS, aan: false, comment: null },
    ]);
    const naSluiten = leesGebeurtenis(
      {
        action: 'created',
        issue: {
          number: NR,
          state: 'closed',
          state_reason: 'duplicate',
          labels: [{ name: 'leerpunt' }, { name: LABEL_ZONDER_BEWIJS }],
        },
      },
      'issue_comment',
    );
    expect(teToetsen(naSluiten)).toMatchObject({ sluiten: true });
  });

  test('leerlus-bewijs/AC-13: without evidence the label stays on, as in AC-6', () => {
    expect(stappen({ fouten: null, oordeel: 'zonder-bewijs', heropend: false })).toMatchObject([
      { label: LABEL_ZONDER_BEWIJS, aan: true },
    ]);
  });
});
