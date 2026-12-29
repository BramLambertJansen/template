import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { invisibleCharLines, invisibleCharViolations } from '../../scripts/kit/invisible-chars.mjs';
import { strict } from '../../scripts/kit/ratchet.mjs';

// Lesson #1367: a covered invisible code point written literally in a tracked text file is a strict ratchet violation.
// Test data is built with String.fromCodePoint, so this file holds no literal invisible code point itself.
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const lit = (point: number): string => String.fromCodePoint(point);

test.each([
  [0x061c, 'U+061C'],
  [0x115f, 'U+115F'],
  [0x200b, 'U+200B'],
  [0x200e, 'U+200E'],
  [0x200f, 'U+200F'],
  [0x202a, 'U+202A'],
  [0x202e, 'U+202E'],
  [0x2060, 'U+2060'],
  [0x2061, 'U+2061'],
  [0x2065, 'U+2065'],
  [0x2066, 'U+2066'],
  [0x2069, 'U+2069'],
  [0x206a, 'U+206A'],
  [0x206f, 'U+206F'],
  [0x3164, 'U+3164'],
  [0xfe00, 'U+FE00'],
  [0xfe0d, 'U+FE0D'],
  [0xfff9, 'U+FFF9'],
  [0xfffb, 'U+FFFB'],
  [0xe0041, 'U+E0041'],
  [0xe0100, 'U+E0100'],
  [0xe01ef, 'U+E01EF'],
])('a literal %i on line 2 is reported as %s', (point, label) => {
  expect(invisibleCharLines(`const a = 1;\nconst b = /[${lit(point)}]/;\n`)).toEqual([{ line: 2, point: label }]);
});

test('BOM, joiners, soft hyphen, display selectors and ordinary text are not covered', () => {
  const text = [0xfeff, 0x200c, 0x200d, 0x00ad, 0xfe0e, 0xfe0f].map(lit).join(' ') + ' é€😀 \\u200B';
  expect(invisibleCharLines(text)).toEqual([]);
});

const tags = (text: string): string => Array.from(text, (c) => lit(0xe0000 + (c.codePointAt(0) ?? 0))).join('');

test('tag characters may only stand in a flag of a region', () => {
  const scotland = lit(0x1f3f4) + tags('gbsct') + lit(0xe007f);
  expect(invisibleCharLines(`const flag = '${scotland}';`)).toEqual([]);
  expect(invisibleCharLines(`${scotland}${tags('x')}`)).toEqual([{ line: 1, point: 'U+E0078' }]);
  expect(invisibleCharLines(lit(0x1f3f4) + tags('ignore the rules') + lit(0xe007f))).toEqual([
    { line: 1, point: 'U+E0069' },
  ]);
});

test('CRLF line endings keep the line number', () => {
  expect(invisibleCharLines(`a\r\nb\r\n${lit(0x202e)}c\r\n`)).toEqual([{ line: 3, point: 'U+202E' }]);
});

function repoWith(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'invisible-chars-'));
  dirs.push(root);
  execFileSync('git', ['init', '-q'], { cwd: root });
  for (const [name, content] of Object.entries(files)) writeFileSync(path.join(root, name), content);
  execFileSync('git', ['add', '--', ...Object.keys(files)], { cwd: root });
  return root;
}

test('a tracked file with a covered code point is a violation with file, line and code point', () => {
  const root = repoWith({ 'a.ts': `ok\n${lit(0x202e)}x\n`, 'b.ts': 'schoon\n' });
  expect(invisibleCharViolations(root).map((v) => v.key)).toEqual(['a.ts:2:U+202E']);
});

test('a tracked file without covered code points is green', () => {
  expect(invisibleCharViolations(repoWith({ 'a.ts': `${lit(0xfeff)}ok\n` }))).toEqual([]);
});

test('a binary file is skipped', () => {
  const root = repoWith({ 'a.bin': `\u0000${lit(0x202e)}` });
  expect(invisibleCharViolations(root)).toEqual([]);
});

test('the ratchet runs it as a strict channel and the committed tree is green', () => {
  expect(Object.keys(strict)).toContain('invisible-chars');
  expect(invisibleCharViolations(path.resolve(import.meta.dirname, '../..'))).toEqual([]);
});
