import { inject, TestRunner } from 'vitest';
import { trialVerdict } from '../../scripts/kit/cage.mjs';

// Spec tests-naar-vermogen (ADR 0088): one capability, `cage`. The global setup runs the probe once per test run, for the
// projects unit and web, and passes the result on with `provide`; a test reads it with `capability('cage')` and skips only
// when the cage cannot start here. In CI nothing skips: if the cage is missing there, the setup fails. No variable
// switches skipping on; the probe measures the environment. Tested in test/setup/capability.test.ts.
export type Cage = { kind: 'good' | 'no-start' | 'no-isolation'; message: string };

declare module 'vitest' {
  interface ProvidedContext {
    cage: Cage;
  }
}

/** CI is `GITHUB_ACTIONS` or `CI` with a non-empty value other than `false` or `0` (AC-6). */
export function isCi(env: NodeJS.ProcessEnv = process.env): boolean {
  return ['GITHUB_ACTIONS', 'CI'].some((name) => {
    const value = env[name];
    return value !== undefined && value !== '' && value !== 'false' && value !== '0';
  });
}

export default function setup(
  project: { provide: (key: 'cage', value: Cage) => void },
  trial: () => Cage = trialVerdict,
): void {
  const cage = trial();
  if (cage.kind === 'no-start' && isCi())
    throw new Error(`✗ cage missing in CI (${cage.message}); in CI no test is skipped (ADR 0088)`);
  project.provide('cage', cage);
}

function isCage(value: unknown): value is Cage {
  if (typeof value !== 'object' || value === null) return false;
  const kind: unknown = Reflect.get(value, 'kind');
  return typeof kind === 'string' && typeof Reflect.get(value, 'message') === 'string';
}

/**
 * The result of the probe for a test: `missing` only when the cage cannot start here. If the setup provides nothing
 * (a project without this global setup), this throws: fail closed, never skip silently (AC-2).
 */
export function capability(
  name: 'cage',
  read: (key: 'cage') => unknown = inject,
): { missing: boolean; message: string } {
  const cage = read(name);
  if (!isCage(cage)) {
    const project = TestRunner.getCurrentTest()?.file.projectName ?? 'unknown';
    throw new Error(
      `✗ capability ${name}: the global setup test/setup/capability.ts provided nothing in project ${project}; add it to that project in vitest.config.ts`,
    );
  }
  return { missing: cage.kind === 'no-start', message: cage.message };
}
