// Part test of part I (`scripts/kit`, the top-level files from `depcruise.mjs` to `migratie-volgorde.mjs` in byte order)
// of the English conversion of strings (spec english-conversion-strings, Check rules part A rule 7, AC-15, D5, D10,
// D13). The fixture `test/scripts/fixtures/english-conversion/strings/i.json` fixes the file list at the part's base:
// the tracked top-level files of `scripts/kit` in that byte range (`LC_ALL=C`) with a Dutch `string` or `testName` unit
// or a recall hit at the base. The standard suite and its checks are in `test/scripts/helpers/english-part.ts`.
// No template gate: `scripts/kit` is template tooling that stays in an app, so the head checks hold there as well. The
// CI job check:new-resource runs this suite in a copy that shares the git objects through alternates, so the base
// commit is readable there too (see scripts/kit/proef-kopie.mjs).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { STRINGS_FIXTURES, parseFixture, registerStringsPart } from './helpers/english-part.ts';

const AREA = 'scripts/kit/';
const FIRST = 'scripts/kit/depcruise.mjs';
const LAST = 'scripts/kit/migratie-volgorde.mjs';

/** Byte order (`LC_ALL=C`) of two paths: negative, zero or positive. */
const byteOrder = (a: string, b: string): number => Buffer.compare(Buffer.from(a), Buffer.from(b));
/** A top-level file of `scripts/kit` that sorts at or after FIRST and at or before LAST. */
const inRange = (file: string): boolean =>
  file.startsWith(AREA) &&
  !file.slice(AREA.length).includes('/') &&
  byteOrder(file, FIRST) >= 0 &&
  byteOrder(file, LAST) <= 0;

registerStringsPart({
  letter: 'i',
  ac: 'english-conversion-strings/AC-15',
  kinds: ['string', 'testName'],
  inArea: inRange,
  templateGate: false,
});

describe('english-conversion-strings/AC-15: part I stays within its byte range', () => {
  test('english-conversion-strings/AC-15: every listed file is a top-level file of scripts/kit from depcruise.mjs to migratie-volgorde.mjs', () => {
    const raw: unknown = JSON.parse(readFileSync(path.join(STRINGS_FIXTURES, 'i.json'), 'utf8'));
    const { files } = parseFixture(raw);
    expect(files.length).toBeGreaterThan(0);
    expect(files.filter((file) => !inRange(file))).toEqual([]);
  });
});
