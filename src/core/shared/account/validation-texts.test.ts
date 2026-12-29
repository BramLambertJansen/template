import { expect, test } from 'vitest';
import { validationTextSets } from './validation-texts.ts';

// The Dutch validation messages that specs quote (eigen-account, accountbeheer); the form tests read the set.
test('eigen-account: the messages for an empty name and two passwords that differ', () => {
  expect(validationTextSets.nl.name).toBe('Vul een naam in.');
  expect(validationTextSets.nl.passwordsDiffer).toBe('De wachtwoorden zijn niet gelijk.');
});
