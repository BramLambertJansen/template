// Layers and zones of the app (`pnpm check:layers`): every violation fails, there is no baseline.
// Starter overlay of .dependency-cruiser.mjs, derived by scripts/kit/starter-overlays.mjs.
const WEB = '^src/(core/)?web/';
const API = '^src/(core/)?api/';
const SHARED = '^src/(core/)?shared/';
// The query builder of Drizzle without a driver: the main entry and pg-core (also as a fixture stub with pg-core.js).
const QUERY_BUILDER = 'node_modules/drizzle-orm/(index|pg-core/index|pg-core)\\.(d\\.)?[cm]?[jt]s$';
const DATABASE =
  '(^|node_modules/)(pg|pg-[^/]+|postgres|drizzle-orm|kysely|@prisma/[^/]+|@supabase/[^/]+|@neondatabase/[^/]+)(/|$)';

/** @satisfies {import('dependency-cruiser').IConfiguration} */
const config = {
  forbidden: [
    {
      name: 'geen-cycles',
      comment: 'No cyclic imports: they hide a layer that does not belong there.',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
    {
      name: 'core-niet-naar-app',
      comment: 'src/core never imports app code; the app passes what core needs as an argument.',
      severity: 'error',
      from: { path: '^src/core/' },
      to: { path: '^src/(api|web|shared)/' },
    },
    {
      name: 'web-niet-naar-api',
      comment: 'Web imports nothing from the API, not even types: the contracts are in src/shared/contracts.',
      severity: 'error',
      from: { path: WEB },
      to: { path: API },
    },
    {
      name: 'api-niet-naar-web',
      comment: 'The API imports nothing from the frontend.',
      severity: 'error',
      from: { path: API },
      to: { path: WEB },
    },
    {
      name: 'shared-alleen-shared',
      comment: 'Shared code (both zones) imports nothing from web or api.',
      severity: 'error',
      from: { path: SHARED },
      to: { path: '^src/(core/)?(web|api)/' },
    },
    {
      name: 'database-alleen-in-core-db',
      comment:
        'Only src/core/api/db (and src/core/api/auth for Better Auth) uses a database driver or SDK; src/api, src/core/api/jobs and src/core/api/privacy only the query builder.',
      severity: 'error',
      from: { path: '^src/', pathNot: ['^src/core/api/(db|auth)/', '^src/api/', '^src/core/api/(jobs|privacy)/'] },
      to: { path: DATABASE },
    },
    {
      name: 'api-alleen-querybouwer',
      comment:
        "src/api, src/core/api/jobs and src/core/api/privacy use only the query builder of Drizzle ('drizzle-orm', 'drizzle-orm/pg-core') with the tx from withUser or withJob; no driver or connection.",
      severity: 'error',
      from: { path: '^src/(api|core/api/(jobs|privacy))/' },
      to: { path: DATABASE, pathNot: QUERY_BUILDER },
    },
    {
      name: 'db-alleen-via-index',
      comment:
        'Outside src/core/api/db only withUser(), withJob(), checkJobsDatabase(), purgeAppTables(), pingDatabase() and closeDatabase() from index.ts, createAuditFn() from audit.ts (writes only app.audit in the tx; no pool), readIntegrationSwitch() from integration-switch.ts (reads only the switch in the tx) and testing.ts in tests: no pool or driver.',
      severity: 'error',
      from: { pathNot: '^src/core/api/db/' },
      to: {
        path: '^src/core/api/db/',
        pathNot: '^src/core/api/db/(index|testing|types|audit|integration-switch)\\.ts$',
      },
    },
    {
      name: 'niet-oplosbaar',
      comment: 'Every import must be resolvable; otherwise no layer rule sees it.',
      severity: 'error',
      from: { path: '^src/' },
      to: { couldNotResolve: true },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    tsPreCompilationDeps: true,
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['types', 'import', 'node', 'default'],
      extensions: ['.ts', '.tsx', '.js', '.mjs'],
    },
  },
};

export default config;
