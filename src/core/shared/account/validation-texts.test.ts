import { expect, test } from 'vitest';
import { validationTextSets } from './validation-texts.ts';

// The Dutch validation messages that specs quote (eigen-account, accountbeheer); the form tests read the set.
test('eigen-account: the messages for an empty name and two passwords that differ', () => {
  expect(validationTextSets.nl.name).toBe('Vul een naam in.');
  expect(validationTextSets.nl.passwordsDiffer).toBe('De wachtwoorden zijn niet gelijk.');
});

test('eigen-account and accountbeheer: the messages for an e-mail address and a length', () => {
  expect(validationTextSets.nl.email).toBe('Vul een geldig e-mailadres in.');
  expect(validationTextSets.nl.minLength(12)).toBe('Minstens 12 tekens.');
  expect(validationTextSets.nl.maxLength(100)).toBe('Hooguit 100 tekens.');
});
