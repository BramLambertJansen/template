import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Plugin } from 'vite';
import type { CacheKeyIdGenerator } from 'vitest/node';
import { afterEach, describe, expect, test } from 'vitest';
import { catalogusIndex } from '../../scripts/kit/catalogus-index.ts';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

// Spec push-gate-by-path, rule 5: Vitest's module cache may not keep a stale component list.
const REPO = path.join(import.meta.dirname, '../..');
const METADATA = 'src/web/ui/component-metadata.ts';
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** The generators that the plugin registers when Vitest calls its `configureVitest` hook. */
function generators(plugin: Plugin): CacheKeyIdGenerator[] {
  const registered: CacheKeyIdGenerator[] = [];
  const context = { defineCacheKeyGenerator: (callback: CacheKeyIdGenerator) => registered.push(callback) };
  const hook = unsafeCast<(value: typeof context) => void>(plugin.configureVitest, 'the hook reads only this method');
  hook(context);
  return registered;
}

describe('catalogusIndex and the module cache', () => {
  test('push-gate-by-path/AC-16: the generator excludes the component list from the cache, and only that', () => {
    const registered = generators(catalogusIndex(REPO));
    expect(registered).toHaveLength(1);
    const keyOf = (file: string) =>
      registered[0]?.(
        unsafeCast<Parameters<CacheKeyIdGenerator>[0]>({ id: file, sourceCode: '' }, 'only the id matters'),
      );

    expect(keyOf(path.join(REPO, METADATA))).toBe(false);
    expect(keyOf(`${path.join(REPO, METADATA)}?v=1`)).toBe(false);
    expect(keyOf(path.join(REPO, 'src/web/ui/index.ts'))).toBeUndefined();
  });
});

const component = (name: string): string => `export function ${name}() {\n  return null;\n}\n`;

/** A tiny project with the real plugin, whose one test writes the component names it sees to names.json. */
function project(): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'catalogus-cache-')));
  dirs.push(dir);
  symlinkSync(path.join(REPO, 'node_modules'), path.join(dir, 'node_modules'));
  const plugin = JSON.stringify(path.join(REPO, 'scripts/kit/catalogus-index.ts'));
  const files: Record<string, string> = {
    'package.json': '{ "private": true, "type": "module" }\n',
    'vitest.config.ts': [
      `import { catalogusIndex } from ${plugin};`,
      "export default { cacheDir: '.cache/vite', plugins: [catalogusIndex(import.meta.dirname)],",
      "  test: { include: ['test/list.test.ts'] } };",
    ].join('\n'),
    [METADATA]: 'export const components: { naam: string }[] = [];\n',
    'src/web/ui/alpha.ts': component('Alpha'),
    'test/list.test.ts': [
      "import { writeFileSync } from 'node:fs';",
      "import { test } from 'vitest';",
      "import { components } from '../src/web/ui/component-metadata.ts';",
      "test('list', () => writeFileSync('names.json', JSON.stringify(components.map((item) => item.naam).sort())));",
    ].join('\n'),
  };
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), content);
  }
  return dir;
}

/** One Vitest run in the project, with its module cache; the names that the test saw. */
function namesSeen(dir: string): unknown {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('VITEST')));
  const run = spawnSync(process.execPath, [path.join(dir, 'node_modules/vitest/vitest.mjs'), 'run'], {
    cwd: dir,
    env: { ...env, VITEST_FS_MODULE_CACHE: 'true', VITEST_FS_MODULE_CACHE_PATH: path.join(dir, '.cache/modules') },
    encoding: 'utf8',
  });
  expect(run.status, `${run.stdout}${run.stderr}`).toBe(0);
  return JSON.parse(readFileSync(path.join(dir, 'names.json'), 'utf8'));
}

describe('catalogusIndex in a real Vitest run', () => {
  test('push-gate-by-path/AC-17: a component added after the cache was filled is seen by the next run', () => {
    const dir = project();
    expect(namesSeen(dir)).toStrictEqual(['Alpha']);

    writeFileSync(path.join(dir, 'src/web/ui/beta.ts'), component('Beta'));

    expect(namesSeen(dir)).toStrictEqual(['Alpha', 'Beta']);
  }, 120_000);
});
