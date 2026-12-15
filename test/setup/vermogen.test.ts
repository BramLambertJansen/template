import path from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';

// tests-naar-vermogen AC-1, AC-2, AC-6 (CI marker) and AC-7 with an injected probe.
// Shape of test/setup/vermogen.ts:
//   export default function setup(project: { provide(sleutel: 'kooi', waarde: Kooi): void }, proef?: () => Proef)
//   export function vermogen(naam: 'kooi', lees?: (sleutel: string) => unknown): { ontbreekt: boolean; melding: string }
// `Proef` is `{ soort: 'goed' | 'start-niet' | 'schermt-niet-af', melding: string }` (kooi.mjs `oordeelProef`).
// The setup passes the result on through provide('kooi', proef); `vermogen` reads it with `inject` (or `lees`).
type Proef = { soort: 'goed' | 'start-niet' | 'schermt-niet-af'; melding: string };
type Project = { provide: (sleutel: string, waarde: unknown) => void };
type Setup = (project: Project, proef?: () => Proef) => unknown;
type VermogenFn = (naam: string, lees?: (sleutel: string) => unknown) => { ontbreekt: boolean; melding: string };

const START_NIET: Proef = {
  soort: 'start-niet',
  melding: '✗ kooi: bubblewrap does not start (ENOSYS); the command was not run',
};
const GOED: Proef = { soort: 'goed', melding: 'goed' };
const SCHERMT_NIET_AF: Proef = {
  soort: 'schermt-niet-af',
  melding: '✗ kooi: the trial wrote outside the worktree; the command was not run',
};

function isSetup(waarde: unknown): waarde is Setup {
  return typeof waarde === 'function';
}

function isVermogen(waarde: unknown): waarde is VermogenFn {
  return typeof waarde === 'function';
}

async function laad(): Promise<{ setup?: Setup; vermogen?: VermogenFn }> {
  try {
    const mod: unknown = await import(/* @vite-ignore */ path.join(import.meta.dirname, 'vermogen.ts'));
    if (typeof mod !== 'object' || mod === null) return {};
    const setup: unknown = Reflect.get(mod, 'default');
    const vermogen: unknown = Reflect.get(mod, 'vermogen');
    return { ...(isSetup(setup) ? { setup } : {}), ...(isVermogen(vermogen) ? { vermogen } : {}) };
  } catch {
    return {};
  }
}

async function metProef(proef: () => Proef): Promise<{ ontbreekt: boolean; melding: string } | undefined> {
  const { setup, vermogen } = await laad();
  expect(setup, 'default export of test/setup/vermogen.ts').toBeTypeOf('function');
  expect(vermogen, 'export vermogen of test/setup/vermogen.ts').toBeTypeOf('function');
  if (setup === undefined || vermogen === undefined) return undefined;
  const geleverd = new Map<string, unknown>();
  await setup({ provide: (sleutel, waarde) => void geleverd.set(sleutel, waarde) }, proef);
  return vermogen('kooi', (sleutel) => geleverd.get(sleutel));
}

afterEach(() => {
  vi.unstubAllEnvs();
});

function geenCi() {
  vi.stubEnv('CI', '');
  vi.stubEnv('GITHUB_ACTIONS', '');
}

describe('vermogen kooi (AC-1)', () => {
  test('AC-1: a working cage: the cage is present', async () => {
    geenCi();
    expect(await metProef(() => GOED)).toStrictEqual({ ontbreekt: false, melding: GOED.melding });
  });

  test('AC-1: a cage that does not start: the cage is missing, with the message of the trial', async () => {
    geenCi();
    expect(await metProef(() => START_NIET)).toStrictEqual({ ontbreekt: true, melding: START_NIET.melding });
  });

  test('AC-1: a cage that does not shield: the cage is present (the tests fail), also locally', async () => {
    geenCi();
    const v = await metProef(() => SCHERMT_NIET_AF);
    expect(v?.ontbreekt).toBe(false);
  });
});

describe('failing closed (tests-naar-vermogen/AC-2)', () => {
  test('AC-2: if the trial itself throws, the setup fails with that error (no skipping)', async () => {
    geenCi();
    const { setup } = await laad();
    expect(setup, 'default export of test/setup/vermogen.ts').toBeTypeOf('function');
    if (setup === undefined) return;
    const aangeroepen: string[] = [];
    const run = () =>
      Promise.resolve().then(() =>
        setup({ provide: (sleutel) => void aangeroepen.push(sleutel) }, () => {
          throw new Error('trial broken');
        }),
      );
    await expect(run()).rejects.toThrow('trial broken');
    expect(aangeroepen).toStrictEqual([]);
  });

  test('AC-2: vermogen() without a provided result throws with the project name, never ontbreekt: true', async () => {
    const { vermogen } = await laad();
    expect(vermogen, 'export vermogen of test/setup/vermogen.ts').toBeTypeOf('function');
    if (vermogen === undefined) return;
    // This file runs in the project `unit`.
    expect(() => vermogen('kooi', () => undefined)).toThrow(/unit/);
  });
});

describe('CI marker and missing cage (tests-naar-vermogen/AC-6, tests-naar-vermogen/AC-7)', () => {
  const MELDING_CI = `✗ cage missing in CI (${START_NIET.melding}); in CI no test is skipped (ADR 0088)`;

  test.each([
    ['GITHUB_ACTIONS', 'true'],
    ['GITHUB_ACTIONS', '1'],
    ['CI', 'true'],
    ['CI', '1'],
    ['CI', 'yes'],
  ])('AC-7: %s=%s and the cage is missing: the setup fails with the CI message', async (naam, waarde) => {
    geenCi();
    vi.stubEnv(naam, waarde);
    const { setup } = await laad();
    expect(setup, 'default export of test/setup/vermogen.ts').toBeTypeOf('function');
    if (setup === undefined) return;
    await expect(Promise.resolve().then(() => setup({ provide: () => undefined }, () => START_NIET))).rejects.toThrow(
      MELDING_CI,
    );
  });

  test.each([
    ['CI', ''],
    ['CI', 'false'],
    ['CI', '0'],
    ['GITHUB_ACTIONS', ''],
    ['GITHUB_ACTIONS', 'false'],
    ['GITHUB_ACTIONS', '0'],
  ])('AC-6: %s=%j does not count as CI: a missing cage keeps skipping', async (naam, waarde) => {
    geenCi();
    vi.stubEnv(naam, waarde);
    expect(await metProef(() => START_NIET)).toStrictEqual({ ontbreekt: true, melding: START_NIET.melding });
  });

  test('AC-7: in CI with a working cage the setup does not fail', async () => {
    geenCi();
    vi.stubEnv('CI', 'true');
    expect(await metProef(() => GOED)).toStrictEqual({ ontbreekt: false, melding: GOED.melding });
  });

  test('AC-7: in CI with a cage that does not shield the setup does not fail (the tests fail themselves)', async () => {
    geenCi();
    vi.stubEnv('CI', 'true');
    expect((await metProef(() => SCHERMT_NIET_AF))?.ontbreekt).toBe(false);
  });
});
