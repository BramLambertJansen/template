import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import {
  COMMENT_ZONDER_BEWIJS,
  commentOnvolledig,
  graphqlData,
  leesLeerpuntSectie,
  leesSjabloon,
  sluitOordeel,
  toetsBody,
} from '../../scripts/kit/leerpunt.mjs';
import {
  LABEL_ONVOLLEDIG,
  LABEL_ZONDER_BEWIJS,
  leesGebeurtenis,
  onderhoudRepo,
  stappen,
  teToetsen,
} from '../../scripts/kit/leerpunt-check.mjs';

// Issue check for lessons (ADR 0078 point 3, spec leerlus-bewijs AC-5 and AC-6).
const velden = leesSjabloon(readFileSync('.github/ISSUE_TEMPLATE/leerpunt.yml', 'utf8'));

// A body as the GitHub form writes it: `### <label>`, empty line, value.
const WAARDEN: Record<string, string> = {
  Soort: 'Valkuil zonder check',
  Bron: 'PR #502, second review',
  Kosten: '1 extra review round',
  'Generieke reproductie': '1. fresh copy\n2. post without pre',
  'Voorstel voor de plek': 'Check',
  'Template-SHA van de app': 'a'.repeat(40),
  Eerder: '_No response_',
};
const body = (waarden: Record<string, string> = WAARDEN, volgorde = velden.map((v) => v.label)) =>
  volgorde
    .filter((label) => label in waarden)
    .map((label) => `### ${label}\n\n${waarden[label] ?? ''}`)
    .join('\n\n');
const zonder = (label: string) => Object.fromEntries(Object.entries(WAARDEN).filter(([k]) => k !== label));

// Shape of real issues that do not follow the template (shortened): #424 and #500 with `##` headings, #504 with bold
// headings, #487 free text.
const ECHT = {
  424: '## What happened\n\nIn #423 `document-status` turned red.\n\n## Cause\n\n`testChangeRisk` counts with a regex.\n\n## Proposal\n\nCount via the AST.',
  487: 'Two findings remained from the follow-up rounds.\n\n**1. `change-email` lacks a maximum email length (PR #93)**\n...',
  500: '## What happened\n\nIn PR #494 three review rounds found workarounds.\n\n## Proposal (for triage)\n\nChoose a limit.\n\n## Safety net\n\n- Tests.',
  504: '**Kind**: pitfall without a check.\n\n**What happened**: in PR #502 a fix claimed fail-closed.\n\n**Lesson**: every branch.',
};

describe('leerlus-bewijs/AC-5 the template', () => {
  test('leerlus-bewijs/AC-5: a body from the form holds, also with CRLF', () => {
    expect(toetsBody(body(), velden)).toEqual([]);
    expect(toetsBody(body().replaceAll('\n', '\r\n'), velden)).toEqual([]);
  });

  test('leerlus-bewijs/AC-5: Eerder may be missing or empty', () => {
    expect(toetsBody(body(zonder('Eerder')), velden)).toEqual([]);
    expect(toetsBody(body({ ...WAARDEN, Eerder: 'eerder: #424' }), velden)).toEqual([]);
  });

  test.each([
    ['heading missing', body(zonder('Kosten')), ['missing: Kosten']],
    ['mandatory field empty', body({ ...WAARDEN, Bron: '' }), ['empty: Bron']],
    ['_No response_ counts as empty', body({ ...WAARDEN, Bron: '_No response_' }), ['empty: Bron']],
    ['free text in Soort', body({ ...WAARDEN, Soort: 'valkuil' }), ['unknown value for Soort: valkuil']],
    [
      'free text in the place',
      body({ ...WAARDEN, 'Voorstel voor de plek': 'Lintregel of check' }),
      ['unknown value for Voorstel voor de plek: Lintregel of check'],
    ],
    [
      'wrong order',
      body(WAARDEN, [
        'Bron',
        'Soort',
        'Kosten',
        'Generieke reproductie',
        'Voorstel voor de plek',
        'Template-SHA van de app',
      ]),
      ['order: Bron'],
    ],
  ])('leerlus-bewijs/AC-5: %s', (_naam, tekst, fouten) => {
    expect(toetsBody(tekst, velden)).toEqual(fouten);
  });

  test.each(Object.entries(ECHT))(
    'leerlus-bewijs/AC-5: shape of #%s does not follow the template',
    (_nummer, tekst) => {
      expect(toetsBody(tekst, velden)).toEqual(velden.filter((v) => v.verplicht).map((v) => `missing: ${v.label}`));
    },
  );

  test('leerlus-bewijs/AC-5: with errors label on with one comment, without errors label off', () => {
    expect(stappen({ fouten: ['empty: Bron'], oordeel: null, heropend: false })).toEqual([
      {
        label: LABEL_ONVOLLEDIG,
        aan: true,
        comment: commentOnvolledig(['empty: Bron']),
        merk: '<!-- leerpunt-check:onvolledig -->',
      },
    ]);
    expect(stappen({ fouten: [], oordeel: null, heropend: false })).toEqual([
      { label: LABEL_ONVOLLEDIG, aan: false, comment: null, merk: '<!-- leerpunt-check:onvolledig -->' },
    ]);
    expect(commentOnvolledig(['empty: Bron'])).toBe('Dit leerpunt volgt het sjabloon niet:\n\n- empty: Bron');
  });
});

const event = (actie: string, issue: Record<string, unknown>) => ({
  action: actie,
  issue: { number: 9, state: 'open', body: '', labels: [{ name: 'leerpunt' }], ...issue },
});

describe('leerlus-bewijs/AC-5 and AC-6 which event checks what', () => {
  test.each([
    ['issues', 'opened', 'open', { sjabloon: true, sluiten: false, heropend: false }],
    ['issues', 'edited', 'open', { sjabloon: true, sluiten: false, heropend: false }],
    ['issues', 'labeled', 'open', { sjabloon: true, sluiten: false, heropend: false }],
    ['issues', 'reopened', 'open', { sjabloon: true, sluiten: false, heropend: true }],
    ['issues', 'closed', 'closed', { sjabloon: false, sluiten: true, heropend: false }],
    ['issues', 'labeled', 'closed', { sjabloon: true, sluiten: true, heropend: false }],
    ['issue_comment', 'created', 'closed', { sjabloon: false, sluiten: true, heropend: false }],
    ['issue_comment', 'created', 'open', { sjabloon: false, sluiten: false, heropend: false }],
  ])('leerlus-bewijs/AC-5: %s %s on a %s issue', (...[naam, actie, state, verwacht]) => {
    expect(teToetsen(leesGebeurtenis(event(actie, { state }), naam))).toEqual(verwacht);
  });

  test('leerlus-bewijs/AC-5: issue without the label leerpunt: nothing', () => {
    expect(teToetsen(leesGebeurtenis(event('opened', { labels: [{ name: 'bug' }] }), 'issues'))).toEqual({
      sjabloon: false,
      sluiten: false,
      heropend: false,
    });
  });

  test('leerlus-bewijs/AC-5: only in the maintenance repo', () => {
    // Not the real gates.json: in an app (check:new-resource after app:init) `onderhoud` is gone.
    expect(onderhoudRepo('{"onderhoud":{"repository":"eigenaar/template"}}')).toBe('eigenaar/template');
    expect(onderhoudRepo('{}')).toBeNull();
  });
});

describe('leerlus-bewijs/AC-6 closing with evidence', () => {
  const PR_BEWIJS = { merged: true, body: '## Leerpunt\n\n- #9: trede Check; bewijs test/a.test.ts' };
  // CHANGED (leerlus-bewijs/AC-22, ADR 0101 Revised 2026-11-24): an achterhaald comment counts only from an id in
  // leerpunt.accounts, no longer on author_association; the rows therefore get an id and the list.
  const ACCOUNTS = [{ id: 282014853, login: 'BramLambertJansen' }];
  const ACHTERHAALD = { body: 'achterhaald: solved by #520', association: 'OWNER', id: 282014853 };

  test.each([
    ['merged PR with a line', { prs: [PR_BEWIJS], comments: [] }, 'bewijs'],
    ['PR not merged', { prs: [{ ...PR_BEWIJS, merged: false }], comments: [] }, 'zonder-bewijs'],
    [
      'PR without a line for this number',
      { prs: [{ merged: true, body: '## Leerpunt\n\n- #8: trede Check; bewijs test/a.test.ts' }], comments: [] },
      'zonder-bewijs',
    ],
    [
      'gedragsbaseline/AC-6: PR with a baseline: line',
      {
        prs: [{ merged: true, body: '## Leerpunt\n\n- #9: trede Skill; bewijs baseline: zonder 1/3, met 3/3 (opus)' }],
        comments: [],
      },
      'bewijs',
    ],
    [
      'gedragsbaseline/AC-6: PR with a geen baseline: line',
      {
        prs: [{ merged: true, body: '## Leerpunt\n\n- #9: trede AGENTS.md; bewijs `geen baseline: schrijfgedrag`' }],
        comments: [],
      },
      'bewijs',
    ],
    [
      'gedragsbaseline/AC-6: baseline: with a scenario block in the section',
      {
        prs: [
          {
            merged: true,
            body: '## Leerpunt\n\n- #9: trede Padregel; bewijs baseline: zonder 0/3, met 3/3 (opus)\n\n### Scenario #9\n- Prompt: x',
          },
        ],
        comments: [],
      },
      'bewijs',
    ],
    [
      'gedragsbaseline/AC-6: an old PR with geen test: at Skill stays evidence',
      {
        prs: [{ merged: true, body: '## Leerpunt\n\n- #9: trede Skill; bewijs geen test: only text' }],
        comments: [],
      },
      'bewijs',
    ],
    [
      'gedragsbaseline/AC-6: baseline: for another number',
      {
        prs: [{ merged: true, body: '## Leerpunt\n\n- #8: trede Skill; bewijs baseline: zonder 1/3, met 3/3 (opus)' }],
        comments: [],
      },
      'zonder-bewijs',
    ],
    ['no PR (commit on main)', { prs: [], comments: [] }, 'zonder-bewijs'],
    ['achterhaald from the owner', { prs: [], comments: [ACHTERHAALD] }, 'achterhaald'],
    [
      'achterhaald from a collaborator outside the list',
      { prs: [], comments: [{ ...ACHTERHAALD, association: 'COLLABORATOR', id: 1 }] },
      'zonder-bewijs',
    ],
    [
      'achterhaald from someone else',
      { prs: [], comments: [{ ...ACHTERHAALD, association: 'CONTRIBUTOR', id: 2 }] },
      'zonder-bewijs',
    ],
    [
      'achterhaald without a reason',
      { prs: [], comments: [{ ...ACHTERHAALD, body: 'achterhaald:' }] },
      'zonder-bewijs',
    ],
  ])('leerlus-bewijs/AC-6: %s', (_naam, bron, oordeel) => {
    expect(sluitOordeel(9, { ...bron, accounts: ACCOUNTS })).toBe(oordeel);
  });

  test('leerlus-bewijs/AC-6: without evidence label on with a comment; with evidence, achterhaald or reopened label off', () => {
    expect(stappen({ fouten: null, oordeel: 'zonder-bewijs', heropend: false })).toEqual([
      {
        label: LABEL_ZONDER_BEWIJS,
        aan: true,
        comment: COMMENT_ZONDER_BEWIJS,
        merk: '<!-- leerpunt-check:zonder-bewijs -->',
      },
    ]);
    for (const oordeel of ['bewijs', 'achterhaald'])
      expect(stappen({ fouten: null, oordeel, heropend: false })).toMatchObject([
        { label: LABEL_ZONDER_BEWIJS, aan: false },
      ]);
    expect(stappen({ fouten: [], oordeel: null, heropend: true })).toMatchObject([
      { label: LABEL_ONVOLLEDIG, aan: false },
      { label: LABEL_ZONDER_BEWIJS, aan: false },
    ]);
  });
});

// The cases for `graphqlData` and the bounds of the section moved here from the test of the removed evidence job; the
// issue check reads the closing PRs with this code.
describe('leerpunt-bewijs-weg/AC-4 what the issue check reads from a PR', () => {
  const nummers = (...regels: string[]) => leesLeerpuntSectie(regels.join('\r\n')).map(({ nummer }) => nummer);

  test.each([
    ['a test path', 'bewijs test/a.test.ts', 'evidence test/a.test.ts'],
    ['no test', 'bewijs geen test: test/a.int.test.ts', 'evidence no test: test/a.int.test.ts'],
    ['metrics', 'bewijs meting: 90 s → 30 s (CI)', 'evidence metrics: 90 s → 30 s (CI)'],
    ['baseline', 'bewijs baseline: zonder 1/3, met 3/3 (m)', 'evidence baseline: without 1/3, with 3/3 (m)'],
    ['no baseline', 'bewijs geen baseline: schrijfgedrag', 'evidence no baseline: writing habit'],
  ])('leerpunt-bewijs-weg/AC-4: %s counts as evidence in both languages', (_naam, nl, en) => {
    for (const body of [`## Leerpunt\n\n- #9: trede Check; ${nl}`, `## Lesson\n\n- #9: step Check; ${en}`])
      expect(sluitOordeel(9, { prs: [{ merged: true, body }], comments: [] }), body).toBe('bewijs');
  });

  test('leerpunt-bewijs-weg/AC-4: the section stops at the next ## heading, not at a ### block', () => {
    const regel = (nummer: number) => `- #${String(nummer)}: trede Check; bewijs test/a.test.ts`;
    expect(nummers('## Leerpunt', regel(9), '### Scenario #9', '- Prompt: x', regel(10), '## Test', regel(11))).toEqual(
      [9, 10],
    );
    expect(nummers('## Samenvatting', regel(9))).toEqual([]);
  });

  test('leerpunt-bewijs-weg/AC-4: a line without step and evidence does not count', () => {
    expect(nummers('## Leerpunt', '- #9: solved', '- #10: trede Check', '- #11: bewijs test/a.test.ts')).toEqual([]);
  });

  test('leerpunt-bewijs-weg/AC-4: a GraphQL answer with errors or without the asked data throws', () => {
    expect(() =>
      graphqlData({ data: { repository: null }, errors: [{ message: 'Resource not accessible' }] }, ['repository']),
    ).toThrow(/Resource not accessible/);
    expect(() => graphqlData({ data: { repository: { issue: null } } }, ['repository', 'issue'])).toThrow(/no issue/);
    const data = { repository: { issue: { number: 9 } } };
    expect(graphqlData({ data }, ['repository', 'issue'])).toEqual(data);
  });
});
