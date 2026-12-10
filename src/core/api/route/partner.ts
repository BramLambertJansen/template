import type { AuditActions } from '../../shared/audit.ts';
import type { Method } from '../../shared/contract.ts';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import type { Tx } from '../db/types.ts';
import type { SwitchReading } from '../integrations/index.ts';
import { handlerContext, type HandlerContext, type RouteActor } from './context.ts';

// The partner step (spec partnerstap, ADR 0077 points 3 and 7): a route reads a partner on request between two
// withUser transactions. createApp runs the steps in src/core/api/http/partner-route.ts.

export interface PartnerLoadContext<Input> {
  readonly input: Input;
  readonly actor: RouteActor;
  readonly tx: Tx;
}

export interface PartnerCallContext<Input, Services, Loaded> {
  readonly input: Input;
  readonly actor: RouteActor;
  readonly loaded: Loaded;
  readonly reading: SwitchReading;
  // The requestId of the request (X-Request-Id), for the outbound client.
  readonly requestId: string;
  readonly services: Services;
}

export interface PartnerStep<Input, Services, Loaded, Result> {
  // Name from the integration registry (spec koppelingsregister); createApp refuses an unknown one at startup.
  readonly integration: string;
  // First withUser, read-only: only what the call needs, and the check on existence and owner of a resource
  // from the input (NOT_FOUND before the call). Optional; without it loaded is undefined.
  readonly load?: (ctx: PartnerLoadContext<Input>) => Promise<Loaded>;
  // Without a transaction and without a connection; the call itself through an IntegrationClient with `reading`.
  readonly call: (ctx: PartnerCallContext<Input, Services, Loaded>) => Promise<Result>;
}

// The handler of a partner route: HandlerContext (for GET without audit, spec route-valkuilen) plus the call outcome.
export type PartnerHandlerContext<
  M extends Method,
  Input,
  Services,
  Result,
  Audit extends AuditActions = AuditActions,
> = HandlerContext<M, Input, Services, Audit> & { readonly partner: Result };

// RouteDef.partner: the step without types for Loaded and Result, so createApp keeps one route type.
export interface PartnerDef<Input, Output, Services> {
  readonly integration: string;
  readonly load: (ctx: PartnerLoadContext<Input>) => Promise<unknown>;
  readonly call: (ctx: PartnerCallContext<Input, Services, unknown>) => Promise<unknown>;
  readonly handler: (ctx: PartnerHandlerContext<Method, Input, Services, unknown>) => Output | Promise<Output>;
}

// Wraps call and the handler; only here do loaded and partner come back in their type (KAN-7). With a GET contract
// handlerContext removes audit from the context before the call (spec route-valkuilen, point 4).
export function partnerDef<Input, Output, Services, Loaded, Result, Audit extends AuditActions>(
  method: Method,
  step: PartnerStep<Input, Services, Loaded, Result>,
  handler: (ctx: PartnerHandlerContext<'GET', Input, Services, Result, Audit>) => Output | Promise<Output>,
): PartnerDef<Input, Output, Services> {
  const { load } = step;
  return {
    integration: step.integration,
    load: load ?? (() => Promise.resolve(undefined)),
    call: (ctx) =>
      step.call({
        ...ctx,
        loaded: unsafeCast<Loaded>(
          ctx.loaded,
          'comes from load of the same definePartnerRoute; RouteDef stores it without a type',
        ),
      }),
    handler: (ctx) =>
      handler({
        ...handlerContext(method, ctx),
        partner: unsafeCast<Result>(
          ctx.partner,
          'comes from call of the same definePartnerRoute; RouteDef stores it without a type',
        ),
      }),
  };
}
