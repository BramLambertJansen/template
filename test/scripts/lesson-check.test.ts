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
} from '../../scripts/kit/lesson.mjs';
import {
  LABEL_INCOMPLETE,
  LABEL_WITHOUT_EVIDENCE,
  readEvent,
  maintenanceRepo,
  stepsFor,
  toCheck,
} from '../../scripts/kit/lesson-check.mjs';

// Issue check for lessons (ADR 0078 point 3, spec leerlus-bewijs AC-5 and AC-6).
const fields = readTemplate(readFileSync('.github/ISSUE_TEMPLATE/lesson.yml', 'utf8'));

// A body as the GitHub form writes it: `### <label>`, empty line, value.
const VALUES: Record<string, string> = {
  Kind: 'Pitfall without a check',
  Source: 'PR #502, second review',
  Cost: '1 extra review round',
  'Generic reproduction': '1. fresh copy\n2. post without pre',
  'Proposed place': 'Check',
  'Template SHA of the app': 'a'.repeat(40),
  Earlier: '_No response_',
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

  test('leerlus-bewijs/AC-5: Earlier may be missing or empty', () => {
    expect(checkBody(body(without('Earlier')), fields)).toEqual([]);
    expect(checkBody(body({ ...VALUES, Earlier: 'eerder: #424' }), fields)).toEqual([]);
  });

  test.each([
    ['heading missing', body(without('Cost')), ['missing: Cost']],
    ['mandatory field empty', body({ ...VALUES, Source: '' }), ['empty: Source']],
    ['_No response_ counts as empty', body({ ...VALUES, Source: '_No response_' }), ['empty: Source']],
    ['free text in Kind', body({ ...VALUES, Kind: 'valkuil' }), ['unknown value for Kind']],
    [
      'free text in the place',
      body({ ...VALUES, 'Proposed place': 'Lintregel of check' }),
      ['unknown value for Proposed place'],
    ],
    [
      'wrong order',
      body(VALUES, ['Source', 'Kind', 'Cost', 'Generic reproduction', 'Proposed place', 'Template SHA of the app']),
      ['order: Source'],
    ],
  ])('leerlus-bewijs/AC-5: %s', (_name, text, errors) => {
    expect(checkBody(text, fields)).toEqual(errors);
  });

  test.each(Object.entries(REAL))('leerlus-bewijs/AC-5: shape of #%s does not follow the template', (_number, text) => {
    expect(checkBody(text, fields)).toEqual(fields.filter((v) => v.mandatory).map((v) => `missing: ${v.label}`));
  });

  test('leerlus-bewijs/AC-5: with errors label on with one comment, without errors label off', () => {
    expect(stepsFor({ errors: ['empty: Source'], verdict: null, reopened: false })).toEqual([
      {
        label: LABEL_INCOMPLETE,
        on: true,
        comment: commentIncomplete(['empty: Source']),
        mark: '<!-- lesson-check:incomplete -->',
      },
    ]);
    expect(stepsFor({ errors: [], verdict: null, reopened: false })).toEqual([
      { label: LABEL_INCOMPLETE, on: false, comment: null, mark: '<!-- lesson-check:incomplete -->' },
    ]);
    expect(commentIncomplete(['empty: Source'])).toBe('This lesson does not follow the template:\n\n- empty: Source');
  });
});

const event = (action: string, issue: Record<string, unknown>) => ({
  action,
  issue: { number: 9, state: 'open', body: '', labels: [{ name: 'lesson' }], ...issue },
});

describe('leerlus-bewijs/AC-5 and AC-6 which event checks what', () => {
  test.each([
    ['issues', 'opened', 'open', { form: true, close: false, reopened: false }],
    ['issues', 'edited', 'open', { form: true, close: false, reopened: false }],
    ['issues', 'labeled', 'open', { form: true, close: false, reopened: false }],
    ['issues', 'reopened', 'open', { form: true, close: false, reopened: true }],
    ['issues', 'closed', 'closed', { form: false, close: true, reopened: false }],
    ['issues', 'labeled', 'closed', { form: true, close: true, reopened: false }],
    ['issue_comment', 'created', 'closed', { form: false, close: true, reopened: false }],
    ['issue_comment', 'created', 'open', { form: false, close: false, reopened: false }],
  ])('leerlus-bewijs/AC-5: %s %s on a %s issue', (...[name, action, state, expected]) => {
    expect(toCheck(readEvent(event(action, { state }), name))).toEqual(expected);
  });

  test('leerlus-bewijs/AC-5: issue without the label lesson: nothing', () => {
    expect(toCheck(readEvent(event('opened', { labels: [{ name: 'bug' }] }), 'issues'))).toEqual({
      form: false,
      close: false,
      reopened: false,
    });
  });

  test('leerlus-bewijs/AC-5: only in the maintenance repo', () => {
    // Not the real gates.json: an app has no `maintenance`.
    expect(maintenanceRepo('{"maintenance":{"repository":"owner/template"}}')).toBe('owner/template');
    expect(maintenanceRepo('{}')).toBeNull();
  });
});

describe('leerlus-bewijs/AC-6 closing with evidence', () => {
  const PR_EVIDENCE = { merged: true, body: '## Lesson\n\n- #9: step Check; evidence test/a.test.ts' };
  // CHANGED (leerlus-bewijs/AC-22, ADR 0101 Revised 2026-11-24): an achterhaald comment counts only from an id in
  // lesson.accounts, no longer on author_association; the rows therefore get an id and the list.
  const ACCOUNTS = [{ id: 282014853, login: 'BramLambertJansen' }];
  const OUTDATED = { body: 'outdated: solved by #520', association: 'OWNER', id: 282014853 };

  test.each([
    ['merged PR with a line', { prs: [PR_EVIDENCE], comments: [] }, 'evidence'],
    ['PR not merged', { prs: [{ ...PR_EVIDENCE, merged: false }], comments: [] }, 'without-evidence'],
    [
      'PR without a line for this number',
      { prs: [{ merged: true, body: '## Lesson\n\n- #8: step Check; evidence test/a.test.ts' }], comments: [] },
      'without-evidence',
    ],
    [
      'gedragsbaseline/AC-6: PR with a baseline: line',
      {
        prs: [{ merged: true, body: '## Lesson\n\n- #9: step Skill; evidence baseline: without 1/3, with 3/3 (opus)' }],
        comments: [],
      },
      'evidence',
    ],
    [
      'gedragsbaseline/AC-6: PR with a geen baseline: line',
      {
        prs: [{ merged: true, body: '## Lesson\n\n- #9: step AGENTS.md; evidence `no baseline: writing habit`' }],
        comments: [],
      },
      'evidence',
    ],
    [
      'gedragsbaseline/AC-6: baseline: with a scenario block in the section',
      {
        prs: [
          {
            merged: true,
            body: '## Lesson\n\n- #9: step Path rule; evidence baseline: without 0/3, with 3/3 (opus)\n\n### Scenario #9\n- Prompt: x',
          },
        ],
        comments: [],
      },
      'evidence',
    ],
    [
      'gedragsbaseline/AC-6: an old PR with geen test: at Skill stays evidence',
      {
        prs: [{ merged: true, body: '## Lesson\n\n- #9: step Skill; evidence no test: only text' }],
        comments: [],
      },
      'evidence',
    ],
    [
      'gedragsbaseline/AC-6: baseline: for another number',
      {
        prs: [{ merged: true, body: '## Lesson\n\n- #8: step Skill; evidence baseline: without 1/3, with 3/3 (opus)' }],
        comments: [],
      },
      'without-evidence',
    ],
    ['no PR (commit on main)', { prs: [], comments: [] }, 'without-evidence'],
    ['achterhaald from the owner', { prs: [], comments: [OUTDATED] }, 'outdated'],
    [
      'achterhaald from a collaborator outside the list',
      { prs: [], comments: [{ ...OUTDATED, association: 'COLLABORATOR', id: 1 }] },
      'without-evidence',
    ],
    [
      'achterhaald from someone else',
      { prs: [], comments: [{ ...OUTDATED, association: 'CONTRIBUTOR', id: 2 }] },
      'without-evidence',
    ],
    ['achterhaald without a reason', { prs: [], comments: [{ ...OUTDATED, body: 'outdated:' }] }, 'without-evidence'],
  ])('leerlus-bewijs/AC-6: %s', (_name, source, verdict) => {
    expect(closingVerdict(9, { ...source, accounts: ACCOUNTS })).toBe(verdict);
  });

  test('leerlus-bewijs/AC-6: without evidence label on with a comment; with evidence, achterhaald or reopened label off', () => {
    expect(stepsFor({ errors: null, verdict: 'without-evidence', reopened: false })).toEqual([
      {
        label: LABEL_WITHOUT_EVIDENCE,
        on: true,
        comment: COMMENT_WITHOUT_EVIDENCE,
        mark: '<!-- lesson-check:without-evidence -->',
      },
    ]);
    for (const verdict of ['evidence', 'outdated'])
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
    ['a test path', 'evidence test/a.test.ts'],
    ['no test', 'evidence no test: test/a.int.test.ts'],
    ['metrics', 'evidence metrics: 90 s → 30 s (CI)'],
    ['baseline', 'evidence baseline: without 1/3, with 3/3 (m)'],
    ['no baseline', 'evidence no baseline: writing habit'],
  ])('leerpunt-bewijs-weg/AC-4: %s counts as evidence', (_name, evidence) => {
    const body = `## Lesson\n\n- #9: step Check; ${evidence}`;
    expect(closingVerdict(9, { prs: [{ merged: true, body }], comments: [] }), body).toBe('evidence');
  });

  test('leerpunt-bewijs-weg/AC-4: the section stops at the next ## heading, not at a ### block', () => {
    const line = (number: number) => `- #${String(number)}: step Check; evidence test/a.test.ts`;
    expect(numbers('## Lesson', line(9), '### Scenario #9', '- Prompt: x', line(10), '## Test', line(11))).toEqual([
      9, 10,
    ]);
    expect(numbers('## Samenvatting', line(9))).toEqual([]);
  });

  test('leerpunt-bewijs-weg/AC-4: a line without step and evidence does not count', () => {
    expect(numbers('## Lesson', '- #9: solved', '- #10: step Check', '- #11: evidence test/a.test.ts')).toEqual([]);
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
