import type { Method } from '../../src/core/shared/contract.ts';
import type { Role } from '../../src/shared/roles.ts';
import { APP_RESOURCES, APP_ROUTES, APP_SAMPLES } from './app/resources.ts';
import { routeLabel, sampleFor, type AppRoute, type RouteSample } from './fixtures.ts';
import { joinSuite, type SuitePart } from './join.ts';

// What only the spec knows (spec security-suite, "Wat niet generiek kan"): which route belongs to which table and who the
// owner is. Only data, no assertions; a test path, so a developer cannot put an exception in here (role gate;
// on GitHub the review of a code owner, R-REPO-02).
// One entry per route in the registry (`routes` in src/api/app.ts) and one entry per owner table; if one is missing, the
// suite is red with its name (AC-11), never silently skipped.
// This file holds the rows of the kit and joins them with the rows of the app (app/resources.ts, spec
// kit-and-app-parts). An app adds its rows there, never here.

export type Actie = 'create' | 'read' | 'list' | 'update' | 'delete';

export type RouteKlasse =
  // Always the account from the session (ctx.actor); no rows per owner.
  | { readonly scope: 'eigen-account' }
  // Only admin with MFA; no rows per owner. The reason for the classification is a review point.
  | { readonly scope: 'admin' }
  // Rows with owner_id: automatically gets the A-against-B tests (AC-9, AC-10).
  | { readonly scope: 'eigenaar'; readonly resource: string; readonly actie: Actie };

// What a step after create sees (ResourceRegel.afronden): the response of create, the same sender as the same user and the
// app for a URL that create returned. Structurally typed, so resources.ts needs no type from controles.ts.
export interface AfrondContext {
  readonly id: string;
  readonly antwoord: unknown;
  readonly zend: (aanroep: {
    readonly method: Method;
    readonly pad: string;
    readonly params: Readonly<Record<string, string>>;
    readonly invoer: Readonly<Record<string, unknown>>;
  }) => Promise<{ readonly status: number; readonly tekst: string }>;
  readonly fetch: (request: Request) => Promise<Response>;
}

export interface ResourceRegel {
  // Two actors with this allowed role; admin actors have real MFA sessions. Default user.
  readonly rol?: Role;
  // 'schema.tabel', as the catalogue gives it (public.invoices).
  readonly tabel: string;
  readonly sample: {
    // Valid fields for the create route (and, unless `rij` is there, the columns of a direct insert). If the list has `q`,
    // the first non-empty text value is the search term and A must find this row with it: put the searched field first
    // (#813).
    readonly create: Readonly<Record<string, unknown>>;
    // A second, different valid row for pagination with A and B. If the list has q, put the searched field first in both
    // samples: the first text value of create holds no % or _, that of createTweede holds both characters (security/AC-16).
    readonly createTweede: Readonly<Record<string, unknown>>;
    // A valid (unique) create input, different from create and createTweede, for the spoof check (AC-10): it adds an
    // unknown field and demands 400 VALIDATION. Mandatory as soon as there is a create route; if it is missing, the suite
    // is red.
    readonly spoof?: Readonly<Record<string, unknown>>;
    // Valid fields for the update route. Only needed with an update route (API check) or when the app role has UPDATE
    // privilege on the table (database check, unless `updateRij` is there); without an update route and without an update
    // grant it may be left out.
    readonly update?: Readonly<Record<string, unknown>>;
    // The column (with value) for the direct update trial on the database, when the field names of the API differ from
    // the column names (same pattern as `rij` next to `create`). Takes precedence over `update`.
    readonly updateRij?: Readonly<Record<string, unknown>>;
    // The columns for a direct insert, when the field names of the API differ from the column names.
    readonly rij?: Readonly<Record<string, unknown>>;
  };
  // 'GET /pad' of the list route (owner route with action list).
  readonly lijst: string;
  // Only when a row is not yet visible after create (files: only after upload and complete is it in list and download):
  // the steps the suite runs after every create, as the same user. A failing step aborts the check with its notice.
  readonly afronden?: (stap: AfrondContext) => Promise<void>;
}

// The routes of the kit: eigen-account and admin.
const KIT_ROUTES: Readonly<Record<string, RouteKlasse>> = {
  'GET /me': { scope: 'eigen-account' },
  'PATCH /me': { scope: 'eigen-account' },
  'GET /me/sessions': { scope: 'eigen-account' },
  'DELETE /me/sessions/:id': { scope: 'eigen-account' },
  'POST /me/sessions/revoke-others': { scope: 'eigen-account' },
  'POST /me/email/bevestigen': { scope: 'eigen-account' },
  'GET /me/export': { scope: 'eigen-account' },
  'GET /accounts': { scope: 'admin' },
  'POST /accounts/invite': { scope: 'admin' },
  'POST /accounts/:id/reinvite': { scope: 'admin' },
  'DELETE /accounts/:id/invitation': { scope: 'admin' },
  'POST /accounts/:id/reset-link': { scope: 'admin' },
  'POST /accounts/:id/block': { scope: 'admin' },
  'POST /accounts/:id/unblock': { scope: 'admin' },
  'POST /accounts/:id/deactivate': { scope: 'admin' },
  'POST /accounts/:id/activate': { scope: 'admin' },
  'DELETE /accounts/:id': { scope: 'admin' },
};

// The probe resource of the suite itself (public.security_probes, built from scripts/kit/templates/migratie.sql.tmpl plus
// the field label, see fixtures.ts).
const KIT_RESOURCES: Readonly<Record<string, ResourceRegel>> = {
  security_probes: {
    tabel: 'public.security_probes',
    sample: {
      create: { label: 'securitytest-a' },
      createTweede: { label: 'securitytest-b%_' },
      spoof: { label: 'securitytest-spoof' },
      update: { label: 'securitytest-changed' },
    },
    lijst: 'GET /probes',
  },
};

// A sample input that cannot be derived from the zod schema, per kit route ('METHODE /pad'). Empty as long as every kit
// route is derivable.
const KIT_SAMPLES: Readonly<Record<string, RouteSample>> = {};

const suite = joinSuite(
  { routes: KIT_ROUTES, resources: KIT_RESOURCES, samples: KIT_SAMPLES },
  { routes: APP_ROUTES, resources: APP_RESOURCES, samples: APP_SAMPLES },
);

export const routeClassificatie: SuitePart['routes'] = suite.routes;
export const resources: SuitePart['resources'] = suite.resources;

// The routes of the probe app (test/security/probe-eigenaar.ts): same shape as routeClassificatie, for AC-9 and AC-10.
export const probeRouteClassificatie: Readonly<Record<string, RouteKlasse>> = {
  'POST /probes': { scope: 'eigenaar', resource: 'security_probes', actie: 'create' },
  'GET /probes': { scope: 'eigenaar', resource: 'security_probes', actie: 'list' },
  'GET /probes/:id': { scope: 'eigenaar', resource: 'security_probes', actie: 'read' },
  'PATCH /probes/:id': { scope: 'eigenaar', resource: 'security_probes', actie: 'update' },
  'DELETE /probes/:id': { scope: 'eigenaar', resource: 'security_probes', actie: 'delete' },
};

// The real owner tables are also in the probe database (the migrations have run): the probe checks on the database see
// them and demand an entry for them (AC-11). Every probe setup therefore takes along the entries of the real resources,
// next to its own probe.
export const resourcesBuitenProbe: Readonly<Record<string, ResourceRegel>> = Object.fromEntries(
  Object.entries(resources).filter(([naam]) => naam !== 'security_probes'),
);

// The probe in generator shape (test/security/probe-eigenaar.ts, openGeneratorProbe; spec suite-volgt-contract, design 6):
// the table from the template with only `grant insert (label)`, and the routes the generator makes minus editing. No
// sample.update: there is no update route and no update grant.
const KIT_GENERATOR_RESOURCES: Readonly<Record<string, ResourceRegel>> = {
  ...Object.fromEntries(Object.entries(KIT_RESOURCES).filter(([naam]) => naam !== 'security_probes')),
  security_probes_gen: {
    tabel: 'public.security_probes_gen',
    sample: {
      create: { label: 'securitytest-gen-a' },
      createTweede: { label: 'securitytest-gen-b%_' },
      spoof: { label: 'securitytest-gen-spoof' },
    },
    lijst: 'GET /probes-gen',
  },
};

export const generatorProbeResources: SuitePart['resources'] = joinSuite(
  { routes: {}, resources: KIT_GENERATOR_RESOURCES, samples: {} },
  { routes: {}, resources: APP_RESOURCES, samples: {} },
).resources;

export const generatorProbeRouteClassificatie: Readonly<Record<string, RouteKlasse>> = {
  'POST /probes-gen': { scope: 'eigenaar', resource: 'security_probes_gen', actie: 'create' },
  'GET /probes-gen': { scope: 'eigenaar', resource: 'security_probes_gen', actie: 'list' },
  'DELETE /probes-gen/:id': { scope: 'eigenaar', resource: 'security_probes_gen', actie: 'delete' },
};

// The declared samples, per route ('METHODE /pad'). fixtures.sampleFor points to app/resources.ts for an own route. Every
// test gets its sample via sampleVoor (also routes.int.test.ts, AC-2 to AC-7), so an entry holds for the whole suite.
export const routeSamples: SuitePart['samples'] = suite.samples;

// The declared sample for the route, otherwise the derived one (sampleFor). The samples map is only for tests of this
// function.
export function sampleVoor(
  route: AppRoute,
  samples: Readonly<Record<string, RouteSample>> = routeSamples,
): RouteSample {
  const gedeclareerd = new Map(Object.entries(samples)).get(routeLabel(route));
  return gedeclareerd ?? sampleFor(route);
}
