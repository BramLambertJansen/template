import path from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';

// tests-naar-vermogen AC-1, AC-2, AC-6 (CI marker) and AC-7 with an injected probe.
// Shape of test/setup/capability.ts:
//   export default function setup(project: { provide(key: 'cage', value: Cage): void }, trial?: () => Trial)
//   export function capability(name: 'cage', read?: (key: string) => unknown): { missing: boolean; message: string }
// `Trial` is `{ kind: 'good' | 'no-start' | 'no-isolation', message: string }` (cage.mjs `verdictTrial`).
// The setup passes the result on through provide('cage', trial); `capability` reads it with `inject` (or `read`).
type Trial = { kind: 'good' | 'no-start' | 'no-isolation'; message: string };
type Project = { provide: (key: string, value: unknown) => void };
type Setup = (project: Project, trial?: () => Trial) => unknown;
type CapabilityFn = (name: string, read?: (key: string) => unknown) => { missing: boolean; message: string };

const DOES_NOT_START: Trial = {
  kind: 'no-start',
  message: '✗ cage: bubblewrap does not start (ENOSYS); the command was not run',
};
const GOOD: Trial = { kind: 'good', message: 'good' };
const DOES_NOT_SHIELD: Trial = {
  kind: 'no-isolation',
  message: '✗ cage: the trial wrote outside the worktree; the command was not run',
};

function isSetup(value: unknown): value is Setup {
  return typeof value === 'function';
}

function isCapability(value: unknown): value is CapabilityFn {
  return typeof value === 'function';
}

async function load(): Promise<{ setup?: Setup; capability?: CapabilityFn }> {
  try {
    const mod: unknown = await import(/* @vite-ignore */ path.join(import.meta.dirname, 'capability.ts'));
    if (typeof mod !== 'object' || mod === null) return {};
    const setup: unknown = Reflect.get(mod, 'default');
    const capability: unknown = Reflect.get(mod, 'capability');
    return { ...(isSetup(setup) ? { setup } : {}), ...(isCapability(capability) ? { capability } : {}) };
  } catch {
    return {};
  }
}

async function withTrial(trial: () => Trial): Promise<{ missing: boolean; message: string } | undefined> {
  const { setup, capability } = await load();
  expect(setup, 'default export of test/setup/capability.ts').toBeTypeOf('function');
  expect(capability, 'export capability of test/setup/capability.ts').toBeTypeOf('function');
  if (setup === undefined || capability === undefined) return undefined;
  const provided = new Map<string, unknown>();
  await setup({ provide: (key, value) => void provided.set(key, value) }, trial);
  return capability('cage', (key) => provided.get(key));
}

afterEach(() => {
  vi.unstubAllEnvs();
});

function noCi() {
  vi.stubEnv('CI', '');
  vi.stubEnv('GITHUB_ACTIONS', '');
}

describe('capability cage (AC-1)', () => {
  test('AC-1: a working cage: the cage is present', async () => {
    noCi();
    expect(await withTrial(() => GOOD)).toStrictEqual({ missing: false, message: GOOD.message });
  });

  test('AC-1: a cage that does not start: the cage is missing, with the message of the trial', async () => {
    noCi();
    expect(await withTrial(() => DOES_NOT_START)).toStrictEqual({ missing: true, message: DOES_NOT_START.message });
  });

  test('AC-1: a cage that does not shield: the cage is present (the tests fail), also locally', async () => {
    noCi();
    const v = await withTrial(() => DOES_NOT_SHIELD);
    expect(v?.missing).toBe(false);
  });
});

describe('failing closed (tests-naar-vermogen/AC-2)', () => {
  test('AC-2: if the trial itself throws, the setup fails with that error (no skipping)', async () => {
    noCi();
    const { setup } = await load();
    expect(setup, 'default export of test/setup/capability.ts').toBeTypeOf('function');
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

  test('AC-2: capability() without a provided result throws with the project name, never missing: true', async () => {
    const { capability } = await load();
    expect(capability, 'export capability of test/setup/capability.ts').toBeTypeOf('function');
    if (capability === undefined) return;
    // This file runs in the project `unit`.
    expect(() => capability('cage', () => undefined)).toThrow(/unit/);
  });
});

describe('CI marker and missing cage (tests-naar-vermogen/AC-6, tests-naar-vermogen/AC-7)', () => {
  const MESSAGE_CI = `✗ cage missing in CI (${DOES_NOT_START.message}); in CI no test is skipped (ADR 0088)`;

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
    expect(setup, 'default export of test/setup/capability.ts').toBeTypeOf('function');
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
    expect(await withTrial(() => DOES_NOT_START)).toStrictEqual({ missing: true, message: DOES_NOT_START.message });
  });

  test('AC-7: in CI with a working cage the setup does not fail', async () => {
    noCi();
    vi.stubEnv('CI', 'true');
    expect(await withTrial(() => GOOD)).toStrictEqual({ missing: false, message: GOOD.message });
  });

  test('AC-7: in CI with a cage that does not shield the setup does not fail (the tests fail themselves)', async () => {
    noCi();
    vi.stubEnv('CI', 'true');
    expect((await withTrial(() => DOES_NOT_SHIELD))?.missing).toBe(false);
  });
});
