import { validationTexts } from './validation-texts.ts';
import { describe, expect, test } from 'vitest';
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from '../limits.ts';
import { changePasswordInput } from './schemas.ts';

// Spec eigen-account: limits from limits.ts and the texts from the spec.
const valid = { current: 'old', newPassword: 'n'.repeat(MIN_PASSWORD_LENGTH), repeat: 'n'.repeat(MIN_PASSWORD_LENGTH) };

function messages(input: unknown): string[] {
  return changePasswordInput.safeParse(input).error?.issues.map((issue) => issue.message) ?? [];
}

describe('changePasswordInput', () => {
  test('valid: the new password may equal the current one (OV-6)', () => {
    expect(changePasswordInput.safeParse(valid).success).toBe(true);
    expect(changePasswordInput.safeParse({ ...valid, current: valid.newPassword }).success).toBe(true);
  });

  test('too short and too long', () => {
    const short = 'n'.repeat(MIN_PASSWORD_LENGTH - 1);
    const long = 'n'.repeat(MAX_PASSWORD_LENGTH + 1);
    expect(messages({ ...valid, newPassword: short, repeat: short })).toStrictEqual([validationTexts.minLength(12)]);
    expect(messages({ ...valid, newPassword: long, repeat: long })).toStrictEqual([validationTexts.maxLength(128)]);
  });

  test('a different repetition: "The passwords do not match."', () => {
    expect(messages({ ...valid, repeat: 'something other than new' })).toStrictEqual([validationTexts.passwordsDiffer]);
  });

  test('current password empty', () => {
    expect(messages({ ...valid, current: '' })).toStrictEqual([validationTexts.currentPasswordMissing]);
  });
});
