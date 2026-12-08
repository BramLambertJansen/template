import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

// Spec lijstpagina, "Lijstquery-helpers" (lesson #662): lijstpagina/AC-22.
// That the move to the shared helpers does not change the behavior of the accounts list is covered by the existing
// tests (accounts-cursor.test.ts and the integration tests); this test only pins that the route imports the shared
// helpers.
const BRON = readFileSync(new URL('./accounts.ts', import.meta.url), 'utf8');

test('accounts.ts importeert decodeListCursor en containsPattern uit de gedeelde lijstquery-helpers (lijstpagina/AC-22)', () => {
  expect(BRON).toMatch(/^import \{[^}]*\bdecodeListCursor\b[^}]*\} from '#core\/api\/route\/list-query\.ts';$/m);
  expect(BRON).toMatch(/^import \{[^}]*\bcontainsPattern\b[^}]*\} from '#core\/api\/route\/list-query\.ts';$/m);
  expect(BRON).toContain("import { containsPattern, decodeListCursor } from '#core/api/route/list-query.ts';");
});
