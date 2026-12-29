import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { requestId } from 'hono/request-id';
import { routePath } from 'hono/route';
import { secureHeaders } from 'hono/secure-headers';
import { coreErrorCodes, type ErrorRegistry } from '../../shared/errors.ts';
import {
  invalidFileLimits,
  invalidRateLimits,
  MAX_BODY_BYTES,
  RATE_LIMIT_MAX,
  RATE_LIMIT_WINDOW_SECONDS,
  type FileLimits,
  type RateLimits,
} from '../../shared/limits.ts';
import { TEMPLATE_VERSION } from '../../shared/template-version.ts';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import type { AuthGateway, SessionInfo } from '../auth/auth.ts';
import type { WithUser } from '../db/types.ts';
import { AppError, statusFor } from '../errors.ts';
import { z } from 'zod';
import type { Roles } from '../../shared/roles.ts';
import { rateLimitCategory, type Contract } from '../../shared/contract.ts';
import { requestLog, timeDatabase, type RequestLog } from '../obs/request-log.ts';
import { logUnexpectedError } from './safe-error-log.ts';
import { createAuditFn } from '../db/audit.ts';
import { isRouteDef, type RouteDef } from '../route/kit.ts';
import { csrf } from './csrf.ts';
import type { Readiness } from './readiness.ts';
import { createRouteEffects } from './route-effects.ts';
import { guardWithUser } from '../outbound/index.ts';
import { assertPartnerRoute, authorize, runPartnerRoute } from './partner-route.ts';
import { runPreparedRoute } from './prepare-route.ts';
import type { FileService } from '../storage/service.ts';
import type { Integrations } from '../integrations/index.ts';
import { assertPrivacyConfig, createPrivacy, type PrivacyConfig } from '../privacy/index.ts';

// Dev login (spec accountbeheer, framework §3: exception (closed list), ADR 0043): really logs in as the seed account
// of the role and returns the set-cookie lines. Pass only with APP_ENV=local; without it /api/dev/login-as does not
// exist (404). The role is a name from the registry of the app (config.roles); createApp refuses any other with
// VALIDATION.
export type DevLogin = (role: string, headers: Headers) => Promise<readonly string[]>;

// File storage (spec bestandsopslag, deel A): the service from createFileService, the limits of the app (FILE_LIMITS)
// and, only with APP_ENV=local or test, the dev route of the local adapter. createApp refuses invalid limits at startup
// (AC-6); without devRoute /api/dev/files/:token does not exist (AC-2).
export interface FilesConfig {
  readonly service: FileService;
  readonly limits: FileLimits;
  readonly devRoute?: (request: Request) => Promise<Response>;
}

interface BaseConfig<Services> {
  // Exactly the origin of the SPA (ADR 0041); without a value the CSRF check refuses every Origin header.
  readonly appOrigin?: string;
  // Better Auth on /api/auth/* (framework §3: the only routes outside defineRoute) and the session per request.
  readonly auth?: AuthGateway;
  readonly withUser?: WithUser;
  // Only routes from defineRoute or definePartnerRoute (ADR 0040); createApp refuses anything else at startup.
  readonly routes?: readonly RouteDef<Contract, Services>[];
  readonly devLogin?: DevLogin;
  // The role registry of the app (spec rollenregister, R-LAYER-02): decides which roles /api/dev/login-as accepts. The
  // permission check of a route reads the registry from its permission table (createRouteKit).
  readonly roles?: Roles;
  // Error codes that may go to the outside; an unknown code becomes INTERNAL_ERROR.
  readonly errors?: ErrorRegistry<string>;
  // One line per request (src/core/api/obs); composeServer (server/compose.ts) passes writeJsonLine, without a value
  // the app logs nothing.
  readonly log?: RequestLog;
  // GET /api/ready (framework §3): without a value the route does not exist; composeServer passes
  // createReadiness(pingDatabase).
  readonly ready?: Readiness;
  // Maximum per category per window (spec rate-limit): by default the hard limit from core; the app passes the one from
  // src/shared/limits.ts, an integration test a lower one. Above the hard limit createApp refuses at startup.
  readonly rateLimits?: RateLimits;
  // The integration registry of the app (spec koppelingsregister); buildApp passes it. A route with a partner step
  // (definePartnerRoute, spec partnerstap) needs it: without it, or with an unknown integration, createApp refuses at
  // startup. Later also for the admin screen (M7).
  readonly integrations?: Integrations;
  // The build SHA of the image (spec release-versie): GET /api/health shows it next to the template version; without a
  // value the key is missing from the response. composeServer passes it when BUILD_SHA is set.
  readonly build?: string;
  readonly files?: FilesConfig;
  // Exporters and erasers of the app (spec privacy); handlers get them only through ctx.privacy. createApp refuses
  // invalid names at startup (AC-7).
  readonly privacy?: PrivacyConfig;
}

// What handlers get through ctx.services (e.g. inviting through Better Auth): mandatory as soon as the app picks a
// Services type (createRouteKit<Permission, Services>), to be left out without one.
export type AppConfig<Services = undefined> = BaseConfig<Services> &
  (undefined extends Services ? { readonly services?: Services } : { readonly services: Services });

export interface App {
  readonly fetch: (request: Request) => Promise<Response>;
  // The registry createApp was given (config.roles); absent without one (spec account-module, AC-31).
  readonly roles?: Roles;
}

// The raw input is read before the count (no connection held while reading); parsing and validating happen only
// inside withUser, after the count, so an invalid request counts too (spec rate-limit).
type RawInput =
  | { readonly kind: 'query'; readonly value: Record<string, string | undefined> }
  | { readonly kind: 'body'; readonly text: string };

async function readRawInput(c: Context, method: string): Promise<RawInput> {
  if (method === 'GET' || method === 'DELETE') return { kind: 'query', value: c.req.query() };
  return { kind: 'body', text: await c.req.text() };
}

// PostgreSQL rejects NUL in text and jsonb. Keep nesting off the call stack.
function rejectNul(input: object): void {
  const pending: unknown[] = [input];
  while (pending.length > 0) {
    const value = pending.pop();
    if (typeof value === 'string' && value.includes('\0')) throw new AppError('VALIDATION');
    if (typeof value !== 'object' || value === null) continue;
    for (const [key, child] of Object.entries(value)) {
      if (key.includes('\0')) throw new AppError('VALIDATION');
      pending.push(child);
    }
  }
}

function parseBody(text: string): object {
  let body: unknown;
  try {
    body = text === '' ? {} : JSON.parse(text);
  } catch {
    throw new AppError('VALIDATION');
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new AppError('VALIDATION');
  return body;
}

function parseInput(raw: RawInput, params: Record<string, string>): unknown {
  const input = raw.kind === 'query' ? raw.value : parseBody(raw.text);
  rejectNul(input);
  rejectNul(params);
  return { ...input, ...params };
}

// Step 1 of every route: the session (UNAUTHENTICATED without one), with the set-cookie lines and the userId in the
// request log.
async function readSession(c: Context, auth: AuthGateway): Promise<SessionInfo> {
  const { session, setCookie } = await auth.getSession(c.req.raw.headers);
  for (const cookie of setCookie) c.header('set-cookie', cookie, { append: true });
  if (session === null) throw new AppError('UNAUTHENTICATED');
  const facts = c.get('requestFacts');
  if (facts !== undefined) facts.userId = session.userId;
  return session;
}

function servicesOf<Services>(config: { readonly services?: Services }): Services {
  return unsafeCast<Services>(
    config.services,
    'AppConfig requires services as soon as Services does not allow undefined; otherwise undefined is a valid value',
  );
}

function routeHandler<Services>(
  route: RouteDef<Contract, Services>,
  config: BaseConfig<Services> & { readonly services?: Services },
  rateLimits: RateLimits,
) {
  const { contract } = route;
  const category = rateLimitCategory(contract);
  const rateLimit = { bucket: category, windowSeconds: RATE_LIMIT_WINDOW_SECONDS, max: rateLimits[category] };
  return async (c: Context) => {
    const { auth, withUser } = config;
    if (auth === undefined || withUser === undefined) throw new Error('createApp: routes need auth and withUser');
    const session = await readSession(c, auth);
    const raw = await readRawInput(c, contract.method);
    const services = servicesOf(config);
    const rawInput = () => parseInput(raw, c.req.param());
    // Spec partnerstap: two transactions with the call in between (partner-route.ts).
    if (route.partner !== undefined) {
      return c.json(await runPartnerRoute(c, route, { auth, withUser, session, rawInput, services, rateLimit }));
    }
    // Spec bestandsopslag: prepare between two withUser calls (prepare-route.ts).
    if (route.prepare !== undefined) {
      return c.json(await runPreparedRoute(c, route, { withUser, session, rawInput, services, rateLimit }));
    }
    const actor = { userId: session.userId, sessionStrength: session.sessionStrength };
    const effects = createRouteEffects({
      requestId: c.get('requestId'),
      route: `${contract.method} /api${contract.path}`,
    });
    const output = await effects.run(() =>
      timeDatabase(c.get('requestFacts'), () =>
        // The marker around the withUser callback of every route (spec uitgaande-client): the outbound client refuses
        // in the handler, even when the app forgets guardWithUser.
        guardWithUser(withUser)(
          actor,
          async (tx, { role }) => {
            // Input first (VALIDATION before FORBIDDEN), then the role: no user_roles role = no access (framework §6).
            const parsed = contract.input.safeParse(rawInput());
            if (!parsed.success) throw new AppError('VALIDATION');
            const routeActor = authorize(route, session, role);
            const result = await route.handler({
              input: parsed.data,
              actor: routeActor,
              tx,
              services,
              audit: createAuditFn(tx, route.audit),
              headers: c.req.raw.headers,
              afterCommit: effects.afterCommit,
              afterRollback: effects.afterRollback,
              privacy: createPrivacy(config.privacy, { tx, userId: routeActor.userId }),
            });
            // An output that does not fit the contract is a bug: INTERNAL_ERROR, never the data.
            return contract.output.parse(result);
          },
          {
            readOnly: contract.method === 'GET',
            rateLimit,
            requestId: c.get('requestId'),
            onTransactionOutcome: effects.onTransactionOutcome,
          },
        ),
      ),
    );
    return c.json(output);
  };
}

// POST /api/dev/login-as (ADR 0043): the role is validated against the registry of the app; without a registry
// createApp refuses at startup.
function devLoginHandler(devLogin: DevLogin, roles: Roles | undefined) {
  if (roles === undefined) throw new Error('createApp: devLogin needs roles (the role registry of the app)');
  const input = z.object({ role: z.enum(roles.names) }).strict();
  return async (c: Context) => {
    const parsed = input.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) throw new AppError('VALIDATION');
    for (const cookie of await devLogin(parsed.data.role, c.req.raw.headers)) {
      c.header('set-cookie', cookie, { append: true });
    }
    return c.body(null, 204);
  };
}

// Spec route-valkuilen, point 2: core paths (health, ready, auth, dev) come before the app routes, and a parameter or *
// as first segment catches them too. Always, also without ready, devLogin or files, so a route does not depend on the
// environment.
const RESERVED_FIRST_SEGMENTS: readonly string[] = ['health', 'ready', 'auth', 'dev', '*'];

function assertNotReserved(label: string, path: string): void {
  const first = path.split('/')[1] ?? '';
  if (RESERVED_FIRST_SEGMENTS.includes(first) || first.startsWith(':')) {
    throw new Error(
      `createApp: route ${label} clashes with a core path; the first segment may not be health, ready, auth, dev, a parameter or *`,
    );
  }
}

// Spec route-valkuilen, point 1: every path parameter (also with a pattern) becomes ':'; an optional parameter at the
// end counts as two paths, with and without that segment (with /x/:id? Hono also catches /x).
function routeKeys(method: string, path: string): string[] {
  const segments = path.split('/').map((segment) => (segment.startsWith(':') ? ':' : segment));
  const keys = [`${method} ${segments.join('/')}`];
  if (/^:[^/]*\?$/.test(path.split('/').at(-1) ?? '')) keys.push(`${method} ${segments.slice(0, -1).join('/') || '/'}`);
  return keys;
}

function assertRoutePaths(routes: readonly { readonly contract: Pick<Contract, 'method' | 'path'> }[]): void {
  const seen = new Map<string, string>();
  for (const { contract } of routes) {
    const label = `${contract.method} ${contract.path}`;
    assertNotReserved(label, contract.path);
    for (const key of routeKeys(contract.method, contract.path)) {
      const first = seen.get(key);
      if (first !== undefined)
        throw new Error(`createApp: duplicate route ${label} (same method and path as ${first})`);
      seen.set(key, label);
    }
  }
}

// One role registry (spec account-module, AC-31): with `roles` every route is made with that very registry, compared by
// identity. Without `roles` there is nothing to compare with.
function assertOneRegistry<Services>({ roles, routes = [] }: BaseConfig<Services>): void {
  if (roles === undefined) return;
  const other = routes.find((route) => route.roles !== roles);
  if (other === undefined) return;
  const { method, path } = other.contract;
  throw new Error(`createApp: route ${method} ${path} was made with another role registry than \`roles\``);
}

// Startup checks: rate limits, only routes from the kit, partner routes, duplicate and reserved paths (spec
// route-valkuilen) and the file limits (AC-6: the message names the key).
function checkConfig<Services>(config: BaseConfig<Services>): void {
  const invalid = invalidRateLimits(config.rateLimits ?? RATE_LIMIT_MAX);
  if (invalid.length > 0) {
    throw new Error(
      `createApp: rate limit ${invalid.join(', ')} must be an integer from 1 up to and including the hard limit from core`,
    );
  }
  for (const route of config.routes ?? []) {
    if (!isRouteDef(route)) throw new Error('createApp: only routes from defineRoute or definePartnerRoute (ADR 0040)');
    assertPartnerRoute(route, config.integrations);
  }
  assertRoutePaths(config.routes ?? []);
  assertOneRegistry(config);
  assertPrivacyConfig(config.privacy);
  const { files } = config;
  if (files === undefined) return;
  const keys = invalidFileLimits(files.limits, { hasStorage: files.service.available });
  if (keys.length > 0) {
    const pending = keys.includes('pendingTtlSeconds')
      ? ' (pendingTtlSeconds must be greater than uploadUrlTtlSeconds)'
      : '';
    throw new Error(
      `createApp: FILE_LIMITS ${keys.join(', ')} invalid: a positive integer up to the hard limit from core, allowedTypes not empty with an adapter${pending}`,
    );
  }
}

// Fixed order (framework §6): requestId, request log (when log is passed), secureHeaders, CSRF, bodyLimit, routes; one
// onError and notFound with only `{ code, requestId }`. Health (liveness) and ready (readiness) are the public
// exceptions from framework §3.
export function createApp(): App;
export function createApp<Services = undefined>(config: AppConfig<Services>): App;
export function createApp<Services>(config: BaseConfig<Services> & { readonly services?: Services } = {}): App {
  checkConfig(config);
  const routes = config.routes ?? [];
  const rateLimits = config.rateLimits ?? RATE_LIMIT_MAX;
  const fail = (c: Context, code: string) => c.json({ code, requestId: c.get('requestId') }, statusFor(code));
  const core: readonly string[] = coreErrorCodes;
  const isPublic = (code: string) => config.errors?.is(code) ?? core.includes(code);
  // Public (spec release-versie, ADR 0049): the template version and, when the image was given one, the build SHA.
  const health = {
    ok: true,
    version: TEMPLATE_VERSION,
    ...(config.build === undefined ? {} : { build: config.build }),
  };

  // The server always makes the ID itself (never from X-Request-Id of the client): it links the request log to error
  // messages and later to audit rows (ADR 0051), so a client may not choose it or imitate an existing one.
  const app = new Hono()
    .basePath('/api')
    .use(requestId({ headerName: '' }))
    .use(async (c, next) => {
      c.header('X-Request-Id', c.get('requestId'));
      await next();
      // Auth also returns its own Response. Set the API cache policy on the final response.
      c.header('Cache-Control', 'no-store');
    });
  if (config.log !== undefined) app.use(requestLog(config.log));
  app.use(secureHeaders());
  // The dev route of the local storage (ADR 0060 point 6, framework §3): before CSRF and bodyLimit, with the signed
  // token as protection; onError turns its errors (AppError) into { code, requestId }. Mounted only with devRoute
  // (APP_ENV=local or test); without it the route does not exist and the normal chain applies (CSRF, notFound), AC-2.
  const devFiles = config.files?.devRoute;
  if (devFiles !== undefined) app.on(['GET', 'PUT'], '/dev/files/:token', (c) => devFiles(c.req.raw));
  app
    .use(csrf(config.appOrigin))
    .use(bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => fail(c, 'PAYLOAD_TOO_LARGE') }))
    .onError((error, c) => {
      if (error instanceof AppError && isPublic(error.code)) {
        if (error.retryAfter !== undefined) c.header('Retry-After', String(error.retryAfter));
        return fail(c, error.code);
      }
      logUnexpectedError({ requestId: c.get('requestId'), route: routePath(c) }, error);
      return fail(c, 'INTERNAL_ERROR');
    })
    .notFound((c) => fail(c, 'NOT_FOUND'))
    .get('/health', (c) => c.json(health))
    .on(['GET', 'POST'], '/auth/*', (c) => (config.auth === undefined ? c.notFound() : config.auth.handler(c.req.raw)));

  const { ready } = config;
  if (ready !== undefined) {
    app.get('/ready', async (c) => ((await ready()) ? c.json({ ok: true }) : c.json({ ok: false }, 503)));
  }

  if (config.devLogin !== undefined) app.post('/dev/login-as', devLoginHandler(config.devLogin, config.roles));
  for (const route of routes)
    app.on(route.contract.method, route.contract.path, routeHandler(route, config, rateLimits));
  const api: App = { fetch: async (request) => app.fetch(request) };
  return config.roles === undefined ? api : { ...api, roles: config.roles };
}
