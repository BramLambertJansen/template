import { describe, expect, test } from 'vitest';
import { A4_MESSAGE, decideTransition } from '../../rails/hooks/lib/document-state.mjs';

// ADR 0097: the revision line is `Revised: YYYY-MM-DD: what`; a PR number `(#NNN)` is still allowed and then must be
// ≥ 1.
const ADR = 'docs/adr/0099-demo.md';
const WITH_NUMBER = 'Revised: 2026-10-22 (#262): text adjusted.';

const adr = (decision = 'Something.', extra: string[] = []): string =>
  `# 0099 — Demo\n\nStatus: accepted\n\n## Besluit\n\n${decision}\n${extra.map((line) => `\n${line}\n`).join('')}`;

function outcome(before: string, after: string): { result: string; fresh: boolean } {
  const { result, fresh } = decideTransition(ADR, before, after);
  return { result, fresh };
}

describe('ADR 0097: revision line without a PR number', () => {
  test('no PR number, existing date and description: revised', () => {
    const after = adr('Something else.', ['Revised: 2026-11-18: changed by 0097 point 1.']);
    expect(outcome(adr(), after)).toStrictEqual({ result: 'revised', fresh: false });
  });

  test('one more line without a number next to an existing line with a number: revised', () => {
    const after = adr('Something else.', [WITH_NUMBER, 'Revised: 2026-11-18: second revision.']);
    expect(outcome(adr('Something.', [WITH_NUMBER]), after).result).toBe('revised');
  });

  test('a PR number is still allowed: revised', () => {
    expect(outcome(adr(), adr('Something else.', [WITH_NUMBER])).result).toBe('revised');
  });

  test.each([
    ['PR number 0', 'Revised: 2026-11-18 (#0): text.'],
    ['without a number, empty description', 'Revised: 2026-11-18: '],
    ['without a number, description missing', 'Revised: 2026-11-18:'],
    ['without a number, nonexistent date', 'Revised: 2026-02-30: text.'],
    ['without a number, empty parentheses', 'Revised: 2026-11-18 (): text.'],
    ['without a number, no space after the colon', 'Revised: 2026-11-18:text.'],
  ])('%s: a4', (_name, line) => {
    expect(outcome(adr(), adr('Something else.', [line])).result).toBe('a4');
  });

  test('the message names the form without a PR number', () => {
    expect(A4_MESSAGE).toContain('`Revised: YYYY-MM-DD: what`');
  });
});
