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

describe('leerlus-bewijs/AC-13 de sluitreden komt uit de payload', () => {
  test.each([
    { naam: 'issues', actie: 'closed', reden: 'duplicate' },
    { naam: 'issues', actie: 'closed', reden: 'completed' },
    { naam: 'issues', actie: 'closed', reden: 'not_planned' },
    { naam: 'issue_comment', actie: 'created', reden: 'duplicate' },
  ])('leerlus-bewijs/AC-13: $naam $actie met state_reason $reden uit de payload', ({ naam, actie, reden }) => {
    const event = {
      action: actie,
      issue: { number: NR, state: 'closed', state_reason: reden, body: '', labels: [{ name: 'leerpunt' }] },
    };
    expect(leesGebeurtenis(event, naam)).toMatchObject({ reden });
  });

  test('leerlus-bewijs/AC-13: zonder state_reason is de reden leeg', () => {
    const event = {
      action: 'closed',
      issue: { number: NR, state: 'closed', body: '', labels: [{ name: 'leerpunt' }] },
    };
    expect(leesGebeurtenis(event, 'issues')).toMatchObject({ reden: '' });
  });

  test('leerlus-bewijs/AC-13: een comment op een gesloten leerpunt en het sluiten zelf toetsen het sluitbewijs', () => {
    const issue = { number: NR, state: 'closed', labels: [{ name: 'leerpunt' }] };
    expect(teToetsen(leesGebeurtenis({ action: 'created', issue }, 'issue_comment'))).toMatchObject({ sluiten: true });
    expect(teToetsen(leesGebeurtenis({ action: 'closed', issue }, 'issues'))).toMatchObject({ sluiten: true });
  });
});

describe('leerlus-bewijs/AC-13 duplicaat telt als bewijs', () => {
  test.each([
    ['owner, doel is een leerpunt', { comments: [OWNER] }, { 7: LEERPUNT }],
    [
      'werkaccount uit de lijst (MEMBER)',
      { comments: [{ body: 'duplicaat van #7', association: 'MEMBER', id: ID_WERK }] },
      { 7: LEERPUNT },
    ],
    [
      'werkaccount uit de lijst (COLLABORATOR)',
      { comments: [{ body: 'duplicaat van #7', association: 'COLLABORATOR', id: ID_WERK }] },
      { 7: LEERPUNT },
    ],
    [
      'tekst na de verwijzing',
      { comments: [{ body: 'duplicaat van #7: zelfde reproductie', association: 'OWNER', id: ID_PRIVE }] },
      { 7: LEERPUNT },
    ],
    [
      'doel is gesloten (telt, open of dicht)',
      { comments: [OWNER] },
      { 7: { ...LEERPUNT, state: 'closed', state_reason: 'completed' } },
    ],
    ['doel met alleen het label leerpunt', { comments: [OWNER] }, { 7: { number: 7, labels: [{ name: 'leerpunt' }] } }],
    [
      'comment vóór het sluiten geplaatst: alle comments tellen, ook de eerste',
      { comments: [OWNER, { body: 'klaar, sluit maar', association: 'OWNER', id: ID_PRIVE }] },
      { 7: LEERPUNT },
    ],
    [
      'een ongeldige comment ervoor, een geldige erna',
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

  test('leerlus-bewijs/AC-13: het doel wordt opgevraagd met het nummer uit de comment', async () => {
    const { haalDoel, aangevraagd } = doelen({ 7: LEERPUNT });
    await beoordeelSluiting(NR, { prs: [], reden: 'duplicate', comments: [OWNER], accounts: ACCOUNTS }, haalDoel);
    expect(aangevraagd).toContain(7);
  });

  test('leerlus-bewijs/AC-13: een gemergde PR met regel of een achterhaald-comment gaat voor een duplicaat', async () => {
    const pr = { merged: true, body: `## Leerpunt\n\n- #${String(NR)}: trede Check; bewijs test/a.test.ts` };
    expect(await oordeel({ prs: [pr], comments: [] }, {})).toBe('bewijs');
    const achterhaald = { body: 'achterhaald: opgelost door #520', association: 'OWNER', id: ID_PRIVE };
    expect(await oordeel({ comments: [achterhaald] }, {})).toBe('achterhaald');
  });
});

describe('leerlus-bewijs/AC-13 telt niet: label zoals AC-6, de job crasht niet', () => {
  test.each([
    ['andere sluitreden: completed', { reden: 'completed', comments: [OWNER] }, { 7: LEERPUNT }],
    ['andere sluitreden: not_planned', { reden: 'not_planned', comments: [OWNER] }, { 7: LEERPUNT }],
    ['geen sluitreden', { reden: '', comments: [OWNER] }, { 7: LEERPUNT }],
    [
      'comment van een andere auteur (CONTRIBUTOR)',
      { comments: [{ body: 'duplicaat van #7', association: 'CONTRIBUTOR', id: 2 }] },
      { 7: LEERPUNT },
    ],
    [
      'comment van een auteur zonder band (NONE)',
      { comments: [{ body: 'duplicaat van #7', association: 'NONE', id: 1 }] },
      { 7: LEERPUNT },
    ],
    [
      'verwijzing naar zichzelf',
      { comments: [{ body: `duplicaat van #${String(NR)}`, association: 'OWNER', id: ID_PRIVE }] },
      { [NR]: LEERPUNT },
    ],
    [
      'doel zonder label leerpunt',
      { comments: [OWNER] },
      { 7: { number: 7, labels: [{ name: 'bug' }, { name: 'leerpunt-onvolledig' }] } },
    ],
    ['doel zonder labels', { comments: [OWNER] }, { 7: { number: 7, labels: [] } }],
    [
      'doel is een PR (veld pull_request)',
      { comments: [OWNER] },
      { 7: { ...LEERPUNT, pull_request: { url: 'https://api.github.com/repos/o/r/pulls/7' } } },
    ],
    ['doel bestaat niet (404)', { comments: [OWNER] }, {}],
    [
      'comment begint niet met duplicaat van',
      { comments: [{ body: 'zie ook: duplicaat van #7', association: 'OWNER', id: ID_PRIVE }] },
      { 7: LEERPUNT },
    ],
    [
      'duplicaat van zonder #nummer',
      { comments: [{ body: 'duplicaat van 7', association: 'OWNER', id: ID_PRIVE }] },
      { 7: LEERPUNT },
    ],
    ['geen comments', { comments: [] }, { 7: LEERPUNT }],
  ])('leerlus-bewijs/AC-13: %s', async (_naam, bron, tabel) => {
    expect(await oordeel(bron, tabel)).toBe('zonder-bewijs');
  });

  test('leerlus-bewijs/AC-13: doel 404 geeft geen fout maar zonder-bewijs', async () => {
    await expect(oordeel({ comments: [OWNER] }, {})).resolves.toBe('zonder-bewijs');
  });
});

describe('leerlus-bewijs/AC-13 label aan of uit', () => {
  test('leerlus-bewijs/AC-13: oordeel duplicaat haalt het label weg, ook op issue_comment na het sluiten', () => {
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

  test('leerlus-bewijs/AC-13: zonder bewijs blijft het label aan, zoals in AC-6', () => {
    expect(stappen({ fouten: null, oordeel: 'zonder-bewijs', heropend: false })).toMatchObject([
      { label: LABEL_ZONDER_BEWIJS, aan: true },
    ]);
  });
});
