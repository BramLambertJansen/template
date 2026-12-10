import { existsSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import type { App } from './create-app.ts';
import { securityHeaders } from './security-headers.ts';

// Production server for one origin (ADR 0049): /api goes to the API app, the rest is the built SPA from `vite build`
// (dist/web) with the headers from security-headers.ts. Files in /assets/ have a hash in the name and may stay
// in the cache without limit; index.html and other files never without revalidation. A screen route without a file
// (e.g. /admin/accounts) gets index.html; the router in the browser takes over.

const IMMUTABLE = 'public, max-age=31536000, immutable';
const REVALIDATE = 'no-cache';

// Only a path without an extension is a screen route; a missing file (/oud.js) stays 404.
function isScreenRoute(requestPath: string): boolean {
  return path.posix.extname(requestPath) === '';
}

// Defence in depth: no hidden files (except /.well-known/) and no symlink to outside the build.
function isServable(root: string, requestPath: string): boolean {
  const segments = requestPath.split('/');
  if (segments.some((segment, index) => segment.startsWith('.') && !(index === 1 && segment === '.well-known'))) {
    return false;
  }
  const file = path.join(root, requestPath);
  if (!existsSync(file)) return true;
  const real = realpathSync(file);
  if (real !== root && !real.startsWith(root + path.sep)) return false;
  if (!statSync(real).isDirectory()) return true;
  const index = path.join(real, 'index.html');
  if (!existsSync(index)) return true;
  return realpathSync(index).startsWith(root + path.sep);
}

export interface WebAppOptions {
  // The uploadOrigin of the storage adapter (spec bestandsopslag, AC-5): goes next to 'self' in connect-src; null or
  // absent = only 'self'.
  readonly uploadOrigin?: string | null;
}

export function createWebApp(api: App, webDir: string, options: WebAppOptions = {}): App {
  const root = realpathSync(path.resolve(webDir));
  if (!existsSync(path.join(root, 'index.html'))) {
    throw new Error(`createWebApp: ${root}/index.html is missing; run pnpm build first`);
  }
  if (!isServable(root, '/index.html')) {
    throw new Error(`createWebApp: ${root}/index.html lies outside the build`);
  }
  const headers = securityHeaders(undefined, options.uploadOrigin);
  const app = new Hono();

  // First /api: the middleware below (SPA headers, cache) may never touch API responses (web.test.ts guards that).
  app.all('/api', async (c) => api.fetch(c.req.raw));
  app.all('/api/*', async (c) => api.fetch(c.req.raw));
  // A refused or missing file also gets the SPA headers. Only a successful response may be stored.
  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    const setHeaders = () => {
      for (const [name, value] of Object.entries(headers)) c.header(name, value);
    };
    if (!isServable(root, c.req.path)) {
      setHeaders();
      return c.notFound();
    }
    await next();
    setHeaders();
    if (c.res.ok) c.header('Cache-Control', c.req.path.startsWith('/assets/') ? IMMUTABLE : REVALIDATE);
  });
  app.get('/assets/*', serveStatic({ root }), (c) => c.notFound());
  app.get('*', serveStatic({ root }));
  app.get('*', async (c, next) => {
    if (!isScreenRoute(c.req.path)) return c.notFound();
    await next();
  });
  app.get('*', serveStatic({ root, path: 'index.html' }));
  return { fetch: async (request) => app.fetch(request) };
}
