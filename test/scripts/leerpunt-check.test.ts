import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import {
  COMMENT_WITHOUT_EVIDENCE,
  commentIncomplete,
  graphqlData,
  readLessonSection,
  readTemplate,
  closingVerdict,
  checkBody,
} from '../../scripts/kit/leerpunt.mjs';
import {
  LABEL_INCOMPLETE,
  LABEL_WITHOUT_EVIDENCE,
  readEvent,
  maintenanceRepo,
  stepsFor,
  toCheck,
} from '../../scripts/kit/leerpunt-check.mjs';

// Issue check for lessons (ADR 0078 point 3, spec leerlus-bewijs AC-5 and AC-6).
const fields = readTemplate(readFileSync('.github/ISSUE_TEMPLATE/leerpunt.yml', 'utf8'));

// A body as the GitHub form writes it: `### <label>`, empty line, value.
const VALUES: Record<string, string> = {
  Soort: 'Valkuil zonder check',
  Bron: 'PR #502, second review',
  Kosten: '1 extra review round',
  'Generieke reproductie': '1. fresh copy\n2. post without pre',
  'Voorstel voor de plek': 'Check',
  'Template-SHA van de app': 'a'.repeat(40),
  Eerder: '_No response_',
};
const body = (values: Record<string, string> = VALUES, order = fields.map((v) => v.label)) =>
  order
    .filter((label) => label in values)
    .map((label) => `### ${label}\n\n${values[label] ?? ''}`)
    .join('\n\n');
const without = (label: string) => Object.fromEntries(Object.entries(VALUES).filter(([k]) => k !== label));

// Shape of real issues that do not follow the template (shortened): #424 and #500 with `##` headings, #504 with bold
// headings, #487 free text.
const REAL = {
  424: '## What happened\n\nIn #423 `document-status` turned red.\n\n## Cause\n\n`testChangeRisk` counts with a regex.\n\n## Proposal\n\nCount via the AST.',
  487: 'Two findings remained from the follow-up rounds.\n\n**1. `change-email` lacks a maximum email length (PR #93)**\n...',
  500: '## What happened\n\nIn PR #494 three review rounds found workarounds.\n\n## Proposal (for triage)\n\nChoose a limit.\n\n## Safety net\n\n- Tests.',
  504: '**Kind**: pitfall without a check.\n\n**What happened**: in PR #502 a fix claimed fail-closed.\n\n**Lesson**: every branch.',
};

describe('leerlus-bewijs/AC-5 the template', () => {
  test('leerlus-bewijs/AC-5: a body from the form holds, also with CRLF', () => {
    expect(checkBody(body(), fields)).toEqual([]);
    expect(checkBody(body().replaceAll('\n', '\r\n'), fields)).toEqual([]);
  });

  test('leerlus-bewijs/AC-5: Eerder may be missing or empty', () => {
    expect(checkBody(body(without('Eerder')), fields)).toEqual([]);
    expect(checkBody(body({ ...VALUES, Eerder: 'eerder: #424' }), fields)).toEqual([]);
  });

  test.each([
    ['heading missing', body(without('Kosten')), ['missing: Kosten']],
    ['mandatory field empty', body({ ...VALUES, Bron: '' }), ['empty: Bron']],
    ['_No response_ counts as empty', body({ ...VALUES, Bron: '_No response_' }), ['empty: Bron']],
    ['free text in Soort', body({ ...VALUES, Soort: 'valkuil' }), ['unknown value for Soort']],
    [
      'free text in the place',
      body({ ...VALUES, 'Voorstel voor de plek': 'Lintregel of check' }),
      ['unknown value for Voorstel voor de plek'],
    ],
    [
      'wrong order',
      body(VALUES, [
        'Bron',
        'Soort',
        'Kosten',
        'Generieke reproductie',
        'Voorstel voor de plek',
        'Template-SHA van de app',
      ]),
      ['order: Bron'],
    ],
  ])('leerlus-bewijs/AC-5: %s', (_name, text, errors) => {
    expect(checkBody(text, fields)).toEqual(errors);
  });

  test.each(Object.entries(REAL))('leerlus-bewijs/AC-5: shape of #%s does not follow the template', (_number, text) => {
    expect(checkBody(text, fields)).toEqual(fields.filter((v) => v.mandatory).map((v) => `missing: ${v.label}`));
  });

  test('leerlus-bewijs/AC-5: with errors label on with one comment, without errors label off', () => {
    expect(stepsFor({ errors: ['empty: Bron'], verdict: null, reopened: false })).toEqual([
      {
        label: LABEL_INCOMPLETE,
        on: true,
        comment: commentIncomplete(['empty: Bron']),
        mark: '<!-- leerpunt-check:onvolledig -->',
      },
    ]);
    expect(stepsFor({ errors: [], verdict: null, reopened: false })).toEqual([
      { label: LABEL_INCOMPLETE, on: false, comment: null, mark: '<!-- leerpunt-check:onvolledig -->' },
    ]);
    expect(commentIncomplete(['empty: Bron'])).toBe('Dit leerpunt volgt het sjabloon niet:\n\n- empty: Bron');
  });
});

const event = (action: string, issue: Record<string, unknown>) => ({
  action: action,
  issue: { number: 9, state: 'open', body: '', labels: [{ name: 'leerpunt' }], ...issue },
});

describe('leerlus-bewijs/AC-5 and AC-6 which event checks what', () => {
  test.each([
    ['issues', 'opened', 'open', { template: true, close: false, reopened: false }],
    ['issues', 'edited', 'open', { template: true, close: false, reopened: false }],
    ['issues', 'labeled', 'open', { template: true, close: false, reopened: false }],
    ['issues', 'reopened', 'open', { template: true, close: false, reopened: true }],
    ['issues', 'closed', 'closed', { template: false, close: true, reopened: false }],
    ['issues', 'labeled', 'closed', { template: true, close: true, reopened: false }],
    ['issue_comment', 'created', 'closed', { template: false, close: true, reopened: false }],
    ['issue_comment', 'created', 'open', { template: false, close: false, reopened: false }],
  ])('leerlus-bewijs/AC-5: %s %s on a %s issue', (...[name, action, state, expected]) => {
    expect(toCheck(readEvent(event(action, { state }), name))).toEqual(expected);
  });

  test('leerlus-bewijs/AC-5: issue without the label leerpunt: nothing', () => {
    expect(toCheck(readEvent(event('opened', { labels: [{ name: 'bug' }] }), 'issues'))).toEqual({
      template: false,
      close: false,
      reopened: false,
    });
  });

  test('leerlus-bewijs/AC-5: only in the maintenance repo', () => {
    // Not the real gates.json: an app has no `onderhoud`.
    expect(maintenanceRepo('{"onderhoud":{"repository":"eigenaar/template"}}')).toBe('eigenaar/template');
    expect(maintenanceRepo('{}')).toBeNull();
  });
});

describe('leerlus-bewijs/AC-6 closing with evidence', () => {
  const PR_EVIDENCE = { merged: true, body: '## Leerpunt\n\n- #9: trede Check; bewijs test/a.test.ts' };
  // CHANGED (leerlus-bewijs/AC-22, ADR 0101 Revised 2026-11-24): an achterhaald comment counts only from an id in
  // leerpunt.accounts, no longer on author_association; the rows therefore get an id and the list.
  const ACCOUNTS = [{ id: 282014853, login: 'BramLambertJansen' }];
  const OUTDATED = { body: 'achterhaald: solved by #520', association: 'OWNER', id: 282014853 };

  test.each([
    ['merged PR with a line', { prs: [PR_EVIDENCE], comments: [] }, 'bewijs'],
    ['PR not merged', { prs: [{ ...PR_EVIDENCE, merged: false }], comments: [] }, 'zonder-bewijs'],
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
    ['achterhaald from the owner', { prs: [], comments: [OUTDATED] }, 'achterhaald'],
    [
      'achterhaald from a collaborator outside the list',
      { prs: [], comments: [{ ...OUTDATED, association: 'COLLABORATOR', id: 1 }] },
      'zonder-bewijs',
    ],
    [
      'achterhaald from someone else',
      { prs: [], comments: [{ ...OUTDATED, association: 'CONTRIBUTOR', id: 2 }] },
      'zonder-bewijs',
    ],
    ['achterhaald without a reason', { prs: [], comments: [{ ...OUTDATED, body: 'achterhaald:' }] }, 'zonder-bewijs'],
  ])('leerlus-bewijs/AC-6: %s', (_name, source, verdict) => {
    expect(closingVerdict(9, { ...source, accounts: ACCOUNTS })).toBe(verdict);
  });

  test('leerlus-bewijs/AC-6: without evidence label on with a comment; with evidence, achterhaald or reopened label off', () => {
    expect(stepsFor({ errors: null, verdict: 'zonder-bewijs', reopened: false })).toEqual([
      {
        label: LABEL_WITHOUT_EVIDENCE,
        on: true,
        comment: COMMENT_WITHOUT_EVIDENCE,
        mark: '<!-- leerpunt-check:zonder-bewijs -->',
      },
    ]);
    for (const verdict of ['bewijs', 'achterhaald'])
      expect(stepsFor({ errors: null, verdict, reopened: false })).toMatchObject([
        { label: LABEL_WITHOUT_EVIDENCE, on: false },
      ]);
    expect(stepsFor({ errors: [], verdict: null, reopened: true })).toMatchObject([
      { label: LABEL_INCOMPLETE, on: false },
      { label: LABEL_WITHOUT_EVIDENCE, on: false },
    ]);
  });
});

// The cases for `graphqlData` and the bounds of the section moved here from the test of the removed evidence job; the
// issue check reads the closing PRs with this code.
describe('leerpunt-bewijs-weg/AC-4 what the issue check reads from a PR', () => {
  const numbers = (...lines: string[]) => readLessonSection(lines.join('\r\n')).map(({ number }) => number);

  test.each([
    ['a test path', 'bewijs test/a.test.ts', 'evidence test/a.test.ts'],
    ['no test', 'bewijs geen test: test/a.int.test.ts', 'evidence no test: test/a.int.test.ts'],
    ['metrics', 'bewijs meting: 90 s → 30 s (CI)', 'evidence metrics: 90 s → 30 s (CI)'],
    ['baseline', 'bewijs baseline: zonder 1/3, met 3/3 (m)', 'evidence baseline: without 1/3, with 3/3 (m)'],
    ['no baseline', 'bewijs geen baseline: schrijfgedrag', 'evidence no baseline: writing habit'],
  ])('leerpunt-bewijs-weg/AC-4: %s counts as evidence in both languages', (_name, nl, en) => {
    for (const body of [`## Leerpunt\n\n- #9: trede Check; ${nl}`, `## Lesson\n\n- #9: step Check; ${en}`])
      expect(closingVerdict(9, { prs: [{ merged: true, body }], comments: [] }), body).toBe('bewijs');
  });

  test('leerpunt-bewijs-weg/AC-4: the section stops at the next ## heading, not at a ### block', () => {
    const line = (number: number) => `- #${String(number)}: trede Check; bewijs test/a.test.ts`;
    expect(numbers('## Leerpunt', line(9), '### Scenario #9', '- Prompt: x', line(10), '## Test', line(11))).toEqual([
      9, 10,
    ]);
    expect(numbers('## Samenvatting', line(9))).toEqual([]);
  });

  test('leerpunt-bewijs-weg/AC-4: a line without step and evidence does not count', () => {
    expect(numbers('## Leerpunt', '- #9: solved', '- #10: trede Check', '- #11: bewijs test/a.test.ts')).toEqual([]);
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
