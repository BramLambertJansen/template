import { describe, expect, test } from 'vitest';
import { A4_MELDING, beslisOvergang } from '../../rails/hooks/lib/document-state.mjs';

// A4 in a decision PR (ADR 0046 point 2, owner decision 2026-10-22): an accepted ADR may be rewritten when the new
// text has more valid revision lines (`Herzien: JJJJ-MM-DD: <wat>`, a PR number `(#NNN)` is still allowed, ADR 0097);
// then the outcome is `herzien`.
// The outcome 'herzien' does not exist in the type yet, so the tests compare the outcome as text.
const ADR = 'docs/adr/0099-demo.md';
const SPEC = 'docs/specs/demo.md';
const HERZIEN = 'Herzien: 2026-10-22 (#262): text adjusted.';

const adr = (status: string, besluit = 'Something.', extra: string[] = []): string =>
  `# 0099 — Demo\n\nStatus: ${status}\n\n## Besluit\n\n${besluit}\n${extra.map((regel) => `\n${regel}\n`).join('')}`;
const spec = (status: string, tekst = 'Existing kit.'): string =>
  `---\nstatus: ${status}\nnamespace: demo\n---\n\n# Demo\n\n## Hergebruik en UX\n\n${tekst}\n`;

function uitkomst(voor: string | null, na: string, file = ADR): { uitslag: string; nieuw: boolean } {
  const { uitslag, nieuw } = beslisOvergang(file, voor, na);
  return { uitslag, nieuw };
}

describe('B1: accepted to accepted with more valid revision lines is revised', () => {
  test('B1 one more valid revision line and other content: revised, new false', () => {
    expect(uitkomst(adr('geaccepteerd'), adr('geaccepteerd', 'Something else.', [HERZIEN]))).toStrictEqual({
      uitslag: 'herzien',
      nieuw: false,
    });
  });

  test('B1 a second revision line on an ADR that already has one: revised', () => {
    const eerder = 'Herzien: 2026-09-01 (#200): first revision.';
    const na = adr('geaccepteerd', 'Different again.', [eerder, HERZIEN]);
    expect(uitkomst(adr('geaccepteerd', 'Something else.', [eerder]), na)).toStrictEqual({
      uitslag: 'herzien',
      nieuw: false,
    });
  });

  test('B1 a leap day counts as an existing calendar date: revised', () => {
    const na = adr('geaccepteerd', 'Something else.', ['Herzien: 2028-02-29 (#7): leap day.']);
    expect(uitkomst(adr('geaccepteerd'), na).uitslag).toBe('herzien');
  });

  // CHANGED (ADR 0097): a revision line without a PR number is now the prescribed form (was in B2 as a4); a number
  // that is present must still be ≥ 1 (B2, PR number 0).
  test('B1 a revision line without a PR number: revised', () => {
    const na = adr('geaccepteerd', 'Something else.', ['Herzien: 2026-10-22: text.']);
    expect(uitkomst(adr('geaccepteerd'), na)).toStrictEqual({ uitslag: 'herzien', nieuw: false });
  });

  test('B1 the status line with date and PR after the value changes nothing in the outcome: revised', () => {
    const na = adr('geaccepteerd (2026-10-22), #262', 'Something else.', [HERZIEN]);
    expect(uitkomst(adr('geaccepteerd'), na).uitslag).toBe('herzien');
  });
});

describe('B2: without an extra valid revision line it stays a4', () => {
  test.each([
    ['no revision line', adr('geaccepteerd', 'Something else.')],
    ['nonexistent date (2026-02-30)', adr('geaccepteerd', 'Something else.', ['Herzien: 2026-02-30 (#262): text.'])],
    ['nonexistent month (2026-13-01)', adr('geaccepteerd', 'Something else.', ['Herzien: 2026-13-01 (#262): text.'])],
    ['PR number 0', adr('geaccepteerd', 'Something else.', ['Herzien: 2026-10-22 (#0): text.'])],
    ['empty description', adr('geaccepteerd', 'Something else.', ['Herzien: 2026-10-22 (#262): '])],
    ['description missing', adr('geaccepteerd', 'Something else.', ['Herzien: 2026-10-22 (#262):'])],
    ['lowercase letter in the label', adr('geaccepteerd', 'Something else.', ['herzien: 2026-10-22 (#262): text.'])],
  ])('B2 %s: a4', (_naam, na) => {
    expect(uitkomst(adr('geaccepteerd'), na).uitslag).toBe('a4');
  });

  test('B2 only an existing revision line changed (not more lines): a4', () => {
    const oud = adr('geaccepteerd', 'Something.', [HERZIEN]);
    const na = adr('geaccepteerd', 'Something.', ['Herzien: 2026-10-23 (#263): other description.']);
    expect(uitkomst(oud, na).uitslag).toBe('a4');
  });

  test('B2 one more valid revision line, but another one disappears (not more): a4', () => {
    const oud = adr('geaccepteerd', 'Something.', [HERZIEN]);
    const na = adr('geaccepteerd', 'Something else.', ['Herzien: 2026-10-23 (#263): replaced line.']);
    expect(uitkomst(oud, na).uitslag).toBe('a4');
  });

  test('B2 one more invalid line next to an existing valid one (does not count): a4', () => {
    const oud = adr('geaccepteerd', 'Something.', [HERZIEN]);
    const na = adr('geaccepteerd', 'Something else.', [HERZIEN, 'Herzien: 2026-02-30 (#263): text.']);
    expect(uitkomst(oud, na).uitslag).toBe('a4');
  });
});

describe('B3: unchanged behavior for the other transitions', () => {
  test('B3 accepted to proposed stays a4, also with a revision line', () => {
    expect(uitkomst(adr('geaccepteerd'), adr('voorgesteld', 'Something else.', [HERZIEN])).uitslag).toBe('a4');
  });

  test('B3 accepted to proposed without a content change stays a4', () => {
    expect(uitkomst(adr('geaccepteerd'), adr('voorgesteld')).uitslag).toBe('a4');
  });

  test.each([['vervallen'], ['vervangen door 0098']])(
    'B3 changing the content of an ADR with status %s: a4',
    (status) => {
      expect(uitkomst(adr(status), adr(status, 'Something else.')).uitslag).toBe('a4');
    },
  );

  test.each([['vervallen'], ['vervangen door 0098']])(
    'B3 changing the content of an ADR with status %s with a revision line: a4',
    (status) => {
      expect(uitkomst(adr(status), adr(status, 'Something else.', [HERZIEN])).uitslag).toBe('a4');
    },
  );

  test.each([
    ['vervallen', 'geaccepteerd', 'geweigerd'],
    ['vervangen door 0098', 'geaccepteerd', 'geweigerd'],
    ['vervallen', 'voorgesteld', 'a4'],
    ['vervangen door 0098', 'voorgesteld', 'a4'],
  ])('B3 status from %s to %s without a content change: %s (only with a record)', (van, naar, uitslag) => {
    expect(uitkomst(adr(van), adr(naar)).uitslag).toBe(uitslag);
  });

  test.each([['vervallen'], ['vervangen door 0098']])(
    'B3 accepted to %s without a content change stays decision',
    (status) => {
      expect(uitkomst(adr('geaccepteerd'), adr(status))).toStrictEqual({ uitslag: 'besluit', nieuw: false });
    },
  );

  test('B3 proposed to accepted and a new ADR stay decision, new', () => {
    expect(uitkomst(adr('voorgesteld'), adr('geaccepteerd', 'Something else.'))).toStrictEqual({
      uitslag: 'besluit',
      nieuw: true,
    });
    expect(uitkomst(null, adr('geaccepteerd'))).toStrictEqual({ uitslag: 'besluit', nieuw: true });
  });

  test('B3 an unchanged accepted ADR and a proposed ADR stay free', () => {
    expect(uitkomst(adr('geaccepteerd'), adr('geaccepteerd')).uitslag).toBe('vrij');
    expect(uitkomst(adr('voorgesteld'), adr('voorgesteld', 'Something else.', [HERZIEN])).uitslag).toBe('vrij');
  });

  test('B3 a spec with a revision line does not get revised: approved with other content stays decision', () => {
    expect(uitkomst(spec('goedgekeurd'), spec('goedgekeurd', 'New.\n\n' + HERZIEN), SPEC)).toStrictEqual({
      uitslag: 'besluit',
      nieuw: false,
    });
  });
});

describe('B5: another number in the heading is a4, also with a revision line', () => {
  const metKop = (kop: string, extra: string[] = []): string =>
    `${kop}\n\nStatus: geaccepteerd\n\n## Besluit\n\nSomething else.\n${extra.map((regel) => `\n${regel}\n`).join('')}`;

  test('B5 heading # 0099 becomes # 0098, with a new revision line: a4', () => {
    expect(uitkomst(adr('geaccepteerd'), metKop('# 0098 — Demo', [HERZIEN])).uitslag).toBe('a4');
  });

  test('B5 heading # 0099 becomes # 0098, without a revision line: a4', () => {
    expect(uitkomst(adr('geaccepteerd'), metKop('# 0098 — Demo')).uitslag).toBe('a4');
  });

  test('B5 the same heading number with another title and a revision line stays revised', () => {
    expect(uitkomst(adr('geaccepteerd'), metKop('# 0099 — Other title', [HERZIEN])).uitslag).toBe('herzien');
  });
});

describe('B4: A4_MELDING names the new rule', () => {
  test.each([
    ['decision PR', /decision PR/i],
    ['revision line', /revision line/i],
    ['architect', /architect/i],
    ['main session', /main session/i],
    ['withdrawn and superseded ADR do not change', /superseded/i],
    ['replaced', /replaced/i],
    ['never back to proposed', /proposed/i],
    ['ADR 0046 point 2', /0046 point 2/],
  ])('B4 the message names %s', (_naam, patroon) => {
    expect(A4_MELDING).toMatch(patroon);
  });
});
