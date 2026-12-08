import type { Context } from 'hono';
import type { Contract } from '../../shared/contract.ts';
import type { SessionInfo } from '../auth/auth.ts';
import { createAuditFn } from '../db/audit.ts';
import type { RateLimit, WithUser } from '../db/types.ts';
import { AppError } from '../errors.ts';
import { timeDatabase } from '../obs/request-log.ts';
import { guardWithUser } from '../outbound/index.ts';
import { privacyUnavailable } from '../privacy/index.ts';
import type { RouteDef } from '../route/kit.ts';
import { authorize } from './partner-route.ts';
import { createRouteEffects } from './route-effects.ts';
import { logUnexpectedError } from './safe-error-log.ts';

// The path of a route with prepare (spec bestandsopslag, "Route kit in twee fasen", OV-20; src/core/api/db stays
// unchanged). createApp does step 1 (session, raw input) and hands over here:
// 2. first withUser with an empty work: only the rate limit counts (RATE_LIMITED);
// 3. input validation outside the database (VALIDATION);
// 4. prepare without an open transaction and without a connection; an error is kept as a value (kit.ts, bindPrepare);
// 5. second withUser without rate limit: role, permission and MFA, then the handler with ctx.prepared, then the
//    output check.
// The extra empty transaction is a deliberate cost and applies only to routes with prepare.

type Route<Services> = RouteDef<Contract, Services>;

export interface PreparedRequest<Services> {
  readonly withUser: WithUser;
  readonly session: SessionInfo;
  // Raw input plus path parameters; parsing happens after the count (an invalid request counts too).
  readonly rawInput: () => unknown;
  readonly services: Services;
  readonly rateLimit: RateLimit;
}

export async function runPreparedRoute<Services>(
  c: Context,
  route: Route<Services>,
  request: PreparedRequest<Services>,
): Promise<unknown> {
  const { prepare, contract } = route;
  if (prepare === undefined) throw new Error('runPreparedRoute: alleen voor routes met prepare');
  const { session, services } = request;
  const requestId = c.get('requestId');
  const actor = { userId: session.userId, sessionStrength: session.sessionStrength };
  const withUser = guardWithUser(request.withUser);
  await timeDatabase(c.get('requestFacts'), () =>
    withUser(actor, () => Promise.resolve(), { readOnly: true, rateLimit: request.rateLimit, requestId }),
  );
  const parsed = contract.input.safeParse(request.rawInput());
  if (!parsed.success) throw new AppError('VALIDATION');
  const bound = await prepare({ input: parsed.data, actor, services });
  const routeName = `${contract.method} /api${contract.path}`;
  const effects = createRouteEffects({ requestId, route: routeName });
  try {
    return await handlerStep(c, route, { request, bound, effects, input: parsed.data });
  } finally {
    // An unexpected prepare error the handler did not claim does not vanish silently (only the fixed allowlist).
    const lost = bound.unclaimedError();
    if (lost !== null)
      logUnexpectedError({ requestId, route: routeName, label: 'route: fout uit prepare niet opgehaald' }, lost.error);
  }
}

interface HandlerStep<Services> {
  readonly request: PreparedRequest<Services>;
  readonly bound: Awaited<ReturnType<NonNullable<Route<Services>['prepare']>>>;
  readonly effects: ReturnType<typeof createRouteEffects>;
  // The validated input (z.output of the contract), as the handler expects it.
  readonly input: Parameters<HandlerStep<Services>['bound']['handler']>[0]['input'];
}

// Step 5: second withUser without rate limit; role, permission and MFA before the handler.
function handlerStep<Services>(c: Context, route: Route<Services>, step: HandlerStep<Services>): Promise<unknown> {
  const { request, bound, effects } = step;
  const { session, services } = request;
  const { contract } = route;
  const requestId = c.get('requestId');
  const actor = { userId: session.userId, sessionStrength: session.sessionStrength };
  return effects.run(() =>
    timeDatabase(c.get('requestFacts'), () =>
      guardWithUser(request.withUser)(
        actor,
        async (tx, { role }) => {
          // Role, permission and MFA before the handler: an error from prepare comes out only through ctx.prepared().
          const routeActor = authorize(route, session, role);
          const result = await bound.handler({
            input: step.input,
            actor: routeActor,
            tx,
            services,
            audit: createAuditFn(tx, route.audit),
            headers: c.req.raw.headers,
            afterCommit: effects.afterCommit,
            afterRollback: effects.afterRollback,
            privacy: privacyUnavailable,
          });
          // An output that does not fit the contract is a bug: INTERNAL_ERROR, never the data.
          return contract.output.parse(result);
        },
        { readOnly: contract.method === 'GET', requestId, onTransactionOutcome: effects.onTransactionOutcome },
      ),
    ),
  );
}
