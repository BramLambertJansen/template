import { expect, test } from 'vitest';
import { geheugenKrap, hogeLast, krapEnBelast, vitestWorkers, weinigGeheugen } from '../../scripts/kit/geheugen.mjs';
import { expectNegativeTable } from '../support/negative-table';

const GIB = 1024 ** 3;
// An empty override counts as no override, regardless of GATE_WEINIG_GEHEUGEN in the environment of the test run.
// Low load and fixed cpus: without these fields weinigGeheugen measures the real CPU load of the machine.
const ruim = { override: '', totaal: 32 * GIB, beschikbaar: 16 * GIB, platform: 'linux', last: 0, cpus: 4 };

test('roomy host: no limit', () => {
  expect(weinigGeheugen(ruim)).toBe(false);
});

test.each([
  { override: '1', verwacht: true, meting: ruim },
  { override: '0', verwacht: false, meting: { ...ruim, totaal: 4 * GIB, beschikbaar: 1 * GIB } },
])('GATE_WEINIG_GEHEUGEN=$override wins over the measurement', ({ override, verwacht, meting }) => {
  expect(weinigGeheugen({ ...meting, override })).toBe(verwacht);
});

test.each([
  { totaal: 8 * GIB, verwacht: true },
  { totaal: 8 * GIB + 1, verwacht: false },
])('macOS with total $totaal: up to and including 8 GiB is low', ({ totaal, verwacht }) => {
  expect(weinigGeheugen({ ...ruim, totaal, platform: 'darwin' })).toBe(verwacht);
});

test.each(['linux', 'win32'])(
  '%s with 8 GiB total and enough available: no limit (CI runner stays parallel)',
  (platform) => {
    expectNegativeTable({
      base: { ...ruim, totaal: 8 * GIB, beschikbaar: 6 * GIB - 1, platform },
      check: weinigGeheugen,
      cases: [{ name: 'at 6 GiB available', change: (basis) => ({ ...basis, beschikbaar: 6 * GIB }) }],
    });
  },
);

test.each([
  { platform: 'linux', verwacht: true },
  { platform: 'win32', verwacht: true },
  { platform: 'darwin', verwacht: false },
])('less than 6 GiB available on $platform: low except on macOS', ({ platform, verwacht }) => {
  expect(weinigGeheugen({ ...ruim, beschikbaar: 6 * GIB - 1, platform })).toBe(verwacht);
});

test('macOS with at most 8 GiB total: low all the same', () => {
  expect(weinigGeheugen({ ...ruim, totaal: 8 * GIB, beschikbaar: GIB, platform: 'darwin' })).toBe(true);
});

// High CPU load (lesson #1000): load >= cpus limits the scheduling on every platform, also with enough memory.
const rustig = { ...ruim, last: 1, cpus: 8 };
const drukBasis = { ...ruim, last: 8, cpus: 8 };

test.each([
  { naam: 'load equal to cpus', meting: { ...ruim, last: 8, cpus: 8 } },
  { naam: 'load above cpus', meting: { ...ruim, last: 12.5, cpus: 8 } },
  { naam: 'load equal to cpus on win32', meting: { ...ruim, last: 4, cpus: 4, platform: 'win32' } },
  { naam: 'load equal to cpus on darwin', meting: { ...ruim, last: 4, cpus: 4, platform: 'darwin' } },
])('high CPU load with enough memory: $naam is low', ({ meting }) => {
  expect(weinigGeheugen(meting)).toBe(true);
});

test('low CPU load with enough memory: no limit', () => {
  expect(weinigGeheugen(rustig)).toBe(false);
});

test('load just below cpus: no limit (base load = cpus is low)', () => {
  expectNegativeTable({
    base: drukBasis,
    check: (meting) => weinigGeheugen(meting),
    cases: [{ name: 'load just below cpus', change: (basis) => ({ ...basis, last: 8 - 0.01 }) }],
  });
});

test('GATE_WEINIG_GEHEUGEN=0 wins over high load (and over low memory)', () => {
  expectNegativeTable({
    base: { ...ruim, last: 16, cpus: 8 },
    check: (meting) => weinigGeheugen(meting),
    cases: [
      { name: 'override 0 at high load', change: (basis) => ({ ...basis, override: '0' }) },
      {
        name: 'override 0 at high load and low memory',
        change: (basis) => ({ ...basis, beschikbaar: GIB, override: '0' }),
      },
    ],
  });
});

test('GATE_WEINIG_GEHEUGEN=1 stays low at low load', () => {
  expect(weinigGeheugen({ ...rustig, override: '1' })).toBe(true);
});

test.each([
  { naam: 'linux below 6 GiB available', meting: { ...rustig, beschikbaar: 6 * GIB - 1 }, verwacht: true },
  { naam: 'linux at 6 GiB available', meting: { ...rustig, beschikbaar: 6 * GIB }, verwacht: false },
  { naam: 'darwin with 8 GiB total', meting: { ...rustig, totaal: 8 * GIB, platform: 'darwin' }, verwacht: true },
  {
    naam: 'darwin with more than 8 GiB',
    meting: { ...rustig, totaal: 8 * GIB + 1, platform: 'darwin' },
    verwacht: false,
  },
  {
    naam: 'darwin with little available',
    meting: { ...rustig, beschikbaar: GIB, platform: 'darwin' },
    verwacht: false,
  },
])('memory rules unchanged at low load: $naam', ({ meting, verwacht }) => {
  expect(weinigGeheugen(meting)).toBe(verwacht);
});

// Tight memory regardless of override and load (geheugenKrap).
const krap = { totaal: 32 * GIB, beschikbaar: GIB, platform: 'linux' };

test('geheugenKrap: little available memory is tight, also with override and high load in the measurement', () => {
  expect(geheugenKrap(krap)).toBe(true);
  expect(geheugenKrap({ ...krap, override: '0', last: 0, cpus: 4 })).toBe(true);
});

test('geheugenKrap: enough memory is not tight, also with override 1 and high load in the measurement', () => {
  expect(geheugenKrap({ ...krap, beschikbaar: 6 * GIB })).toBe(false);
  expect(geheugenKrap({ ...krap, beschikbaar: 6 * GIB, override: '1', last: 99, cpus: 1 })).toBe(false);
});

test('geheugenKrap: every memory condition guarded', () => {
  expectNegativeTable({
    base: krap,
    check: (meting) => geheugenKrap(meting),
    cases: [
      { name: 'at 6 GiB available', change: (basis) => ({ ...basis, beschikbaar: 6 * GIB }) },
      { name: 'macOS roomy total', change: (basis) => ({ ...basis, platform: 'darwin', totaal: 8 * GIB + 1 }) },
    ],
  });
});

test('geheugenKrap: macOS counts the total, up to and including 8 GiB', () => {
  expect(geheugenKrap({ totaal: 8 * GIB, beschikbaar: 32 * GIB, platform: 'darwin' })).toBe(true);
});

test('hogeLast: load equal to or above cpus is high', () => {
  expect(hogeLast({ last: 8, cpus: 8 })).toBe(true);
  expect(hogeLast({ last: 12.5, cpus: 8 })).toBe(true);
});

test('hogeLast: just below cpus is not high', () => {
  expectNegativeTable({
    base: { last: 8, cpus: 8 },
    check: (meting) => hogeLast(meting),
    cases: [
      { name: 'load just below cpus', change: (basis) => ({ ...basis, last: 8 - 0.01 }) },
      { name: 'one more cpu', change: (basis) => ({ ...basis, cpus: 9 }) },
    ],
  });
});

// krapEnBelast: only tight memory and high load; override 0 wins, override 1 alone does not make it true.
const krapBelast = { ...ruim, beschikbaar: GIB, last: 8, cpus: 8 };

test('krapEnBelast: tight memory and high load is true', () => {
  expect(krapEnBelast(krapBelast)).toBe(true);
});

test('krapEnBelast: override 1 with tight memory and high load stays true', () => {
  expect(krapEnBelast({ ...krapBelast, override: '1' })).toBe(true);
});

test('krapEnBelast: the other three combinations of tight and load are false, and override 0 wins', () => {
  expectNegativeTable({
    base: krapBelast,
    check: (meting) => krapEnBelast(meting),
    cases: [
      { name: 'tight, no high load', change: (basis) => ({ ...basis, last: 0 }) },
      { name: 'not tight, high load', change: (basis) => ({ ...basis, beschikbaar: 16 * GIB }) },
      { name: 'not tight and no high load', change: (basis) => ({ ...basis, beschikbaar: 16 * GIB, last: 0 }) },
      { name: 'override 0 at tight and high load', change: (basis) => ({ ...basis, override: '0' }) },
      {
        name: 'override 1, not tight, high load',
        change: (basis) => ({ ...basis, beschikbaar: 16 * GIB, override: '1' }),
      },
      { name: 'override 1, tight, no high load', change: (basis) => ({ ...basis, last: 0, override: '1' }) },
      {
        name: 'override 1, not tight and no load',
        change: (basis) => ({ ...basis, beschikbaar: 16 * GIB, last: 0, override: '1' }),
      },
    ],
  });
});

test.each([{ beperkt: true }, { beperkt: false }])(
  'vitestWorkers with krapEnBelast beperkt=$beperkt gives 1, also at 16 cpus',
  ({ beperkt }) => {
    expect(vitestWorkers({ beperkt, cpus: 16, krapEnBelast: true })).toBe(1);
  },
);

test.each([
  { beperkt: true, krapEnBelast: false, cpus: 16, verwacht: 2 },
  { beperkt: false, krapEnBelast: false, cpus: 16, verwacht: 4 },
  { beperkt: true, krapEnBelast: undefined, cpus: 16, verwacht: 2 },
  { beperkt: false, krapEnBelast: undefined, cpus: 2, verwacht: 2 },
])(
  'vitestWorkers without krapEnBelast ($krapEnBelast) stays unchanged: beperkt=$beperkt cpus=$cpus',
  ({ krapEnBelast: kb, ...rest }) => {
    const { verwacht, ...opties } = rest;
    expect(vitestWorkers(kb === undefined ? opties : { ...opties, krapEnBelast: kb })).toBe(verwacht);
  },
);
