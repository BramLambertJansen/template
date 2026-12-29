import { describe, expect, test } from 'vitest';
import type { z } from 'zod';
import { MAX_EMAIL_LENGTH, MAX_NAME_LENGTH, MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from '../limits.ts';
import { defineRoles } from '../roles.ts';
import { createAccountContracts, renameInput } from './contracts.ts';
import { createAccountSchemas, loginInput } from './schemas.ts';
import { validationTextSets, validationTexts, type ValidationTexts } from './validation-texts.ts';

// A set of its own (a third language): every text has its own mark, so a check that takes another key is seen.
const OWN: ValidationTexts = {
  email: 'own-email',
  passwordMissing: 'own-password',
  currentPasswordMissing: 'own-current',
  totpCode: 'own-totp',
  backupCode: 'own-backup',
  name: 'own-name',
  passwordsDiffer: 'own-differ',
  minLength: (min) => `own-min ${String(min)}`,
  maxLength: (max) => `own-max ${String(max)}`,
};

const messages = (schema: z.ZodType, input: unknown): string[] =>
  schema.safeParse(input).error?.issues.map((issue) => issue.message) ?? [];

const schemas = createAccountSchemas(OWN);
const contracts = createAccountContracts(defineRoles({}), OWN);

const longEmail = `a@${'b'.repeat(MAX_EMAIL_LENGTH)}.test`;
const longPassword = 'x'.repeat(MAX_PASSWORD_LENGTH + 1);
const maxPassword = `own-max ${String(MAX_PASSWORD_LENGTH)}`;
const minPassword = `own-min ${String(MIN_PASSWORD_LENGTH)}`;
const maxEmail = `own-max ${String(MAX_EMAIL_LENGTH)}`;
const good = 'x'.repeat(MIN_PASSWORD_LENGTH);

const CASES: readonly (readonly [name: string, schema: z.ZodType, input: unknown, message: string])[] = [
  ['login email', schemas.loginInput, { email: '', password: 'p' }, 'own-email'],
  ['login email length', schemas.loginInput, { email: longEmail, password: 'p' }, maxEmail],
  ['login password', schemas.loginInput, { email: 'a@b.test', password: '' }, 'own-password'],
  ['login password length', schemas.loginInput, { email: 'a@b.test', password: longPassword }, maxPassword],
  ['sign-in email', schemas.signInInput, { email: '', password: 'p', staySignedIn: false }, 'own-email'],
  ['totp', schemas.totpInput, { code: '1' }, 'own-totp'],
  ['recovery code', schemas.backupCodeInput, { code: '  ' }, 'own-backup'],
  ['new password short', schemas.newPasswordInput, { password: 'x', repeat: 'x' }, minPassword],
  ['new password long', schemas.newPasswordInput, { password: longPassword, repeat: longPassword }, maxPassword],
  ['new password repeat', schemas.newPasswordInput, { password: good, repeat: `${good}y` }, 'own-differ'],
  // Generating recovery codes asks for the password the way signing in does.
  ['recovery codes password', schemas.generateBackupCodesInput, { current: '' }, 'own-password'],
  ['recovery codes length', schemas.generateBackupCodesInput, { current: longPassword }, maxPassword],
  ['current password', schemas.changePasswordInput, { current: '', newPassword: good, repeat: good }, 'own-current'],
  [
    'current length',
    schemas.changePasswordInput,
    { current: longPassword, newPassword: good, repeat: good },
    maxPassword,
  ],
  ['changed short', schemas.changePasswordInput, { current: 'p', newPassword: 'x', repeat: 'x' }, minPassword],
  [
    'changed long',
    schemas.changePasswordInput,
    { current: 'p', newPassword: longPassword, repeat: longPassword },
    maxPassword,
  ],
  [
    'changed repeat',
    schemas.changePasswordInput,
    { current: 'p', newPassword: good, repeat: `${good}y` },
    'own-differ',
  ],
  ['new email', schemas.changeEmailInput, { email: '' }, 'own-email'],
  ['new email length', schemas.changeEmailInput, { email: longEmail }, maxEmail],
  ['rename empty', contracts.renameInput, { name: ' ' }, 'own-name'],
  [
    'rename long',
    contracts.renameInput,
    { name: 'n'.repeat(MAX_NAME_LENGTH + 1) },
    `own-max ${String(MAX_NAME_LENGTH)}`,
  ],
  ['invite name', contracts.inviteInput, { name: ' ', email: 'a@b.test', role: 'user' }, 'own-name'],
  [
    'invite name length',
    contracts.inviteInput,
    { name: 'n'.repeat(MAX_NAME_LENGTH + 1), email: 'a@b.test', role: 'user' },
    `own-max ${String(MAX_NAME_LENGTH)}`,
  ],
  ['invite email', contracts.inviteInput, { name: 'N', email: 'x', role: 'user' }, 'own-email'],
  ['invite email length', contracts.inviteInput, { name: 'N', email: longEmail, role: 'user' }, maxEmail],
];

describe('ui-language/AC-6: validation messages come from the set the schemas are made with', () => {
  test.each(CASES)('%s', (_, ...[schema, input, message]) => {
    expect(messages(schema, input)).toContain(message);
  });

  test.each(['en', 'nl'] as const)('the login schema of the %s set gives the message of that set', (language) => {
    const set = validationTextSets[language];

    expect(messages(createAccountSchemas(set).loginInput, { email: '', password: 'p' })).toStrictEqual([set.email]);
    expect(messages(createAccountSchemas(set).newPasswordInput, { password: good, repeat: `${good}y` })).toStrictEqual([
      set.passwordsDiffer,
    ]);
  });

  test('the contracts carry their texts, and the invite and rename routes validate with them', () => {
    expect(contracts.validationTexts).toBe(OWN);
    const rename = contracts.all.find((contract) => contract.path === '/me' && contract.method === 'PATCH');
    expect(rename).toBe(contracts.renameContract);
    expect(rename?.input).toBe(contracts.renameInput);
  });

  test('without a set, the exported schemas and the contracts take the default one', () => {
    const made = createAccountContracts(defineRoles({}));

    expect(made.validationTexts).toBe(validationTexts);
    expect(messages(loginInput, { email: '', password: 'p' })).toStrictEqual([validationTexts.email]);
    expect(messages(renameInput, { name: '' })).toStrictEqual([validationTexts.name]);
  });
});
