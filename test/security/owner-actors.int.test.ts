import { expect, test } from 'vitest';
import { realSender } from './controles.ts';
import { createSecurityFixtures } from './fixtures.ts';

test('security/AC-9: A and B get two real accounts per resource with the allowed role and MFA', async () => {
  const fixtures = createSecurityFixtures();
  try {
    const adminA = await fixtures.A('admin');
    const adminB = await fixtures.B('admin');
    expect(adminA.userId).not.toBe(adminB.userId);
    expect((await fixtures.A('admin')).userId).toBe(adminA.userId);
    const request = { method: 'GET', path: '/accounts', params: {}, input: {} } as const;
    const admin = realSender(fixtures, 'admin');
    const first = await admin('A', request);
    const second = await admin('B', request);
    expect(first.status, first.text).toBe(200);
    expect(second.status, second.text).toBe(200);
    expect((await realSender(fixtures)('A', request)).status).toBe(403);
    expect((await fixtures.A()).userId).not.toBe(adminA.userId);
  } finally {
    await fixtures.close();
  }
});
