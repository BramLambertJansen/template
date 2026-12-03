// Tests for deel A of docs/template/specs/english-conversion-expand.md: the G2 copy (AC-3).
//   g2Copy(text, concepts)   text with every whole-word Dutch word of the concepts outside fenced code replaced by its
//                            English word, longest first; idempotent; an unknown concept throws.
import { describe, expect, test } from 'vitest';
import { g2Copy } from '../../scripts/kit/g2-copy.mjs';

const FENCE = '```';

describe('english-conversion-expand/AC-3: g2Copy', () => {
  test('english-conversion-expand/AC-3: every whole-word Dutch word of the concept is replaced', () => {
    const text = 'status: voorstel\n\nHet voorstel wordt goedgekeurd of vervallen.\nNa goedgekeurd volgt vervallen.\n';
    expect(g2Copy(text, ['specStatus'])).toBe(
      'status: proposed\n\nHet proposed wordt approved of withdrawn.\nNa approved volgt withdrawn.\n',
    );
  });

  test('english-conversion-expand/AC-3: the words of concepts that are not listed are left alone', () => {
    expect(g2Copy('voorgesteld en geaccepteerd', ['specStatus'])).toBe('voorgesteld en geaccepteerd');
    expect(g2Copy('voorgesteld en geaccepteerd', ['adrStatus'])).toBe('proposed en accepted');
  });

  test('english-conversion-expand/AC-3: several concepts are all applied', () => {
    expect(g2Copy('voorstel, voorgesteld, vervallen', ['specStatus', 'adrStatus'])).toBe(
      'proposed, proposed, withdrawn',
    );
  });

  test('english-conversion-expand/AC-3: fenced code is left untouched', () => {
    const text = `voorstel\n${FENCE}ts\nconst s = 'voorstel'; // goedgekeurd\n${FENCE}\ngoedgekeurd\n`;
    expect(g2Copy(text, ['specStatus'])).toBe(
      `proposed\n${FENCE}ts\nconst s = 'voorstel'; // goedgekeurd\n${FENCE}\napproved\n`,
    );
  });

  test.each([
    ['a tilde fence', '~~~'],
    ['a longer backtick fence', '````'],
    ['an indented fence', '  ```'],
  ])('english-conversion-expand/AC-3: %s is left untouched', (_name, fence) => {
    const close = fence.trim();
    const text = `voorstel\n${fence}\nvoorstel\n${close}\nvoorstel\n`;
    expect(g2Copy(text, ['specStatus'])).toBe(`proposed\n${fence}\nvoorstel\n${close}\nproposed\n`);
  });

  test('english-conversion-expand/AC-3: an unclosed fence leaves the rest of the text untouched', () => {
    const text = `voorstel\n${FENCE}\nvoorstel\ngoedgekeurd\n`;
    expect(g2Copy(text, ['specStatus'])).toBe(`proposed\n${FENCE}\nvoorstel\ngoedgekeurd\n`);
  });

  test('english-conversion-expand/AC-3: an unlisted case variant is left alone', () => {
    const text = 'Voorstel GOEDGEKEURD Vervallen';
    expect(g2Copy(text, ['specStatus'])).toBe(text);
  });

  test('english-conversion-expand/AC-3: text between two fenced blocks is replaced again', () => {
    const text = `${FENCE}\nvoorstel\n${FENCE}\nvoorstel\n${FENCE}\nvoorstel\n${FENCE}\n`;
    expect(g2Copy(text, ['specStatus'])).toBe(`${FENCE}\nvoorstel\n${FENCE}\nproposed\n${FENCE}\nvoorstel\n${FENCE}\n`);
  });

  // Longest first is pinned on alternation (bilingual.test.ts, AC-1), which g2Copy reuses; the committed table has no
  // overlapping Dutch words, so g2Copy alone cannot show the order.
  test('english-conversion-expand/AC-3: a multi-word Dutch word is replaced as a whole', () => {
    expect(g2Copy('vervangen door ADR 0012', ['adrStatus'])).toBe('superseded by ADR 0012');
    expect(g2Copy('Status: vervangen door 0012\n', ['adrStatus'])).toBe('Status: superseded by 0012\n');
  });

  test('english-conversion-expand/AC-3: a word inside a longer word is left', () => {
    const text = 'voorstellen voorstel2 xvoorstel voorstel_a goedgekeurdx';
    expect(g2Copy(text, ['specStatus'])).toBe(text);
    expect(g2Copy('de voorstellen en een voorstel', ['specStatus'])).toBe('de voorstellen en een proposed');
  });

  test('english-conversion-expand/AC-3: the result of a second run equals the first', () => {
    const text = `voorstel\n${FENCE}\nvoorstel\n${FENCE}\nvervangen door 0012, vervallen, voorstellen\n`;
    const concepts = ['specStatus', 'adrStatus'];
    const first = g2Copy(text, concepts);
    expect(first).not.toBe(text);
    expect(g2Copy(first, concepts)).toBe(first);
  });

  test('english-conversion-expand/AC-3: an empty text and an empty concept list change nothing', () => {
    expect(g2Copy('', ['specStatus'])).toBe('');
    expect(g2Copy('voorstel', [])).toBe('voorstel');
  });

  test('english-conversion-expand/AC-3: an unknown concept throws', () => {
    expect(() => g2Copy('voorstel', ['nope'])).toThrow();
    expect(() => g2Copy('voorstel', ['specStatus', 'nope'])).toThrow();
  });
});
