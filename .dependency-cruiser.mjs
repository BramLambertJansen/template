// Layers and zones (framework §2, ADR 0040). Each rule has fixtures in test/rails/depcruise.test.ts, also for
// known workarounds (alias, re-export). Runs via the ratchet (scripts/kit/ratchet.mjs), so that an app can introduce
// a new rule without first repairing everything.
const WEB = '^src/(core/)?web/';
const API = '^src/(core/)?api/';
const SHARED = '^src/(core/)?shared/';
// The query builder of Drizzle without a driver: the main entry and pg-core (also as a fixture stub with pg-core.js).
const QUERY_BUILDER = 'node_modules/drizzle-orm/(index|pg-core/index|pg-core)\\.(d\\.)?[cm]?[jt]s$';
const DATABASE =
  '(^|node_modules/)(pg|pg-[^/]+|postgres|drizzle-orm|kysely|@prisma/[^/]+|@supabase/[^/]+|@neondatabase/[^/]+)(/|$)';

// The test modules in core (spec koppelingsvorm, spec schillen): only from tests, and the factory may use the fake
// partner.
// web/account/testing.tsx: the account module registered for a component test.
const TESTING = '^src/core/(api/(auth|db|outbound|integrations)/testing\\.ts|web/(ui|account)/testing\\.tsx)$';
const TESTING_OF = `\\.test\\.tsx?$|${TESTING}`;

/** @satisfies {import('dependency-cruiser').IConfiguration} */
const config = {
  forbidden: [
    {
      name: 'no-cycles',
      comment: 'No cyclic imports: they hide a layer that does not belong there.',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
    {
      name: 'core-not-to-app',
      comment: 'src/core never imports app code; the app passes what core needs as an argument (ADR 0040).',
      severity: 'error',
      from: { path: '^src/core/' },
      to: { path: '^src/(api|web|shared)/' },
    },
    {
      name: 'web-not-to-api',
      comment:
        'Web imports nothing from the API, not even types: the contracts are in src/shared/contracts (ADR 0040).',
      severity: 'error',
      from: { path: WEB },
      to: { path: API },
    },
    {
      name: 'api-not-to-web',
      comment: 'The API imports nothing from the frontend.',
      severity: 'error',
      from: { path: API },
      to: { path: WEB },
    },
    {
      name: 'shared-only-shared',
      comment: 'Shared code (both zones) imports nothing from web or api.',
      severity: 'error',
      from: { path: SHARED },
      to: { path: '^src/(core/)?(web|api)/' },
    },
    {
      name: 'database-only-in-core-db',
      comment:
        'Only src/core/api/db (and src/core/api/auth for Better Auth) uses a database driver or SDK; src/api and src/core/api/{account,jobs,privacy} only the query builder.',
      severity: 'error',
      from: {
        path: '^src/',
        pathNot: ['^src/core/api/(db|auth)/', '^src/api/', '^src/core/api/(account|jobs|privacy)/'],
      },
      to: { path: DATABASE },
    },
    {
      name: 'api-only-query-builder',
      comment:
        "src/api and src/core/api/{account,jobs,privacy} use only the query builder of Drizzle ('drizzle-orm', 'drizzle-orm/pg-core') with the tx from withUser or withJob; no driver or connection. A job builds its own queries next to its code, like a route (spec mail-outbox, part B); privacy runs app.delete_account in the tx of the request (spec privacy, part C).",
      severity: 'error',
      from: { path: '^src/(api|core/api/(account|jobs|privacy))/' },
      to: { path: DATABASE, pathNot: QUERY_BUILDER },
    },
    {
      name: 'db-only-via-index',
      comment:
        'Outside src/core/api/db only withUser(), withJob(), checkJobsDatabase(), purgeAppTables(), pingDatabase() and closeDatabase() from index.ts, createAuditFn() from audit.ts (writes only app.audit in the tx; no pool), tablePage() from table-page.ts (only reads with the tx it gets), readIntegrationSwitch() from integration-switch.ts (reads only the switch in the tx; spec koppelingsregister) and testing.ts in tests: no pool or driver. Also schema.ts: the generated tables, no connection.',
      severity: 'error',
      from: { pathNot: '^src/core/api/db/' },
      to: {
        path: '^src/core/api/db/',
        pathNot: '^src/core/api/db/(index|schema|testing|types|audit|integration-switch|table-page)\\.ts$',
      },
    },
    {
      name: 'outbound-client-only-in-core',
      comment:
        'The building blocks of the outbound client (outbound/create.ts, client.ts, config.ts) and of the registry client (integrations/client.ts, reading.ts) only inside src/core/api, not from the account module: the app makes a client through the registry (integrations.client), so that hosts have one source and the switch always applies (spec koppelingsregister).',
      severity: 'error',
      // The account module is not exempt: like the app it has no own outbound client.
      from: { pathNot: '^src/core/api/(?!account/)' },
      to: { path: '^src/core/api/(outbound/(create|client|config)|integrations/(client|reading))\\.ts$' },
    },
    {
      name: 'testing-only-in-tests',
      comment:
        'src/core/api/auth/testing.ts (cheap password hash, spec test-password-hashing), src/core/api/db/testing.ts (own pools, injected transactions), src/core/api/outbound/testing.ts (fake partner, R-EXC-07), src/core/api/integrations/testing.ts (contract test factory with vitest and test reading, spec koppelingsvorm) and src/core/web/ui/testing.tsx (contract test of a shell with vitest and Testing Library, spec schillen) only from test files or from each other. This rule keeps vitest and the test reading out of production code; deploy/ is outside the cruise.',
      severity: 'error',
      from: { path: '^src/', pathNot: TESTING_OF },
      to: { path: TESTING },
    },
    {
      name: 'integration-via-port',
      comment:
        'A route knows only port.ts of an integration; adapter.ts and schemas.ts stay behind the port (spec koppelingsvorm). The port comes through ctx.services.',
      severity: 'error',
      from: { path: '^src/api/routes/' },
      to: { path: '^src/api/integrations/[^/]+/(adapter|schemas)\\.ts$' },
    },
    {
      name: 'port-without-http',
      comment:
        'port.ts describes the integration in domain terms: no import from outbound or integrations in core, and not from adapter.ts or schemas.ts (otherwise the shape of the partner leaks through z.infer to the route; spec koppelingsvorm).',
      severity: 'error',
      from: { path: '^src/api/integrations/[^/]+/port\\.ts$' },
      to: { path: '^(src/core/api/(outbound|integrations)/|src/api/integrations/[^/]+/(adapter|schemas)\\.ts$)' },
    },
    {
      name: 'not-resolvable',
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
