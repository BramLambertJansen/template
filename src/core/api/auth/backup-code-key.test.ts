import { describe, expect, test } from 'vitest';
import { backupCodeKey, totpKey } from './one-time-use.ts';

// The claim key of a backup code (ADR 0113 point 4, spec accountbeheer-uitbreiding): only the plugin's format,
// literal (no trimming, case-sensitive), never the code itself in the key.
describe('backupCodeKey', () => {
  test('accounts/AC-25: a code of the form xxxxx-xxxxx gives its own prefix with a sha256 hash', () => {
    const key = backupCodeKey('u1', 'aB3dE-fG6hJ');

    expect(key).toMatch(/^backup-code:[0-9a-f]{64}$/);
    expect(key).not.toContain('aB3dE');
    expect(key).toBe(backupCodeKey('u1', 'aB3dE-fG6hJ'));
  });

  test('accounts/AC-25: a different key per user and per code; capitals count', () => {
    const key = backupCodeKey('u1', 'aB3dE-fG6hJ');

    expect(backupCodeKey('u2', 'aB3dE-fG6hJ')).not.toBe(key);
    expect(backupCodeKey('u1', 'aB3dE-fG6hJ'.toUpperCase())).not.toBe(key);
  });

  test('accounts/AC-25: no key for another form (then the plugin refuses itself)', () => {
    for (const code of [' aB3dE-fG6hJ', 'aB3dEfG6hJ', 'aB3dE-fG6h', 'aB3dE_fG6hJ', '123456', 42, undefined]) {
      expect(backupCodeKey('u1', code)).toBeNull();
    }
  });

  test('a TOTP code and a backup code never share a key', () => {
    expect(totpKey('u1', '123456')).toMatch(/^totp:/);
  });
});
