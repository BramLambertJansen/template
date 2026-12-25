import { readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { defineRoute } from '../../src/api/kit.ts';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { defineContract } from '../../src/shared/contracts/kit.ts';
import type { AppRoute, RouteSample } from './fixtures.ts';

// suitecontract/AC-12 (docs/template/specs/suite-volgt-contract.md, design 5): `sampleVoor(route, samples = routeSamples)`
// gets an optional samples map; with an entry for the route it gives that entry, otherwise the derived sample (sampleFor).
// test/security/routes.int.test.ts no longer imports sampleFor and gets every sample via sampleVoor, so a declared
// routeSamples entry also holds for AC-2 to AC-7 of spec security-suite (shape test at the bottom).
//
// Unit test without a database: fixtures.ts and resources.ts read APP_ORIGIN on load (via harness.ts), so stub first and
// then import dynamically. The new second parameter is read via a schema, so this file compiles before it exists and
// then fails on an assertion.
type Samples = Readonly<Record<string, RouteSample>>;
type SampleVoor = (route: AppRoute, samples?: Samples) => RouteSample;

const isFunctie = (waarde: unknown): boolean => typeof waarde === 'function';
const resourcesModule = z.object({
  sampleVoor: z.custom<SampleVoor>(isFunctie),
  routeSamples: z.custom<Samples>((waarde) => typeof waarde === 'object' && waarde !== null),
});
const fixturesModule = z.object({
  sampleFor: z.custom<(route: AppRoute) => RouteSample>(isFunctie),
  routeLabel: z.custom<(route: AppRoute) => string>(isFunctie),
});
const appModule = z.object({ routes: z.array(z.custom<AppRoute>((waarde) => typeof waarde === 'object')) });

let sampleVoor: SampleVoor | undefined;
let routeSamples: Samples = {};
let sampleFor: ((route: AppRoute) => RouteSample) | undefined;
let routeLabel: ((route: AppRoute) => string) | undefined;
let routes: AppRoute[] = [];

beforeAll(async () => {
  vi.stubEnv('APP_ORIGIN', 'http://localhost:5173');
  const resources = resourcesModule.safeParse(await import('./resources.ts'));
  const fixtures = fixturesModule.safeParse(await import('./fixtures.ts'));
  const app = appModule.safeParse(await import('../../src/api/app.ts'));
  sampleVoor = resources.data?.sampleVoor;
  routeSamples = resources.data?.routeSamples ?? {};
  sampleFor = fixtures.data?.sampleFor;
  routeLabel = fixtures.data?.routeLabel;
  routes = app.data?.routes ?? [];
});
afterAll(() => {
  vi.unstubAllEnvs();
});

function route(label: string): AppRoute {
  const gevonden = routes.find((kandidaat) => routeLabel?.(kandidaat) === label);
  expect(gevonden, `route '${label}' is in the registry`).toBeDefined();
  if (gevonden === undefined) throw new Error(`route '${label}' is missing`);
  return gevonden;
}

const voor = (kandidaat: AppRoute, samples?: Samples): RouteSample => {
  expect(typeof sampleVoor, 'test/security/resources.ts exports sampleVoor(route, samples)').toBe('function');
  return sampleVoor?.(kandidaat, ...(samples === undefined ? [] : [samples])) ?? { params: {}, invoer: {} };
};

const afgeleid = (kandidaat: AppRoute): RouteSample => sampleFor?.(kandidaat) ?? { params: {}, invoer: {} };

// A route with a string format that sampleFor cannot derive: without an entry it throws.
function onafleidbaar(): AppRoute {
  return unsafeCast<AppRoute>(
    defineRoute(
      defineContract({
        method: 'GET',
        path: '/samples',
        input: z.object({ bron: z.url() }).strict(),
        output: z.null(),
        permission: 'app.use',
      }),
      () => null,
    ),
    'sampleVoor reads only route.contract; a test route does not have to be in the registry',
  );
}

const LABEL_MET_ID = 'POST /accounts/:id/block';
const LABEL_ZONDER_ID = 'GET /accounts';
const GEDECLAREERD: RouteSample = { params: { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }, invoer: { reden: 'test' } };

describe('suitecontract/AC-12: sampleVoor with a samples map', () => {
  test('suitecontract/AC-12: with an entry for the route it gives that entry, not the derived sample', () => {
    const kandidaat = route(LABEL_MET_ID);

    const sample = voor(kandidaat, { [LABEL_MET_ID]: GEDECLAREERD });

    expect(sample).toStrictEqual(GEDECLAREERD);
    expect(sample).not.toStrictEqual(afgeleid(kandidaat));
  });

  test('suitecontract/AC-12: without an entry for the route it gives the derived sample (also when the map has an entry for another route)', () => {
    const kandidaat = route(LABEL_MET_ID);

    expect(voor(kandidaat, { [LABEL_ZONDER_ID]: GEDECLAREERD })).toStrictEqual(afgeleid(kandidaat));
    expect(voor(kandidaat, {})).toStrictEqual(afgeleid(kandidaat));
  });

  test('suitecontract/AC-12: an entry for a route without a derivable sample prevents the error of sampleFor', () => {
    const kandidaat = onafleidbaar();
    const label = 'GET /samples';

    const regel: RouteSample = { params: {}, invoer: { bron: 'https://voorbeeld.test' } };
    // An error of sampleFor is a failed assertion here (the entry was ignored), not a thrown error.
    let sample: RouteSample | undefined;
    let fout: unknown;
    try {
      sample = voor(kandidaat, { [label]: regel });
    } catch (error) {
      fout = error;
    }

    expect(fout, 'sampleVoor ignores the entry in the samples map and derives the sample').toBeUndefined();
    expect(sample).toStrictEqual(regel);
  });

  test('suitecontract/AC-12: without an entry a non-derivable route still throws with the sample message', () => {
    expect(() => voor(onafleidbaar(), {})).toThrow('add a sample to test/security/app/resources.ts');
  });

  test('suitecontract/AC-12: without a samples map routeSamples applies (the default): same outcome as with routeSamples itself', () => {
    for (const kandidaat of routes) {
      expect(voor(kandidaat), routeLabel?.(kandidaat)).toStrictEqual(voor(kandidaat, routeSamples));
    }
    expect(routes.length).toBeGreaterThan(0);
  });

  test('suitecontract/AC-12: every route of the registry is derivable or declared (like security/AC-11)', () => {
    for (const kandidaat of routes) {
      expect(() => voor(kandidaat), routeLabel?.(kandidaat)).not.toThrow();
    }
  });
});

// The shape test: routes.int.test.ts runs only in the runner (pnpm test:db); here the source is readable without a DB.
describe('suitecontract/AC-12: routes.int.test.ts gets every sample via sampleVoor', () => {
  const pad = path.join(import.meta.dirname, 'routes.int.test.ts');
  const bron = ts.createSourceFile(pad, readFileSync(pad, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);

  function vind<Node extends ts.Node>(is: (node: ts.Node) => node is Node): Node[] {
    const gevonden: Node[] = [];
    const bezoek = (node: ts.Node) => {
      if (is(node)) gevonden.push(node);
      ts.forEachChild(node, bezoek);
    };
    bezoek(bron);
    return gevonden;
  }

  const aanroepenVan = (naam: string): ts.CallExpression[] =>
    vind(ts.isCallExpression).filter((aanroep) => aanroep.expression.getText() === naam);

  const geimporteerd = (): string[] =>
    vind(ts.isImportSpecifier).map((specifier) => (specifier.propertyName ?? specifier.name).text);

  test('suitecontract/AC-12: sampleFor is no longer imported', () => {
    expect(geimporteerd()).not.toContain('sampleFor');
    expect(geimporteerd()).toContain('sampleVoor');
  });

  test('suitecontract/AC-12: sampleVoor comes from ./resources.ts', () => {
    const uitResources = vind(ts.isImportDeclaration).filter(
      (declaratie) => declaratie.moduleSpecifier.getText() === "'./resources.ts'",
    );

    expect(uitResources.map((declaratie) => declaratie.importClause?.getText() ?? '').join(' ')).toContain(
      'sampleVoor',
    );
  });

  test('suitecontract/AC-12: there is no call of sampleFor any more; every sample comes from sampleVoor', () => {
    expect(aanroepenVan('sampleFor')).toHaveLength(0);
    // The seven current places: AC-2, AC-3, AC-4, AC-5 (without and with MFA), the invalid cases of AC-6 and the
    // too-large body.
    expect(aanroepenVan('sampleVoor').length).toBeGreaterThanOrEqual(7);
  });
});
