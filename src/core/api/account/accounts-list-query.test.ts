import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

// Spec lijstpagina, "Lijstquery-helpers" (lesson #662): lijstpagina/AC-22.
// That the move to the shared helpers does not change the behavior of the accounts list is covered by the existing
// tests (accounts-cursor.test.ts and the integration tests); this test only pins that the route imports the shared
// helpers.
const SOURCE = readFileSync(new URL('./accounts.ts', import.meta.url), 'utf8');

test('accounts.ts imports decodeListCursor and containsPattern from the shared list-query helpers (lijstpagina/AC-22)', () => {
  expect(SOURCE).toMatch(/^import \{[^}]*\bdecodeListCursor\b[^}]*\} from '\.\.\/route\/list-query\.ts';$/m);
  expect(SOURCE).toMatch(/^import \{[^}]*\bcontainsPattern\b[^}]*\} from '\.\.\/route\/list-query\.ts';$/m);
  expect(SOURCE).toContain("import { containsPattern, decodeListCursor } from '../route/list-query.ts';");
});
