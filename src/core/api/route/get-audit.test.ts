import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { defineAuditActions } from '../../shared/audit.ts';
import type { Method } from '../../shared/contract.ts';
import { createApp } from '../http/create-app.ts';
import { request } from '../http/request.test-helper.ts';
import { registerIntegrations } from '../integrations/index.ts';
import { defineContract, errors, fakeDeps, permissions } from './fixture.test-helper.ts';
import { createRouteKit } from './kit.ts';

// Spec route-valkuilen, point 4 (AC-8 and AC-9): a GET handler gets no ctx.audit, in the type and at run time, in all
// three paths of createApp (plain, prepare, partner step). A GET runs read-only, so ctx.audit always gave 25006.
// AC-8 tests `pnpm typecheck` with @ts-expect-error: until the build that line gives "unused" (the expected red).

vi.mock('../db/integration-switch.ts', () => ({
  readIntegrationSwitch: (): Promise<boolean> => Promise.resolve(true),
}));

const { defineRoute, definePartnerRoute } = createRouteKit({ permissions, audit: defineAuditActions({}) });

const INTEGRATION = 'get-audit';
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

const output = z.object({ ok: z.boolean() }).strict();
const input = z.object({}).strict();

function contractFor<const M extends Method>(method: M, path: `/${string}`) {
  return defineContract({ method, path, input, output, permission: 'notes:read', rateLimit: 'duur' });
}

const partnerStep = { integration: INTEGRATION, call: () => Promise.resolve('uit-call') };

describe('route-valkuilen/AC-8: ctx.audit in het type', () => {
  test('route-valkuilen/AC-8: defineRoute zonder prepare: GET geeft een typefout, POST en DELETE niet', () => {
    const get = defineRoute(contractFor('GET', '/a8/get'), (ctx) => ({
      // @ts-expect-error -- route-valkuilen/AC-8: a GET handler has no ctx.audit
      ok: typeof ctx.audit === 'function',
    }));
    const post = defineRoute(contractFor('POST', '/a8/post'), (ctx) => ({ ok: typeof ctx.audit === 'function' }));
    const del = defineRoute(contractFor('DELETE', '/a8/del'), (ctx) => ({ ok: typeof ctx.audit === 'function' }));

    expect([get, post, del]).toHaveLength(3);
  });

  test('route-valkuilen/AC-8: defineRoute met prepare: GET geeft een typefout, POST en DELETE niet', () => {
    const options = { prepare: () => Promise.resolve('voorbereid') };
    const get = defineRoute(
      contractFor('GET', '/a8/prep-get'),
      (ctx) => ({
        // @ts-expect-error -- route-valkuilen/AC-8: a GET handler with prepare has no ctx.audit
        ok: typeof ctx.audit === 'function',
      }),
      options,
    );
    const post = defineRoute(
      contractFor('POST', '/a8/prep-post'),
      (ctx) => ({ ok: typeof ctx.audit === 'function' }),
      options,
    );
    const del = defineRoute(
      contractFor('DELETE', '/a8/prep-del'),
      (ctx) => ({ ok: typeof ctx.audit === 'function' }),
      options,
    );

    expect([get, post, del]).toHaveLength(3);
  });

  test('route-valkuilen/AC-8: definePartnerRoute: GET geeft een typefout, POST en DELETE niet', () => {
    const get = definePartnerRoute(contractFor('GET', '/a8/partner-get'), partnerStep, (ctx) => ({
      // @ts-expect-error -- route-valkuilen/AC-8: a GET handler of definePartnerRoute has no ctx.audit
      ok: typeof ctx.audit === 'function',
    }));
    const post = definePartnerRoute(contractFor('POST', '/a8/partner-post'), partnerStep, (ctx) => ({
      ok: typeof ctx.audit === 'function',
    }));
    const del = definePartnerRoute(contractFor('DELETE', '/a8/partner-del'), partnerStep, (ctx) => ({
      ok: typeof ctx.audit === 'function',
    }));

    expect([get, post, del]).toHaveLength(3);
  });
});

type Path = 'gewoon' | 'prepare' | 'partner';

// Builds a route of the requested path with the requested method; the handler keeps the keys of its context.
function build(path: Path, method: 'GET' | 'POST', seen: { keys: string[] }) {
  const contract = contractFor(method, `/a9/${path}`);
  const record = (ctx: object) => {
    seen.keys = Object.keys(ctx);
    return { ok: true };
  };
  if (path === 'gewoon') return defineRoute(contract, record);
  if (path === 'prepare') return defineRoute(contract, record, { prepare: () => Promise.resolve('voorbereid') });
  return definePartnerRoute(contract, partnerStep, record);
}

async function run(path: Path, method: 'GET' | 'POST'): Promise<{ status: number; keys: string[] }> {
  const seen: { keys: string[] } = { keys: [] };
  const deps = fakeDeps({ role: 'user', sessionStrength: 'password' });
  const app = createApp({
    appOrigin: 'http://localhost:5173',
    auth: deps.auth,
    withUser: deps.withUser,
    routes: [build(path, method, seen)],
    integrations,
    errors,
  });
  const init: RequestInit =
    method === 'GET'
      ? {}
      : {
          method,
          headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
          body: '{}',
        };

  const response = await request(app, `/api/a9/${path}`, init);

  return { status: response.status, keys: seen.keys };
}

describe('route-valkuilen/AC-9: ctx.audit bij het uitvoeren', () => {
  test.each<Path>(['gewoon', 'prepare', 'partner'])(
    'route-valkuilen/AC-9: een GET-route (%s): de handler draait en zijn context heeft geen sleutel audit',
    async (path) => {
      const { status, keys } = await run(path, 'GET');

      expect(status).toBe(200);
      expect(keys).toContain('input');
      expect(keys).not.toContain('audit');
    },
  );

  test.each<Path>(['gewoon', 'prepare', 'partner'])(
    'route-valkuilen/AC-9: een POST-route (%s): de context heeft wel een sleutel audit',
    async (path) => {
      const { status, keys } = await run(path, 'POST');

      expect(status).toBe(200);
      expect(keys).toContain('input');
      expect(keys).toContain('audit');
    },
  );
});
