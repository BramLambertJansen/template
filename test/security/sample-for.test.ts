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
    'sampleFor leest alleen route.contract; een testroute hoeft niet in het register te staan',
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
  routeMet('PATCH', '/voorbeelden/:id', z.object({ id: z.uuid(), eigenaarId: z.uuid() }).strict());

test('sampleFor gooit niet op een route met een verplicht z.uuid()-veld', () => {
  expect(() => fixtures.sampleFor(uuidRoute())).not.toThrow();
});

test('sampleFor levert een geldige uuid voor de padparameter :id', () => {
  const sample = sampleVan(uuidRoute());
  expect(z.safeParse(z.uuid(), sample.params['id']).success).toBe(true);
});

test('sampleFor levert een geldige uuid voor een uuid-bodyveld, niet in params', () => {
  const sample = sampleVan(uuidRoute());
  expect(z.safeParse(z.uuid(), sample.invoer['eigenaarId']).success).toBe(true);
  expect('eigenaarId' in sample.params).toBe(false);
  expect('id' in sample.invoer).toBe(false);
});

test('sampleFor levert een uuid voor een verplicht uuid-queryveld op een GET zonder body', () => {
  const route = routeMet('GET', '/voorbeelden', z.object({ eigenaarId: z.uuid() }).strict());
  const sample = sampleVan(route);
  expect(z.safeParse(z.uuid(), sample.invoer['eigenaarId']).success).toBe(true);
});

test('een optioneel uuid-veld blijft weg uit het voorbeeld', () => {
  const route = routeMet(
    'PATCH',
    '/voorbeelden/:id',
    z.object({ id: z.uuid(), ouderId: z.uuid().optional() }).strict(),
  );
  const sample = sampleVan(route);
  expect(z.safeParse(z.uuid(), sample.params['id']).success).toBe(true);
  expect('ouderId' in sample.invoer).toBe(false);
});

test.each([
  ['url', z.url()],
  ['ipv4', z.ipv4()],
])('een onbekend stringformaat (%s) gooit nog steeds met de sample-boodschap', (format, schema) => {
  const route = routeMet('GET', '/voorbeelden', z.object({ bron: schema }).strict());
  expect(() => fixtures.sampleFor(route)).toThrow(
    `voeg sample toe aan test/security/resources.ts (stringformaat '${format}')`,
  );
});
