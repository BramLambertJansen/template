import { expect, test, vi } from 'vitest';
import type { AuthGateway } from '#core/api/auth/index.ts';
import { TEMPLATE_VERSION } from '#core/shared/template-version.ts';
import { unsafeCast } from '#core/shared/unsafe-cast.ts';
import { buildApp, type BuildAppConfig } from './app.ts';
import type { AppServices } from './services.ts';

// Spec release-versie (docs/template/specs/release-versie.md), AC-8, the app's part: buildApp passes `build` from its
// config on to createApp, so that GET /api/health shows it. Health does not touch auth, database or services; the
// mocked parts prove that.
function config(): BuildAppConfig {
  const getSession = vi.fn<AuthGateway['getSession']>(() => Promise.reject(new Error('health asks for no session')));
  const handler = vi.fn<AuthGateway['handler']>(() => Promise.reject(new Error('health does not touch auth')));
  return {
    appOrigin: 'https://app.example.test',
    auth: { getSession, handler },
    withUser: () => Promise.reject(new Error('health does not touch the database')),
    services: unsafeCast<AppServices>({}, 'test: health uses no services'),
  };
}

async function health(app: ReturnType<typeof buildApp>): Promise<unknown> {
  const response = await app.fetch(new Request('http://localhost/api/health'));
  expect(response.status).toBe(200);
  return response.json();
}

test('release-versie/AC-8: buildApp with build passes it on: /api/health shows version and build', async () => {
  const app = buildApp({ ...config(), build: 'abc1234' });

  expect(await health(app)).toStrictEqual({ ok: true, version: TEMPLATE_VERSION, build: 'abc1234' });
});

test('release-versie/AC-8: buildApp without build: /api/health shows only ok and version', async () => {
  const app = buildApp(config());

  expect(await health(app)).toStrictEqual({ ok: true, version: TEMPLATE_VERSION });
});
