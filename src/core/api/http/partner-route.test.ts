import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { defineAuditActions } from '../../shared/audit.ts';
import { definePermissions } from '../../shared/can.ts';
import { baseRoles } from '../../shared/roles.ts';
import { createContracts } from '../../shared/contract.ts';
import type { RateLimitCategory } from '../../shared/limits.ts';
import { registerIntegrations, type Integrations } from '../integrations/index.ts';
import { createRouteKit } from '../route/kit.ts';
import { createApp } from './create-app.ts';

// Spec partnerstap AC-5: the startup checks of createApp for a route with a partner step (definePartnerRoute). Startup
// only: createApp already throws on creation, so no auth, withUser or database is needed. The order per request is
// proven by test/integrations/partner-step.int.test.ts against the real database.

const TRAITS = {
  auth: 'none',
  direction: ['read'],
  cadence: ['on-demand'],
  sensitivity: 'normal',
  cost: 'free',
  source: 'partner',
} as const;

const INTEGRATION = 'partner-startup';
const integrations: Integrations = registerIntegrations([{ name: INTEGRATION, hosts: ['127.0.0.1'], traits: TRAITS }]);

const permissions = definePermissions(baseRoles, { 'partner:read': { roles: ['admin'] } });
const { defineContract } = createContracts(permissions);
const { defineRoute, definePartnerRoute } = createRouteKit({ permissions, audit: defineAuditActions({}) });

const PATH = '/partner-step/startup';
const output = z.object({ id: z.string() }).strict();

function contractWith(rateLimit: RateLimitCategory | null) {
  const base = {
    method: 'POST',
    path: PATH,
    input: z.object({}).strict(),
    output,
    permission: 'partner:read',
  } as const;
  return defineContract(rateLimit === null ? base : { ...base, rateLimit });
}

function partnerRoute(rateLimit: RateLimitCategory | null, integration = INTEGRATION) {
  return definePartnerRoute(
    contractWith(rateLimit),
    {
      integration,
      call: () => Promise.resolve({ id: 'p-1' }),
    },
    ({ partner }) => ({ id: partner.id }),
  );
}

describe('partnerstap/AC-5: startup checks of createApp', () => {
  test.each([
    ['without rateLimit (POST, so write)', null],
    ["with rateLimit: 'read'", 'read'],
    ["with rateLimit: 'write'", 'write'],
  ] as const)(
    "partnerstap/AC-5: a route with a partner step %s: createApp throws with method, path and rateLimit: 'expensive'",
    (_, rateLimit) => {
      const start = () => createApp({ routes: [partnerRoute(rateLimit)], integrations });

      expect(start).toThrow(PATH);
      expect(start).toThrow('POST');
      expect(start).toThrow("rateLimit: 'expensive'");
    },
  );

  test("partnerstap/AC-5: with rateLimit: 'expensive' and a registered integration createApp starts", () => {
    expect(() => createApp({ routes: [partnerRoute('expensive')], integrations })).not.toThrow();
  });

  test('partnerstap/AC-5: an integration that is not in the registry gives a startup error with method and path', () => {
    const start = () => createApp({ routes: [partnerRoute('expensive', 'partner-unknown')], integrations });

    expect(start).toThrow(PATH);
    expect(start).toThrow('POST');
  });

  test('partnerstap/AC-5: without integrations a route with a partner step gives a startup error with method and path', () => {
    const start = () => createApp({ routes: [partnerRoute('expensive')] });

    expect(start).toThrow(PATH);
    expect(start).toThrow('POST');
  });

  test('partnerstap/AC-5: a plain route from defineRoute without rateLimit starts as now, also without integrations', () => {
    const plain = defineRoute(contractWith(null), () => ({ id: 'plain' }));

    expect(() => createApp({ routes: [plain] })).not.toThrow();
  });
});
