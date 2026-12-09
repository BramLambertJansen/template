import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import type { App } from './create-app.ts';
import { request } from './request.test-helper.ts';
import { contentSecurityPolicy } from './security-headers.ts';
import { createWebApp } from './web.ts';

// Production server for one origin (ADR 0049): /api to the API, the rest from the build with the headers of the SPA.

const dir = mkdtempSync(path.join(tmpdir(), 'web-'));
mkdirSync(path.join(dir, 'assets'));
writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>app</title>');
writeFileSync(path.join(dir, 'assets', 'index-abc123.js'), 'console.log(1)');
writeFileSync(path.join(dir, 'robots.txt'), 'User-agent: *');
writeFileSync(path.join(dir, '.env'), 'SECRET=1');
mkdirSync(path.join(dir, '.well-known'));
writeFileSync(path.join(dir, '.well-known', 'security.txt'), 'Contact: mailto:security@example.test');
const outside = mkdtempSync(path.join(tmpdir(), 'outside-'));
writeFileSync(path.join(outside, 'secret.txt'), 'outside the build');
symlinkSync(path.join(outside, 'secret.txt'), path.join(dir, 'link.txt'));

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
  rmSync(outside, { recursive: true, force: true });
});

// The real API sets secureHeaders() itself; the fake API sets its own CSP, so it shows that createWebApp does not
// overwrite it.
const API_CSP = "default-src 'none'";
const api: App = {
  fetch: (incoming) =>
    Promise.resolve(
      Response.json(
        { api: new URL(incoming.url).pathname, method: incoming.method },
        { headers: { 'Content-Security-Policy': API_CSP } },
      ),
    ),
};
const web = createWebApp(api, dir);

describe('createWebApp', () => {
  test('/api and /api/* go unchanged to the API', async () => {
    const response = await request(web, '/api/auth/sign-in', { method: 'POST' });
    expect(await response.json()).toEqual({ api: '/api/auth/sign-in', method: 'POST' });
    expect(await (await request(web, '/api')).json()).toEqual({ api: '/api', method: 'GET' });
  });

  test('/ returns index.html with the CSP of the SPA and without cache', async () => {
    const response = await request(web, '/');
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('<title>app</title>');
    expect(response.headers.get('content-security-policy')).toBe(contentSecurityPolicy());
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('cache-control')).toBe('no-cache');
  });

  test('a screen route without a file returns index.html', async () => {
    const response = await request(web, '/admin/accounts');
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('<title>app</title>');
    expect(response.headers.get('cache-control')).toBe('no-cache');
  });

  test('an asset with a hash may be cached indefinitely and has the headers', async () => {
    const response = await request(web, '/assets/index-abc123.js');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('javascript');
    expect(response.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(response.headers.get('content-security-policy')).toBe(contentSecurityPolicy());
  });

  test('another file from the build is served, without indefinite cache', async () => {
    const response = await request(web, '/robots.txt');
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-cache');
  });

  test('a missing file is 404, not index.html', async () => {
    expect((await request(web, '/assets/old-999.js')).status).toBe(404);
    expect((await request(web, '/old.js')).status).toBe(404);
  });

  test('nothing comes from outside the build: path with .. or percent-encoding', async () => {
    for (const probe of ['/../package.json', '/assets/../../package.json', '/%2e%2e/package.json']) {
      const response = await request(web, probe);
      expect(await response.text()).not.toContain('"name"');
    }
  });

  test('POST outside /api is 404', async () => {
    expect((await request(web, '/', { method: 'POST' })).status).toBe(404);
  });

  test('without index.html it refuses to start', () => {
    expect(() => createWebApp(api, path.join(dir, 'assets'))).toThrow(/index.html is missing/);
  });

  test('API responses keep their own headers: no SPA CSP and no cache-control', async () => {
    const response = await request(web, '/api/health');
    expect(response.headers.get('content-security-policy')).toBe(API_CSP);
    expect(response.headers.get('cache-control')).toBeNull();
  });

  test('/apix is not an API route but a screen route', async () => {
    const response = await request(web, '/apix');
    expect(await response.text()).toContain('<title>app</title>');
  });

  test('HEAD on a screen route and an asset', async () => {
    expect((await request(web, '/admin', { method: 'HEAD' })).status).toBe(200);
    expect((await request(web, '/assets/index-abc123.js', { method: 'HEAD' })).status).toBe(200);
  });

  test('no hidden files, but /.well-known/ is served', async () => {
    expect((await request(web, '/.env')).status).toBe(404);
    const response = await request(web, '/.well-known/security.txt');
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('Contact:');
  });

  test('a symlink to outside the build is not followed', async () => {
    const response = await request(web, '/link.txt');
    expect(response.status).toBe(404);
    expect(await response.text()).not.toContain('outside the build');
  });
});
