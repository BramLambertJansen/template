import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { conceptOf } from '../../rails/hooks/lib/bilingual.mjs';
import { g2Copy } from '../../scripts/kit/g2-copy.mjs';
import { roadmapMeldingen } from '../../scripts/kit/check-roadmap.mjs';
import { isDatedState } from '../../scripts/kit/roadmap-words.mjs';
import { faseOverzicht, faseVan } from '../../scripts/kit/feiten-tekst.mjs';
import { feitenBytes, werkmapCode } from '../../scripts/kit/leespad-feiten.mjs';
import { herijkingMeldingen, openPerFase } from '../../scripts/kit/roadmap-herijking.mjs';

// Spec english-conversion-expand, deel E (roadmap and facts): AC-14 (the four roadmap readers accept the English words) and
// AC-15 (the double run of Randgevallen "Double run"). All Dutch and English test data lives in the fixture files of
// test/scripts/fixtures/english-conversion/expand/deel-e/; this file holds none.
//
// The English roadmap is a deterministic substitution of the parsed words (decision D3), made here from words.json because
// deel E has not added its concepts to rails/hooks/lib/bilingual.mjs yet; once it has, `copy` calls `g2Copy` with them.
const FIXTURES = path.resolve(import.meta.dirname, 'fixtures/english-conversion/expand/deel-e');
const fixture = (name: string): string => readFileSync(path.join(FIXTURES, name), 'utf8');

type Replacement = [string, string | [string, string]];
interface HeadCase {
  name: string;
  replace: Replacement[];
  expect: string[];
  g2: boolean;
}
interface Cases {
  headCases: HeadCase[];
  faseVan: { text: string; expect: { nummer: number; label: string } | null }[];
  midSentenceTrigger: { replace: Replacement[]; dutch: string; english: string; expect: string[] };
  archive: string;
}
const CASES = unsafeCast<Cases>(JSON.parse(fixture('cases.json')), 'fixture cases.json has the shape of Cases');
const WORDS = unsafeCast<{ headings: Record<string, string>; items: Record<string, string> }>(
  JSON.parse(fixture('words.json')),
  'fixture words.json maps Dutch words to English words per kind',
);

// `dutch` and `english` are the two pure forms; `headings` and `items` mix them (Randgevallen "Mixed-language document").
type Form = 'dutch' | 'english' | 'headings' | 'items';
const FORMS: Form[] = ['dutch', 'english', 'headings', 'items'];
const ROADMAP = 'docs/roadmap.md';

const escapeRe = (word: string): string => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function substitute(text: string, words: Record<string, string>): string {
  const alternation = Object.keys(words)
    .sort((a, b) => b.length - a.length)
    .map(escapeRe)
    .join('|');
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${alternation})(?![\\p{L}\\p{N}_])`, 'gu');
  return text.replace(pattern, (word) => words[word] ?? word);
}
function copy(text: string, form: Form): string {
  if (form === 'dutch') return text;
  const headings = form === 'english' || form === 'headings';
  const items = form === 'english' || form === 'items';
  return text
    .split('\n')
    .map((line) =>
      line.startsWith('## ')
        ? headings
          ? substitute(line, WORDS.headings)
          : line
        : items
          ? substitute(line, WORDS.items)
          : line,
    )
    .join('\n');
}
// English back to Dutch, for the comparison of violation keys that embed words (Randgevallen "Double run").
const TO_DUTCH = Object.fromEntries(
  [...Object.entries(WORDS.headings), ...Object.entries(WORDS.items)].map(([dutch, english]) => [english, dutch]),
);
const canonicalKey = (key: string): string => substitute(key, TO_DUTCH);

const BASE = fixture('roadmap-dutch.md');
const usesEnglish = (form: Form): boolean => form === 'english' || form === 'items';
function edit(text: string, replace: Replacement[], form: Form): string {
  return replace.reduce((now, [from, to]) => {
    const target = typeof to === 'string' ? to : usesEnglish(form) ? to[1] : to[0];
    if (!now.includes(from)) throw new Error(`fixture edit does not apply: ${from}`);
    return now.replace(from, target);
  }, text);
}
// The Dutch edit is made first, the copy after it, so both forms hold the same edit.
const dutchHead = (replace: Replacement[], form: Form): string => copy(edit(BASE, replace, form), form);
const base = (form: Form): string => copy(BASE, form);

type Source = { lees: (pad: string) => string | null; bestanden: string[] };
const source = (text: string): Source => ({
  lees: (pad) => (pad === ROADMAP ? text : null),
  bestanden: [ROADMAP],
});
const keys = (baseText: string, headText: string): string[] =>
  roadmapMeldingen({
    basis: source(baseText),
    head: { ...source(headText), hernoemd: {} },
    scripts: {},
    testpaden: [],
  }).map((melding) => melding.key);

describe('english-conversion-expand/AC-14: check-roadmap', () => {
  const rows = CASES.headCases.flatMap((row) => FORMS.map((form) => [row.name, form, row] as const));
  test.each(rows)('english-conversion-expand/AC-14: %s reads like the Dutch roadmap (%s)', (_name, form, row) => {
    expect(keys(base(form), dutchHead(row.replace, form))).toStrictEqual(row.expect);
  });

  test.each(FORMS)(
    'english-conversion-expand/AC-14: a trigger in the middle of a sentence is a keyword in no English form (%s)',
    (form) => {
      const { replace, dutch, english, expect: violations } = CASES.midSentenceTrigger;
      const word = usesEnglish(form) ? english : dutch;
      const filled: Replacement[] = replace.map(([from, to]) => [
        from,
        typeof to === 'string' ? to.replace('@@TRIGGER@@', word) : to,
      ]);
      const result = keys(base(form), dutchHead(filled, form));
      // Dutch `aanleiding:` counts anywhere in the item; English `trigger:` only at the start of a line or list item.
      expect(result).toStrictEqual(usesEnglish(form) ? violations : []);
    },
  );
});

describe('english-conversion-expand/AC-14: feiten-tekst', () => {
  test.each(CASES.faseVan)('english-conversion-expand/AC-14: faseVan reads "$text"', ({ text, expect: verwacht }) => {
    expect(faseVan(text)).toStrictEqual(verwacht);
  });

  test.each(FORMS)('english-conversion-expand/AC-14: faseOverzicht gives the Dutch result (%s)', (form) => {
    const overview = (text: string): unknown => faseOverzicht({ roadmap: text, dod: null, specs: [] });
    const dutch = overview(BASE);
    // The Dutch result is not empty, so equality is no vacuous truth.
    expect(JSON.stringify(dutch)).toContain('fase 2 (stuk 3)');
    expect(overview(base(form))).toStrictEqual(dutch);
  });
});

describe('english-conversion-expand/AC-14: roadmap-herijking', () => {
  const closed = CASES.headCases.find((row) => row.name === 'phase-closed');
  const rows = FORMS.map((form) => [form] as const);

  test.each(rows)('english-conversion-expand/AC-14: openPerFase counts the open items per phase (%s)', (form) => {
    expect([...openPerFase(base(form))].sort()).toStrictEqual([
      [2, 2],
      [3, 1],
    ]);
  });

  test.each(rows)('english-conversion-expand/AC-14: a closed phase asks for a review line (%s)', (form) => {
    const head = dutchHead(closed?.replace ?? [], form);
    const result = herijkingMeldingen({ basisRoadmap: base(form), roadmap: head, basisArchief: null, archief: null });
    expect(result.map((melding) => melding.key)).toStrictEqual(['roadmap:herijking:2']);
  });

  test.each(rows)('english-conversion-expand/AC-14: the Dutch archive line settles an English phase (%s)', (form) => {
    const head = dutchHead(closed?.replace ?? [], form);
    const result = herijkingMeldingen({
      basisRoadmap: base(form),
      roadmap: head,
      basisArchief: null,
      archief: CASES.archive,
    });
    expect(result).toStrictEqual([]);
  });
});

describe('english-conversion-expand/AC-14: leespad-feiten', () => {
  const bytes = async (text: string): Promise<unknown> =>
    feitenBytes(
      { secties: ['fase'], alle: false },
      { lees: (pad) => (pad === ROADMAP ? text : null), lijst: () => [] },
      werkmapCode(),
    );

  test.each(FORMS)(
    'english-conversion-expand/AC-14: the fase facts weigh the same as the Dutch ones (%s)',
    async (form) => {
      const dutch = await bytes(BASE);
      expect(dutch).toHaveProperty('bytes');
      expect(Reflect.get(Object(dutch), 'bytes')).toBeGreaterThan(0);
      expect(await bytes(base(form))).toStrictEqual(dutch);
    },
  );
});

describe('english-conversion-expand/AC-15: the double run', () => {
  const rows = CASES.headCases.filter((row) => row.g2).map((row) => [row.name, row] as const);
  const canonical = (list: string[]): string[] => list.map(canonicalKey);

  test.each(rows)(
    'english-conversion-expand/AC-15: check-roadmap gives the Dutch verdict in all three runs (%s)',
    (_name, row) => {
      const dutchRun = keys(base('dutch'), dutchHead(row.replace, 'dutch'));
      expect(dutchRun).toStrictEqual(row.expect);
      const englishRun = keys(base('english'), dutchHead(row.replace, 'english'));
      const crossRun = keys(base('dutch'), dutchHead(row.replace, 'english'));
      expect(canonical(englishRun)).toStrictEqual(canonical(dutchRun));
      expect(canonical(crossRun)).toStrictEqual(canonical(dutchRun));
    },
  );

  test.each(rows)(
    'english-conversion-expand/AC-15: roadmap-herijking gives the Dutch openPerFase in all three runs (%s)',
    (_name, row) => {
      const run = (headForm: Form): [number, number][] => [...openPerFase(dutchHead(row.replace, headForm))].sort();
      const dutchRun = run('dutch');
      expect(dutchRun.length).toBeGreaterThan(0);
      expect(run('english')).toStrictEqual(dutchRun);
    },
  );

  test.each(rows)(
    'english-conversion-expand/AC-15: roadmap-herijking names the same closed phases in all three runs (%s)',
    (_name, row) => {
      const run = (baseForm: Form, headForm: Form): string[] =>
        herijkingMeldingen({
          basisRoadmap: base(baseForm),
          roadmap: dutchHead(row.replace, headForm),
          basisArchief: null,
          archief: null,
        }).map((melding) => canonicalKey(melding.key));
      const dutchRun = run('dutch', 'dutch');
      expect(dutchRun).toStrictEqual(row.expect.filter((key) => key.startsWith('roadmap:herijking')));
      expect(run('english', 'english')).toStrictEqual(dutchRun);
      expect(run('dutch', 'english')).toStrictEqual(dutchRun);
    },
  );
});

// The deel E concepts of the shared word table (spec english-conversion-expand, Datawijzigingen): the copy of the English
// roadmap is made by `g2Copy` with them, the one-to-one copy of decision D3.
const DEEL_E = ['roadmapHeading', 'roadmapField', 'triggerMetric', 'roadmapRef', 'noPhase', 'datedState'];
const [NO_PHASE_DUTCH = '', NO_PHASE_ENGLISH = ''] = conceptOf('noPhase').pairs[0] ?? [];
const dutchText = (replace: Replacement[]): string => edit(BASE, replace, 'dutch');

describe('english-conversion-expand/AC-15: the double run with g2Copy', () => {
  const rows = CASES.headCases.filter((row) => row.g2).map((row) => [row.name, row] as const);
  const canonical = (list: string[]): string[] => list.map(canonicalKey);

  test('english-conversion-expand/AC-15: g2Copy writes the English roadmap words of the part E concepts', () => {
    const english = g2Copy(BASE, DEEL_E);
    for (const word of ['Now', 'Next', 'Parked', 'Decisions']) expect(english).toContain(`## ${word}\n`);
    expect(english).toContain('trigger: #11');
    expect(english).toContain('back when: er een tweede app komt');
    expect(english).toContain('trigger: metrics');
    expect(english).toContain('(phase 2, part 3)');
    expect(english).toContain('(ongoing)');
    // Idempotent.
    expect(g2Copy(english, DEEL_E)).toBe(english);
  });

  test('english-conversion-expand/AC-15: a bare stuk <n> stays Dutch in the copy', () => {
    const text = '- [ ] **X** (stuk 3)\n- [ ] **Y** (fase 2, stuk 4)\n- [ ] **Z** (uit fase 2)\n';
    const copied = g2Copy(text, DEEL_E);
    expect(copied).toContain('**X** (stuk 3)');
    expect(copied).toContain('**Y** (phase 2, part 4)');
    expect(copied).toContain('**Z** (from phase 2)');
    expect(faseVan(copied.split('\n')[0] ?? '')).toStrictEqual(faseVan(text.split('\n')[0] ?? ''));
  });

  test.each(rows)(
    'english-conversion-expand/AC-15: check-roadmap gives the Dutch verdict in all three runs of a g2Copy roadmap (%s)',
    (_name, row) => {
      const [dutchBase, dutchHead] = [BASE, dutchText(row.replace)];
      const [englishBase, englishHead] = [g2Copy(dutchBase, DEEL_E), g2Copy(dutchHead, DEEL_E)];
      const dutchRun = keys(dutchBase, dutchHead);
      expect(dutchRun).toStrictEqual(row.expect);
      expect(canonical(keys(englishBase, englishHead))).toStrictEqual(dutchRun);
      expect(canonical(keys(dutchBase, englishHead))).toStrictEqual(dutchRun);
    },
  );

  test.each(rows)(
    'english-conversion-expand/AC-15: openPerFase gives the Dutch count for a g2Copy roadmap (%s)',
    (_name, row) => {
      const head = dutchText(row.replace);
      const dutchRun = [...openPerFase(head)].sort();
      expect(dutchRun.length).toBeGreaterThan(0);
      expect([...openPerFase(g2Copy(head, DEEL_E))].sort()).toStrictEqual(dutchRun);
    },
  );

  test('english-conversion-expand/AC-15: faseOverzicht gives the Dutch overview for a g2Copy roadmap', () => {
    const overview = (text: string): unknown => faseOverzicht({ roadmap: text, dod: null, specs: [] });
    const dutch = overview(BASE);
    expect(JSON.stringify(dutch)).toContain('fase 2 (stuk 3)');
    // `noPhase` has form `word`, so g2Copy also writes `ongoing` in the item title; the title is mapped back before comparing.
    const copied = JSON.stringify(overview(g2Copy(BASE, DEEL_E))).replaceAll(NO_PHASE_ENGLISH, NO_PHASE_DUTCH);
    expect(JSON.parse(copied)).toStrictEqual(dutch);
  });
});

describe('english-conversion-expand/AC-39: both names of a roadmap heading', () => {
  const PAIRS = Object.entries(WORDS.headings);
  const message = (dutch: string, english: string): string =>
    `${ROADMAP}: heading "## ${dutch}" and "## ${english}" both present`;
  const results = (headText: string, baseText: string = BASE): { key: string; message: string }[] =>
    roadmapMeldingen({
      basis: source(baseText),
      head: { ...source(headText), hernoemd: {} },
      scripts: {},
      testpaden: [],
    }).map(({ key, message: text }) => ({ key, message: text }));
  const both = (dutch: string, english: string) => ({
    key: `roadmap:kop-dubbel:${dutch}`,
    message: message(dutch, english),
  });

  test.each(PAIRS)(
    'english-conversion-expand/AC-39: a roadmap with ## %s and ## %s both present is an error naming both',
    (dutch, english) => {
      // Dutch headings first, the English heading added after them, and the other way round.
      expect(results(`${BASE}\n## ${english}\n`)).toStrictEqual([both(dutch, english)]);
      expect(results(`${copy(BASE, 'headings')}\n## ${dutch}\n`, copy(BASE, 'headings'))).toStrictEqual([
        both(dutch, english),
      ]);
    },
  );

  test('english-conversion-expand/AC-39: two pairs present give two errors, no first match wins', () => {
    const first = PAIRS[0] ?? ['', ''];
    const second = PAIRS[1] ?? ['', ''];
    const [nu, now] = first;
    const [next, volgende] = second;
    expect(results(`${BASE}\n## ${now}\n\n## ${volgende}\n`)).toStrictEqual([both(nu, now), both(next, volgende)]);
  });
});

describe('english-conversion-expand/AC-15: an unchanged item without aanleiding in the double run', () => {
  // An existing open item under ## Volgende without `aanleiding:`, plus the same item with only its keywords translated.
  const withItem = (text: string, line: string): string => text.replace('\n## Geparkeerd', `${line}\n\n## Geparkeerd`);
  const OLD = '- [ ] **D-1 — old item** (fase 2, stuk 3)';
  const RUNS = ['nl/nl', 'en/en', 'nl/en'] as const;
  const runKeys = (run: (typeof RUNS)[number], baseLine: string, headLine: string): string[] => {
    const [dutchBase, dutchHead] = [withItem(BASE, baseLine), withItem(BASE, headLine)];
    if (run === 'nl/nl') return keys(dutchBase, dutchHead);
    if (run === 'en/en') return keys(g2Copy(dutchBase, DEEL_E), g2Copy(dutchHead, DEEL_E));
    return keys(dutchBase, g2Copy(dutchHead, DEEL_E));
  };

  test.each(RUNS)(
    'english-conversion-expand/AC-15: an existing item with only its keywords translated is not new (%s)',
    (run) => {
      expect(runKeys(run, OLD, OLD)).toStrictEqual([]);
    },
  );

  test.each(RUNS)('english-conversion-expand/AC-15: an existing doorlopend item is not new (%s)', (run) => {
    const line = '- [ ] **D-2 — running item** (doorlopend)';
    expect(runKeys(run, line, line)).toStrictEqual([]);
  });

  test('english-conversion-expand/AC-15: an item with only one keyword translated is not new', () => {
    const mixed = '- [ ] **D-1 — old item** (phase 2, stuk 3)';
    expect(keys(withItem(BASE, OLD), withItem(BASE, mixed))).toStrictEqual([]);
  });

  test.each(RUNS)('english-conversion-expand/AC-15: an item whose title text changed is still new (%s)', (run) => {
    const changed = '- [ ] **D-1 — other item** (fase 2, stuk 3)';
    const result = runKeys(run, OLD, changed);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatch(/^roadmap:aanleiding:\d+$/u);
  });
});

describe('english-conversion-expand/AC-14: dated state after a checkbox item start', () => {
  const DATED = [
    '- [ ] as of 2026-10-01',
    '- [x] as of 2026-10-01',
    '* [ ] State: as of 2026-10-01',
    '1. [ ] as of 2026-10-01',
  ];

  test.each(DATED)('english-conversion-expand/AC-14: isDatedState accepts "%s"', (line) => {
    expect(isDatedState(line.replace(/as of/u, 'stand'))).toBe(true);
    expect(isDatedState(line)).toBe(true);
  });

  test('english-conversion-expand/AC-14: as of in a sentence after a checkbox is no dated state', () => {
    expect(isDatedState('- [ ] valid as of 2026-10-01 in a sentence')).toBe(false);
  });

  test.each(DATED)('english-conversion-expand/AC-14: check-roadmap flags "%s" as dated state', (line) => {
    const head = BASE.replace('\n## Geparkeerd', `\n${line}\n\n## Geparkeerd`);
    expect(keys(BASE, head).filter((key) => key.startsWith('roadmap:stand:'))).toHaveLength(1);
  });
});
