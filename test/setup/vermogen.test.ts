import path from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';

// tests-naar-vermogen AC-1, AC-2, AC-6 (CI marker) and AC-7 with an injected probe.
// Shape of test/setup/vermogen.ts:
//   export default function setup(project: { provide(sleutel: 'kooi', waarde: Kooi): void }, proef?: () => Proef)
//   export function vermogen(naam: 'kooi', lees?: (sleutel: string) => unknown): { ontbreekt: boolean; melding: string }
// `Proef` is `{ soort: 'goed' | 'start-niet' | 'schermt-niet-af', melding: string }` (kooi.mjs `oordeelProef`).
// The setup passes the result on through provide('kooi', proef); `vermogen` reads it with `inject` (or `lees`).
type Trial = { soort: 'goed' | 'start-niet' | 'schermt-niet-af'; melding: string };
type Project = { provide: (key: string, value: unknown) => void };
type Setup = (project: Project, trial?: () => Trial) => unknown;
type CapabilityFn = (name: string, read?: (key: string) => unknown) => { ontbreekt: boolean; melding: string };

const DOES_NOT_START: Trial = {
  soort: 'start-niet',
  melding: '✗ kooi: bubblewrap does not start (ENOSYS); the command was not run',
};
const GOOD: Trial = { soort: 'goed', melding: 'goed' };
const DOES_NOT_SHIELD: Trial = {
  soort: 'schermt-niet-af',
  melding: '✗ kooi: the trial wrote outside the worktree; the command was not run',
};

function isSetup(value: unknown): value is Setup {
  return typeof value === 'function';
}

function isCapability(value: unknown): value is CapabilityFn {
  return typeof value === 'function';
}

async function load(): Promise<{ setup?: Setup; vermogen?: CapabilityFn }> {
  try {
    const mod: unknown = await import(/* @vite-ignore */ path.join(import.meta.dirname, 'vermogen.ts'));
    if (typeof mod !== 'object' || mod === null) return {};
    const setup: unknown = Reflect.get(mod, 'default');
    const vermogen: unknown = Reflect.get(mod, 'vermogen');
    return { ...(isSetup(setup) ? { setup } : {}), ...(isCapability(vermogen) ? { vermogen } : {}) };
  } catch {
    return {};
  }
}

async function withTrial(trial: () => Trial): Promise<{ ontbreekt: boolean; melding: string } | undefined> {
  const { setup, vermogen } = await load();
  expect(setup, 'default export of test/setup/vermogen.ts').toBeTypeOf('function');
  expect(vermogen, 'export vermogen of test/setup/vermogen.ts').toBeTypeOf('function');
  if (setup === undefined || vermogen === undefined) return undefined;
  const provided = new Map<string, unknown>();
  await setup({ provide: (key, value) => void provided.set(key, value) }, trial);
  return vermogen('kooi', (key) => provided.get(key));
}

afterEach(() => {
  vi.unstubAllEnvs();
});

function noCi() {
  vi.stubEnv('CI', '');
  vi.stubEnv('GITHUB_ACTIONS', '');
}

describe('vermogen kooi (AC-1)', () => {
  test('AC-1: a working cage: the cage is present', async () => {
    noCi();
    expect(await withTrial(() => GOOD)).toStrictEqual({ ontbreekt: false, melding: GOOD.melding });
  });

  test('AC-1: a cage that does not start: the cage is missing, with the message of the trial', async () => {
    noCi();
    expect(await withTrial(() => DOES_NOT_START)).toStrictEqual({ ontbreekt: true, melding: DOES_NOT_START.melding });
  });

  test('AC-1: a cage that does not shield: the cage is present (the tests fail), also locally', async () => {
    noCi();
    const v = await withTrial(() => DOES_NOT_SHIELD);
    expect(v?.ontbreekt).toBe(false);
  });
});

describe('failing closed (tests-naar-vermogen/AC-2)', () => {
  test('AC-2: if the trial itself throws, the setup fails with that error (no skipping)', async () => {
    noCi();
    const { setup } = await load();
    expect(setup, 'default export of test/setup/vermogen.ts').toBeTypeOf('function');
    if (setup === undefined) return;
    const called: string[] = [];
    const run = () =>
      Promise.resolve().then(() =>
        setup({ provide: (key) => void called.push(key) }, () => {
          throw new Error('trial broken');
        }),
      );
    await expect(run()).rejects.toThrow('trial broken');
    expect(called).toStrictEqual([]);
  });

  test('AC-2: vermogen() without a provided result throws with the project name, never ontbreekt: true', async () => {
    const { vermogen } = await load();
    expect(vermogen, 'export vermogen of test/setup/vermogen.ts').toBeTypeOf('function');
    if (vermogen === undefined) return;
    // This file runs in the project `unit`.
    expect(() => vermogen('kooi', () => undefined)).toThrow(/unit/);
  });
});

describe('CI marker and missing cage (tests-naar-vermogen/AC-6, tests-naar-vermogen/AC-7)', () => {
  const MESSAGE_CI = `✗ cage missing in CI (${DOES_NOT_START.melding}); in CI no test is skipped (ADR 0088)`;

  test.each([
    ['GITHUB_ACTIONS', 'true'],
    ['GITHUB_ACTIONS', '1'],
    ['CI', 'true'],
    ['CI', '1'],
    ['CI', 'yes'],
  ])('AC-7: %s=%s and the cage is missing: the setup fails with the CI message', async (name, value) => {
    noCi();
    vi.stubEnv(name, value);
    const { setup } = await load();
    expect(setup, 'default export of test/setup/vermogen.ts').toBeTypeOf('function');
    if (setup === undefined) return;
    await expect(
      Promise.resolve().then(() => setup({ provide: () => undefined }, () => DOES_NOT_START)),
    ).rejects.toThrow(MESSAGE_CI);
  });

  test.each([
    ['CI', ''],
    ['CI', 'false'],
    ['CI', '0'],
    ['GITHUB_ACTIONS', ''],
    ['GITHUB_ACTIONS', 'false'],
    ['GITHUB_ACTIONS', '0'],
  ])('AC-6: %s=%j does not count as CI: a missing cage keeps skipping', async (name, value) => {
    noCi();
    vi.stubEnv(name, value);
    expect(await withTrial(() => DOES_NOT_START)).toStrictEqual({ ontbreekt: true, melding: DOES_NOT_START.melding });
  });

  test('AC-7: in CI with a working cage the setup does not fail', async () => {
    noCi();
    vi.stubEnv('CI', 'true');
    expect(await withTrial(() => GOOD)).toStrictEqual({ ontbreekt: false, melding: GOOD.melding });
  });

  test('AC-7: in CI with a cage that does not shield the setup does not fail (the tests fail themselves)', async () => {
    noCi();
    vi.stubEnv('CI', 'true');
    expect((await withTrial(() => DOES_NOT_SHIELD))?.ontbreekt).toBe(false);
  });
});
