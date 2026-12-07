import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

// Roadmap-item "Vervolg compacte kennisbasis", V3 "slankere review": de reviewchecklists als apart doc.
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

/** Secties per ##-kop: kop en tekst tot de volgende ##-kop. */
function secties(text: string): { kop: string; body: string }[] {
  const delen = text.split(/^## /m).slice(1);
  return delen.map((deel) => {
    const nl = deel.indexOf('\n');
    return nl === -1 ? { kop: deel.trim(), body: '' } : { kop: deel.slice(0, nl).trim(), body: deel.slice(nl + 1) };
  });
}

describe('review-checklists', () => {
  // GEWIJZIGD (refactorplan stap 4, eigenaarbesluit 2026-11-17): de klasse App-logica is erbij; de grens gaat van 3500 naar
  // 4600 bytes. De reviewer leest alleen de klassen van de diff, niet het hele document.
  test('review-checklists AC-1: het doc bestaat en is hooguit 4600 bytes', () => {
    expect(existsSync(DOC), `${DOC} ontbreekt`).toBe(true);
    expect(Buffer.byteLength(doc, 'utf8')).toBeLessThanOrEqual(4600);
  });

  test('review-checklists AC-1: precies de acht ##-koppen in volgorde', () => {
    expect(existsSync(DOC), `${DOC} ontbreekt`).toBe(true);
    expect(secties(doc).map((s) => s.kop)).toStrictEqual(KOPPEN);
  });

  test.each(KOPPEN)('review-checklists AC-1: onder "%s" staat minstens één opsommingsregel', (kop) => {
    expect(existsSync(DOC), `${DOC} ontbreekt`).toBe(true);
    const sectie = secties(doc).find((s) => s.kop === kop);
    expect(sectie, `kop ${kop} ontbreekt`).toBeDefined();
    expect(sectie?.body ?? '').toMatch(/^- \S/m);
  });

  test.each(['#395', '#396', '#399', '#401', '#402', '#409', '#410', '#411', '#412'])(
    'review-checklists AC-2: leerpunt %s komt voor',
    (nummer) => {
      expect(existsSync(DOC), `${DOC} ontbreekt`).toBe(true);
      expect(doc).toContain(nummer);
    },
  );

  // GEWIJZIGD (english-conversion-rulebook/AC-14): the reviewer instruction is English, so the term is "risk class".
  test('review-checklists AC-3 english-conversion-rulebook/AC-14: reviewer.md verwijst naar het doc, noemt risk class en blijft ≤ 3900 bytes', () => {
    const reviewer = readFileSync(REVIEWER, 'utf8');
    expect(reviewer).toContain('docs/operations/review-checklists.md');
    expect(reviewer).toContain('risk class');
    expect(Buffer.byteLength(reviewer, 'utf8')).toBeLessThanOrEqual(3900);
  });

  // GEWIJZIGD: "beschermd pad" is sinds WP2 geen term meer (framework R-REPO-03); de Werkwijze noemt nu een gate-pad.
  // CHANGED (english-conversion-docs/AC-16): the section is "Way of working" and the key words are English; the code
  // span `git diff <vorige-sha>..HEAD` stays verbatim (D13).
  test('review-checklists AC-4: Werkwijze eist één volledige review, git diff <vorige-sha>..HEAD en herbeoordeling bij nieuw bestand, gate-pad of rail', () => {
    expect(existsSync(DOC), `${DOC} ontbreekt`).toBe(true);
    const werkwijze = secties(doc).find((s) => s.kop === 'Way of working')?.body ?? '';
    expect(werkwijze).toContain('one full review');
    expect(werkwijze).toContain('git diff <vorige-sha>..HEAD');
    expect(werkwijze).toMatch(/new file/i);
    expect(werkwijze).toMatch(/gate path/i);
    expect(werkwijze).toMatch(/rail/i);
    expect(werkwijze).toMatch(/a full review\b.*\bagain\b|\bagain\b.*\ba full review/i);
  });

  test('review-checklists AC-5: het doc is bereikbaar vanuit doorloop, framework of opleveren-skill', () => {
    const bronnen = ['docs/operations/agent-doorloop.md', 'docs/framework.md', '.claude/skills/opleveren/SKILL.md'];
    const noemt = bronnen.filter((p) => existsSync(p) && readFileSync(p, 'utf8').includes('review-checklists.md'));
    expect(noemt, 'geen van de drie noemt review-checklists.md').not.toHaveLength(0);
  });
});
