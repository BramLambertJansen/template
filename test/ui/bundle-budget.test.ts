import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { build, type Rolldown } from 'vite';
import { expect, test } from 'vitest';
import { bundleBudgetKb } from '../../src/web/bundle-budget.ts';

// Bundle budget (design-system/AC-7): the production bundle does not grow unnoticed. Measured with gzip,
// as a browser fetches it, and per screen: the entry plus the chunks of that route (static closure, each chunk counted once;
// routes under `_app/` also load the layout). Checked are the entry, the heaviest ordinary screen, /design-system separately,
// /login above the entry (records the gain of `sideEffects`), the largest chunk and the CSS.
// The numbers are in src/web/bundle-budget.ts (owned by the app: raise them without touching this protected test).
// There is deliberately no total ceiling for all JS: that grows with every screen (about 15 kB per resource) and turns the
// bundle red while no single screen got heavier; a browser never loads all screens at once.
const BUDGET_KB = bundleBudgetKb;
// The exact file: other routes, such as the example screen beside it, start with the same name and count as ordinary.
const CATALOG = 'src/web/routes/_app/design-system.tsx';
const isCatalog = (route: { readonly label: string }) => route.label.replace('?tsr-split=component', '') === CATALOG;
// Login is found by its screen, not by the name of its route file, which an app may change (spec account-module, AC-93).
const LOGIN_SCREEN = 'src/core/web/account/login/login-page.tsx';
const ROUTES_DIR = 'src/web/routes/';
const LAYOUT = 'src/web/routes/_app.tsx';
const LAYOUT_DIR = 'src/web/routes/_app/';
const root = path.join(import.meta.dirname, '../..');

type Asset = Rolldown.OutputChunk | Rolldown.OutputAsset;

// One production build for all tests in this file.
let built: Promise<Asset[]> | undefined;

function productionAssets(): Promise<Asset[]> {
  built ??= buildAssets();
  return built;
}

async function buildAssets(): Promise<Asset[]> {
  const result = await build({
    configFile: path.join(root, 'vite.config.ts'),
    mode: 'production',
    logLevel: 'silent',
    build: { write: false },
    // Vitest sets NODE_ENV=test; without this the test measures the development build of React.
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  });
  const outputs: Rolldown.RolldownOutput[] = Array.isArray(result) ? result : 'output' in result ? [result] : [];
  return outputs.flatMap((output) => output.output);
}

const gzipKb = (asset: Asset) => gzipSync(asset.type === 'chunk' ? asset.code : asset.source).length / 1024;

/** Chunk plus everything it imports statically (dynamic imports do not count: a browser loads those later). */
function staticClosure<Chunk extends Pick<Rolldown.OutputChunk, 'fileName' | 'imports'>>(
  start: Chunk,
  chunks: ReadonlyMap<string, Chunk>,
) {
  const seen = new Set<string>();
  const visit = (chunk: Chunk) => {
    if (seen.has(chunk.fileName)) return;
    seen.add(chunk.fileName);
    for (const name of chunk.imports) {
      const next = chunks.get(name);
      if (next) visit(next);
    }
  };
  visit(start);
  return seen;
}

const sumKb = (names: ReadonlySet<string>, sizes: ReadonlyMap<string, number>) =>
  [...names].reduce((total, name) => total + (sizes.get(name) ?? 0), 0);

type RouteChunk = Pick<
  Rolldown.OutputChunk,
  'fileName' | 'imports' | 'isDynamicEntry' | 'facadeModuleId' | 'moduleIds'
>;

/** The one dynamic route chunk whose static closure holds the login screen of core. */
function loginRoute<Chunk extends RouteChunk>(chunks: ReadonlyMap<string, Chunk>): Chunk | undefined {
  const isScreen = (id: string) => path.relative(root, id.split('?')[0] ?? id) === LOGIN_SCREEN;
  const found = [...chunks.values()].filter(
    (chunk) =>
      chunk.isDynamicEntry &&
      path.relative(root, chunk.facadeModuleId ?? '').startsWith(ROUTES_DIR) &&
      [...staticClosure(chunk, chunks)].some((name) => chunks.get(name)?.moduleIds.some(isScreen)),
  );
  expect(found.length, 'route chunks that hold the login screen').toBe(1);
  return found[0];
}

type Route = { label: string; kb: number; fileName?: string };

function routeCosts(assets: Asset[]) {
  const chunks = new Map(assets.flatMap((asset) => (asset.type === 'chunk' ? [[asset.fileName, asset] as const] : [])));
  const sizes = new Map(assets.map((asset) => [asset.fileName, gzipKb(asset)] as const));
  const js = [...chunks.values()];
  const entry = js.find((chunk) => chunk.isEntry);
  const labelOf = (chunk: Rolldown.OutputChunk) =>
    chunk.facadeModuleId ? path.relative(root, chunk.facadeModuleId) : chunk.name;
  const layout = js.find(
    (chunk) => chunk.isDynamicEntry && labelOf(chunk).replace('?tsr-split=component', '') === LAYOUT,
  );
  const entryFiles = entry ? staticClosure(entry, chunks) : new Set<string>();
  const routes: Route[] = js
    .filter((chunk) => chunk.isDynamicEntry)
    .map((chunk) => {
      const label = labelOf(chunk);
      // A route under `_app/` also loads the layout chunk `_app.tsx`; so that counts too.
      const extra = label.startsWith(LAYOUT_DIR) && layout ? staticClosure(layout, chunks) : new Set<string>();
      const files = new Set([...entryFiles, ...extra, ...staticClosure(chunk, chunks)]);
      return { label, fileName: chunk.fileName, kb: sumKb(files, sizes) };
    });
  const largest = js.reduce<Route>(
    (max, chunk) =>
      (sizes.get(chunk.fileName) ?? 0) > max.kb ? { label: chunk.fileName, kb: sizes.get(chunk.fileName) ?? 0 } : max,
    { label: '-', kb: 0 },
  );
  const sumOf = (list: readonly Asset[]) => list.reduce((total, asset) => total + (sizes.get(asset.fileName) ?? 0), 0);
  return {
    entry,
    layout,
    routes,
    largest,
    login: routes.find((route) => route.fileName === loginRoute(chunks)?.fileName),
    entryKb: sumKb(entryFiles, sizes),
    cssKb: sumOf(assets.filter((asset) => asset.fileName.endsWith('.css'))),
  };
}

test('the production bundle stays within the budget', async () => {
  const { entry, layout, routes, largest, login, entryKb, cssKb } = routeCosts(await productionAssets());
  const catalog = routes.find(isCatalog);
  expect(entry, 'entry chunk').toBeDefined();
  expect(layout, 'layout chunk _app.tsx').toBeDefined();
  expect(catalog, 'route chunk /design-system').toBeDefined();
  expect(login, 'route chunk /login').toBeDefined();
  const heaviest = routes
    .filter((route) => !isCatalog(route))
    .reduce((max, route) => (route.kb > max.kb ? route : max), { label: '-', kb: 0 });

  expect(entryKb, 'entry closure (kB gzip)').toBeLessThanOrEqual(BUDGET_KB.entry);
  expect(heaviest.kb, `heaviest route ${heaviest.label}, entry plus layout plus route (kB gzip)`).toBeLessThanOrEqual(
    BUDGET_KB.zwaarsteRoute,
  );
  expect(catalog?.kb, `route ${catalog?.label ?? CATALOG}, entry plus layout plus route (kB gzip)`).toBeLessThanOrEqual(
    BUDGET_KB.catalogus,
  );
  expect((login?.kb ?? 0) - entryKb, `/login above the entry (kB gzip)`).toBeLessThanOrEqual(BUDGET_KB.loginBovenEntry);
  expect(largest.kb, `largest chunk ${largest.label} (kB gzip)`).toBeLessThanOrEqual(BUDGET_KB.grootsteChunk);
  expect(cssKb, 'CSS total (kB gzip)').toBeLessThanOrEqual(BUDGET_KB.css);
}, 30_000);

test('account-module/AC-93: in the real build one route chunk holds the login screen of core', async () => {
  const assets = await productionAssets();
  const chunks = new Map(assets.flatMap((asset) => (asset.type === 'chunk' ? [[asset.fileName, asset] as const] : [])));

  expect(() => loginRoute(chunks)).not.toThrow();
}, 30_000);

// Made-up lists of chunks. `file` is the module a chunk was made for, `holds` the modules in it; both from the root.
type Parts = { holds?: string[]; imports?: string[]; dynamic?: boolean };

function made(name: string, file: string, parts: Parts = {}): RouteChunk {
  return {
    fileName: name,
    facadeModuleId: path.join(root, `${file}?tsr-split=component`),
    moduleIds: (parts.holds ?? []).map((id) => path.join(root, id)),
    imports: parts.imports ?? [],
    isDynamicEntry: parts.dynamic ?? true,
  };
}

const listed = (...chunks: RouteChunk[]) => new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
const RENAMED = 'src/web/routes/aanmelden.tsx';

test('account-module/AC-93: login is found under another route file and through a shared chunk', () => {
  const renamed = made('a.js', RENAMED, { holds: [LOGIN_SCREEN] });
  const other = made('b.js', 'src/web/routes/_app/files.tsx');
  const thin = made('c.js', RENAMED, { imports: ['d.js'] });
  // Not a route chunk, although it holds the screen.
  const shared = made('d.js', 'src/web/features/shared.ts', { holds: [LOGIN_SCREEN] });

  expect(loginRoute(listed(renamed, other))?.fileName).toBe('a.js');
  expect(loginRoute(listed(thin, shared, other))?.fileName).toBe('c.js');
});

test('account-module/AC-93: no route chunk with the screen, or two, fails and names login', () => {
  const other = made('b.js', 'src/web/routes/_app/files.tsx');
  const loose = made('d.js', 'src/web/features/shared.ts', { holds: [LOGIN_SCREEN] });
  const one = made('a.js', RENAMED, { imports: ['d.js'] });
  const two = made('e.js', 'src/web/routes/_app/other.tsx', { imports: ['d.js'] });

  expect(() => loginRoute(listed(other, loose))).toThrow(/login/);
  expect(() => loginRoute(listed(one, two, loose))).toThrow(/login/);
});

test('account-module/AC-93: a chunk that is not loaded dynamically does not count, also with the file of a route', () => {
  const route = made('a.js', RENAMED, { holds: [LOGIN_SCREEN] });
  const fixed = made('f.js', 'src/web/routes/__root.tsx', { holds: [LOGIN_SCREEN], dynamic: false });

  expect(loginRoute(listed(fixed, route))?.fileName).toBe('a.js');
  expect(() => loginRoute(listed(fixed))).toThrow(/login/);
});
