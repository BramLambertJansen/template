import { describe, expect, test } from 'vitest';
import { checkActor } from './with-user.ts';

describe('checkActor', () => {
  test.each(['password', 'mfa'])('lets session strength %s through', (sessionStrength) => {
    expect(() => {
      checkActor({ userId: 'u1', sessionStrength });
    }).not.toThrow();
  });

  test.each(['none', '', 'MFA', 'admin'])('refuses session strength %j', (sessionStrength) => {
    expect(() => {
      checkActor({ userId: 'u1', sessionStrength });
    }).toThrow('invalid session strength');
  });

  test('refuses an empty userId', () => {
    expect(() => {
      checkActor({ userId: '', sessionStrength: 'mfa' });
    }).toThrow('empty userId');
  });
});
