import { afterEach, describe, expect, test, vi } from 'vitest';
import { createApiClient } from './api-client.ts';

// Spec release-versie, addendum: buildInfo() reads version and build from GET /api/health and never throws.

afterEach(() => vi.unstubAllGlobals());

const client = createApiClient<readonly []>();

function respond(response: Response | Promise<Response>) {
  const transport = vi.fn(() => Promise.resolve(response));
  vi.stubGlobal('fetch', transport);
  return transport;
}

describe('release-versie/AC-12: buildInfo() of the API client', () => {
  test('release-versie/AC-12: 200 with version and build returns both, same-origin to /api/health', async () => {
    const transport = respond(Response.json({ ok: true, version: '0.2.0', build: 'abc1234' }));
    await expect(client.buildInfo()).resolves.toEqual({ version: '0.2.0', build: 'abc1234' });
    expect(transport).toHaveBeenCalledWith('/api/health', { credentials: 'same-origin' });
  });

  test('release-versie/AC-12: 200 without build gives only version, without the key build', async () => {
    respond(Response.json({ ok: true, version: '0.2.0' }));
    const info = await client.buildInfo();
    expect(info).toEqual({ version: '0.2.0' });
    expect(info).not.toHaveProperty('build');
  });

  test('release-versie/AC-12: a status outside 2xx gives null', async () => {
    respond(Response.json({ ok: true, version: '0.2.0' }, { status: 503 }));
    await expect(client.buildInfo()).resolves.toBeNull();
  });

  test('release-versie/AC-12: a network error gives null', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
    );
    await expect(client.buildInfo()).resolves.toBeNull();
  });

  test('release-versie/AC-12: a response that is not JSON gives null', async () => {
    respond(new Response('<html>proxy</html>', { status: 200 }));
    await expect(client.buildInfo()).resolves.toBeNull();
  });

  test.each([
    ['missing version', { ok: true }],
    ['version as a number', { ok: true, version: 2 }],
    ['empty version', { ok: true, version: '' }],
    ['not an object', ['0.2.0']],
    ['null', null],
  ])('release-versie/AC-12: %s gives null', async (_naam, body) => {
    respond(Response.json(body));
    await expect(client.buildInfo()).resolves.toBeNull();
  });

  test('release-versie/AC-12: a build that is not text is dropped, the version stays', async () => {
    respond(Response.json({ ok: true, version: '0.2.0', build: 42 }));
    await expect(client.buildInfo()).resolves.toEqual({ version: '0.2.0' });
  });
});
