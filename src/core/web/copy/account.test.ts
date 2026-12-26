import { describe, expect, test } from 'vitest';
import { accountTexts } from './account.ts';

// Spec eigen-account and privacy part B: the texts of the own account, word for word as they were in the app
// (spec account-module, "Own account (PR 5)"). A text with an argument is read with 'X'.
function spelled(value: unknown): unknown {
  if (typeof value === 'function') return Reflect.apply(value, undefined, ['X']);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, spelled(inner)]));
}

// Spec account-module, "Login (PR 6)": the four groups of the login screen, word for word as they were in the app.
describe('accountTexts: login', () => {
  test('account-module/AC-89: the four groups of the login screen hold today’s texts and nothing besides', () => {
    expect({
      login: accountTexts.login,
      totp: accountTexts.totp,
      backupCode: accountTexts.backupCode,
      totpSetup: accountTexts.totpSetup,
    }).toStrictEqual({
      login: {
        title: 'Inloggen',
        email: 'E-mailadres',
        passwordLabel: 'Wachtwoord',
        visibilityLabel: 'Wachtwoord tonen',
        submit: 'Inloggen',
        passwordSet: 'Je wachtwoord is ingesteld. Log in om verder te gaan.',
        passwordChanged: 'Je wachtwoord is gewijzigd. Log in om verder te gaan.',
        sessionExpired: 'Je sessie is verlopen. Log opnieuw in.',
      },
      totp: {
        title: 'Verificatiecode',
        explanation: 'Voer de 6-cijferige code uit je authenticator-app in.',
        code: 'Code',
        submit: 'Bevestigen',
        useBackupCode: 'Gebruik een herstelcode',
      },
      backupCode: {
        title: 'Herstelcode',
        explanation: 'Voer een van je herstelcodes in.',
        code: 'Herstelcode',
        submit: 'Bevestigen',
        useTotp: 'Gebruik je authenticator-app',
      },
      totpSetup: {
        title: 'Tweestapsverificatie instellen',
        explanation: 'Scan de QR-code met je authenticator-app en voer daarna de code in.',
        showKey: 'Kan je niet scannen? Toon de sleutel',
        code: 'Code',
        submit: 'Activeren',
        qrLabel: 'QR-code voor je authenticator-app',
        keyLabel: 'Sleutel',
      },
    });
  });
});

describe('accountTexts: the own account', () => {
  test('account-module/AC-70: title, name and password', () => {
    expect(accountTexts.account.title).toBe('Mijn account');
    expect(accountTexts.account.name).toStrictEqual({
      title: 'Naam',
      label: 'Naam',
      submit: 'Naam opslaan',
      saved: 'Je naam is opgeslagen.',
    });
    expect(accountTexts.account.password).toStrictEqual({
      title: 'Wachtwoord',
      current: 'Huidig wachtwoord',
      new: 'Nieuw wachtwoord',
      repeat: 'Nieuw wachtwoord herhalen',
      help: 'Minstens 12 tekens. Je wordt op je andere apparaten uitgelogd.',
      submit: 'Wachtwoord wijzigen',
      changed: 'Je wachtwoord is gewijzigd. Je andere sessies zijn beëindigd.',
    });
  });

  test('account-module/AC-70: the section and the list of recovery codes', () => {
    expect(accountTexts.account.backupCodes).toStrictEqual({
      title: 'Herstelcodes',
      explanation: 'Nieuwe codes maken maakt de oude ongeldig.',
      current: 'Wachtwoord',
      submit: 'Nieuwe herstelcodes maken',
    });
    expect(accountTexts.backupCodes).toStrictEqual({
      title: 'Herstelcodes',
      explanation:
        'Bewaar deze codes op een veilige plek. Elke code werkt één keer, als je je authenticator-app niet bij de hand hebt. Je ziet ze maar één keer.',
      saved: 'Ik heb ze bewaard',
    });
  });

  test('account-module/AC-70: the sessions and their two dialogs', () => {
    expect(spelled(accountTexts.account.sessions)).toStrictEqual({
      title: 'Sessies',
      device: 'Apparaat',
      createdAt: 'Ingelogd op',
      lastActive: 'Laatst actief',
      current: 'Dit apparaat',
      revoke: 'Beëindigen',
      revokeOthers: 'Alle andere sessies beëindigen',
      unknownDevice: 'Onbekend apparaat',
      actions: 'Acties',
      revokeDialog: {
        title: 'Sessie beëindigen?',
        description: 'Het apparaat X wordt uitgelogd.',
        confirm: 'Beëindigen',
        done: 'De sessie is beëindigd.',
      },
      revokeOthersDialog: {
        title: 'Alle andere sessies beëindigen?',
        description: 'Je blijft alleen op dit apparaat ingelogd.',
        confirm: 'Beëindigen',
        done: 'Je andere sessies zijn beëindigd.',
      },
    });
  });

  test('account-module/AC-70: email address, export and the confirmation screen', () => {
    expect(spelled(accountTexts.account.email)).toStrictEqual({
      title: 'E-mailadres',
      current: 'Huidig e-mailadres: X',
      label: 'Nieuw e-mailadres',
      submit: 'E-mailadres wijzigen',
      requested: 'We hebben een bevestigingslink gestuurd naar X. Daarna volgt een link naar het nieuwe adres.',
      same: 'Dit is al je e-mailadres.',
    });
    expect(spelled(accountTexts.account.export)).toStrictEqual({
      title: 'Mijn gegevens',
      description: 'Download alles wat deze app over jou bewaart, als JSON-bestand.',
      download: 'Gegevens downloaden',
      busy: 'Gegevens worden opgehaald…',
      done: 'Je gegevens zijn gedownload.',
      filename: 'mijn-gegevens-X.json',
    });
    expect(accountTexts.account.confirmEmail).toStrictEqual({
      title: 'E-mailadres bevestigen',
      submit: 'Bevestigen',
      oldDone: 'Gelukt. Open nu de link die we naar je nieuwe e-mailadres hebben gestuurd.',
      newDone: 'Je e-mailadres is gewijzigd.',
      toAccount: 'Naar Mijn account',
    });
  });

  test('account-module/AC-70: the two groups hold nothing besides', () => {
    expect(Object.keys(accountTexts.account).sort()).toStrictEqual(
      ['backupCodes', 'confirmEmail', 'email', 'export', 'name', 'password', 'sessions', 'title'].sort(),
    );
    expect(Object.keys(accountTexts.backupCodes).sort()).toStrictEqual(['explanation', 'saved', 'title']);
  });
});
