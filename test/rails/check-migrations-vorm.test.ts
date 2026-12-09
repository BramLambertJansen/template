import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import * as checkMigrations from '../../scripts/kit/check-migrations.mjs';
import { secdefRegels, viewRegels } from '../../scripts/kit/check-secdef.mjs';
import { plan } from '../../scripts/kit/new-resource.mjs';

// Migration gates, part B (spec migratiepoorten, AC-4, AC-5, AC-11, AC-12, AC-13): the shape of a migration. The test
// surface is fixed in the spec: check-migrations exports `migratieVormRegels(bestanden)` with
// `bestanden: { naam, sql }[]`. The export does not exist yet; the tests read it through the namespace, so that
// typecheck and lint pass.
const FIXTURES = 'test/rails/fixtures/migrations-vorm';

type Bestand = { naam: string; sql: string };

function isTekstenLijst(waarde: unknown): waarde is string[] {
  return Array.isArray(waarde) && waarde.every((regel) => typeof regel === 'string');
}

function vormStreng(bestanden: Bestand[]): string[] {
  const functie: unknown = Reflect.get(checkMigrations, 'migratieVormRegels');
  if (typeof functie !== 'function')
    throw new Error('scripts/kit/check-migrations.mjs exporteert migratieVormRegels nog niet');
  const uit: unknown = Reflect.apply(functie, undefined, [bestanden]);
  if (!isTekstenLijst(uit)) throw new Error('migratieVormRegels geeft geen lijst met foutregels');
  return uit;
}

// As long as the export is missing this gives an empty list, so that the failing cases fail on an assertion (not on an
// import). AC-11 and AC-13 use `vormStreng`: they guard green and must fail when the export is missing.
function vorm(bestanden: Bestand[]): string[] {
  return typeof Reflect.get(checkMigrations, 'migratieVormRegels') === 'function' ? vormStreng(bestanden) : [];
}

function fixture(naam: string): string[] {
  return vorm([{ naam, sql: readFileSync(path.join(FIXTURES, naam), 'utf8') }]);
}

// The literal messages (AC-12): `db/migrations/<bestand>:<regel>: <wat is fout>; toegestaan: <vorm> (<R-id>)`.
const DOWN =
  'na -- migrate:down staat SQL; toegestaan: alleen commentaar en witruimte, een migratie heeft geen down (R-DB-07)';
const UIT =
  'disable row level security is niet toegestaan; toegestaan: RLS blijft aan en geforceerd, zet het niet uit (R-DB-05)';
const NOFORCE =
  "no force row level security is niet toegestaan; toegestaan: alleen op app.retention als `alter table app.retention no force row level security;`, daarna alleen `insert into app.retention [(…)] values (…);` met alleen letterlijke waarden (`'…'`, `null`, `interval '…'`), daarna `alter table app.retention force row level security;`, in dezelfde migratie, in die volgorde en zonder commentaar ertussen (R-DB-17)";
const TRANSACTIE =
  'no force row level security in een migratie met `transaction:false`; toegestaan: de uitzondering van R-DB-17 alleen binnen de migratietransactie, laat `transaction:false` weg (R-DB-17)';

function regel(naam: string, nummer: number, melding: string): string {
  return `db/migrations/${naam}:${String(nummer)}: ${melding}`;
}

describe('migratiepoorten/AC-4: geen down', () => {
  test('migratiepoorten/AC-4: drop function na -- migrate:down faalt met bestand, regel en R-DB-07', () => {
    expect(fixture('down-drop-function.sql')).toStrictEqual([regel('down-drop-function.sql', 5, DOWN)]);
  });

  test('migratiepoorten/AC-4: create table na -- migrate:down faalt op de regel van het statement, niet van het commentaar', () => {
    expect(fixture('down-create-table.sql')).toStrictEqual([regel('down-create-table.sql', 7, DOWN)]);
  });

  test('migratiepoorten/AC-4: ook de markering --migrate:down zonder spatie telt', () => {
    expect(fixture('down-zonder-spatie.sql')).toStrictEqual([regel('down-zonder-spatie.sql', 4, DOWN)]);
  });

  test('migratiepoorten/AC-4: een down-sectie met alleen commentaar en witruimte, of geen down-sectie, is groen', () => {
    expect(fixture('down-commentaar.sql')).toStrictEqual([]);
    expect(fixture('geen-down.sql')).toStrictEqual([]);
    // Without this control a check that always gives an empty list would pass.
    expect(fixture('down-drop-function.sql')).toHaveLength(1);
  });

  test('migratiepoorten/AC-4: -- migrate:up transaction:false met no force row level security faalt', () => {
    expect(fixture('transactie-false-no-force.sql')).toStrictEqual([
      regel('transactie-false-no-force.sql', 2, TRANSACTIE),
    ]);
  });
});

describe('migratiepoorten/AC-5: geen RLS uit', () => {
  test('migratiepoorten/AC-5: disable row level security faalt altijd, ook in hoofdletters en in schema app', () => {
    expect(fixture('disable-rls.sql')).toStrictEqual([
      regel('disable-rls.sql', 2, UIT),
      regel('disable-rls.sql', 3, UIT),
    ]);
  });

  test('migratiepoorten/AC-5: no force row level security faalt, ook gevolgd door force', () => {
    expect(fixture('no-force-public.sql')).toStrictEqual([regel('no-force-public.sql', 2, NOFORCE)]);
  });

  test('migratiepoorten/AC-5: no force op app.retention gevolgd door iets anders dan inserts in app.retention faalt', () => {
    expect(fixture('retention-andere-statement.sql')).toStrictEqual([
      regel('retention-andere-statement.sql', 2, NOFORCE),
    ]);
    expect(fixture('retention-insert-elders.sql')).toStrictEqual([regel('retention-insert-elders.sql', 2, NOFORCE)]);
  });

  test('migratiepoorten/AC-5: no force op app.retention zonder afsluitende force faalt', () => {
    expect(fixture('retention-zonder-force.sql')).toStrictEqual([regel('retention-zonder-force.sql', 2, NOFORCE)]);
  });

  test('migratiepoorten/AC-5: de exacte R-DB-17-vorm is groen; commentaar binnen het venster faalt (issue #1304, optie 2)', () => {
    expect(fixture('retention-exact.sql')).toStrictEqual([]);
    // Upper case and quotes stay green (test/rails/check-migrations-venster.test.ts); this fixture has comments inside
    // the window, which the strict window of issue #1304 (option 2) refuses.
    expect(fixture('retention-exact-hoofdletters.sql')).toStrictEqual([
      regel('retention-exact-hoofdletters.sql', 3, NOFORCE),
    ]);
    // The same shape on another table is no exception.
    expect(fixture('no-force-public.sql')).toHaveLength(1);
  });

  test('migratiepoorten/AC-5: an upsert (on conflict do update) in the retention window is refused', () => {
    expect(fixture('retention-on-conflict-update.sql')).toStrictEqual([
      regel('retention-on-conflict-update.sql', 2, NOFORCE),
    ]);
  });

  test('migratiepoorten/AC-5: on conflict do nothing in the retention window is refused too', () => {
    expect(fixture('retention-on-conflict-nothing.sql')).toStrictEqual([
      regel('retention-on-conflict-nothing.sql', 2, NOFORCE),
    ]);
  });

  test('migratiepoorten/AC-5: insert ... select in the retention window is refused', () => {
    expect(fixture('retention-insert-select.sql')).toStrictEqual([regel('retention-insert-select.sql', 2, NOFORCE)]);
  });

  test('migratiepoorten/AC-5: a scalar subquery inside values in the retention window is refused', () => {
    expect(fixture('retention-values-subquery.sql')).toStrictEqual([
      regel('retention-values-subquery.sql', 2, NOFORCE),
    ]);
  });

  test('migratiepoorten/AC-5: insert with a column list and quoted "select" or "on conflict" text stays green', () => {
    expect(fixture('retention-column-list.sql')).toStrictEqual([]);
  });

  test("migratiepoorten/AC-5: an upsert hidden behind an escape string E'\\'' in the retention window is refused", () => {
    expect(fixture('retention-escape-string.sql')).toStrictEqual([regel('retention-escape-string.sql', 2, NOFORCE)]);
  });

  test('migratiepoorten/AC-5: a plain backslash in an insert inside the retention window is refused (fail-closed)', () => {
    expect(fixture('retention-backslash.sql')).toStrictEqual([regel('retention-backslash.sql', 2, NOFORCE)]);
  });

  test('migratiepoorten/AC-5: an update hidden behind a $a$ inside an identifier (t$a$) in the retention window is refused', () => {
    expect(fixture('retention-dollar-name.sql')).toStrictEqual([regel('retention-dollar-name.sql', 2, NOFORCE)]);
  });

  test('migratiepoorten/AC-5: an on conflict hidden behind a quoted name containing a single quote in the retention window is refused', () => {
    expect(fixture('retention-quoted-name-quote.sql')).toStrictEqual([
      regel('retention-quoted-name-quote.sql', 2, NOFORCE),
    ]);
  });
});

describe('migratiepoorten/AC-12: elke melding noemt bestand, regel, norm en toegestane vorm', () => {
  const VORM = /^db\/migrations\/[\w.-]+\.sql:[1-9]\d*: .+; toegestaan: .+ \(R-DB-\d{2}\)$/;

  test.each([
    ['down-drop-function.sql', DOWN],
    ['down-zonder-spatie.sql', DOWN],
    ['disable-rls.sql', UIT],
    ['no-force-public.sql', NOFORCE],
    ['retention-zonder-force.sql', NOFORCE],
    ['transactie-false-no-force.sql', TRANSACTIE],
  ])('migratiepoorten/AC-12: %s geeft een melding in de vaste vorm', (naam, melding) => {
    const fouten = fixture(naam);

    expect(fouten.length).toBeGreaterThan(0);
    for (const fout of fouten) {
      expect(fout).toMatch(VORM);
      expect(fout).toContain(melding);
      expect(fout.startsWith(`db/migrations/${naam}:`)).toBe(true);
    }
  });
});

// The migration that pnpm new:resource writes, from the unchanged template (like test/rails/new-resource.test.ts).
const NODIG = [
  '.prettierrc.json',
  'db/ids.json',
  'db/migrations',
  'src/shared/permissions.ts',
  'src/shared/permissions.test.ts',
  'src/shared/contracts/index.ts',
  'src/shared/limits.ts',
  'src/api/app.ts',
  'src/web/copy/ui.ts',
  'src/web/lib/nav.ts',
  'src/web/routes.test.tsx',
  'docs/operations/privacyregister.md',
];

async function gegenereerdeMigratie(): Promise<Bestand> {
  const root = mkdtempSync(path.join(tmpdir(), 'migratiepoorten-test-'));
  for (const pad of NODIG) cpSync(pad, path.join(root, pad), { recursive: true });
  mkdirSync(path.join(root, 'docs/specs'), { recursive: true });
  writeFileSync(
    path.join(root, 'docs/specs/invoices.md'),
    '---\nstatus: goedgekeurd\nnamespace: invoices\n---\n\n# invoices\n',
  );
  const p = await plan(root, 'invoices', { rollen: ['user'], nu: new Date('2000-01-01T00:00:00Z') });
  const migratie = p.bestanden.find(({ pad }) => /^db\/migrations\/\d{14}_invoices\.sql$/.test(pad));
  if (migratie === undefined) throw new Error('de generator schreef geen migratie');
  return { naam: path.posix.basename(migratie.pad), sql: migratie.inhoud };
}

test('migratiepoorten/AC-11: de migratie van pnpm new:resource haalt check-migrations en check-secdef', async () => {
  const migratie = await gegenereerdeMigratie();

  expect(migratie.sql).toContain('alter table app.retention no force row level security;');
  expect(vormStreng([migratie])).toStrictEqual([]);
  expect(secdefRegels([migratie])).toStrictEqual([]);
  expect(viewRegels([migratie])).toStrictEqual([]);
});

test('migratiepoorten/AC-13: alle bestaande migraties in db/migrations zijn groen onder de nieuwe regels', () => {
  const dir = 'db/migrations';
  const migraties = readdirSync(dir)
    .filter((naam) => naam.endsWith('.sql'))
    .sort()
    .map((naam) => ({ naam, sql: readFileSync(path.join(dir, naam), 'utf8') }));

  expect(migraties.length).toBeGreaterThan(10);
  expect(vormStreng(migraties)).toStrictEqual([]);
  expect(secdefRegels(migraties)).toStrictEqual([]);
  expect(viewRegels(migraties)).toStrictEqual([]);
});
