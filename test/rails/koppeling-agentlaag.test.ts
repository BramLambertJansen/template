import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { manifestRules } from '../../scripts/kit/starter-assemble.mjs';
import { integrationTraitCatalog } from '../../src/core/api/integrations/index.ts';

// Spec koppeling-agentlaag, AC-7 to AC-13: text checks on the skill `new-integration`, the section "Koppeling" in the
// spec template, the chapter in the golden path and the closing checks of architect and reviewer. AC-8 reads the
// catalogue from core, so a build PR that builds a value also removes the stop rule (and the other way round).

// CHANGED (build-skills, "Also affects"): the skill has its English name and is shared with the starter.
const SKILL = '.claude/skills/new-integration/SKILL.md';
const lees = (pad: string): string => (existsSync(pad) ? readFileSync(pad, 'utf8') : '');
const skill = lees(SKILL);
const sjabloon = lees('docs/specs/_template.md');
const specSjabloon = lees('scripts/kit/templates/spec.md.tmpl');
const goudenPad = lees('docs/gouden-pad.md');
// CHANGED (english-conversion-docs/AC-22): the golden path is English; its integration section has this heading.
const HOOFDSTUK = 'Integration with an external service';

const SPECS = [
  'koppelingsregister',
  'uitgaande-client',
  'geheimen-in-env',
  'netwerk-en-geheim-rails',
  'partnerstap',
  'koppelingsvorm',
];

// Local on purpose: test files import nothing from each other, so the same short parser as in agents.test.ts.
function frontmatter(text: string): Record<string, string> {
  const block = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1] ?? '';
  return Object.fromEntries(
    block
      .split('\n')
      .map((line) => /^([\w-]+):\s*(.*)$/.exec(line))
      .filter((match) => match !== null)
      .map((match) => [match[1] ?? '', match[2] ?? '']),
  );
}

function koppen(tekst: string): string[] {
  return [...tekst.matchAll(/^## (.+?)\s*$/gm)].map((match) => match[1] ?? '');
}

// The text of a `## ` section up to the next `## ` heading; empty if the heading is missing.
function sectie(tekst: string, kop: string): string {
  const start = new RegExp(`^## ${kop}\\s*$`, 'm').exec(tekst);
  if (start === null) return '';
  const rest = tekst.slice(start.index + start[0].length);
  const einde = /^## /m.exec(rest);
  return einde === null ? rest : rest.slice(0, einde.index);
}

// Lines with the word "stop" (also "Stop", not "Stoppen").
const stopregels = skill.split('\n').filter((regel) => /\bstop\b/i.test(regel));
const catalogus = integrationTraitCatalog();
const waarden = (built: boolean): string[] =>
  catalogus.flatMap((info) => info.values.filter((item) => item.built === built).map(({ value }) => value));

// CHANGED (build-skills, "Also affects"): AC-7 is now a shared skill (spec shared-skills) that points to "Facts" in the
// repo file; it has no allowed-tools and no facts line, and that heading of the template names `koppelingen`.
describe('koppeling-agentlaag/AC-7: a shared skill that points to the facts of the repo file', () => {
  test('koppeling-agentlaag/AC-7: the skill exists with name and description and is a shared skill', () => {
    const meta = frontmatter(skill);
    const trees = manifestRules(JSON.parse(lees('.kit/starter.json'))).trees.map((tree) => String(tree.dir));

    expect(meta['name']).toBe('new-integration');
    expect(meta['description']).toMatch(/\S/);
    expect(trees).toContain('.claude/skills/new-integration');
    expect(existsSync('starter/.claude/skills/new-integration')).toBe(false);
    expect(meta['allowed-tools']).toBeUndefined();
    expect(skill).not.toContain('!`');
  });

  test('koppeling-agentlaag/AC-7: the skill points to "Facts" in the repo file, which names koppelingen', () => {
    expect(skill.replace(/\s+/g, ' ')).toContain('"Facts" in the repo file');
    expect(sectie(lees('.claude/repo.md'), 'Facts')).toContain('`koppelingen`');
  });

  test('koppeling-agentlaag/AC-7: the skill is at most 120 lines', () => {
    expect(skill.length).toBeGreaterThan(0);
    expect(skill.trimEnd().split('\n').length).toBeLessThanOrEqual(120);
  });
});

describe('koppeling-agentlaag/AC-8: stop lines follow the catalog', () => {
  test('koppeling-agentlaag/AC-8: the catalog has values with and without a building block', () => {
    expect(waarden(false).length).toBeGreaterThan(0);
    expect(waarden(true).length).toBeGreaterThan(0);
  });

  test.each(waarden(false))('koppeling-agentlaag/AC-8: `%s` (built: false) is on a stop line', (value) => {
    expect(stopregels.filter((regel) => regel.includes(`\`${value}\``))).not.toHaveLength(0);
  });

  test.each(waarden(true))('koppeling-agentlaag/AC-8: `%s` (built: true) is on no stop line', (value) => {
    expect(stopregels.filter((regel) => regel.includes(`\`${value}\``))).toStrictEqual([]);
  });
});

// CHANGED (build-skills, "Also affects"): the six links moved from the skill to the chapter of the golden path (AC-12);
// the skill sends the reader there.
describe('koppeling-agentlaag/AC-9: the way to the six specs and the switch script', () => {
  test('koppeling-agentlaag/AC-9: the skill sends to the chapter in docs/gouden-pad.md and names the switch script', () => {
    const tekst = skill.replace(/\s+/g, ' ');

    expect(tekst).toContain(`"${HOOFDSTUK}"`);
    expect(tekst).toContain('docs/gouden-pad.md');
    expect(tekst).toContain('pnpm integration:switch');
  });

  test.each(SPECS)(
    'koppeling-agentlaag/AC-9: the chapter links to docs/template/specs/%s.md, and the target exists',
    (spec) => {
      const links = [...sectie(goudenPad, HOOFDSTUK).matchAll(/\]\(([^)\s]+)\)/g)].map((match) => match[1] ?? '');
      const naarSpec = links.filter((link) => link.endsWith(`template/specs/${spec}.md`));

      expect(skill).toContain(HOOFDSTUK);
      expect(naarSpec).not.toHaveLength(0);
      for (const link of naarSpec) expect(existsSync(path.join('docs', link))).toBe(true);
    },
  );
});

describe('koppeling-agentlaag/AC-10: no URL in skill, template and golden path', () => {
  test.each([
    ['the skill', skill],
    // CHANGED (koppeling-agentlaag/AC-10, english-conversion-strings/AC-31): the template section is now headed
    // "Integration". AC text holds: "Integration" is the pair of "Koppeling" in the shared word table (specHeading).
    ['the section "Integration" of _template.md', sectie(sjabloon, 'Integration')],
    [
      'the chapter "Integration with an external service" in the golden path',
      sectie(goudenPad, HOOFDSTUK), // CHANGED (english-conversion-docs/AC-22)
    ],
  ])('koppeling-agentlaag/AC-10: %s holds no http://, https:// or www.', (_label, tekst) => {
    expect(tekst.trim()).not.toBe('');
    for (const verboden of ['http://', 'https://', 'www.']) expect(tekst).not.toContain(verboden);
  });
});

// CHANGED (koppeling-agentlaag/AC-11, english-conversion-strings/AC-31): the spec templates are English since part Y;
// every pin below is the translated form of the same span. AC text holds: the reader reads the heading pair
// Koppeling/Integration and Routes en foutcodes/Routes and error codes and the pair n.v.t./n/a of the shared word table.
describe('koppeling-agentlaag/AC-11: section "Integration" in the spec template', () => {
  const koppeling = sectie(sjabloon, 'Integration');

  // CHANGED (koppeling-agentlaag/AC-11, english-conversion-strings/AC-31): English heading pair. AC text holds: the
  // headings are the pairs of `## Koppeling` and `## Routes en foutcodes` in the shared word table.
  test('koppeling-agentlaag/AC-11: ## Integration directly follows ## Routes and error codes', () => {
    const lijst = koppen(sjabloon);

    expect(lijst).toContain('Integration');
    expect(lijst.indexOf('Integration')).toBe(lijst.indexOf('Routes and error codes') + 1);
  });

  // CHANGED (koppeling-agentlaag/AC-11, english-conversion-strings/AC-31): the six trait names, "n/a" and "app ADR" in
  // English. AC text holds: the six traits are the same six, "n/a" is the pair of "n.v.t.", and the section still names
  // the app ADR.
  test('koppeling-agentlaag/AC-11: the six trait names, "n/a" and the app ADR', () => {
    for (const naam of ['authorization', 'direction', 'cadence', 'sensitivity', 'cost and quotas', 'source of truth']) {
      expect(koppeling.toLowerCase()).toContain(naam);
    }
    expect(koppeling).toContain('n/a');
    // CHANGED (templateregime AC-11, ADR 0089 point 1 and 6): the series 0100+ is withdrawn; the section names the
    // app ADR.
    expect(koppeling).toContain('app ADR');
  });

  // CHANGED (koppeling-agentlaag/AC-11, english-conversion-strings/AC-31): the six columns in English. AC text holds:
  // the table still has exactly six columns per call, each the translation of the Dutch one.
  test('koppeling-agentlaag/AC-11: a table with exactly the six columns per call', () => {
    const kopregel = koppeling.split('\n').find((regel) => regel.trim().startsWith('| Method'));
    const kolommen = (kopregel ?? '')
      .split('|')
      .map((cel) => cel.trim())
      .filter((cel) => cel !== '');

    expect(kolommen).toStrictEqual(['Method', 'Path template', 'Timeout', 'Retryable', 'Schema', 'Error code']);
  });

  // OV-3: the skeleton of `pnpm new:resource` follows the same headings (new-resource-spec-vorm stays green).
  // CHANGED (koppeling-agentlaag/AC-11, english-conversion-strings/AC-31): the skeleton is English since part Y.
  // AC text holds: the headings are the word-table pairs and "n/a — no external service." translates the same sentence.
  test('koppeling-agentlaag/AC-11: spec.md.tmpl has ## Integration directly after ## Routes and error codes, with "n/a — no external service."', () => {
    const lijst = koppen(specSjabloon);

    expect(lijst.indexOf('Integration')).toBe(lijst.indexOf('Routes and error codes') + 1);
    expect(sectie(specSjabloon, 'Integration')).toContain('n/a — no external service.');
  });
});

describe('koppeling-agentlaag/AC-12: chapter in the golden path', () => {
  const hoofdstuk = sectie(goudenPad, HOOFDSTUK); // CHANGED (english-conversion-docs/AC-22)

  test('koppeling-agentlaag/AC-12: ## Integration with an external service exists and names the skill', () => {
    expect(koppen(goudenPad)).toContain(HOOFDSTUK); // CHANGED (english-conversion-docs/AC-22)
    expect(koppen(goudenPad)).not.toContain('Koppeling met een externe dienst'); // CHANGED (english-conversion-docs/AC-22)
    expect(hoofdstuk).toContain('new-integration'); // CHANGED (build-skills, "Also affects"): the new name
  });

  test.each(SPECS)('koppeling-agentlaag/AC-12: the chapter links to the spec %s', (spec) => {
    expect(hoofdstuk).toMatch(new RegExp(`\\]\\((?:\\./)?template/specs/${spec}\\.md\\)`));
  });
});

describe('koppeling-agentlaag/AC-13: closing checks of architect and reviewer', () => {
  test.each(['.claude/agents/architect.md', '.claude/agents/reviewer.md'])(
    'koppeling-agentlaag/AC-13: %s names new-integration and feiten.mjs koppelingen',
    (pad) => {
      const tekst = lees(pad);

      expect(tekst).toContain('new-integration'); // CHANGED (build-skills, "Also affects"): the new name
      expect(tekst).toContain('feiten.mjs koppelingen');
    },
  );
});
