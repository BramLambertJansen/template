// Tests for deel C of docs/template/specs/english-conversion-expand.md: the concept forms of g2Copy, the unknown-form
// check of the strict channel `bilingual-table` and its positional glossary tie (AC-32).
//
// API assumed here (the final signatures the spec implies; see the tester report):
//   g2Copy(text, concepts)   `concepts` is a list of concept names (as today) or concept objects
//                            `{ pairs, form?, variants? }`; a name takes its concept, and so its `form`, from WORDS.
//                            `specStatus` and `adrStatus` carry `form: 'status'` in deel C. Form `roadmapRef` is deel E.
//   bilingualTableViolations(root, words)  unchanged; a concept with a `form` outside the known forms is red with
//                            `bilingual table: <concept> has unknown form "<form>"`; the glossary tie is positional when
//                            the Dutch and English cell split (on ` / ` and `, ` outside code spans) into equal counts.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { alternation, canonical } from '../../rails/hooks/lib/bilingual.mjs';
import { bilingualTableViolations } from '../../scripts/kit/bilingual-table.mjs';
import { g2Copy } from '../../scripts/kit/g2-copy.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { expectAbsent } from '../support/absence.ts';
import { GATES_TEMPLATE } from '../rails/schaduw-kit.ts';

// Dutch test data lives in fixtures, never inline (spec english-conversion-expand, test data rule).
const FIXTURES = path.join(import.meta.dirname, 'fixtures/english-conversion/expand');
const read = (...parts: string[]): string => readFileSync(path.join(FIXTURES, ...parts), 'utf8');

type Pair = [string, string];
type Row = [string, string];
interface ConceptObject {
  pairs: Pair[];
  form?: string;
  document?: string;
  variants?: Pair[];
}
type ConceptRef = string | ConceptObject;
interface CopyCase {
  concepts: ConceptRef[];
  input: string[];
  expected: string[];
}
interface TableCase {
  words: Record<string, ConceptObject>;
  rows: Row[];
  message?: string;
}
interface Tie {
  flags: { words: Record<string, ConceptObject>; rows: Row[]; crossed: Pair[] };
  slash: { rows: Row[]; aligned: Pair[]; crossed: Pair[] };
  unequal: { rows: Row[]; tied: Pair[] };
}
interface Cases {
  statusSpec: CopyCase;
  statusSpecProposed: CopyCase;
  statusAdr: CopyCase;
  word: CopyCase;
  wordExplicit: CopyCase;
  heading: CopyCase;
  field: CopyCase;
  beforePath: CopyCase;
  afterPath: CopyCase;
  unknownForm: TableCase & { message: string };
  knownForms: TableCase;
  statusOtherKind: Record<'adrKeepsSpecWord' | 'specKeepsAdrWord' | 'specWithdrawn' | 'adrWithdrawn', CopyCase>;
  crlf: CopyCase;
  statusNoDocument: TableCase & { message: string };
  statusUnknownDocument: TableCase & { message: string };
  documentWithoutStatus: TableCase & { message: string };
  tie: Tie;
}
const CASES = unsafeCast<Cases>(
  JSON.parse(read('deel-c/form-cases.json')),
  'fixture form-cases.json has the shape of Cases',
);

/** g2Copy over concept names or concept objects. */
function copy(lines: readonly string[], concepts: readonly ConceptRef[]): string[] {
  const text = lines.join('\n');
  expect(() => g2Copy(text, [...concepts]), 'g2Copy accepts concept objects').not.toThrow();
  return g2Copy(text, [...concepts]).split('\n');
}

function expectCopy(name: string, { concepts, input, expected }: CopyCase): void {
  expect(copy(input, concepts), name).toStrictEqual(expected);
  // A second run changes nothing (idempotence holds for every form).
  expect(copy(expected, concepts), `${name}: second run`).toStrictEqual(expected);
}

describe('english-conversion-expand/AC-32: g2Copy forms', () => {
  test('english-conversion-expand/AC-32: a status word is substituted only in the status line of a spec', () => {
    expectCopy('spec status line', CASES.statusSpec);
    expectCopy('proposed spec status', CASES.statusSpecProposed);
  });

  test('english-conversion-expand/AC-32: a status word is substituted only in the status line of an ADR', () => {
    expectCopy('ADR status line', CASES.statusAdr);
  });

  test('english-conversion-expand/AC-32: a status word is substituted only in the status line of its own document kind', () => {
    const { adrKeepsSpecWord, specKeepsAdrWord, specWithdrawn, adrWithdrawn } = CASES.statusOtherKind;
    expectCopy('an ADR keeps a spec status word', adrKeepsSpecWord);
    expectCopy('a spec keeps an ADR status word', specKeepsAdrWord);
    expectCopy('a spec status vervallen', specWithdrawn);
    expectCopy('an ADR status vervallen', adrWithdrawn);
  });

  test('english-conversion-expand/AC-32: a CRLF text keeps its line endings', () => {
    const { concepts, input, expected } = CASES.crlf;
    const output = g2Copy(input.join('\r\n'), [...concepts]);
    expect(output).toBe(expected.join('\r\n'));
    expect(output).toContain('status: proposed\r\n');
  });

  test('english-conversion-expand/AC-32: a namespace, a path and prose keep the status word', () => {
    const output = copy(CASES.statusSpec.input, CASES.statusSpec.concepts).join('\n');
    expect(output).toContain('namespace: vervallen-documenten-weg');
    expect(output).toContain('`docs/normen-vervallen.md`');
    expect(output).toContain('dit document is vervallen en het voorstel is goedgekeurd');
    expect(output).toContain('status: withdrawn # reden');
  });

  test('english-conversion-expand/AC-32: a concept without form behaves as the whole-word copy', () => {
    expectCopy('no form', CASES.word);
    expectCopy('form word', CASES.wordExplicit);
    expect(copy(CASES.word.input, CASES.word.concepts)).toStrictEqual(
      copy(CASES.word.input, CASES.wordExplicit.concepts),
    );
  });

  test('english-conversion-expand/AC-32: a heading word is substituted only as the whole text of a heading line', () => {
    expectCopy('heading', CASES.heading);
  });

  test('english-conversion-expand/AC-32: a field word is substituted only at the start of a line, list item or key', () => {
    expectCopy('field', CASES.field);
  });

  test('english-conversion-expand/AC-32: a beforePath word is substituted only before a backticked path', () => {
    expectCopy('beforePath', CASES.beforePath);
  });

  test('english-conversion-expand/AC-32: an afterPath word is substituted only after a backticked path', () => {
    expectCopy('afterPath', CASES.afterPath);
  });
});

// --- the strict channel -------------------------------------------------------------------------------------------------

const tmp: string[] = [];
afterEach(() => {
  for (const dir of tmp.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const GLOSSARY_HEAD = read('glossary-head.md');

function repo(rows: readonly Row[]): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'bilingual-form-'));
  tmp.push(dir);
  for (const map of ['.claude', '.kit', 'docs']) mkdirSync(path.join(dir, map), { recursive: true });
  writeFileSync(path.join(dir, '.claude/gates.json'), GATES_TEMPLATE);
  writeFileSync(
    path.join(dir, 'docs/glossary.md'),
    GLOSSARY_HEAD + rows.map(([dutch, english]) => `| ${dutch} | ${english} |\n`).join(''),
  );
  writeFileSync(path.join(dir, '.kit/rename-map.json'), JSON.stringify({ version: 1, entries: [] }));
  return dir;
}

const messages = (rows: readonly Row[], words: Record<string, ConceptObject>): string[] =>
  bilingualTableViolations(
    repo(rows),
    unsafeCast<Parameters<typeof bilingualTableViolations>[1]>(words, 'test table'),
  ).map((violation) => violation.message);

const noRow = (pair: Pair): string =>
  `bilingual table: cfg pair "${pair[0]}" / "${pair[1]}" has no row in docs/glossary.md`;
const wordsOf = (...pairs: Pair[]): Record<string, ConceptObject> => ({ cfg: { pairs } });

describe('english-conversion-expand/AC-32: strict channel bilingual-table', () => {
  test('english-conversion-expand/AC-32: an unknown form is red with its own message', () => {
    const { words, rows, message } = CASES.unknownForm;
    expect(messages(rows, words)).toStrictEqual([message]);
  });

  test.each(['statusNoDocument', 'statusUnknownDocument', 'documentWithoutStatus'] as const)(
    'english-conversion-expand/AC-32: %s is red with its own message',
    (name) => {
      const { words, rows, message } = CASES[name];
      expect(messages(rows, words)).toStrictEqual([message]);
    },
  );

  // GEWIJZIGD (english-conversion-expand/AC-26): the fixture knownForms gets a concept with form `claim` (deel J, noPrompt),
  // so this test also proves that bilingual-table knows the form; the assertion itself is unchanged.
  test('english-conversion-expand/AC-32: every known form is green', () => {
    const { words, rows } = CASES.knownForms;
    expect(messages(rows, words)).toStrictEqual([]);
  });

  test('english-conversion-expand/AC-32: a glossary row of equal item counts ties a pair only at the same index', () => {
    const { words, rows, crossed } = CASES.tie.flags;
    expect(messages(rows, words), 'aligned pairs of the row').toStrictEqual([]);
    for (const pair of crossed) expect(messages(rows, wordsOf(pair)), pair.join(' / ')).toStrictEqual([noRow(pair)]);
  });

  test('english-conversion-expand/AC-32: the cells split on a slash as well as on a comma', () => {
    const { rows, aligned, crossed } = CASES.tie.slash;
    expect(messages(rows, wordsOf(...aligned)), 'aligned pairs').toStrictEqual([]);
    for (const pair of crossed) expect(messages(rows, wordsOf(pair)), pair.join(' / ')).toStrictEqual([noRow(pair)]);
  });

  test('english-conversion-expand/AC-32: a row whose cells split unequally ties as before, a code span is not split', () => {
    const { rows, tied } = CASES.tie.unequal;
    for (const pair of tied) expect(messages(rows, wordsOf(pair)), pair.join(' / ')).toStrictEqual([]);
  });

  test('english-conversion-expand/AC-32: the committed table stays green with the positional tie', () => {
    expect(bilingualTableViolations(path.resolve(import.meta.dirname, '../..'))).toStrictEqual([]);
  });
});

// --- deel E: variants (AC-41) -------------------------------------------------------------------------------------------
// Assumed: `triggerMetric` is in the table (`meting`/`metrics`, variant `metric`, deel E); a concept's `variants` is a list
// of `[variant, english]` that `canonical` and `alternation` read, `g2Copy` never writes and `bilingual-table` checks
// against the concept's pairs (red message: `bilingual table: <concept> variant "<variant>" has no pair with English
// "<english>"`).
interface VariantCases {
  concept: string;
  dutch: string;
  english: string;
  variant: string;
  text: string[];
  table: TableCase;
  foreign: TableCase & { message: string };
}
const VARIANT = unsafeCast<VariantCases>(
  JSON.parse(read('deel-e/variants.json')),
  'fixture variants.json has the shape of VariantCases',
);
const NOT_WORD = { before: '(?<![\\p{L}\\p{N}_])', after: '(?![\\p{L}\\p{N}_])' };
const whole = (source: string): RegExp => new RegExp(`${NOT_WORD.before}${source}${NOT_WORD.after}`, 'u');

describe('english-conversion-expand/AC-41: variants', () => {
  const { concept, dutch, english, variant } = VARIANT;

  test('english-conversion-expand/AC-41: canonical maps the variant to the Dutch word of its pair', () => {
    expect(canonical(concept, variant)).toBe(dutch);
    expect(canonical(concept, english)).toBe(dutch);
    expect(canonical(concept, dutch)).toBe(dutch);
  });

  test('english-conversion-expand/AC-41: alternation matches the variant as a whole word, and the pair words in full', () => {
    const pattern = whole(alternation(concept));
    expect(pattern.exec(`a ${variant} of`)?.[0]).toBe(variant);
    expect(pattern.exec(`a ${english} of`)?.[0]).toBe(english);
    expect(pattern.exec(`a ${dutch} of`)?.[0]).toBe(dutch);
    expect(pattern.test(`a ${variant}al of`)).toBe(false);
  });

  test('english-conversion-expand/AC-41: g2Copy writes the pair word and never the variant', () => {
    const copied = g2Copy(VARIANT.text.join('\n'), [concept]);
    expect(copied).toContain(english);
    expectAbsent(copied, whole(variant), { recognizes: [variant, `a ${variant} of`], allows: [english] });
    expectAbsent(copied, whole(dutch), { recognizes: [dutch, `a ${dutch} of`], allows: [`${dutch}en`] });
    // A word that only starts with the Dutch word is no word of the concept.
    expect(copied).toContain(VARIANT.text[1]?.split(' ').at(-1));
  });

  test('english-conversion-expand/AC-41: g2Copy leaves a text that already holds the variant as it is', () => {
    const text = `aanleiding: ${variant} of the build`;
    expect(g2Copy(text, [concept])).toBe(text);
  });

  test('english-conversion-expand/AC-41: bilingual-table needs no glossary row for a variant', () => {
    const { words, rows } = VARIANT.table;
    expect(messages(rows, words)).toStrictEqual([]);
  });

  test('english-conversion-expand/AC-41: a variant whose English is no pair of the concept is red', () => {
    const { words, rows, message } = VARIANT.foreign;
    expect(messages(rows, words)).toStrictEqual([message]);
  });

  test('english-conversion-expand/AC-41: the committed table holds the concept and stays green', () => {
    expect(() => canonical(concept, dutch)).not.toThrow();
    expect(bilingualTableViolations(path.resolve(import.meta.dirname, '../..'))).toStrictEqual([]);
  });
});
