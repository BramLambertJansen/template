import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

// V3 "leaner review": the review checklists as a separate doc.
const DOC = 'docs/operations/review-checklists.md';
const REVIEWER = '.claude/agents/reviewer.md';
const doc = existsSync(DOC) ? readFileSync(DOC, 'utf8') : '';

// CHANGED (english-conversion-docs/AC-16): the doc is English, so are its eight headings, in the same order.
const HEADINGS = [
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
function sections(text: string): { heading: string; body: string }[] {
  const parts = text.split(/^## /m).slice(1);
  return parts.map((part) => {
    const nl = part.indexOf('\n');
    return nl === -1
      ? { heading: part.trim(), body: '' }
      : { heading: part.slice(0, nl).trim(), body: part.slice(nl + 1) };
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
    expect(sections(doc).map((s) => s.heading)).toStrictEqual(HEADINGS);
  });

  test.each(HEADINGS)('review-checklists AC-1: under "%s" is at least one bullet line', (heading) => {
    expect(existsSync(DOC), `${DOC} is missing`).toBe(true);
    const section = sections(doc).find((s) => s.heading === heading);
    expect(section, `heading ${heading} is missing`).toBeDefined();
    expect(section?.body ?? '').toMatch(/^- \S/m);
  });

  // CHANGED (reviewer-signals/AC-5): #410 lived only in the removed Tests bullet with the manual evasion list (D29).
  test.each(['#395', '#396', '#399', '#401', '#402', '#409', '#411', '#412'])(
    'review-checklists AC-2: lesson %s occurs',
    (number) => {
      expect(existsSync(DOC), `${DOC} is missing`).toBe(true);
      expect(doc).toContain(number);
    },
  );

  // CHANGED (english-conversion-rulebook/AC-14, AC text holds): the reviewer instruction is English, so the term is "risk class".
  test('review-checklists AC-3 english-conversion-rulebook/AC-14: reviewer.md refers to the doc, names risk class and stays ≤ 3900 bytes', () => {
    const reviewer = readFileSync(REVIEWER, 'utf8');
    expect(reviewer).toContain('docs/operations/review-checklists.md');
    expect(reviewer).toContain('risk class');
    expect(Buffer.byteLength(reviewer, 'utf8')).toBeLessThanOrEqual(3900);
  });

  // CHANGED: "beschermd pad" is no longer a term since WP2 (framework R-REPO-03); the Way of working now names a gate
  // path.
  // CHANGED (english-conversion-docs/AC-16): the section is "Way of working" and the key words are English; the code
  // span `git diff <previous-sha>..HEAD` stays verbatim (D13).
  test('review-checklists AC-4: Way of working demands one full review, git diff <previous-sha>..HEAD and a new assessment on a new file, gate path or rail', () => {
    expect(existsSync(DOC), `${DOC} is missing`).toBe(true);
    const method = sections(doc).find((s) => s.heading === 'Way of working')?.body ?? '';
    expect(method).toContain('one full review');
    expect(method).toContain('git diff <previous-sha>..HEAD');
    expect(method).toMatch(/new file/i);
    expect(method).toMatch(/gate path/i);
    expect(method).toMatch(/rail/i);
    expect(method).toMatch(/a full review\b.*\bagain\b|\bagain\b.*\ba full review/i);
  });

  test('review-checklists AC-5: the doc is reachable from the walkthrough, the framework or the deliver skill', () => {
    const sources = [
      'docs/operations/agent-walkthrough.md',
      'docs/framework.md',
      '.claude/skills/deliver/pull-request.md',
    ];
    const names = sources.filter((p) => existsSync(p) && readFileSync(p, 'utf8').includes('review-checklists.md'));
    expect(names, 'none of the three names review-checklists.md').not.toHaveLength(0);
  });
});
