// Guard for deel P of the English conversion of docs/ (spec english-conversion-docs, AC-17, D13, D15, D16).
//
// Deel P covers the 17 operations documents that are not part of deel O: achtergrondtaken, databasefoutlogging,
// datumkiezer, eerste-admin, formulierfocus, gedragsbaseline, leerpunten-voorsorteren, loginregistratie, mail-outbox,
// opslag-adapter, privacyregister, rollen, runner-invoer, sandbox-bewijs, st-09-praktijkproef, testuitvoering and
// transactie-uitkomsten. The test checks, per acceptance criterion:
//   1. each file has a verbatim file (`{ "units": string[] }`, same shape and detector as test/docs/rulebook-english.test.ts)
//      and holds no Dutch unit beyond it; a Dutch paragraph from the base is red against an empty list,
//   2. the mail-outbox runbook has a find, a repair and an at-least-once heading in English,
//   3. the practice-trial protocol keeps `### 5. Final report` with the lesson chain key words,
//   4. the pre-sort guide keeps `## Prompt` and the label code spans, with the English bin name,
//   5. the privacy register keeps the placeholder row `<app-tabel>` as its last row (D13, scripts/kit/new-resource.mjs),
//   6. the marker `<!-- terminal: eigenaar -->` occurs as often as at the base.
// The Dutch base text (paragraphs, headings, rows, marker counts) lives in the fixture
// test/scripts/fixtures/english-conversion/docs/deel-p/fixture.json, so this test does not read git and holds no Dutch itself.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { extractUnits } from '../../scripts/kit/check-language.mjs';
import { isDutch, readParserKeywords } from '../../scripts/kit/language-detector.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { expectAbsent } from '../support/absence.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const FIXTURES = path.join(ROOT, 'test/scripts/fixtures/english-conversion');
const VERBATIM = path.join(FIXTURES, 'rulebook/verbatim');
const MARKER = '<!-- terminal: eigenaar -->';

interface Unit {
  kind: string;
  text: string;
  line: number;
}
const units = unsafeCast<(file: string, text: string) => Unit[]>(extractUnits, 'JS module without types');
const dutch = unsafeCast<(text: string, keywords: readonly string[]) => boolean>(isDutch, 'JS module without types');
const keywordsOf = unsafeCast<(root: string) => string[]>(readParserKeywords, 'JS module without types');

interface DeelP {
  names: string[];
  paragraphs: Record<string, string>;
  terminalMarkerBaseCounts: Record<string, number>;
  mailOutboxBaseHeadings: string[];
  stBaseHeading: string;
  stBaseRow: string;
  binBaseLine: string;
}
const read = (file: string): string => readFileSync(file, 'utf8');
const FIXTURE = unsafeCast<DeelP>(
  JSON.parse(read(path.join(FIXTURES, 'docs/deel-p/fixture.json'))),
  'deel-p fixture is a JSON object of this shape',
);

const sourceOf = (name: string): string => `docs/operations/${name}.md`;
const verbatimOf = (name: string): string => path.join(VERBATIM, `docs__operations__${name}.md.json`);
const lines = (name: string): string[] => read(path.join(ROOT, sourceOf(name))).split('\n');
const headings = (name: string): string[] => lines(name).filter((line) => /^#{1,6} /.test(line));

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

/** The text of the section that starts at the heading line, up to the next `##` or `###` heading. */
function sectionOf(name: string, heading: string): string {
  const all = lines(name);
  const start = all.indexOf(heading);
  const rest = all.slice(start + 1);
  const end = rest.findIndex((line) => /^#{2,3} /.test(line));
  return (end === -1 ? rest : rest.slice(0, end)).join('\n');
}

describe('english-conversion-docs/AC-17: the fixture and the file list', () => {
  test('english-conversion-docs/AC-17: the fixture names the 17 files of deel P and each exists', () => {
    expect(FIXTURE.names).toHaveLength(17);
    for (const name of FIXTURE.names) expect(existsSync(path.join(ROOT, sourceOf(name))), name).toBe(true);
  });
});

describe('english-conversion-docs/AC-17: each file against its verbatim file', () => {
  test.each(FIXTURE.names)('english-conversion-docs/AC-17: %s has a verbatim file and no Dutch unit beyond it', (name) => {
    expect(existsSync(verbatimOf(name)), `${name}: verbatim file is missing`).toBe(true);
    const allowed = listed(read(verbatimOf(name)));
    expect(problems(sourceOf(name), read(path.join(ROOT, sourceOf(name))), allowed)).toEqual([]);
  });

  test.each(FIXTURE.names)('english-conversion-docs/AC-17: the Dutch base paragraph of %s is red against an empty list', (name) => {
    const paragraph = FIXTURE.paragraphs[name] ?? '';
    expect(paragraph, `${name}: fixture holds a base paragraph`).not.toBe('');
    expect(problems(sourceOf(name), `# Title\n\n${paragraph}\n`, []).length).toBeGreaterThan(0);
  });
});

describe('english-conversion-docs/AC-17: mail-outbox keeps a find, a repair and an at-least-once section', () => {
  test('english-conversion-docs/AC-17: the headings hold find, repair and at-least-once in English', () => {
    const found = headings('mail-outbox');
    expect(found.some((line) => /\bfind/i.test(line))).toBe(true);
    expect(found.some((line) => /repair/i.test(line))).toBe(true);
    expect(found.some((line) => /at-least-once/i.test(line))).toBe(true);
  });

  test('english-conversion-docs/AC-17: the Dutch base headings hold no find and no repair heading', () => {
    expect(FIXTURE.mailOutboxBaseHeadings.some((line) => /\bfind/i.test(line))).toBe(false);
    expect(FIXTURE.mailOutboxBaseHeadings.some((line) => /repair/i.test(line))).toBe(false);
  });
});

describe('english-conversion-docs/AC-17: st-09-praktijkproef keeps section 5 and the lesson chain', () => {
  const ST = 'st-09-praktijkproef';
  const FINAL = '### 5. Final report';
  const CHAIN = /lesson issue.*roadmap item.*trigger.*template PR.*merge commit/;

  test('english-conversion-docs/AC-17: the heading `### 5. Final report` holds the lesson key words', () => {
    expect(lines(ST)).toContain(FINAL);
    const section = sectionOf(ST, FINAL);
    expect(section).toContain('leerpunt');
    expect(section).toContain('gh issue list --label leerpunt --state all');
  });

  test('english-conversion-docs/AC-17: the ST09-09 row names the chain with English key words', () => {
    const row = lines(ST).find((line) => line.includes('ST09-09'));
    expect(row, 'a row holds ST09-09').toBeDefined();
    expect(row).toMatch(CHAIN);
  });

  test('english-conversion-docs/AC-17: the Dutch base heading and ST09-09 row fail those assertions', () => {
    expect(FIXTURE.stBaseHeading).not.toBe(FINAL);
    expect(FIXTURE.stBaseRow).toContain('ST09-09');
    expectAbsent(FIXTURE.stBaseRow, CHAIN, {
      recognizes: ['lesson issue, roadmap item, trigger, template PR, merge commit'],
      allows: ['De keten leerpunt-issue, roadmap-item en template-PR met merge-commit'],
    });
  });
});

describe('english-conversion-docs/AC-17: leerpunten-voorsorteren keeps its prompt heading and label spans', () => {
  const GUIDE = 'leerpunten-voorsorteren';
  const BIN = '**Template or evidence missing**';

  test('english-conversion-docs/AC-17: `## Prompt` is a heading line and the label code spans stay', () => {
    expect(lines(GUIDE)).toContain('## Prompt');
    const text = lines(GUIDE).join('\n');
    expect(text).toContain('`leerpunt-zonder-bewijs`');
    expect(text).toContain('`leerpunt`');
  });

  test('english-conversion-docs/AC-17: the English bin line names `leerpunt-onvolledig`', () => {
    const bin = lines(GUIDE).find((line) => line.includes(BIN));
    expect(bin, `a line holds ${BIN}`).toBeDefined();
    expect(bin).toContain('`leerpunt-onvolledig`');
  });

  test('english-conversion-docs/AC-17: the Dutch base bin line does not hold the English bin name', () => {
    expect(FIXTURE.binBaseLine.includes(BIN)).toBe(false);
    expect(FIXTURE.binBaseLine).toContain('`leerpunt-onvolledig`');
  });
});

describe('english-conversion-docs/AC-17: privacyregister keeps the generator placeholder row (D13)', () => {
  const PLACEHOLDER = '| `<app-tabel>` | `<kolom>` | `<termijn>` | app | `<reden>` |';

  test('english-conversion-docs/AC-17: the last table row is the placeholder row, after the mail_outbox row', () => {
    const rows = lines('privacyregister').filter((line) => line.startsWith('|'));
    expect(rows.at(-1)).toBe(PLACEHOLDER);
    const mailRow = rows.findIndex((line) => line.startsWith('| `app.mail_outbox` |'));
    expect(mailRow, 'a row starts with app.mail_outbox').toBeGreaterThanOrEqual(0);
    expect(mailRow).toBeLessThan(rows.length - 1);
  });

  test('english-conversion-docs/AC-17: a table that ends on another row fails the assertion', () => {
    const rows = ['| `app.mail_outbox` | `created_at` | 30 days | app | mail outbox |', PLACEHOLDER, '| `x` | y | z | app | w |'];
    expect(rows.at(-1)).not.toBe(PLACEHOLDER);
  });
});

describe('english-conversion-docs/AC-17: the terminal marker keeps its count', () => {
  test.each(FIXTURE.names)('english-conversion-docs/AC-17: %s holds the marker as often as at the base', (name) => {
    const count = read(path.join(ROOT, sourceOf(name))).split(MARKER).length - 1;
    expect(count).toBe(FIXTURE.terminalMarkerBaseCounts[name]);
  });

  test('english-conversion-docs/AC-17: a translation that drops a marker is red', () => {
    const base = `a\n${MARKER}\nb\n`;
    expect(base.split(MARKER).length - 1).toBe(1);
    expect(base.replace(MARKER, '').split(MARKER).length - 1).not.toBe(1);
  });
});
