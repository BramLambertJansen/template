// The edits of the proof app on top of what the generator wrote. `find` has to occur exactly once; `append` adds at the end.

/** @typedef {{ file: string, find: string, replace: string } | { file: string, append: string }} Edit */

const MIGRATION_SQL = `
-- The role of this app (golden path, "Adding or removing a role").
select app.register_role('auditor', true);

-- Own table with a purge period, filled by a job function.
create table public.pings (
  id uuid primary key default gen_random_uuid(),
  at timestamptz not null default now()
);
alter table public.pings enable row level security;
alter table public.pings force row level security;
grant select, insert, delete on public.pings to app_definer;
create policy pings_definer_select on public.pings for select to app_definer using (true);
create policy pings_definer_insert on public.pings for insert to app_definer with check (true);
create policy pings_definer_delete on public.pings
  for delete to app_definer using (at < (select app.retention_cutoff('public.pings')));

alter table app.retention no force row level security;
insert into app.retention values ('public.pings', 'at', interval '30 days', 'app', 'job heartbeats');
alter table app.retention force row level security;

create function app.record_ping() returns void
  language sql volatile security definer set search_path = ''
  as $$ insert into public.pings default values $$;
alter function app.record_ping() owner to app_definer;
revoke all on function app.record_ping() from public;
grant execute on function app.record_ping() to app_jobs;
`;

// The generator gives the migration a timestamp; run.mjs puts the path in.
export const MIGRATION = '<invoices migration>';

/** @type {Edit[]} */
export const edits = [
  // The fields of the resource, in the generated migration before its down line.
  {
    file: MIGRATION,
    find: '  created_at timestamptz not null default now()\n);',
    replace:
      '  created_at timestamptz not null default now(),\n  number text not null check (char_length(number) between 1 and 40)\n);',
  },
  {
    file: MIGRATION,
    find: '-- grant insert (<velden>), update (<velden>) on public.invoices to app_authenticated;',
    replace: 'grant insert (number), update (number) on public.invoices to app_authenticated;',
  },
  { file: MIGRATION, find: '\n-- migrate:down', replace: `${MIGRATION_SQL}\n-- migrate:down` },
  {
    file: 'src/shared/limits.ts',
    append: '\n// Equal to the CHECK on public.invoices.number.\nexport const INVOICE_NUMBER_MAX_LENGTH = 40;\n',
  },
  {
    file: 'db/ids.json',
    find: '"public.invoices.id": "InvoicesId"',
    replace: '"public.invoices.id": "InvoicesId",\n    "public.pings.id": null',
  },
  {
    file: 'docs/operations/privacyregister.md',
    find: '| `<app-tabel>` |',
    replace: '| `public.pings` | `at` | 30 days | app | job heartbeats |\n| `<app-tabel>` |',
  },
  // The role.
  { file: 'src/shared/roles.ts', find: 'defineRoles({})', replace: 'defineRoles({ auditor: { beheer: true } })' },
  {
    file: 'src/shared/permissions.ts',
    find: 'const kitGrants = {} as const;',
    replace: "const kitGrants = { auditor: ['design-system:read', 'me:read'] } as const;",
  },
  {
    file: 'src/shared/permissions.test.ts',
    find: 'const ownRoles: Record<string, readonly string[]> = {};',
    replace:
      "const ownRoles: Record<string, readonly string[]> = {\n  'app.use': ['auditor'],\n  'design-system:read': ['auditor'],\n  'me:read': ['auditor'],\n};",
  },
  {
    file: 'src/shared/permissions.test.ts',
    find: "const mfaRoles: readonly string[] = ['admin'];",
    replace: "const mfaRoles: readonly string[] = ['admin', 'auditor'];",
  },
  {
    file: 'test/security/app/oracle.ts',
    find: 'export const APP_ROLE_GRANTS = {} as const',
    replace:
      "export const APP_ROLE_GRANTS = {\n  'app.use': ['auditor'],\n  'design-system:read': ['auditor'],\n  'me:read': ['auditor'],\n} as const",
  },
  {
    file: 'test/security/app/oracle.ts',
    find: 'export const APP_MFA_ROLES = [] as const',
    replace: "export const APP_MFA_ROLES = ['auditor'] as const",
  },
  {
    file: 'src/api/dev/seed-accounts.ts',
    find: '} as const satisfies',
    replace: "  auditor: { email: 'controleur@template.test', name: 'Local Auditor' },\n} as const satisfies",
  },
  {
    file: 'src/web/copy/ui.ts',
    find: "admin: 'Beheerder' } as const",
    replace: "admin: 'Beheerder', auditor: 'Controleur' } as const",
  },
  // Own title and own error text.
  {
    file: 'src/web/copy/ui.ts',
    find: '...overrideTexts(designSystemTexts, {}),',
    replace: "...overrideTexts(designSystemTexts, { designSystem: { title: 'Onderdelen van de app' } }),",
  },
  {
    file: 'src/web/copy/errors.ts',
    find: '...overrideTexts(coreErrorTexts, {}),',
    replace: "...overrideTexts(coreErrorTexts, { FORBIDDEN: 'Hier mag je niet komen.' }),",
  },
  // The job.
  {
    file: 'src/api/jobs/index.ts',
    find: "import { deletionMinAgeSeconds, filesDeleteBlobsJob } from './files.ts';",
    replace:
      "import { deletionMinAgeSeconds, filesDeleteBlobsJob } from './files.ts';\nimport { pingsRecordJob } from './pings.ts';",
  },
  {
    file: 'src/api/jobs/index.ts',
    find: 'deps.files?.available === true ? [filesDeleteBlobsJob(deps.files, minAgeSeconds)] : [];',
    replace:
      'deps.files?.available === true\n    ? [pingsRecordJob, filesDeleteBlobsJob(deps.files, minAgeSeconds)]\n    : [pingsRecordJob];',
  },
  // Row files of the pgTAP kit files.
  {
    file: 'db/tests/app/functions.psql',
    append: "insert into app_catalogus (functie, klasse, reden) values ('app.record_ping()', 'job', null);\n",
  },
  { file: 'db/tests/app/purge.psql', append: "insert into app_purge (tabel) values ('public.pings');\n" },
  {
    file: 'db/tests/app/writability.psql',
    append: `insert into app_d_probe (tabel, filterkolommen) values ('public.pings', array['id']);
insert into app_d_probe_rij (tabel, rij, waarden, verwacht, reden) values
  ('public.pings', 'old', '{"id": "00000000-0000-4000-8000-000000000001"}', 'deleted', 'past the period of 30 days'),
  ('public.pings', 'new', '{"id": "00000000-0000-4000-8000-000000000002"}', 'protected', 'within the period: policy pings_definer_delete');
`,
  },
  {
    file: 'db/tests/app/writability-rows.psql',
    append: `insert into public.pings (id, at) values
  ('00000000-0000-4000-8000-000000000001', '2000-01-01T00:00:00Z'),
  ('00000000-0000-4000-8000-000000000002', '2999-01-01T00:00:00Z');
`,
  },
  // The own component in the barrel of the app.
  { file: 'src/web/ui/index.ts', append: "export { Meter } from './meter.tsx';\n" },
  // Seed tests that expect what the app replaced.
  {
    file: 'src/api/jobs/index.test.ts',
    find: "import { appJobs } from './index.ts';",
    replace: "import { appJobs } from './index.ts';\nimport { pingsRecordJob } from './pings.ts';",
  },
  {
    file: 'src/api/jobs/index.test.ts',
    find: "gives no tasks and does not throw', () => {\n    expect(FILE_LIMITS.uploadUrlTtlSeconds).toBe(300);\n    expect(appJobs({ files: undefined })).toEqual([]);",
    replace:
      "gives no tasks and does not throw', () => {\n    expect(FILE_LIMITS.uploadUrlTtlSeconds).toBe(300);\n    expect(appJobs({ files: undefined })).toEqual([pingsRecordJob]);",
  },
  {
    file: 'src/api/jobs/index.test.ts',
    find: "(sum exactly at the limit) does not throw', () => {\n    ttl.override = 600;\n\n    expect(appJobs({ files: undefined })).toEqual([]);",
    replace:
      "(sum exactly at the limit) does not throw', () => {\n    ttl.override = 600;\n\n    expect(appJobs({ files: undefined })).toEqual([pingsRecordJob]);",
  },
];

// Literal texts in seed tests that the app replaced: every occurrence goes, and there has to be at least one.
/** @type {[file: string, find: string, replace: string][]} */
export const replacedTexts = [
  ['src/web/copy/errors.test.ts', 'Je hebt geen toegang tot deze pagina.', 'Hier mag je niet komen.'],
  ['src/web/routes.test.tsx', 'Je hebt geen toegang tot deze pagina.', 'Hier mag je niet komen.'],
  ['src/web/routes.test.tsx', "level: 1, name: 'Design system'", "level: 1, name: 'Onderdelen van de app'"],
  ['e2e/accounts.spec.ts', 'Je hebt geen toegang tot deze pagina.', 'Hier mag je niet komen.'],
  ['e2e/accounts.spec.ts', "level: 1, name: 'Design system'", "level: 1, name: 'Onderdelen van de app'"],
  ['e2e/accounts.spec.ts', "toHaveText(['Home', 'Bestanden'])", "toHaveText(['Home', 'Bestanden', 'invoices'])"],
  ['e2e/shell.spec.ts', "level: 1, name: 'Design system'", "level: 1, name: 'Onderdelen van de app'"],
  ['e2e/shell.spec.ts', 'toHaveTitle(/^Design system · /)', 'toHaveTitle(/^Onderdelen van de app · /)'],
];
