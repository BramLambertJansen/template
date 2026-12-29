import { expect, test } from 'vitest';
import { mailTextSets } from './texts.ts';

// Spec eigen-account: the e-mail change mails, word for word; other tests read the set.
test('eigen-account: the Dutch texts of the e-mail change mails', () => {
  expect(mailTextSets.nl.confirmOld.subject).toBe('Bevestig de wijziging van je e-mailadres');
  expect(mailTextSets.nl.verifyNew.subject).toBe('Bevestig je nieuwe e-mailadres');
  expect(mailTextSets.nl.addressTaken.subject).toBe('Je e-mailadres is niet gewijzigd');
  expect(mailTextSets.nl.addressTaken.intro('Voorbeeld', 'nieuw@example.test')).toBe(
    'Iemand wilde het e-mailadres van je account bij Voorbeeld wijzigen in nieuw@example.test, maar dat adres hoort al bij een ander account. Er is niets gewijzigd. Was jij het niet? Wijzig direct je wachtwoord.',
  );
  expect(mailTextSets.nl.emailChanged.subject).toBe('Je e-mailadres is gewijzigd');
  expect(mailTextSets.nl.emailChanged.intro('Voorbeeld', 'nieuw@example.test')).toBe(
    'Het e-mailadres van je account bij Voorbeeld is nu nieuw@example.test. Je andere sessies zijn beëindigd. Was jij het niet? Neem direct contact op met een beheerder.',
  );
  expect(mailTextSets.nl.confirmOld.action).toBe('Wijziging bevestigen');
});
