import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { defineRoute, fakeDeps, notesContract } from '../route/fixture.test-helper.ts';
import { createApp } from './create-app.ts';
import { request } from './request.test-helper.ts';
import { createWebApp } from './web.ts';

const notes = defineRoute(notesContract, ({ input, actor }) => ({ id: input.id, by: actor.name }));
const { auth, withUser } = fakeDeps({ role: 'user', sessionStrength: 'password' });
const cookies = ['session=updated; Path=/; Secure; HttpOnly', 'challenge=cleared; Path=/; Max-Age=0'];
const api = createApp({
  auth: {
    ...auth,
    handler: () => {
      const headers = new Headers({ 'cache-control': 'public, max-age=600' });
      for (const cookie of cookies) headers.append('set-cookie', cookie);
      return Promise.resolve(new Response('auth', { status: 201, headers }));
    },
  },
  withUser,
  routes: [notes],
  ready: () => Promise.resolve(true),
});

describe('createApp cache policy', () => {
  test('a successful signed-in read route returns no-store', async () => {
    const response = await request(api, '/api/notes/n1');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ id: 'n1', by: 'Test' });
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  test('an auth response gets no-store instead of its own cache policy and keeps the status and cookies', async () => {
    const response = await request(api, '/api/auth/session');
    expect(response.status).toBe(201);
    expect(response.headers.getSetCookie()).toEqual(cookies);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  test.each(['/api/health', '/api/ready'])('%s returns no-store', async (urlPath) => {
    const response = await request(api, urlPath);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  test.each([
    { urlPath: '/api/notes/n1?unexpected=1', method: 'GET', status: 400, code: 'VALIDATION' },
    { urlPath: '/api/unknown', method: 'GET', status: 404, code: 'NOT_FOUND' },
    { urlPath: '/api', method: 'GET', status: 404, code: 'NOT_FOUND' },
    { urlPath: '/api/notes/n1', method: 'POST', status: 403, code: 'CSRF_REJECTED' },
  ])('$method $urlPath returns $code with no-store', async ({ urlPath, method, status, code }) => {
    const response = await request(api, urlPath, { method });
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ code });
    expect(response.headers.get('cache-control')).toBe('no-store');
  });
});

const dir = mkdtempSync(path.join(tmpdir(), 'cache-policy-web-'));
mkdirSync(path.join(dir, 'assets'));
writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>app</title>');
writeFileSync(path.join(dir, 'assets', 'index-abc123.js'), 'console.log(1)');
writeFileSync(path.join(dir, 'assets', '.hidden'), 'hidden');
const web = createWebApp(api, dir);

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('createWebApp cache policy', () => {
  test('passes on the cache policy of the API', async () => {
    const response = await request(web, '/api/health');
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  test.each(['/assets/oud-999.js', '/assets/.hidden', '/oud.js'])('%s returns 404 with no-store', async (urlPath) => {
    const response = await request(web, urlPath);
    expect(response.status).toBe(404);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  test.each([
    ['/admin/accounts', 'no-cache'],
    ['/assets/index-abc123.js', 'public, max-age=31536000, immutable'],
  ])('%s returns %s on success', async (urlPath, cacheControl) => {
    const response = await request(web, urlPath);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe(cacheControl);
  });
});
