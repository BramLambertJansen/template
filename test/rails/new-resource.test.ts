import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import {
  filePlan,
  checkName,
  phase,
  hunk,
  migrationVersion,
  names,
  NewResourceError,
  parseRoles,
  applyIt,
  plan,
  routeTree,
} from '../../scripts/kit/new-resource.mjs';
import { screenTableErrors } from '../../scripts/kit/screen-table.mjs';
import { expectAbsent } from '../support/absence.ts';

// pnpm new:resource (ADR 0047): name, phases, roles, refusing without writing, gate changes that can be set with Edit,
// the route tree without Vite and the file plan in docs/golden-path.md. That the output passes the fast checks of the starter is proven by
// check:new-resource (OV-7).

// The files that phase 2 reads, in a temporary directory: the real repo stays untouched.
const NEEDED = [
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
  'e2e/screens.ts',
  // Spec privacy (privacy/AC-2): new:resource puts a line in the privacy register.
  'docs/operations/privacyregister.md',
];

function copy(spec: string | null): string {
  const root = mkdtempSync(path.join(tmpdir(), 'new-resource-test-'));
  for (const filePath of NEEDED) cpSync(filePath, path.join(root, filePath), { recursive: true });
  mkdirSync(path.join(root, 'docs/specs'), { recursive: true });
  if (spec !== null) writeFileSync(path.join(root, 'docs/specs/kit-probe-invoices.md'), spec);
  return root;
}

const approved = '---\nstatus: approved\nnamespace: kit-probe-invoices\n---\n\n# kit-probe-invoices\n';

// The menu test names the link literally or from the texts of the app.
const DASHBOARD = /'Dashboard'|copy\.nav\.dashboard/;

// The menu lists of the menu test that hold the new item, by its name or its text; a long list breaks over lines.
function menuLines(text: string | undefined): string[] {
  const lists = (text ?? '').match(/\.toStrictEqual\(\[[^\]]*\]\)/g) ?? [];
  return lists.filter((list) => /'kit-probe-invoices'|copy\.kitProbeInvoices\.title/.test(list));
}

function refuses(action: () => unknown, message: RegExp): void {
  expect(action).toThrow(NewResourceError);
  expect(action).toThrow(message);
}

describe('name (OV-5)', () => {
  test('derivations without inflection', () => {
    expect(names('time-entries')).toStrictEqual({
      name: 'time-entries',
      Name: 'TimeEntries',
      nameCamel: 'timeEntries',
      table: 'time_entries',
      NAME: 'TIME_ENTRIES',
    });
  });

  test.each(['Invoices', 'invoice_items', '-invoices', 'invoices-', 'in--voices', '1invoices', 'x'.repeat(41), ''])(
    "'%s' is not a valid name",
    (name) => {
      refuses(() => {
        checkName(name);
      }, /not a valid name/);
    },
  );

  test.each(['api', 'auth', 'dev'])("'%s' is reserved", (name) => {
    refuses(() => {
      checkName(name);
    }, /reserved/);
  });
});

describe('phase from the spec (OV-2)', () => {
  test('without spec: the skeleton; goedgekeurd: build', () => {
    expect(phase(null, 'kit-probe-invoices')).toBe('skeleton');
    expect(phase(approved, 'kit-probe-invoices')).toBe('build');
  });

  test.each(['proposed', 'built', 'withdrawn'])('status %s: refuse', (status) => {
    refuses(() => phase(`---\nstatus: ${status}\n---\n`, 'kit-probe-invoices'), /approved/);
  });
});

describe('--roles (OV-5)', () => {
  test('mandatory, without a default', () => {
    refuses(() => parseRoles(undefined), /required/);
    refuses(() => parseRoles(' '), /required/);
  });

  test('in the order of ROLES', () => {
    expect(parseRoles('admin,user')).toStrictEqual(['user', 'admin']);
    expect(parseRoles('admin')).toStrictEqual(['admin']);
  });

  test('an unknown or duplicate role: refuse', () => {
    refuses(() => parseRoles('user,boss'), /unknown role: boss/);
    refuses(() => parseRoles('user,user'), /twice/);
  });
});

describe('plan', () => {
  // The spec skeleton is English; the status is
  // `proposed` and the admin question is the translated form of the same sentence.
  test('phase 1 makes only the spec skeleton, with status proposed and the derived names', async () => {
    const root = copy(null);
    const p = await plan(root, 'kit-probe-invoices');

    expect(p.phase).toBe('skeleton');
    expect(p.gates).toStrictEqual([]);
    expect(p.files.map(({ filePath }) => filePath)).toStrictEqual(['docs/specs/kit-probe-invoices.md']);
    const spec = p.files[0]?.content ?? '';
    expect(spec).toMatch(/^status: proposed\b/m);
    expect(spec).toContain('| GET | /api/kit-probe-invoices | kit-probe-invoices:read |');
    expect(spec).toContain('kit_probe_invoices_select_own');
    expect(spec).toContain('does an admin see rows of others?');
    expect(spec).not.toContain('__');
    expect(existsSync(path.join(root, 'docs/specs/kit-probe-invoices.md'))).toBe(false);
  });

  test('phase 1 with --roles: refuse', async () => {
    await expect(plan(copy(null), 'kit-probe-invoices', { roles: ['user'] })).rejects.toThrow(/phase 2/);
  });

  test('a name that already exists: refuse and write nothing', async () => {
    await expect(plan('.', 'accounts')).rejects.toThrow(/already exists, nothing was written/);
  });

  test('phase 2 without --roles: refuse', async () => {
    await expect(plan(copy(approved), 'kit-probe-invoices')).rejects.toThrow(/--roles is required/);
  });

  test('phase 2 follows the file plan, with a migration after the last one', async () => {
    const root = copy(approved);
    const p = await plan(root, 'kit-probe-invoices', { roles: ['user'], now: new Date('2000-01-01T00:00:00Z') });
    const last = readdirSync('db/migrations').sort().at(-1)?.slice(0, 14) ?? '';
    const version = p.files.map(({ filePath }) => /^db\/migrations\/(\d{14})_/.exec(filePath)?.[1]).find(Boolean) ?? '';
    // Later than the newest one, close to it, and not a version of the kit (the last two digits 60 to 99).
    expect(Number(version)).toBeGreaterThan(Number(last));
    expect(Number(version) - Number(last)).toBeLessThanOrEqual(100);
    expect(Number(version.slice(-2))).toBeLessThan(60);
    const expected = filePlan(names('kit-probe-invoices'), version);

    expect(p.phase).toBe('build');
    expect(p.files.map(({ filePath }) => filePath).sort()).toStrictEqual(
      [...expected.fresh, ...expected.changed].sort(),
    );
    expect(p.gates.map(({ filePath }) => filePath)).toStrictEqual(expected.gates);
    expect(readdirSync(path.join(root, 'db/migrations'))).toStrictEqual(readdirSync('db/migrations'));
  });

  // Spec achtergrondtaken, jobs/AC-10 (OV-A5): every new table gets a row in the retention catalogue, otherwise the
  // invariant "bewaarcatalogus" (db/tests/invariants.sql) fails. This test proves the shape of the row; that it passes
  // the invariant is proven only by a migration of a real resource in pnpm test:db, and by the lane test (lane.test.ts)
  // that the lane lets it through.
  test('the generated migration registers the table in app.retention (jobs/AC-10)', async () => {
    const root = copy(approved);
    const p = await plan(root, 'kit-probe-invoices', { roles: ['user'], now: new Date('2000-01-01T00:00:00Z') });
    const migration = p.files.find(({ filePath }) => /^db\/migrations\/\d{14}_kit_probe_invoices\.sql$/.test(filePath));
    const sql = migration?.content ?? '';
    const row =
      /insert into app\.retention values \(\s*'public\.kit_probe_invoices',\s*null,\s*null,\s*'app',\s*'goes with the account \(owner_id, on delete cascade\)'\s*\);/;

    expect(migration).toBeDefined();
    expect(sql).toMatch(row);
    expect(sql).not.toContain('__');
    // After creating the table and before the down section.
    expect(sql.search(row)).toBeGreaterThan(sql.indexOf('create table public.kit_probe_invoices'));
    expect(sql.search(row)).toBeLessThan(sql.indexOf('-- migrate:down'));
  });

  // Spec privacy (privacy/AC-2): the privacy register gets a line for the new table, before the placeholder, so that
  // test/rails/privacyregister.test.ts stays green in an app with a generated resource (check:new-resource).
  test('the privacy register gets a line for the new table (privacy/AC-2)', async () => {
    const root = copy(approved);
    const p = await plan(root, 'kit-probe-invoices', { roles: ['user'], now: new Date('2000-01-01T00:00:00Z') });
    const register = p.files.find(({ filePath }) => filePath === 'docs/operations/privacyregister.md')?.content ?? '';

    expect(register).toContain('| `public.kit_probe_invoices` |');
    expect(register.indexOf('| `public.kit_probe_invoices` |')).toBeLessThan(register.indexOf('| `<app-table>` |'));
    expect(register.indexOf('| `public.kit_probe_invoices` |')).toBeGreaterThan(
      register.indexOf('| `app.mail_outbox` |'),
    );
  });

  // The catalogue is under FORCE RLS: the migration turns it off for the insert and on again after (jobs/AC-10).
  test('the generated migration turns FORCE RLS on app.retention off before and on again after the insert', async () => {
    const root = copy(approved);
    const p = await plan(root, 'kit-probe-invoices', { roles: ['user'], now: new Date('2000-01-01T00:00:00Z') });
    const sql =
      p.files.find(({ filePath }) => /^db\/migrations\/\d{14}_kit_probe_invoices\.sql$/.test(filePath))?.content ?? '';
    const out = sql.indexOf('alter table app.retention no force row level security');
    const row = sql.indexOf('insert into app.retention');
    const on = sql.indexOf('alter table app.retention force row level security');

    expect(out).toBeGreaterThan(-1);
    expect(row).toBeGreaterThan(out);
    expect(on).toBeGreaterThan(row);
    expect(on).toBeLessThan(sql.indexOf('-- migrate:down'));
  });

  // ADR 0046 point 32: permissions.ts and app.ts are no longer gate; the script writes them itself (files), the tests
  // stay gate.
  test('permissions.ts and app.ts are written; only the table test and the menu test stay a gate change', async () => {
    const root = copy(approved);
    const p = await plan(root, 'kit-probe-invoices', { roles: ['user'] });
    const content = (filePath: string) => p.files.find((file) => file.filePath === filePath);
    const after = Object.fromEntries(
      p.gates.map((change) => [
        change.filePath,
        applyIt(readFileSync(path.join(root, change.filePath), 'utf8'), change),
      ]),
    );

    expect(p.gates.map(({ filePath }) => filePath)).toStrictEqual([
      'src/shared/permissions.test.ts',
      'src/web/routes.test.tsx',
      'e2e/screens.ts',
    ]);
    expect(content('src/shared/permissions.ts')).toMatchObject({ fresh: false });
    expect(content('src/shared/permissions.ts')?.content).toContain("'kit-probe-invoices:read': { roles: ['user'] },");
    expect(content('src/shared/permissions.ts')?.content).toContain("'kit-probe-invoices:write': { roles: ['user'] },");
    expect(content('src/api/app.ts')).toMatchObject({ fresh: false });
    expect(content('src/api/app.ts')?.content).toContain("from './routes/kit-probe-invoices.ts';");
    expect(content('src/api/app.ts')?.content).toMatch(/kitProbeInvoicesDeleteRoute,?\s*\] as const;/);
    expect(after['src/shared/permissions.test.ts']).toContain("'kit-probe-invoices:read': ['user'],");
    // Only the expectation of the user gets the menu item; that of the admin (with Dashboard) stays the same.
    const menu = menuLines(after['src/web/routes.test.tsx']);
    expect(menu).toHaveLength(1);
    expectAbsent(menu.join('\n'), DASHBOARD, { recognizes: ["'Dashboard'", 'copy.nav.dashboard'] });
  });

  test('the file plan: permissions.ts and app.ts are under gewijzigd, not under gates', () => {
    const expected = filePlan(names('kit-probe-invoices'), '20000101000000');

    expect(expected.changed).toEqual(expect.arrayContaining(['src/shared/permissions.ts', 'src/api/app.ts']));
    expect(expected.gates).toStrictEqual([
      'src/shared/permissions.test.ts',
      'src/web/routes.test.tsx',
      'e2e/screens.ts',
    ]);
  });

  test('the menu test with --roles admin: only the expectation of the admin', async () => {
    const root = copy(approved);
    const p = await plan(root, 'kit-probe-invoices', { roles: ['admin'] });
    const change = p.gates.find(({ filePath }) => filePath === 'src/web/routes.test.tsx');
    if (change === undefined) throw new Error('no change of the menu test');

    const after = applyIt(readFileSync(path.join(root, change.filePath), 'utf8'), change);
    expect(menuLines(after)).toStrictEqual([expect.stringMatching(DASHBOARD)]);
  });

  test('an unchanged file: gate changes unchanged, the plan writes nothing in the directory', async () => {
    const root = copy(approved);
    const before = readFileSync(path.join(root, 'src/web/lib/nav.ts'), 'utf8');
    await plan(root, 'kit-probe-invoices', { roles: ['user', 'admin'] });

    expect(readFileSync(path.join(root, 'src/web/lib/nav.ts'), 'utf8')).toBe(before);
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

    expect(migrationVersion(root, new Date('2000-01-01T00:00:00Z'))).toBe(next);
  });
});

describe('hunk', () => {
  test.each([
    ['one line added', 'a\nb\nc\n', 'a\nb\nx\nc\n'],
    ['repeated lines', 'x\n};\ny\n};\n', 'x\n};\ny\n  z,\n};\n'],
    ['two places', 'import a;\n\nconst l = [a];\n', 'import a;\nimport b;\n\nconst l = [a, b];\n'],
    ['at the end', 'a\n', 'a\nb\n'],
  ])('%s: found exactly once and can be restored', (_, old, fresh) => {
    const change = hunk('f.ts', old, fresh);

    expect(old.split(change.search)).toHaveLength(2);
    expect(applyIt(old, change)).toBe(fresh);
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

test.each([
  { roles: ['admin'], first: 'admin' },
  { roles: ['user', 'admin'], first: 'user' },
])(
  'screen-check/AC-32: the plan adds the entry of the new screen, opened with a row by the $first',
  async ({ roles, first }) => {
    const root = copy(approved);
    cpSync('src/web/routes', path.join(root, 'src/web/routes'), { recursive: true });
    const p = await plan(root, 'kit-probe-invoices', { roles });
    for (const { filePath, content } of p.files.filter((file) => file.filePath.startsWith('src/web/routes/')))
      writeFileSync(path.join(root, filePath), content);
    await routeTree(root);
    const change = p.gates.find(({ filePath }) => filePath === 'e2e/screens.ts');
    if (change === undefined) throw new Error('no change of the table of screens');
    const before = readFileSync(path.join(root, 'e2e/screens.ts'), 'utf8');
    const after = applyIt(before, change);
    const judge = (table: string) =>
      screenTableErrors({
        routeTree: readFileSync(path.join(root, 'src/web/routeTree.gen.ts'), 'utf8'),
        routeFile: (file) => readFileSync(path.join(root, 'src/web', `${file}.tsx`), 'utf8'),
        table,
        runner: true,
      });

    // An app can have other screens that still miss their entry (kit-app-parts/AC-92); only this one may differ.
    const missing = '/kit-probe-invoices: no entry in e2e/screens.ts; add one that opens this screen with data in it';
    expect(judge(before)).toContain(missing);
    expect(judge(after)).toStrictEqual(judge(before).filter((line) => line !== missing));
    const entry = after.slice(after.indexOf("'/kit-probe-invoices':"));
    expect(entry).toContain(`signInAs(page, '${first}')`);
    expect(entry).toContain('/api/kit-probe-invoices');
    expect(entry).toContain("goto('/kit-probe-invoices')");
    expect(entry).toContain('return page.');
  },
);

test('screen-check/AC-32: an app without the table of screens gets no change and no note for it', async () => {
  const root = copy(approved);
  rmSync(path.join(root, 'e2e/screens.ts'));

  const p = await plan(root, 'kit-probe-invoices', { roles: ['user'] });

  expect(p.gates.map(({ filePath }) => filePath)).not.toContain('e2e/screens.ts');
  expect(p.byHand.join('\n')).not.toContain('screens.ts');
});

test('screen-check/AC-32: a table without signInAs gets a note to import it', async () => {
  const root = copy(approved);
  const table = path.join(root, 'e2e/screens.ts');
  writeFileSync(table, readFileSync(table, 'utf8').replaceAll('signInAs', 'openAs'));

  const p = await plan(root, 'kit-probe-invoices', { roles: ['user'] });

  expect(p.byHand).toContain(
    'e2e/screens.ts: the new entry uses signInAs; add it to the imports, from e2e/support/own-account.ts.',
  );
});

test('docs/golden-path.md names every file of the file plan (OV-3b)', () => {
  const filePath = readFileSync('docs/golden-path.md', 'utf8');
  const plan = filePlan(names('<name>'), '<timestamp>');

  expect(filePath).toContain('pnpm new:resource');
  expect([...plan.fresh, ...plan.changed, ...plan.gates].filter((file) => !filePath.includes(file))).toStrictEqual([]);
});
