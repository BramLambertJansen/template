import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { build, type Rolldown } from 'vite';
import { describe, expect, test } from 'vitest';
import { bundleBudgetKb } from '../../src/web/bundle-budget.ts';

// What exists only in dev (src/web/dev: the role switcher) is not in the production bundle
// (framework §6; devOnlyModules in vite.config.ts). Builds in memory, writes nothing.
const root = path.join(import.meta.dirname, '../..');

type Chunk = { code: string; isEntry: boolean; moduleIds: readonly string[] };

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
        ? { code: chunk.code, isEntry: chunk.isEntry, moduleIds: chunk.moduleIds }
        : { code: String(chunk.source), isEntry: false, moduleIds: [] },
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

describe('production bundle', () => {
  test('does not contain the role switcher from src/web/dev (spec accounts/AC-8)', async () => {
    const bundle = (await productionChunks()).map((chunk) => chunk.code).join('\n');

    expect(bundle).toContain('Inloggen');
    expect(bundle).not.toContain('Lokaal inloggen als');
    expect(bundle).not.toContain('Rol wisselen (alleen lokaal)');
  }, 30_000);

  test('contains the catalog ("Dialoog openen") in a chunk other than the entry chunk (spec design-system/AC-6)', async () => {
    const chunks = await productionChunks();

    const withCatalogue = chunks.filter((chunk) => chunk.code.includes('Dialoog openen'));
    expect(withCatalogue.length).toBeGreaterThan(0);
    expect(withCatalogue.filter((chunk) => chunk.isEntry)).toStrictEqual([]);
    expect(chunks.some((chunk) => chunk.isEntry)).toBe(true);
  }, 30_000);

  // TopbarShell is in the start bundle (AppLayout can render it on /design-system, spec schillen); the catalogue stays lazy.
  test('schillen/AC-17: the entry chunk does not contain the catalog and fits within the entry budget', async () => {
    const chunks = await productionChunks();
    const entries = chunks.filter((chunk) => chunk.isEntry);
    expect(entries.length).toBeGreaterThan(0);
    expect(chunks.some((chunk) => !chunk.isEntry && chunk.code.includes('Dialoog openen'))).toBe(true);
    for (const entry of entries) expect(entry.code).not.toContain('Dialoog openen');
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
