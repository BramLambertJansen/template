import { z } from 'zod';
import type { Permissions } from './can.ts';
import type { RateLimitCategory } from './limits.ts';

// Route-contracten (framework §8 "Contract"; ADR 0040): methode, pad, input, output en permissie, zonder handler. Ze staan in
// src/shared, zodat de web-client ze kan lezen zonder iets uit src/api te importeren; de API koppelt er met defineRoute een
// handler aan.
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
  // Categorie van de rate limit (spec rate-limit); zonder: GET → lezen, anders schrijven. Uitzetten kan niet.
  readonly rateLimit?: RateLimitCategory;
}

export function rateLimitCategory(contract: Pick<Contract, 'method' | 'rateLimit'>): RateLimitCategory {
  return contract.rateLimit ?? (contract.method === 'GET' ? 'lezen' : 'schrijven');
}

function isStrict(schema: z.ZodObject): boolean {
  return schema.def.catchall?._zod.def.type === 'never';
}

// Spec route-valkuilen, punt 3: de client zet bij GET en DELETE elk veld met String(v) in de querystring en de server leest
// alleen strings. Een blad (geen optional, default, prefault, pipe of union): null als het kan, anders zijn soort.
function leafSoort(schema: z.core.$ZodType): string | null {
  if (schema instanceof z.core.$ZodString) return null;
  if (schema instanceof z.core.$ZodEnum)
    return Object.values(schema._zod.def.entries).every((v) => typeof v === 'string') ? null : 'enum';
  if (schema instanceof z.core.$ZodLiteral)
    return schema._zod.def.values.every((v) => typeof v === 'string') ? null : 'literal';
  if (schema instanceof z.core.$ZodNumber && schema._zod.def.coerce) return null;
  if (schema instanceof z.core.$ZodBoolean && schema._zod.def.coerce) return 'coerce.boolean';
  return schema._zod.def.type;
}

// De soort van het eerste knooppunt dat niet als querystring kan, of null: pakt optional, default en prefault uit, volgt
// de opties van een union in volgorde en de invoerkant van een pipe.
function querySoort(schema: z.core.$ZodType): string | null {
  if (
    schema instanceof z.core.$ZodOptional ||
    schema instanceof z.core.$ZodDefault ||
    schema instanceof z.core.$ZodPrefault
  )
    return querySoort(schema._zod.def.innerType);
  if (schema instanceof z.core.$ZodPipe) return querySoort(schema._zod.def.in);
  if (!(schema instanceof z.core.$ZodUnion)) return leafSoort(schema);
  for (const option of schema._zod.def.options) {
    const soort = querySoort(option);
    if (soort !== null) return soort;
  }
  return null;
}

function assertQueryInput(contract: Pick<Contract, 'method' | 'path' | 'input'>): void {
  if (contract.method !== 'GET' && contract.method !== 'DELETE') return;
  for (const veld of Object.keys(contract.input.shape)) {
    const schema: unknown = contract.input.shape[veld];
    if (!(schema instanceof z.core.$ZodType)) continue;
    const soort = querySoort(schema);
    if (soort === null) continue;
    throw new Error(
      `${contract.method} ${contract.path}: queryveld '${veld}' kan niet als querystring (${soort}); gebruik z.string(), z.enum(), z.coerce.number() of z.stringbool()`,
    );
  }
}

// Input is altijd .strict() (AGENTS.md: onbekende velden zijn een fout); het pad begint met / en bevat geen /api; GET- en
// DELETE-velden kunnen als querystring (spec route-valkuilen, punt 3).
export function createContracts<Permission extends string>(permissions: Permissions<Permission>) {
  return {
    defineContract: <const M extends Method, const P extends `/${string}`, I extends z.ZodObject, O extends z.ZodType>(
      contract: Contract<M, P, I, O, Permission>,
    ): Contract<M, P, I, O, Permission> => {
      if (!isStrict(contract.input)) throw new Error(`${contract.method} ${contract.path}: input moet .strict() zijn`);
      if (contract.path.startsWith('/api'))
        throw new Error(`${contract.path}: pad zonder /api (createApp zet dat ervoor)`);
      if (!permissions.names.includes(contract.permission)) {
        throw new Error(`${contract.method} ${contract.path}: onbekende permissie '${contract.permission}'`);
      }
      assertQueryInput(contract);
      return Object.freeze({ ...contract });
    },
  };
}
