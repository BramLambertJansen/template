import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

// Spec lijstpagina, "List query helpers" (lesson #662): lijstpagina/AC-22, as spec page-buttons changes it: the list
// takes its rows from the table helper. The behaviour is covered by the integration tests; this test only pins that the
// route imports the shared helpers.
const SOURCE = readFileSync(new URL('./accounts.ts', import.meta.url), 'utf8');

test('accounts.ts imports containsPattern and tablePage from the shared helpers (lijstpagina/AC-22)', () => {
  expect(SOURCE).toMatch(/^import \{[^}]*\bcontainsPattern\b[^}]*\} from '\.\.\/route\/list-query\.ts';$/m);
  expect(SOURCE).toMatch(/^import \{[^}]*\btablePage\b[^}]*\} from '\.\.\/db\/table-page\.ts';$/m);
  expect(SOURCE).toMatch(/\btablePage\(/);
});
