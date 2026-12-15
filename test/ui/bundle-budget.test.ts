import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { build, type Rolldown } from 'vite';
import { expect, test } from 'vitest';
import { bundleBudgetKb } from '../../src/web/bundle-budget.ts';

// Bundle budget (roadmap part 4; design-system/AC-7): the production bundle does not grow unnoticed. Measured with gzip,
// as a browser fetches it, and per screen: the entry plus the chunks of that route (static closure, each chunk counted once;
// routes under `_app/` also load the layout). Checked are the entry, the heaviest ordinary screen, /design-system separately,
// /login above the entry (records the gain of `sideEffects`), the largest chunk and the CSS.
// The numbers are in src/web/bundle-budget.ts (owned by the app: raise them without touching this protected test).
// There is deliberately no total ceiling for all JS: that grows with every screen (about 15 kB per resource) and turns the
// bundle red while no single screen got heavier; a browser never loads all screens at once.
const BUDGET_KB = bundleBudgetKb;
const CATALOGUS = 'routes/_app/design-system';
const LOGIN = 'src/web/routes/login.tsx';
const LAYOUT = 'src/web/routes/_app.tsx';
const LAYOUT_DIR = 'src/web/routes/_app/';
const root = path.join(import.meta.dirname, '../..');

type Asset = Rolldown.OutputChunk | Rolldown.OutputAsset;

async function productionAssets(): Promise<Asset[]> {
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
function staticClosure(start: Rolldown.OutputChunk, chunks: ReadonlyMap<string, Rolldown.OutputChunk>) {
  const seen = new Set<string>();
  const visit = (chunk: Rolldown.OutputChunk) => {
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

type Route = { label: string; kb: number };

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
      return { label, kb: sumKb(new Set([...entryFiles, ...extra, ...staticClosure(chunk, chunks)]), sizes) };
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
    entryKb: sumKb(entryFiles, sizes),
    cssKb: sumOf(assets.filter((asset) => asset.fileName.endsWith('.css'))),
  };
}

test('the production bundle stays within the budget', async () => {
  const { entry, layout, routes, largest, entryKb, cssKb } = routeCosts(await productionAssets());
  const catalogus = routes.find((route) => route.label.includes(CATALOGUS));
  const login = routes.find((route) => route.label.replace('?tsr-split=component', '') === LOGIN);
  expect(entry, 'entry chunk').toBeDefined();
  expect(layout, 'layout chunk _app.tsx').toBeDefined();
  expect(catalogus, 'route chunk /design-system').toBeDefined();
  expect(login, 'route chunk /login').toBeDefined();
  const heaviest = routes
    .filter((route) => !route.label.includes(CATALOGUS))
    .reduce((max, route) => (route.kb > max.kb ? route : max), { label: '-', kb: 0 });

  expect(entryKb, 'entry closure (kB gzip)').toBeLessThanOrEqual(BUDGET_KB.entry);
  expect(heaviest.kb, `heaviest route ${heaviest.label}, entry plus layout plus route (kB gzip)`).toBeLessThanOrEqual(
    BUDGET_KB.zwaarsteRoute,
  );
  expect(
    catalogus?.kb,
    `route ${catalogus?.label ?? CATALOGUS}, entry plus layout plus route (kB gzip)`,
  ).toBeLessThanOrEqual(BUDGET_KB.catalogus);
  expect((login?.kb ?? 0) - entryKb, `/login above the entry (kB gzip)`).toBeLessThanOrEqual(BUDGET_KB.loginBovenEntry);
  expect(largest.kb, `largest chunk ${largest.label} (kB gzip)`).toBeLessThanOrEqual(BUDGET_KB.grootsteChunk);
  expect(cssKb, 'CSS total (kB gzip)').toBeLessThanOrEqual(BUDGET_KB.css);
}, 30_000);
