import { copy } from '#web/copy/ui.ts';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { build, type Rolldown } from 'vite';
import { describe, expect, test } from 'vitest';
import { bundleBudgetKb } from '../../src/web/bundle-budget.ts';

// What exists only in dev (src/web/dev: the role switcher) is not in the production bundle
// (framework §6; devOnlyModules in vite.config.ts). Builds in memory, writes nothing.
const root = path.join(import.meta.dirname, '../..');

type Chunk = {
  code: string;
  isEntry: boolean;
  moduleIds: readonly string[];
  fileName: string;
  imports: readonly string[];
};

// One production build for all tests in this file.
let built: Promise<Chunk[]> | undefined;

async function buildChunks(): Promise<Chunk[]> {
  const result = await build({
    configFile: path.join(root, 'vite.config.ts'),
    mode: 'production',
    logLevel: 'silent',
    build: { write: false },
  });
  const outputs: Rolldown.RolldownOutput[] = Array.isArray(result) ? result : 'output' in result ? [result] : [];
  return outputs.flatMap((output) =>
    output.output.map((chunk) =>
      chunk.type === 'chunk'
        ? {
            code: chunk.code,
            isEntry: chunk.isEntry,
            moduleIds: chunk.moduleIds,
            fileName: chunk.fileName,
            imports: chunk.imports,
          }
        : { code: String(chunk.source), isEntry: false, moduleIds: [], fileName: chunk.fileName, imports: [] },
    ),
  );
}

function productionChunks(): Promise<Chunk[]> {
  built ??= buildChunks();
  return built;
}

// Spec account-module: the module has code in src/core/api and in src/core/web; only the web part may reach the browser.
function serverModules(moduleIds: readonly string[]): string[] {
  return moduleIds.filter((id) => /\/(src\/core\/api|src\/api)\/|\/node_modules\/drizzle-orm\//.test(id));
}

/** The start chunks plus everything they import statically (a browser loads dynamic imports later). */
function staticClosure(start: readonly Chunk[], chunks: readonly Chunk[]): ReadonlySet<Chunk> {
  const byName = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
  const seen = new Set<Chunk>();
  const visit = (chunk: Chunk) => {
    if (seen.has(chunk)) return;
    seen.add(chunk);
    for (const name of chunk.imports) {
      const next = byName.get(name);
      if (next) visit(next);
    }
  };
  start.forEach(visit);
  return seen;
}

// Only for development: nothing of it may reach production.
const DEV_FOLDER = path.join(root, 'src/web/dev/');
const modulesOf = (chunks: Iterable<Chunk>) => [...chunks].flatMap((chunk) => chunk.moduleIds);

// Spec account-module PR 2b: the sign-in client and the packages it stands on.
const AUTH_CLIENT = path.join(root, 'src/core/web/lib/auth.ts');
const isBetterAuth = (id: string) => /\/node_modules\/(better-auth|@better-auth\/[^/]+)\//.test(id);
const signInModules = (moduleIds: readonly string[]) =>
  moduleIds.filter((id) => id === AUTH_CLIENT || isBetterAuth(id)).map((id) => path.relative(root, id));

describe('production bundle', () => {
  test('does not contain the role switcher from src/web/dev (spec accounts/AC-8)', async () => {
    const chunks = await productionChunks();
    const bundle = chunks.map((chunk) => chunk.code).join('\n');

    expect(bundle).toContain(copy.login.title);
    expect(modulesOf(chunks).filter((id) => id.startsWith(DEV_FOLDER))).toStrictEqual([]);
    // Both wordings, because the texts of the switcher belong to the app and an app may not have a set for them.
    for (const text of [
      'Lokaal inloggen als',
      'Rol wisselen (alleen lokaal)',
      'Sign in locally as',
      'Switch role (local only)',
    ])
      expect(bundle).not.toContain(text);
  }, 30_000);

  test('contains the catalog ("Open dialog") in a chunk other than the entry chunk (spec design-system/AC-6)', async () => {
    const chunks = await productionChunks();

    const withCatalogue = chunks.filter((chunk) => chunk.code.includes('Open dialog'));
    expect(withCatalogue.length).toBeGreaterThan(0);
    expect(withCatalogue.filter((chunk) => chunk.isEntry)).toStrictEqual([]);
    expect(chunks.some((chunk) => chunk.isEntry)).toBe(true);
  }, 30_000);

  // TopbarShell is in the start bundle (AppLayout can render it on /design-system, spec schillen); the catalogue stays lazy.
  test('schillen/AC-17: the entry chunk does not contain the catalog and fits within the entry budget', async () => {
    const chunks = await productionChunks();
    const entries = chunks.filter((chunk) => chunk.isEntry);
    expect(entries.length).toBeGreaterThan(0);
    expect(chunks.some((chunk) => !chunk.isEntry && chunk.code.includes('Open dialog'))).toBe(true);
    for (const entry of entries) expect(entry.code).not.toContain('Open dialog');
    const entryKb = entries.reduce((sum, entry) => sum + gzipSync(entry.code).length, 0) / 1024;
    expect(entryKb).toBeLessThanOrEqual(bundleBudgetKb.entry);
  }, 30_000);

  test('account-module/AC-20: holds the account module without code from src/core/api, src/api or drizzle-orm', async () => {
    const moduleIds = (await productionChunks()).flatMap((chunk) => chunk.moduleIds);

    // Proof that the build holds the module and that the ids are readable.
    expect(moduleIds).toContain(path.join(root, 'src/core/web/account/accounts/accounts-page.tsx'));
    expect(moduleIds).toContain(path.join(root, 'src/core/shared/account/contracts.ts'));
    expect(serverModules(moduleIds)).toStrictEqual([]);
  }, 30_000);

  test('account-module/AC-35: neither the entry nor the layout _app.tsx holds the sign-in client or better-auth', async () => {
    const chunks = await productionChunks();
    const entries = chunks.filter((chunk) => chunk.isEntry);
    const layoutModule = `${path.join(root, 'src/web/routes/_app.tsx')}?tsr-split=component`;
    const layouts = chunks.filter((chunk) => chunk.moduleIds.includes(layoutModule));
    const entry = staticClosure(entries, chunks);
    const layout = staticClosure(layouts, chunks);
    const outside = modulesOf(chunks.filter((chunk) => !entry.has(chunk) && !layout.has(chunk)));

    // Proof that both starts are found and that the ids are readable.
    expect(entries.length).toBeGreaterThan(0);
    expect(layouts).toHaveLength(1);
    // Proof that the closure follows static imports: react-dom is in a chunk that the entry only imports.
    const isReactDom = (id: string) => id.includes('/node_modules/react-dom/');
    expect(modulesOf(entries).some(isReactDom)).toBe(false);
    expect(modulesOf(entry).some(isReactDom)).toBe(true);
    expect(modulesOf(entry)).toContain(path.join(root, 'src/core/web/account/queries.ts'));

    expect(signInModules(modulesOf(entry)), 'entry').toStrictEqual([]);
    expect(signInModules(modulesOf(layout)), 'layout _app.tsx').toStrictEqual([]);

    // Proof that the check sees the client and the package where they are.
    expect(outside).toContain(AUTH_CLIENT);
    expect(outside.some(isBetterAuth)).toBe(true);
  }, 30_000);

  test('account-module/AC-71: of the own account the entry holds only the search of the email confirmation', async () => {
    const chunks = await productionChunks();
    const entries = chunks.filter((chunk) => chunk.isEntry);
    const entry = staticClosure(entries, chunks);
    const held = modulesOf(entry).map((id) => path.relative(root, id.split('?')[0] ?? id));
    const outside = modulesOf(chunks.filter((chunk) => !entry.has(chunk))).map((id) =>
      path.relative(root, id.split('?')[0] ?? id),
    );
    const folder = 'src/core/web/account/own-account/';

    expect(entries.length).toBeGreaterThan(0);
    expect([...new Set(held.filter((id) => id.startsWith(folder)))]).toStrictEqual([`${folder}search.ts`]);
    expect(held).not.toContain('src/core/shared/account/schemas.ts');
    expect(held).not.toContain('src/core/web/ui/section.tsx');
    // Proof that the check sees them where they are.
    expect(outside).toContain(`${folder}account-page.tsx`);
    expect(outside).toContain('src/core/shared/account/schemas.ts');
    expect(outside).toContain('src/core/web/ui/section.tsx');
  }, 30_000);

  test('account-module/AC-92: of the login folder the entry holds only the search and the beforeLoad', async () => {
    const chunks = await productionChunks();
    const entries = chunks.filter((chunk) => chunk.isEntry);
    const entry = staticClosure(entries, chunks);
    const relative = (ids: readonly string[]) => ids.map((id) => path.relative(root, id.split('?')[0] ?? id));
    const held = relative(modulesOf(entry));
    const outside = relative(modulesOf(chunks.filter((chunk) => !entry.has(chunk))));
    const folder = 'src/core/web/account/login/';

    expect(entries.length).toBeGreaterThan(0);
    expect([...new Set(held.filter((id) => id.startsWith(folder)))].sort()).toStrictEqual([
      `${folder}search.ts`,
      `${folder}skip-sign-in.ts`,
    ]);
    // Proof that the check sees the screen where it is.
    expect(outside).toContain(`${folder}login-page.tsx`);
  }, 30_000);

  // The entry runs after the chunks it imports. So the setting in the entry comes too late for a schema in a shared chunk:
  // zod then tries `new Function`, which the CSP reports. test/ui/zod-csp-bundle.test.ts proves what the setting does.
  test('account-module/AC-56: the setting of zod is in the chunk of zod itself, after it', async () => {
    const chunks = await productionChunks();
    const isZod = (id: string) => /\/node_modules\/zod\//.test(id);
    const withZod = chunks.filter((chunk) => chunk.moduleIds.some(isZod));

    expect(withZod).toHaveLength(1);
    const [chunk] = withZod;
    expect(chunk?.moduleIds.at(-1)).toBe(path.join(root, 'src/core/web/lib/zod-config.ts'));
    expect(chunk?.moduleIds.slice(0, -1).filter((id) => !isZod(id))).toStrictEqual([]);
  }, 30_000);

  test('account-module/AC-20: the check names server code and drizzle-orm (control)', () => {
    const server = [
      '/repo/src/core/api/account/index.ts',
      '/repo/src/api/app.ts',
      '/repo/node_modules/.pnpm/drizzle-orm@1.0.0/node_modules/drizzle-orm/index.js',
    ];
    const browser = ['/repo/src/core/web/lib/api-client.ts', '/repo/src/core/shared/account/paths.ts'];

    expect(serverModules([...browser, ...server])).toStrictEqual(server);
  });
});
