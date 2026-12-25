import path from 'node:path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { tanstackRouter } from '@tanstack/router-plugin/vite';
import react from '@vitejs/plugin-react';
import pkg from './package.json' with { type: 'json' };
import { securityHeaders } from './src/core/api/http/security-headers.ts';
import { catalogusIndex } from './scripts/kit/catalogus-index.ts';

// Fixed nonce only for the dev server: Vite and the React preamble set inline tags. The build and `vite preview`
// use exactly the CSP from framework §6, without a nonce (src/core/api/http/security-headers.ts, also for the production server).
const DEV_NONCE = 'dev-only-nonce';

// One source: browserslist in package.json ("safari >= 16.4") → build.target ("safari16.4").
function buildTarget(queries: readonly string[]): string[] {
  return queries.map((query) => {
    const match = /^(\w+) >= ([\d.]+)$/.exec(query);
    if (match?.[1] === undefined || match[2] === undefined) {
      throw new Error(`browserslist line cannot be translated to build.target: ${query}`);
    }
    return `${match[1]}${match[2]}`;
  });
}

// src/web/dev/ (role switcher) exists only in dev (framework §6): at build every module from it becomes an empty
// module. So use them only via a dynamic import behind isDev; test/ui/bundle.test.ts proves it.
const DEV_ONLY_DIR = path.join(import.meta.dirname, 'src/web/dev') + path.sep;
const DEV_ONLY_ID = '\0dev-only';

export function devOnlyModules(): Plugin {
  return {
    name: 'dev-only-modules',
    apply: 'build',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
      return resolved?.id.startsWith(DEV_ONLY_DIR) === true ? DEV_ONLY_ID : null;
    },
    load(id) {
      return id === DEV_ONLY_ID ? 'export {};' : null;
    },
  };
}

// Locally the page must open on APP_ORIGIN: from another address (the 127.0.0.1 link Vite itself shows, a network IP)
// the CSRF check and Better Auth refuse every POST ("je verzoek is geweigerd"). A GET on another address therefore goes
// with a redirect to APP_ORIGIN; the terminal shows that link alongside.
export function redirectToAppOrigin(
  request: {
    readonly method?: string | undefined;
    readonly host?: string | undefined;
    readonly url?: string | undefined;
  },
  appOrigin: string,
): string | null {
  const target = new URL(appOrigin);
  if (request.method !== 'GET' || request.host === undefined || request.host === target.host) return null;
  return new URL(request.url ?? '/', target).href;
}

function sameOriginAsApp(appOrigin: string): Plugin {
  return {
    name: 'same-origin-as-app',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const location = redirectToAppOrigin({ method: req.method, host: req.headers.host, url: req.url }, appOrigin);
        if (location === null) {
          next();
          return;
        }
        res.writeHead(307, { location });
        res.end();
      });
      server.httpServer?.once('listening', () => {
        server.config.logger.info(`\n  → Open ${appOrigin} (APP_ORIGIN); another address is redirected there.\n`);
      });
    },
  };
}

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, import.meta.dirname, '');
  const webPort = Number(env['WEB_PORT'] ?? '5173');
  const apiTarget = `http://127.0.0.1:${env['API_PORT'] ?? '8787'}`;
  const proxy = { '/api': { target: apiTarget } };
  const isDev = command === 'serve' && mode === 'development';

  // In the runner (ADR 0044) the repo is read-only: the cache then goes to RUNNER_CACHE_DIR.
  const runnerCache = env['RUNNER_CACHE_DIR'];

  return {
    root: 'src/web',
    ...(runnerCache === undefined ? {} : { cacheDir: runnerCache }),
    envDir: import.meta.dirname,
    // File routes (framework §5): the plugin writes src/web/routeTree.gen.ts (generated, but committed for typecheck).
    plugins: [
      catalogusIndex(import.meta.dirname),
      devOnlyModules(),
      ...(env['APP_ORIGIN'] === undefined ? [] : [sameOriginAsApp(env['APP_ORIGIN'])]),
      tanstackRouter({
        target: 'react',
        routesDirectory: path.join(import.meta.dirname, 'src/web/routes'),
        generatedRouteTree: path.join(import.meta.dirname, 'src/web/routeTree.gen.ts'),
        autoCodeSplitting: true,
      }),
      react(),
      // Tokens and utilities from src/web/styles/app.css (framework §7).
      tailwindcss(),
    ],
    html: isDev ? { cspNonce: DEV_NONCE } : {},
    build: {
      outDir: '../../dist/web',
      emptyOutDir: true,
      target: buildTarget(pkg.browserslist),
      // Since Vite 8.4 everything the entry loads at once lands in one chunk. React apart: a browser keeps it cached over
      // releases of the app, and the entry stays within the budget (src/web/bundle-budget.ts).
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              { name: 'react', test: /[\\/]node_modules[\\/](?:react|react-dom|scheduler)[\\/]/ },
              // zod together with its setting: a chunk with a schema imports this one, so the setting always comes first.
              // Apart from each other a shared chunk creates its schemas before the entry sets `jitless`, and the CSP reports it.
              {
                name: 'zod',
                test: /[\\/]node_modules[\\/]zod[\\/]|[\\/]src[\\/]core[\\/]web[\\/]lib[\\/]zod-config\.ts$/,
              },
            ],
          },
        },
      },
    },
    server: { host: '127.0.0.1', port: webPort, strictPort: true, proxy, headers: securityHeaders(DEV_NONCE) },
    preview: { host: '127.0.0.1', port: webPort, strictPort: true, proxy, headers: securityHeaders() },
  };
});
