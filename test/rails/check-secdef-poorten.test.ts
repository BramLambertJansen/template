import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { secdefRegels } from '../../scripts/kit/check-secdef.mjs';

// Migration gates, part C (spec migratiepoorten, AC-6 to AC-9): check:secdef reads only the up section, reads the whole
// search_path list, does not let search_path be changed afterwards, and also checks names after a comma and after
// `using`. Per violation a fixture in fixtures/secdef-poorten; the green variants are in the same test as a failing
// case.
const FIXTURES = 'test/rails/fixtures/secdef-poorten';

function fixture(naam: string): string[] {
  return secdefRegels([{ naam, sql: readFileSync(path.join(FIXTURES, naam), 'utf8') }]);
}

const OWNER = (waar: string): string =>
  `${waar}: app.f is security definer without owner app_definer; put \`alter function app.f(…) owner to app_definer\` in the same migration`;

test('migratiepoorten/AC-6: een drop function in de down-sectie verbergt een ontbrekende eigenaar niet', () => {
  expect(fixture('down-verbergt-eigenaar.sql')).toStrictEqual([OWNER('db/migrations/down-verbergt-eigenaar.sql:2')]);
});

test('migratiepoorten/AC-6: ook met de markering --migrate:down zonder spatie telt de down-sectie niet mee', () => {
  expect(fixture('down-verbergt-eigenaar-zonder-spatie.sql')).toStrictEqual([
    OWNER('db/migrations/down-verbergt-eigenaar-zonder-spatie.sql:2'),
  ]);
});

test('migratiepoorten/AC-6: een security definer-functie in de down-sectie wordt niet gelezen (groen)', () => {
  // The good function in the up section has an owner; the bad function (search_path public) is only after the marker.
  // Together with the failing cases above this proves that only the text before the marker counts.
  expect(fixture('down-genegeerd.sql')).toStrictEqual([]);
  expect(fixture('down-verbergt-eigenaar.sql')).not.toStrictEqual([]);
});

const LIJST = (waar: string, naam: string): string =>
  `${waar}: ${naam} is security definer with search_path '', public; use \`set search_path = ''\``;

test("migratiepoorten/AC-7: set search_path = '', public faalt; set search_path = '' is groen", () => {
  // app.a (line 2, `=`) and app.b (line 5, `to`) fail; app.c with only '' (line 8) yields nothing.
  expect(fixture('search-path-lijst.sql')).toStrictEqual([
    LIJST('db/migrations/search-path-lijst.sql:2', 'app.a'),
    LIJST('db/migrations/search-path-lijst.sql:5', 'app.b'),
  ]);
});

const ALTER = (regel: number): string =>
  `db/migrations/alter-search-path.sql:${String(regel)}: app.a changes search_path through alter; the value belongs in create function (\`set search_path = ''\`), not in alter (R-DB-09)`;

test('migratiepoorten/AC-8: alter function … set search_path, reset search_path en reset all falen na een goede definer-functie', () => {
  // Line 5 (owner to app_definer) and line 11 (a bare reset search_path;) stay green.
  expect(fixture('alter-search-path.sql')).toStrictEqual([ALTER(6), ALTER(7), ALTER(8), ALTER(9), ALTER(10)]);
});

test('migratiepoorten/AC-8: owner to app_definer, een losse reset search_path en alter op een gewone functie blijven groen', () => {
  expect(fixture('alter-goed.sql')).toStrictEqual([]);
  // Without these green lines the failing alters above could not be told apart from a check that refuses everything.
  expect(fixture('alter-search-path.sql')).toHaveLength(5);
});

const ZONDER_SCHEMA = (regel: number, naam: string): string =>
  `db/migrations/na-komma-en-using.sql:${String(regel)}: ${naam} names foo without a schema; write <schema>.foo (e.g. public.user_roles)`;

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
