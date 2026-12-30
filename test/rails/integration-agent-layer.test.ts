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
const read = (path: string): string => (existsSync(path) ? readFileSync(path, 'utf8') : '');
const skill = read(SKILL);
const template = read('docs/specs/_template.md');
const specTemplate = read('scripts/kit/templates/spec.md.tmpl');
const goldenPath = read('docs/golden-path.md');
// CHANGED (english-conversion-docs/AC-22): the golden path is English; its integration section has this heading.
const CHAPTER = 'Integration with an external service';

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

function headings(text: string): string[] {
  return [...text.matchAll(/^## (.+?)\s*$/gm)].map((match) => match[1] ?? '');
}

// The text of a `## ` section up to the next `## ` heading; empty if the heading is missing.
function section(text: string, heading: string): string {
  const start = new RegExp(`^## ${heading}\\s*$`, 'm').exec(text);
  if (start === null) return '';
  const rest = text.slice(start.index + start[0].length);
  const end = /^## /m.exec(rest);
  return end === null ? rest : rest.slice(0, end.index);
}

// Lines with the word "stop" (also "Stop", not "Stoppen").
const stopRules = skill.split('\n').filter((line) => /\bstop\b/i.test(line));
const catalogue = integrationTraitCatalog();
const values = (built: boolean): string[] =>
  catalogue.flatMap((info) => info.values.filter((item) => item.built === built).map(({ value }) => value));

// CHANGED (build-skills, "Also affects"): AC-7 is now a shared skill (spec shared-skills) that points to "Facts" in the
// repo file; it has no allowed-tools and no facts line, and that heading of the template names `koppelingen`.
describe('koppeling-agentlaag/AC-7: a shared skill that points to the facts of the repo file', () => {
  test('koppeling-agentlaag/AC-7: the skill exists with name and description and is a shared skill', () => {
    const meta = frontmatter(skill);
    const trees = manifestRules(JSON.parse(read('.kit/starter.json'))).trees.map((tree) => String(tree.dir));

    expect(meta['name']).toBe('new-integration');
    expect(meta['description']).toMatch(/\S/);
    expect(trees).toContain('.claude/skills/new-integration');
    expect(existsSync('starter/.claude/skills/new-integration')).toBe(false);
    expect(meta['allowed-tools']).toBeUndefined();
    expect(skill).not.toContain('!`');
  });

  test('koppeling-agentlaag/AC-7: the skill points to "Facts" in the repo file, which names integrations', () => {
    expect(skill.replace(/\s+/g, ' ')).toContain('"Facts" in the repo file');
    expect(section(read('.claude/repo.md'), 'Facts')).toContain('`integrations`');
  });

  test('koppeling-agentlaag/AC-7: the skill is at most 120 lines', () => {
    expect(skill.length).toBeGreaterThan(0);
    expect(skill.trimEnd().split('\n').length).toBeLessThanOrEqual(120);
  });
});

describe('koppeling-agentlaag/AC-8: stop lines follow the catalog', () => {
  test('koppeling-agentlaag/AC-8: the catalog has values with and without a building block', () => {
    expect(values(false).length).toBeGreaterThan(0);
    expect(values(true).length).toBeGreaterThan(0);
  });

  test.each(values(false))('koppeling-agentlaag/AC-8: `%s` (built: false) is on a stop line', (value) => {
    expect(stopRules.filter((line) => line.includes(`\`${value}\``))).not.toHaveLength(0);
  });

  test.each(values(true))('koppeling-agentlaag/AC-8: `%s` (built: true) is on no stop line', (value) => {
    expect(stopRules.filter((line) => line.includes(`\`${value}\``))).toStrictEqual([]);
  });
});

// CHANGED (build-skills, "Also affects"): the six links moved from the skill to the chapter of the golden path (AC-12);
// the skill sends the reader there.
describe('koppeling-agentlaag/AC-9: the way to the six specs and the switch script', () => {
  test('koppeling-agentlaag/AC-9: the skill sends to the chapter in docs/golden-path.md and names the switch script', () => {
    const text = skill.replace(/\s+/g, ' ');

    expect(text).toContain(`"${CHAPTER}"`);
    expect(text).toContain('docs/golden-path.md');
    expect(text).toContain('pnpm integration:switch');
  });

  test.each(SPECS)(
    'koppeling-agentlaag/AC-9: the chapter links to docs/template/specs/%s.md, and the target exists',
    (spec) => {
      const links = [...section(goldenPath, CHAPTER).matchAll(/\]\(([^)\s]+)\)/g)].map((match) => match[1] ?? '');
      const toSpec = links.filter((link) => link.endsWith(`template/specs/${spec}.md`));

      expect(skill).toContain(CHAPTER);
      expect(toSpec).not.toHaveLength(0);
      for (const link of toSpec) expect(existsSync(path.join('docs', link))).toBe(true);
    },
  );
});

describe('koppeling-agentlaag/AC-10: no URL in skill, template and golden path', () => {
  test.each([
    ['the skill', skill],
    // CHANGED (koppeling-agentlaag/AC-10, english-conversion-strings/AC-31): the template section is now headed
    // "Integration". AC text holds: "Integration" is the pair of "Koppeling" in the shared word table (specHeading).
    ['the section "Integration" of _template.md', section(template, 'Integration')],
    [
      'the chapter "Integration with an external service" in the golden path',
      section(goldenPath, CHAPTER), // CHANGED (english-conversion-docs/AC-22, AC text holds)
    ],
  ])('koppeling-agentlaag/AC-10: %s holds no http://, https:// or www.', (_label, text) => {
    expect(text.trim()).not.toBe('');
    for (const forbidden of ['http://', 'https://', 'www.']) expect(text).not.toContain(forbidden);
  });
});

// CHANGED (koppeling-agentlaag/AC-11, english-conversion-strings/AC-31): the spec templates are English since part Y;
// every pin below is the translated form of the same span. AC text holds: the reader reads the heading pair
// Koppeling/Integration and Routes en foutcodes/Routes and error codes and the pair n.v.t./n/a of the shared word table.
describe('koppeling-agentlaag/AC-11: section "Integration" in the spec template', () => {
  const integration = section(template, 'Integration');

  // CHANGED (koppeling-agentlaag/AC-11, english-conversion-strings/AC-31): English heading pair. AC text holds: the
  // headings are the pairs of `## Koppeling` and `## Routes en foutcodes` in the shared word table.
  test('koppeling-agentlaag/AC-11: ## Integration directly follows ## Routes and error codes', () => {
    const list = headings(template);

    expect(list).toContain('Integration');
    expect(list.indexOf('Integration')).toBe(list.indexOf('Routes and error codes') + 1);
  });

  // CHANGED (koppeling-agentlaag/AC-11, english-conversion-strings/AC-31): the six trait names, "n/a" and "app ADR" in
  // English. AC text holds: the six traits are the same six, "n/a" is the pair of "n.v.t.", and the section still names
  // the app ADR.
  test('koppeling-agentlaag/AC-11: the six trait names, "n/a" and the app ADR', () => {
    for (const name of ['authorization', 'direction', 'cadence', 'sensitivity', 'cost and quotas', 'source of truth']) {
      expect(integration.toLowerCase()).toContain(name);
    }
    expect(integration).toContain('n/a');
    // CHANGED (templateregime AC-11, ADR 0089 point 1 and 6): the series 0100+ is withdrawn; the section names the
    // app ADR.
    expect(integration).toContain('app ADR');
  });

  // CHANGED (koppeling-agentlaag/AC-11, english-conversion-strings/AC-31): the six columns in English. AC text holds:
  // the table still has exactly six columns per call, each the translation of the Dutch one.
  test('koppeling-agentlaag/AC-11: a table with exactly the six columns per call', () => {
    const headerLine = integration.split('\n').find((line) => line.trim().startsWith('| Method'));
    const columns = (headerLine ?? '')
      .split('|')
      .map((cell) => cell.trim())
      .filter((cell) => cell !== '');

    expect(columns).toStrictEqual(['Method', 'Path template', 'Timeout', 'Retryable', 'Schema', 'Error code']);
  });

  // OV-3: the skeleton of `pnpm new:resource` follows the same headings (new-resource-spec-vorm stays green).
  // CHANGED (koppeling-agentlaag/AC-11, english-conversion-strings/AC-31): the skeleton is English since part Y.
  // AC text holds: the headings are the word-table pairs and "n/a — no external service." translates the same sentence.
  test('koppeling-agentlaag/AC-11: spec.md.tmpl has ## Integration directly after ## Routes and error codes, with "n/a — no external service."', () => {
    const list = headings(specTemplate);

    expect(list.indexOf('Integration')).toBe(list.indexOf('Routes and error codes') + 1);
    expect(section(specTemplate, 'Integration')).toContain('n/a — no external service.');
  });
});

describe('koppeling-agentlaag/AC-12: chapter in the golden path', () => {
  const chapter = section(goldenPath, CHAPTER); // CHANGED (english-conversion-docs/AC-22, AC text holds)

  test('koppeling-agentlaag/AC-12: ## Integration with an external service exists and names the skill', () => {
    expect(headings(goldenPath)).toContain(CHAPTER); // CHANGED (english-conversion-docs/AC-22, AC text holds)
    expect(headings(goldenPath)).not.toContain('Koppeling met een externe dienst'); // CHANGED (english-conversion-docs/AC-22, AC text holds)
    expect(chapter).toContain('new-integration'); // CHANGED (build-skills, "Also affects"): the new name
  });

  test.each(SPECS)('koppeling-agentlaag/AC-12: the chapter links to the spec %s', (spec) => {
    expect(chapter).toMatch(new RegExp(`\\]\\((?:\\./)?template/specs/${spec}\\.md\\)`));
  });
});

describe('koppeling-agentlaag/AC-13: closing checks of architect and reviewer', () => {
  test.each(['.claude/agents/architect.md', '.claude/agents/reviewer.md'])(
    'koppeling-agentlaag/AC-13: %s names new-integration and facts.mjs integrations',
    (path) => {
      const text = read(path);

      expect(text).toContain('new-integration'); // CHANGED (build-skills, "Also affects"): the new name
      expect(text).toContain('facts.mjs integrations');
    },
  );
});
