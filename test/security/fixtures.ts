import { readFileSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import type pg from 'pg';
import { z } from 'zod';
import { routes } from '../../src/api/app.ts';
import { defineRoute } from '../../src/api/kit.ts';
import type { AppServices } from '../../src/api/services.ts';
import { beginTestDb, createPool, type TestDb, type TestUser } from '../../src/core/api/db/testing.ts';
import { createApp, type App } from '../../src/core/api/http/create-app.ts';
import { createFileService } from '../../src/core/api/storage/index.ts';
import type { BaseRole, Roles } from '../../src/core/shared/roles.ts';
import { roles } from '../../src/shared/roles.ts';
import { rateLimitCategory, type Method } from '../../src/core/shared/contract.ts';
import { MAX_BODY_BYTES, SESSION_ABSOLUTE_SECONDS, type RateLimitCategory } from '../../src/core/shared/limits.ts';
import { defineContract } from '../../src/shared/contracts/kit.ts';
import { errors } from '../../src/shared/errors.ts';
import { RATE_LIMITS } from '../../src/shared/limits.ts';
import { permissions } from '../../src/shared/permissions.ts';
import { APP_ORIGIN, Browser, inviteAndSend, latestMailTo, required, tokenFrom, uniqueEmail } from '../auth/harness.ts';
import { createAccountTestApp, PASSWORD } from '../api/account-harness.ts';
import { createLocalFiles, type LocalFiles } from '../support/files.ts';
import { APP_MFA_ROLES, APP_ORACLE, APP_ROLE_GRANTS } from './app/oracle.ts';
import { joinOracle } from './join.ts';

// Fixtures of the generic security suite (spec security-suite): actors, the permission oracle, sample input from the
// zod schema and the probe resource with its probe app. Test code only; everything runs against the real stack
// (`pnpm test:db`).

export type AppRoute = (typeof routes)[number];

export const routeLabel = (route: AppRoute): string => `${route.contract.method} ${route.contract.path}`;

// ---------------------------------------------------------------------------------------------------------------------
// The permission oracle: per permission the allowed roles, literally from the specs (accountbeheer, eigen-account,
// design-system) and framework §6. Deliberately handwritten and NOT derived from check(): otherwise the suite tests the
// implementation against itself. src/shared/permissions.test.ts has its own, local table; those two expectations are
// independent. Here the rows of the kit; the app writes its own in app/oracle.ts (spec kit-and-app-parts).
// ---------------------------------------------------------------------------------------------------------------------
const KIT_ORACLE = {
  'app.use': ['user', 'admin'],
  'me:read': ['user', 'admin'],
  'me:update': ['user', 'admin'],
  'accounts:read': ['admin'],
  'accounts:invite': ['admin'],
  'accounts:manage': ['admin'],
  'design-system:read': ['admin'],
} as const satisfies Readonly<Record<string, readonly BaseRole[]>>;

// The admin roles that require MFA, by hand (owner decision OV-7): NOT derived from roles.isBeheer, otherwise the suite
// tests the implementation against itself. beheerVerschil() keeps the joined list equal to the counts-as-admin flag of
// the registry.
const KIT_MFA_ROLES = ['admin'] as const satisfies readonly BaseRole[];

const joined = joinOracle(roles, {
  kit: { oracle: KIT_ORACLE, mfaRoles: KIT_MFA_ROLES },
  app: { oracle: APP_ORACLE, roleGrants: APP_ROLE_GRANTS, mfaRoles: APP_MFA_ROLES },
});

export const PERMISSIE_ORACLE: Readonly<Record<string, readonly string[]>> = joined.oracle;
export const MFA_ROLLEN: readonly string[] = joined.mfaRollen;

// A kind from actorSoorten(bron): 'geenSessie', 'zonderRol', a role name, or '<rol>Mfa'/'<rol>ZonderMfa' for a role from
// MFA_ROLLEN. A string, because the registry is broadly typed (spec suite-volgt-contract, design 7).
export type ActorSoort = string;

// Where the suite reads its expectation from: the role registry, the oracle and the MFA roles. Unit tests pass a fake source.
export interface Bron {
  readonly register: Roles;
  readonly oracle: Readonly<Record<string, readonly string[]>>;
  readonly mfaRollen: readonly string[];
}

const STANDAARD_BRON: Bron = { register: roles, oracle: PERMISSIE_ORACLE, mfaRollen: MFA_ROLLEN };

export interface SoortRegel {
  readonly soort: ActorSoort;
  readonly rol: string | null;
  readonly mfa: boolean;
}

// The actor kinds in fixed order: geenSessie, zonderRol, then per role from register.names one kind, or for a role from
// mfaRollen '<rol>Mfa' and '<rol>ZonderMfa'. A role name has no capital letter, so no kind name clashes with a role.
export function actorSoorten(bron: Bron = STANDAARD_BRON): SoortRegel[] {
  const perRol = bron.register.names.flatMap((rol): SoortRegel[] =>
    bron.mfaRollen.includes(rol)
      ? [
          { soort: `${rol}Mfa`, rol, mfa: true },
          { soort: `${rol}ZonderMfa`, rol, mfa: false },
        ]
      : [{ soort: rol, rol, mfa: false }],
  );
  return [{ soort: 'geenSessie', rol: null, mfa: false }, { soort: 'zonderRol', rol: null, mfa: false }, ...perRol];
}

function soortRegel(soort: ActorSoort, bron: Bron): SoortRegel {
  const regel = actorSoorten(bron).find((kandidaat) => kandidaat.soort === soort);
  if (regel === undefined) {
    throw new Error(`unknown actor kind '${soort}' (not in actorSoorten of the role registry)`);
  }
  return regel;
}

function oracleRollen(permissie: string, bron: Bron): readonly string[] {
  const rollen = new Map(Object.entries(bron.oracle)).get(permissie);
  if (rollen === undefined)
    throw new Error(`permission '${permissie}' is not in APP_ORACLE (test/security/app/oracle.ts)`);
  return rollen;
}

export type Uitkomst =
  | { readonly toegestaan: true }
  | {
      readonly toegestaan: false;
      readonly status: 401 | 403;
      readonly code: 'UNAUTHENTICATED' | 'FORBIDDEN' | 'MFA_REQUIRED';
    };

// What a route with this permission must do for this actor, without calling check(); follows the order of can():
// FORBIDDEN goes before MFA_REQUIRED.
export function verwachteUitkomst(soort: ActorSoort, permissie: string, bron: Bron = STANDAARD_BRON): Uitkomst {
  const rollen = oracleRollen(permissie, bron);
  const { rol, mfa } = soortRegel(soort, bron);
  if (soort === 'geenSessie') return { toegestaan: false, status: 401, code: 'UNAUTHENTICATED' };
  if (rol === null || !rollen.includes(rol)) return { toegestaan: false, status: 403, code: 'FORBIDDEN' };
  if (bron.mfaRollen.includes(rol) && !mfa) return { toegestaan: false, status: 403, code: 'MFA_REQUIRED' };
  return { toegestaan: true };
}

// The roles from mfaRollen that the oracle names for this permission, in the order of register.names.
export function beheerrollenMet(permissie: string, bron: Bron = STANDAARD_BRON): string[] {
  const rollen = oracleRollen(permissie, bron);
  return bron.register.names.filter((rol) => rollen.includes(rol) && bron.mfaRollen.includes(rol));
}

interface MinimaleRoute {
  readonly contract: { readonly method: string; readonly path: string; readonly permission: string };
}

export interface Geval<R> {
  readonly soort: ActorSoort;
  readonly route: R;
}

// security/AC-4: every pair (soort, route) for which the oracle prescribes 403 FORBIDDEN; geenSessie belongs to AC-2.
export function ac4Gevallen<R extends MinimaleRoute>(routes: readonly R[], bron: Bron = STANDAARD_BRON): Geval<R>[] {
  const soorten = actorSoorten(bron).filter(({ soort }) => soort !== 'geenSessie');
  return routes.flatMap((route) =>
    soorten.flatMap(({ soort }) => {
      const uitkomst = verwachteUitkomst(soort, route.contract.permission, bron);
      return !uitkomst.toegestaan && uitkomst.code === 'FORBIDDEN' ? [{ soort, route }] : [];
    }),
  );
}

// security/AC-5: per route and per admin role of the permission '<rol>ZonderMfa' (403 MFA_REQUIRED) and, on a GET,
// '<rol>Mfa' for the MFA pass-through (mfaDoorgangProbleem).
export function ac5Gevallen<R extends MinimaleRoute>(routes: readonly R[], bron: Bron = STANDAARD_BRON): Geval<R>[] {
  return routes.flatMap((route) =>
    beheerrollenMet(route.contract.permission, bron).flatMap((rol) => [
      { soort: `${rol}ZonderMfa`, route },
      ...(route.contract.method === 'GET' ? [{ soort: `${rol}Mfa`, route }] : []),
    ]),
  );
}

// The roles from the registry that are not in oracle['app.use']: core gives app.use to every role.
export function appUseVerschil(bron: Bron = STANDAARD_BRON): string[] {
  const rollen = new Map(Object.entries(bron.oracle)).get('app.use') ?? [];
  return bron.register.names.filter((rol) => !rollen.includes(rol));
}

// The roles where the counts-as-admin flag of the registry and mfaRollen differ, in the order of register.names.
export function beheerVerschil(bron: Bron = STANDAARD_BRON): string[] {
  return bron.register.names.filter((rol) => bron.register.isBeheer(rol) !== bron.mfaRollen.includes(rol));
}

// Red when a new permission is not in the oracle (or the other way round): no permission falls outside it.
export function oracleSleutelsVerschil(): { readonly alleenInOracle: string[]; readonly alleenInTabel: string[] } {
  const inOracle = Object.keys(PERMISSIE_ORACLE);
  const inTabel: string[] = [...permissions.names];
  return {
    alleenInOracle: inOracle.filter((naam) => !inTabel.includes(naam)),
    alleenInTabel: inTabel.filter((naam) => !inOracle.includes(naam)),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Sample input and invalid variants, derived from the zod schema of the contract (zod v4 introspection).
// ---------------------------------------------------------------------------------------------------------------------
const SAMPLE_BOODSCHAP = 'add a sample to test/security/app/resources.ts';
export const SAMPLE_EMAIL_PREFIX = 'securitytest-sample';
// Fixed uuid (version 4, RFC variant) that z.uuid() accepts; deterministic, so repeatable tests.
const SAMPLE_UUID = '6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b';

export interface RouteSample {
  // Values for the path parameters (`:id`).
  readonly params: Readonly<Record<string, string>>;
  // Other fields: body (POST, PUT, PATCH) or query string (GET, DELETE).
  readonly invoer: Readonly<Record<string, unknown>>;
}

export const heeftBody = (method: Method): boolean => method !== 'GET' && method !== 'DELETE';

function padSleutels(path: string): string[] {
  return [...path.matchAll(/:([A-Za-z0-9_]+)/g)].flatMap((match) => (match[1] === undefined ? [] : [match[1]]));
}

// From optional/nullable/default/pipe the actual schema layer under the wrappers.
function kern(field: z.core.$ZodType): z.core.$ZodType {
  if (field instanceof z.ZodOptional || field instanceof z.ZodNullable || field instanceof z.ZodDefault) {
    return kern(field.unwrap());
  }
  if (field instanceof z.ZodPipe) return kern(field.def.in);
  return field;
}

const isZodType = (waarde: unknown): waarde is z.core.$ZodType =>
  typeof waarde === 'object' && waarde !== null && '_zod' in waarde;

// The fields of the input schema of the route (zod object, strict).
function veldenVan(route: AppRoute): [string, z.core.$ZodType][] {
  const velden: [string, z.core.$ZodType][] = [];
  for (const [naam, veld] of Object.entries(z.record(z.string(), z.unknown()).parse(route.contract.input.shape))) {
    if (!isZodType(veld)) throw new Error(`${routeLabel(route)}: field '${naam}' is not a zod schema`);
    velden.push([naam, veld]);
  }
  return velden;
}

const isOptioneel = (field: z.core.$ZodType): boolean => z.safeParse(field, undefined).success;

function getal(field: object, naam: string): number | undefined {
  const waarde: unknown = naam in field ? Reflect.get(field, naam) : undefined;
  return typeof waarde === 'number' ? waarde : undefined;
}

function sampleString(field: z.core.$ZodType): string {
  const format: unknown = 'format' in field ? field.format : undefined;
  if (format === 'email') return `${SAMPLE_EMAIL_PREFIX}@template.test`;
  if (format === 'uuid') return SAMPLE_UUID;
  if (typeof format === 'string') throw new Error(`${SAMPLE_BOODSCHAP} (string format '${format}')`);
  const min = getal(field, 'minLength') ?? 1;
  const max = getal(field, 'maxLength') ?? 50;
  return 'securitytestdata'.padEnd(min, 'x').slice(0, Math.max(min, Math.min(max, 16)));
}

function sampleWaarde(naam: string, veld: z.core.$ZodType): unknown {
  const field = kern(veld);
  const type = field._zod.def.type;
  if (type === 'string') return sampleString(field);
  if (type === 'number') {
    return Math.min(getal(field, 'minValue') ?? 1, getal(field, 'maxValue') ?? Number.MAX_SAFE_INTEGER);
  }
  if (type === 'boolean') return true;
  if (field instanceof z.ZodEnum) return field.options[0];
  if (field instanceof z.ZodLiteral) return field.value;
  throw new Error(`${SAMPLE_BOODSCHAP} (field '${naam}', type '${type}')`);
}

// Valid sample input: only the mandatory fields; optional fields and fields with a default value are left out.
export function sampleFor(route: AppRoute): RouteSample {
  const params: Record<string, string> = {};
  const invoer: Record<string, unknown> = {};
  const inPad = padSleutels(route.contract.path);
  for (const [naam, veld] of veldenVan(route)) {
    if (isOptioneel(veld)) continue;
    const waarde = sampleWaarde(naam, veld);
    if (inPad.includes(naam)) params[naam] = String(waarde);
    else invoer[naam] = waarde;
  }
  for (const naam of inPad) {
    if (!(naam in params)) throw new Error(`${SAMPLE_BOODSCHAP} (path parameter '${naam}' is not in the schema)`);
  }
  return { params, invoer };
}

// Fields that are not in the path: only those can be missing or get a wrong type.
function invoerVelden(route: AppRoute): [string, z.core.$ZodType][] {
  const inPad = padSleutels(route.contract.path);
  return veldenVan(route).filter(([naam]) => !inPad.includes(naam));
}

export function verplichteVelden(route: AppRoute): string[] {
  return invoerVelden(route)
    .filter(([, veld]) => !isOptioneel(veld))
    .map(([naam]) => naam);
}

// A value that is never valid for the field. In a query string everything is text: a string cannot have a wrong type
// there (no value), the other types get nonsense.
function onjuisteWaarde(naam: string, veld: z.core.$ZodType, method: Method): { readonly waarde: unknown } | null {
  const type = kern(veld)._zod.def.type;
  if (!['string', 'number', 'boolean', 'enum', 'literal'].includes(type)) {
    throw new Error(`${SAMPLE_BOODSCHAP} (field '${naam}', type '${type}')`);
  }
  if (heeftBody(method)) return { waarde: { onjuist: true } };
  return type === 'string' ? null : { waarde: 'invalid-§' };
}

export function onjuisteVelden(route: AppRoute): { readonly veld: string; readonly waarde: unknown }[] {
  return invoerVelden(route).flatMap(([naam, veld]) => {
    const onjuist = onjuisteWaarde(naam, veld, route.contract.method);
    return onjuist === null ? [] : [{ veld: naam, waarde: onjuist.waarde }];
  });
}

export const metVeld = (sample: RouteSample, veld: string, waarde: unknown): RouteSample => ({
  ...sample,
  invoer: { ...sample.invoer, [veld]: waarde },
});

export const zonderVeld = (sample: RouteSample, veld: string): RouteSample => ({
  ...sample,
  invoer: Object.fromEntries(Object.entries(sample.invoer).filter(([naam]) => naam !== veld)),
});

// A body above MAX_BODY_BYTES (limit from core/limits, never an own number).
export const teGroteBody = (): string => JSON.stringify({ vulling: 'x'.repeat(MAX_BODY_BYTES) });

// ---------------------------------------------------------------------------------------------------------------------
// Responses and the error shape (AC-7).
// ---------------------------------------------------------------------------------------------------------------------
export interface Antwoord {
  readonly status: number;
  readonly tekst: string;
  readonly json: unknown;
  readonly requestId: string | null;
}

export async function leesAntwoord(response: Response): Promise<Antwoord> {
  const tekst = await response.text();
  let json: unknown;
  try {
    json = JSON.parse(tekst);
  } catch {
    json = undefined;
  }
  return { status: response.status, tekst, json, requestId: response.headers.get('x-request-id') };
}

// What an error response to the outside may not contain: stack trace, SQL, table or constraint names (framework §6).
const LEK =
  /\bat\s+\S+\s+\(|\bstack\b|\bselect\b|\binsert\b|\bupdate\b|\bdelete\b|\bconstraint\b|security_probes|\bpg_|\.ts\b|node_modules|duplicate key|violates|division by zero/i;

const foutBody = z.object({ code: z.string(), requestId: z.string() }).strict();

// Empty = in order: exactly { code, requestId }, requestId equal to X-Request-Id, public code, no leak.
export function foutvormProblemen(antwoord: Antwoord): string[] {
  const problemen: string[] = [];
  const body = foutBody.safeParse(antwoord.json);
  if (!body.success) return [`body is not exactly { code, requestId }: ${antwoord.tekst.slice(0, 200)}`];
  if (body.data.requestId === '' || body.data.requestId !== antwoord.requestId) {
    problemen.push(`requestId '${body.data.requestId}' is not equal to X-Request-Id '${String(antwoord.requestId)}'`);
  }
  if (!errors.is(body.data.code)) problemen.push(`code '${body.data.code}' is not a public code`);
  if (LEK.test(antwoord.tekst)) problemen.push(`the response leaks internal details: ${antwoord.tekst.slice(0, 200)}`);
  return problemen;
}

const codeBody = z.object({ code: z.string() });

// The verdict on the response of adminMfa to an admin GET (spec suite-volgt-contract, design 5; security/AC-5): an
// allowlist. Good is only 200, or 404 with code NOT_FOUND (an unknown sample id: the handler was reached, so the MFA check
// was passed). Every other response does not prove that, also 400 VALIDATION and 429 RATE_LIMITED (those come before the
// MFA check).
export function mfaDoorgangProbleem(antwoord: Antwoord): string | undefined {
  const gelezen = codeBody.safeParse(antwoord.json);
  const code = gelezen.success ? gelezen.data.code : undefined;
  if (antwoord.status === 200) return undefined;
  if (antwoord.status === 404 && code === 'NOT_FOUND') return undefined;
  return `adminMfa got ${String(antwoord.status)} ${code ?? '(no code)'}; only 200 or 404 NOT_FOUND is good (otherwise it is not proven that the MFA check was passed)`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Actors and requests against the real route registry (real Better Auth sessions, real database, Mailpit).
// ---------------------------------------------------------------------------------------------------------------------
export interface Actor {
  readonly soort: ActorSoort;
  readonly userId: string;
  readonly email: string;
  readonly browser: Browser;
  // Number of requests per rate limit category; a refused request counts too (spec rate-limit).
  readonly hits: Map<RateLimitCategory, number>;
}

export interface Verzoek {
  readonly sample: RouteSample;
  // A raw body instead of JSON of `sample.invoer` (broken JSON, array body, too large).
  readonly ruw?: string;
}

function padMet(route: AppRoute, sample: RouteSample): string {
  const pad = route.contract.path.replace(/:([A-Za-z0-9_]+)/g, (_, naam: string) =>
    encodeURIComponent(sample.params[naam] ?? ''),
  );
  const query = heeftBody(route.contract.method)
    ? ''
    : `?${new URLSearchParams(Object.entries(sample.invoer).map(([naam, waarde]) => [naam, String(waarde)])).toString()}`;
  return `/api${pad}${query === '?' ? '' : query}`;
}

function bodyVan(route: AppRoute, verzoek: Verzoek): string | undefined {
  if (verzoek.ruw !== undefined) return verzoek.ruw;
  return heeftBody(route.contract.method) ? JSON.stringify(verzoek.sample.invoer) : undefined;
}

// The source decides which kinds and roles exist; the API itself (createAccountTestApp) always uses the real registry.
// The suite runs with the local file adapter connected (spec bestandsopslag, "Also affects"): otherwise the file routes
// give STORAGE_UNAVAILABLE and AC-5 (the handler of every GET of an admin role is reached) proves nothing.
export function createSecurityFixtures(
  bron: Bron = STANDAARD_BRON,
  bestanden: LocalFiles = createLocalFiles(APP_ORIGIN),
) {
  const h = createAccountTestApp({ files: bestanden.config });
  const pools = new Map<ActorSoort, Actor[]>();
  const alleIds = new Set<string>();

  function nieuweActor(soort: ActorSoort, account: { userId: string; email: string; browser: Browser }): Actor {
    alleIds.add(account.userId);
    return { soort, ...account, hits: new Map() };
  }

  async function zonderRolAccount() {
    const email = uniqueEmail('security-no-role');
    const { userId } = await inviteAndSend(h.auth, { name: 'No Role', email });
    const token = tokenFrom((await latestMailTo(email)).text);
    await new Browser(h.app).post('/api/auth/reset-password', { token, newPassword: PASSWORD });
    return { email, userId, browser: await h.signIn(email) };
  }

  // Role and session strength come from actorSoorten(bron); zonderRol has no role, '<rol>Mfa' enrols TOTP.
  async function maak(soort: ActorSoort): Promise<Actor> {
    const { rol, mfa } = soortRegel(soort, bron);
    if (rol === null) return nieuweActor(soort, await zonderRolAccount());
    const account = await h.account(rol);
    if (mfa) await h.enableTotp(account.browser);
    return nieuweActor(soort, account);
  }

  // An actor of this kind with room under the rate limit of the category; otherwise a fresh one (spec: count budget).
  async function actor(soort: ActorSoort, categorie: RateLimitCategory): Promise<Actor> {
    soortRegel(soort, bron);
    if (soort === 'geenSessie') {
      return { soort, userId: '', email: '', browser: new Browser(h.app), hits: new Map() };
    }
    const lijst = pools.get(soort) ?? [];
    const gevonden = lijst.find((kandidaat) => (kandidaat.hits.get(categorie) ?? 0) < RATE_LIMITS[categorie]);
    if (gevonden !== undefined) return gevonden;
    const vers = await maak(soort);
    pools.set(soort, [...lijst, vers]);
    return vers;
  }

  async function stuurMetBrowser(browser: Browser, route: AppRoute, verzoek: Verzoek): Promise<Antwoord> {
    const headers = new Headers({
      'content-type': 'application/json',
      'sec-fetch-site': 'same-origin',
      origin: APP_ORIGIN,
    });
    headers.set(required('CLIENT_IP_HEADER'), browser.ip);
    if (browser.cookies.size > 0) {
      headers.set('cookie', [...browser.cookies].map(([naam, waarde]) => `${naam}=${waarde}`).join('; '));
    }
    const body = bodyVan(route, verzoek);
    const init = { method: route.contract.method, headers, ...(body === undefined ? {} : { body }) };
    const response = await h.app.fetch(new Request(`${APP_ORIGIN}${padMet(route, verzoek.sample)}`, init));
    return leesAntwoord(response);
  }

  async function stuurAls(soort: ActorSoort, route: AppRoute, verzoek: Verzoek): Promise<Antwoord> {
    const categorie = rateLimitCategory(route.contract);
    const wie = await actor(soort, categorie);
    wie.hits.set(categorie, (wie.hits.get(categorie) ?? 0) + 1);
    return stuurMetBrowser(wie.browser, route, verzoek);
  }

  // Idle expiry: Better Auth enforces the idle term via expiresAt. ageSession() only shifts createdAt/updatedAt
  // (absolute), so this is the separate helper (spec: fixtures, the harness stays unchanged).
  async function expireSession(token: string): Promise<void> {
    await h.authDb.query(`update session set "expiresAt" = now() - interval '1 minute' where token = $1`, [token]);
  }

  let verlopenAccount: Promise<Actor> | undefined;
  // The account whose extra sessions expire; its first session stays valid (proof that nothing was revoked).
  function verlopenBron(): Promise<Actor> {
    verlopenAccount ??= h.account('user').then((account) => nieuweActor('user', account));
    return verlopenAccount;
  }

  // A fresh session of the source account, expired absolutely (> 7 days) or idle (expiresAt passed).
  async function verlopenBrowser(variant: 'absoluut' | 'idle'): Promise<Browser> {
    const { email, userId } = await verlopenBron();
    const browser = await h.signIn(email);
    const token = (await h.sessionsOf(userId)).at(-1)?.token;
    if (token === undefined) throw new Error('expired session: no session found after signing in');
    if (variant === 'absoluut') await h.ageSession(token, SESSION_ABSOLUTE_SECONDS + 3600);
    else await expireSession(token);
    return browser;
  }

  const benoemd = new Map<string, Promise<Actor>>();
  // A and B stay the same two accounts per role; a role from mfaRollen gets MFA ('<rol>Mfa'), another role the kind with
  // the role name. A role outside the registry of the source is an error, not a silent user account.
  function eerste(naam: 'A' | 'B', rol: string): Promise<Actor> {
    if (!bron.register.names.includes(rol)) {
      return Promise.reject(
        new Error(`role '${rol}' is not in the role registry (${naam} in test/security/fixtures.ts)`),
      );
    }
    const sleutel = `${naam}:${rol}`;
    const bestaand = benoemd.get(sleutel);
    if (bestaand !== undefined) return bestaand;
    const soort = bron.mfaRollen.includes(rol) ? `${rol}Mfa` : rol;
    const nieuw = naam === 'A' ? actor(soort, 'lezen') : maak(soort);
    benoemd.set(sleutel, nieuw);
    return nieuw;
  }

  // State that a handler would change and that the suite can see: name, block and sessions of the fixtures, and whether an
  // account was created for the sample email address (invite). Equal before and after = the handler did not run.
  async function bijwerkingen(ids: readonly string[] = [...alleIds]) {
    const gebruikers = await h.authDb.query(
      'select id, name, email, blocked_at from "user" where id = any($1) order by id',
      [ids],
    );
    const sessies = await h.authDb.query(
      'select "userId", count(*)::int as aantal from session where "userId" = any($1) group by "userId" order by "userId"',
      [ids],
    );
    const voorbeelden = await h.authDb.query('select count(*)::int as aantal from "user" where email like $1', [
      `${SAMPLE_EMAIL_PREFIX}%`,
    ]);
    return { ids, gebruikers: gebruikers.rows, sessies: sessies.rows, voorbeelden: voorbeelden.rows };
  }

  return {
    ...h,
    // The storage of the file adapter: dir, clock and switches (test/support/files.ts).
    files: bestanden,
    close: async () => {
      await h.close();
      await bestanden.cleanup();
    },
    actor,
    stuurAls,
    stuurMetBrowser,
    expireSession,
    verlopenBron,
    verlopenBrowser,
    bijwerkingen,
    A: (rol: string = 'user') => eerste('A', rol),
    B: (rol: string = 'user') => eerste('B', rol),
  };
}

export type SecurityFixtures = ReturnType<typeof createSecurityFixtures>;

// ---------------------------------------------------------------------------------------------------------------------
// The probe resource and the probe app (spec: "Data changes (with grants)"). The table exists only inside a transaction
// that is rolled back; the probe app uses the test gateway of asUser(...).auth, because Better Auth does not see the
// table.
// ---------------------------------------------------------------------------------------------------------------------
const PROBE_TABEL = 'security_probes';

// The statements of the generator template (scripts/kit/templates/migratie.sql.tmpl) for this table, without comments.
export function sjabloonStatements(tabel: string): string[] {
  const sjabloon = readFileSync(new URL('../../scripts/kit/templates/migratie.sql.tmpl', import.meta.url), 'utf8');
  return sjabloon
    .replaceAll('__tabel__', tabel)
    .replaceAll('__naam__', tabel.replaceAll('_', '-'))
    .split('\n')
    .filter((regel) => !regel.trimStart().startsWith('--'))
    .join('\n')
    .split(';')
    .map((statement) => statement.trim())
    .filter((statement) => statement !== '');
}

// The generator template, so a template change visibly turns red, plus the one field from a follow-up migration.
function probeStatements(): string[] {
  return [
    ...sjabloonStatements(PROBE_TABEL),
    `alter table public.${PROBE_TABEL} add column label text not null`,
    `create unique index ${PROBE_TABEL}_owner_label_key on public.${PROBE_TABEL} (owner_id, label)`,
    `grant insert (label), update (label) on public.${PROBE_TABEL} to app_authenticated`,
  ];
}

const leeg = z.object({}).strict();
const nergens = z.null();

// Every route fails with a database error or an unexpected exception; the handler never reaches a response.
const probeDubbel = defineRoute(
  defineContract({ method: 'POST', path: '/probes/duplicate', input: leeg, output: nergens, permission: 'app.use' }),
  async ({ tx }) => {
    await tx.execute(sql`insert into public.security_probes (label) values ('duplicate')`);
    await tx.execute(sql`insert into public.security_probes (label) values ('duplicate')`);
    return null;
  },
);
const probeOnbekendDoel = defineRoute(
  defineContract({
    method: 'POST',
    path: '/probes/unknown-target',
    input: leeg,
    output: nergens,
    permission: 'accounts:manage',
  }),
  async ({ tx }) => {
    await tx.execute(sql`select app.assign_role('securitytest-does-not-exist', 'user')`);
    return null;
  },
);
const probeVerboden = defineRoute(
  defineContract({ method: 'POST', path: '/probes/forbidden', input: leeg, output: nergens, permission: 'app.use' }),
  async ({ tx, actor }) => {
    await tx.execute(sql`select app.assign_role(${actor.userId}, 'admin')`);
    return null;
  },
);
const probeDeelDoorNul = defineRoute(
  defineContract({
    method: 'GET',
    path: '/probes/divide-by-zero',
    input: leeg,
    output: nergens,
    permission: 'app.use',
  }),
  async ({ tx }) => {
    await tx.execute(sql`select 1 / 0`);
    return null;
  },
);
const probeUitzondering = defineRoute(
  defineContract({ method: 'GET', path: '/probes/exception', input: leeg, output: nergens, permission: 'app.use' }),
  () => {
    throw new Error('select * from public.security_probes violates constraint security_probes_owner_label_key');
  },
);

export const PROBE_ROUTES = [
  probeDubbel,
  probeOnbekendDoel,
  probeVerboden,
  probeDeelDoorNul,
  probeUitzondering,
] as const;

const notUsed = () => Promise.reject(new Error('not used in the probe app'));
const unusedServices: AppServices = {
  invitations: { invite: notUsed, reinvite: notUsed, revoke: notUsed, sendResetLink: notUsed },
  profile: { rename: notUsed, confirmEmail: notUsed },
  sessions: { list: notUsed, revoke: notUsed, revokeOthers: notUsed, revokeAll: notUsed },
  // Spec bestandsopslag: ctx.services.files; as a spread of a literal, so this compiles before and after AppServices.files.
  ...{ files: createFileService(undefined) },
};

export interface Probe {
  readonly db: TestDb;
  // The app for one test user: real pipeline and database, session via the test gateway.
  readonly appVoor: (user: TestUser) => App;
  readonly stuur: (app: App, method: Method, path: string) => Promise<Antwoord>;
  readonly sluit: () => Promise<void>;
}

export interface ProbeDb {
  readonly db: TestDb;
  readonly sluit: () => Promise<void>;
}

// Opens a test transaction that is rolled back and runs the statements in it (as app_migrator, like a migration).
export async function openProbeDb(statements: readonly string[]): Promise<ProbeDb> {
  const pool: pg.Pool = createPool(required('MIGRATOR_DATABASE_URL'));
  const db = await beginTestDb(pool);
  const beheerder = await db.asUser('admin');
  await db.withUser(beheerder.actor, async (tx) => {
    // Back to the session user (app_migrator): DDL cannot run as app_authenticated. Everything is rolled back.
    await tx.execute(sql.raw('reset role'));
    for (const statement of statements) await tx.execute(sql.raw(statement));
  });
  return {
    db,
    sluit: async () => {
      await db.rollback();
      await pool.end();
    },
  };
}

// Opens a test transaction that is rolled back and builds the probe table in it.
export async function openProbe(): Promise<Probe> {
  const { db, sluit } = await openProbeDb(probeStatements());
  return {
    db,
    appVoor: (user) =>
      createApp<AppServices>({
        appOrigin: APP_ORIGIN,
        auth: user.auth,
        withUser: db.withUser,
        services: unusedServices,
        routes: PROBE_ROUTES,
        errors,
      }),
    stuur: async (app, method, path) =>
      leesAntwoord(
        await app.fetch(
          new Request(`${APP_ORIGIN}/api${path}`, {
            method,
            headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', origin: APP_ORIGIN },
            ...(heeftBody(method) ? { body: '{}' } : {}),
          }),
        ),
      ),
    sluit,
  };
}
