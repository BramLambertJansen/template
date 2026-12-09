// Part test of part D (`src/shared` and `src/api`) of the English conversion of strings and test names (spec
// english-conversion-strings, AC-10, D5, D9, D10, D13, Check rule 7). The fixture fixes the file list at the part's base:
// the tracked files of `src/shared` and `src/api` with at least one Dutch `string` or `testName` unit, or a recall hit,
// by the same extractor and detector used here. The standard part suite and its checks (a to g) are in
// `test/scripts/helpers/english-part.ts`; this file only registers it and holds the files to the area.
// The checks hold only in the template (`inTemplate`): `src/shared` and `src/api` are app code that an app replaces,
// and the CI job check:new-resource runs this suite in a copy after `pnpm app:init` and `pnpm new:resource`. app:init
// writes `src/shared/app.ts`; the generator writes into `src/shared/contracts/index.ts`, `src/shared/ids.ts`,
// `src/shared/limits.ts`, `src/shared/permissions.ts`, `src/shared/permissions.test.ts`, `src/shared/roles.ts` and
// `src/api/app.ts`, and adds files under `src/shared/contracts/` and `src/api/routes/`.
// Kept classes (D10): `ui-text` is UI text of spec ui-language (D9): the zod messages of `src/shared/schemas` and
// `src/shared/contracts`, the mail texts of `src/api/mail` (with the test name that keys the mail snapshot) and test
// literals equal to such a text. `other-track` with owner `api-contracts` holds contract values a client sends or reads
// (the enum values of an email-change step and of the audit actor, the exporter name that keys the export JSON); with
// owner `phase-7` the rate-limit category keys and a role key. Everything else in the listed files is translated here.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { parseFixture, registerStringsPart, STRINGS_FIXTURES } from './helpers/english-part.ts';

const AREAS: readonly string[] = ['src/shared/', 'src/api/'];
const inArea = (file: string): boolean => AREAS.some((area) => file.startsWith(area));
const fixture = parseFixture(JSON.parse(readFileSync(path.join(STRINGS_FIXTURES, 'd.json'), 'utf8')));

registerStringsPart({
  letter: 'd',
  ac: 'english-conversion-strings/AC-10',
  kinds: ['string', 'testName'],
  templateGate: true,
});

test('english-conversion-strings/AC-10: every listed, kept and deferred file of part D is under src/shared or src/api', () => {
  const files = [
    ...fixture.files,
    ...fixture.kept.map((entry) => entry.file),
    ...fixture.deferred.map((entry) => entry.file),
  ];
  expect(files.length).toBeGreaterThan(0);
  for (const file of files) expect(inArea(file), `${file} is under ${AREAS.join(' or ')}`).toBe(true);
  for (const entry of fixture.kept)
    expect(fixture.files, `${entry.file}: a kept entry is in a listed file`).toContain(entry.file);
});
