import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence';

// Spec agents-leveren (point 1b): the developer loads the right skill per step. The router names every build skill; a
// new skill directory without a row turns this test red, so it does not silently fall outside the router.
const UITZONDERINGEN = [
  'council',
  // CHANGED (deliver/AC-1, R-TEST-02): was `opleveren`.
  'deliver',
  'dependency-vetting',
  'handoff',
  'intake',
  'merge-conflicts',
  'plan',
  'security-review',
  'skill-sharpen',
  'spec',
];
// GEWIJZIGD (english-conversion-rulebook/AC-14): the developer instruction is English, so is the router heading.
const KOP = '## Which skill you load';

/** The skill names in the second column of the router table under `KOP`. */
function routerSkills(tekst: string): string[] {
  const start = tekst.indexOf(KOP);
  if (start === -1) return [];
  const rest = tekst.slice(start + KOP.length);
  const einde = rest.search(/\n## |\n\d+\. /);
  const sectie = einde === -1 ? rest : rest.slice(0, einde);
  return sectie
    .split('\n')
    .filter((regel) => regel.startsWith('|') && !/^\|\s*-/.test(regel))
    .map((regel) => /`([\w-]+)`\s*\|\s*$/.exec(regel)?.[1])
    .filter((naam) => naam !== undefined);
}

/** What is wrong between the router and the skill directories; empty is good. */
function routerFouten(tekst: string, skills: readonly string[]): string[] {
  const inRouter = routerSkills(tekst);
  const verwacht = skills.filter((skill) => !UITZONDERINGEN.includes(skill));
  return [
    ...verwacht
      .filter((skill) => !inRouter.includes(skill))
      .map((skill) => `skill without a row in the router: ${skill}`),
    ...inRouter.filter((naam) => !skills.includes(naam)).map((naam) => `row without a skill directory: ${naam}`),
  ];
}

const developer = readFileSync('.claude/agents/developer.md', 'utf8');
const skillmappen = readdirSync('.claude/skills', { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);

describe('agents-leveren/AC-9 the skill router in the developer', () => {
  test('agents-leveren/AC-9 every build skill has a row and every row a skill directory', () => {
    expect(routerSkills(developer).length).toBeGreaterThan(0);
    expect(routerFouten(developer, skillmappen)).toStrictEqual([]);
  });

  test('agents-leveren/AC-9 a new skill directory without a row turns the check red', () => {
    expect(routerFouten(developer, [...skillmappen, 'nieuwe-skill'])).toStrictEqual([
      'skill without a row in the router: nieuwe-skill',
    ]);
  });

  test('agents-leveren/AC-9 a row without a skill directory turns the check red', () => {
    expect(
      routerFouten(
        developer,
        skillmappen.filter((skill) => skill !== 'migration'),
      ),
    ).toStrictEqual(['row without a skill directory: migration']);
  });
});

describe('agents-leveren/AC-10 no copy of AGENTS.md in the developer', () => {
  // GEWIJZIGD (english-conversion-rulebook/AC-14): English absence assertions beside the Dutch ones, and point 5 in
  // English key words.
  test('agents-leveren/AC-10 english-conversion-rulebook/AC-14 the rules from AGENTS.md are no longer there, point 5 is', () => {
    for (const kopie of ['Regels uit AGENTS.md', 'geen casts', 'eslint-disable'])
      expect(developer).not.toContain(kopie);
    expectAbsent(developer, /Rules from AGENTS\.md/, { recognizes: ['Rules from AGENTS.md'] });
    expectAbsent(developer, /\bno casts\b/i, { recognizes: ['no casts', 'No casts'], allows: ['no castle'] });
    // R-TEST-02: structure, no whole sentence. Point 5 exists and is about pushing by the main session.
    const punt5 = developer.split('\n').find((regel) => regel.startsWith('5. ')) ?? '';
    expect(punt5).toMatch(/\bpush\b/);
    // CHANGED (agents-leveren PR-5, review B2): merging belongs to point 5 too.
    expect(punt5).toMatch(/\bmerge\b/);
    expect(punt5).toMatch(/main session/);
  });
});
