import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { VLOER_EIGEN } from '../../scripts/kit/floor.mjs';
import { ownSkillList, skillFault } from '../../scripts/kit/own-skills.mjs';
import { hardeRedenen } from '../../scripts/kit/pr-merge.mjs';

// Spec land-own-skills AC-1, AC-2 and AC-16, and the content rules of point 3 over the nine real skills.
const ROOT = path.join(import.meta.dirname, '../..');
const REPO = 'BramLambertJansen/template';

const NINE = [
  '.claude/skills/council/SKILL.md',
  '.claude/skills/debug/SKILL.md',
  '.claude/skills/handoff/SKILL.md',
  '.claude/skills/merge-conflicts/SKILL.md',
  '.claude/skills/new-component/SKILL.md',
  '.claude/skills/new-screen/SKILL.md',
  '.claude/skills/plan/SKILL.md',
  '.claude/skills/tdd/SKILL.md',
  '.claude/skills/adopt-design/SKILL.md',
];
const NEVER = [
  'security-review',
  'deliver',
  'migration',
  'new-route',
  'new-integration',
  'spec',
  'dependency-vetting',
  'skill-sharpen',
  'intake',
];

const read = (file: string) => readFileSync(path.join(ROOT, file), 'utf8');
const json = (file: string): unknown => JSON.parse(read(file));
const field = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;

describe('land-own-skills/AC-1: the list in .claude/gates.json', () => {
  test('land-own-skills/AC-1: ownSkills is exactly the nine existing skills and none that must stay with the owner', () => {
    const listed: unknown = field(json('.claude/gates.json'), 'ownSkills');
    const paths = Array.isArray(listed) ? listed.map(String) : [];

    expect(paths.toSorted()).toStrictEqual(NINE.toSorted());
    expect(paths.filter((file) => !existsSync(path.join(ROOT, file)))).toStrictEqual([]);
    expect(paths.filter((file) => NEVER.some((name) => file === `.claude/skills/${name}/SKILL.md`))).toStrictEqual([]);
    expect(paths.filter((file) => file.startsWith('.claude/agents/') || file.startsWith('plugins/'))).toStrictEqual([]);
  });
});

const DEBUG = '.claude/skills/debug/SKILL.md';
const TDD = '.claude/skills/tdd/SKILL.md';
const gates = (ownSkills: unknown, repository: string | null = REPO): Record<string, unknown> => ({
  ...(repository === null ? {} : { onderhoud: { repository } }),
  ownSkills,
});
const listOf = (value: unknown, repo = REPO) => [...ownSkillList(value, repo)].toSorted();

describe('land-own-skills/AC-2: ownSkillList', () => {
  test('land-own-skills/AC-2: the paths for the repository of onderhoud', () => {
    expect(listOf(gates([DEBUG, TDD]))).toStrictEqual([DEBUG, TDD]);
  });

  test.each<[string, unknown]>([
    ['another repository', gates([DEBUG], 'someone/app')],
    ['both onderhoud and maintenance', { ...gates([DEBUG]), maintenance: { repository: REPO } }],
    ['no onderhoud', gates([DEBUG], null)],
    ['no key', { onderhoud: { repository: REPO } }],
    ['no list: a string', gates(DEBUG)],
    ['no list: an object', gates({ [DEBUG]: true })],
    ['an entry that is no string', gates([DEBUG, 7])],
    ['a glob', gates([DEBUG, '.claude/skills/*/SKILL.md'])],
    ['a path with ..', gates([DEBUG, '.claude/skills/../SKILL.md'])],
    ['a path that leaves the skills with ..', gates([DEBUG, '.claude/skills/tdd/../../hooks/SKILL.md'])],
    ['an agent file', gates([DEBUG, '.claude/agents/reviewer.md'])],
    ['another file in a skill folder', gates([DEBUG, '.claude/skills/deliver/landing.md'])],
    ['a double entry', gates([DEBUG, TDD, DEBUG])],
    ['gates that are null', null],
    ['gates that are a list', [DEBUG]],
  ])('land-own-skills/AC-2: %s gives an empty set', (_name, value) => {
    expect(listOf(value)).toStrictEqual([]);
  });
});

const bytes = (text: string) => new TextEncoder().encode(text);

describe('land-own-skills: the nine real skills pass the content rules as they are', () => {
  test.each(NINE)('land-own-skills: %s holds nothing the content rules refuse', (file) => {
    const text = read(file);
    const description = text.split('\n').find((line) => line.startsWith('description: ')) ?? '';
    const value = description.slice('description: '.length);

    expect(text.split('\n').filter((line) => /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(line))).toStrictEqual([]);
    expect(text.split('\n').filter((line) => line.includes('!`') || /(```|~~~).*!/.test(line))).toStrictEqual([]);
    expect(value).toMatch(/^[\p{L}\p{N}]/u);
    expect([': ', ' #', '---'].filter((mark) => value.includes(mark))).toStrictEqual([]);
    expect(value.slice(-1)).not.toBe(':');
    // Against an older description, so that the description counts as changed and its rule applies.
    const before = text.replace(description, 'description: Older text.');
    expect(skillFault(bytes(before), bytes(text))).toBeNull();
  });
});

const OWN_MODULE = 'scripts/kit/own-skills.mjs';

describe('land-own-skills/AC-16: the module is a floor file', () => {
  test('land-own-skills/AC-16: own-skills.mjs is in VLOER_EIGEN and every change to it is refused', () => {
    const floor = json('.kit/floor.json');
    const refusal = [`touches a floor file (${OWN_MODULE}): the owner lands it`];

    expect(VLOER_EIGEN).toContain(OWN_MODULE);
    for (const status of ['modified', 'added', 'removed'])
      expect(hardeRedenen([{ filename: OWN_MODULE, status }], floor)).toStrictEqual(refusal);
    const renamed = { filename: 'scripts/kit/elsewhere.mjs', previous_filename: OWN_MODULE, status: 'renamed' };
    expect(hardeRedenen([renamed], floor)).toStrictEqual(refusal);
  });
});
