import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { secdefRegels } from '../../scripts/kit/check-secdef.mjs';

// Migratiepoorten, deel C (spec migratiepoorten, AC-6 t/m AC-9): check:secdef leest alleen de up-sectie, leest de hele
// search_path-lijst, laat search_path niet achteraf wijzigen en toetst ook namen na een komma en na `using`. Per overtreding
// een fixture in fixtures/secdef-poorten; de groene varianten staan in dezelfde test als een falend geval.
const FIXTURES = 'test/rails/fixtures/secdef-poorten';

function fixture(naam: string): string[] {
  return secdefRegels([{ naam, sql: readFileSync(path.join(FIXTURES, naam), 'utf8') }]);
}

const OWNER = (waar: string): string =>
  `${waar}: app.f is security definer zonder eigenaar app_definer; zet \`alter function app.f(…) owner to app_definer\` in dezelfde migratie`;

test('migratiepoorten/AC-6: een drop function in de down-sectie verbergt een ontbrekende eigenaar niet', () => {
  expect(fixture('down-verbergt-eigenaar.sql')).toStrictEqual([OWNER('db/migrations/down-verbergt-eigenaar.sql:2')]);
});

test('migratiepoorten/AC-6: ook met de markering --migrate:down zonder spatie telt de down-sectie niet mee', () => {
  expect(fixture('down-verbergt-eigenaar-zonder-spatie.sql')).toStrictEqual([
    OWNER('db/migrations/down-verbergt-eigenaar-zonder-spatie.sql:2'),
  ]);
});

test('migratiepoorten/AC-6: een security definer-functie in de down-sectie wordt niet gelezen (groen)', () => {
  // De goede functie in de up-sectie heeft een eigenaar; de slechte functie (search_path public) staat alleen na de markering.
  // Samen met de falende gevallen hierboven bewijst dit dat alleen de tekst vóór de markering telt.
  expect(fixture('down-genegeerd.sql')).toStrictEqual([]);
  expect(fixture('down-verbergt-eigenaar.sql')).not.toStrictEqual([]);
});

const LIJST = (waar: string, naam: string): string =>
  `${waar}: ${naam} is security definer met search_path '', public; gebruik \`set search_path = ''\``;

test("migratiepoorten/AC-7: set search_path = '', public faalt; set search_path = '' is groen", () => {
  // app.a (regel 2, `=`) en app.b (regel 5, `to`) falen; app.c met alleen '' (regel 8) levert niets op.
  expect(fixture('search-path-lijst.sql')).toStrictEqual([
    LIJST('db/migrations/search-path-lijst.sql:2', 'app.a'),
    LIJST('db/migrations/search-path-lijst.sql:5', 'app.b'),
  ]);
});

const ALTER = (regel: number): string =>
  `db/migrations/alter-search-path.sql:${String(regel)}: app.a wijzigt search_path via alter; de waarde hoort in create function (\`set search_path = ''\`), niet in alter (R-DB-09)`;

test('migratiepoorten/AC-8: alter function … set search_path, reset search_path en reset all falen na een goede definer-functie', () => {
  // Regel 5 (owner to app_definer) en regel 11 (losse reset search_path;) blijven groen.
  expect(fixture('alter-search-path.sql')).toStrictEqual([ALTER(6), ALTER(7), ALTER(8), ALTER(9), ALTER(10)]);
});

test('migratiepoorten/AC-8: owner to app_definer, een losse reset search_path en alter op een gewone functie blijven groen', () => {
  expect(fixture('alter-goed.sql')).toStrictEqual([]);
  // Zonder deze groene regels zouden de falende alters hierboven niet te onderscheiden zijn van een check die alles weigert.
  expect(fixture('alter-search-path.sql')).toHaveLength(5);
});

const ZONDER_SCHEMA = (regel: number, naam: string): string =>
  `db/migrations/na-komma-en-using.sql:${String(regel)}: ${naam} noemt foo zonder schema; schrijf <schema>.foo (bijv. public.user_roles)`;

test('migratiepoorten/AC-9: from public.a, foo; delete … using foo; merge into … using foo falen op de naam zonder schema', () => {
  expect(fixture('na-komma-en-using.sql')).toStrictEqual([
    ZONDER_SCHEMA(2, 'app.a'),
    ZONDER_SCHEMA(5, 'app.b'),
    ZONDER_SCHEMA(8, 'app.c'),
  ]);
});

test('migratiepoorten/AC-9: met public.foo zijn dezelfde statements groen; join … using (kolom) en een eigen with-naam ook', () => {
  expect(fixture('na-komma-en-using-goed.sql')).toStrictEqual([]);
  expect(fixture('na-komma-en-using.sql')).toHaveLength(3);
});
