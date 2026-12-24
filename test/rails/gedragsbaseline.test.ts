import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence';
import { ruleId } from '../support/rule-ids.ts';

// Spec gedragsbaseline AC-7 (ADR 0107): the line forms, the scenario block and the recipe are in the PR template, the
// lesson step of `deliver`, `docs/operations/gedragsbaseline.md` and R-WORK-13. On structure (R-TEST-02), no whole sentences.
const lees = (pad: string) => (existsSync(pad) ? readFileSync(pad, 'utf8') : '');
const skill = lees('.claude/skills/deliver/lessons.md');
const prSjabloon = lees('.github/pull_request_template.md');
const recept = lees('docs/operations/gedragsbaseline.md');
const framework = lees('docs/framework.md');

/** The lesson step of `deliver` up to the next numbered step or heading. */
// CHANGED (deliver/AC-9, R-TEST-02): the lesson step is the file lessons.md of `deliver`, without a number.
function stap8(tekst: string): string {
  // CHANGED (english-conversion-rulebook/AC-18): the step is English; was /^8\. Leerpunt/m.
  const start = tekst.search(/^Lesson \(ADR 0059\)/m);
  if (start === -1) return '';
  const rest = tekst.slice(start);
  const einde = rest.slice(1).search(/^(\d+\.|#+) /m);
  return einde === -1 ? rest : rest.slice(0, einde + 1);
}

const stap = stap8(skill);
// CHANGED (gedragsbaseline/AC-7): the PR template and step 8 are English (spec english-conversion-strings, part Z); was the
// same line form with the Dutch words trede, bewijs, zonder, met and Padregel, as at the base eb57d97.
// CHANGED (ADR 0107, revision 2026-12-23): free counts; was 'without <a>/3, with 3/3'.
const REGEL_BASELINE =
  '- #<nr>: step <Skill|Path rule|AGENTS.md>; evidence baseline: without <a>/<n>, with <b>/<b> (<model>)';
// CHANGED (gedragsbaseline/AC-7): the line form is English (part Z); was the same form with the Dutch words trede, bewijs,
// geen baseline, reden and Padregel, as at the base eb57d97.
const REGEL_GEEN = '- #<nr>: step <Skill|Path rule|AGENTS.md>; evidence no baseline: <reason>';
const KOP_SCENARIO = '### Scenario #<nr>';
// A text step, at most 80 characters without a backtick, then `bewijs geen test`: the old sentence from template and
// skill.
// CHANGED (gedragsbaseline/AC-7): the pattern reads the English form of the same span too (part Z); was the same pattern
// with only Padregel and only the Dutch evidence words (bewijs geen test).
const GEEN_TEST_BIJ_TEKST = /(?:Skill|Padregel|Path rule|AGENTS\.md)[^`]{0,80}`?(?:bewijs geen test|evidence no test)/;
const TEKSTEN: [string, string][] = [
  ['PR template', prSjabloon],
  ['the lesson step of deliver', stap],
];
const TEKSTEN_EN_RECEPT: [string, string][] = [...TEKSTEN, ['the recipe', recept]];

describe('gedragsbaseline/AC-7 line forms and scenario block in template and skill', () => {
  // CHANGED (spec retro, AC-14, ticket 69, R-TEST-02): the line forms, the scenario heading and the recipe path are only
  // in the PR template; step 8 points there. The absence check below still reads both texts.
  test('gedragsbaseline/AC-7: the PR template names both line forms and the scenario heading', () => {
    expect(stap.replace(/\s+/g, ' ')).toContain('and `## Lesson` as in the PR template');
    expect(prSjabloon).toContain(REGEL_BASELINE);
    expect(prSjabloon).toContain(REGEL_GEEN);
    expect(prSjabloon).toContain(KOP_SCENARIO);
  });

  // CHANGED (ADR 0107, revision 2026-12-23): the recipe holds both line forms too.
  test('gedragsbaseline/AC-7: the recipe names both line forms', () => {
    expect(recept).toContain(REGEL_BASELINE);
    expect(recept).toContain(REGEL_GEEN);
  });

  // CHANGED (ADR 0107, revision 2026-12-23): the fixed counts of three are gone from all three texts.
  test.each(TEKSTEN_EN_RECEPT)('gedragsbaseline/AC-7: %s no longer has the counts <a>/3, with 3/3', (...[, tekst]) => {
    expect(tekst).not.toBe('');
    expectAbsent(tekst, /<a>\/3,\s*(?:with|met)\s+3\/3/, {
      recognizes: [
        'evidence baseline: without <a>/3, with 3/3 (<model>)',
        'bewijs baseline: zonder <a>/3, met 3/3 (<model>)',
        'without <a>/3,\nwith 3/3',
      ],
      allows: [REGEL_BASELINE, 'evidence baseline: without 1/3, with 3/3 (opus)'],
    });
  });

  test('gedragsbaseline/AC-7: the PR template refers to the recipe', () => {
    expect(prSjabloon).toContain('docs/operations/gedragsbaseline.md');
  });

  test.each(TEKSTEN)(
    'gedragsbaseline/AC-7: %s no longer has "no test" for Skill, Path rule or AGENTS.md',
    (...[, tekst]) => {
      expect(tekst).not.toBe('');
      expectAbsent(tekst, GEEN_TEST_BIJ_TEKST, {
        recognizes: [
          'Bij Skill, Padregel, AGENTS.md of een integratie- of e2e-test (noem die in de reden):\n`bewijs geen test: <reden>`',
          'Alleen bij Skill, Padregel, AGENTS.md of een integratie- of e2e-test: `bewijs geen test: <reden>`',
          // CHANGED (english-conversion-rulebook/AC-18): English samples beside the Dutch ones.
          'For Skill, Padregel, AGENTS.md or an integration or e2e test (name it in the reason):\n`bewijs geen test: <reden>`',
          'Only for Skill, Padregel, AGENTS.md or an integration or e2e test: `bewijs geen test: <reden>`',
          // CHANGED (gedragsbaseline/AC-7): the English line form of part Z as a sample too.
          'Only for Skill, Path rule, AGENTS.md or an integration or e2e test: `evidence no test: <reason>`',
        ],
        allows: [
          'Bij een integratie- of e2e-test (noem die in de reden): `bewijs geen test: <reden>`',
          'For an integration or e2e test (name it in the reason): `bewijs geen test: <reden>`',
          'Skill, Padregel of AGENTS.md: `bewijs baseline: zonder 1/3, met 3/3 (opus)`; integratie: `bewijs geen test: x`',
          // CHANGED (gedragsbaseline/AC-7): the English allowed forms of part Z as samples too.
          'For an integration or e2e test (name it in the reason): `evidence no test: <reason>`',
          'Skill, Path rule or AGENTS.md: `evidence baseline: without 1/3, with 3/3 (opus)`; integration: `evidence no test: x`',
        ],
      });
    },
  );

  test('gedragsbaseline/AC-7: the line with evidence <test path> names only Type, Check and Golden path or generator', () => {
    // CHANGED (gedragsbaseline/AC-7): the line form is English (part Z); was 'bewijs <testpad>', /trede (<[^>]+>)/ and
    // '<Type|Check|Gouden pad of generator>'.
    const regels = (tekst: string) => tekst.split('\n').filter((regel) => regel.includes('evidence <test path>'));
    const treden = (tekst: string) => regels(tekst).flatMap((regel) => /step (<[^>]+>)/.exec(regel)?.[1] ?? []);
    expect(treden(prSjabloon)).toEqual(['<Type|Check|Golden path or generator>']);
    for (const trede of treden(stap)) expect(trede).toBe('<Type|Check|Golden path or generator>');
  });
});

describe('gedragsbaseline/AC-7 recipe and rulebook', () => {
  test('gedragsbaseline/AC-7: the recipe holds the prompt text with <<< and >>>', () => {
    expect(recept).not.toBe('');
    const regels = recept.split('\n').map((regel) => regel.trim());
    const open = regels.indexOf('<<<');
    const dicht = regels.indexOf('>>>');
    expect(open).toBeGreaterThanOrEqual(0);
    expect(dicht).toBeGreaterThan(open);
    expect(recept).toContain('gedragsbaseline (ADR 0107)');
    expect(recept).toContain('Opdracht: <Prompt uit het scenario>');
  });

  test('gedragsbaseline/AC-7: R-WORK-13 names baseline: and 0107', () => {
    // CHANGED (english-conversion-expand/AC-30): the rulebook id is resolved through ruleId
    const regel = framework.split('\n').find((r) => r.startsWith(`- **${ruleId('R-WERK-13')}**`)) ?? '';
    expect(regel).not.toBe('');
    expect(regel).toContain('baseline:');
    expect(regel).toContain('0107');
  });
});
