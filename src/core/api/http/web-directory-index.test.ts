import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { createWebApp } from './web.ts';

const roots: string[] = [];
afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function fixture() {
  const dir = mkdtempSync(path.join(tmpdir(), 'web-directory-index-'));
  roots.push(dir);
  const root = path.join(dir, 'build');
  mkdirSync(root);
  writeFileSync(path.join(root, 'index.html'), '<title>App</title>');
  const outside = path.join(dir, 'outside.html');
  writeFileSync(outside, 'outside-the-build-fixture');
  return { root, outside };
}

const api = { fetch: () => Promise.resolve(new Response(null, { status: 404 })) };

test.each([
  ['GET', '/docs'],
  ['GET', '/docs/'],
  ['HEAD', '/docs'],
  ['HEAD', '/docs/'],
])('a directory index via a symlink outside the build stays blocked: %s %s', async (method, url) => {
  const { root, outside } = fixture();
  mkdirSync(path.join(root, 'docs'));
  symlinkSync(outside, path.join(root, 'docs', 'index.html'));
  const web = createWebApp(api, root);

  const response = await web.fetch(new Request(`http://localhost${url}`, { method }));
  const text = await response.text();
  expect(response.status).toBe(404);
  expect(text).not.toContain('outside-the-build-fixture');
});

test('a root index via a symlink outside the build is refused at startup', () => {
  const { root, outside } = fixture();
  rmSync(path.join(root, 'index.html'));
  symlinkSync(outside, path.join(root, 'index.html'));

  expect(() => createWebApp(api, root)).toThrow(/index.html.*outside/);
});

test('a directory index via a symlink inside the build stays available', async () => {
  const { root } = fixture();
  mkdirSync(path.join(root, 'docs'));
  writeFileSync(path.join(root, 'page.html'), '<title>Documentation</title>');
  symlinkSync(path.join(root, 'page.html'), path.join(root, 'docs', 'index.html'));
  const web = createWebApp(api, root);

  const response = await web.fetch(new Request('http://localhost/docs/'));
  expect(response.status).toBe(200);
  expect(await response.text()).toContain('<title>Documentation</title>');
});

test('a root index via a symlink inside the build stays available for the SPA', async () => {
  const { root } = fixture();
  writeFileSync(path.join(root, 'page.html'), '<title>App via symlink</title>');
  rmSync(path.join(root, 'index.html'));
  symlinkSync(path.join(root, 'page.html'), path.join(root, 'index.html'));
  const web = createWebApp(api, root);

  const response = await web.fetch(new Request('http://localhost/admin'));
  expect(response.status).toBe(200);
  expect(await response.text()).toContain('<title>App via symlink</title>');
});
