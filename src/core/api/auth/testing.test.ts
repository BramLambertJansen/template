import { describe, expect, test } from 'vitest';
import { testPasswordHashing } from './testing.ts';

// Spec test-password-hashing, AC-4: verify of the cheap test hash rejects a tampered hash without throwing.
const PASSWORD = 'ab-'.repeat(6);
const PREFIX = 'test-scrypt$';

function parts(hash: string): { salt: string; key: string } {
  const [prefix = '', salt = '', key = ''] = hash.split('$');
  expect(`${prefix}$`).toBe(PREFIX);
  return { salt, key };
}

// Changes one hex character, so the length stays the same.
function flip(hex: string): string {
  return `${hex.startsWith('0') ? '1' : '0'}${hex.slice(1)}`;
}

describe('test-password-hashing/AC-4: testPasswordHashing.verify', () => {
  test('test-password-hashing/AC-4: its own hash verifies with the right password and not with another', async () => {
    const hash = await testPasswordHashing.hash(PASSWORD);

    expect(hash.startsWith(PREFIX)).toBe(true);
    await expect(testPasswordHashing.verify({ hash, password: PASSWORD })).resolves.toBe(true);
    await expect(testPasswordHashing.verify({ hash, password: `${PASSWORD}x` })).resolves.toBe(false);
  });

  test('test-password-hashing/AC-4: two hash() calls of the same password differ (salt per call) and both verify', async () => {
    const first = await testPasswordHashing.hash(PASSWORD);
    const second = await testPasswordHashing.hash(PASSWORD);

    expect(first).not.toBe(second);
    await expect(testPasswordHashing.verify({ hash: first, password: PASSWORD })).resolves.toBe(true);
    await expect(testPasswordHashing.verify({ hash: second, password: PASSWORD })).resolves.toBe(true);
  });

  test('test-password-hashing/AC-4: a test-scrypt$ hash with a changed salt or key, a key of another length, or malformed parts, is rejected without an exception', async () => {
    const hash = await testPasswordHashing.hash(PASSWORD);
    const { salt, key } = parts(hash);
    const tampered = [
      `${PREFIX}${flip(salt)}$${key}`,
      `${PREFIX}${salt}$${flip(key)}`,
      `${PREFIX}${salt}$${key.slice(0, -2)}`,
      `${PREFIX}${salt}$${key}00`,
      `${PREFIX}${salt}$`,
      `${PREFIX}${salt}`,
      `${PREFIX}$${key}`,
      `${PREFIX}zz$yy`,
      PREFIX,
    ];

    for (const bad of tampered) {
      await expect(testPasswordHashing.verify({ hash: bad, password: PASSWORD }), bad).resolves.toBe(false);
    }
  });
});
