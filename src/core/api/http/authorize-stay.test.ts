import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { defineAuditActions } from '../../shared/audit.ts';
import { definePermissions, type SessionStrength } from '../../shared/can.ts';
import { createContracts } from '../../shared/contract.ts';
import { UserId } from '../../shared/ids.ts';
import { baseRoles } from '../../shared/roles.ts';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import type { AuthGateway, SessionInfo } from '../auth/auth.ts';
import type { Tx, WithUser } from '../db/types.ts';
import { AppError } from '../errors.ts';
import { registerIntegrations } from '../integrations/index.ts';
import { createRouteKit } from '../route/kit.ts';
import { createApp } from './create-app.ts';
import { authorize } from './partner-route.ts';
import { request } from './request.test-helper.ts';

// Spec stay-signed-in: authorize refuses a long session of an admin, on every kind of route. Fake session and withUser,
// as in route/fixture.test-helper.ts.
const INTEGRATION = 'partner-stay';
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
const permissions = definePermissions(baseRoles, {
  'stay:write': { roles: ['admin'] },
  'stay:user': { roles: ['user'] },
});
const { defineContract } = createContracts(permissions);
const { defineRoute, definePartnerRoute } = createRouteKit({ permissions, audit: defineAuditActions({}) });

const base = { method: 'POST', input: z.object({}).strict(), output: z.object({ ok: z.boolean() }).strict() } as const;
const contract = defineContract({ ...base, path: '/stay', permission: 'stay:write', rateLimit: 'expensive' });
const userContract = defineContract({ ...base, path: '/stay-user', permission: 'stay:user' });

function session(sessionStrength: SessionStrength, staySignedIn: boolean): SessionInfo {
  return {
    userId: UserId.parse('u1'),
    sessionId: 's1',
    sessionStrength,
    name: 'Test',
    email: 't@test.local',
    staySignedIn,
  };
}

function deps(current: SessionInfo) {
  const auth: AuthGateway = {
    handler: () => Promise.resolve(new Response('auth')),
    getSession: () => Promise.resolve({ session: current, setCookie: [] }),
  };
  // Only readSwitch uses the transaction here: the integration is on.
  const tx = unsafeCast<Tx>({ execute: () => Promise.resolve({ rows: [{ enabled: true }] }) }, 'test: readSwitch');
  const withUser: WithUser = (_actor, work) => work(tx, { role: 'admin' });
  return { appOrigin: 'http://localhost:5173', auth, withUser, integrations };
}

const post = {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
  body: '{}',
};

const codeOf = (run: () => unknown): string => {
  try {
    run();
  } catch (error) {
    if (error instanceof AppError) return error.code;
    throw error;
  }
  return 'allowed';
};

describe('a long session of an admin', () => {
  const route = defineRoute(contract, () => ({ ok: true }));

  test('stay-signed-in/AC-29: authorize gives UNAUTHENTICATED with the mark and MFA_REQUIRED without it', () => {
    expect(codeOf(() => authorize(route, session('password', false), 'admin'))).toBe('MFA_REQUIRED');

    expect(codeOf(() => authorize(route, session('password', true), 'admin'))).toBe('UNAUTHENTICATED');
  });

  test('stay-signed-in/AC-29: with the mark UNAUTHENTICATED comes before FORBIDDEN, and a user with the mark passes', () => {
    const forUsers = defineRoute(userContract, () => ({ ok: true }));
    expect(codeOf(() => authorize(forUsers, session('mfa', false), 'admin'))).toBe('FORBIDDEN');
    expect(authorize(forUsers, session('password', true), 'user')).toMatchObject({ role: 'user', staySignedIn: true });

    expect(codeOf(() => authorize(forUsers, session('mfa', true), 'admin'))).toBe('UNAUTHENTICATED');
  });

  test.each(['password', 'mfa'] as const)(
    'stay-signed-in/AC-30: a partner route with that session (%s): 401, and the partner is not called',
    async (strength) => {
      const call = vi.fn(() => Promise.resolve({ ok: true }));
      const partner = definePartnerRoute(contract, { integration: INTEGRATION, call }, () => ({ ok: true }));
      const app = (marked: boolean) => createApp({ ...deps(session(strength, marked)), routes: [partner] });
      // Control: without the mark and with mfa the partner is called.
      const control = createApp({ ...deps(session('mfa', false)), routes: [partner] });
      expect((await request(control, '/api/stay', post)).status).toBe(200);
      call.mockClear();

      const response = await request(app(true), '/api/stay', post);

      expect([response.status, await response.json()]).toMatchObject([401, { code: 'UNAUTHENTICATED' }]);
      expect(call).not.toHaveBeenCalled();
    },
  );

  test.each(['password', 'mfa'] as const)(
    'stay-signed-in/AC-31: a route with prepare and that session (%s): 401, and the handler does not run',
    async (strength) => {
      const handler = vi.fn(() => ({ ok: true }));
      const prepared = defineRoute(contract, handler, { prepare: () => Promise.resolve('ready') });
      // Control: without the mark and with mfa the handler runs.
      const control = createApp({ ...deps(session('mfa', false)), routes: [prepared] });
      expect((await request(control, '/api/stay', post)).status).toBe(200);
      handler.mockClear();

      const app = createApp({ ...deps(session(strength, true)), routes: [prepared] });
      const response = await request(app, '/api/stay', post);

      expect([response.status, await response.json()]).toMatchObject([401, { code: 'UNAUTHENTICATED' }]);
      expect(handler).not.toHaveBeenCalled();
    },
  );
});
