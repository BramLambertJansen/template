// The fixed list of the tables and views of the kit (`schema.table`), in alphabetical order, the same in every app.
// The schema generator splits on it (scripts/db/schema-source.mjs); it also serves as the list of names an app may not reuse.
//   core: core uses it; generated into src/core/api/db/schema.ts.
//   seed: a table of the files feature, which belongs to the app; generated into src/api/db/schema.ts.

/** @type {Readonly<Record<string, 'core' | 'seed'>>} */
export const KIT_TABLES = Object.freeze({
  'app.accounts': 'core',
  'app.audit_log': 'core',
  'app.file_deletions': 'seed',
  'app.integration_switches': 'core',
  'app.mail_outbox': 'core',
  'app.one_time_use': 'core',
  'app.rate_limits': 'core',
  'app.retention': 'core',
  'app.roles': 'core',
  'public.files': 'seed',
  'public.user_roles': 'core',
});
