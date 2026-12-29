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

export const PERMISSION_ORACLE: Readonly<Record<string, readonly string[]>> = joined.oracle;
export const MFA_ROLES: readonly string[] = joined.mfaRollen;

// A kind from actorSoorten(bron): 'geenSessie', 'zonderRol', a role name, or '<rol>Mfa'/'<rol>ZonderMfa' for a role from
// MFA_ROLLEN. A string, because the registry is broadly typed (spec suite-volgt-contract, design 7).
export type ActorKind = string;

// Where the suite reads its expectation from: the role registry, the oracle and the MFA roles. Unit tests pass a fake source.
export interface Source {
  readonly register: Roles;
  readonly oracle: Readonly<Record<string, readonly string[]>>;
  readonly mfaRollen: readonly string[];
}

const DEFAULT_SOURCE: Source = { register: roles, oracle: PERMISSION_ORACLE, mfaRollen: MFA_ROLES };

export interface KindRow {
  readonly kind: ActorKind;
  readonly role: string | null;
  readonly mfa: boolean;
}

// The actor kinds in fixed order: geenSessie, zonderRol, then per role from register.names one kind, or for a role from
// mfaRollen '<rol>Mfa' and '<rol>ZonderMfa'. A role name has no capital letter, so no kind name clashes with a role.
export function actorKinds(source: Source = DEFAULT_SOURCE): KindRow[] {
  const perRole = source.register.names.flatMap((role): KindRow[] =>
    source.mfaRollen.includes(role)
      ? [
          { kind: `${role}Mfa`, role, mfa: true },
          { kind: `${role}ZonderMfa`, role, mfa: false },
        ]
      : [{ kind: role, role, mfa: false }],
  );
  return [{ kind: 'geenSessie', role: null, mfa: false }, { kind: 'zonderRol', role: null, mfa: false }, ...perRole];
}

function kindRow(kind: ActorKind, source: Source): KindRow {
  const entry = actorKinds(source).find((candidate) => candidate.kind === kind);
  if (entry === undefined) {
    throw new Error(`unknown actor kind '${kind}' (not in actorSoorten of the role registry)`);
  }
  return entry;
}

function oracleRoles(permission: string, source: Source): readonly string[] {
  const roles = new Map(Object.entries(source.oracle)).get(permission);
  if (roles === undefined)
    throw new Error(`permission '${permission}' is not in APP_ORACLE (test/security/app/oracle.ts)`);
  return roles;
}

export type Outcome =
  | { readonly permitted: true }
  | {
      readonly permitted: false;
      readonly status: 401 | 403;
      readonly code: 'UNAUTHENTICATED' | 'FORBIDDEN' | 'MFA_REQUIRED';
    };

// What a route with this permission must do for this actor, without calling check(); follows the order of can():
// FORBIDDEN goes before MFA_REQUIRED.
export function expectedOutcome(kind: ActorKind, permission: string, source: Source = DEFAULT_SOURCE): Outcome {
  const roles = oracleRoles(permission, source);
  const { role, mfa } = kindRow(kind, source);
  if (kind === 'geenSessie') return { permitted: false, status: 401, code: 'UNAUTHENTICATED' };
  if (role === null || !roles.includes(role)) return { permitted: false, status: 403, code: 'FORBIDDEN' };
  if (source.mfaRollen.includes(role) && !mfa) return { permitted: false, status: 403, code: 'MFA_REQUIRED' };
  return { permitted: true };
}

// The roles from mfaRollen that the oracle names for this permission, in the order of register.names.
export function adminRolesWith(permission: string, source: Source = DEFAULT_SOURCE): string[] {
  const roles = oracleRoles(permission, source);
  return source.register.names.filter((role) => roles.includes(role) && source.mfaRollen.includes(role));
}

interface MinimalRoute {
  readonly contract: { readonly method: string; readonly path: string; readonly permission: string };
}

export interface TestCase<R> {
  readonly kind: ActorKind;
  readonly route: R;
}

// security/AC-4: every pair (soort, route) for which the oracle prescribes 403 FORBIDDEN; geenSessie belongs to AC-2.
export function ac4Cases<R extends MinimalRoute>(routes: readonly R[], source: Source = DEFAULT_SOURCE): TestCase<R>[] {
  const kinds = actorKinds(source).filter(({ kind }) => kind !== 'geenSessie');
  return routes.flatMap((route) =>
    kinds.flatMap(({ kind }) => {
      const outcome = expectedOutcome(kind, route.contract.permission, source);
      return !outcome.permitted && outcome.code === 'FORBIDDEN' ? [{ kind, route }] : [];
    }),
  );
}

// security/AC-5: per route and per admin role of the permission '<rol>ZonderMfa' (403 MFA_REQUIRED) and, on a GET,
// '<rol>Mfa' for the MFA pass-through (mfaDoorgangProbleem).
export function ac5Cases<R extends MinimalRoute>(routes: readonly R[], source: Source = DEFAULT_SOURCE): TestCase<R>[] {
  return routes.flatMap((route) =>
    adminRolesWith(route.contract.permission, source).flatMap((role) => [
      { kind: `${role}ZonderMfa`, route },
      ...(route.contract.method === 'GET' ? [{ kind: `${role}Mfa`, route }] : []),
    ]),
  );
}

// The roles from the registry that are not in oracle['app.use']: core gives app.use to every role.
export function appUseDifference(source: Source = DEFAULT_SOURCE): string[] {
  const roles = new Map(Object.entries(source.oracle)).get('app.use') ?? [];
  return source.register.names.filter((role) => !roles.includes(role));
}

// The roles where the counts-as-admin flag of the registry and mfaRollen differ, in the order of register.names.
export function adminDifference(source: Source = DEFAULT_SOURCE): string[] {
  return source.register.names.filter((role) => source.register.isBeheer(role) !== source.mfaRollen.includes(role));
}

// Red when a new permission is not in the oracle (or the other way round): no permission falls outside it.
export function oracleKeysDifference(): { readonly onlyInOracle: string[]; readonly onlyInTable: string[] } {
  const inOracle = Object.keys(PERMISSION_ORACLE);
  const inTable: string[] = [...permissions.names];
  return {
    onlyInOracle: inOracle.filter((name) => !inTable.includes(name)),
    onlyInTable: inTable.filter((name) => !inOracle.includes(name)),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Sample input and invalid variants, derived from the zod schema of the contract (zod v4 introspection).
// ---------------------------------------------------------------------------------------------------------------------
const SAMPLE_MESSAGE = 'add a sample to test/security/app/resources.ts';
export const SAMPLE_EMAIL_PREFIX = 'securitytest-sample';
// Fixed uuid (version 4, RFC variant) that z.uuid() accepts; deterministic, so repeatable tests.
const SAMPLE_UUID = '6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b';

export interface RouteSample {
  // Values for the path parameters (`:id`).
  readonly params: Readonly<Record<string, string>>;
  // Other fields: body (POST, PUT, PATCH) or query string (GET, DELETE).
  readonly input: Readonly<Record<string, unknown>>;
}

export const hasBody = (method: Method): boolean => method !== 'GET' && method !== 'DELETE';

function pathKeys(path: string): string[] {
  return [...path.matchAll(/:([A-Za-z0-9_]+)/g)].flatMap((match) => (match[1] === undefined ? [] : [match[1]]));
}

// From optional/nullable/default/pipe the actual schema layer under the wrappers.
function core(coreField: z.core.$ZodType): z.core.$ZodType {
  if (coreField instanceof z.ZodOptional || coreField instanceof z.ZodNullable || coreField instanceof z.ZodDefault) {
    return core(coreField.unwrap());
  }
  if (coreField instanceof z.ZodPipe) return core(coreField.def.in);
  return coreField;
}

const isZodType = (value: unknown): value is z.core.$ZodType =>
  typeof value === 'object' && value !== null && '_zod' in value;

// The fields of the input schema of the route (zod object, strict).
function fieldsOf(route: AppRoute): [string, z.core.$ZodType][] {
  const fields: [string, z.core.$ZodType][] = [];
  for (const [name, field] of Object.entries(z.record(z.string(), z.unknown()).parse(route.contract.input.shape))) {
    if (!isZodType(field)) throw new Error(`${routeLabel(route)}: field '${name}' is not a zod schema`);
    fields.push([name, field]);
  }
  return fields;
}

const isOptional = (coreField: z.core.$ZodType): boolean => z.safeParse(coreField, undefined).success;

function digits(coreField: object, name: string): number | undefined {
  const value: unknown = name in coreField ? Reflect.get(coreField, name) : undefined;
  return typeof value === 'number' ? value : undefined;
}

function sampleString(coreField: z.core.$ZodType): string {
  const format: unknown = 'format' in coreField ? coreField.format : undefined;
  if (format === 'email') return `${SAMPLE_EMAIL_PREFIX}@template.test`;
  if (format === 'uuid') return SAMPLE_UUID;
  if (typeof format === 'string') throw new Error(`${SAMPLE_MESSAGE} (string format '${format}')`);
  const min = digits(coreField, 'minLength') ?? 1;
  const max = digits(coreField, 'maxLength') ?? 50;
  return 'securitytestdata'.padEnd(min, 'x').slice(0, Math.max(min, Math.min(max, 16)));
}

function sampleValue(name: string, field: z.core.$ZodType): unknown {
  const coreField = core(field);
  const type = coreField._zod.def.type;
  if (type === 'string') return sampleString(coreField);
  if (type === 'number') {
    return Math.min(digits(coreField, 'minValue') ?? 1, digits(coreField, 'maxValue') ?? Number.MAX_SAFE_INTEGER);
  }
  if (type === 'boolean') return true;
  if (coreField instanceof z.ZodEnum) return coreField.options[0];
  if (coreField instanceof z.ZodLiteral) return coreField.value;
  throw new Error(`${SAMPLE_MESSAGE} (field '${name}', type '${type}')`);
}

// Valid sample input: only the mandatory fields; optional fields and fields with a default value are left out.
export function sampleFor(route: AppRoute): RouteSample {
  const params: Record<string, string> = {};
  const input: Record<string, unknown> = {};
  const inPath = pathKeys(route.contract.path);
  for (const [name, field] of fieldsOf(route)) {
    if (isOptional(field)) continue;
    const value = sampleValue(name, field);
    if (inPath.includes(name)) params[name] = String(value);
    else input[name] = value;
  }
  for (const name of inPath) {
    if (!(name in params)) throw new Error(`${SAMPLE_MESSAGE} (path parameter '${name}' is not in the schema)`);
  }
  return { params, input };
}

// Fields that are not in the path: only those can be missing or get a wrong type.
function inputFields(route: AppRoute): [string, z.core.$ZodType][] {
  const inPath = pathKeys(route.contract.path);
  return fieldsOf(route).filter(([name]) => !inPath.includes(name));
}

export function requiredFields(route: AppRoute): string[] {
  return inputFields(route)
    .filter(([, field]) => !isOptional(field))
    .map(([name]) => name);
}

// A value that is never valid for the field. In a query string everything is text: a string cannot have a wrong type
// there (no value), the other types get nonsense.
function wrongValue(name: string, field: z.core.$ZodType, method: Method): { readonly value: unknown } | null {
  const type = core(field)._zod.def.type;
  if (!['string', 'number', 'boolean', 'enum', 'literal'].includes(type)) {
    throw new Error(`${SAMPLE_MESSAGE} (field '${name}', type '${type}')`);
  }
  if (hasBody(method)) return { value: { wrong: true } };
  return type === 'string' ? null : { value: 'invalid-§' };
}

export function wrongFields(route: AppRoute): { readonly field: string; readonly value: unknown }[] {
  return inputFields(route).flatMap(([name, field]) => {
    const wrong = wrongValue(name, field, route.contract.method);
    return wrong === null ? [] : [{ field: name, value: wrong.value }];
  });
}

export const withField = (sample: RouteSample, field: string, value: unknown): RouteSample => ({
  ...sample,
  input: { ...sample.input, [field]: value },
});

export const withoutField = (sample: RouteSample, field: string): RouteSample => ({
  ...sample,
  input: Object.fromEntries(Object.entries(sample.input).filter(([name]) => name !== field)),
});

// A body above MAX_BODY_BYTES (limit from core/limits, never an own number).
export const tooLargeBody = (): string => JSON.stringify({ vulling: 'x'.repeat(MAX_BODY_BYTES) });

// ---------------------------------------------------------------------------------------------------------------------
// Responses and the error shape (AC-7).
// ---------------------------------------------------------------------------------------------------------------------
export interface Answer {
  readonly status: number;
  readonly text: string;
  readonly json: unknown;
  readonly requestId: string | null;
}

export async function readAnswer(response: Response): Promise<Answer> {
  const text = await response.text();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  return { status: response.status, text, json, requestId: response.headers.get('x-request-id') };
}

// What an error response to the outside may not contain: stack trace, SQL, table or constraint names (framework §6).
const LEAK =
  /\bat\s+\S+\s+\(|\bstack\b|\bselect\b|\binsert\b|\bupdate\b|\bdelete\b|\bconstraint\b|security_probes|\bpg_|\.ts\b|node_modules|duplicate key|violates|division by zero/i;

const errorBody = z.object({ code: z.string(), requestId: z.string() }).strict();

// Empty = in order: exactly { code, requestId }, requestId equal to X-Request-Id, public code, no leak.
export function errorShapeProblems(answer: Answer): string[] {
  const problems: string[] = [];
  const body = errorBody.safeParse(answer.json);
  if (!body.success) return [`body is not exactly { code, requestId }: ${answer.text.slice(0, 200)}`];
  if (body.data.requestId === '' || body.data.requestId !== answer.requestId) {
    problems.push(`requestId '${body.data.requestId}' is not equal to X-Request-Id '${String(answer.requestId)}'`);
  }
  if (!errors.is(body.data.code)) problems.push(`code '${body.data.code}' is not a public code`);
  if (LEAK.test(answer.text)) problems.push(`the response leaks internal details: ${answer.text.slice(0, 200)}`);
  return problems;
}

const codeBody = z.object({ code: z.string() });

// The verdict on the response of adminMfa to an admin GET (spec suite-volgt-contract, design 5; security/AC-5): an
// allowlist. Good is only 200, or 404 with code NOT_FOUND (an unknown sample id: the handler was reached, so the MFA check
// was passed). Every other response does not prove that, also 400 VALIDATION and 429 RATE_LIMITED (those come before the
// MFA check).
export function mfaPassageProblem(answer: Answer): string | undefined {
  const parsed = codeBody.safeParse(answer.json);
  const code = parsed.success ? parsed.data.code : undefined;
  if (answer.status === 200) return undefined;
  if (answer.status === 404 && code === 'NOT_FOUND') return undefined;
  return `adminMfa got ${String(answer.status)} ${code ?? '(no code)'}; only 200 or 404 NOT_FOUND is good (otherwise it is not proven that the MFA check was passed)`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Actors and requests against the real route registry (real Better Auth sessions, real database, Mailpit).
// ---------------------------------------------------------------------------------------------------------------------
export interface Actor {
  readonly kind: ActorKind;
  readonly userId: string;
  readonly email: string;
  readonly browser: Browser;
  // Number of requests per rate limit category; a refused request counts too (spec rate-limit).
  readonly hits: Map<RateLimitCategory, number>;
}

export interface SentRequest {
  readonly sample: RouteSample;
  // A raw body instead of JSON of `sample.invoer` (broken JSON, array body, too large).
  readonly raw?: string;
}

function pathWith(route: AppRoute, sample: RouteSample): string {
  const path = route.contract.path.replace(/:([A-Za-z0-9_]+)/g, (_, name: string) =>
    encodeURIComponent(sample.params[name] ?? ''),
  );
  const query = hasBody(route.contract.method)
    ? ''
    : `?${new URLSearchParams(Object.entries(sample.input).map(([name, value]) => [name, String(value)])).toString()}`;
  return `/api${path}${query === '?' ? '' : query}`;
}

function bodyOf(route: AppRoute, request: SentRequest): string | undefined {
  if (request.raw !== undefined) return request.raw;
  return hasBody(route.contract.method) ? JSON.stringify(request.sample.input) : undefined;
}

// The source decides which kinds and roles exist; the API itself (createAccountTestApp) always uses the real registry.
// The suite runs with the local file adapter connected (spec bestandsopslag, "Also affects"): otherwise the file routes
// give STORAGE_UNAVAILABLE and AC-5 (the handler of every GET of an admin role is reached) proves nothing.
export function createSecurityFixtures(
  source: Source = DEFAULT_SOURCE,
  files: LocalFiles = createLocalFiles(APP_ORIGIN),
) {
  const h = createAccountTestApp({ files: files.config });
  const pools = new Map<ActorKind, Actor[]>();
  const allIds = new Set<string>();

  function newActor(kind: ActorKind, account: { userId: string; email: string; browser: Browser }): Actor {
    allIds.add(account.userId);
    return { kind, ...account, hits: new Map() };
  }

  async function withoutRoleAccount() {
    const email = uniqueEmail('security-no-role');
    const { userId } = await inviteAndSend(h.auth, { name: 'No Role', email });
    const token = tokenFrom((await latestMailTo(email)).text);
    await new Browser(h.app).post('/api/auth/reset-password', { token, newPassword: PASSWORD });
    return { email, userId, browser: await h.signIn(email) };
  }

  // Role and session strength come from actorSoorten(bron); zonderRol has no role, '<rol>Mfa' enrols TOTP.
  async function make(kind: ActorKind): Promise<Actor> {
    const { role, mfa } = kindRow(kind, source);
    if (role === null) return newActor(kind, await withoutRoleAccount());
    const account = await h.account(role);
    if (mfa) await h.enableTotp(account.browser);
    return newActor(kind, account);
  }

  // An actor of this kind with room under the rate limit of the category; otherwise a fresh one (spec: count budget).
  async function actor(kind: ActorKind, category: RateLimitCategory): Promise<Actor> {
    kindRow(kind, source);
    if (kind === 'geenSessie') {
      return { kind, userId: '', email: '', browser: new Browser(h.app), hits: new Map() };
    }
    const list = pools.get(kind) ?? [];
    const found = list.find((candidate) => (candidate.hits.get(category) ?? 0) < RATE_LIMITS[category]);
    if (found !== undefined) return found;
    const newest = await make(kind);
    pools.set(kind, [...list, newest]);
    return newest;
  }

  async function sendWithBrowser(browser: Browser, route: AppRoute, request: SentRequest): Promise<Answer> {
    const headers = new Headers({
      'content-type': 'application/json',
      'sec-fetch-site': 'same-origin',
      origin: APP_ORIGIN,
    });
    headers.set(required('CLIENT_IP_HEADER'), browser.ip);
    if (browser.cookies.size > 0) {
      headers.set('cookie', [...browser.cookies].map(([name, value]) => `${name}=${value}`).join('; '));
    }
    const body = bodyOf(route, request);
    const init = { method: route.contract.method, headers, ...(body === undefined ? {} : { body }) };
    const response = await h.app.fetch(new Request(`${APP_ORIGIN}${pathWith(route, request.sample)}`, init));
    return readAnswer(response);
  }

  async function sendAs(kind: ActorKind, route: AppRoute, request: SentRequest): Promise<Answer> {
    const category = rateLimitCategory(route.contract);
    const who = await actor(kind, category);
    who.hits.set(category, (who.hits.get(category) ?? 0) + 1);
    return sendWithBrowser(who.browser, route, request);
  }

  // Idle expiry: Better Auth enforces the idle term via expiresAt. ageSession() only shifts createdAt/updatedAt
  // (absolute), so this is the separate helper (spec: fixtures, the harness stays unchanged).
  async function expireSession(token: string): Promise<void> {
    await h.authDb.query(`update session set "expiresAt" = now() - interval '1 minute' where token = $1`, [token]);
  }

  let expiredAccount: Promise<Actor> | undefined;
  // The account whose extra sessions expire; its first session stays valid (proof that nothing was revoked).
  function expiredSource(): Promise<Actor> {
    expiredAccount ??= h.account('user').then((account) => newActor('user', account));
    return expiredAccount;
  }

  // A fresh session of the source account, expired absolutely (> 7 days) or idle (expiresAt passed).
  async function expiredBrowser(variant: 'absoluut' | 'idle'): Promise<Browser> {
    const { email, userId } = await expiredSource();
    const browser = await h.signIn(email);
    const token = (await h.sessionsOf(userId)).at(-1)?.token;
    if (token === undefined) throw new Error('expired session: no session found after signing in');
    if (variant === 'absoluut') await h.ageSession(token, SESSION_ABSOLUTE_SECONDS + 3600);
    else await expireSession(token);
    return browser;
  }

  const named = new Map<string, Promise<Actor>>();
  // A and B stay the same two accounts per role; a role from mfaRollen gets MFA ('<rol>Mfa'), another role the kind with
  // the role name. A role outside the registry of the source is an error, not a silent user account.
  function first(name: 'A' | 'B', role: string): Promise<Actor> {
    if (!source.register.names.includes(role)) {
      return Promise.reject(
        new Error(`role '${role}' is not in the role registry (${name} in test/security/fixtures.ts)`),
      );
    }
    const key = `${name}:${role}`;
    const existing = named.get(key);
    if (existing !== undefined) return existing;
    const kind = source.mfaRollen.includes(role) ? `${role}Mfa` : role;
    const fresh = name === 'A' ? actor(kind, 'lezen') : make(kind);
    named.set(key, fresh);
    return fresh;
  }

  // State that a handler would change and that the suite can see: name, block and sessions of the fixtures, and whether an
  // account was created for the sample email address (invite). Equal before and after = the handler did not run.
  async function sideEffects(ids: readonly string[] = [...allIds]) {
    const users = await h.authDb.query(
      'select id, name, email, blocked_at from "user" where id = any($1) order by id',
      [ids],
    );
    const sessions = await h.authDb.query(
      'select "userId", count(*)::int as aantal from session where "userId" = any($1) group by "userId" order by "userId"',
      [ids],
    );
    const examples = await h.authDb.query('select count(*)::int as aantal from "user" where email like $1', [
      `${SAMPLE_EMAIL_PREFIX}%`,
    ]);
    return { ids, users: users.rows, sessions: sessions.rows, examples: examples.rows };
  }

  return {
    ...h,
    // The storage of the file adapter: dir, clock and switches (test/support/files.ts).
    files: files,
    close: async () => {
      await h.close();
      await files.cleanup();
    },
    actor,
    stuurAls: sendAs,
    stuurMetBrowser: sendWithBrowser,
    expireSession,
    verlopenBron: expiredSource,
    verlopenBrowser: expiredBrowser,
    bijwerkingen: sideEffects,
    A: (role: string = 'user') => first('A', role),
    B: (role: string = 'user') => first('B', role),
  };
}

export type SecurityFixtures = ReturnType<typeof createSecurityFixtures>;

// ---------------------------------------------------------------------------------------------------------------------
// The probe resource and the probe app (spec: "Data changes (with grants)"). The table exists only inside a transaction
// that is rolled back; the probe app uses the test gateway of asUser(...).auth, because Better Auth does not see the
// table.
// ---------------------------------------------------------------------------------------------------------------------
const PROBE_TABLE = 'security_probes';

// The statements of the generator template (scripts/kit/templates/migratie.sql.tmpl) for this table, without comments.
export function templateStatements(table: string): string[] {
  const template = readFileSync(new URL('../../scripts/kit/templates/migratie.sql.tmpl', import.meta.url), 'utf8');
  return template
    .replaceAll('__tabel__', table)
    .replaceAll('__naam__', table.replaceAll('_', '-'))
    .split('\n')
    .filter((entry) => !entry.trimStart().startsWith('--'))
    .join('\n')
    .split(';')
    .map((statement) => statement.trim())
    .filter((statement) => statement !== '');
}

// The generator template, so a template change visibly turns red, plus the one field from a follow-up migration.
function probeStatements(): string[] {
  return [
    ...templateStatements(PROBE_TABLE),
    `alter table public.${PROBE_TABLE} add column label text not null`,
    `create unique index ${PROBE_TABLE}_owner_label_key on public.${PROBE_TABLE} (owner_id, label)`,
    `grant insert (label), update (label) on public.${PROBE_TABLE} to app_authenticated`,
  ];
}

const empty = z.object({}).strict();
const nothing = z.null();

// Every route fails with a database error or an unexpected exception; the handler never reaches a response.
const probeDouble = defineRoute(
  defineContract({ method: 'POST', path: '/probes/duplicate', input: empty, output: nothing, permission: 'app.use' }),
  async ({ tx }) => {
    await tx.execute(sql`insert into public.security_probes (label) values ('duplicate')`);
    await tx.execute(sql`insert into public.security_probes (label) values ('duplicate')`);
    return null;
  },
);
const probeUnknownTarget = defineRoute(
  defineContract({
    method: 'POST',
    path: '/probes/unknown-target',
    input: empty,
    output: nothing,
    permission: 'accounts:manage',
  }),
  async ({ tx }) => {
    await tx.execute(sql`select app.assign_role('securitytest-does-not-exist', 'user')`);
    return null;
  },
);
const probeForbidden = defineRoute(
  defineContract({ method: 'POST', path: '/probes/forbidden', input: empty, output: nothing, permission: 'app.use' }),
  async ({ tx, actor }) => {
    await tx.execute(sql`select app.assign_role(${actor.userId}, 'admin')`);
    return null;
  },
);
const probeDivideByZero = defineRoute(
  defineContract({
    method: 'GET',
    path: '/probes/divide-by-zero',
    input: empty,
    output: nothing,
    permission: 'app.use',
  }),
  async ({ tx }) => {
    await tx.execute(sql`select 1 / 0`);
    return null;
  },
);
const probeException = defineRoute(
  defineContract({ method: 'GET', path: '/probes/exception', input: empty, output: nothing, permission: 'app.use' }),
  () => {
    throw new Error('select * from public.security_probes violates constraint security_probes_owner_label_key');
  },
);

export const PROBE_ROUTES = [
  probeDouble,
  probeUnknownTarget,
  probeForbidden,
  probeDivideByZero,
  probeException,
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
  readonly appFor: (user: TestUser) => App;
  readonly send: (app: App, method: Method, path: string) => Promise<Answer>;
  readonly close: () => Promise<void>;
}

export interface ProbeDb {
  readonly db: TestDb;
  readonly close: () => Promise<void>;
}

// Opens a test transaction that is rolled back and runs the statements in it (as app_migrator, like a migration).
export async function openProbeDb(statements: readonly string[]): Promise<ProbeDb> {
  const pool: pg.Pool = createPool(required('MIGRATOR_DATABASE_URL'));
  const db = await beginTestDb(pool);
  const admin = await db.asUser('admin');
  await db.withUser(admin.actor, async (tx) => {
    // Back to the session user (app_migrator): DDL cannot run as app_authenticated. Everything is rolled back.
    await tx.execute(sql.raw('reset role'));
    for (const statement of statements) await tx.execute(sql.raw(statement));
  });
  return {
    db,
    close: async () => {
      await db.rollback();
      await pool.end();
    },
  };
}

// Opens a test transaction that is rolled back and builds the probe table in it.
export async function openProbe(): Promise<Probe> {
  const { db, close } = await openProbeDb(probeStatements());
  return {
    db,
    appFor: (user) =>
      createApp<AppServices>({
        appOrigin: APP_ORIGIN,
        auth: user.auth,
        withUser: db.withUser,
        services: unusedServices,
        routes: PROBE_ROUTES,
        errors,
      }),
    send: async (app, method, path) =>
      readAnswer(
        await app.fetch(
          new Request(`${APP_ORIGIN}/api${path}`, {
            method,
            headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', origin: APP_ORIGIN },
            ...(hasBody(method) ? { body: '{}' } : {}),
          }),
        ),
      ),
    close,
  };
}
