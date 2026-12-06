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

// Dev-login (spec accountbeheer, framework §3: limitatieve uitzondering, ADR 0043): logt echt in als het seed-account van de
// rol en geeft de set-cookie-regels terug. Alleen meegeven bij APP_ENV=local; zonder bestaat /api/dev/login-as niet (404).
// De rol is een naam uit het register van de app (config.roles); createApp weigert elke andere met VALIDATION.
export type DevLogin = (role: string, headers: Headers) => Promise<readonly string[]>;

// Bestandsopslag (spec bestandsopslag, deel A): de service uit createFileService, de grenzen van de app (FILE_LIMITS) en,
// alleen bij APP_ENV=local of test, de dev-route van de lokale adapter. createApp weigert ongeldige grenzen bij opstart
// (AC-6); zonder devRoute bestaat /api/dev/files/:token niet (AC-2).
export interface FilesConfig {
  readonly service: FileService;
  readonly limits: FileLimits;
  readonly devRoute?: (request: Request) => Promise<Response>;
}

interface BaseConfig<Services> {
  // Exact de origin van de SPA (ADR 0041); zonder waarde weigert de CSRF-controle elke Origin-header.
  readonly appOrigin?: string;
  // Better Auth op /api/auth/* (framework §3: de enige routes buiten defineRoute) en de sessie per request.
  readonly auth?: AuthGateway;
  readonly withUser?: WithUser;
  // Alleen routes uit defineRoute of definePartnerRoute (ADR 0040); iets anders weigert createApp bij opstart.
  readonly routes?: readonly RouteDef<Contract, Services>[];
  readonly devLogin?: DevLogin;
  // Het rollenregister van de app (spec rollenregister, R-LAYER-02): bepaalt welke rollen /api/dev/login-as aanneemt. De
  // permissiecontrole van een route leest het register uit haar permissietabel (createRouteKit).
  readonly roles?: Roles;
  // Foutcodes die naar buiten mogen; een onbekende code wordt INTERNAL_ERROR.
  readonly errors?: ErrorRegistry<string>;
  // Eén regel per request (src/core/api/obs); composeServer (server/compose.ts) geeft writeJsonLine mee, zonder waarde logt de app niets.
  readonly log?: RequestLog;
  // GET /api/ready (framework §3): zonder waarde bestaat de route niet; composeServer geeft createReadiness(pingDatabase) mee.
  readonly ready?: Readiness;
  // Maximum per categorie per venster (spec rate-limit): standaard de harde grens uit core; de app geeft die uit
  // src/shared/limits.ts mee, een integratietest een lagere. Boven de harde grens weigert createApp bij opstart.
  readonly rateLimits?: RateLimits;
  // Het koppelingsregister van de app (spec koppelingsregister); buildApp geeft het mee. Een route met partnerstap
  // (definePartnerRoute, spec partnerstap) vraagt het: zonder, of met een onbekende koppeling, weigert createApp bij
  // opstart. Straks ook voor het beheer (M7).
  readonly integrations?: Integrations;
  // De build-SHA van de image (spec release-versie): GET /api/health toont hem naast de templateversie; zonder waarde
  // ontbreekt de sleutel in het antwoord. composeServer geeft hem mee als BUILD_SHA gezet is.
  readonly build?: string;
  readonly files?: FilesConfig;
  // Exporters en verwijderaars van de app (spec privacy); handlers krijgen ze alleen via ctx.privacy. Ongeldige namen
  // weigert createApp bij opstart (AC-7).
  readonly privacy?: PrivacyConfig;
}

// Wat handlers via ctx.services krijgen (bijv. uitnodigen via Better Auth): verplicht zodra de app een Services-type kiest
// (createRouteKit<Permission, Services>), weg te laten zonder.
export type AppConfig<Services = undefined> = BaseConfig<Services> &
  (undefined extends Services ? { readonly services?: Services } : { readonly services: Services });

export interface App {
  readonly fetch: (request: Request) => Promise<Response>;
}

// De ruwe input wordt gelezen vóór de telling (geen verbinding vast tijdens het lezen); parsen en valideren gebeurt pas
// binnen withUser, na de telling, zodat ook een ongeldig verzoek meetelt (spec rate-limit).
type RawInput =
  { readonly kind: 'query'; readonly value: Record<string, string> } | { readonly kind: 'body'; readonly text: string };

async function readRawInput(c: Context, method: string): Promise<RawInput> {
  if (method === 'GET' || method === 'DELETE') return { kind: 'query', value: c.req.query() };
  return { kind: 'body', text: await c.req.text() };
}

function parseInput(raw: RawInput, params: Record<string, string>): unknown {
  if (raw.kind === 'query') return { ...raw.value, ...params };
  let body: unknown;
  try {
    body = raw.text === '' ? {} : JSON.parse(raw.text);
  } catch {
    throw new AppError('VALIDATION');
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new AppError('VALIDATION');
  return { ...body, ...params };
}

// Stap 1 van elke route: de sessie (UNAUTHENTICATED zonder), met de set-cookie-regels en de userId in de request-log.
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
    'AppConfig eist services zodra Services geen undefined toelaat; anders is undefined een geldige waarde',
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
    if (auth === undefined || withUser === undefined) throw new Error('createApp: routes vragen auth en withUser');
    const session = await readSession(c, auth);
    const raw = await readRawInput(c, contract.method);
    const services = servicesOf(config);
    const rawInput = () => parseInput(raw, c.req.param());
    // Spec partnerstap: twee transacties met de aanroep ertussen (partner-route.ts).
    if (route.partner !== undefined) {
      return c.json(await runPartnerRoute(c, route, { auth, withUser, session, rawInput, services, rateLimit }));
    }
    // Spec bestandsopslag: prepare tussen twee withUser-aanroepen (prepare-route.ts).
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
        // De markering om de withUser-callback van elke route (spec uitgaande-client): de uitgaande client weigert in de
        // handler, ook als de app guardWithUser vergeet.
        guardWithUser(withUser)(
          actor,
          async (tx, { role }) => {
            // Eerst de input (VALIDATION vóór FORBIDDEN), dan de rol: geen rol in user_roles = geen toegang (framework §6).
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
            // Een output die niet bij het contract past, is een bug: INTERNAL_ERROR, nooit de data.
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

// POST /api/dev/login-as (ADR 0043): de rol wordt gevalideerd tegen het register van de app; zonder register weigert
// createApp bij opstart.
function devLoginHandler(devLogin: DevLogin, roles: Roles | undefined) {
  if (roles === undefined) throw new Error('createApp: devLogin vraagt roles (het rollenregister van de app)');
  const input = z.object({ rol: z.enum(roles.names) }).strict();
  return async (c: Context) => {
    const parsed = input.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) throw new AppError('VALIDATION');
    for (const cookie of await devLogin(parsed.data.rol, c.req.raw.headers)) {
      c.header('set-cookie', cookie, { append: true });
    }
    return c.body(null, 204);
  };
}

// Spec route-valkuilen, punt 2: corepaden (health, ready, auth, dev) staan vóór de app-routes, en een parameter of * als
// eerste segment vangt ze ook. Altijd, ook zonder ready, devLogin of files, zodat een route niet van de omgeving afhangt.
const RESERVED_FIRST_SEGMENTS: readonly string[] = ['health', 'ready', 'auth', 'dev', '*'];

function assertNotReserved(label: string, path: string): void {
  const first = path.split('/')[1] ?? '';
  if (RESERVED_FIRST_SEGMENTS.includes(first) || first.startsWith(':')) {
    throw new Error(
      `createApp: route ${label} botst met een corepad; het eerste segment mag geen health, ready, auth, dev, parameter of * zijn`,
    );
  }
}

// Spec route-valkuilen, punt 1: elke padparameter (ook met patroon) wordt ':'; een optionele parameter aan het eind telt
// als twee paden, met en zonder dat segment (Hono vangt met /x/:id? ook /x).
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
        throw new Error(`createApp: dubbele route ${label} (zelfde methode en pad als ${first})`);
      seen.set(key, label);
    }
  }
}

// Opstartcontroles: rate limits, alleen routes uit de kit, partnerroutes, dubbele en gereserveerde paden (spec
// route-valkuilen) en de bestandsgrenzen (AC-6: de melding noemt de sleutel).
function checkConfig<Services>(config: BaseConfig<Services>): void {
  const invalid = invalidRateLimits(config.rateLimits ?? RATE_LIMIT_MAX);
  if (invalid.length > 0) {
    throw new Error(
      `createApp: rate limit ${invalid.join(', ')} moet een geheel getal zijn van 1 t/m de harde grens uit core`,
    );
  }
  for (const route of config.routes ?? []) {
    if (!isRouteDef(route))
      throw new Error('createApp: alleen routes uit defineRoute of definePartnerRoute (ADR 0040)');
    assertPartnerRoute(route, config.integrations);
  }
  assertRoutePaths(config.routes ?? []);
  assertPrivacyConfig(config.privacy);
  const { files } = config;
  if (files === undefined) return;
  const keys = invalidFileLimits(files.limits, { hasStorage: files.service.available });
  if (keys.length > 0) {
    const pending = keys.includes('pendingTtlSeconds')
      ? ' (pendingTtlSeconds moet groter zijn dan uploadUrlTtlSeconds)'
      : '';
    throw new Error(
      `createApp: FILE_LIMITS ${keys.join(', ')} ongeldig: een positief geheel getal tot de harde grens uit core, allowedTypes niet leeg bij een adapter${pending}`,
    );
  }
}

// Vaste volgorde (framework §6): requestId, request-log (als log is meegegeven), secureHeaders, CSRF, bodyLimit, routes; één onError en notFound met alleen
// `{ code, requestId }`. Health (liveness) en ready (readiness) zijn de publieke uitzonderingen uit framework §3.
export function createApp(): App;
export function createApp<Services = undefined>(config: AppConfig<Services>): App;
export function createApp<Services>(config: BaseConfig<Services> & { readonly services?: Services } = {}): App {
  checkConfig(config);
  const routes = config.routes ?? [];
  const rateLimits = config.rateLimits ?? RATE_LIMIT_MAX;
  const fail = (c: Context, code: string) => c.json({ code, requestId: c.get('requestId') }, statusFor(code));
  const core: readonly string[] = coreErrorCodes;
  const isPublic = (code: string) => config.errors?.is(code) ?? core.includes(code);
  // Openbaar (spec release-versie, ADR 0049): de templateversie en, als de image hem meekreeg, de build-SHA.
  const health = {
    ok: true,
    version: TEMPLATE_VERSION,
    ...(config.build === undefined ? {} : { build: config.build }),
  };

  // De ID maakt de server altijd zelf (nooit uit X-Request-Id van de client): hij koppelt de request-log aan foutmeldingen
  // en straks aan auditregels (ADR 0051), dus een client mag hem niet kiezen of een bestaande nadoen.
  const app = new Hono()
    .basePath('/api')
    .use(requestId({ headerName: '' }))
    .use(async (c, next) => {
      c.header('X-Request-Id', c.get('requestId'));
      await next();
      // Ook auth geeft een eigen Response terug. Zet het API-cachebeleid op het uiteindelijke antwoord.
      c.header('Cache-Control', 'no-store');
    });
  if (config.log !== undefined) app.use(requestLog(config.log));
  app.use(secureHeaders());
  // De dev-route van de lokale opslag (ADR 0060 punt 6, framework §3): vóór CSRF en bodyLimit, met het ondertekende token als
  // bescherming; zijn fouten (AppError) maakt onError tot { code, requestId }. Alleen gemount met devRoute (APP_ENV=local of
  // test); zonder bestaat de route niet en geldt de gewone keten (CSRF, notFound), AC-2.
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
  return { fetch: async (request) => app.fetch(request) };
}
