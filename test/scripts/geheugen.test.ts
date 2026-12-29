import { expect, test } from 'vitest';
import { memoryTight, highLoad, tightAndLoaded, vitestWorkers, littleMemory } from '../../scripts/kit/geheugen.mjs';
import { expectNegativeTable } from '../support/negative-table';

const GIB = 1024 ** 3;
// An empty override counts as no override, regardless of GATE_WEINIG_GEHEUGEN in the environment of the test run.
// Low load and fixed cpus: without these fields weinigGeheugen measures the real CPU load of the machine.
const clean = { override: '', total: 32 * GIB, available: 16 * GIB, platform: 'linux', last: 0, cpus: 4 };

test('roomy host: no limit', () => {
  expect(littleMemory(clean)).toBe(false);
});

test.each([
  { override: '1', expected: true, measurement: clean },
  { override: '0', expected: false, measurement: { ...clean, total: 4 * GIB, available: 1 * GIB } },
])('GATE_WEINIG_GEHEUGEN=$override wins over the measurement', ({ override, expected, measurement }) => {
  expect(littleMemory({ ...measurement, override })).toBe(expected);
});

test.each([
  { total: 8 * GIB, expected: true },
  { total: 8 * GIB + 1, expected: false },
])('macOS with total $totaal: up to and including 8 GiB is low', ({ total, expected }) => {
  expect(littleMemory({ ...clean, total, platform: 'darwin' })).toBe(expected);
});

test.each(['linux', 'win32'])(
  '%s with 8 GiB total and enough available: no limit (CI runner stays parallel)',
  (platform) => {
    expectNegativeTable({
      base: { ...clean, total: 8 * GIB, available: 6 * GIB - 1, platform },
      check: littleMemory,
      cases: [{ name: 'at 6 GiB available', change: (base) => ({ ...base, available: 6 * GIB }) }],
    });
  },
);

test.each([
  { platform: 'linux', expected: true },
  { platform: 'win32', expected: true },
  { platform: 'darwin', expected: false },
])('less than 6 GiB available on $platform: low except on macOS', ({ platform, expected }) => {
  expect(littleMemory({ ...clean, available: 6 * GIB - 1, platform })).toBe(expected);
});

test('macOS with at most 8 GiB total: low all the same', () => {
  expect(littleMemory({ ...clean, total: 8 * GIB, available: GIB, platform: 'darwin' })).toBe(true);
});

// High CPU load (lesson #1000): load >= cpus limits the scheduling on every platform, also with enough memory.
const quiet = { ...clean, last: 1, cpus: 8 };
const printBase = { ...clean, last: 8, cpus: 8 };

test.each([
  { name: 'load equal to cpus', measurement: { ...clean, last: 8, cpus: 8 } },
  { name: 'load above cpus', measurement: { ...clean, last: 12.5, cpus: 8 } },
  { name: 'load equal to cpus on win32', measurement: { ...clean, last: 4, cpus: 4, platform: 'win32' } },
  { name: 'load equal to cpus on darwin', measurement: { ...clean, last: 4, cpus: 4, platform: 'darwin' } },
])('high CPU load with enough memory: $naam is low', ({ measurement }) => {
  expect(littleMemory(measurement)).toBe(true);
});

test('low CPU load with enough memory: no limit', () => {
  expect(littleMemory(quiet)).toBe(false);
});

test('load just below cpus: no limit (base load = cpus is low)', () => {
  expectNegativeTable({
    base: printBase,
    check: (measurement) => littleMemory(measurement),
    cases: [{ name: 'load just below cpus', change: (base) => ({ ...base, last: 8 - 0.01 }) }],
  });
});

test('GATE_WEINIG_GEHEUGEN=0 wins over high load (and over low memory)', () => {
  expectNegativeTable({
    base: { ...clean, last: 16, cpus: 8 },
    check: (measurement) => littleMemory(measurement),
    cases: [
      { name: 'override 0 at high load', change: (base) => ({ ...base, override: '0' }) },
      {
        name: 'override 0 at high load and low memory',
        change: (base) => ({ ...base, available: GIB, override: '0' }),
      },
    ],
  });
});

test('GATE_WEINIG_GEHEUGEN=1 stays low at low load', () => {
  expect(littleMemory({ ...quiet, override: '1' })).toBe(true);
});

test.each([
  { name: 'linux below 6 GiB available', measurement: { ...quiet, available: 6 * GIB - 1 }, expected: true },
  { name: 'linux at 6 GiB available', measurement: { ...quiet, available: 6 * GIB }, expected: false },
  { name: 'darwin with 8 GiB total', measurement: { ...quiet, total: 8 * GIB, platform: 'darwin' }, expected: true },
  {
    name: 'darwin with more than 8 GiB',
    measurement: { ...quiet, total: 8 * GIB + 1, platform: 'darwin' },
    expected: false,
  },
  {
    name: 'darwin with little available',
    measurement: { ...quiet, available: GIB, platform: 'darwin' },
    expected: false,
  },
])('memory rules unchanged at low load: $naam', ({ measurement, expected }) => {
  expect(littleMemory(measurement)).toBe(expected);
});

// Tight memory regardless of override and load (geheugenKrap).
const tight = { total: 32 * GIB, available: GIB, platform: 'linux' };

test('memoryTight: little available memory is tight, also with override and high load in the measurement', () => {
  expect(memoryTight(tight)).toBe(true);
  expect(memoryTight({ ...tight, override: '0', last: 0, cpus: 4 })).toBe(true);
});

test('memoryTight: enough memory is not tight, also with override 1 and high load in the measurement', () => {
  expect(memoryTight({ ...tight, available: 6 * GIB })).toBe(false);
  expect(memoryTight({ ...tight, available: 6 * GIB, override: '1', last: 99, cpus: 1 })).toBe(false);
});

test('memoryTight: every memory condition guarded', () => {
  expectNegativeTable({
    base: tight,
    check: (measurement) => memoryTight(measurement),
    cases: [
      { name: 'at 6 GiB available', change: (base) => ({ ...base, available: 6 * GIB }) },
      { name: 'macOS roomy total', change: (base) => ({ ...base, platform: 'darwin', total: 8 * GIB + 1 }) },
    ],
  });
});

test('memoryTight: macOS counts the total, up to and including 8 GiB', () => {
  expect(memoryTight({ total: 8 * GIB, available: 32 * GIB, platform: 'darwin' })).toBe(true);
});

test('highLoad: load equal to or above cpus is high', () => {
  expect(highLoad({ last: 8, cpus: 8 })).toBe(true);
  expect(highLoad({ last: 12.5, cpus: 8 })).toBe(true);
});

test('highLoad: just below cpus is not high', () => {
  expectNegativeTable({
    base: { last: 8, cpus: 8 },
    check: (measurement) => highLoad(measurement),
    cases: [
      { name: 'load just below cpus', change: (base) => ({ ...base, last: 8 - 0.01 }) },
      { name: 'one more cpu', change: (base) => ({ ...base, cpus: 9 }) },
    ],
  });
});

// krapEnBelast: only tight memory and high load; override 0 wins, override 1 alone does not make it true.
const tightLoaded = { ...clean, available: GIB, last: 8, cpus: 8 };

test('tightAndLoaded: tight memory and high load is true', () => {
  expect(tightAndLoaded(tightLoaded)).toBe(true);
});

test('tightAndLoaded: override 1 with tight memory and high load stays true', () => {
  expect(tightAndLoaded({ ...tightLoaded, override: '1' })).toBe(true);
});

test('tightAndLoaded: the other three combinations of tight and load are false, and override 0 wins', () => {
  expectNegativeTable({
    base: tightLoaded,
    check: (measurement) => tightAndLoaded(measurement),
    cases: [
      { name: 'tight, no high load', change: (base) => ({ ...base, last: 0 }) },
      { name: 'not tight, high load', change: (base) => ({ ...base, available: 16 * GIB }) },
      { name: 'not tight and no high load', change: (base) => ({ ...base, available: 16 * GIB, last: 0 }) },
      { name: 'override 0 at tight and high load', change: (base) => ({ ...base, override: '0' }) },
      {
        name: 'override 1, not tight, high load',
        change: (base) => ({ ...base, available: 16 * GIB, override: '1' }),
      },
      { name: 'override 1, tight, no high load', change: (base) => ({ ...base, last: 0, override: '1' }) },
      {
        name: 'override 1, not tight and no load',
        change: (base) => ({ ...base, available: 16 * GIB, last: 0, override: '1' }),
      },
    ],
  });
});

test.each([{ limited: true }, { limited: false }])(
  'vitestWorkers with tightAndLoaded beperkt=$beperkt gives 1, also at 16 cpus',
  ({ limited }) => {
    expect(vitestWorkers({ limited, cpus: 16, tightAndLoaded: true })).toBe(1);
  },
);

test.each([
  { limited: true, tightAndLoaded: false, cpus: 16, expected: 2 },
  { limited: false, tightAndLoaded: false, cpus: 16, expected: 4 },
  { limited: true, tightAndLoaded: undefined, cpus: 16, expected: 2 },
  { limited: false, tightAndLoaded: undefined, cpus: 2, expected: 2 },
])(
  'vitestWorkers without tightAndLoaded ($tightAndLoaded) stays unchanged: beperkt=$beperkt cpus=$cpus',
  ({ tightAndLoaded: kb, ...rest }) => {
    const { expected, ...options } = rest;
    expect(vitestWorkers(kb === undefined ? options : { ...options, tightAndLoaded: kb })).toBe(expected);
  },
);
