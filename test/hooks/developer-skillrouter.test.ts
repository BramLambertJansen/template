import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence';

// Spec agents-leveren (point 1b): the developer loads the right skill per step. The router names every build skill; a
// new skill directory without a row turns this test red, so it does not silently fall outside the router.
const EXCEPTIONS = [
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
// CHANGED (english-conversion-rulebook/AC-14, AC text holds): the developer instruction is English, so is the router heading.
const HEADING = '## Which skill you load';

/** The skill names in the second column of the router table under `HEADING`. */
function routerSkills(text: string): string[] {
  const start = text.indexOf(HEADING);
  if (start === -1) return [];
  const rest = text.slice(start + HEADING.length);
  const end = rest.search(/\n## |\n\d+\. /);
  const section = end === -1 ? rest : rest.slice(0, end);
  return section
    .split('\n')
    .filter((line) => line.startsWith('|') && !/^\|\s*-/.test(line))
    .map((line) => /`([\w-]+)`\s*\|\s*$/.exec(line)?.[1])
    .filter((name) => name !== undefined);
}

/** What is wrong between the router and the skill directories; empty is good. */
function routerErrors(text: string, skills: readonly string[]): string[] {
  const inRouter = routerSkills(text);
  const expected = skills.filter((skill) => !EXCEPTIONS.includes(skill));
  return [
    ...expected
      .filter((skill) => !inRouter.includes(skill))
      .map((skill) => `skill without a row in the router: ${skill}`),
    ...inRouter.filter((name) => !skills.includes(name)).map((name) => `row without a skill directory: ${name}`),
  ];
}

const developer = readFileSync('.claude/agents/developer.md', 'utf8');
const skillDirs = readdirSync('.claude/skills', { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);

describe('agents-leveren/AC-9 the skill router in the developer', () => {
  test('agents-leveren/AC-9 every build skill has a row and every row a skill directory', () => {
    expect(routerSkills(developer).length).toBeGreaterThan(0);
    expect(routerErrors(developer, skillDirs)).toStrictEqual([]);
  });

  test('agents-leveren/AC-9 a new skill directory without a row turns the check red', () => {
    expect(routerErrors(developer, [...skillDirs, 'nieuwe-skill'])).toStrictEqual([
      'skill without a row in the router: nieuwe-skill',
    ]);
  });

  test('agents-leveren/AC-9 a row without a skill directory turns the check red', () => {
    expect(
      routerErrors(
        developer,
        skillDirs.filter((skill) => skill !== 'migration'),
      ),
    ).toStrictEqual(['row without a skill directory: migration']);
  });
});

describe('agents-leveren/AC-10 no copy of AGENTS.md in the developer', () => {
  // CHANGED (english-conversion-rulebook/AC-14, AC text holds): English absence assertions beside the Dutch ones, and point 5 in
  // English key words.
  test('agents-leveren/AC-10 english-conversion-rulebook/AC-14 the rules from AGENTS.md are no longer there, point 5 is', () => {
    for (const copy of ['Regels uit AGENTS.md', 'geen casts', 'eslint-disable']) expect(developer).not.toContain(copy);
    expectAbsent(developer, /Rules from AGENTS\.md/, { recognizes: ['Rules from AGENTS.md'] });
    expectAbsent(developer, /\bno casts\b/i, { recognizes: ['no casts', 'No casts'], allows: ['no castle'] });
    // R-TEST-02: structure, no whole sentence. Point 5 exists and is about pushing by the main session.
    const point5 = developer.split('\n').find((line) => line.startsWith('5. ')) ?? '';
    expect(point5).toMatch(/\bpush\b/);
    // CHANGED (agents-leveren PR-5, review B2): merging belongs to point 5 too.
    expect(point5).toMatch(/\bmerge\b/);
    expect(point5).toMatch(/main session/);
  });
});
