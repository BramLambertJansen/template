import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence.ts';

// Spec reviewer-signals (ticket 23): the reviewer answers every non-zero `## Signals` line; the manual evasion list of
// the checklist is gone because the signals exist.
const DOC = 'docs/operations/review-checklists.md';
const REVIEWER = '.claude/agents/reviewer.md';
const DOORLOOP = 'docs/operations/agent-doorloop.md';
const doc = readFileSync(DOC, 'utf8');
const reviewer = readFileSync(REVIEWER, 'utf8');
const doorloop = readFileSync(DOORLOOP, 'utf8');

const STAP_7 =
  '7. Answer each non-zero `## Signals` line: `Omzeiling: geen` or `signal file:line`, blocking until the owner approves it in the PR (review-checklists.md).';

/** The numbered steps (a line starting with a digit and `. `) before `## Spec review mode`. */
function stappen(tekst: string): string[] {
  const voor = tekst.split(/^## Spec review mode$/m)[0] ?? '';
  return voor.split('\n').filter((regel) => /^\d+\. /.test(regel));
}

const signaalStappen = stappen(reviewer).filter((regel) => regel.includes('## Signals'));
const signaalStap = signaalStappen[0] ?? '';

/** Bullets under "Way of working" that contain `## Signals`. */
function signaalRegels(tekst: string): string[] {
  const deel = tekst.split(/^## /m).find((sectie) => sectie.startsWith('Way of working\n')) ?? '';
  return deel.split('\n').filter((regel) => regel.startsWith('- ') && regel.includes('## Signals'));
}

const signaalRegel = signaalRegels(doc)[0] ?? '';

describe('reviewer-signals/AC-1 the signals step of reviewer.md', () => {
  test('reviewer-signals/AC-1: exactly one signals step, numbered 7, directly after step 6, with the pinned text', () => {
    expect(signaalStappen).toHaveLength(1);
    const lijst = stappen(reviewer);
    expect(lijst.map((regel) => regel.slice(0, 2))).toStrictEqual(['1.', '2.', '3.', '4.', '5.', '6.', '7.']);
    expect(signaalStap).toBe(STAP_7);
    const regels = reviewer.split('\n');
    const index = regels.findIndex((regel) => regel.startsWith('6. '));
    expect(regels[index]).toMatch(/\(ADR 0081\)\.$/);
    expect(regels[index + 1]).toBe(STAP_7);
  });
});

describe('reviewer-signals/AC-2 the step says blocking, owner and PR', () => {
  test.each(['blocking', 'owner', 'PR'])('reviewer-signals/AC-2: the signals step holds %s', (woord) => {
    expect(signaalStap).toContain(woord);
  });
});

describe('reviewer-signals/AC-3 the checklist has one signals line with the literals', () => {
  test('reviewer-signals/AC-3: exactly one signals line under Way of working', () => {
    expect(signaalRegels(doc)).toHaveLength(1);
    expect(doc.split('## Signals')).toHaveLength(2);
  });

  test.each([
    '`Omzeiling: geen`',
    '`signal file:line`',
    'spec `signals`',
    'unreadable',
    'unknown',
    'blocking',
    'owner',
    'PR comment or review',
    '`pnpm pr:merge`',
  ])('reviewer-signals/AC-3: the signals line holds %s', (letterlijk) => {
    expect(signaalRegel).toContain(letterlijk);
  });
});

describe('reviewer-signals/AC-4 the signals do not replace the review', () => {
  test('reviewer-signals/AC-4: the signals line says so and names R-WORK-17 or R-ROLE-05', () => {
    expect(signaalRegel).toMatch(/do(es)? not replace the review/);
    expect(signaalRegel).toMatch(/R-WORK-17|R-ROLE-05/);
  });
});

describe('reviewer-signals/AC-5 the manual evasion list is gone', () => {
  test('reviewer-signals/AC-5: the checklist holds none of the old literals', () => {
    const oud = /Spot as a skip yourself|testChangeRisk|testvoorwaarde\.mjs|test\.extend|net equal count|#424/;
    expectAbsent(doc, oud, {
      recognizes: [
        'Spot as a skip yourself: x',
        '- `testChangeRisk` (#424)',
        'rails/hooks/lib/testvoorwaarde.mjs',
        '`test.extend` alias',
        'loop, net equal count',
        'lesson #424',
      ],
      allows: ['- Tests clean up their tmp directories (#396)', 'skip modifiers'],
    });
  });
});

describe('reviewer-signals/AC-6 agent-doorloop says the reviewer answers every non-zero line', () => {
  test('reviewer-signals/AC-6: the review package paragraph names the two answers and drops the old sentence', () => {
    const alinea = doorloop
      .split('\n\n')
      .find((blok) => blok.includes('node scripts/kit/reviewpakket.mjs') && blok.includes('--sinds'))
      ?.replace(/\s+/g, ' ');
    expect(alinea).toBeDefined();
    expect(alinea).toContain('answers every non-zero line');
    expect(alinea).toContain('`Omzeiling: geen`');
    expect(alinea).toContain('`signal file:line`');
    expect(alinea).not.toContain('judges every non-zero line');
  });
});

describe('reviewer-signals/AC-7 reviewer.md dropped the enforced and duplicated phrases', () => {
  test('reviewer-signals/AC-7: no REVIEWER_COMMANDS, normen-vervallen.md or style: lint', () => {
    expectAbsent(reviewer, /REVIEWER_COMMANDS|normen-vervallen\.md|style: lint/, {
      recognizes: [
        '(`REVIEWER_COMMANDS`, `REVIEWER_READS` in `rails/hooks/lib/rolhek.mjs`)',
        'for `normen-vervallen.md` or English headings also Docs',
        'the tests; style: lint.',
      ],
      allows: ['REVIEWER_READS', 'style: none'],
    });
  });
});
