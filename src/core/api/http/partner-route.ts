import type { Context } from 'hono';
import { rateLimitCategory, type Contract } from '../../shared/contract.ts';
import type { AuthGateway, SessionInfo } from '../auth/auth.ts';
import { createAuditFn } from '../db/audit.ts';
import type { ActorRole, RateLimit, WithUser } from '../db/types.ts';
import { AppError } from '../errors.ts';
import { readSwitch, type Integrations } from '../integrations/index.ts';
import { timeDatabase } from '../obs/request-log.ts';
import { guardWithUser } from '../outbound/index.ts';
import { privacyUnavailable } from '../privacy/index.ts';
import type { RouteActor, RouteDef } from '../route/kit.ts';
import { createRouteEffects } from './route-effects.ts';

// The path of a route with a partner step (spec partnerstap, ADR 0077 points 3 and 7). createApp does step 1 (session,
// raw input) and hands over here:
// 2. first withUser, read-only, with the rate limit: input, role, permission and MFA, then load and readSwitch;
// 3. call outside every transaction and outside the marker (no connection held during the call);
// 4. the session again (deactivating or blocking leaves the role in place; withUser reads only user_roles);
// 5. second withUser without rate limit: role and permission again, the handler with ctx.partner, the output check.
// Errors: an AppError (also UPSTREAM_* from the client) goes to the outside unchanged; everything else becomes
// INTERNAL_ERROR in onError. The kit translates nothing itself and adds no timeout of its own.

type Route<Services> = RouteDef<Contract, Services>;
type Step<Services> = NonNullable<Route<Services>['partner']>;
// The parsed input as the handler expects it (z.output of the contract).
type ParsedInput<Services> = Parameters<Step<Services>['handler']>[0]['input'];

export interface PartnerRequest<Services> {
  readonly auth: AuthGateway;
  readonly withUser: WithUser;
  readonly session: SessionInfo;
  // Raw input plus path parameters, not yet parsed: parsing happens in the first transaction, after the count.
  readonly rawInput: () => unknown;
  readonly services: Services;
  readonly rateLimit: RateLimit;
}

interface Run<Services> {
  readonly c: Context;
  readonly route: Route<Services>;
  readonly step: Step<Services>;
  readonly request: PartnerRequest<Services>;
}

// Role and permission (incl. MFA) as in the normal route: no role in user_roles = no access (framework §6).
export function authorize<Services>(route: Route<Services>, session: SessionInfo, role: ActorRole['role']): RouteActor {
  if (role === null) throw new AppError('FORBIDDEN');
  // A long session never holds for an admin role, whenever that role came (spec stay-signed-in).
  if (session.staySignedIn === true && route.roles.isBeheer(role)) throw new AppError('UNAUTHENTICATED');
  const decision = route.check({ role, sessionStrength: session.sessionStrength });
  if (!decision.ok) throw new AppError(decision.code);
  return { ...session, twoFactorEnabled: session.twoFactorEnabled === true, role };
}

// Step 2: read-only, one count per request; the connection goes back to the pool before the call.
function loadStep<Services>({ c, route, step, request }: Run<Services>) {
  const { session } = request;
  return timeDatabase(c.get('requestFacts'), () =>
    guardWithUser(request.withUser)(
      { userId: session.userId, sessionStrength: session.sessionStrength },
      async (tx, { role }) => {
        // First the input (VALIDATION before FORBIDDEN), then role and permission, then load, then the switch.
        const parsed = route.contract.input.safeParse(request.rawInput());
        if (!parsed.success) throw new AppError('VALIDATION');
        const actor = authorize(route, session, role);
        const loaded = await step.load({ input: parsed.data, actor, tx });
        const reading = await readSwitch(tx, step.integration);
        return { input: parsed.data, actor, loaded, reading };
      },
      { readOnly: true, rateLimit: request.rateLimit, requestId: c.get('requestId') },
    ),
  );
}

// Step 4: the session again; no session or another user is UNAUTHENTICATED, without a second transaction.
async function refreshSession<Services>({ c, request }: Run<Services>): Promise<SessionInfo> {
  const { session, setCookie } = await request.auth.getSession(c.req.raw.headers);
  for (const cookie of setCookie) c.header('set-cookie', cookie, { append: true });
  if (session === null || session.userId !== request.session.userId) throw new AppError('UNAUTHENTICATED');
  return session;
}

// Step 5: without rate limit, read-only only for GET; afterCommit and afterRollback as in a normal route.
function handlerStep<Services>(
  run: Run<Services>,
  session: SessionInfo,
  before: { input: ParsedInput<Services>; partner: unknown },
) {
  const { c, route, step, request } = run;
  const { contract } = route;
  const requestId = c.get('requestId');
  const effects = createRouteEffects({ requestId, route: `${contract.method} /api${contract.path}` });
  return effects.run(() =>
    timeDatabase(c.get('requestFacts'), () =>
      guardWithUser(request.withUser)(
        { userId: session.userId, sessionStrength: session.sessionStrength },
        async (tx, { role }) => {
          const actor = authorize(route, session, role);
          const result = await step.handler({
            input: before.input,
            actor,
            tx,
            services: request.services,
            audit: createAuditFn(tx, route.audit),
            headers: c.req.raw.headers,
            afterCommit: effects.afterCommit,
            afterRollback: effects.afterRollback,
            privacy: privacyUnavailable,
            partner: before.partner,
          });
          // An output that does not fit the contract is a bug: INTERNAL_ERROR, never the data.
          return contract.output.parse(result);
        },
        { readOnly: contract.method === 'GET', requestId, onTransactionOutcome: effects.onTransactionOutcome },
      ),
    ),
  );
}

export async function runPartnerRoute<Services>(
  c: Context,
  route: Route<Services>,
  request: PartnerRequest<Services>,
): Promise<unknown> {
  const step = route.partner;
  if (step === undefined) throw new Error('runPartnerRoute: only for routes from definePartnerRoute');
  const run: Run<Services> = { c, route, step, request };
  const { input, actor, loaded, reading } = await loadStep(run);
  // Step 3: outside every transaction and outside the marker; requestId = X-Request-Id.
  const partner = await step.call({
    input,
    actor,
    loaded,
    reading,
    requestId: c.get('requestId'),
    services: request.services,
  });
  const session = await refreshSession(run);
  return handlerStep(run, session, { input, partner });
}

// Startup (createApp): a partner route needs rateLimit 'expensive' and an integration from the registry.
export function assertPartnerRoute<Services>(route: Route<Services>, integrations: Integrations | undefined): void {
  const { partner, contract } = route;
  if (partner === undefined) return;
  const where = `createApp: ${contract.method} ${contract.path}`;
  if (rateLimitCategory(contract) !== 'expensive') {
    throw new Error(`${where}: route with partner step needs rateLimit: 'expensive' (ADR 0077, spec partnerstap)`);
  }
  if (integrations === undefined) {
    throw new Error(`${where}: route with partner step needs integrations (the integration registry)`);
  }
  if (!integrations.has(partner.integration)) {
    throw new Error(
      `${where}: integration '${partner.integration}' is not in the registry of integrations (spec koppelingsregister)`,
    );
  }
}
