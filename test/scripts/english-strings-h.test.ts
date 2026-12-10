// Part test of part H of phase 6 of the English conversion (spec english-conversion-strings, AC-14, D5, D10, Check rule
// 7). Part H is the tracked files of `scripts/kit` (not `scripts/kit/templates/`) whose basename sorts, in byte order
// (`LC_ALL=C`), from `ac-dekking.mjs` to `conflictmarkers.mjs` inclusive, filtered to the files with a Dutch `string` or
// `testName` unit or a recall hit at the base. The fixture `fixtures/english-conversion/strings/h.json` pins that list,
// the base SHA, the AC ids each file named at the base, the kept list and the deferred list; the standard suite
// (checks a to g of rule 7) is in `test/scripts/helpers/english-part.ts`.
// AC-14 adds: `.github/CODEOWNERS` equals the output of `scripts/kit/codeowners.mjs`, and its generated header (the
// comment lines from `KOP`) holds no Dutch line.
// The head checks hold only in the template (`templateGate`), as the other phase-6 parts.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { isDutch, readParserKeywords } from '../../scripts/kit/language-detector.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { registerStringsPart, ROOT } from './helpers/english-part.ts';

const EXCLUDED = 'scripts/kit/templates/';
const FIRST = 'ac-dekking.mjs';
const LAST = 'conflictmarkers.mjs';

const byteOrder = (a: string, b: string): number => Buffer.compare(Buffer.from(a), Buffer.from(b));

/** The basename window of part H, in byte order, without the templates directory. */
const inWindow = (file: string): boolean => {
  const name = path.posix.basename(file);
  return !file.startsWith(EXCLUDED) && byteOrder(name, FIRST) >= 0 && byteOrder(name, LAST) <= 0;
};

registerStringsPart({
  letter: 'h',
  ac: 'english-conversion-strings/AC-14',
  kinds: ['string', 'testName'],
  inArea: inWindow,
  templateGate: true,
});

const dutch = unsafeCast<(text: string, keywords: readonly string[]) => boolean>(isDutch, 'JS module without types');
const keywordsOf = unsafeCast<(root: string) => string[]>(readParserKeywords, 'JS module without types');

/** The text `scripts/kit/codeowners.mjs` prints without `--schrijf` (it writes nothing then). */
function generated(): string {
  const result = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kit/codeowners.mjs')], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  expect(result.status, `codeowners.mjs exits 0: ${result.stderr}`).toBe(0);
  return result.stdout;
}

/** The leading comment lines of a CODEOWNERS text: the header generated from `KOP`. */
const headerOf = (text: string): string[] => {
  const lines = text.split('\n');
  const end = lines.findIndex((line) => !line.startsWith('#'));
  return lines.slice(0, end === -1 ? lines.length : end);
};

describe('english-conversion-strings/AC-14: the window and CODEOWNERS of part H', () => {
  test('english-conversion-strings/AC-14: the window filter holds its byte-order bounds and excludes templates', () => {
    for (const file of ['scripts/kit/ac-dekking.mjs', 'scripts/kit/conflictmarkers.mjs', 'scripts/kit/codeowners.mjs'])
      expect(inWindow(file), file).toBe(true);
    for (const file of [
      'scripts/kit/ab.mjs',
      'scripts/kit/conflictmarkers.mjs.bak',
      'scripts/kit/depcruise.mjs',
      'scripts/kit/templates/x.mjs',
    ])
      expect(inWindow(file), file).toBe(false);
  });

  test('english-conversion-strings/AC-14: .github/CODEOWNERS equals the output of scripts/kit/codeowners.mjs', () => {
    expect(readFileSync(path.join(ROOT, '.github/CODEOWNERS'), 'utf8')).toBe(generated());
  });

  test('english-conversion-strings/AC-14: the generated CODEOWNERS header holds no Dutch line', () => {
    const header = headerOf(generated());
    expect(header.length, 'the output starts with a comment header').toBeGreaterThan(0);
    const keywords = keywordsOf(ROOT);
    const found = header.filter((line) => dutch(line.replace(/^#\s*/, ''), keywords));
    expect(found).toEqual([]);
  });
});
