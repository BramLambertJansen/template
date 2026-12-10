import { expect, test, vi } from 'vitest';
import { TEMPLATE_VERSION } from '../../shared/template-version.ts';
import type { AuthGateway } from '../auth/auth.ts';
import type { WithUser } from '../db/types.ts';
import { createApp } from './create-app.ts';
import { request } from './request.test-helper.ts';

// Spec release-versie (docs/template/specs/release-versie.md), AC-6: GET /api/health shows the template version and, if
// the config has `build`, the build SHA. Without a session, without a database; GET /api/ready stays { ok }.
test('release-versie/AC-6: without build GET /api/health returns 200 with ok and version, without the key build', async () => {
  const response = await request(createApp(), '/api/health');

  expect(response.status).toBe(200);
  const body: unknown = await response.json();
  expect(body).toStrictEqual({ ok: true, version: TEMPLATE_VERSION });
  expect(body).not.toHaveProperty('build');
});

test('release-versie/AC-6: with build GET /api/health also returns build', async () => {
  const response = await request(createApp({ build: 'abc1234' }), '/api/health');

  expect(response.status).toBe(200);
  expect(await response.json()).toStrictEqual({ ok: true, version: TEMPLATE_VERSION, build: 'abc1234' });
});

test('release-versie/AC-1: TEMPLATE_VERSION is a semver string', () => {
  expect(TEMPLATE_VERSION).toMatch(/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/);
});

test('release-versie/AC-6: health asks for no session, no database and no readiness', async () => {
  const handler = vi.fn<AuthGateway['handler']>(() => Promise.resolve(new Response(null, { status: 204 })));
  const getSession = vi.fn<AuthGateway['getSession']>(() => Promise.resolve({ session: null, setCookie: [] }));
  const auth: AuthGateway = { handler, getSession };
  const withUserCalls = vi.fn();
  const withUser: WithUser = () => {
    withUserCalls();
    return Promise.reject(new Error('health does not touch the database'));
  };
  const ready = vi.fn(() => Promise.resolve(true));
  const app = createApp({ auth, withUser, ready, build: 'abc1234' });

  const response = await request(app, '/api/health');

  expect([response.status, await response.json()]).toStrictEqual([
    200,
    { ok: true, version: TEMPLATE_VERSION, build: 'abc1234' },
  ]);
  expect(getSession).not.toHaveBeenCalled();
  expect(handler).not.toHaveBeenCalled();
  expect(withUserCalls).not.toHaveBeenCalled();
  expect(ready).not.toHaveBeenCalled();
});

test.each([
  [true, 200],
  [false, 503],
])('release-versie/AC-6: GET /api/ready stays only { ok: %s }, also with build', async (ok, status) => {
  const response = await request(createApp({ ready: () => Promise.resolve(ok), build: 'abc1234' }), '/api/ready');

  expect([response.status, await response.json()]).toStrictEqual([status, { ok }]);
});
