import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

// Spec leerlus-herzien AC-6 (ADR 0081): the signal and the form in the skill and the PR template.
// On structure (R-TEST-02): place, headings and their order and the line form that scripts/kit/leerpunt.mjs reads; no
// whole sentences.
// CHANGED (leerlus-herzien/AC-6): the place is English in skill and PR template (spec english-conversion-strings, part Z);
// was 'Schrappen of vereenvoudigen'.
const SPOT = 'Remove or simplify';
const skill = readFileSync('.claude/skills/deliver/lessons.md', 'utf8');
const prTemplate = readFileSync('.github/pull_request_template.md', 'utf8');
// CHANGED (spec retro, AC-14, ticket 69, R-TEST-02): step 8 holds no CLI block any more; the rationale parts and the
// order of the headings are read from the issue form, which step 8 names.
const form = readFileSync('.github/ISSUE_TEMPLATE/leerpunt.yml', 'utf8');

/** The lesson step of `deliver` up to the next numbered step or heading. */
// CHANGED (deliver/AC-9, R-TEST-02): the lesson step is the file lessons.md of `deliver`, without a number.
function step8(text: string): string {
  // CHANGED (english-conversion-rulebook/AC-18): the step is English; was /^8\. Leerpunt/m.
  const start = text.search(/^Lesson \(ADR 0059\)/m);
  if (start === -1) return '';
  const rest = text.slice(start);
  const end = rest.slice(1).search(/^(\d+\.|#+) /m);
  return end === -1 ? rest : rest.slice(0, end + 1);
}

describe('leerlus-herzien/AC-6 signal and form', () => {
  const step = step8(skill);

  test('leerlus-herzien/AC-6: step 8 names ADR 0081, the place and the three parts of the rationale', () => {
    expect(step).not.toBe('');
    expect(step).toContain('ADR 0081');
    expect(step).toContain(SPOT);
    // CHANGED (retro/AC-14): step 8 names both halves of the signal; the three parts stand in the form.
    expect(step.replace(/\s+/g, ' ')).toContain('cost much without catching anything');
    expect(step.replace(/\s+/g, ' ')).toContain('much shorter or faster with equal behaviour');
    // CHANGED (leerlus-herzien/AC-6): the rationale parts are English (part Z); was ['Meting:', 'Overname:', 'Terugval:'].
    for (const part of ['Metrics:', 'Takeover:', 'Fallback:']) expect(form).toContain(part);
  });

  test('leerlus-herzien/AC-6: in the CLI block ### Rationale directly follows ### Proposed place', () => {
    // CHANGED (retro/AC-14): the order of the labels of the form, which the CLI body follows.
    const headings = [...form.matchAll(/^ {6}label: (.+?)\s*$/gm)].map((m) => m[1] ?? '');
    const spot = headings.indexOf('Proposed place');
    expect(spot).toBeGreaterThanOrEqual(0);
    expect(headings[spot + 1]).toBe('Rationale');
    expect(form).toContain(`        - ${SPOT}`);
  });

  test('leerlus-herzien/AC-6: the line form evidence metrics: is in step 8 and in the PR template', () => {
    // CHANGED (leerlus-herzien/AC-6, AC text holds): the line form is English (part Z); was `trede ${SPOT}; bewijs meting: <voor> → <na> (<bron>)`.
    // CHANGED (retro/AC-14): step 8 points to the PR template for `## Lesson`.
    const lineForm = `step ${SPOT}; evidence metrics: <before> → <after> (<source>)`;
    expect(step.replace(/\s+/g, ' ')).toContain('and `## Lesson` as in the PR template');
    expect(prTemplate).toContain(`- #<nr>: ${lineForm}`);
    // CHANGED (spec gedragsbaseline, ADR 0107): Skill, Padregel and AGENTS.md prove with `baseline:` or
    // `geen baseline:` and no longer with a test path; the step at `bewijs <testpad>` is now
    // `<Type|Check|Gouden pad of generator>`.
    // CHANGED (leerlus-herzien/AC-6): the line form is English (part Z); was
    // '- #<nr>: trede <Type|Check|Gouden pad of generator>; bewijs <testpad>'.
    expect(prTemplate).toContain('- #<nr>: step <Type|Check|Golden path or generator>; evidence <test path>');
  });
});
