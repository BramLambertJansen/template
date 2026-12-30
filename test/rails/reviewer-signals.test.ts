import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence.ts';

// Spec reviewer-signals (ticket 23): the reviewer answers every non-zero `## Signals` line; the manual evasion list of
// the checklist is gone because the signals exist.
const CHECKLIST = 'docs/operations/review-checklists.md';
const REVIEWER = '.claude/agents/reviewer.md';
const WALKTHROUGH = 'docs/operations/agent-walkthrough.md';
const checklist = readFileSync(CHECKLIST, 'utf8');
const reviewer = readFileSync(REVIEWER, 'utf8');
const walkthrough = readFileSync(WALKTHROUGH, 'utf8');

const STEP_7 =
  '7. Answer each non-zero `## Signals` line: `Circumvention: none` or `signal file:line`, blocking until the owner approves it in the PR (review-checklists.md).';

/** The numbered steps (a line starting with a digit and `. `) before `## Spec review mode`. */
function steps(text: string): string[] {
  const before = text.split(/^## Spec review mode$/m)[0] ?? '';
  return before.split('\n').filter((line) => /^\d+\. /.test(line));
}

const signalSteps = steps(reviewer).filter((line) => line.includes('## Signals'));
const signalStep = signalSteps[0] ?? '';

/** Bullets under "Way of working" that contain `## Signals`. */
function signalLines(text: string): string[] {
  const part = text.split(/^## /m).find((section) => section.startsWith('Way of working\n')) ?? '';
  return part.split('\n').filter((line) => line.startsWith('- ') && line.includes('## Signals'));
}

const signalLine = signalLines(checklist)[0] ?? '';

describe('reviewer-signals/AC-1 the signals step of reviewer.md', () => {
  test('reviewer-signals/AC-1: exactly one signals step, numbered 7, directly after step 6, with the pinned text', () => {
    expect(signalSteps).toHaveLength(1);
    expect(steps(reviewer).map((line) => line.slice(0, 2))).toStrictEqual(['1.', '2.', '3.', '4.', '5.', '6.', '7.']);
    expect(signalStep).toBe(STEP_7);
    const lines = reviewer.split('\n');
    const index = lines.findIndex((line) => line.startsWith('6. '));
    expect(lines[index]).toMatch(/\(ADR 0081\)\.$/);
    expect(lines[index + 1]).toBe(STEP_7);
  });
});

describe('reviewer-signals/AC-2 the step says blocking, owner and PR', () => {
  test.each(['blocking', 'owner', 'PR'])('reviewer-signals/AC-2: the signals step holds %s', (word) => {
    expect(signalStep).toContain(word);
  });
});

describe('reviewer-signals/AC-3 the checklist has one signals line with the literals', () => {
  test('reviewer-signals/AC-3: exactly one signals line under Way of working', () => {
    expect(signalLines(checklist)).toHaveLength(1);
    expect(checklist.split('## Signals')).toHaveLength(2);
  });

  test.each([
    '`Circumvention: none`',
    '`signal file:line`',
    'spec `signals`',
    'unreadable',
    'unknown',
    'blocking',
    'owner',
    // CHANGED (spec signal-answers/AC-11): only the owner's approving review on the head counts, as pnpm pr:merge checks.
    'approving review on the head',
    '`pnpm pr:merge`',
  ])('reviewer-signals/AC-3: the signals line holds %s', (literal) => {
    expect(signalLine).toContain(literal);
  });
});

describe('reviewer-signals/AC-4 the signals do not replace the review', () => {
  test('reviewer-signals/AC-4: the signals line says so and names R-WORK-17 or R-ROLE-05', () => {
    expect(signalLine).toMatch(/do(es)? not replace the review/);
    expect(signalLine).toMatch(/R-WORK-17|R-ROLE-05/);
  });
});

describe('reviewer-signals/AC-5 the manual evasion list is gone', () => {
  test('reviewer-signals/AC-5: the checklist holds none of the old literals', () => {
    const old = /Spot as a skip yourself|testChangeRisk|test-condition\.mjs|test\.extend|net equal count|#424/;
    expectAbsent(checklist, old, {
      recognizes: [
        'Spot as a skip yourself: x',
        '- `testChangeRisk` (#424)',
        'rails/hooks/lib/test-condition.mjs',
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
    const paragraph = walkthrough
      .split('\n\n')
      .find((block) => block.includes('node scripts/kit/review-package.mjs') && block.includes('--since'))
      ?.replace(/\s+/g, ' ');
    expect(paragraph).toBeDefined();
    expect(paragraph).toContain('answers every non-zero line');
    expect(paragraph).toContain('`Circumvention: none`');
    expect(paragraph).toContain('`signal file:line`');
    expect(paragraph).not.toContain('judges every non-zero line');
  });
});

describe('reviewer-signals/AC-7 reviewer.md dropped the enforced and duplicated phrases', () => {
  test('reviewer-signals/AC-7: no REVIEWER_COMMANDS, normen-vervallen.md or style: lint', () => {
    expectAbsent(reviewer, /REVIEWER_COMMANDS|normen-vervallen\.md|style: lint/, {
      recognizes: [
        '(`REVIEWER_COMMANDS`, `REVIEWER_READS` in `rails/hooks/lib/role-gate.mjs`)',
        'for `normen-vervallen.md` or English headings also Docs',
        'the tests; style: lint.',
      ],
      allows: ['REVIEWER_READS', 'style: none'],
    });
  });
});
