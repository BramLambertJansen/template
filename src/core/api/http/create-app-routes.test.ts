import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { defineAuditActions } from '../../shared/audit.ts';
import { definePermissions } from '../../shared/can.ts';
import { createContracts } from '../../shared/contract.ts';
import type { Method } from '../../shared/contract.ts';
import { defineRoles, type Roles } from '../../shared/roles.ts';
import { registerIntegrations } from '../integrations/index.ts';
import { defineContract, defineRoute } from '../route/fixture.test-helper.ts';
import { createRouteKit } from '../route/kit.ts';
import { createApp } from './create-app.ts';

// Spec route-valkuilen, points 1 and 2: at startup createApp refuses a duplicate route and a route that a core path
// shadows (or that itself shadows one). Startup only: createApp already throws on creation, so no auth, withUser or
// database is needed.

function route(method: Method, path: `/${string}`) {
  const contract = defineContract({
    method,
    path,
    input: z.object({}).strict(),
    output: z.object({ ok: z.boolean() }).strict(),
    permission: 'notes:read',
  });
  return defineRoute(contract, () => ({ ok: true }));
}

function start(...routes: ReturnType<typeof route>[]) {
  return () => createApp({ routes });
}

const duplicate = (fresh: string, first: string) =>
  new Error(`createApp: duplicate route ${fresh} (same method and path as ${first})`);
const clashes = (methodPath: string) =>
  new Error(
    `createApp: route ${methodPath} clashes with a core path; the first segment may not be health, ready, auth, dev, a parameter or *`,
  );

describe('route-valkuilen/AC-1: duplicate routes', () => {
  test('route-valkuilen/AC-1: GET /x/:id and GET /x/:slug are duplicates', () => {
    expect(start(route('GET', '/x/:id'), route('GET', '/x/:slug'))).toThrow(duplicate('GET /x/:slug', 'GET /x/:id'));
  });

  test('route-valkuilen/AC-1: exactly the same contract path twice is a duplicate', () => {
    expect(start(route('GET', '/x/:id'), route('GET', '/x/:id'))).toThrow(duplicate('GET /x/:id', 'GET /x/:id'));
  });

  test('route-valkuilen/AC-1: the same static path twice is a duplicate', () => {
    expect(start(route('POST', '/notes'), route('POST', '/notes'))).toThrow(duplicate('POST /notes', 'POST /notes'));
  });

  test('route-valkuilen/AC-1: a pattern parameter /x/:id{[0-9]+} next to /x/:slug is a duplicate', () => {
    expect(start(route('GET', '/x/:slug'), route('GET', '/x/:id{[0-9]+}'))).toThrow(
      duplicate('GET /x/:id{[0-9]+}', 'GET /x/:slug'),
    );
  });

  test('route-valkuilen/AC-1: GET /x/:id? next to GET /x is a duplicate (with /x/:id? Hono also catches /x)', () => {
    expect(start(route('GET', '/x/:id?'), route('GET', '/x'))).toThrow(duplicate('GET /x', 'GET /x/:id?'));
  });

  test('route-valkuilen/AC-1: GET /x/:id? next to GET /x/:slug is a duplicate', () => {
    expect(start(route('GET', '/x/:slug'), route('GET', '/x/:id?'))).toThrow(duplicate('GET /x/:id?', 'GET /x/:slug'));
  });

  test('route-valkuilen/AC-1: the order does not matter: GET /x before GET /x/:id? is also a duplicate', () => {
    expect(start(route('GET', '/x'), route('GET', '/x/:id?'))).toThrow(duplicate('GET /x/:id?', 'GET /x'));
  });
});

describe('route-valkuilen/AC-2: allowed combinations', () => {
  test('route-valkuilen/AC-2: GET /x/:id and DELETE /x/:id (different method, same path) start', () => {
    expect(start(route('GET', '/x/:id'), route('DELETE', '/x/:id'))).not.toThrow();
  });

  test('route-valkuilen/AC-2: GET /x/:id and GET /x/:id/y (same method, different path) start', () => {
    expect(start(route('GET', '/x/:id'), route('GET', '/x/:id/y'))).not.toThrow();
  });

  test('route-valkuilen/AC-2: a static segment next to a parameter (GET /x/new and GET /x/:id) starts', () => {
    expect(start(route('GET', '/x/new'), route('GET', '/x/:id'))).not.toThrow();
  });
});

describe('route-valkuilen/AC-3: reserved first segments', () => {
  test.each<[Method, `/${string}`]>([
    ['GET', '/health'],
    ['GET', '/ready'],
    ['POST', '/auth/x'],
    ['POST', '/dev/login-as'],
    ['GET', '/dev/files/:token'],
    ['GET', '/auth'],
    ['PUT', '/dev/files/:token'],
    ['GET', '/dev'],
    ['DELETE', '/health/deep'],
  ])('route-valkuilen/AC-3: %s %s clashes with a core path, also without ready, devLogin and files', (method, path) => {
    expect(start(route(method, path))).toThrow(clashes(`${method} ${path}`));
  });
});

describe('route-valkuilen/AC-4: a parameter or * as the first segment', () => {
  test('route-valkuilen/AC-4: GET /:slug clashes with a core path', () => {
    expect(start(route('GET', '/:slug'))).toThrow(clashes('GET /:slug'));
  });

  test('route-valkuilen/AC-4: GET /:id{[0-9]+} (pattern parameter) clashes with a core path', () => {
    expect(start(route('GET', '/:id{[0-9]+}'))).toThrow(clashes('GET /:id{[0-9]+}'));
  });

  test('route-valkuilen/AC-4: GET /* clashes with a core path', () => {
    expect(start(route('GET', '/*'))).toThrow(clashes('GET /*'));
  });

  test('route-valkuilen/AC-4: GET /*/x clashes with a core path', () => {
    expect(start(route('GET', '/*/x'))).toThrow(clashes('GET /*/x'));
  });
});

describe('route-valkuilen/AC-5: the comparison is per segment', () => {
  test('route-valkuilen/AC-5: GET /healthz, GET /devices and GET /authors/:id start', () => {
    expect(start(route('GET', '/healthz'), route('GET', '/devices'), route('GET', '/authors/:id'))).not.toThrow();
  });

  test('route-valkuilen/AC-5: reserved words further along the path are allowed (GET /x/health)', () => {
    expect(start(route('GET', '/x/health'), route('GET', '/x/:id/auth'))).not.toThrow();
  });
});

// Spec account-module, "Login (PR 6)": one role registry. A route knows the registry of its permission table.
describe('account-module/AC-91: a route of another registry than `roles`', () => {
  const INTEGRATION = 'registry-startup';
  const integrations = registerIntegrations([
    {
      name: INTEGRATION,
      hosts: ['127.0.0.1'],
      traits: {
        auth: 'none',
        direction: ['read'],
        cadence: ['on-demand'],
        sensitivity: 'normal',
        cost: 'free',
        source: 'partner',
      },
    },
  ]);
  const registry = defineRoles({});

  // The two kinds of route, made with the permission table of this registry.
  function routesOf(roles: Roles) {
    const permissions = definePermissions(roles, { 'x:read': { roles: ['admin'] } });
    const contracts = createContracts(permissions);
    const kit = createRouteKit({ permissions, audit: defineAuditActions({}) });
    const base = {
      method: 'POST',
      input: z.object({}).strict(),
      output: z.object({}).strict(),
      permission: 'x:read',
    } as const;
    return {
      defineRoute: kit.defineRoute(contracts.defineContract({ ...base, path: '/plain' }), () => ({})),
      definePartnerRoute: kit.definePartnerRoute(
        contracts.defineContract({ ...base, path: '/partner', rateLimit: 'expensive' }),
        { integration: INTEGRATION, call: () => Promise.resolve({}) },
        () => ({}),
      ),
    };
  }

  test.each([
    ['defineRoute', 'POST /plain'],
    ['definePartnerRoute', 'POST /partner'],
  ] as const)(
    'account-module/AC-91: a route of %s from another registry with the same roles is refused, naming %s',
    (kind, methodPath) => {
      // A good route first, of the other kind: every route of the list is looked at, not only the first.
      const good = routesOf(registry)[kind === 'defineRoute' ? 'definePartnerRoute' : 'defineRoute'];
      const create = (roles: Roles) => () =>
        createApp({ routes: [good, routesOf(roles)[kind]], integrations, roles: registry });

      expect(create(registry)).not.toThrow();
      expect(create(defineRoles({}))).toThrow(
        new Error(`createApp: route ${methodPath} was made with another role registry than \`roles\``),
      );
    },
  );
});
