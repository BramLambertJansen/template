import { expect, test } from 'vitest';
import { mailTextSets } from './texts.ts';

// Spec eigen-account: the subjects of the e-mail change mails, word for word; other tests read the set.
test('eigen-account: the Dutch subjects of the e-mail change mails', () => {
  expect(mailTextSets.nl.confirmOld.subject).toBe('Bevestig de wijziging van je e-mailadres');
  expect(mailTextSets.nl.verifyNew.subject).toBe('Bevestig je nieuwe e-mailadres');
  expect(mailTextSets.nl.addressTaken.subject).toBe('Je e-mailadres is niet gewijzigd');
});
