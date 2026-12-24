import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

// Roadmap item "Follow-up compact knowledge base", V3 "leaner review": the review checklists as a separate doc.
const DOC = 'docs/operations/review-checklists.md';
const REVIEWER = '.claude/agents/reviewer.md';
const doc = existsSync(DOC) ? readFileSync(DOC, 'utf8') : '';

// CHANGED (english-conversion-docs/AC-16): the doc is English, so are its eight headings, in the same order.
const KOPPEN = [
  'Way of working',
  'Role gate and hooks',
  'Tests',
  'Text checks',
  'Scale and scripts',
  'API and data',
  'App logic',
  'Docs and instructions',
];

/** Sections per ## heading: heading and text up to the next ## heading. */
function secties(text: string): { kop: string; body: string }[] {
  const delen = text.split(/^## /m).slice(1);
  return delen.map((deel) => {
    const nl = deel.indexOf('\n');
    return nl === -1 ? { kop: deel.trim(), body: '' } : { kop: deel.slice(0, nl).trim(), body: deel.slice(nl + 1) };
  });
}

describe('review-checklists', () => {
  // CHANGED (refactor plan step 4, owner decision 2026-11-17): the class App logic is added; the limit goes from 3500
  // to 4600 bytes. The reviewer reads only the classes of the diff, not the whole document.
  test('review-checklists AC-1: the doc exists and is at most 4600 bytes', () => {
    expect(existsSync(DOC), `${DOC} is missing`).toBe(true);
    expect(Buffer.byteLength(doc, 'utf8')).toBeLessThanOrEqual(4600);
  });

  test('review-checklists AC-1: exactly the eight ## headings in order', () => {
    expect(existsSync(DOC), `${DOC} is missing`).toBe(true);
    expect(secties(doc).map((s) => s.kop)).toStrictEqual(KOPPEN);
  });

  test.each(KOPPEN)('review-checklists AC-1: under "%s" is at least one bullet line', (kop) => {
    expect(existsSync(DOC), `${DOC} is missing`).toBe(true);
    const sectie = secties(doc).find((s) => s.kop === kop);
    expect(sectie, `heading ${kop} is missing`).toBeDefined();
    expect(sectie?.body ?? '').toMatch(/^- \S/m);
  });

  // CHANGED (reviewer-signals/AC-5): #410 lived only in the removed Tests bullet with the manual evasion list (D29).
  test.each(['#395', '#396', '#399', '#401', '#402', '#409', '#411', '#412'])(
    'review-checklists AC-2: lesson %s occurs',
    (nummer) => {
      expect(existsSync(DOC), `${DOC} is missing`).toBe(true);
      expect(doc).toContain(nummer);
    },
  );

  // GEWIJZIGD (english-conversion-rulebook/AC-14): the reviewer instruction is English, so the term is "risk class".
  test('review-checklists AC-3 english-conversion-rulebook/AC-14: reviewer.md refers to the doc, names risk class and stays ≤ 3900 bytes', () => {
    const reviewer = readFileSync(REVIEWER, 'utf8');
    expect(reviewer).toContain('docs/operations/review-checklists.md');
    expect(reviewer).toContain('risk class');
    expect(Buffer.byteLength(reviewer, 'utf8')).toBeLessThanOrEqual(3900);
  });

  // CHANGED: "beschermd pad" is no longer a term since WP2 (framework R-REPO-03); the Way of working now names a gate
  // path.
  // CHANGED (english-conversion-docs/AC-16): the section is "Way of working" and the key words are English; the code
  // span `git diff <vorige-sha>..HEAD` stays verbatim (D13).
  test('review-checklists AC-4: Way of working demands one full review, git diff <vorige-sha>..HEAD and a new assessment on a new file, gate path or rail', () => {
    expect(existsSync(DOC), `${DOC} is missing`).toBe(true);
    const werkwijze = secties(doc).find((s) => s.kop === 'Way of working')?.body ?? '';
    expect(werkwijze).toContain('one full review');
    expect(werkwijze).toContain('git diff <vorige-sha>..HEAD');
    expect(werkwijze).toMatch(/new file/i);
    expect(werkwijze).toMatch(/gate path/i);
    expect(werkwijze).toMatch(/rail/i);
    expect(werkwijze).toMatch(/a full review\b.*\bagain\b|\bagain\b.*\ba full review/i);
  });

  test('review-checklists AC-5: the doc is reachable from the walkthrough, the framework or the deliver skill', () => {
    const bronnen = [
      'docs/operations/agent-doorloop.md',
      'docs/framework.md',
      '.claude/skills/deliver/pull-request.md',
    ];
    const noemt = bronnen.filter((p) => existsSync(p) && readFileSync(p, 'utf8').includes('review-checklists.md'));
    expect(noemt, 'none of the three names review-checklists.md').not.toHaveLength(0);
  });
});
