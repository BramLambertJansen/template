import { expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { eigenaarApiProblemen } from './controles.ts';
import { openEigenaarProbe } from './probe-eigenaar.ts';
import type { ResourceRegel } from './resources.ts';

test('security/AC-13: a missing second sample turns the real ownership suite red', async () => {
  const probe = await openEigenaarProbe();
  try {
    const setup = probe.opzet();
    const rule = setup.resources['security_probes'];
    if (rule === undefined) throw new Error('Probe resource is missing');
    const broken = unsafeCast<ResourceRegel>(
      { ...rule, sample: { create: rule.sample.create } },
      'Mutant fixture removes the mandatory second pagination sample',
    );
    const problems = await eigenaarApiProblemen({ ...setup, resources: { security_probes: broken } });
    expect(problems.some((problem) => problem.includes('createTweede'))).toBe(true);
  } finally {
    await probe.sluit();
  }
});
