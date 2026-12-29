import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { defineRoute } from '../../src/api/kit.ts';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { defineContract } from '../../src/shared/contracts/kit.ts';
import type { AppRoute } from './fixtures.ts';

// A field that may be null in the input of a route (spec security-suite, issue #1929): the suite derives its sample and its
// wrong value from the schema under `nullable`. Unit test without a database: fixtures.ts reads APP_ORIGIN on load, so stub
// first and then import dynamically.
let fixtures: typeof import('./fixtures.ts');
beforeAll(async () => {
  vi.stubEnv('APP_ORIGIN', 'http://localhost:5173');
  fixtures = await import('./fixtures.ts');
});
afterAll(() => {
  vi.unstubAllEnvs();
});

// Only a body: a contract refuses a nullable field in a query string.
function routeWith(field: z.ZodType): AppRoute {
  const input = z.object({ note: field }).strict();
  return unsafeCast<AppRoute>(
    defineRoute(
      defineContract({ method: 'POST', path: '/samples', input, output: z.null(), permission: 'app.use' }),
      () => null,
    ),
    'the fixtures read only route.contract; a test route does not have to be in the registry',
  );
}

const UNKNOWN_TYPE = 'add a sample to test/security/app/resources.ts';

test.each([
  { type: 'text', field: z.string().min(3).max(5).nullable(), sample: 'secur' },
  { type: 'number', field: z.number().min(7).nullable(), sample: 7 },
  { type: 'boolean', field: z.boolean().nullable(), sample: true },
  { type: 'enum', field: z.enum(['low', 'high']).nullable(), sample: 'low' },
])('a nullable field gets a real sample value, not null: $type', ({ field, sample }) => {
  expect(fixtures.sampleFor(routeWith(field)).invoer).toStrictEqual({ note: sample });
});

test.each([
  { type: 'text', field: z.string().nullable() },
  { type: 'number', field: z.number().nullable() },
  { type: 'boolean', field: z.boolean().nullable() },
  { type: 'enum', field: z.enum(['low', 'high']).nullable() },
])('a nullable field gets a wrong value that its schema refuses: $type', ({ field }) => {
  const wrong = fixtures.onjuisteVelden(routeWith(field));

  expect(wrong).toHaveLength(1);
  expect(field.parse(null)).toBeNull();
  expect(() => field.parse(wrong[0]?.waarde)).toThrow(z.ZodError);
});

test.each([
  { order: 'nullable, optional', field: z.string().nullable().optional() },
  { order: 'optional, nullable', field: z.string().optional().nullable() },
  { order: 'nullable, default', field: z.string().nullable().default('x') },
  { order: 'default, nullable', field: z.string().default('x').nullable() },
  { order: 'nullable, transform', field: z.string().nullable().transform(String) },
])('nullable combined with optional, default or a transform is unwrapped in every order: $order', ({ field }) => {
  const wrong = fixtures.onjuisteVelden(routeWith(field));

  expect(wrong).toHaveLength(1);
  expect(() => field.parse(wrong[0]?.waarde)).toThrow(z.ZodError);
});

test('a mandatory nullable field counts as mandatory', () => {
  expect(fixtures.verplichteVelden(routeWith(z.string().nullable()))).toStrictEqual(['note']);
  expect(fixtures.verplichteVelden(routeWith(z.string().nullable().optional()))).toStrictEqual([]);
});

test.each([
  { type: 'object', field: z.object({ a: z.string() }).nullable() },
  { type: 'array', field: z.array(z.string()).nullable() },
])('a nullable field of a type the suite does not know still asks for a sample: $type', ({ type, field }) => {
  const message = `${UNKNOWN_TYPE} (field 'note', type '${type}')`;

  expect(() => fixtures.sampleFor(routeWith(field))).toThrow(message);
  expect(() => fixtures.onjuisteVelden(routeWith(field))).toThrow(message);
});
