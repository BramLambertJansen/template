import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { expectAbsent } from '../support/absence.ts';

// Repo split, decoupling step (split inventory §4 step 1): scripts/dev.mjs (starter) takes the definition of a free port from scripts/poorten.mjs, not from
// scripts/kit/nieuwe-app.mjs (factory). nieuwe-app.mjs runs on its own in ~/setup before the clone and imports only
// `node:` modules (nieuwe-app-script/AC-1), so it keeps its own copy; this test keeps the two copies equal, so there is
// still one definition of a free port.
const REPO = path.join(import.meta.dirname, '../..');
const POORTEN = path.join(REPO, 'scripts/poorten.mjs');
const NIEUWE_APP = path.join(REPO, 'scripts/kit/nieuwe-app.mjs');

type Module = {
  STANDAARD_POORTEN: Record<string, number>;
  isVrij: (...args: unknown[]) => unknown;
  testBind: () => unknown;
};

async function laad(bestand: string): Promise<Module> {
  return unsafeCast<Module>(await import(pathToFileURL(bestand).href), `${bestand} exports the ports helpers`);
}

/** The source of a top-level function, from `function <naam>` to the first line that is only `}`. */
function bron(tekst: string, naam: string): string {
  const match = new RegExp(`^(export )?(async )?function ${naam}\\([\\s\\S]*?\\n\\}$`, 'm').exec(tekst);
  expect(match, `function ${naam} found`).not.toBeNull();
  return (match?.[0] ?? '').replace(/^export /, '');
}

describe('repo split step 1: the ports helpers for dev.mjs', () => {
  test('scripts/poorten.mjs exists and imports only node: modules', () => {
    expect(existsSync(POORTEN)).toBe(true);
    const tekst = readFileSync(POORTEN, 'utf8');
    for (const [, spec] of tekst.matchAll(/(?:from|import)\s*\(?\s*'([^']+)'/g)) expect(spec).toMatch(/^node:/);
  });

  test('dev.mjs imports the ports helpers from ./poorten.mjs and nothing from nieuwe-app.mjs', () => {
    const dev = readFileSync(path.join(REPO, 'scripts/dev.mjs'), 'utf8');
    expect(dev).toMatch(/from '\.\/poorten\.mjs'/);
    expectAbsent(dev, /nieuwe-app\.mjs'/, { recognizes: ["import { isVrij } from './kit/nieuwe-app.mjs';"] });
  });

  test('the default ports are the same in both copies', async () => {
    const [eigen, kit] = await Promise.all([laad(POORTEN), laad(NIEUWE_APP)]);
    expect(eigen.STANDAARD_POORTEN).toStrictEqual(kit.STANDAARD_POORTEN);
  });

  test.each(['echteBind', 'heeftIpv6', 'isVrij', 'testBind'])('%s has the same source in both copies', (naam) => {
    expect(bron(readFileSync(POORTEN, 'utf8'), naam)).toBe(bron(readFileSync(NIEUWE_APP, 'utf8'), naam));
  });
});
