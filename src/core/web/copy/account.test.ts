import { describe, expect, test } from 'vitest';
import { accountTextSets } from './account.ts';

const accountTexts = accountTextSets.nl;

// Spec eigen-account and privacy part B: the texts of the own account, word for word as they were in the app
// (spec account-module, "Own account (PR 5)"). A text with an argument is read with 'X'.
function spelled(value: unknown): unknown {
  if (typeof value === 'function') return Reflect.apply(value, undefined, ['X']);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, spelled(inner)]));
}

// Spec account-module, "Closing (PR 7)": the browser tests read these five groups instead of writing them out, so the
// wording is checked here.
describe('accountTexts: account management, invitation and sign-out', () => {
  test('account-module/AC-100: accounts holds today’s texts and nothing besides', () => {
    expect(spelled(accountTexts.accounts)).toStrictEqual({
      title: 'Accounts',
      name: 'Naam',
      email: 'E-mailadres',
      role: 'Rol',
      status: 'Status',
      lastLogin: 'Laatst ingelogd',
      unknownLogin: 'Onbekend',
      actions: 'Acties',
      statuses: {
        actief: 'Actief',
        uitgenodigd: 'Uitgenodigd',
        geblokkeerd: 'Geblokkeerd',
        gedeactiveerd: 'Gedeactiveerd',
      },
      invitationQueued: 'Uitgenodigd · mail in de wachtrij',
      invitationFailed: 'Uitgenodigd · mail mislukt',
      reinvite: 'Opnieuw uitnodigen',
      rowActions: 'Acties voor X',
      block: 'Blokkeren',
      unblock: 'Deblokkeren',
      deactivate: 'Deactiveren',
      activate: 'Activeren',
      blockDialog: {
        title: 'X blokkeren?',
        description: 'X wordt direct overal uitgelogd en kan niet meer inloggen tot je het account deblokkeert.',
      },
      blocked: 'X is geblokkeerd.',
      unblocked: 'X is gedeblokkeerd.',
      deactivateDialog: {
        title: 'X deactiveren?',
        description:
          'Dit account krijgt direct geen toegang meer. De gegevens blijven bewaard. Activeren heft een eventuele blokkade niet op.',
      },
      deactivated: 'X is gedeactiveerd.',
      activated: 'X is geactiveerd. Een eventuele blokkade blijft gelden.',
      revoke: 'Uitnodiging intrekken',
      revokeDialog: {
        title: 'Uitnodiging intrekken?',
        description: 'De link aan X werkt niet meer en het account verdwijnt uit de lijst.',
        confirm: 'Intrekken',
        alreadyActive: 'Dit account is inmiddels actief; de uitnodiging is al gebruikt.',
      },
      revoked: 'De uitnodiging aan X is ingetrokken.',
      resetLink: 'Resetlink sturen',
      resetLinkDialog: {
        title: 'Resetlink sturen?',
        description:
          'X krijgt een mail met een link om een nieuw wachtwoord in te stellen. Het huidige wachtwoord blijft werken tot dan.',
        confirm: 'Link sturen',
        deactivated: 'Dit account is gedeactiveerd. Activeer het eerst.',
      },
      resetLinkSent: 'Resetlink voor X staat klaar om te versturen.',
      delete: 'Verwijderen',
      deleteDialog: {
        title: 'Account van X verwijderen?',
        description:
          'Alle gegevens van dit account worden definitief verwijderd. Dit kan niet ongedaan worden gemaakt. Auditregels blijven tot hun bewaartermijn verloopt.',
        confirm: 'Definitief verwijderen',
      },
      deleted: 'X is verwijderd.',
      invite: 'Account uitnodigen',
      empty: 'Nog geen accounts.',
      more: 'Meer laden',
      search: 'Zoeken',
      searchHint: 'Zoek op naam of e-mailadres.',
      allRoles: 'Alle rollen',
      allStatuses: 'Alle statussen',
      sort: 'Sorteren',
      sorts: { newest: 'Nieuwste eerst', oldest: 'Oudste eerst', 'name-asc': 'Naam A–Z', 'name-desc': 'Naam Z–A' },
      emptyFiltered: 'Geen accounts gevonden. Pas je zoekopdracht of filters aan.',
      loading: 'Bezig met laden…',
      shown: 'X accounts getoond.',
    });
    expect(accountTexts.accounts.shown(2, true)).toBe('2 accounts getoond. Er zijn er meer.');
  });

  test('account-module/AC-100: inviteDialog and invitation hold today’s texts and nothing besides', () => {
    expect(spelled(accountTexts.inviteDialog)).toStrictEqual({
      title: 'Account uitnodigen',
      name: 'Naam',
      email: 'E-mailadres',
      role: 'Rol',
      submit: 'Uitnodiging versturen',
      cancel: 'Annuleren',
      sent: 'Uitnodiging voor X staat klaar om te versturen.',
      exists: 'Er bestaat al een account met dit e-mailadres.',
    });
    expect(accountTexts.invitation).toStrictEqual({
      title: 'Wachtwoord instellen',
      passwordLabel: 'Wachtwoord',
      repeat: 'Wachtwoord herhalen',
      help: 'Minstens 12 tekens.',
      submit: 'Wachtwoord instellen',
      resetTitle: 'Nieuw wachtwoord instellen',
    });
  });

  test('account-module/AC-100: signOut and idleSignOut hold today’s texts and nothing besides', () => {
    expect(accountTexts.signOut).toStrictEqual({
      notLoaded: 'Uitloggen is niet gelukt. Vernieuw de pagina en probeer het opnieuw.',
    });
    expect(spelled(accountTexts.idleSignOut)).toStrictEqual({
      title: 'Ben je er nog?',
      description:
        'Je wordt om X automatisch uitgelogd, omdat je een tijd niets hebt gedaan. Wat je nog niet hebt opgeslagen, gaat dan verloren.',
      stay: 'Ingelogd blijven',
      signOut: 'Uitloggen',
      ended: 'Je sessie is verlopen. Log opnieuw in.',
    });
  });
});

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
        // Spec stay-signed-in: the box on the password form.
        staySignedIn: 'Ingelogd blijven op dit apparaat',
        staySignedInHint:
          'Je blijft hooguit 7 dagen ingelogd. Kies dit alleen op een apparaat dat je met niemand deelt. Voor beheerders geldt dit niet.',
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

// Spec ui-language point 11: the API sends no words for an unknown device, so each set has its own. The Dutch one is
// pinned with the sessions above.
test('eigen-account/AC-46: the English text for an unknown device', () => {
  expect(accountTextSets.en.account.sessions.unknownDevice).toBe('Unknown device');
});
