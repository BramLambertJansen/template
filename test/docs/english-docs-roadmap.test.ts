// english-conversion-docs/AC-19 (deel R, decisions D9, D13, D15, D16): docs/roadmap.md is English. Its `## ` headings are
// the English roadmap headings, every bare roadmap reference `stuk <n>` reads `phase 1, part <n>`, `feiten fase` shows the
// same items with the same phases as before, `check:roadmap` reports nothing against the base, every Parked item has the
// field `back when:` (and `trigger:` replaces `aanleiding:`), and a verbatim file lists the Dutch units that remain.
//
// The red proof of each translation check runs on a frozen Dutch sample inside this test, so it stays valid after the
// translation has merged. The `feiten fase` equality is a frozen pair (fixture phases.json): the phase view of the Dutch
// roadmap before the translation and of the English roadmap as translated. Comparing against the live base or head would
// freeze the roadmap, so a later PR that adds, completes or moves an item would fail without any translation fault.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { vergelijkingsbasis } from '../../scripts/kit/basis.mjs';
import { roadmapVanRepo } from '../../scripts/kit/check-roadmap.mjs';
import { faseOverzicht } from '../../scripts/kit/feiten-tekst.mjs';
import { fieldValue } from '../../scripts/kit/roadmap-words.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { expectAbsent } from '../support/absence.ts';

const REPO = path.resolve(import.meta.dirname, '../..');
const ROADMAP = 'docs/roadmap.md';
const VERBATIM = path.join(REPO, 'test/scripts/fixtures/english-conversion/rulebook/verbatim/docs__roadmap.md.json');
const ENGLISH_HEADINGS = ['## Now', '## Next', '## Parked', '## Decisions', '## Built'];

const PHASES = path.join(REPO, 'test/scripts/fixtures/english-conversion/docs/deel-r/phases.json');
const head = (): string => readFileSync(path.join(REPO, ROADMAP), 'utf8');

function baseText(): string {
  const { basis, fout } = vergelijkingsbasis(REPO, 'origin/main');
  if (fout !== null || basis === null) throw new Error('origin/main is not readable: git fetch origin main');
  return execFileSync('git', ['show', `${basis}:${ROADMAP}`], { cwd: REPO, encoding: 'utf8' });
}

// --- headings -------------------------------------------------------------------------------------------------------------

const headings = (text: string): string[] => text.split('\n').filter((line) => line.startsWith('## '));

/** The reasons the `## ` headings of a roadmap are not exactly the English ones, in order. */
const headingProblems = (text: string): string[] => {
  const found = headings(text).map((line) => line.trimEnd());
  return JSON.stringify(found) === JSON.stringify(ENGLISH_HEADINGS)
    ? []
    : [`headings are ${JSON.stringify(found)}, expected ${JSON.stringify(ENGLISH_HEADINGS)}`];
};

// --- phase and part references --------------------------------------------------------------------------------------------

const BARE_PART_ID = /\b(?:fase \d, )?stuk (\d+[a-z]?)\b/g;
const PHASE_PART_ID = /\bphase 1, part (\d+[a-z]?)\b/g;
const ids = (text: string, pattern: RegExp): Set<string> => new Set([...text.matchAll(pattern)].map((m) => m[1] ?? ''));

/** The reasons a roadmap still holds a Dutch phase or part reference, or a bare English `part <n>`. */
function referenceProblems(text: string): string[] {
  const lines = text.split('\n');
  const where = (pattern: RegExp): string[] =>
    lines.flatMap((line, index) => (pattern.test(line) ? [`${ROADMAP}:${String(index + 1)}: ${line.slice(0, 60)}`] : []));
  return [...where(/\bstuk \d/), ...where(/\bfase \d/), ...where(/(?<!phase \d, )\bpart \d/)];
}

// --- fields ---------------------------------------------------------------------------------------------------------------

/** The items of the `## Parked` section (or the Dutch `## Geparkeerd`) as their lines, the first after `- [ ] `. */
function parkedItems(text: string): string[][] {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => /^## (?:Parked|Geparkeerd)\s*$/.test(line));
  if (start === -1) return [];
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith('## '));
  const items: string[][] = [];
  for (const line of end === -1 ? rest : rest.slice(0, end)) {
    const first = /^- \[[ xX]\] (.*)$/.exec(line);
    if (first !== null) items.push([first[1] ?? '']);
    else if (/^\s+\S/.test(line)) items.at(-1)?.push(line);
  }
  return items;
}

/** Parked items without the field `back when:` (either language is a field to `fieldValue`). */
const withoutField = (text: string): string[] =>
  parkedItems(text)
    .filter((item) => fieldValue('terug als:', item) === undefined)
    .map((item) => (item[0] ?? '').slice(0, 60));

// --- `feiten fase` ---------------------------------------------------------------------------------------------------------

interface PhaseView {
  count: number;
  phases: string[];
}

/** Per open item, in order, `<section>: <phase label>`; the titles are translated, so they are not compared. */
function phaseView(text: string): PhaseView {
  const overview = unsafeCast<{ open?: string[] }>(
    faseOverzicht({ roadmap: text, dod: null, specs: [], alle: true }),
    'faseOverzicht returns a plain object',
  );
  const open = overview.open ?? [];
  const phases = open.map((entry) => {
    const parts = entry.split(' · ');
    return `${parts[0] ?? ''}: ${parts.slice(2).find((part) => part.startsWith('fase ')) ?? 'none'}`;
  });
  return { count: open.length, phases };
}

// --- frozen samples (the red proof) -----------------------------------------------------------------------------------------

const DUTCH_SAMPLE = [
  '# Roadmap',
  '',
  '## Nu',
  '',
  '- [ ] **Item** (fase 1, stuk 3e).',
  '',
  '## Geparkeerd',
  '',
  '- [ ] **Later** (stuk 6 template-versie).',
  '  terug als: ST-09',
  '',
  '## Besluiten',
  '',
  '## Gebouwd',
  '',
].join('\n');

const ENGLISH_SAMPLE = [
  '# Roadmap',
  '',
  '## Now',
  '',
  '- [ ] **An item** (phase 1, part 3e).',
  '',
  '## Next',
  '',
  '## Parked',
  '',
  '- [ ] **Later** (phase 1, part 6 template version).',
  '  back when: a trial app exists',
  '',
  '## Decisions',
  '',
  '## Built',
  '',
].join('\n');

describe('english-conversion-docs/AC-19: the checks hold on frozen samples', () => {
  test('english-conversion-docs/AC-19: the Dutch sample is red, the English sample is green', () => {
    expect(headingProblems(DUTCH_SAMPLE)).toHaveLength(1);
    expect(headingProblems(ENGLISH_SAMPLE)).toEqual([]);
    expect(referenceProblems(DUTCH_SAMPLE).length).toBeGreaterThanOrEqual(2);
    expect(referenceProblems(ENGLISH_SAMPLE)).toEqual([]);
    expect([...ids(DUTCH_SAMPLE, BARE_PART_ID)].sort()).toEqual(['3e', '6']);
    expect([...ids(ENGLISH_SAMPLE, PHASE_PART_ID)].sort()).toEqual(['3e', '6']);
    expect(phaseView(ENGLISH_SAMPLE).phases).toEqual(['Nu: fase 1 (stuk 3e)']);
    expect(phaseView(DUTCH_SAMPLE).phases).toEqual(['Nu: fase 1 (stuk 3e)']);
    const wrongPhase = ENGLISH_SAMPLE.replace('phase 1, part 3e', 'phase 2, part 3e');
    expect(phaseView(wrongPhase).phases).not.toEqual(phaseView(DUTCH_SAMPLE).phases);
    expect(withoutField(ENGLISH_SAMPLE)).toEqual([]);
    expect(withoutField(DUTCH_SAMPLE.replace('terug als:', 'note:'))).toHaveLength(1);
  });
});

describe('english-conversion-docs/AC-19: docs/roadmap.md', () => {
  test('english-conversion-docs/AC-19: the ## headings are exactly Now, Next, Parked, Decisions, Built', () => {
    expect(headingProblems(head())).toEqual([]);
  });

  test('english-conversion-docs/AC-19: no stuk <n>, fase <n> or bare part <n> is left', () => {
    expect(referenceProblems(head())).toEqual([]);
  });

  test('english-conversion-docs/AC-19: every bare stuk id of the base reads phase 1, part <id>', () => {
    const wanted = [...ids(baseText(), BARE_PART_ID)];
    const found = ids(head(), PHASE_PART_ID);
    expect(
      wanted.filter((id) => !found.has(id)),
      'part ids of the base without a "phase 1, part <id>" in the head',
    ).toEqual([]);
  });

  test('english-conversion-docs/AC-19: feiten fase shows the same items with the same phases as before the translation', () => {
    const frozen = unsafeCast<{ dutchBase: PhaseView; englishAtTranslation: PhaseView }>(
      JSON.parse(readFileSync(PHASES, 'utf8')),
      'fixture written from phaseView',
    );
    expect(frozen.dutchBase.count).toBeGreaterThan(0);
    expect(frozen.englishAtTranslation.count).toBe(frozen.dutchBase.count);
    expect(frozen.englishAtTranslation.phases).toEqual(frozen.dutchBase.phases);
    // The live roadmap is still read by the phase reader; its items may change later, so only a floor is asserted.
    expect(phaseView(head()).count).toBeGreaterThan(0);
  });

  test('english-conversion-docs/AC-19: check:roadmap reports nothing against the base', () => {
    expect(roadmapVanRepo(REPO, 'origin/main').map((melding) => melding.message)).toEqual([]);
  });

  test('english-conversion-docs/AC-19: every Parked item has a back when: field', () => {
    expect(parkedItems(head()).length).toBeGreaterThan(0);
    expect(withoutField(head())).toEqual([]);
  });

  test('english-conversion-docs/AC-19: no line holds terug als: or aanleiding:, trigger: replaces it', () => {
    expectAbsent(head(), /terug als:|aanleiding:/i, {
      recognizes: ['  terug als: ST-09', '- **Aanleiding:** #1'],
      allows: ['  back when: a trial app exists', '  trigger: the first app'],
    });
  });

  test('english-conversion-docs/AC-19: the verbatim file of docs/roadmap.md exists and holds { "units": string[] }', () => {
    expect(existsSync(VERBATIM), 'test/scripts/fixtures/english-conversion/rulebook/verbatim/docs__roadmap.md.json').toBe(true);
    const parsed = unsafeCast<{ units?: unknown }>(JSON.parse(readFileSync(VERBATIM, 'utf8')), 'JSON object checked below');
    expect(Array.isArray(parsed.units)).toBe(true);
    expect(unsafeCast<unknown[]>(parsed.units, 'checked above').every((unit) => typeof unit === 'string')).toBe(true);
  });
});
