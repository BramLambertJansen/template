import { accountTexts } from '#core/web/copy/account.ts';
import { designSystemTexts } from '#core/web/copy/design-system.ts';
import { overrideTexts } from '#core/web/copy/override.ts';
import type { FILE_LIMITS } from '#shared/limits.ts';
import type { Role } from '#shared/roles.ts';

// Dutch screen texts, including accessible names and validation. Specs and feature descriptions fix the corresponding
// behaviour.
// Name per role: Record<Role, …>, so a new role in the registry (src/shared/roles.ts) without a name is a type error
// (accounts, role switcher); a role without a name (only in the database) shows its own name.
export const roleLabels = { user: 'Gebruiker', admin: 'Beheerder' } as const satisfies Record<Role, string>;

// Name per allowed file type (spec bestandsopslag): a complete map of FILE_LIMITS.allowedTypes, so a new type without a
// name is a type error. {typen} in the help text follows the order of allowedTypes.
export const fileTypeLabels = { 'application/pdf': 'PDF' } as const satisfies Record<
  (typeof FILE_LIMITS.allowedTypes)[number],
  string
>;

export const copy = {
  // The texts of the kit screens (/design-system); put an own text in the second argument.
  ...overrideTexts(designSystemTexts, {}),
  // The texts of the account screens; put an own text in the second argument.
  ...overrideTexts(accountTexts, {}),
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
  // Spec accountbeheer-uitbreiding (ADR 0113): logging in with a recovery code instead of TOTP.
  backupCode: {
    title: 'Herstelcode',
    explanation: 'Voer een van je herstelcodes in.',
    code: 'Herstelcode',
    submit: 'Bevestigen',
    useTotp: 'Gebruik je authenticator-app',
  },
  // The codes themselves, shown once: after enrolment and after regenerating on /account.
  backupCodes: {
    title: 'Herstelcodes',
    explanation:
      'Bewaar deze codes op een veilige plek. Elke code werkt één keer, als je je authenticator-app niet bij de hand hebt. Je ziet ze maar één keer.',
    saved: 'Ik heb ze bewaard',
  },
  totpSetup: {
    title: 'Tweestapsverificatie instellen',
    explanation: 'Scan de QR-code met je authenticator-app en voer daarna de code in.',
    showKey: 'Kan je niet scannen? Toon de sleutel',
    code: 'Code',
    submit: 'Activeren',
    // Accessible name of the QR code and the label of the key.
    qrLabel: 'QR-code voor je authenticator-app',
    keyLabel: 'Sleutel',
  },
  invitation: {
    title: 'Wachtwoord instellen',
    passwordLabel: 'Wachtwoord',
    repeat: 'Wachtwoord herhalen',
    help: 'Minstens 12 tekens.',
    submit: 'Wachtwoord instellen',
    // Spec accountbeheer-uitbreiding: the same page through a reset link (`/uitnodiging?soort=reset`).
    resetTitle: 'Nieuw wachtwoord instellen',
  },
  nav: { home: 'Home', dashboard: 'Dashboard', files: 'Bestanden' },
  menu: { account: 'Mijn account', logout: 'Uitloggen' },
  home: { title: 'Home' },
  dashboard: { title: 'Dashboard', accounts: 'Accounts', designSystem: 'Design system' },
  // Spec bestandsopslag, "Hergebruik en UX": all texts verbatim.
  files: {
    title: 'Bestanden',
    upload: 'Bestand uploaden',
    name: 'Naam',
    size: 'Grootte',
    uploadedAt: 'Geüpload op',
    // Heading of the column with the row buttons; for screen readers only.
    actions: 'Acties',
    empty: 'Je hebt nog geen bestanden.',
    download: 'Downloaden',
    delete: 'Verwijderen',
    more: 'Meer laden',
    loadingMore: 'Meer bestanden laden…',
    uploaded: 'Bestand geüpload.',
    // The upload failed after the dialog was closed.
    uploadFailed: (naam: string, fout: string) => `Uploaden van "${naam}" is niet gelukt. ${fout}`,
    deleted: 'Bestand verwijderd.',
    deleteDialog: {
      title: 'Bestand verwijderen?',
      description: (naam: string) => `"${naam}" wordt definitief verwijderd. Dit kan niet ongedaan worden gemaakt.`,
    },
    uploadDialog: {
      title: 'Bestand uploaden',
      field: 'Bestand',
      help: (typen: string, grootte: string) => `Toegestaan: ${typen}. Maximaal ${grootte}.`,
      // No text in the spec: the form without a chosen file.
      required: 'Kies een bestand.',
      submit: 'Uploaden',
      cancel: 'Annuleren',
    },
  },
  // Spec eigen-account: /account, verbatim from the table "Alle zichtbare tekst".
  account: {
    title: 'Mijn account',
    name: {
      title: 'Naam',
      label: 'Naam',
      submit: 'Naam opslaan',
      saved: 'Je naam is opgeslagen.',
    },
    password: {
      title: 'Wachtwoord',
      current: 'Huidig wachtwoord',
      new: 'Nieuw wachtwoord',
      repeat: 'Nieuw wachtwoord herhalen',
      help: 'Minstens 12 tekens. Je wordt op je andere apparaten uitgelogd.',
      submit: 'Wachtwoord wijzigen',
      changed: 'Je wachtwoord is gewijzigd. Je andere sessies zijn beëindigd.',
    },
    backupCodes: {
      title: 'Herstelcodes',
      explanation: 'Nieuwe codes maken maakt de oude ongeldig.',
      current: 'Wachtwoord',
      submit: 'Nieuwe herstelcodes maken',
    },
    sessions: {
      title: 'Sessies',
      device: 'Apparaat',
      createdAt: 'Ingelogd op',
      lastActive: 'Laatst actief',
      current: 'Dit apparaat',
      revoke: 'Beëindigen',
      revokeOthers: 'Alle andere sessies beëindigen',
      unknownDevice: 'Onbekend apparaat',
      // Heading of the column with "Beëindigen"; for screen readers only.
      actions: 'Acties',
      revokeDialog: {
        title: 'Sessie beëindigen?',
        description: (device: string) => `Het apparaat ${device} wordt uitgelogd.`,
        confirm: 'Beëindigen',
        done: 'De sessie is beëindigd.',
      },
      revokeOthersDialog: {
        title: 'Alle andere sessies beëindigen?',
        description: 'Je blijft alleen op dit apparaat ingelogd.',
        confirm: 'Beëindigen',
        done: 'Je andere sessies zijn beëindigd.',
      },
    },
    email: {
      title: 'E-mailadres',
      current: (email: string) => `Huidig e-mailadres: ${email}`,
      label: 'Nieuw e-mailadres',
      submit: 'E-mailadres wijzigen',
      requested: (email: string) =>
        `We hebben een bevestigingslink gestuurd naar ${email}. Daarna volgt een link naar het nieuwe adres.`,
      same: 'Dit is al je e-mailadres.',
    },
    // Spec privacy, part B (privacy/AC-10): the export of one's own data.
    export: {
      title: 'Mijn gegevens',
      description: 'Download alles wat deze app over jou bewaart, als JSON-bestand.',
      download: 'Gegevens downloaden',
      busy: 'Gegevens worden opgehaald…',
      done: 'Je gegevens zijn gedownload.',
      filename: (date: string) => `mijn-gegevens-${date}.json`,
    },
    confirmEmail: {
      title: 'E-mailadres bevestigen',
      submit: 'Bevestigen',
      oldDone: 'Gelukt. Open nu de link die we naar je nieuwe e-mailadres hebben gestuurd.',
      newDone: 'Je e-mailadres is gewijzigd.',
      toAccount: 'Naar Mijn account',
    },
  },
} as const;
