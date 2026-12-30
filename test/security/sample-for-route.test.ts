import { readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { defineRoute } from '../../src/api/kit.ts';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { defineContract } from '../../src/shared/contracts/kit.ts';
import type { AppRoute, RouteSample } from './fixtures.ts';

// suitecontract/AC-12 (docs/template/specs/suite-volgt-contract.md, design 5): `sampleForRoute(route, samples = routeSamples)`
// gets an optional samples map; with an entry for the route it gives that entry, otherwise the derived sample (sampleFor).
// test/security/routes.int.test.ts no longer imports sampleFor and gets every sample via sampleForRoute, so a declared
// routeSamples entry also holds for AC-2 to AC-7 of spec security-suite (shape test at the bottom).
//
// Unit test without a database: fixtures.ts and resources.ts read APP_ORIGIN on load (via harness.ts), so stub first and
// then import dynamically. The new second parameter is read via a schema, so this file compiles before it exists and
// then fails on an assertion.
type Samples = Readonly<Record<string, RouteSample>>;
type SampleForRoute = (route: AppRoute, samples?: Samples) => RouteSample;

const isFunction = (value: unknown): boolean => typeof value === 'function';
const resourcesModule = z.object({
  sampleForRoute: z.custom<SampleForRoute>(isFunction),
  routeSamples: z.custom<Samples>((value) => typeof value === 'object' && value !== null),
});
const fixturesModule = z.object({
  sampleFor: z.custom<(route: AppRoute) => RouteSample>(isFunction),
  routeLabel: z.custom<(route: AppRoute) => string>(isFunction),
});
const appModule = z.object({ routes: z.array(z.custom<AppRoute>((value) => typeof value === 'object')) });

let sampleForRoute: SampleForRoute | undefined;
let routeSamples: Samples = {};
let sampleFor: ((route: AppRoute) => RouteSample) | undefined;
let routeLabel: ((route: AppRoute) => string) | undefined;
let routes: AppRoute[] = [];

beforeAll(async () => {
  vi.stubEnv('APP_ORIGIN', 'http://localhost:5173');
  const resources = resourcesModule.safeParse(await import('./resources.ts'));
  const fixtures = fixturesModule.safeParse(await import('./fixtures.ts'));
  const app = appModule.safeParse(await import('../../src/api/app.ts'));
  sampleForRoute = resources.data?.sampleForRoute;
  routeSamples = resources.data?.routeSamples ?? {};
  sampleFor = fixtures.data?.sampleFor;
  routeLabel = fixtures.data?.routeLabel;
  routes = app.data?.routes ?? [];
});
afterAll(() => {
  vi.unstubAllEnvs();
});

function route(label: string): AppRoute {
  const found = routes.find((candidate) => routeLabel?.(candidate) === label);
  expect(found, `route '${label}' is in the registry`).toBeDefined();
  if (found === undefined) throw new Error(`route '${label}' is missing`);
  return found;
}

const sampleOf = (candidate: AppRoute, samples?: Samples): RouteSample => {
  expect(typeof sampleForRoute, 'test/security/resources.ts exports sampleForRoute(route, samples)').toBe('function');
  return sampleForRoute?.(candidate, ...(samples === undefined ? [] : [samples])) ?? { params: {}, input: {} };
};

const derived = (candidate: AppRoute): RouteSample => sampleFor?.(candidate) ?? { params: {}, input: {} };

// A route with a string format that sampleFor cannot derive: without an entry it throws.
function underivable(): AppRoute {
  return unsafeCast<AppRoute>(
    defineRoute(
      defineContract({
        method: 'GET',
        path: '/samples',
        input: z.object({ source: z.url() }).strict(),
        output: z.null(),
        permission: 'app.use',
      }),
      () => null,
    ),
    'sampleForRoute reads only route.contract; a test route does not have to be in the registry',
  );
}

const LABEL_WITH_ID = 'POST /accounts/:id/block';
const LABEL_WITHOUT_ID = 'GET /accounts';
const DECLARED: RouteSample = { params: { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }, input: { reden: 'test' } };

describe('suitecontract/AC-12: sampleForRoute with a samples map', () => {
  test('suitecontract/AC-12: with an entry for the route it gives that entry, not the derived sample', () => {
    const candidate = route(LABEL_WITH_ID);

    const sample = sampleOf(candidate, { [LABEL_WITH_ID]: DECLARED });

    expect(sample).toStrictEqual(DECLARED);
    expect(sample).not.toStrictEqual(derived(candidate));
  });

  test('suitecontract/AC-12: without an entry for the route it gives the derived sample (also when the map has an entry for another route)', () => {
    const candidate = route(LABEL_WITH_ID);

    expect(sampleOf(candidate, { [LABEL_WITHOUT_ID]: DECLARED })).toStrictEqual(derived(candidate));
    expect(sampleOf(candidate, {})).toStrictEqual(derived(candidate));
  });

  test('suitecontract/AC-12: an entry for a route without a derivable sample prevents the error of sampleFor', () => {
    const candidate = underivable();
    const label = 'GET /samples';

    const entry: RouteSample = { params: {}, input: { source: 'https://voorbeeld.test' } };
    // An error of sampleFor is a failed assertion here (the entry was ignored), not a thrown error.
    let sample: RouteSample | undefined;
    let caught: unknown;
    try {
      sample = sampleOf(candidate, { [label]: entry });
    } catch (error) {
      caught = error;
    }

    expect(caught, 'sampleForRoute ignores the entry in the samples map and derives the sample').toBeUndefined();
    expect(sample).toStrictEqual(entry);
  });

  test('suitecontract/AC-12: without an entry a non-derivable route still throws with the sample message', () => {
    expect(() => sampleOf(underivable(), {})).toThrow('add a sample to test/security/app/resources.ts');
  });

  test('suitecontract/AC-12: without a samples map routeSamples applies (the default): same outcome as with routeSamples itself', () => {
    for (const candidate of routes) {
      expect(sampleOf(candidate), routeLabel?.(candidate)).toStrictEqual(sampleOf(candidate, routeSamples));
    }
    expect(routes.length).toBeGreaterThan(0);
  });

  test('suitecontract/AC-12: every route of the registry is derivable or declared (like security/AC-11)', () => {
    for (const candidate of routes) {
      expect(() => sampleOf(candidate), routeLabel?.(candidate)).not.toThrow();
    }
  });
});

// The shape test: routes.int.test.ts runs only in the runner (pnpm test:db); here the source is readable without a DB.
describe('suitecontract/AC-12: routes.int.test.ts gets every sample via sampleForRoute', () => {
  const file = path.join(import.meta.dirname, 'routes.int.test.ts');
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);

  function find<Node extends ts.Node>(is: (node: ts.Node) => node is Node): Node[] {
    const found: Node[] = [];
    const visit = (node: ts.Node) => {
      if (is(node)) found.push(node);
      ts.forEachChild(node, visit);
    };
    visit(source);
    return found;
  }

  const callsOf = (name: string): ts.CallExpression[] =>
    find(ts.isCallExpression).filter((call) => call.expression.getText() === name);

  const imported = (): string[] =>
    find(ts.isImportSpecifier).map((specifier) => (specifier.propertyName ?? specifier.name).text);

  test('suitecontract/AC-12: sampleFor is no longer imported', () => {
    expect(imported()).not.toContain('sampleFor');
    expect(imported()).toContain('sampleForRoute');
  });

  test('suitecontract/AC-12: sampleForRoute comes from ./resources.ts', () => {
    const fromResources = find(ts.isImportDeclaration).filter(
      (declaration) => declaration.moduleSpecifier.getText() === "'./resources.ts'",
    );

    expect(fromResources.map((declaration) => declaration.importClause?.getText() ?? '').join(' ')).toContain(
      'sampleForRoute',
    );
  });

  test('suitecontract/AC-12: there is no call of sampleFor any more; every sample comes from sampleForRoute', () => {
    expect(callsOf('sampleFor')).toHaveLength(0);
    // The seven current places: AC-2, AC-3, AC-4, AC-5 (without and with MFA), the invalid cases of AC-6 and the
    // too-large body.
    expect(callsOf('sampleForRoute').length).toBeGreaterThanOrEqual(7);
  });
});
