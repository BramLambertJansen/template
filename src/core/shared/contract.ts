import { z } from 'zod';
import type { Permissions } from './can.ts';
import type { RateLimitCategory } from './limits.ts';

// Route contracts (framework §8 "Contract"; ADR 0040): method, path, input, output and permission, without a handler. They
// live in src/shared, so the web client can read them without importing anything from src/api; the API attaches a handler
// to them with defineRoute.
export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface Contract<
  M extends Method = Method,
  P extends string = string,
  I extends z.ZodObject = z.ZodObject,
  O extends z.ZodType = z.ZodType,
  Permission extends string = string,
> {
  readonly method: M;
  readonly path: P;
  readonly input: I;
  readonly output: O;
  readonly permission: Permission;
  // Rate limit category (spec rate-limit); without one: GET → lezen, otherwise schrijven. It cannot be turned off.
  readonly rateLimit?: RateLimitCategory;
}

export function rateLimitCategory(contract: Pick<Contract, 'method' | 'rateLimit'>): RateLimitCategory {
  return contract.rateLimit ?? (contract.method === 'GET' ? 'lezen' : 'schrijven');
}

function isStrict(schema: z.ZodObject): boolean {
  return schema.def.catchall?._zod.def.type === 'never';
}

// Spec route-valkuilen, point 3: for GET and DELETE the client puts every field into the query string with String(v) and the
// server reads only strings. A leaf (no optional, default, prefault, pipe or union): null if it fits, otherwise its kind.
function leafKind(schema: z.core.$ZodType): string | null {
  if (schema instanceof z.core.$ZodString) return null;
  if (schema instanceof z.core.$ZodEnum)
    return Object.values(schema._zod.def.entries).every((v) => typeof v === 'string') ? null : 'enum';
  if (schema instanceof z.core.$ZodLiteral)
    return schema._zod.def.values.every((v) => typeof v === 'string') ? null : 'literal';
  if (schema instanceof z.core.$ZodNumber && schema._zod.def.coerce) return null;
  if (schema instanceof z.core.$ZodBoolean && schema._zod.def.coerce) return 'coerce.boolean';
  return schema._zod.def.type;
}

// The kind of the first node that cannot be a query string, or null: unwraps optional, default and prefault, follows the
// options of a union in order and the input side of a pipe.
function queryKind(schema: z.core.$ZodType): string | null {
  if (
    schema instanceof z.core.$ZodOptional ||
    schema instanceof z.core.$ZodDefault ||
    schema instanceof z.core.$ZodPrefault
  )
    return queryKind(schema._zod.def.innerType);
  if (schema instanceof z.core.$ZodPipe) return queryKind(schema._zod.def.in);
  if (!(schema instanceof z.core.$ZodUnion)) return leafKind(schema);
  for (const option of schema._zod.def.options) {
    const kind = queryKind(option);
    if (kind !== null) return kind;
  }
  return null;
}

function assertQueryInput(contract: Pick<Contract, 'method' | 'path' | 'input'>): void {
  if (contract.method !== 'GET' && contract.method !== 'DELETE') return;
  for (const field of Object.keys(contract.input.shape)) {
    const schema: unknown = contract.input.shape[field];
    if (!(schema instanceof z.core.$ZodType)) continue;
    const kind = queryKind(schema);
    if (kind === null) continue;
    throw new Error(
      `${contract.method} ${contract.path}: query field '${field}' cannot be a query string (${kind}); use z.string(), z.enum(), z.coerce.number() or z.stringbool()`,
    );
  }
}

// Input is always .strict() (AGENTS.md: unknown fields are an error); the path starts with / and contains no /api; GET and
// DELETE fields fit in a query string (spec route-valkuilen, point 3).
// Only `names` is read, so a constant contract of a core module needs no table of the app (ADR 0124).
export function createContracts<Permission extends string>(permissions: Pick<Permissions<Permission>, 'names'>) {
  return {
    defineContract: <const M extends Method, const P extends `/${string}`, I extends z.ZodObject, O extends z.ZodType>(
      contract: Contract<M, P, I, O, Permission>,
    ): Contract<M, P, I, O, Permission> => {
      if (!isStrict(contract.input)) throw new Error(`${contract.method} ${contract.path}: input must be .strict()`);
      if (contract.path.startsWith('/api'))
        throw new Error(`${contract.path}: path without /api (createApp puts that in front)`);
      if (!permissions.names.includes(contract.permission)) {
        throw new Error(`${contract.method} ${contract.path}: unknown permission '${contract.permission}'`);
      }
      assertQueryInput(contract);
      return Object.freeze({ ...contract });
    },
  };
}
