// Tests for deel A of docs/template/specs/english-conversion-expand.md: the shared word table (AC-1) and its strict
// channel `bilingual-table` (AC-2).
//
// API pinned here:
//   canonical(concept, word)        the Dutch word for a Dutch or English word of the concept, compared exactly; else undefined.
//   alternation(concept)            regex group source of every word of the concept, escaped, longest first, no anchors.
//   Both throw on an unknown concept.
//   bilingualTableViolations(root, words) Violation[] = { key, message }, key non-empty and unique per violation.
//   A pair is tied to a glossary row when its Dutch word and its English word each occur as a whole word in the Dutch and
//   the English cell of one row; a concept with a `kind` has a rename-map entry per pair (old = Dutch, new = English,
//   state both).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { alternation, canonical, WORDS } from '../../rails/hooks/lib/bilingual.mjs';
import { bilingualTableViolations } from '../../scripts/kit/bilingual-table.mjs';
import { GATES_APP, GATES_TEMPLATE } from '../rails/schaduw-kit.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');

type Concept = (typeof WORDS)[string];
type Words = Record<string, Concept>;
interface MapEntry {
  kind: string;
  old: string;
  new: string;
  state: string;
}

const SPEC_PAIRS: [string, string][] = [
  ['voorstel', 'proposed'],
  ['goedgekeurd', 'approved'],
  ['vervallen', 'withdrawn'],
];
const ADR_PAIRS: [string, string][] = [
  ['voorgesteld', 'proposed'],
  ['geaccepteerd', 'accepted'],
  ['vervangen door', 'superseded by'],
  ['vervallen', 'withdrawn'],
];

const wholeWord = (name: string): RegExp =>
  new RegExp(`(?<![\\p{L}\\p{N}_])${alternation(name)}(?![\\p{L}\\p{N}_])`, 'u');

describe('english-conversion-expand/AC-1: canonical and alternation', () => {
  test.each([
    ['specStatus', SPEC_PAIRS],
    ['adrStatus', ADR_PAIRS],
  ])('english-conversion-expand/AC-1: canonical on every word of %s returns the Dutch word', (name, pairs) => {
    for (const [dutch, english] of pairs) {
      expect(canonical(name, dutch), `${name} Dutch ${dutch}`).toBe(dutch);
      expect(canonical(name, english), `${name} English ${english}`).toBe(dutch);
    }
  });

  test('english-conversion-expand/AC-1: a word shared by two concepts maps per concept', () => {
    expect(canonical('specStatus', 'proposed')).toBe('voorstel');
    expect(canonical('adrStatus', 'proposed')).toBe('voorgesteld');
  });

  test('english-conversion-expand/AC-1: the words of another concept give undefined', () => {
    expect(canonical('specStatus', 'voorgesteld')).toBeUndefined();
    expect(canonical('specStatus', 'accepted')).toBeUndefined();
    expect(canonical('specStatus', 'geaccepteerd')).toBeUndefined();
    expect(canonical('adrStatus', 'voorstel')).toBeUndefined();
    expect(canonical('adrStatus', 'approved')).toBeUndefined();
    expect(canonical('adrStatus', 'goedgekeurd')).toBeUndefined();
  });

  test('english-conversion-expand/AC-1: an unlisted case variant gives undefined', () => {
    expect(canonical('specStatus', 'Voorstel')).toBeUndefined();
    expect(canonical('specStatus', 'APPROVED')).toBeUndefined();
    expect(canonical('adrStatus', 'Superseded by')).toBeUndefined();
  });

  test('english-conversion-expand/AC-1: an empty string gives undefined', () => {
    expect(canonical('specStatus', '')).toBeUndefined();
    expect(canonical('adrStatus', '')).toBeUndefined();
  });

  test.each([
    ['specStatus', SPEC_PAIRS],
    ['adrStatus', ADR_PAIRS],
  ])('english-conversion-expand/AC-1: alternation(%s) matches each word as a whole', (name, pairs) => {
    const source = alternation(name);
    const exact = new RegExp(`^${source}$`, 'u');
    for (const word of pairs.flat()) {
      expect(exact.test(word), `${name}: ${word}`).toBe(true);
      expect(wholeWord(name).exec(`is ${word}.`)?.[0], `${name}: ${word} in a sentence`).toBe(word);
    }
  });

  test.each(['specStatus', 'adrStatus'])(
    'english-conversion-expand/AC-1: alternation(%s) is a non-capturing group with the words longest first',
    (name) => {
      const source = alternation(name);
      expect(source.startsWith('(?:')).toBe(true);
      expect(source.endsWith(')')).toBe(true);
      const parts = source.slice(3, -1).split('|');
      const words = WORDS[name]?.pairs.flat() ?? [];
      expect([...parts].sort()).toEqual([...new Set(words)].sort());
      for (let i = 1; i < parts.length; i++) {
        expect(
          parts[i - 1]?.length,
          `${name}: part ${String(i)} is not longer than the one before`,
        ).toBeGreaterThanOrEqual(parts[i]?.length ?? 0);
      }
    },
  );

  test('english-conversion-expand/AC-1: alternation adds no case variant', () => {
    expect(wholeWord('specStatus').exec('Voorstel')).toBeNull();
    expect(wholeWord('specStatus').exec('APPROVED')).toBeNull();
    expect(wholeWord('adrStatus').exec('Superseded by')).toBeNull();
    expect(new RegExp(alternation('specStatus'), 'u').test('Voorstel')).toBe(false);
  });

  test('english-conversion-expand/AC-1: alternation matches a multi-word word as a whole', () => {
    expect(wholeWord('adrStatus').exec('vervangen door ADR 0012')?.[0]).toBe('vervangen door');
    expect(wholeWord('adrStatus').exec('superseded by 0012')?.[0]).toBe('superseded by');
  });

  test.each(['approvedx', 'pro posed', 'voorstel2'])(
    'english-conversion-expand/AC-1: alternation(specStatus) does not match %s as a whole word',
    (text) => {
      expect(wholeWord('specStatus').exec(text)).toBeNull();
    },
  );

  test('english-conversion-expand/AC-1: alternation does not match the words of another concept', () => {
    expect(wholeWord('specStatus').exec('geaccepteerd')).toBeNull();
    expect(wholeWord('specStatus').exec('superseded by')).toBeNull();
    expect(wholeWord('adrStatus').exec('goedgekeurd')).toBeNull();
  });

  test('english-conversion-expand/AC-1: an unknown concept throws for both functions', () => {
    expect(() => canonical('nope', 'voorstel')).toThrow();
    expect(() => alternation('nope')).toThrow();
  });
});

const tmp: string[] = [];
afterEach(() => {
  for (const dir of tmp.splice(0)) rmSync(dir, { recursive: true, force: true });
});

interface Opzet {
  glossary: string;
  entries: MapEntry[];
  gates?: string;
}

function repo(opzet: Opzet): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'bilingual-'));
  tmp.push(dir);
  mkdirSync(path.join(dir, '.claude'), { recursive: true });
  mkdirSync(path.join(dir, '.kit'), { recursive: true });
  mkdirSync(path.join(dir, 'docs'), { recursive: true });
  writeFileSync(path.join(dir, '.claude/gates.json'), opzet.gates ?? GATES_TEMPLATE);
  writeFileSync(path.join(dir, 'docs/glossary.md'), opzet.glossary);
  writeFileSync(path.join(dir, '.kit/rename-map.json'), JSON.stringify({ version: 1, entries: opzet.entries }));
  return dir;
}

function glossary(...rows: [string, string][]): string {
  const head = ['# Glossary', '', '| Dutch | English |', '|---|---|', '| eigenaar | owner |'];
  return [...head, ...rows.map(([dutch, english]) => `| ${dutch} | ${english} |`), ''].join('\n');
}

const entry = (kind: string, old: string, next: string): MapEntry => ({ kind, old, new: next, state: 'both' });
const inState = (mapEntry: MapEntry, state: string): MapEntry => ({ ...mapEntry, state });

const tied: Words = { cfg: { pairs: [['voorstel', 'proposed']], kind: 'config-value' } };
const tiedGlossary = glossary(['spec status `voorstel`', 'spec status `proposed`']);
const tiedEntries = [entry('config-value', 'voorstel', 'proposed')];
const NO_ENTRY =
  'bilingual table: cfg pair "voorstel" / "proposed" has no rename map entry of kind config-value in state both';

const messages = (root: string, words: Words): string[] => bilingualTableViolations(root, words).map((v) => v.message);

describe('english-conversion-expand/AC-2: strict channel bilingual-table', () => {
  test('english-conversion-expand/AC-2: a table with every tie in place is green', () => {
    const root = repo({ glossary: tiedGlossary, entries: tiedEntries });
    expect(bilingualTableViolations(root, tied)).toEqual([]);
  });

  test('english-conversion-expand/AC-2: a pair without a glossary row is red', () => {
    const root = repo({ glossary: glossary(['unrelated', 'other']), entries: tiedEntries });
    expect(messages(root, tied)).toEqual([
      'bilingual table: cfg pair "voorstel" / "proposed" has no row in docs/glossary.md',
    ]);
  });

  test('english-conversion-expand/AC-2: a pair whose words are only part of longer glossary words is red', () => {
    const root = repo({ glossary: glossary(['voorstellen', 'proposals']), entries: tiedEntries });
    expect(messages(root, tied)).toContain(
      'bilingual table: cfg pair "voorstel" / "proposed" has no row in docs/glossary.md',
    );
  });

  test.each([
    ['English word only a part of a longer English word', glossary(['voorstel', 'unproposed'])],
    ['English word followed by letters', glossary(['voorstel', 'proposedly'])],
    ['Dutch word in the English cell and English word in the Dutch cell', glossary(['proposed', 'voorstel'])],
    ['both words in the Dutch cell', glossary(['voorstel proposed', 'other'])],
    ['both words in the English cell', glossary(['other', 'voorstel proposed'])],
    ['the two words in two different rows', glossary(['voorstel', 'other'], ['unrelated', 'proposed'])],
  ])('english-conversion-expand/AC-2: %s is red', (_name, text) => {
    const root = repo({ glossary: text, entries: tiedEntries });
    expect(messages(root, tied)).toContain(
      'bilingual table: cfg pair "voorstel" / "proposed" has no row in docs/glossary.md',
    );
  });

  test('english-conversion-expand/AC-2: plain Dutch and English cells tie a pair', () => {
    const root = repo({ glossary: glossary(['voorstel', 'proposed']), entries: tiedEntries });
    expect(bilingualTableViolations(root, tied)).toEqual([]);
  });

  test('english-conversion-expand/AC-2: a word twice in one concept is red', () => {
    const words: Words = {
      cfg: {
        pairs: [
          ['voorstel', 'proposed'],
          ['voorstel', 'offered'],
        ],
      },
    };
    const root = repo({ glossary: glossary(['`voorstel`', '`proposed`'], ['`voorstel`', '`offered`']), entries: [] });
    expect(messages(root, words)).toContain('bilingual table: cfg has "voorstel" twice');
  });

  test('english-conversion-expand/AC-2: the same English word in two pairs of one concept is red', () => {
    const words: Words = {
      cfg: {
        pairs: [
          ['alfa', 'x'],
          ['beta', 'x'],
        ],
      },
    };
    const root = repo({ glossary: glossary(['alfa', 'x'], ['beta', 'x']), entries: [] });
    expect(messages(root, words)).toContain('bilingual table: cfg has "x" twice');
  });

  test('english-conversion-expand/AC-2: an English word that equals a Dutch word of the concept is red', () => {
    const words: Words = {
      cfg: {
        pairs: [
          ['alfa', 'beta'],
          ['beta', 'gamma'],
        ],
      },
    };
    const root = repo({ glossary: glossary(['alfa', 'beta'], ['beta', 'gamma']), entries: [] });
    expect(messages(root, words)).toContain('bilingual table: cfg has "beta" twice');
  });

  test('english-conversion-expand/AC-2: a pair with the same Dutch and English is red', () => {
    const words: Words = { cfg: { pairs: [['status', 'status']] } };
    const root = repo({ glossary: glossary(['status', 'status']), entries: [] });
    expect(messages(root, words)).toContain('bilingual table: cfg pair "status" has the same Dutch and English');
  });

  test('english-conversion-expand/AC-2: a pair of a concept with a kind and no rename map entry is red', () => {
    const root = repo({ glossary: tiedGlossary, entries: [] });
    expect(messages(root, tied)).toEqual([NO_ENTRY]);
  });

  test.each([
    ['planned state', inState(entry('config-value', 'voorstel', 'proposed'), 'planned')],
    ['new-only state', inState(entry('config-value', 'voorstel', 'proposed'), 'new-only')],
    ['another kind', entry('label', 'voorstel', 'proposed')],
    ['a wrong English word', entry('config-value', 'voorstel', 'offered')],
    ['Dutch and English swapped', entry('config-value', 'proposed', 'voorstel')],
  ])('english-conversion-expand/AC-2: a rename map entry with %s does not tie the pair', (_name, wrong) => {
    const root = repo({ glossary: tiedGlossary, entries: [wrong] });
    expect(messages(root, tied)).toContain(NO_ENTRY);
  });

  test('english-conversion-expand/AC-2: a concept without a kind needs no rename map entry', () => {
    const root = repo({ glossary: tiedGlossary, entries: [] });
    const words: Words = { cfg: { pairs: [['voorstel', 'proposed']] } };
    expect(bilingualTableViolations(root, words)).toEqual([]);
  });

  test('english-conversion-expand/AC-2: a both entry of a tied kind that is in no concept is red', () => {
    const root = repo({ glossary: tiedGlossary, entries: [...tiedEntries, entry('label', 'oud', 'new')] });
    expect(messages(root, tied)).toEqual([
      'bilingual table: rename map entry label oud in state both is in no concept',
    ]);
  });

  test.each([
    ['a planned entry of a tied kind', inState(entry('label', 'oud', 'new'), 'planned')],
    ['a both entry of a kind that is not tied', entry('file', 'oud', 'new')],
    ['a both entry of kind rid-prefix', entry('rid-prefix', 'OUD', 'NEW')],
  ])('english-conversion-expand/AC-2: %s is not red', (_name, other) => {
    const root = repo({ glossary: tiedGlossary, entries: [...tiedEntries, other] });
    expect(bilingualTableViolations(root, tied)).toEqual([]);
  });

  test('english-conversion-expand/AC-2: each defect has its own message and key', () => {
    const words: Words = {
      noRow: { pairs: [['aap', 'monkey']] },
      twice: {
        pairs: [
          ['noot', 'nut'],
          ['noot', 'note'],
        ],
      },
      same: { pairs: [['mies', 'mies']] },
      noEntry: { pairs: [['wim', 'wim2']], kind: 'cli-flag' },
    };
    const root = repo({
      glossary: glossary(['noot', 'nut'], ['noot', 'note'], ['mies', 'mies'], ['wim', 'wim2']),
      entries: [entry('subcommand', 'zus', 'sister')],
    });
    const found = bilingualTableViolations(root, words);
    const texts = found.map((v) => v.message);
    expect(texts).toEqual(
      expect.arrayContaining([
        'bilingual table: noRow pair "aap" / "monkey" has no row in docs/glossary.md',
        'bilingual table: twice has "noot" twice',
        'bilingual table: same pair "mies" has the same Dutch and English',
        'bilingual table: noEntry pair "wim" / "wim2" has no rename map entry of kind cli-flag in state both',
        'bilingual table: rename map entry subcommand zus in state both is in no concept',
      ]),
    );
    const keys = found.map((v) => v.key);
    expect(keys.every((key) => key !== '')).toBe(true);
    expect(new Set(keys).size).toBe(keys.length);
    expect(new Set(texts).size).toBe(texts.length);
  });

  test('english-conversion-expand/AC-2: the committed table is green in the committed repository', () => {
    expect(bilingualTableViolations(ROOT)).toEqual([]);
  });

  test('english-conversion-expand/AC-2: outside the template the channel returns nothing', () => {
    const root = repo({ glossary: glossary(['unrelated', 'other']), entries: [], gates: GATES_APP });
    expect(bilingualTableViolations(root, tied)).toEqual([]);
  });

  test('english-conversion-expand/AC-2: in a bare directory the channel returns nothing', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'bilingual-bare-'));
    tmp.push(dir);
    expect(bilingualTableViolations(dir, tied)).toEqual([]);
  });
});
