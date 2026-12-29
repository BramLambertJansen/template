import { validationTexts } from './validation-texts.ts';
import { describe, expect, test } from 'vitest';
import { backupCodeInput } from './schemas.ts';

// Edge case (spec accountbeheer-uitbreiding): backup code with spaces or lowercase letters: spaces removed;
// case-sensitive.
describe('backupCodeInput', () => {
  test('spaces around the code are removed, upper and lower case stay as entered', () => {
    expect(backupCodeInput.parse({ code: ' abcDE-12345 ' })).toStrictEqual({ code: 'abcDE-12345' });
  });

  test('spaces inside the code are removed', () => {
    expect(backupCodeInput.parse({ code: 'abcDE - 12345' })).toStrictEqual({ code: 'abcDE-12345' });
  });

  test('only spaces: Vul een herstelcode in.', () => {
    expect(backupCodeInput.safeParse({ code: '   ' }).error?.issues[0]?.message).toBe(validationTexts.backupCode);
  });
});
