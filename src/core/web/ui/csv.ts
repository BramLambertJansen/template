import { assert } from '#core/shared/assert.ts';

// Spec csv-export: CSV for Dutch Excel (BOM, semicolon, CRLF), without the DOM.
export interface CsvColumn<Row> {
  readonly header: string;
  readonly value: (row: Row) => string;
}

const BOM = '﻿';
// The first character that ends the leading run: tab or CR, or anything that is not whitespace (JavaScript `\s`) and not
// default-ignorable (Unicode property Default_Ignorable_Code_Point: zero-width and bidi marks, invisible operators,
// variation selectors, fillers, the tag block U+E0000-U+E0FFF and so on; astral: the `u` flag matches one code point).
// The explicit list stays as documentation and as a guard against an older Unicode table: soft hyphen, U+034F, U+061C,
// U+180E, U+200B-U+200F, U+202A-U+202E, U+2060, U+2066-U+2069 and the tag characters U+E0000-U+E007F.
const RUN_END =
  /[\t\r]|[^\s\p{Default_Ignorable_Code_Point}\u034f\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\u{e0000}-\u{e007f}]/u;
// = + - @ tab CR, plus the fullwidth (U+FF1D U+FF0B U+FF0D U+FF20) and small-form look-alikes
// (U+FE66 U+FE62 U+FE63 U+FE6B).
const FORMULA_START = /[=+\-@\t\r\uff1d\uff0b\uff0d\uff20\ufe66\ufe62\ufe63\ufe6b]/;
const NEEDS_QUOTES = /[;"\r\n]/;

// Spec csv-export AC-3 and AC-13: a cell that Excel could read as a formula, also behind a leading run of whitespace or
// invisible characters, gets an apostrophe in front of the original value; then quote it if needed (AC-2). The run is
// found with one unanchored search instead of a quantifier, so a very long run stays linear and needs no backtrack stack.
// A first character of AC-3 is never part of the run, so it ends the search at index 0. charAt(-1) is '' (no start).
function isFormula(value: string): boolean {
  return FORMULA_START.test(value.charAt(value.search(RUN_END)));
}

function cell(value: string): string {
  const safe = isFormula(value) ? `'${value}` : value;
  return NEEDS_QUOTES.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function assertCsvColumns<Row>(columns: readonly CsvColumn<Row>[]): void {
  assert(columns.length > 0, 'CSV export needs at least one column');
  assert(
    columns.every((column) => column.header.trim() !== ''),
    'CSV export needs a non-empty header for every column',
  );
}

export function toCsv<Row>(rows: readonly Row[], columns: readonly CsvColumn<Row>[]): string {
  assertCsvColumns(columns);
  const lines = [
    columns.map((column) => cell(column.header)).join(';'),
    ...rows.map((row) => columns.map((column) => cell(column.value(row))).join(';')),
  ];
  return BOM + lines.join('\r\n');
}
