import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import {
  bestandsplan,
  controleerNaam,
  fase,
  hunk,
  migratieVersie,
  namen,
  NewResourceError,
  parseRollen,
  pasToe,
  plan,
  routeTree,
} from '../../scripts/kit/new-resource.mjs';
import { expectAbsent } from '../support/absence.ts';

// pnpm new:resource (ADR 0047): name, phases, roles, refusing without writing, gate changes that can be set with Edit,
// the route tree without Vite and the file plan in docs/gouden-pad.md. That the output passes the fast checks of the starter is proven by
// check:new-resource (OV-7).

// The files that phase 2 reads, in a temporary directory: the real repo stays untouched.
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
  // Spec privacy (privacy/AC-2): new:resource puts a line in the privacy register.
  'docs/operations/privacyregister.md',
];

function kopie(spec: string | null): string {
  const root = mkdtempSync(path.join(tmpdir(), 'new-resource-test-'));
  for (const pad of NODIG) cpSync(pad, path.join(root, pad), { recursive: true });
  mkdirSync(path.join(root, 'docs/specs'), { recursive: true });
  if (spec !== null) writeFileSync(path.join(root, 'docs/specs/kit-probe-invoices.md'), spec);
  return root;
}

const goedgekeurd = '---\nstatus: goedgekeurd\nnamespace: kit-probe-invoices\n---\n\n# kit-probe-invoices\n';

// The lines of the menu test that name the new menu item.
// The menu test names the link literally or from the texts of the app.
const DASHBOARD = /'Dashboard'|copy\.nav\.dashboard/;

function menuRegels(tekst: string | undefined): string[] {
  return (tekst ?? '').split('\n').filter((regel) => regel.includes("'kit-probe-invoices'"));
}

function weigert(actie: () => unknown, melding: RegExp): void {
  expect(actie).toThrow(NewResourceError);
  expect(actie).toThrow(melding);
}

describe('name (OV-5)', () => {
  test('derivations without inflection', () => {
    expect(namen('time-entries')).toStrictEqual({
      naam: 'time-entries',
      Naam: 'TimeEntries',
      naamCamel: 'timeEntries',
      tabel: 'time_entries',
      NAAM: 'TIME_ENTRIES',
    });
  });

  test.each(['Invoices', 'invoice_items', '-invoices', 'invoices-', 'in--voices', '1invoices', 'x'.repeat(41), ''])(
    "'%s' is not a valid name",
    (naam) => {
      weigert(() => {
        controleerNaam(naam);
      }, /not a valid name/);
    },
  );

  test.each(['api', 'auth', 'dev'])("'%s' is reserved", (naam) => {
    weigert(() => {
      controleerNaam(naam);
    }, /reserved/);
  });
});

describe('phase from the spec (OV-2)', () => {
  test('without spec: the skeleton; goedgekeurd: build', () => {
    expect(fase(null, 'kit-probe-invoices')).toBe('skelet');
    expect(fase(goedgekeurd, 'kit-probe-invoices')).toBe('bouw');
  });

  test.each(['voorstel', 'gebouwd', 'vervallen'])('status %s: refuse', (status) => {
    weigert(() => fase(`---\nstatus: ${status}\n---\n`, 'kit-probe-invoices'), /approved/);
  });
});

describe('--rollen (OV-5)', () => {
  test('mandatory, without a default', () => {
    weigert(() => parseRollen(undefined), /required/);
    weigert(() => parseRollen(' '), /required/);
  });

  test('in the order of ROLES', () => {
    expect(parseRollen('admin,user')).toStrictEqual(['user', 'admin']);
    expect(parseRollen('admin')).toStrictEqual(['admin']);
  });

  test('an unknown or duplicate role: refuse', () => {
    weigert(() => parseRollen('user,boss'), /unknown role: boss/);
    weigert(() => parseRollen('user,user'), /twice/);
  });
});

describe('plan', () => {
  // CHANGED (english-conversion-strings/AC-32): the spec skeleton is English since part Y (K2, K5); the status is
  // `proposed` and the admin question is the translated form of the same sentence.
  test('phase 1 makes only the spec skeleton, with status proposed and the derived names', async () => {
    const root = kopie(null);
    const p = await plan(root, 'kit-probe-invoices');

    expect(p.fase).toBe('skelet');
    expect(p.gates).toStrictEqual([]);
    expect(p.bestanden.map(({ pad }) => pad)).toStrictEqual(['docs/specs/kit-probe-invoices.md']);
    const spec = p.bestanden[0]?.inhoud ?? '';
    expect(spec).toMatch(/^status: proposed\b/m);
    expect(spec).toContain('| GET | /api/kit-probe-invoices | kit-probe-invoices:read |');
    expect(spec).toContain('kit_probe_invoices_select_own');
    expect(spec).toContain('does an admin see rows of others?');
    expect(spec).not.toContain('__');
    expect(existsSync(path.join(root, 'docs/specs/kit-probe-invoices.md'))).toBe(false);
  });

  test('phase 1 with --rollen: refuse', async () => {
    await expect(plan(kopie(null), 'kit-probe-invoices', { rollen: ['user'] })).rejects.toThrow(/phase 2/);
  });

  test('a name that already exists: refuse and write nothing', async () => {
    await expect(plan('.', 'accounts')).rejects.toThrow(/already exists, nothing was written/);
  });

  test('phase 2 without --rollen: refuse', async () => {
    await expect(plan(kopie(goedgekeurd), 'kit-probe-invoices')).rejects.toThrow(/--rollen is required/);
  });

  test('phase 2 follows the file plan, with a migration after the last one', async () => {
    const root = kopie(goedgekeurd);
    const p = await plan(root, 'kit-probe-invoices', { rollen: ['user'], nu: new Date('2000-01-01T00:00:00Z') });
    const laatste = readdirSync('db/migrations').sort().at(-1)?.slice(0, 14) ?? '';
    const versie = p.bestanden.map(({ pad }) => /^db\/migrations\/(\d{14})_/.exec(pad)?.[1]).find(Boolean) ?? '';
    // Later than the newest one, close to it, and not a version of the kit (the last two digits 60 to 99).
    expect(Number(versie)).toBeGreaterThan(Number(laatste));
    expect(Number(versie) - Number(laatste)).toBeLessThanOrEqual(100);
    expect(Number(versie.slice(-2))).toBeLessThan(60);
    const verwacht = bestandsplan(namen('kit-probe-invoices'), versie);

    expect(p.fase).toBe('bouw');
    expect(p.bestanden.map(({ pad }) => pad).sort()).toStrictEqual([...verwacht.nieuw, ...verwacht.gewijzigd].sort());
    expect(p.gates.map(({ pad }) => pad)).toStrictEqual(verwacht.gates);
    expect(readdirSync(path.join(root, 'db/migrations'))).toStrictEqual(readdirSync('db/migrations'));
  });

  // Spec achtergrondtaken, jobs/AC-10 (OV-A5): every new table gets a row in the retention catalogue, otherwise the
  // invariant "bewaarcatalogus" (db/tests/invarianten.sql) fails. This test proves the shape of the row; that it passes
  // the invariant is proven only by a migration of a real resource in pnpm test:db, and by the lane test (lane.test.ts)
  // that the lane lets it through.
  test('the generated migration registers the table in app.retention (jobs/AC-10)', async () => {
    const root = kopie(goedgekeurd);
    const p = await plan(root, 'kit-probe-invoices', { rollen: ['user'], nu: new Date('2000-01-01T00:00:00Z') });
    const migratie = p.bestanden.find(({ pad }) => /^db\/migrations\/\d{14}_kit_probe_invoices\.sql$/.test(pad));
    const sql = migratie?.inhoud ?? '';
    const rij =
      /insert into app\.retention values \(\s*'public\.kit_probe_invoices',\s*null,\s*null,\s*'app',\s*'verdwijnt met het account \(owner_id, on delete cascade\)'\s*\);/;

    expect(migratie).toBeDefined();
    expect(sql).toMatch(rij);
    expect(sql).not.toContain('__');
    // After creating the table and before the down section.
    expect(sql.search(rij)).toBeGreaterThan(sql.indexOf('create table public.kit_probe_invoices'));
    expect(sql.search(rij)).toBeLessThan(sql.indexOf('-- migrate:down'));
  });

  // Spec privacy (privacy/AC-2): the privacy register gets a line for the new table, before the placeholder, so that
  // test/rails/privacyregister.test.ts stays green in an app with a generated resource (check:new-resource).
  test('the privacy register gets a line for the new table (privacy/AC-2)', async () => {
    const root = kopie(goedgekeurd);
    const p = await plan(root, 'kit-probe-invoices', { rollen: ['user'], nu: new Date('2000-01-01T00:00:00Z') });
    const register = p.bestanden.find(({ pad }) => pad === 'docs/operations/privacyregister.md')?.inhoud ?? '';

    expect(register).toContain('| `public.kit_probe_invoices` |');
    expect(register.indexOf('| `public.kit_probe_invoices` |')).toBeLessThan(register.indexOf('| `<app-tabel>` |'));
    expect(register.indexOf('| `public.kit_probe_invoices` |')).toBeGreaterThan(
      register.indexOf('| `app.mail_outbox` |'),
    );
  });

  // The catalogue is under FORCE RLS: the migration turns it off for the insert and on again after (jobs/AC-10).
  test('the generated migration turns FORCE RLS on app.retention off before and on again after the insert', async () => {
    const root = kopie(goedgekeurd);
    const p = await plan(root, 'kit-probe-invoices', { rollen: ['user'], nu: new Date('2000-01-01T00:00:00Z') });
    const sql =
      p.bestanden.find(({ pad }) => /^db\/migrations\/\d{14}_kit_probe_invoices\.sql$/.test(pad))?.inhoud ?? '';
    const uit = sql.indexOf('alter table app.retention no force row level security');
    const rij = sql.indexOf('insert into app.retention');
    const aan = sql.indexOf('alter table app.retention force row level security');

    expect(uit).toBeGreaterThan(-1);
    expect(rij).toBeGreaterThan(uit);
    expect(aan).toBeGreaterThan(rij);
    expect(aan).toBeLessThan(sql.indexOf('-- migrate:down'));
  });

  // ADR 0046 point 32: permissions.ts and app.ts are no longer gate; the script writes them itself (files), the tests
  // stay gate.
  test('permissions.ts and app.ts are written; only the table test and the menu test stay a gate change', async () => {
    const root = kopie(goedgekeurd);
    const p = await plan(root, 'kit-probe-invoices', { rollen: ['user'] });
    const inhoud = (pad: string) => p.bestanden.find((bestand) => bestand.pad === pad);
    const na = Object.fromEntries(
      p.gates.map((wijziging) => [
        wijziging.pad,
        pasToe(readFileSync(path.join(root, wijziging.pad), 'utf8'), wijziging),
      ]),
    );

    expect(p.gates.map(({ pad }) => pad)).toStrictEqual(['src/shared/permissions.test.ts', 'src/web/routes.test.tsx']);
    expect(inhoud('src/shared/permissions.ts')).toMatchObject({ nieuw: false });
    expect(inhoud('src/shared/permissions.ts')?.inhoud).toContain("'kit-probe-invoices:read': { roles: ['user'] },");
    expect(inhoud('src/shared/permissions.ts')?.inhoud).toContain("'kit-probe-invoices:write': { roles: ['user'] },");
    expect(inhoud('src/api/app.ts')).toMatchObject({ nieuw: false });
    expect(inhoud('src/api/app.ts')?.inhoud).toContain("from './routes/kit-probe-invoices.ts';");
    expect(inhoud('src/api/app.ts')?.inhoud).toMatch(/kitProbeInvoicesDeleteRoute,?\s*\] as const;/);
    expect(na['src/shared/permissions.test.ts']).toContain("'kit-probe-invoices:read': ['user'],");
    // Only the expectation of the user gets the menu item; that of the admin (with Dashboard) stays the same.
    const menu = menuRegels(na['src/web/routes.test.tsx']);
    expect(menu).toHaveLength(1);
    expectAbsent(menu.join('\n'), DASHBOARD, { recognizes: ["'Dashboard'", 'copy.nav.dashboard'] });
  });

  test('the file plan: permissions.ts and app.ts are under gewijzigd, not under gates', () => {
    const verwacht = bestandsplan(namen('kit-probe-invoices'), '20000101000000');

    expect(verwacht.gewijzigd).toEqual(expect.arrayContaining(['src/shared/permissions.ts', 'src/api/app.ts']));
    expect(verwacht.gates).toStrictEqual(['src/shared/permissions.test.ts', 'src/web/routes.test.tsx']);
  });

  test('the menu test with --rollen admin: only the expectation of the admin', async () => {
    const root = kopie(goedgekeurd);
    const p = await plan(root, 'kit-probe-invoices', { rollen: ['admin'] });
    const wijziging = p.gates.find(({ pad }) => pad === 'src/web/routes.test.tsx');
    if (wijziging === undefined) throw new Error('no change of the menu test');

    const na = pasToe(readFileSync(path.join(root, wijziging.pad), 'utf8'), wijziging);
    expect(menuRegels(na)).toStrictEqual([expect.stringMatching(DASHBOARD)]);
  });

  test('an unchanged file: gate changes unchanged, the plan writes nothing in the directory', async () => {
    const root = kopie(goedgekeurd);
    const voor = readFileSync(path.join(root, 'src/web/lib/nav.ts'), 'utf8');
    await plan(root, 'kit-probe-invoices', { rollen: ['user', 'admin'] });

    expect(readFileSync(path.join(root, 'src/web/lib/nav.ts'), 'utf8')).toBe(voor);
    expect(existsSync(path.join(root, 'src/shared/contracts/kit-probe-invoices.ts'))).toBe(false);
  });
});

// Spec kit-names: the generator counts on from the newest version, and must not make a version of the kit (60 to 99).
describe('kit-names/AC-35: counting on from a version later than the clock', () => {
  test.each([
    { newest: '20990101000059', next: '20990101000100' },
    { newest: '20990101000060', next: '20990101000100' },
    { newest: '20990101000000', next: '20990101000001' },
  ])('kit-names/AC-35: after $newest comes $next', ({ newest, next }) => {
    const root = mkdtempSync(path.join(tmpdir(), 'new-resource-version-'));
    mkdirSync(path.join(root, 'db/migrations'), { recursive: true });
    writeFileSync(path.join(root, `db/migrations/${newest}_m.sql`), '-- migrate:up\n');

    expect(migratieVersie(root, new Date('2000-01-01T00:00:00Z'))).toBe(next);
  });
});

describe('hunk', () => {
  test.each([
    ['one line added', 'a\nb\nc\n', 'a\nb\nx\nc\n'],
    ['repeated lines', 'x\n};\ny\n};\n', 'x\n};\ny\n  z,\n};\n'],
    ['two places', 'import a;\n\nconst l = [a];\n', 'import a;\nimport b;\n\nconst l = [a, b];\n'],
    ['at the end', 'a\n', 'a\nb\n'],
  ])('%s: found exactly once and can be restored', (_, oud, nieuw) => {
    const wijziging = hunk('f.ts', oud, nieuw);

    expect(oud.split(wijziging.zoek)).toHaveLength(2);
    expect(pasToe(oud, wijziging)).toBe(nieuw);
  });
});

test('the route tree without Vite equals the committed one (same options as vite.config.ts, OV-6)', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'route-tree-'));
  cpSync('src/web/routes', path.join(root, 'src/web/routes'), { recursive: true });
  await routeTree(root);

  expect(readFileSync(path.join(root, 'src/web/routeTree.gen.ts'), 'utf8')).toBe(
    readFileSync('src/web/routeTree.gen.ts', 'utf8'),
  );
});

test('docs/gouden-pad.md names every file of the file plan (OV-3b)', () => {
  // The starter's golden path writes the placeholders in English (`<name>`, `<timestamp>`); the plan uses the Dutch ones.
  const pad = readFileSync('docs/gouden-pad.md', 'utf8')
    .replaceAll('<name>', '<naam>')
    .replaceAll('<timestamp>', '<tijdstempel>');
  const plan = bestandsplan(namen('<naam>'), '<tijdstempel>');

  expect(pad).toContain('pnpm new:resource');
  expect([...plan.nieuw, ...plan.gewijzigd, ...plan.gates].filter((bestand) => !pad.includes(bestand))).toStrictEqual(
    [],
  );
});
