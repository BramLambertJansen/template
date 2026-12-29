import { expect, test } from 'vitest';
import { toCsv, type CsvColumn } from './csv.ts';

const BOM = '﻿';
const single: readonly CsvColumn<string>[] = [{ header: 'Value', value: (row) => row }];

function cellOf(value: string): string {
  return toCsv([value], single).slice(`${BOM}Value\r\n`.length);
}

function headerOf(header: string): string {
  return toCsv([], [{ header, value: () => '' }]).slice(BOM.length);
}

// AC-3: each of the six attack characters as the first character, combined with characters that require quoting.
test.each([
  ['=a"b', `"'=a""b"`],
  ['=a\nb', `"'=a\nb"`],
  ['=a\r\nb', `"'=a\r\nb"`],
  ['+a;b', `"'+a;b"`],
  ['+a"b', `"'+a""b"`],
  ['-a;b', `"'-a;b"`],
  ['-a\nb', `"'-a\nb"`],
  ['@a;b', `"'@a;b"`],
  ['@a"b"', `"'@a""b"""`],
  ['\ta;b', `"'\ta;b"`],
  ['\ta\nb', `"'\ta\nb"`],
  ['\r\nx', `"'\r\nx"`],
])('csv-export/AC-3: attack character first with a quote character in cell %j becomes %j', (value, expected) => {
  expect(cellOf(value)).toBe(expected);
});

test.each([
  ['=', "'="],
  ['+', "'+"],
  ['-', "'-"],
  ['@', "'@"],
  ['\t', "'\t"],
  ['==1', "'==1"],
  ['--1', "'--1"],
  ['=-@+', "'=-@+"],
  ['-1,5', "'-1,5"],
  ["+=cmd|' /C calc'!A0", "'+=cmd|' /C calc'!A0"],
  ['=HYPERLINK("http://x";"y")', `"'=HYPERLINK(""http://x"";""y"")"`],
])(
  'csv-export/AC-3: a single attack character or a double character %j becomes %j (exactly one apostrophe)',
  (value, expected) => {
    expect(cellOf(value)).toBe(expected);
  },
);

// AC-3: only the first character counts.
test.each([
  ['a\n=1', '"a\n=1"'],
  ['a\r\n=1', '"a\r\n=1"'],
  ['a;=1', '"a;=1"'],
  ['a;+1', '"a;+1"'],
  ['a\t=1', 'a\t=1'],
  ['x-1', 'x-1'],
  ['x@y.nl', 'x@y.nl'],
  ['1+1', '1+1'],
  ['"=1', '"""=1"'],
  ["'=1", "'=1"],
  ["'-5", "'-5"],
  // CHANGED (spec csv-export, AC-13): '\n=1' and '\n-1' no longer stay unchanged; moved to the AC-13 tests below.
])('csv-export/AC-3: only the first character counts, cell %j becomes %j', (value, expected) => {
  expect(cellOf(value)).toBe(expected);
});

// CHANGED (spec csv-export, AC-13): the table of not-named first characters pinned spaces, NBSP, U+200B, U+FEFF, U+000B,
// U+000C, fullwidth and the leading-run cases as unchanged under AC-3; those moved to the AC-13 tests below with the new
// expectation. U+2212 and U+2013 are no formula start and stay unchanged.
test.each([
  ['\u22121', '\u22121'],
  ['\u20131', '\u20131'],
])('csv-export/AC-3: a first character that is not listed %j stays unchanged (%j)', (value, expected) => {
  expect(cellOf(value)).toBe(expected);
});

// AC-3: headers follow the same rules as cells.
test.each([
  ['=Head', "'=Head"],
  ['+Head', "'+Head"],
  ['-Head', "'-Head"],
  ['@Head', "'@Head"],
  ['\tHead', "'\tHead"],
  ['=a;b', `"'=a;b"`],
  ['@a"b', `"'@a""b"`],
  ['+a\nb', `"'+a\nb"`],
  ['Say "hi"', '"Say ""hi"""'],
  ['a;b', '"a;b"'],
  ['a=1', 'a=1'],
  // CHANGED (spec csv-export, AC-13): header ' =Kop' now gets an apostrophe; moved to the AC-13 header tests below.
])('csv-export/AC-3: header %j becomes %j', (header, expected) => {
  expect(headerOf(header)).toBe(expected);
});

test('csv-export/AC-3: header and cells in several columns and rows are each neutralized separately', () => {
  type Row = readonly [string, string, string];
  const columns: readonly CsvColumn<Row>[] = [
    { header: '=A', value: (row) => row[0] },
    { header: 'B', value: (row) => row[1] },
    { header: '@C', value: (row) => row[2] },
  ];
  const rows: readonly Row[] = [
    ['=1', 'ok', '-2'],
    ['', '', ''],
    ['a', '+b;c', '\t'],
  ];
  expect(toCsv(rows, columns)).toBe(`${BOM}'=A;B;'@C\r\n'=1;ok;'-2\r\n;;\r\na;"'+b;c";'\t`);
});

test('csv-export/AC-3: empty values stay empty, also several next to each other and without quotes', () => {
  expect(cellOf('')).toBe('');
  const two: readonly CsvColumn<string>[] = [
    { header: 'A', value: () => '' },
    { header: 'B', value: () => '' },
  ];
  expect(toCsv(['x'], two)).toBe(`${BOM}A;B\r\n;`);
});

test('csv-export/AC-3: neutralization does not change the input rows and is deterministic', () => {
  const rows = ['=1', '+2'];
  const copy = [...rows];
  const first = toCsv(rows, single);
  expect(toCsv(rows, single)).toBe(first);
  expect(rows).toStrictEqual(copy);
});

test('csv-export/AC-3: a very long dangerous value gets exactly one apostrophe and otherwise stays complete', () => {
  const long = '='.concat('a'.repeat(200_000));
  const cell = cellOf(long);
  expect(cell).toBe(`'${long}`);
  expect(cell.length).toBe(long.length + 1);
});

test('csv-export/AC-2: a very long value with quotes and a semicolon is quoted completely and correctly', () => {
  const long = 'a;"'.repeat(50_000);
  const cell = cellOf(long);
  expect(cell).toBe(`"${'a;""'.repeat(50_000)}"`);
  const neutral = cellOf(`=${long}`);
  expect(neutral).toBe(`"'=${'a;""'.repeat(50_000)}"`);
});

test('csv-export/AC-2: a value of only a quote or only line breaks is quoted', () => {
  expect(cellOf('"')).toBe('""""');
  expect(cellOf('\n')).toBe('"\n"');
  expect(cellOf('\r\n')).toBe(`"'\r\n"`); // CR is the first character: AC-3 takes precedence
  expect(cellOf(';')).toBe('";"');
});

test('csv-export/AC-4: a header that is empty after trimming throws, also with only a tab, line break or spaces', () => {
  for (const header of ['', ' ', '\t', '\n', '\r\n', ' \t ']) {
    expect(() => toCsv([], [{ header, value: () => '' }])).toThrow();
  }
  expect(() =>
    toCsv(
      ['x'],
      [
        { header: 'Ok', value: () => 'x' },
        { header: ' ', value: () => 'y' },
      ],
    ),
  ).toThrow();
});

test('csv-export/AC-4: a dangerous header without rows gives the BOM and a neutralized header row', () => {
  expect(toCsv([], [{ header: '=1', value: () => '' }])).toBe(`${BOM}'=1`);
});

test('csv-export/AC-5: unicode in a dangerous cell stays unchanged after the apostrophe', () => {
  const csv = toCsv(['=é€😀'], single);
  expect(csv).toBe(`${BOM}Value\r\n'=é€😀`);
  const bytes = new TextEncoder().encode(csv);
  expect([...bytes.slice(0, 3)]).toStrictEqual([0xef, 0xbb, 0xbf]);
});

// AC-13: samples of the spec, each gets exactly one apostrophe in front of the original value.
test.each([
  [' =1', "' =1"],
  ['  =1', "'  =1"],
  ['\u00a0=1', "'\u00a0=1"],
  ['\u200b=1', "'\u200b=1"],
  ['\ufeff=1', "'\ufeff=1"],
  ['\u2060+1', "'\u2060+1"],
  ['\u202e=1', "'\u202e=1"],
  ['\u2066-1', "'\u2066-1"],
  ['\u00ad@x', "'\u00ad@x"],
  ['\u000b=1', "'\u000b=1"],
  [' \tx', "' \tx"],
  ['\uff1d1', "'\uff1d1"],
  ['\uff0b1', "'\uff0b1"],
  ['\uff0d1', "'\uff0d1"],
  ['\uff20x', "'\uff20x"],
  ['\ufe661', "'\ufe661"],
  ['\ufe621', "'\ufe621"],
  ['\ufe631', "'\ufe631"],
  ['\ufe6bx', "'\ufe6bx"],
  [' \uff1d1', "' \uff1d1"],
])('csv-export/AC-13: cell %j gets exactly one apostrophe', (value, expected) => {
  expect(cellOf(value)).toBe(expected);
});

// AC-13: a leading LF is part of the run; AC-2 quoting follows the apostrophe.
test.each([
  ['\n=1', `"'\n=1"`],
  ['\n-1', `"'\n-1"`],
  [' =a;b', `"' =a;b"`],
  ['\u200b=a"b', `"'\u200b=a""b"`],
  ['\u2028=1', `'\u2028=1`],
  ['\u2029+1', `'\u2029+1`],
])('csv-export/AC-13: cell %j is neutralized and then quoted per AC-2 (%j)', (value, expected) => {
  expect(cellOf(value)).toBe(expected);
});

// AC-13: the rest of the whitespace and invisible set, one per character of the spec ranges.
test.each([
  '\u000c',
  '\u2000',
  '\u2001',
  '\u2009',
  '\u200a',
  '\u200c',
  '\u200d',
  '\u200e',
  '\u200f',
  '\u202a',
  '\u202b',
  '\u202c',
  '\u202d',
  '\u2067',
  '\u2068',
  '\u2069',
  '\u3000',
  '\u1680',
  '\u202f',
  '\u205f',
])('csv-export/AC-13: leading %j before = gets an apostrophe', (lead) => {
  expect(cellOf(`${lead}=1`)).toBe(`'${lead}=1`);
});

// AC-13: AC-3 applies on the very first character; the run rule never adds a second apostrophe.
test.each([
  ['=\u200b=1', "'=\u200b=1"],
  ['\t =1', "'\t =1"],
  ['\r =1', `"'\r =1"`],
])('csv-export/AC-13: cell %j with an AC-3 first character gets exactly one apostrophe (%j)', (value, expected) => {
  expect(cellOf(value)).toBe(expected);
});

// AC-13: the run stops at the first character that is not in the set; tab and CR end the run as formula starts.
test.each([
  [' \r=1', `"' \r=1"`],
  [' \u200b\u00a0\u2060\u202e\ufeff\u00ad=1', "' \u200b\u00a0\u2060\u202e\ufeff\u00ad=1"],
  ['\u200b \u00ad\n\u2066\uff1d1', `"'\u200b \u00ad\n\u2066\uff1d1"`],
  [' \u200b\ufe6b1', "' \u200b\ufe6b1"],
])('csv-export/AC-13: mixed run in %j gets one apostrophe (%j)', (value, expected) => {
  expect(cellOf(value)).toBe(expected);
});

test('csv-export/AC-13: a very long run before a formula start gets exactly one apostrophe', () => {
  const run = ' \u200b'.repeat(100_000);
  const cell = cellOf(`${run}=1`);
  expect(cell).toBe(`'${run}=1`);
  expect(cell.length).toBe(run.length + 3);
});

test('csv-export/AC-13: a very long run without a start after it stays unchanged', () => {
  const run = ' \u200b'.repeat(100_000);
  expect(cellOf(`${run}a`)).toBe(`${run}a`);
});

// AC-13: unchanged cells.
test.each([
  ['\u22121', '\u22121'],
  ['\u20131', '\u20131'],
  [' a=1', ' a=1'],
  ['  ', '  '],
  ['\u200b', '\u200b'],
  ['\u200b\u00a0', '\u200b\u00a0'],
  [' x', ' x'],
  ['\u200ba', '\u200ba'],
  [" '=1", " '=1"],
  [' 1+1', ' 1+1'],
  ['\u2014=1', '\u2014=1'],
])('csv-export/AC-13: cell %j stays unchanged (%j)', (value, expected) => {
  expect(cellOf(value)).toBe(expected);
});

// AC-13: headers follow the same rules as cells.
test.each([
  [' =Head', "' =Head"],
  ['\u200b+Head', "'\u200b+Head"],
  ['\u00ad@Head', "'\u00ad@Head"],
  ['\uff1dHead', "'\uff1dHead"],
  ['\ufe6bHead', "'\ufe6bHead"],
  ['\n-Head', `"'\n-Head"`],
  [' =a;b', `"' =a;b"`],
  [' a=Head', ' a=Head'],
  ['\u2212Head', '\u2212Head'],
])('csv-export/AC-13: header %j becomes %j', (header, expected) => {
  expect(headerOf(header)).toBe(expected);
});

test('csv-export/AC-13: header made only of invisible characters still passes the non-empty check by trim and is unchanged', () => {
  expect(headerOf('\u200b')).toBe('\u200b');
});

// AC-13 (OV-7, #1365): U+061C, U+180E, U+034F and the tag range U+E0000 to U+E007F belong to the leading run.
test.each([
  ['\u061c=1', "'\u061c=1"],
  ['\u180e=1', "'\u180e=1"],
  ['\u034f=1', "'\u034f=1"],
  ['\u{E0000}=1', "'\u{E0000}=1"],
  ['\u{E0041}+1', "'\u{E0041}+1"],
  ['\u{E007F}@x', "'\u{E007F}@x"],
  ['\u061c\u{E0041}\u034f=1', "'\u061c\u{E0041}\u034f=1"],
  ['\u061c\uff1d1', "'\u061c\uff1d1"],
  [' \u180e\u{E0041}\ufe6b1', "' \u180e\u{E0041}\ufe6b1"],
])('csv-export/AC-13: cell %j with a leading invisible run gets exactly one apostrophe (%j)', (value, expected) => {
  expect(cellOf(value)).toBe(expected);
});

// AC-13 (OV-7): a tag character is matched as one code point; tab as start after the run.
test.each(['\u061c', '\u180e', '\u034f', '\u{E0000}', '\u{E0041}', '\u{E007F}'])(
  'csv-export/AC-13: leading %j before a tab start gets an apostrophe',
  (lead) => {
    expect(cellOf(`${lead}\tx`)).toBe(`'${lead}\tx`);
  },
);

// AC-13 (OV-7): unchanged cells, including lone surrogate halves (not a tag character).
test.each([
  ['\u061ca=1', '\u061ca=1'],
  // CHANGED (spec csv-export, AC-13, OV-8): '\u{E0080}=1' is no longer unchanged; U+E0080 is default-ignorable (block
  // U+E0000 to U+E0FFF), so it joins the run and gets an apostrophe. Moved to the OV-8 tests below.
  ['\u061c', '\u061c'],
  ['\u{E0041}', '\u{E0041}'],
  ['\u180e', '\u180e'],
  ['\u034f', '\u034f'],
  ['\u061c\u{E0041}\u034f', '\u061c\u{E0041}\u034f'],
  ['\u{E0041}a=1', '\u{E0041}a=1'],
  ['\uDB40=1', '\uDB40=1'],
  ['\uDC41=1', '\uDC41=1'],
])('csv-export/AC-13: cell %j stays unchanged (%j) for the new run characters', (value, expected) => {
  expect(cellOf(value)).toBe(expected);
});

// AC-13 (OV-7): headers follow the same rules as cells.
test.each([
  ['\u061c=Head', "'\u061c=Head"],
  ['\u180e+Head', "'\u180e+Head"],
  ['\u034f@Head', "'\u034f@Head"],
  ['\u{E0000}=Head', "'\u{E0000}=Head"],
  ['\u{E0041}+Head', "'\u{E0041}+Head"],
  ['\u{E007F}@Head', "'\u{E007F}@Head"],
  ['\u061c\u{E0041}\u034f=Head', "'\u061c\u{E0041}\u034f=Head"],
  ['\u061cHead=1', '\u061cHead=1'],
  // CHANGED (spec csv-export, AC-13, OV-8): header '\u{E0080}=Kop' now gets an apostrophe (U+E0080 is default-ignorable);
  // moved to the OV-8 header tests below.
  ['\u061c', '\u061c'],
  ['\u{E0041}', '\u{E0041}'],
  ['\uDB40=Head', '\uDB40=Head'],
  ['\uDC41=Head', '\uDC41=Head'],
])('csv-export/AC-13: header %j becomes %j for the new run characters', (header, expected) => {
  expect(headerOf(header)).toBe(expected);
});

// AC-13 (OV-8, #1397): every character with Default_Ignorable_Code_Point belongs to the leading run. The invisible
// characters are built from numeric code points (never literal characters in the source, lesson #1367): lead code
// points, then the tail that follows.
const cp = (...points: number[]): string => String.fromCodePoint(...points);
const OV8_RUNS: readonly (readonly [number[], string])[] = [
  [[0x2061], '=1'],
  [[0x2064], '+1'],
  [[0x206a], '-1'],
  [[0x206f], '@x'],
  [[0xfe00], '=1'],
  [[0xfe0f], '=1'],
  [[0xe0100], '=1'],
  [[0xe01ef], '+1'],
  [[0xe0080], '=1'],
  [[0xe0fff], '@x'],
  [[0x180b], '=1'],
  [[0x180d], '=1'],
  [[0x180f], '=1'],
  [[0x17b4], '=1'],
  [[0x17b5], '=1'],
  [[0x115f], '=1'],
  [[0x1160], '=1'],
  [[0x3164], '=1'],
  [[0xffa0], '=1'],
  [[0xfff0], '=1'],
  [[0xfff8], '=1'],
  [[0x1bca0], '=1'],
  [[0x1bca3], '=1'],
  [[0x1d173], '=1'],
  [[0x1d17a], '=1'],
  [[0xfe0f, 0x2061, 0x3164], '=1'],
];
const OV8_CELLS = OV8_RUNS.map(([lead, tail]) => [cp(...lead) + tail, `'${cp(...lead)}${tail}`] as const);
const OV8_HEADERS = OV8_RUNS.map(([lead, tail]) => {
  const head = `${tail.charAt(0)}Head`;
  return [cp(...lead) + head, `'${cp(...lead)}${head}`] as const;
});

test.each(OV8_CELLS)(
  'csv-export/AC-13: cell %j with a default-ignorable run gets exactly one apostrophe (%j)',
  (value, expected) => {
    expect(cellOf(value)).toBe(expected);
  },
);

// AC-13 (OV-8): headers follow the same rules (the former unchanged U+E0080 header is included).
test.each(OV8_HEADERS)('csv-export/AC-13: header %j becomes %j for the default-ignorable run', (header, expected) => {
  expect(headerOf(header)).toBe(expected);
});

// AC-13 (OV-8): tab as the start after a default-ignorable run.
test.each([0x2061, 0x206f, 0xfe00, 0xe0100, 0xe0080, 0x180b, 0x17b4, 0x3164, 0xfff8, 0x1bca0, 0x1d173])(
  'csv-export/AC-13: leading code point %i before a tab start gets an apostrophe (default-ignorable)',
  (point) => {
    const lead = cp(point);
    expect(cellOf(`${lead}\tx`)).toBe(`'${lead}\tx`);
    expect(headerOf(`${lead}\tx`)).toBe(`'${lead}\tx`);
  },
);

// AC-13 (OV-8): unchanged. U+E1000 and U+FFF9 are the first code points after the two ranges; U+2014 is a dash, not
// ignorable; a run without a start stays unchanged; U+2212 and U+2013 stay unchanged (lone surrogates: tests above).
const OV8_UNCHANGED: readonly (readonly number[])[] = [
  [0xe1000, 0x3d, 0x31],
  [0xfff9, 0x3d, 0x31],
  [0x2014, 0x3d, 0x31],
  [0xfe00, 0x61, 0x3d, 0x31],
  [0xfe00],
  [0x2061],
  [0x2065],
  [0xe0100],
  [0x2212, 0x31],
  [0x2013, 0x31],
  [0x2061, 0x2065],
];
test.each(OV8_UNCHANGED.map((points) => cp(...points)))(
  'csv-export/AC-13: cell %j stays unchanged for the default-ignorable boundary',
  (value) => {
    expect(cellOf(value)).toBe(value);
  },
);

test.each(OV8_UNCHANGED.map((points) => cp(...points)))(
  'csv-export/AC-13: header %j stays unchanged for the default-ignorable boundary',
  (value) => {
    expect(headerOf(value)).toBe(value);
  },
);
