import { expect, test, vi } from 'vitest';
import { z } from 'zod';
import { defineAuditActions } from '../../shared/audit.ts';
import { registerIntegrations } from '../integrations/index.ts';
import { defineContract, defineRoute, fakeDeps, notesContract, permissions } from '../route/fixture.test-helper.ts';
import { createRouteKit } from '../route/kit.ts';
import { createApp } from './create-app.ts';
import { request } from './request.test-helper.ts';

// Let the 100,000 array pairs reach the parser instead of testing the 100 KiB transport limit.
vi.mock(import('../../shared/limits.ts'), async (original) => ({ ...(await original()), MAX_BODY_BYTES: 256 * 1024 }));

const { definePartnerRoute } = createRouteKit({ permissions, audit: defineAuditActions({}) });
const integration = 'input-test';
const integrations = registerIntegrations([
  {
    name: integration,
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

function contract(path: `/${string}`, permission: 'notes:read' | 'notes:admin') {
  return defineContract({
    method: 'POST',
    path,
    input: z.object({ value: z.unknown() }).strict(),
    output: z.string(),
    permission,
    rateLimit: 'expensive',
  });
}

const deps = fakeDeps({ role: 'user', sessionStrength: 'password' });
const app = createApp({
  appOrigin: 'http://localhost',
  auth: deps.auth,
  withUser: deps.withUser,
  integrations,
  routes: [
    defineRoute(notesContract, ({ input }) => ({ id: input.id, by: input.q ?? '' })),
    defineRoute(contract('/body', 'notes:read'), ({ input }) => (typeof input.value === 'string' ? input.value : 'ok')),
    defineRoute(contract('/prepare', 'notes:read'), () => 'ok', { prepare: () => Promise.resolve('ready') }),
    definePartnerRoute(
      contract('/partner', 'notes:admin'),
      { integration, call: () => Promise.resolve('ok') },
      ({ partner }) => partner,
    ),
  ],
});

function post(path: string, body: string) {
  return request(app, path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
    body,
  });
}

async function expectValidation(response: Response) {
  expect([response.status, await response.json()]).toMatchObject([400, { code: 'VALIDATION' }]);
}

const nul = 'a\u0000b';
test.each([{ value: nul }, { value: { name: nul } }, { value: [nul] }, { value: { [nul]: 'ok' } }])(
  'a NUL in the body gives VALIDATION at every depth',
  async (body) => {
    await expectValidation(await post('/api/body', JSON.stringify(body)));
  },
);

test('a NUL in the query or in a path parameter gives VALIDATION', async () => {
  await expectValidation(await request(app, '/api/notes/id?q=a%00b'));
  await expectValidation(await request(app, '/api/notes/a%00b'));
});

test('a route with prepare and a partner route refuse a NUL too', async () => {
  const body = JSON.stringify({ value: nul });
  const before = deps.calls.length;
  await expectValidation(await post('/api/prepare', body));
  // The user lacks the partner permission. Validation still comes first.
  await expectValidation(await post('/api/partner', body));
  expect(deps.calls.slice(before)).toEqual([{ readOnly: true }, { readOnly: true }]);
});

test('a deeply nested body gives VALIDATION, not a 500', async () => {
  const depth = 100_000;
  const body = '{"value":' + '['.repeat(depth) + JSON.stringify(nul) + ']'.repeat(depth) + '}';
  await expectValidation(await post('/api/body', body));
});

test('the escaped text of a NUL and other control characters still reach the handler', async () => {
  const value = '\\u0000\n\t';
  const response = await post('/api/body', JSON.stringify({ value }));
  expect(response.status).toBe(200);
  expect(await response.json()).toBe(value);
});
