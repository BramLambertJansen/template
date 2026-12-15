import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

// Spec leerlus-herzien AC-6 (ADR 0081): the signal and the form in the skill and the PR template.
// On structure (R-TEST-02): place, headings and their order and the line form that scripts/kit/leerpunt.mjs reads; no
// whole sentences.
// CHANGED (leerlus-herzien/AC-6): the place is English in skill and PR template (spec english-conversion-strings, part Z);
// was 'Schrappen of vereenvoudigen'.
const PLEK = 'Remove or simplify';
const skill = readFileSync('.claude/skills/opleveren/SKILL.md', 'utf8');
const prSjabloon = readFileSync('.github/pull_request_template.md', 'utf8');

/** Step 8 of `opleveren` up to the next numbered step or heading. */
function stap8(tekst: string): string {
  // CHANGED (english-conversion-rulebook/AC-18): the step is English; was /^8\. Leerpunt/m.
  const start = tekst.search(/^8\. Lesson/m);
  if (start === -1) return '';
  const rest = tekst.slice(start);
  const einde = rest.slice(1).search(/^(\d+\.|#+) /m);
  return einde === -1 ? rest : rest.slice(0, einde + 1);
}

describe('leerlus-herzien/AC-6 signal and form', () => {
  const stap = stap8(skill);

  test('leerlus-herzien/AC-6: step 8 names ADR 0081, the place and the three parts of the rationale', () => {
    expect(stap).not.toBe('');
    expect(stap).toContain('ADR 0081');
    expect(stap).toContain(PLEK);
    // CHANGED (leerlus-herzien/AC-6): the rationale parts are English (part Z); was ['Meting:', 'Overname:', 'Terugval:'].
    for (const deel of ['Metrics:', 'Takeover:', 'Fallback:']) expect(stap).toContain(deel);
  });

  test('leerlus-herzien/AC-6: in the CLI block ### Rationale directly follows ### Proposed place', () => {
    const koppen = [...stap.matchAll(/^\s*### (.+?)\s*$/gm)].map((m) => m[1] ?? '');
    // CHANGED (leerlus-herzien/AC-6): the CLI headings are English (part Z); was 'Voorstel voor de plek' and 'Onderbouwing'.
    const plek = koppen.indexOf('Proposed place');
    expect(plek).toBeGreaterThanOrEqual(0);
    expect(koppen[plek + 1]).toBe('Rationale');
    const regelNaPlek = stap.split('\n')[stap.split('\n').findIndex((r) => r.trim() === '### Proposed place') + 1];
    expect(regelNaPlek).toContain(PLEK);
  });

  test('leerlus-herzien/AC-6: the line form evidence metrics: is in step 8 and in the PR template', () => {
    // CHANGED (leerlus-herzien/AC-6): the line form is English (part Z); was `trede ${PLEK}; bewijs meting: <voor> → <na> (<bron>)`.
    const regelvorm = `step ${PLEK}; evidence metrics: <before> → <after> (<source>)`;
    expect(stap).toContain(`evidence metrics: <before> → <after> (<source>)`);
    expect(prSjabloon).toContain(`- #<nr>: ${regelvorm}`);
    // CHANGED (spec gedragsbaseline, ADR 0107): Skill, Padregel and AGENTS.md prove with `baseline:` or
    // `geen baseline:` and no longer with a test path; the step at `bewijs <testpad>` is now
    // `<Type|Check|Gouden pad of generator>`.
    // CHANGED (leerlus-herzien/AC-6): the line form is English (part Z); was
    // '- #<nr>: trede <Type|Check|Gouden pad of generator>; bewijs <testpad>'.
    expect(prSjabloon).toContain('- #<nr>: step <Type|Check|Golden path or generator>; evidence <test path>');
  });
});
