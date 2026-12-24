// Table-driven guard against Dutch creeping back into the rulebook (spec english-conversion-rulebook, deel A, AC-20, D15).
//
// For each verbatim file present in test/scripts/fixtures/english-conversion/rulebook/verbatim/ it reads the source file
// the name points to (the source path with `/` as `__` and `.json` added, for example `.claude__agents__reviewer.md.json`
// for `.claude/agents/reviewer.md`) and runs the language detector of scripts/kit/check-language.mjs on it (extractUnits
// and isDutch with the parser keywords of the repository). The only Dutch units a source may hold are the ones its
// verbatim file lists. A missing `verbatim/` folder counts as empty: deel A ships no verbatim file, each translation part
// adds the files of its own sources. Phase 9 replaces this test with the strict language check.
//
// Shape of a verbatim file (chosen by the tester, the spec leaves it open): `{ "units": string[] }`, each string the
// exact text of one unit as `extractUnits` returns it (a Markdown paragraph with its lines joined by one space).
// A source is red when
//   - it holds a Dutch unit that its verbatim file does not list,
//   - its verbatim file lists a unit that is not a Dutch unit of the source (no longer held, or no longer Dutch), or
//   - its verbatim file names a source that does not exist.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { extractUnits } from '../../scripts/kit/check-language.mjs';
import { isDutch, readParserKeywords } from '../../scripts/kit/language-detector.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const FIXTURES = path.join(ROOT, 'test/scripts/fixtures/english-conversion/rulebook');
const VERBATIM = path.join(FIXTURES, 'verbatim');
const DEEL_A = path.join(FIXTURES, 'deel-a');

interface Unit {
  kind: string;
  text: string;
  line: number;
}
const units = unsafeCast<(file: string, text: string) => Unit[]>(extractUnits, 'JS module without types');
const dutch = unsafeCast<(text: string, keywords: readonly string[]) => boolean>(isDutch, 'JS module without types');
const keywordsOf = unsafeCast<(root: string) => string[]>(readParserKeywords, 'JS module without types');

/** The source path a verbatim file belongs to: `.claude__agents__reviewer.md.json` gives `.claude/agents/reviewer.md`. */
const sourceOf = (verbatimName: string): string => verbatimName.replace(/\.json$/, '').replaceAll('__', '/');

/** The verbatim files whose source does not exist. */
const orphans = (names: readonly string[], exists: (file: string) => boolean): string[] =>
  names.filter((name) => !exists(sourceOf(name)));

function listed(verbatimText: string): string[] {
  const parsed = unsafeCast<{ units?: unknown }>(JSON.parse(verbatimText), 'verbatim file is a JSON object');
  expect(Array.isArray(parsed.units), 'a verbatim file holds { "units": string[] }').toBe(true);
  return unsafeCast<string[]>(parsed.units, 'checked above');
}

/** The reasons a source is red against its verbatim file; empty when it is green. */
function problems(source: string, sourceText: string, allowed: readonly string[]): string[] {
  const dutchUnits = units(source, sourceText).filter((unit) => dutch(unit.text, keywordsOf(ROOT)));
  const texts = new Set(dutchUnits.map((unit) => unit.text));
  return [
    ...dutchUnits
      .filter((unit) => !allowed.includes(unit.text))
      .map((unit) => `${source}:${String(unit.line)}: Dutch unit not listed in the verbatim file`),
    ...allowed.filter((text) => !texts.has(text)).map((text) => `${source}: listed unit not held: ${text}`),
  ];
}

const read = (file: string): string => readFileSync(file, 'utf8');
const fixtureSource = (): string => read(path.join(DEEL_A, 'source.md'));
const fixtureUnits = (): string[] => listed(read(path.join(DEEL_A, 'source.md.json')));
const SENTENCE = 'Wanneer een controle faalt, moet de oorzaak worden opgelost in de code zelf.';

describe('english-conversion-rulebook/AC-20: the fixture of deel-a/', () => {
  test('english-conversion-rulebook/AC-20: the fixture holds exactly one Dutch unit and it is the listed one', () => {
    const found = units('source.md', fixtureSource()).filter((unit) => dutch(unit.text, keywordsOf(ROOT)));
    expect(found.map((unit) => unit.text)).toEqual(fixtureUnits());
    expect(fixtureUnits()).toHaveLength(1);
  });

  test('english-conversion-rulebook/AC-20: the English source with its one allowed Dutch unit is green', () => {
    expect(problems('source.md', fixtureSource(), fixtureUnits())).toEqual([]);
  });

  test('english-conversion-rulebook/AC-20: one more Dutch sentence in the source is red', () => {
    const found = problems('source.md', `${fixtureSource()}\n${SENTENCE}\n`, fixtureUnits());
    expect(found).toHaveLength(1);
    expect(found[0]).toContain('Dutch unit not listed');
  });

  test('english-conversion-rulebook/AC-20: a verbatim file that lists a unit the source no longer holds is red', () => {
    const found = problems('source.md', fixtureSource(), [...fixtureUnits(), SENTENCE]);
    expect(found).toEqual([`source.md: listed unit not held: ${SENTENCE}`]);
  });

  test('english-conversion-rulebook/AC-20: a listed unit that is no longer Dutch in the source is red', () => {
    const english = fixtureSource().replace(
      'De eigenaar keurt de wijziging goed voordat de hoofdsessie de pull request samenvoegt.',
      'The owner approves the change before the main session merges the pull request.',
    );
    const found = problems('source.md', english, fixtureUnits());
    expect(found).toHaveLength(1);
    expect(found[0]).toContain('listed unit not held');
  });

  test('english-conversion-rulebook/AC-20: a fully English source with an empty verbatim list is green', () => {
    expect(problems('source.md', '# Title\n\nThe tester writes the red tests first.\n', [])).toEqual([]);
  });
});

// Deel G (AC-19): the skill opleveren. The quoted section names, PR-body forms and code spans are not units the detector
// classes as Dutch, so its verbatim file lists no unit; the generic AC-20 test holds the skill to that empty list.
const OPLEVEREN = '.claude/skills/opleveren/SKILL.md';
const OPLEVEREN_VERBATIM = path.join(VERBATIM, '.claude__skills__opleveren__SKILL.md.json');
const OPLEVEREN_HEADINGS = ['## CI loop until green', '## Merging', '## Cleanup'];

describe('english-conversion-rulebook/AC-19: the skill opleveren', () => {
  test('english-conversion-rulebook/AC-19: its verbatim file exists and lists exactly the Dutch units the detector finds', () => {
    expect(existsSync(OPLEVEREN_VERBATIM)).toBe(true);
    const text = read(path.join(ROOT, OPLEVEREN));
    const found = units(OPLEVEREN, text)
      .filter((unit) => dutch(unit.text, keywordsOf(ROOT)))
      .map((unit) => unit.text);
    expect(listed(read(OPLEVEREN_VERBATIM))).toEqual(found);
  });

  test('english-conversion-rulebook/AC-19: the skill holds the English headings and the step 8. Lesson', () => {
    const skill = read(path.join(ROOT, OPLEVEREN));
    for (const heading of OPLEVEREN_HEADINGS) {
      expect(skill.split('\n').includes(heading), heading).toBe(true);
    }
    expect(skill.split('\n').some((line) => line.startsWith('8. Lesson'))).toBe(true);
  });

  // The Dutch base itself is not quoted here (it would add Dutch units to test/docs, D10): the skill with its English
  // headings and step 8 renamed stands in for it; the PR records the run against the real base.
  test('english-conversion-rulebook/AC-19: the skill without its English headings and step fails the assertions', () => {
    const renamed = read(path.join(ROOT, OPLEVEREN))
      .replace(/^## (?:CI loop until green|Merging|Cleanup)$/gm, '## Renamed')
      .replace(/^8\. Lesson/m, '8. Renamed');
    const lines = renamed.split('\n');
    for (const heading of OPLEVEREN_HEADINGS) {
      expect(lines.includes(heading), heading).toBe(false);
    }
    expect(lines.some((line) => line.startsWith('8. Lesson'))).toBe(false);
  });

  test('english-conversion-rulebook/AC-19: a Dutch sentence appended to the skill is red', () => {
    const skill = read(path.join(ROOT, OPLEVEREN));
    const found = problems(OPLEVEREN, `${skill}\n${SENTENCE}\n`, listed(read(OPLEVEREN_VERBATIM)));
    expect(found).toHaveLength(1);
    expect(found[0]).toContain('Dutch unit not listed');
  });
});

describe('english-conversion-rulebook/AC-20: the verbatim name maps to its source', () => {
  test.each([
    ['.claude__agents__reviewer.md.json', '.claude/agents/reviewer.md'],
    ['AGENTS.md.json', 'AGENTS.md'],
    ['docs__framework.md.json', 'docs/framework.md'],
    ['.claude__skills__opleveren__SKILL.md.json', '.claude/skills/opleveren/SKILL.md'],
  ])('english-conversion-rulebook/AC-20: %s names %s', (name, source) => {
    expect(sourceOf(name)).toBe(source);
  });
});

// Deel E (AC-15): the five agent files. Their verbatim files list no Dutch unit: the quoted Dutch section names sit in
// code spans or quotes the detector does not class as Dutch, so the generic test above holds each agent to an empty
// list; the test below names that list per agent so a drift is visible.
const DEEL_E_AGENTS = ['architect', 'developer', 'docs', 'reviewer', 'tester'];
const DEEL_E_EXPECTED: readonly string[] = [];

describe('english-conversion-rulebook/AC-15: the five agent files', () => {
  test.each(DEEL_E_AGENTS)('english-conversion-rulebook/AC-15: %s holds only the Dutch units of its verbatim file', (agent) => {
    const source = `.claude/agents/${agent}.md`;
    const allowed = listed(read(path.join(VERBATIM, `.claude__agents__${agent}.md.json`)));
    expect(allowed, `${agent} lists exactly the expected Dutch units`).toEqual(DEEL_E_EXPECTED);
    expect(problems(source, read(path.join(ROOT, source)), allowed)).toEqual([]);
  });

  test('english-conversion-rulebook/AC-15: one Dutch sentence added to the reviewer is red against its verbatim list', () => {
    const source = '.claude/agents/reviewer.md';
    const allowed = listed(read(path.join(VERBATIM, '.claude__agents__reviewer.md.json')));
    const found = problems(source, `${read(path.join(ROOT, source))}\n${SENTENCE}\n`, allowed);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain('Dutch unit not listed');
  });
});

// Deel F (AC-17): the eight build skills. Their verbatim files list no Dutch unit: the quoted section names
// ("Een tweede schil", the heading of docs/gouden-pad.md) sit in code spans or quotes the detector does not class as
// Dutch, so the generic test below holds each skill to an empty list; the test here names that list per skill. The
// skill names, the quoted heading and the Dutch base paragraph live in the fixture deel-f/fixture.json.
interface DeelF {
  skills: string[];
  goudenPadHeading: string;
  oldQuote: string;
  dutchNieuwRoute: string;
}
const DEEL_F = unsafeCast<DeelF>(
  JSON.parse(read(path.join(FIXTURES, 'deel-f', 'fixture.json'))),
  'deel-f fixture is a JSON object of this shape',
);
// CHANGED (english-conversion-docs/AC-22): deel U translates docs/gouden-pad.md, so `goudenPadHeading` in the fixture is
// the English heading at line 19 that new-route quotes; its Dutch base paragraph still lacks it.
// CHANGED (build-skills/AC-1): the skill is now `new-route` and goes to the starter too, whose heading has `<name>`: it quotes
// the start of the heading that both have.
const GOUDEN_PAD_HEADING = DEEL_F.goudenPadHeading;
const DUTCH_NIEUW_ROUTE = DEEL_F.dutchNieuwRoute;
const QUOTED_START = 'Start with `pnpm new:resource';

describe('english-conversion-rulebook/AC-17: the eight build skills', () => {
  test('english-conversion-rulebook/AC-17: the fixture names the eight skills of deel F', () => {
    expect(DEEL_F.skills).toHaveLength(8);
    for (const skill of DEEL_F.skills) expect(existsSync(path.join(ROOT, `.claude/skills/${skill}/SKILL.md`)), skill).toBe(true);
  });

  test.each(DEEL_F.skills)('english-conversion-rulebook/AC-17: %s holds only the Dutch units of its verbatim file', (skill) => {
    const source = `.claude/skills/${skill}/SKILL.md`;
    const allowed = listed(read(path.join(VERBATIM, `.claude__skills__${skill}__SKILL.md.json`)));
    expect(allowed, `${skill} lists no Dutch unit`).toEqual([]);
    expect(problems(source, read(path.join(ROOT, source)), allowed)).toEqual([]);
  });

  test('english-conversion-rulebook/AC-17: a Dutch new-route paragraph is red against an empty verbatim list', () => {
    expect(problems('.claude/skills/new-route/SKILL.md', `${DUTCH_NIEUW_ROUTE}\n`, [])).toHaveLength(1);
  });

  test('english-conversion-rulebook/AC-17: new-route quotes the heading of docs/gouden-pad.md and not "Nieuwe resource"', () => {
    const route = read(path.join(ROOT, '.claude/skills/new-route/SKILL.md'));
    const heading = read(path.join(ROOT, 'docs/gouden-pad.md')).split('\n')[18];
    expect(heading).toBe(`## ${GOUDEN_PAD_HEADING}`);
    expect(heading?.startsWith(`## ${QUOTED_START}`)).toBe(true);
    expect(route).toContain(`"${QUOTED_START}`);
    expect(route).not.toContain(DEEL_F.oldQuote);
  });

  test('english-conversion-rulebook/AC-17: the Dutch base of new-route fails the heading assertions', () => {
    expect(DUTCH_NIEUW_ROUTE).not.toContain(`"${QUOTED_START}`);
    expect(DUTCH_NIEUW_ROUTE).toContain(DEEL_F.oldQuote);
  });
});

describe('english-conversion-rulebook/AC-20: the rulebook sources against their verbatim files', () => {
  // A missing verbatim/ folder counts as empty: no source is checked and the test below still runs.
  const names = existsSync(VERBATIM) ? readdirSync(VERBATIM).filter((name) => name.endsWith('.json')) : [];

  test('english-conversion-rulebook/AC-20: every verbatim file names an existing source', () => {
    expect(orphans(names, (file) => existsSync(path.join(ROOT, file)))).toEqual([]);
  });

  test.each(names)('english-conversion-rulebook/AC-20: %s: the source holds no Dutch unit beyond its verbatim file', (name) => {
    const source = sourceOf(name);
    expect(existsSync(path.join(ROOT, source)), `${source} does not exist`).toBe(true);
    expect(problems(source, read(path.join(ROOT, source)), listed(read(path.join(VERBATIM, name))))).toEqual([]);
  });

  test('english-conversion-rulebook/AC-20: a verbatim file whose source does not exist is red', () => {
    const exists = (file: string): boolean => file === 'AGENTS.md';
    expect(orphans(['AGENTS.md.json', 'docs__no-such-file.md.json'], exists)).toEqual(['docs__no-such-file.md.json']);
    expect(orphans(['AGENTS.md.json'], exists)).toEqual([]);
  });
});

// Deel C (AC-11): AGENTS.md and CLAUDE.md. Their verbatim files list no Dutch unit: the quoted section names and the
// code spans are not units the detector classes as Dutch, so the generic test above holds them to an empty list.
const holdsHeading = (text: string, heading: string): boolean => text.split('\n').includes(heading);
const holdsLineStart = (text: string, start: string): boolean => text.split('\n').some((line) => line.startsWith(start));
const DUTCH_AGENTS = '## Werkafspraken\n\n- Begin met taakrelevante feiten (`node scripts/kit/feiten.mjs gates specs fase`)\n';

describe('english-conversion-rulebook/AC-11: AGENTS.md and CLAUDE.md', () => {
  test('english-conversion-rulebook/AC-11: AGENTS.md holds the heading and the first line of the working agreements', () => {
    const agents = read(path.join(ROOT, 'AGENTS.md'));
    expect(holdsHeading(agents, '## Working agreements')).toBe(true);
    expect(holdsLineStart(agents, '- Start with task-relevant facts')).toBe(true);
  });

  test('english-conversion-rulebook/AC-11: the Dutch base of AGENTS.md fails the heading and line assertions', () => {
    expect(holdsHeading(DUTCH_AGENTS, '## Working agreements')).toBe(false);
    expect(holdsLineStart(DUTCH_AGENTS, '- Start with task-relevant facts')).toBe(false);
  });

  test('english-conversion-rulebook/AC-11: CLAUDE.md still holds the line @docs/app.md', () => {
    expect(read(path.join(ROOT, 'CLAUDE.md')).split('\n')).toContain('@docs/app.md');
  });

  test('english-conversion-rulebook/AC-11: both verbatim files exist and list no Dutch unit', () => {
    for (const name of ['AGENTS.md.json', 'CLAUDE.md.json']) {
      expect(listed(read(path.join(VERBATIM, name))), name).toEqual([]);
    }
  });
});
