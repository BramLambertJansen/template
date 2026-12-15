import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { build, type Rolldown } from 'vite';
import { describe, expect, test } from 'vitest';
import { bundleBudgetKb } from '../../src/web/bundle-budget.ts';

// What exists only in dev (src/web/dev: the role switcher) is not in the production bundle
// (framework §6; devOnlyModules in vite.config.ts). Builds in memory, writes nothing.
const root = path.join(import.meta.dirname, '../..');

type Chunk = { code: string; isEntry: boolean };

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
        ? { code: chunk.code, isEntry: chunk.isEntry }
        : { code: String(chunk.source), isEntry: false },
    ),
  );
}

function productionChunks(): Promise<Chunk[]> {
  built ??= buildChunks();
  return built;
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
});
