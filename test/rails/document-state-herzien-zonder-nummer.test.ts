import { describe, expect, test } from 'vitest';
import { A4_MELDING, beslisOvergang } from '../../rails/hooks/lib/document-state.mjs';

// ADR 0097: the revision line is `Herzien: JJJJ-MM-DD: wat`; a PR number `(#NNN)` is still allowed and then must be
// ≥ 1.
const ADR = 'docs/adr/0099-demo.md';
const MET_NUMMER = 'Herzien: 2026-10-22 (#262): text adjusted.';

const adr = (besluit = 'Something.', extra: string[] = []): string =>
  `# 0099 — Demo\n\nStatus: geaccepteerd\n\n## Besluit\n\n${besluit}\n${extra.map((regel) => `\n${regel}\n`).join('')}`;

function uitkomst(voor: string, na: string): { uitslag: string; nieuw: boolean } {
  const { uitslag, nieuw } = beslisOvergang(ADR, voor, na);
  return { uitslag, nieuw };
}

describe('ADR 0097: revision line without a PR number', () => {
  test('no PR number, existing date and description: revised', () => {
    const na = adr('Something else.', ['Herzien: 2026-11-18: changed by 0097 point 1.']);
    expect(uitkomst(adr(), na)).toStrictEqual({ uitslag: 'herzien', nieuw: false });
  });

  test('one more line without a number next to an existing line with a number: revised', () => {
    const na = adr('Something else.', [MET_NUMMER, 'Herzien: 2026-11-18: second revision.']);
    expect(uitkomst(adr('Something.', [MET_NUMMER]), na).uitslag).toBe('herzien');
  });

  test('a PR number is still allowed: revised', () => {
    expect(uitkomst(adr(), adr('Something else.', [MET_NUMMER])).uitslag).toBe('herzien');
  });

  test.each([
    ['PR number 0', 'Herzien: 2026-11-18 (#0): text.'],
    ['without a number, empty description', 'Herzien: 2026-11-18: '],
    ['without a number, description missing', 'Herzien: 2026-11-18:'],
    ['without a number, nonexistent date', 'Herzien: 2026-02-30: text.'],
    ['without a number, empty parentheses', 'Herzien: 2026-11-18 (): text.'],
    ['without a number, no space after the colon', 'Herzien: 2026-11-18:text.'],
  ])('%s: a4', (_naam, regel) => {
    expect(uitkomst(adr(), adr('Something else.', [regel])).uitslag).toBe('a4');
  });

  test('the message names the form without a PR number', () => {
    expect(A4_MELDING).toContain('`Herzien: JJJJ-MM-DD: wat`');
  });
});
