import { expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { ownerApiProblems } from './controles.ts';
import { openOwnerProbe } from './probe-eigenaar.ts';
import type { ResourceRow } from './resources.ts';

test('security/AC-13: a missing second sample turns the real ownership suite red', async () => {
  const probe = await openOwnerProbe();
  try {
    const setup = probe.setup();
    const rule = setup.resources['security_probes'];
    if (rule === undefined) throw new Error('Probe resource is missing');
    const broken = unsafeCast<ResourceRow>(
      { ...rule, sample: { create: rule.sample.create } },
      'Mutant fixture removes the mandatory second pagination sample',
    );
    const problems = await ownerApiProblems({ ...setup, resources: { security_probes: broken } });
    expect(problems.some((problem) => problem.includes('createSecond'))).toBe(true);
  } finally {
    await probe.close();
  }
});
