import { describe, expect, test } from 'vitest';
import { treeLines } from '../../scripts/kit/kit-card.mjs';

// Spec check-kit-starter, "Edge cases": the line per difference between the tree of the assembly and that of the result.

type Entry = { mode: string; oid: string };

const ONE = '1'.repeat(40);
const TWO = '2'.repeat(40);
const file = (oid: string = ONE): Entry => ({ mode: '100644', oid });
const executable = (oid: string = ONE): Entry => ({ mode: '100755', oid });
const symlink: Entry = { mode: '120000', oid: TWO };
const submodule: Entry = { mode: '160000', oid: TWO };

/** The lines for these two trees, each beside a file that is equal in both. */
const lines = (wanted: Record<string, Entry>, found: Record<string, Entry>) =>
  treeLines(
    new Map(Object.entries({ 'same.txt': file(), ...wanted })),
    new Map(Object.entries({ 'same.txt': file(), ...found })),
  );

describe('treeLines', () => {
  test('check-kit-starter/AC-1: equal maps give no line', () => {
    const tree = { 'a.txt': file(), 'run.sh': executable(), link: symlink, sub: submodule };

    expect(lines(tree, { ...tree })).toEqual([]);
  });

  test.each([
    ['other bytes', { wanted: file(), found: file(TWO), words: 'edited' }],
    ['other bytes with another bit', { wanted: file(), found: executable(TWO), words: 'edited' }],
    ['a lost executable bit', { wanted: executable(), found: file(), words: 'the executable bit changed' }],
    ['a new executable bit', { wanted: file(), found: executable(), words: 'the executable bit changed' }],
    ['a symlink in the place of a file', { wanted: file(), found: symlink, words: 'is a symlink' }],
    ['a submodule in the place of a file', { wanted: file(), found: submodule, words: 'is a submodule' }],
  ])('check-kit-starter/AC-1: %s', (_name, { wanted, found, words }) => {
    expect(lines({ 'a.txt': wanted }, { 'a.txt': found })).toEqual([`a.txt: ${words}`]);
  });

  test('check-kit-starter/AC-1: a missing entry', () => {
    expect(lines({ 'a.txt': file() }, {})).toEqual(['a.txt: missing']);
  });

  test.each([
    ['an extra file', file()],
    ['an extra symlink', symlink],
    ['an extra submodule', submodule],
  ])('check-kit-starter/AC-1: %s is not from the kit', (_name, entry) => {
    expect(lines({}, { own: entry })).toEqual(['own: is not from the kit']);
  });

  test('check-kit-starter/AC-1: a folder in the place of a file gives two lines', () => {
    expect(lines({ 'a.txt': file() }, { 'a.txt/inner': file() })).toEqual([
      'a.txt: missing',
      'a.txt/inner: is not from the kit',
    ]);
  });

  test('check-kit-starter/AC-1: the lines have the order of sort(), whatever the order of the maps', () => {
    expect(lines({ 'b.txt': file(), 'a.txt': file() }, { 'Z.txt': file() })).toEqual([
      'Z.txt: is not from the kit',
      'a.txt: missing',
      'b.txt: missing',
    ]);
  });
});
