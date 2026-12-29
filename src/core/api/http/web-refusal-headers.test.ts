import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import type { App } from './create-app.ts';
import { request } from './request.test-helper.ts';
import { securityHeaders } from './security-headers.ts';
import { createWebApp } from './web.ts';

// Every response of the web app outside /api carries the security headers of the SPA, also the 404 that `isServable`
// gives for a hidden file or a symlink to outside the build. That 404 leaks no content and is never `immutable`.

const dir = mkdtempSync(path.join(tmpdir(), 'refusal-web-'));
mkdirSync(path.join(dir, 'assets'));
writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>app</title>');
writeFileSync(path.join(dir, 'assets', 'index-abc123.js'), 'console.log(1)');
writeFileSync(path.join(dir, '.env'), 'SECRET=1');
const outside = mkdtempSync(path.join(tmpdir(), 'refusal-outside-'));
writeFileSync(path.join(outside, 'secret.txt'), 'outside the build');
symlinkSync(path.join(outside, 'secret.txt'), path.join(dir, 'link.txt'));

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
  rmSync(outside, { recursive: true, force: true });
});

const api: App = { fetch: () => Promise.resolve(Response.json({ api: true })) };
const web = createWebApp(api, dir);

// Paths that `isServable` refuses, with the secret that may never be in the body.
const REFUSED: readonly (readonly [string, string, string])[] = [
  ['hidden file', '/.env', 'SECRET'],
  ['hidden file with %0a', '/.env%0a', 'SECRET'],
  ['symlink to outside the build', '/link.txt', 'outside the build'],
  ['hidden file with double slash', '//.env', 'SECRET'],
];

const EXPECTED_HEADERS = Object.entries(securityHeaders());

describe('web app: refused paths (isServable) get the security headers', () => {
  test('the expected set contains all four headers of securityHeaders()', () => {
    expect(EXPECTED_HEADERS.map(([name]) => name.toLowerCase()).sort()).toEqual([
      'content-security-policy',
      'referrer-policy',
      'strict-transport-security',
      'x-content-type-options',
    ]);
  });

  test.each(REFUSED)('%s: 404 without content', async (_label, urlPath, secret) => {
    const response = await request(web, urlPath);
    expect(response.status).toBe(404);
    expect(await response.text()).not.toContain(secret);
  });

  test.each(REFUSED)('%s: 404 carries all headers of securityHeaders()', async (_label, urlPath) => {
    const response = await request(web, urlPath);
    expect(response.status).toBe(404);
    for (const [name, value] of EXPECTED_HEADERS) {
      expect(response.headers.get(name), name).toBe(value);
    }
  });

  test.each(REFUSED)('%s: 404 gets no immutable cache', async (_label, urlPath) => {
    const response = await request(web, urlPath);
    expect(response.status).toBe(404);
    expect(response.headers.get('cache-control') ?? '').not.toContain('immutable');
  });

  test('a refusal under /assets/ also gets no immutable cache', async () => {
    const response = await request(web, '/assets/.env');
    expect(response.status).toBe(404);
    expect(response.headers.get('cache-control') ?? '').not.toContain('immutable');
    expect(response.headers.get('content-security-policy')).toBe(securityHeaders()['Content-Security-Policy']);
  });

  test('control: an ordinary 404 (missing file) carries the same headers', async () => {
    const response = await request(web, '/oud.js');
    expect(response.status).toBe(404);
    for (const [name, value] of EXPECTED_HEADERS) {
      expect(response.headers.get(name), name).toBe(value);
    }
  });

  test('control: a served file keeps its cache and headers', async () => {
    const response = await request(web, '/assets/index-abc123.js');
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    for (const [name, value] of EXPECTED_HEADERS) {
      expect(response.headers.get(name), name).toBe(value);
    }
  });
});
