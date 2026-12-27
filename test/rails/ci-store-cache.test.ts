import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence';
import { expandAliases } from './workflow-text.ts';

// ADR 0096 and R-CI-08: in CI only the pnpm store may come from a cache, with the lockfile in the key; node_modules,
// builds and results never. And the concurrency of osv-scanner separates the events, so a push does not abort the
// weekly scan.
const MAP = path.join(import.meta.dirname, '../../.github/workflows');
const WORKFLOWS = readdirSync(MAP)
  .filter((naam) => naam.endsWith('.yml'))
  // CHANGED (workflow-shared-steps): the shared steps of ci.yml stand once, so read it with its aliases written out.
  .map((naam) => ({
    naam,
    tekst: (naam === 'ci.yml' ? expandAliases : String)(readFileSync(path.join(MAP, naam), 'utf8')),
  }));
const CI = WORKFLOWS.find((w) => w.naam === 'ci.yml')?.tekst ?? '';

/** The `with:` lines of every step that uses `actions/cache`. */
function cacheStappen(tekst: string): string[] {
  return [...tekst.matchAll(/uses: actions\/cache[@/][^\n]*\n((?: {8,}[^\n]*\n)*)/g)].map((m) => m[1] ?? '');
}

describe('ADR 0096: only the pnpm store in the cache', () => {
  test('ADR 0096: every pnpm install in ci.yml directly follows the store cache', () => {
    const installs = [...CI.matchAll(/^ {6}- run: pnpm install --frozen-lockfile$/gm)];
    expect(installs.length).toBeGreaterThanOrEqual(4);
    for (const install of installs) {
      const ervoor = CI.slice(0, install.index).trimEnd().split('\n').slice(-5).join('\n');
      expect(ervoor).toMatch(
        /uses: actions\/cache@[0-9a-f]{40} # v[\d.]+\n {8}with:\n {10}path: \$\{\{ steps\.pnpm-store\.outputs\.pad \}\}/,
      );
    }
  });

  test('ADR 0096: every cache step keeps only the store, with the lockfile in the key', () => {
    const stappen = WORKFLOWS.flatMap((w) => cacheStappen(w.tekst));
    expect(stappen.length).toBeGreaterThanOrEqual(4);
    for (const stap of stappen) {
      expect([...stap.matchAll(/^ {10}path:(.*)$/gm)].map((m) => m[1]?.trim())).toStrictEqual([
        '${{ steps.pnpm-store.outputs.pad }}',
      ]);
      expect(stap).toMatch(/^ {10}key: pnpm-store-\$\{\{ runner\.os \}\}-\$\{\{ hashFiles\('pnpm-lock\.yaml'\) \}\}$/m);
      expect(stap).toMatch(/^ {10}restore-keys: pnpm-store-\$\{\{ runner\.os \}\}-$/m);
    }
  });

  test('ADR 0096: no other cache action or built-in cache of a setup action', () => {
    for (const { tekst } of WORKFLOWS) {
      expectAbsent(tekst, /uses: actions\/cache\/(save|restore)@|^\s+cache(-dependency-path)?:/m, {
        recognizes: ['      - uses: actions/cache/save@abc', '          cache: pnpm'],
        allows: ['      - uses: actions/cache@55cc8345863c7cc4c66a329aec7e433d2d1c52a9 # v6.1.0'],
      });
    }
  });

  test('ADR 0096: the store step asks pnpm for the path and sets it as output', () => {
    expect(CI).toContain(
      '      - id: pnpm-store\n        run: echo "pad=$(pnpm store path --silent)" >> "$GITHUB_OUTPUT"\n',
    );
  });
});

test('osv-scanner: the concurrency group holds the event, so that push and schedule do not abort each other', () => {
  const osv = WORKFLOWS.find((w) => w.naam === 'osv.yml')?.tekst ?? '';
  expect(osv).toMatch(/^ {2}group: osv-\$\{\{ github\.event_name \}\}-/m);
});
