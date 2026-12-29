// Red tests for open point D (#1316), part 3: ONE shared `field(waarde, sleutel)` in scripts/kit/veld.mjs.
// Own enumerable entry by key; a non-object or null gives undefined; an inherited key gives undefined (Object.entries).
// The scripts import it; leerpunt.mjs may re-export it, and that re-export must keep working. check-toolchain.mjs and
// dependency-achterstand.mjs import it directly, so they do not depend on the lesson loop (repo split, step 1).
// The hooks loader unpacks only rails/hooks/, so nothing under rails/hooks may import scripts/kit/veld.mjs.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { expectAbsent } from '../support/absence.ts';

const REPO = path.join(import.meta.dirname, '../..');
const MODULE = path.join(REPO, 'scripts/kit/veld.mjs');
const SCRIPTS = [
  'check-docs',
  'check-toolchain',
  'dependency-achterstand',
  'leerpunt',
  'merge-door',
  'meting-trend',
  'pr-log',
  'pr-merge',
  'pr-reply',
  'recept-rolhek',
  'snapshot-van-ci',
  'zonder-prompt',
].map((name) => `scripts/kit/${name}.mjs`);

type Field = (value: unknown, key: string) => unknown;

async function load(): Promise<Field> {
  expect(existsSync(MODULE), 'scripts/kit/veld.mjs exists').toBe(true);
  const mod: unknown = await import(pathToFileURL(MODULE).href);
  const loaded = unsafeCast<{ fieldOf: Field }>(mod, 'veld.mjs exports fieldOf');
  expect(typeof loaded.fieldOf, 'veld.mjs exports a function fieldOf').toBe('function');
  return loaded.fieldOf;
}

describe('open point D #1316: shared fieldOf() behavior', () => {
  test('an own key of an object is returned', async () => {
    const field = await load();
    expect(field({ a: 1, b: 'x' }, 'b')).toBe('x');
  });

  test('a missing key gives undefined', async () => {
    const field = await load();
    expect(field({ a: 1 }, 'z')).toBeUndefined();
  });

  test('null, a string and a number give undefined', async () => {
    const field = await load();
    expect([field(null, 'a'), field('abc', 'length'), field(42, 'toFixed')]).toStrictEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });

  test('an array answers to its index key as a string', async () => {
    const field = await load();
    expect(field(['first', 'second'], '0')).toBe('first');
    expect(field(['first'], 'length')).toBeUndefined();
  });

  test('an inherited key such as toString or constructor gives undefined', async () => {
    const field = await load();
    expect(field({}, 'toString')).toBeUndefined();
    expect(field({ a: 1 }, 'constructor')).toBeUndefined();
    expect(field({ constructor: 'own' }, 'constructor')).toBe('own');
  });

  test('an object with a null prototype works', async () => {
    const field = await load();
    const bare = unsafeCast<Record<string, unknown>>(Object.create(null), 'a null-prototype object is a plain record');
    bare['a'] = 7;
    expect(field(bare, 'a')).toBe(7);
    expect(field(bare, 'toString')).toBeUndefined();
  });

  test('a falsy own value is returned as it is', async () => {
    const field = await load();
    expect([field({ a: 0 }, 'a'), field({ a: null }, 'a'), field({ a: undefined }, 'a')]).toStrictEqual([
      0,
      null,
      undefined,
    ]);
  });

  test('leerpunt.mjs still exports fieldOf, and it behaves the same', async () => {
    const shared = await load();
    const mod: unknown = await import(pathToFileURL(path.join(REPO, 'scripts/kit/leerpunt.mjs')).href);
    const exported = unsafeCast<{ fieldOf: Field }>(mod, 'leerpunt.mjs exports fieldOf');
    expect(exported.fieldOf({ a: 1 }, 'a')).toBe(1);
    expect(exported.fieldOf({}, 'toString')).toBeUndefined();
    expect(exported.fieldOf, 'one shared definition, re-exported').toBe(shared);
  });
});

describe('open point D #1316: no script defines its own fieldOf (structure)', () => {
  test.each(SCRIPTS)('%s has no function fieldOf( and uses the shared module', (file) => {
    const source = readFileSync(path.join(REPO, file), 'utf8');
    expectAbsent(source, /function\s+fieldOf\s*\(/, {
      recognizes: ['function fieldOf(waarde, sleutel) {', 'export function fieldOf('],
    });
    expect(source, `${file} refers to ./veld.mjs`).toMatch(/from\s+'\.\/veld\.mjs'/);
  });

  // nieuwe-app.mjs is the one exception: it runs alone in ~/setup before the clone and imports only `node:` modules
  // (nieuwe-app-script/AC-1), so it keeps its own copy and must not import the shared module.
  test('nieuwe-app.mjs keeps its own fieldOf and does not import the shared module', () => {
    const source = readFileSync(path.join(REPO, 'scripts/kit/nieuwe-app.mjs'), 'utf8');
    expect(source).toMatch(/function\s+fieldOf\s*\(/);
    expectAbsent(source, /from\s+'\.\/veld\.mjs'/, { recognizes: ["import { fieldOf } from './veld.mjs';"] });
  });

  test('no script under scripts/kit defines its own fieldOf, except nieuwe-app.mjs', () => {
    const own = readdirSync(path.join(REPO, 'scripts/kit'))
      .filter((name) => name.endsWith('.mjs') && name !== 'veld.mjs' && name !== 'nieuwe-app.mjs')
      .filter((name) => /function\s+fieldOf\s*\(/.test(readFileSync(path.join(REPO, 'scripts/kit', name), 'utf8')));
    expect(own).toStrictEqual([]);
  });

  test('rails/hooks does not import scripts/kit/veld.mjs (the hooks loader unpacks only rails/hooks/)', () => {
    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(path.join(REPO, dir), { withFileTypes: true })) {
        const rel = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(rel);
        else if (/\.(mjs|js|ts)$/.test(entry.name)) files.push(rel);
      }
    };
    walk('rails/hooks');
    expect(files.length).toBeGreaterThan(0);
    const importing = files.filter((file) => /veld\.mjs/.test(readFileSync(path.join(REPO, file), 'utf8')));
    expect(importing).toStrictEqual([]);
  });
});
