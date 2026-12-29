import { describe, expect, test } from 'vitest';
import * as check from '../../scripts/kit/leerpunt-check.mjs';
import { LABEL_WITHOUT_EVIDENCE, stepsFor } from '../../scripts/kit/leerpunt-check.mjs';
import { exported } from '../rails/template-repo-kit';

// Spec leerlus-bewijs AC-20, ADR 0109 (Gevolgen, OV-5): a closing with reason `completed` and a valid `opgelost:`
// comment counts as evidence. The tester fixes the following extension of scripts/kit/leerpunt-check.mjs (the
// developer builds it):
//
//   leesOpgelost(body: string): { soort: 'pr' | 'commit' | 'adr', waarde: string }[] | null
//     Pure. `null` if the comment does not match `^\s*opgelost:\s*<lijst>\s*$` (case-insensitive for `opgelost:`);
//     else the references in order: `#834` → { pr, '834' }, 7 to 40 lowercase hex → { commit, <sha> },
//     `ADR 0100` → { adr, '0100' }.
//     Any other shape, an empty list or an empty element (`#1,,#2`, `#1,`) makes the whole comment invalid (`null`).
//   beoordeelOpgelost(nummer, bron, haalPr): Promise<'opgelost' | 'zonder-bewijs'>
//     bron   = { reden, comments, standaardBranch, accounts } (comments as with `beoordeelSluiting`:
//              { body, association, id })
//     haalPr(prnummer) = Promise of the REST body of `repos/<repo>/pulls/<prnummer>` (`merged`, `base.ref`), or
//              `null` on 404/410 (the number is an issue or does not exist). No network in the test.
//     'opgelost' only with reason `completed` and at least one comment from OWNER/MEMBER/COLLABORATOR of which ALL
//     references are valid: every `#<nr>` is merged (`merged === true`) with `base.ref === standaardBranch`; commit
//     and ADR only on shape.
//     With another reason it does not call `haalPr`. Never throws on `null`. The caller (main) calls it only when
//     `beoordeelSluiting` gave 'zonder-bewijs' (evidence and achterhaald take precedence); `stappen` turns the label
//     off on 'opgelost'.
const readResolved = (...args: unknown[]) => exported(check, 'leesOpgelost')(...args);
const judgeResolved = (...args: unknown[]) => Promise.resolve(exported(check, 'beoordeelOpgelost')(...args));
const judgeClosing = (...args: unknown[]) => Promise.resolve(exported(check, 'beoordeelSluiting')(...args));

const NR = 9;
const OWNER = 'OWNER';
const PR_OK = { merged: true, base: { ref: 'main' } };

const pr = (nr: string) => ({ kind: 'pr', value: nr });
const commit = (sha: string) => ({ kind: 'commit', value: sha });
const adr = (nnnn: string) => ({ kind: 'adr', value: nnnn });

/** A PR lookup without network: number → REST body or null (404). */
function prs(table: Record<number, unknown>) {
  const requested: number[] = [];
  const fetchPr = (number: number): Promise<unknown> => {
    requested.push(number);
    return Promise.resolve(table[number] ?? null);
  };
  return { fetchPr, requested };
}

// CHANGED (leerlus-bewijs/AC-22, ADR 0101 Revised 2026-11-24): an opgelost comment counts only from an id in
// leerpunt.accounts, no longer on author_association; comments get an id and the source gets the list.
const ID_PRIVATE = 282014853;
const ID_WORK = 194213038;
const ACCOUNTS = [
  { id: ID_PRIVATE, login: 'BramLambertJansen' },
  { id: ID_WORK, login: 'Jan-Bramsen' },
];
type Source = {
  reason?: string;
  defaultBranch?: string;
  comments: { body: string; association: string; id: number }[];
};
const verdict = (source: Source, table: Record<number, unknown> = {}) =>
  judgeResolved(NR, { reason: 'completed', defaultBranch: 'main', accounts: ACCOUNTS, ...source }, prs(table).fetchPr);
const comment = (body: string, association = OWNER, id = association === OWNER ? ID_PRIVATE : 1) => ({
  body,
  association,
  id,
});

describe('leerlus-bewijs/AC-20 the opgelost comment: shape of the list', () => {
  test.each([
    ['one PR', 'opgelost: #834', [pr('834')]],
    ['one commit (7 hex)', 'opgelost: abc1234', [commit('abc1234')]],
    ['one commit (40 hex)', `opgelost: ${'a1b2c3d4e5'.repeat(4)}`, [commit('a1b2c3d4e5'.repeat(4))]],
    ['commit of digits only (7)', 'opgelost: 1234567', [commit('1234567')]],
    ['one ADR', 'opgelost: ADR 0100', [adr('0100')]],
    ['list with all forms', 'opgelost: ADR 0100, #834, abc1234', [adr('0100'), pr('834'), commit('abc1234')]],
    ['two PRs without a space after the comma', 'opgelost: #1,#2', [pr('1'), pr('2')]],
    ['whitespace around the comma', 'opgelost: #1 , #2 ,  ADR 0007', [pr('1'), pr('2'), adr('0007')]],
    ['whitespace at the end', 'opgelost: #834   ', [pr('834')]],
    ['newline at the end', 'opgelost: #834\n', [pr('834')]],
    ['case-insensitive: Opgelost:', 'Opgelost: #834', [pr('834')]],
    ['case-insensitive: OPGELOST:', 'OPGELOST: ADR 0100', [adr('0100')]],
    ['leading whitespace', '  \n  opgelost: #834', [pr('834')]],
  ])('leerlus-bewijs/AC-20: valid, %s', (_name, body, expected) => {
    expect(readResolved(body)).toStrictEqual(expected);
  });

  test.each([
    ['text after the list', 'opgelost: #834 (fix rolhek)'],
    ['text after an ADR', 'opgelost: ADR 0100 and more'],
    ['capitals in hex', 'opgelost: ABC1234'],
    ['mixed capitals in hex', 'opgelost: abc123D'],
    ['hex too short (6)', 'opgelost: abc123'],
    ['hex too long (41)', `opgelost: ${'a'.repeat(41)}`],
    ['hex with a non-hex character', 'opgelost: abc123g'],
    ['ADR with 3 digits', 'opgelost: ADR 109'],
    ['ADR with 5 digits', 'opgelost: ADR 01000'],
    ['ADR without a number', 'opgelost: ADR'],
    ['#nr with letters', 'opgelost: #12abc'],
    ['# without a number', 'opgelost: #'],
    ['PR as a URL', 'opgelost: https://github.com/o/r/pull/834'],
    ['empty list', 'opgelost:'],
    ['only whitespace', 'opgelost:   '],
    ['empty element in the middle', 'opgelost: #1,,#2'],
    ['comma at the end', 'opgelost: #1,'],
    ['leading comma', 'opgelost: ,#1'],
    ['one invalid in the list', 'opgelost: #834, ADR 109'],
    ['words without a comma', 'opgelost: #1 #2'],
    ['another prefix', 'achterhaald: #834'],
    ['prefix not at the start', 'see opgelost: #834'],
    ['no colon', 'opgelost #834'],
    ['duplicate form', 'duplicaat van #7'],
    ['empty body', ''],
  ])('leerlus-bewijs/AC-20: invalid, %s', (_name, body) => {
    expect(readResolved(body)).toBeNull();
  });
});

describe('leerlus-bewijs/AC-20 counts as evidence', () => {
  test.each([
    ['a merged PR on the default branch', [comment('opgelost: #834')], { 834: PR_OK }],
    ['only a commit: no lookup needed', [comment('opgelost: abc1234')], {}],
    ['only an ADR: no lookup needed', [comment('opgelost: ADR 0100')], {}],
    ['PR and ADR, both valid', [comment('opgelost: ADR 0100, #834')], { 834: PR_OK }],
    ['two merged PRs and a commit', [comment('opgelost: #1, #2, abc1234')], { 1: PR_OK, 2: PR_OK }],
    ['work account from the list (MEMBER)', [comment('opgelost: #834', 'MEMBER', ID_WORK)], { 834: PR_OK }],
    ['work account from the list (COLLABORATOR)', [comment('opgelost: #834', 'COLLABORATOR', ID_WORK)], { 834: PR_OK }],
    ['case-insensitive with leading whitespace', [comment('  OPGELOST: #834')], { 834: PR_OK }],
    [
      'an invalid comment before, a valid one after',
      [comment('opgelost: #834 (fix)'), comment('opgelost: #834')],
      { 834: PR_OK },
    ],
    [
      'a valid comment between ordinary comments',
      [comment('see my previous one'), comment('opgelost: ADR 0100'), comment('done')],
      {},
    ],
  ])('leerlus-bewijs/AC-20: %s', async (_name, comments, table) => {
    expect(await verdict({ comments }, table)).toBe('opgelost');
  });

  test('leerlus-bewijs/AC-20: the default branch comes from the source, not hard-coded "main"', async () => {
    const trunk = { merged: true, base: { ref: 'trunk' } };
    expect(await verdict({ comments: [comment('opgelost: #834')], defaultBranch: 'trunk' }, { 834: trunk })).toBe(
      'opgelost',
    );
  });

  test('leerlus-bewijs/AC-20: every #<nr> is looked up with the PR number from the comment; commit and ADR are not', async () => {
    const { fetchPr, requested } = prs({ 1: PR_OK, 2: PR_OK });
    await judgeResolved(
      NR,
      {
        reason: 'completed',
        defaultBranch: 'main',
        accounts: ACCOUNTS,
        comments: [comment('opgelost: #1, ADR 0100, abc1234, #2')],
      },
      fetchPr,
    );
    expect([...requested].sort()).toStrictEqual([1, 2]);
  });
});

describe('leerlus-bewijs/AC-20 does not count: label as in AC-6, the job does not crash', () => {
  test.each([
    ['a PR that is not merged', [comment('opgelost: #834')], { 834: { merged: false, base: { ref: 'main' } } }],
    ['a PR without the field merged', [comment('opgelost: #834')], { 834: { base: { ref: 'main' } } }],
    ['a PR merged into another base', [comment('opgelost: #834')], { 834: { merged: true, base: { ref: 'dev' } } }],
    ['a PR without a base', [comment('opgelost: #834')], { 834: { merged: true } }],
    ['a #<nr> that is an issue or does not exist (404)', [comment('opgelost: #834')], {}],
    [
      'one valid and one unmerged PR in the list',
      [comment('opgelost: #1, #2')],
      { 1: PR_OK, 2: { merged: false, base: { ref: 'main' } } },
    ],
    ['a valid ADR and a PR that gives 404', [comment('opgelost: ADR 0100, #834')], {}],
    ['one invalid reference in the list', [comment('opgelost: #834, ADR 109')], { 834: PR_OK }],
    ['text after the list', [comment('opgelost: #834 (fix rolhek)')], { 834: PR_OK }],
    ['hex with capitals', [comment('opgelost: ABC1234')], {}],
    ['an empty list', [comment('opgelost:')], {}],
    ['comment from CONTRIBUTOR', [comment('opgelost: ADR 0100', 'CONTRIBUTOR')], {}],
    ['comment from NONE (also a bot)', [comment('opgelost: ADR 0100', 'NONE')], {}],
    ['comment from FIRST_TIME_CONTRIBUTOR', [comment('opgelost: ADR 0100', 'FIRST_TIME_CONTRIBUTOR')], {}],
    ['comment without association', [comment('opgelost: ADR 0100', '')], {}],
    ['no comments', [], {}],
    ['only other comments', [comment('see #834'), comment('achterhaald: done')], { 834: PR_OK }],
  ])('leerlus-bewijs/AC-20: %s', async (_name, comments, table) => {
    await expect(verdict({ comments }, table)).resolves.toBe('zonder-bewijs');
  });

  test.each(['', 'not_planned', 'duplicate', 'Completed'])(
    'leerlus-bewijs/AC-20: closing reason "%s": the branch is not used and haalPr is not called',
    async (reason) => {
      const { fetchPr, requested } = prs({ 834: PR_OK });
      const outcome = await judgeResolved(
        NR,
        { reason, defaultBranch: 'main', accounts: ACCOUNTS, comments: [comment('opgelost: #834')] },
        fetchPr,
      );
      expect(outcome).toBe('zonder-bewijs');
      expect(requested).toStrictEqual([]);
    },
  );
});

describe('leerlus-bewijs/AC-20 label on or off; AC-6 and AC-13 unchanged', () => {
  test('leerlus-bewijs/AC-20: verdict opgelost removes the label, without a comment', () => {
    expect(stepsFor({ errors: null, verdict: 'opgelost', reopened: false })).toMatchObject([
      { label: LABEL_WITHOUT_EVIDENCE, on: false, comment: null },
    ]);
  });

  test('leerlus-bewijs/AC-20: without evidence the label stays on, as in AC-6', () => {
    expect(stepsFor({ errors: null, verdict: 'zonder-bewijs', reopened: false })).toMatchObject([
      { label: LABEL_WITHOUT_EVIDENCE, on: true },
    ]);
  });

  test('leerlus-bewijs/AC-6: beoordeelSluiting does not know the opgelost branch: completed with an opgelost comment stays zonder-bewijs', async () => {
    const source = { prs: [], reason: 'completed', accounts: ACCOUNTS, comments: [comment('opgelost: ADR 0100')] };
    await expect(judgeClosing(NR, source, () => Promise.resolve(null))).resolves.toBe('zonder-bewijs');
  });

  test('leerlus-bewijs/AC-6: a merged PR with a ## Leerpunt line and an achterhaald comment still come first', async () => {
    const line = { merged: true, body: `## Leerpunt\n\n- #${String(NR)}: trede Check; bewijs test/a.test.ts` };
    const queryNothing = () => Promise.resolve(null);
    await expect(
      judgeClosing(NR, { prs: [line], reason: 'completed', accounts: ACCOUNTS, comments: [] }, queryNothing),
    ).resolves.toBe('bewijs');
    const outdated = comment('achterhaald: solved by #520');
    await expect(
      judgeClosing(NR, { prs: [], reason: 'completed', accounts: ACCOUNTS, comments: [outdated] }, queryNothing),
    ).resolves.toBe('achterhaald');
  });

  test('leerlus-bewijs/AC-13: a duplicate closing stays duplicaat', async () => {
    const target = { number: 7, labels: [{ name: 'leerpunt' }] };
    const source = { prs: [], reason: 'duplicate', accounts: ACCOUNTS, comments: [comment('duplicaat van #7')] };
    await expect(judgeClosing(NR, source, () => Promise.resolve(target))).resolves.toBe('duplicaat');
  });
});
