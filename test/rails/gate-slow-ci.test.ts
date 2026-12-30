import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { gates } from '../../scripts/kit/gates.mjs';

// The CI matrix of gate:slow is a second source of the slow gates; the registry (scripts/kit/gates.mjs) is the first.
// This test keeps them equal, and guards that the mandatory check `gate:slow` turns red on a red part.
const CI = readFileSync(path.join(import.meta.dirname, '../../.github/workflows/ci.yml'), 'utf8');

// The block of one job at job level (two spaces of indentation) up to the next job.
function job(id: string): string {
  const start = CI.search(new RegExp(`^ {2}${id}:\\s*$`, 'm'));
  expect(start, `job ${id} missing from ci.yml`).toBeGreaterThanOrEqual(0);
  const rest = CI.slice(start).split('\n').slice(1).join('\n');
  const next = rest.search(/^ {2}[\w-]+:\s*$/m);
  return next === -1 ? rest : rest.slice(0, next);
}

// CHANGED (ADR 0076, ci-in-delen/AC-7): the matrix names the script per part; ui:check is in it in two halves.
test('ci-in-delen/AC-7 the parts of gate-slow-part cover exactly the slow gates, ui:check in two halves', () => {
  const parts = [
    ...job('gate-slow-part').matchAll(/^ {10}- \{ shard: ([^,]+), script: ([^,]+), ui: ("[^"]*"|'[^']*'|\S+) \}$/gm),
  ].map(([, part = '', script = '', ui = '']) => ({ part, script, ui: ui.replaceAll(/["']/g, '') }));
  const slow = gates.filter((gate) => !gate.fast).map((gate) => gate.script);

  expect(parts).toHaveLength(4);
  expect([...new Set(parts.map((d) => d.script))].toSorted()).toStrictEqual(slow.toSorted());
  expect(parts.filter((d) => d.script === 'ui:check').map((d) => d.ui)).toStrictEqual(['1/2', '2/2']);
  expect(parts.filter((d) => d.script !== 'ui:check').every((d) => d.ui === '' && d.part === d.script)).toBe(true);
  expect(job('gate-slow-part')).toContain('UI_SHARD: ${{ matrix.ui }}');
});

test('gate-slow-part is named gate:slow (matrix.shard) and lets the other parts run on with a red part', () => {
  const block = job('gate-slow-part');

  expect(block).toMatch(/^ {4}name: gate:slow \(\$\{\{ matrix\.shard \}\}\)$/m);
  expect(block).toMatch(/^ {6}fail-fast: false$/m);
});

test('job gate-slow is the mandatory check: name gate:slow, needs gate-slow-part, if always()', () => {
  const block = job('gate-slow');

  expect(block).toMatch(/^ {4}name: gate:slow$/m);
  // CHANGED (docs-lane/AC-7): the summary job also needs the classifier.
  expect(block).toMatch(/^ {4}needs: \[docs-lane, gate-slow-part\]$/m);
  expect(block).toMatch(/^ {4}if: always\(\)$/m);
});

test('job gate-slow fails on every result of the parts that is not success', () => {
  const block = job('gate-slow');

  expect(block).toContain('RESULT: ${{ needs.gate-slow-part.result }}');
  expect(block).toMatch(/if \[ "\$RESULT" != "success" \]; then[\s\S]*exit 1/);
});
