import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { defineRoute } from '../../src/api/kit.ts';
import { defineContract } from '../../src/shared/contracts/kit.ts';
import type { AppRoute, RouteSample } from './fixtures.ts';

// sampleFor derives valid sample input from the zod schema (spec security-suite, "uuid" included). Unit test without a
// database: fixtures.ts and harness.ts read APP_ORIGIN on load, so stub first and then import dynamically.
let fixtures: typeof import('./fixtures.ts');
beforeAll(async () => {
  vi.stubEnv('APP_ORIGIN', 'http://localhost:5173');
  fixtures = await import('./fixtures.ts');
});
afterAll(() => {
  vi.unstubAllEnvs();
});

const uitkomst = z.null();

// sampleFor uses only route.contract; the handler is irrelevant here.
function routeMet(method: 'GET' | 'PATCH', path: `/${string}`, input: z.ZodObject): AppRoute {
  const route = defineRoute(
    defineContract({ method, path, input, output: uitkomst, permission: 'app.use' }),
    () => null,
  );
  return unsafeCast<AppRoute>(
    route,
    'sampleFor reads only route.contract; a test route does not have to be in the registry',
  );
}

// A throwing sampleFor becomes a failed assertion (not.toThrow), not a loose exception in the test body.
function sampleVan(route: AppRoute): RouteSample {
  let sample: RouteSample | undefined;
  expect(() => {
    sample = fixtures.sampleFor(route);
  }).not.toThrow();
  return sample ?? { params: {}, invoer: {} };
}

const uuidRoute = (): AppRoute =>
  routeMet('PATCH', '/samples/:id', z.object({ id: z.uuid(), eigenaarId: z.uuid() }).strict());

test('sampleFor does not throw on a route with a mandatory z.uuid() field', () => {
  expect(() => fixtures.sampleFor(uuidRoute())).not.toThrow();
});

test('sampleFor supplies a valid uuid for the path parameter :id', () => {
  const sample = sampleVan(uuidRoute());
  expect(z.safeParse(z.uuid(), sample.params['id']).success).toBe(true);
});

test('sampleFor supplies a valid uuid for a uuid body field, not in params', () => {
  const sample = sampleVan(uuidRoute());
  expect(z.safeParse(z.uuid(), sample.invoer['eigenaarId']).success).toBe(true);
  expect('eigenaarId' in sample.params).toBe(false);
  expect('id' in sample.invoer).toBe(false);
});

test('sampleFor supplies a uuid for a mandatory uuid query field on a GET without a body', () => {
  const route = routeMet('GET', '/samples', z.object({ eigenaarId: z.uuid() }).strict());
  const sample = sampleVan(route);
  expect(z.safeParse(z.uuid(), sample.invoer['eigenaarId']).success).toBe(true);
});

test('an optional uuid field stays out of the sample', () => {
  const route = routeMet('PATCH', '/samples/:id', z.object({ id: z.uuid(), ouderId: z.uuid().optional() }).strict());
  const sample = sampleVan(route);
  expect(z.safeParse(z.uuid(), sample.params['id']).success).toBe(true);
  expect('ouderId' in sample.invoer).toBe(false);
});

test.each([
  ['url', z.url()],
  ['ipv4', z.ipv4()],
])('an unknown string format (%s) still throws with the sample message', (format, schema) => {
  const route = routeMet('GET', '/samples', z.object({ bron: schema }).strict());
  expect(() => fixtures.sampleFor(route)).toThrow(
    `add a sample to test/security/app/resources.ts (string format '${format}')`,
  );
});
