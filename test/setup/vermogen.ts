import { inject, TestRunner } from 'vitest';
import { proefOordeel } from '../../scripts/kit/kooi.mjs';

// Spec tests-naar-vermogen (ADR 0088): one capability, `kooi`. The global setup runs the probe once per test run, for the
// projects unit and web, and passes the result on with `provide`; a test reads it with `vermogen('kooi')` and skips only
// when the cage cannot start here. In CI nothing skips: if the cage is missing there, the setup fails. No variable
// switches skipping on; the probe measures the environment. Tested in test/setup/vermogen.test.ts.
export type Kooi = { soort: 'goed' | 'start-niet' | 'schermt-niet-af'; melding: string };

declare module 'vitest' {
  interface ProvidedContext {
    kooi: Kooi;
  }
}

/** CI is `GITHUB_ACTIONS` or `CI` with a non-empty value other than `false` or `0` (AC-6). */
export function isCi(env: NodeJS.ProcessEnv = process.env): boolean {
  return ['GITHUB_ACTIONS', 'CI'].some((naam) => {
    const waarde = env[naam];
    return waarde !== undefined && waarde !== '' && waarde !== 'false' && waarde !== '0';
  });
}

export default function setup(
  project: { provide: (sleutel: 'kooi', waarde: Kooi) => void },
  proef: () => Kooi = proefOordeel,
): void {
  const kooi = proef();
  if (kooi.soort === 'start-niet' && isCi())
    throw new Error(`✗ kooi ontbreekt in CI (${kooi.melding}); in CI slaat geen test over (ADR 0088)`);
  project.provide('kooi', kooi);
}

function isKooi(waarde: unknown): waarde is Kooi {
  if (typeof waarde !== 'object' || waarde === null) return false;
  const soort: unknown = Reflect.get(waarde, 'soort');
  return typeof soort === 'string' && typeof Reflect.get(waarde, 'melding') === 'string';
}

/**
 * The result of the probe for a test: `ontbreekt` only when the cage cannot start here. If the setup provides nothing
 * (a project without this global setup), this throws: fail closed, never skip silently (AC-2).
 */
export function vermogen(
  naam: 'kooi',
  lees: (sleutel: 'kooi') => unknown = inject,
): { ontbreekt: boolean; melding: string } {
  const kooi = lees(naam);
  if (!isKooi(kooi)) {
    const project = TestRunner.getCurrentTest()?.file.projectName ?? 'onbekend';
    throw new Error(
      `✗ vermogen ${naam}: de globale setup test/setup/vermogen.ts leverde niets in project ${project}; voeg hem toe aan dat project in vitest.config.ts`,
    );
  }
  return { ontbreekt: kooi.soort === 'start-niet', melding: kooi.melding };
}
