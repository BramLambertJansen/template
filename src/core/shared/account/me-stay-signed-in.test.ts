import { describe, expect, test } from 'vitest';
import { baseRoles } from '../roles.ts';
import { createAccountContracts } from './contracts.ts';

// Spec stay-signed-in: the field on GET /api/me.
const { meOutput } = createAccountContracts(baseRoles);
const answer = { id: 'u-1', name: 'Someone', email: 'x@template.test', role: 'user', twoFactor: false };

describe('meOutput', () => {
  test('stay-signed-in/AC-48: accepts an answer with staySignedIn and one without, and refuses "true"', () => {
    expect(meOutput.safeParse({ ...answer, staySignedIn: true }).success).toBe(true);
    expect(meOutput.safeParse({ ...answer, staySignedIn: false }).success).toBe(true);
    expect(meOutput.safeParse(answer).success).toBe(true);
    expect(meOutput.safeParse({ ...answer, staySignedIn: 'true' }).success).toBe(false);
  });
});
