import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { CODESPAN } from '../../scripts/kit/markdown.mjs';

// Spec deliver/AC-9 to AC-11: no rule of the old delivery skill is lost when it moves into five files, and each file
// stays within its limit. The rule table is read from the spec itself; the old skill is a frozen fixture (3a04186e).
const ROOT = path.join(import.meta.dirname, '../..');
const DIR = '.claude/skills/deliver';
const SPEC = 'docs/template/specs/deliver.md';
const OLD_SKILL = 'test/rails/fixtures/deliver/old-skill.txt';

/** The place names of the rule table and the template file of each. */
const FILES = new Map([
  ['core', `${DIR}/SKILL.md`],
  ['pr', `${DIR}/pull-request.md`],
  ['landing', `${DIR}/landing.md`],
  ['cleanup', `${DIR}/cleanup.md`],
  ['lessons', `${DIR}/lessons.md`],
]);

/** '' for a missing file, so that the test fails on its assertion and not on reading. */
function read(file: string): string {
  const full = path.join(ROOT, file);
  return existsSync(full) ? readFileSync(full, 'utf8') : '';
}

/** Without backticks and with whitespace collapsed, as the spec compares a key text. */
const plain = (text: string) => text.replaceAll('`', '').replace(/\s+/g, ' ').trim();

interface Key {
  place: string;
  text: string;
}

interface Row {
  id: number;
  places: string[];
  keys: Key[];
  /** What is left of the cell without its key texts and file names: only separators, or a key text was missed. */
  rest: string;
}

/** The key texts of one cell; a file name before a code span holds for the spans after it. */
function keyTexts(cell: string, places: string[]): { keys: Key[]; rest: string } {
  const token = /(?:\b(core|pr|landing|cleanup|lessons) )?`([^`]*)`/g;
  let place = places.length === 1 ? (places[0] ?? '') : '';
  const keys = [...cell.matchAll(token)].map((match) => {
    place = match[1] ?? place;
    return { place, text: plain(match[2] ?? '') };
  });
  return { keys, rest: cell.replace(token, '').replace(/[·; ]/g, '') };
}

function ruleRows(): Row[] {
  const after = read(SPEC).split('### Where each rule of the old skill goes')[1] ?? '';
  const table = after.split('\n**')[0] ?? '';
  return table
    .split('\n')
    .filter((line) => /^\| \d+ \|/.test(line))
    .map((line) => {
      const [, id = '', , place = '', cell = ''] = line.split(/(?<!\\)\|/).map((part) => part.trim());
      const places = place.split(',').map((name) => name.trim());
      return { id: Number(id), places, ...keyTexts(cell, places) };
    });
}

/** The key texts of a row that do not stand in the file the row names. */
function absentKeys({ id, keys }: Row): string[] {
  return keys
    .filter(({ place, text }) => !plain(read(FILES.get(place) ?? '')).includes(text))
    .map(({ place, text }) => `row ${String(id)} ${place}: ${text}`);
}

/** The content of each code span of the old skill of four characters or more, whitespace collapsed. */
const oldSpans = (text: string) =>
  [...text.matchAll(CODESPAN)].map(([span]) => span.replace(/^`+|`+$/g, '').replace(/\s+/g, ' '));

const words = (file: string) =>
  read(file)
    .split(/\s+/)
    .filter((word) => word !== '').length;

describe('deliver: the rules of the old skill', () => {
  test('deliver/AC-9: each of the 49 rules has its key texts in the file its row names', () => {
    const rows = ruleRows();

    expect(rows.map(({ id }) => id)).toStrictEqual(Array.from({ length: 49 }, (_, index) => index + 1));
    expect(rows.filter(({ keys }) => keys.length === 0).map(({ id }) => id)).toStrictEqual([]);
    expect(rows.filter(({ rest }) => rest !== '').map(({ id, rest }) => `${String(id)}: ${rest}`)).toStrictEqual([]);
    expect(
      rows.flatMap(({ id, places, keys }) =>
        keys.filter(({ place }) => !places.includes(place)).map(({ text }) => `${String(id)}: ${text}`),
      ),
    ).toStrictEqual([]);
    expect(rows.flatMap(absentKeys)).toStrictEqual([]);
  });

  test('deliver/AC-10: every code span of the old skill is in one of the five files, except the three dropped', () => {
    const spans = oldSpans(read(OLD_SKILL));
    const distinct = [...new Set(spans)];
    const long = distinct.filter((span) => span.length >= 4);
    const files = [...FILES.values()].map((file) => plain(read(file)));
    const absent = long.filter((span) => !files.some((text) => text.includes(span.trim())));

    expect([long.length, distinct.length]).toStrictEqual([127, 135]);
    expect(absent.sort()).toStrictEqual(['docs/operations/token-baseline.md', 'gate:fast', 'pnpm gate:push']);
  });

  // CHANGED (pr-text/AC-14): the two bullets on the PR layout are 68 words and pull-request.md had 1 word left of 1,350;
  // its limit goes to 1,420 and the sum with the core from 2,100 to 2,150 (spec deliver, table of files).
  // CHANGED (deliver/AC-28, #1120): the sentence on red on another commit is 22 words and 3 were left of 2,150; the
  // sum of the core and pull-request.md goes to 2,170 (spec deliver, table of files: the limit gives way to a rule).
  // CHANGED (deliver/AC-29, R-TEST-02): the line on what can go wrong is 40 words and 12 were left of 2,170; the sum goes
  // to 2,200 for the same reason.
  test('deliver/AC-11: no file is longer than its limit, and a delivery up to the hand-over reads at most 2,200', () => {
    const limits: [string, number][] = [
      [`${DIR}/SKILL.md`, 800],
      [`${DIR}/pull-request.md`, 1420],
      [`${DIR}/landing.md`, 480],
      [`${DIR}/cleanup.md`, 640],
      [`${DIR}/lessons.md`, 600],
      [`starter/${DIR}/pull-request.md`, 500],
      [`starter/${DIR}/landing.md`, 250],
      [`starter/${DIR}/cleanup.md`, 300],
      [`starter/${DIR}/lessons.md`, 620],
    ];

    expect(limits.filter(([file]) => words(file) === 0).map(([file]) => file)).toStrictEqual([]);
    expect(
      limits.filter(([file, max]) => words(file) > max).map(([file]) => `${file}: ${String(words(file))}`),
    ).toStrictEqual([]);
    expect(words(`${DIR}/SKILL.md`) + words(`${DIR}/pull-request.md`)).toBeLessThanOrEqual(2200);
  });
});
