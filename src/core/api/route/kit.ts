import type { z } from 'zod';
import type { CanActor, Decision, PermissionCheck } from '../../shared/can.ts';
import type { AuditActions, AuditFn } from '../../shared/audit.ts';
import type { Contract, Method } from '../../shared/contract.ts';
import type { Roles } from '../../shared/roles.ts';
import { handlerContext, type HandlerContext, type PrepareContext, type RouteContext } from './context.ts';
import { AppError } from '../errors.ts';
import { partnerDef, type PartnerDef, type PartnerHandlerContext, type PartnerStep } from './partner.ts';

// defineRoute and definePartnerRoute (framework §1, §6; ADR 0040): the only ways to make a route. createApp
// accepts only what comes from here (ROUTE), parses the input, takes the actor from the session, runs everything in one
// withUser transaction (with a partner step: two, spec partnerstap) and checks the permission and the output.
export const ROUTE: unique symbol = Symbol('defineRoute');

export type { AuditFn };
export type { HandlerContext, PrepareContext, RouteActor, RouteContext } from './context.ts';
export type { PartnerStep } from './partner.ts';

export interface RouteDef<C extends Contract = Contract, Services = unknown> {
  readonly [ROUTE]: true;
  readonly contract: C;
  readonly check: (actor: CanActor) => Decision;
  // The role registry of the permission table the route was made with (spec account-module, AC-31).
  readonly roles: Roles;
  // The audit actions of the app the route was made with; createApp builds ctx.audit with them.
  readonly audit: AuditActions;
  // With a GET contract without audit (spec route-valkuilen, point 4); with a broad Contract (createApp) the full
  // RouteContext.
  readonly handler: (
    ctx: HandlerContext<C['method'], z.output<C['input']>, Services>,
  ) => z.input<C['output']> | Promise<z.input<C['output']>>;
  // Only with defineRoute with prepare (spec bestandsopslag, "Route kit in twee fasen"): runs outside every transaction
  // and returns the handler with ctx.prepared bound in it; an error from prepare is kept, never thrown. createApp
  // then calls that handler instead of `handler` (src/core/api/http/prepare-route.ts).
  readonly prepare?: (
    ctx: PrepareContext<z.output<C['input']>, Services>,
  ) => Promise<BoundPrepare<RouteContext<z.output<C['input']>, Services>, z.input<C['output']>>>;
  // Only with definePartnerRoute (spec partnerstap): createApp picks the path of src/core/api/http/partner-route.ts.
  readonly partner?: PartnerDef<z.output<C['input']>, z.input<C['output']>, Services>;
}

// The handler of a route with prepare runs through route.prepare; createApp never calls this one.
function prepareOnly(): never {
  throw new Error('defineRoute: the handler of a route with prepare runs only through prepare (createApp)');
}

// The handler of a partner route runs through route.partner; createApp never calls this one.
function partnerOnly(): never {
  throw new Error('definePartnerRoute: the handler runs only through the partner step (createApp)');
}

// ctx.prepared(): the value from prepare, or only here the kept error (role, permission, MFA and own-row check come
// first).
export interface Prepared<Result> {
  readonly prepared: () => Promise<Result>;
}

export interface RouteOptions<Input, Services, Result> {
  readonly prepare: (ctx: PrepareContext<Input, Services>) => Promise<Result>;
}

// The handler with ctx.prepared bound, and after the request the error from prepare that nobody picked up and is no
// AppError (createApp logs it; an AppError not picked up stays silent).
export interface BoundPrepare<Ctx, Output> {
  readonly handler: (ctx: Ctx) => Output | Promise<Output>;
  readonly unclaimedError: () => { readonly error: unknown } | null;
}

type Settled<Result> = { readonly ok: true; readonly value: Result } | { readonly ok: false; readonly error: unknown };

// The implementation side: a handler that does not need audit (HandlerContext<'GET'>). The overloads of
// defineRoute and definePartnerRoute give the app the context per method; handlerContext makes the value fit it.
type AnyHandler<Input, Services, Audit extends AuditActions, Extra, Output> = (
  ctx: HandlerContext<'GET', Input, Services, Audit> & Extra,
) => Output | Promise<Output>;

// Runs prepare and keeps the outcome; returns the handler with ctx.prepared bound to that outcome.
function bindPrepare<Input, Services, Audit extends AuditActions, Result, Output>(
  method: Method,
  options: RouteOptions<Input, Services, Result>,
  handler: AnyHandler<Input, Services, Audit, Prepared<Result>, Output>,
) {
  return async (ctx: PrepareContext<Input, Services>) => {
    const settled: Settled<Result> = await Promise.resolve()
      .then(() => options.prepare(ctx))
      .then(
        (value) => ({ ok: true as const, value }),
        (error: unknown) => ({ ok: false as const, error }),
      );
    let claimed = false;
    const prepared = (): Promise<Result> =>
      Promise.resolve().then(() => {
        claimed = true;
        if (!settled.ok) throw settled.error;
        return settled.value;
      });
    return {
      handler: (routeCtx: RouteContext<Input, Services>) => handler({ ...handlerContext(method, routeCtx), prepared }),
      unclaimedError: () =>
        settled.ok || claimed || settled.error instanceof AppError ? null : { error: settled.error },
    };
  };
}

export function isRouteDef(value: unknown): value is RouteDef {
  return typeof value === 'object' && value !== null && ROUTE in value;
}

interface KitConfig<Permission extends string, Audit extends AuditActions> {
  readonly permissions: PermissionCheck<Permission>;
  readonly audit: Audit;
}

function createDefineRoute<Permission extends string, Services, Audit extends AuditActions>(
  config: KitConfig<Permission, Audit>,
) {
  // Without options the route behaves as before (one withUser); with prepare it runs in two phases. The handler gets
  // HandlerContext: for GET without audit (spec route-valkuilen, point 4).
  function defineRoute<const M extends Method, const P extends string, I extends z.ZodObject, O extends z.ZodType>(
    contract: Contract<M, P, I, O, Permission>,
    handler: (ctx: HandlerContext<M, z.output<I>, Services, Audit>) => z.input<O> | Promise<z.input<O>>,
  ): RouteDef<Contract<M, P, I, O, Permission>, Services>;
  function defineRoute<
    const M extends Method,
    const P extends string,
    I extends z.ZodObject,
    O extends z.ZodType,
    Result,
  >(
    contract: Contract<M, P, I, O, Permission>,
    handler: (
      ctx: HandlerContext<M, z.output<I>, Services, Audit> & Prepared<Result>,
    ) => z.input<O> | Promise<z.input<O>>,
    options: RouteOptions<z.output<I>, Services, Result>,
  ): RouteDef<Contract<M, P, I, O, Permission>, Services>;
  function defineRoute<
    const M extends Method,
    const P extends string,
    I extends z.ZodObject,
    O extends z.ZodType,
    Result,
  >(
    // A union of the two overloads: the length tells them apart without a cast. The handler has the narrowest context
    // here (AnyHandler); handlerContext gives it, for every method, what the overload promised.
    ...args:
      | [Contract<M, P, I, O, Permission>, AnyHandler<z.output<I>, Services, Audit, unknown, z.input<O>>]
      | [
          Contract<M, P, I, O, Permission>,
          AnyHandler<z.output<I>, Services, Audit, Prepared<Result>, z.input<O>>,
          RouteOptions<z.output<I>, Services, Result>,
        ]
  ): RouteDef<Contract<M, P, I, O, Permission>, Services> {
    const contract = args[0];
    const base = {
      [ROUTE]: true as const,
      contract,
      check: (actor: CanActor) => config.permissions.check(actor, contract.permission),
      roles: config.permissions.roles,
      audit: config.audit,
    };
    if (args.length === 2) {
      const handler = args[1];
      return { ...base, handler: (ctx) => handler(handlerContext(contract.method, ctx)) };
    }
    return { ...base, handler: prepareOnly, prepare: bindPrepare(contract.method, args[2], args[1]) };
  }
  return defineRoute;
}

// Spec partnerstap: Loaded follows from load (without load undefined), Result from call; the handler gets ctx.partner
// and PartnerHandlerContext: for GET without audit (spec route-valkuilen, point 4).
function createDefinePartnerRoute<Permission extends string, Services, Audit extends AuditActions>(
  config: KitConfig<Permission, Audit>,
) {
  function definePartnerRoute<
    const M extends Method,
    const P extends string,
    I extends z.ZodObject,
    O extends z.ZodType,
    Result,
    Loaded = undefined,
  >(
    contract: Contract<M, P, I, O, Permission>,
    partner: PartnerStep<z.output<I>, Services, Loaded, Result>,
    handler: (ctx: PartnerHandlerContext<M, z.output<I>, Services, Result, Audit>) => z.input<O> | Promise<z.input<O>>,
  ): RouteDef<Contract<M, P, I, O, Permission>, Services>;
  // The implementation takes the narrowest context (see defineRoute); partnerDef gives it per method what the overload
  // promised.
  function definePartnerRoute<
    const M extends Method,
    const P extends string,
    I extends z.ZodObject,
    O extends z.ZodType,
    Result,
    Loaded = undefined,
  >(
    contract: Contract<M, P, I, O, Permission>,
    partner: PartnerStep<z.output<I>, Services, Loaded, Result>,
    handler: (
      ctx: PartnerHandlerContext<'GET', z.output<I>, Services, Result, Audit>,
    ) => z.input<O> | Promise<z.input<O>>,
  ): RouteDef<Contract<M, P, I, O, Permission>, Services> {
    return {
      [ROUTE]: true,
      contract,
      check: (actor) => config.permissions.check(actor, contract.permission),
      roles: config.permissions.roles,
      audit: config.audit,
      handler: partnerOnly,
      partner: partnerDef(contract.method, partner, handler),
    };
  }
  return definePartnerRoute;
}

export function createRouteKit<
  Permission extends string,
  Services = unknown,
  Audit extends AuditActions = AuditActions,
>(config: KitConfig<Permission, Audit>) {
  return {
    defineRoute: createDefineRoute<Permission, Services, Audit>(config),
    definePartnerRoute: createDefinePartnerRoute<Permission, Services, Audit>(config),
  };
}
