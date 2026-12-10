import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import type { App } from './create-app.ts';
import { request } from './request.test-helper.ts';
import { createWebApp } from './web.ts';

// Spec files, AC-5: createWebApp(api, webDir, { uploadOrigin }) puts that origin next to 'self' in connect-src of the
// SPA headers; with null, without a value and without options connect-src is exactly 'self'. The API responses stay
// untouched.

const dir = mkdtempSync(path.join(tmpdir(), 'web-upload-'));
writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>app</title>');
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

const ORIGIN = 'https://opslag.example.test';
const api: App = {
  fetch: () =>
    Promise.resolve(Response.json({ ok: true }, { headers: { 'Content-Security-Policy': "default-src 'none'" } })),
};

async function connectSrc(web: App, requestPath = '/'): Promise<string[]> {
  const response = await request(web, requestPath);
  const policy = response.headers.get('content-security-policy') ?? '';
  const found = policy
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith('connect-src '));
  if (found === undefined) throw new Error(`connect-src missing in: ${policy}`);
  return found.split(/\s+/).slice(1);
}

describe('files/AC-5: createWebApp and connect-src', () => {
  test("files/AC-5: with uploadOrigin O connect-src contains exactly 'self' and O, on the SPA and on a screen route", async () => {
    const web = createWebApp(api, dir, { uploadOrigin: ORIGIN });

    expect(await connectSrc(web, '/')).toStrictEqual(["'self'", ORIGIN]);
    expect(await connectSrc(web, '/bestanden')).toStrictEqual(["'self'", ORIGIN]);
  });

  test('files/AC-5: a refused path (404) also carries the same CSP with O', async () => {
    const web = createWebApp(api, dir, { uploadOrigin: ORIGIN });

    const response = await request(web, '/.env');

    expect(response.status).toBe(404);
    expect(response.headers.get('content-security-policy')).toContain(`connect-src 'self' ${ORIGIN}`);
  });

  test.each([
    ['uploadOrigin null', () => createWebApp(api, dir, { uploadOrigin: null })],
    ['options without uploadOrigin', () => createWebApp(api, dir, {})],
    ['without options (without an adapter)', () => createWebApp(api, dir)],
  ])("files/AC-5: %s gives connect-src exactly 'self'", async (_, build) => {
    expect(await connectSrc(build())).toStrictEqual(["'self'"]);
  });

  test('files/AC-5: the CSP of the API response stays that of the API, also with uploadOrigin', async () => {
    const web = createWebApp(api, dir, { uploadOrigin: ORIGIN });

    const response = await request(web, '/api/health');

    expect(response.headers.get('content-security-policy')).toBe("default-src 'none'");
  });
});
