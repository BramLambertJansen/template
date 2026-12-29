import { expect, test } from 'vitest';
import { toCsv, type CsvColumn } from './csv.ts';

interface Person {
  readonly name: string;
  readonly roleLabel: string;
}

const BOM = '﻿';
const columns: readonly CsvColumn<Person>[] = [
  { header: 'Name', value: (row) => row.name },
  { header: 'Role', value: (row) => row.roleLabel },
];
const single: readonly CsvColumn<string>[] = [{ header: 'Value', value: (row) => row }];

function cellOf(value: string): string {
  return toCsv([value], single).slice(`${BOM}Value\r\n`.length);
}

test('csv-export/AC-1: BOM, headers in order, semicolon, CRLF and no closing CRLF', () => {
  const rows: readonly Person[] = [
    { name: 'Anna de Vries', roleLabel: 'User' },
    { name: 'Bert Jansen', roleLabel: 'Administrator' },
  ];
  expect(toCsv(rows, columns)).toBe(`${BOM}Name;Role\r\nAnna de Vries;User\r\nBert Jansen;Administrator`);
});

test.each([
  ['a;b', '"a;b"'],
  ['Say "hi"', '"Say ""hi"""'],
  ['line1\nline2', '"line1\nline2"'],
  ['a\r\nb', '"a\r\nb"'],
  ['Anna de Vries', 'Anna de Vries'],
])('csv-export/AC-2: cell %j becomes %j', (value, expected) => {
  expect(cellOf(value)).toBe(expected);
});

test.each([
  ['=SOM(A1)', "'=SOM(A1)"],
  ['+31 6', "'+31 6"],
  ['-5', "'-5"],
  ['@x', "'@x"],
  ['\tx', "'\tx"],
  ['\rx', `"'\rx"`],
  ['=a;b', `"'=a;b"`],
  // CHANGED (spec csv-export, AC-13): ' =1' now gets an apostrophe; moved to csv-security.test.ts (AC-13).
  ['a=1', 'a=1'],
  ["'x", "'x"],
  ['', ''],
])('csv-export/AC-3: cell %j becomes %j', (value, expected) => {
  expect(cellOf(value)).toBe(expected);
});

test('csv-export/AC-3: headers follow the same rules as cells', () => {
  const header: readonly CsvColumn<string>[] = [
    { header: '=Head', value: (row) => row },
    { header: 'a;b', value: (row) => row },
  ];
  expect(toCsv([], header)).toBe(`${BOM}'=Head;"a;b"`);
});

test('csv-export/AC-4: zero rows gives only the BOM and the header row', () => {
  expect(toCsv([], columns)).toBe(`${BOM}Name;Role`);
});

test('csv-export/AC-4: zero columns or an empty header throws; duplicate headers are allowed', () => {
  expect(() => toCsv([], [])).toThrow();
  expect(() => toCsv([], [{ header: '  ', value: () => '' }])).toThrow();
  const twice: readonly CsvColumn<string>[] = [
    { header: 'Name', value: (row) => row },
    { header: 'Name', value: (row) => row },
  ];
  expect(toCsv(['x'], twice)).toBe(`${BOM}Name;Name\r\nx;x`);
});

test('csv-export/AC-5: UTF-8 starts with EF BB BF and contains é, ë, € and emoji unchanged', () => {
  const text = 'é ë € 😀';
  const csv = toCsv([text], single);
  const bytes = new TextEncoder().encode(csv);
  expect([...bytes.slice(0, 3)]).toStrictEqual([0xef, 0xbb, 0xbf]);
  expect(new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes)).toBe(csv);
  expect(csv).toBe(`${BOM}Value\r\n${text}`);
});
