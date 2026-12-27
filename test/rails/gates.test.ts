import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { snelleGates } from '../../scripts/kit/gate-fast.mjs';
import { gates } from '../../scripts/kit/gates.mjs';

// The gate registry is the only gate table (framework §4, ADR 0045): gate:fast runs exactly the fast gates.
const pkg: unknown = JSON.parse(readFileSync('package.json', 'utf8'));
const scripts: Record<string, unknown> =
  typeof pkg === 'object' && pkg !== null && 'scripts' in pkg && typeof pkg.scripts === 'object' && pkg.scripts !== null
    ? { ...pkg.scripts }
    : {};

test('gate:fast runs via gate-fast.mjs and that runs exactly the fast gates from the registry, in that order', () => {
  const fast = gates.filter((gate) => gate.snel).map((gate) => gate.script);

  expect(scripts['gate:fast']).toBe('node scripts/kit/gate-fast.mjs');
  expect(snelleGates()).toStrictEqual(fast);
});

test('each script in the registry exists in package.json', () => {
  expect(gates.map((gate) => gate.script).filter((script) => !(script in scripts))).toStrictEqual([]);
});

test('english-part-tests-retired/AC-15: check:language is a fast gate directly after check:budget', () => {
  const order = gates.map((gate) => gate.script);

  expect(order).toContain('check:language');
  expect(order.indexOf('check:language')).toBe(order.indexOf('check:budget') + 1);
  expect(snelleGates()).toContain('check:language');
});
