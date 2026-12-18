import type { FILE_LIMITS } from '#shared/limits.ts';
import type { Role } from '#shared/roles.ts';

// Dutch screen texts, including accessible names and validation. Specs and feature descriptions fix the corresponding
// behaviour.
// Name per role: Record<Role, …>, so a new role in the registry (src/shared/roles.ts) without a name is a type error
// (accounts, role switcher).
export const roleLabels = { user: 'Gebruiker', admin: 'Beheerder' } as const satisfies Record<Role, string>;

// The name of a role as the API gives it (text); a role without a name (only in the database) shows its own name.
export function roleLabel(rol: string): string {
  const labels: Readonly<Record<string, string>> = roleLabels;
  return labels[rol] ?? rol;
}

// Name per allowed file type (spec bestandsopslag): a complete map of FILE_LIMITS.allowedTypes, so a new type without a
// name is a type error. {typen} in the help text follows the order of allowedTypes.
export const fileTypeLabels = { 'application/pdf': 'PDF' } as const satisfies Record<
  (typeof FILE_LIMITS.allowedTypes)[number],
  string
>;

export const copy = {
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
  nav: { home: 'Home', dashboard: 'Dashboard', files: 'Bestanden', customers: 'Klanten' },
  menu: { account: 'Mijn account', logout: 'Uitloggen' },
  home: { title: 'Home' },
  dashboard: { title: 'Dashboard', accounts: 'Accounts', designSystem: 'Design system' },
  // Spec design-system: the page title; the example texts are with the catalogue.
  designSystem: { title: 'Design system' },
  // Spec schillen: the shell switch on /design-system ("Schillen" tab) and the example navigation in the chosen shell.
  schillen: {
    schilLabel: 'Schil',
    sidebar: 'Sidebar',
    topbalk: 'Topbalk',
    itemsLabel: 'Aantal navigatie-items',
    items3: '3 items',
    items9: '9 items',
    gewoneNavigatie: 'Gewone navigatie',
    voorbeeld: {
      schillen: 'Schillen',
      basis: 'Basis',
      acties: 'Acties',
      formulieren: 'Formulieren',
      meldingen: 'Meldingen en status',
      tabellen: 'Tabellen',
      kaarten: 'Kaarten',
      layout: 'Navigatie en layout',
      patronen: 'Patronen',
    },
  },
  accounts: {
    title: 'Accounts',
    name: 'Naam',
    email: 'E-mailadres',
    role: 'Rol',
    status: 'Status',
    lastLogin: 'Laatst ingelogd',
    unknownLogin: 'Onbekend',
    // Heading of the column with the menu per row; for screen readers only.
    actions: 'Acties',
    roleName: roleLabel,
    statuses: {
      actief: 'Actief',
      uitgenodigd: 'Uitgenodigd',
      geblokkeerd: 'Geblokkeerd',
      gedeactiveerd: 'Gedeactiveerd',
    },
    // Spec mail-outbox, part C: status of the invitation mail next to 'Uitgenodigd'.
    invitationQueued: 'Uitgenodigd · mail in de wachtrij',
    invitationFailed: 'Uitgenodigd · mail mislukt',
    reinvite: 'Opnieuw uitnodigen',
    // Spec accountbeheer-uitbreiding: menu per row and the block dialog.
    rowActions: (naam: string) => `Acties voor ${naam}`,
    block: 'Blokkeren',
    unblock: 'Deblokkeren',
    deactivate: 'Deactiveren',
    activate: 'Activeren',
    blockDialog: {
      title: (naam: string) => `${naam} blokkeren?`,
      description: (naam: string) =>
        `${naam} wordt direct overal uitgelogd en kan niet meer inloggen tot je het account deblokkeert.`,
    },
    blocked: (naam: string) => `${naam} is geblokkeerd.`,
    unblocked: (naam: string) => `${naam} is gedeblokkeerd.`,
    deactivateDialog: {
      title: (naam: string) => `${naam} deactiveren?`,
      description:
        'Dit account krijgt direct geen toegang meer. De gegevens blijven bewaard. Activeren heft een eventuele blokkade niet op.',
    },
    deactivated: (naam: string) => `${naam} is gedeactiveerd.`,
    activated: (naam: string) => `${naam} is geactiveerd. Een eventuele blokkade blijft gelden.`,
    // Spec accountbeheer-uitbreiding: revoke an invitation; ALREADY_ACTIVE has its own text here (the general one stays
    // for inviting again).
    revoke: 'Uitnodiging intrekken',
    revokeDialog: {
      title: 'Uitnodiging intrekken?',
      description: (email: string) => `De link aan ${email} werkt niet meer en het account verdwijnt uit de lijst.`,
      confirm: 'Intrekken',
      alreadyActive: 'Dit account is inmiddels actief; de uitnodiging is al gebruikt.',
    },
    revoked: (email: string) => `De uitnodiging aan ${email} is ingetrokken.`,
    // Spec accountbeheer-uitbreiding: send a reset link (ConfirmDialog, not red); ACCOUNT_DEACTIVATED has its own
    // text here (the general one stays the login error).
    resetLink: 'Resetlink sturen',
    resetLinkDialog: {
      title: 'Resetlink sturen?',
      description: (naam: string) =>
        `${naam} krijgt een mail met een link om een nieuw wachtwoord in te stellen. Het huidige wachtwoord blijft werken tot dan.`,
      confirm: 'Link sturen',
      deactivated: 'Dit account is gedeactiveerd. Activeer het eerst.',
    },
    resetLinkSent: (email: string) => `Resetlink voor ${email} staat klaar om te versturen.`,
    // Spec privacy, part C: delete account (last row action, destructive); cancel is the default text of ConfirmDialog.
    delete: 'Verwijderen',
    deleteDialog: {
      title: (naam: string) => `Account van ${naam} verwijderen?`,
      description:
        'Alle gegevens van dit account worden definitief verwijderd. Dit kan niet ongedaan worden gemaakt. Auditregels blijven tot hun bewaartermijn verloopt.',
      confirm: 'Definitief verwijderen',
    },
    deleted: (naam: string) => `${naam} is verwijderd.`,
    invite: 'Account uitnodigen',
    empty: 'Nog geen accounts.',
    more: 'Meer laden',
    // Spec lijstpagina: all visible text for searching, filtering and sorting.
    search: 'Zoeken',
    searchHint: 'Zoek op naam of e-mailadres.',
    allRoles: 'Alle rollen',
    allStatuses: 'Alle statussen',
    sort: 'Sorteren',
    sorts: {
      newest: 'Nieuwste eerst',
      oldest: 'Oudste eerst',
      'name-asc': 'Naam A–Z',
      'name-desc': 'Naam Z–A',
    },
    emptyFiltered: 'Geen accounts gevonden. Pas je zoekopdracht of filters aan.',
    loading: 'Bezig met laden…',
    shown: (count: number, more: boolean) => `${String(count)} accounts getoond.${more ? ' Er zijn er meer.' : ''}`,
  },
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
  // Spec customers, "Reuse and UX": all texts verbatim.
  customers: {
    title: 'Klanten',
    add: 'Klant toevoegen',
    name: 'Naam',
    email: 'E-mailadres',
    createdAt: 'Toegevoegd op',
    // Heading of the column with the row buttons; for screen readers only.
    actions: 'Acties',
    noEmail: '—',
    empty: 'Je hebt nog geen klanten.',
    edit: 'Bewerken',
    delete: 'Verwijderen',
    more: 'Meer laden',
    loadingMore: 'Meer klanten laden…',
    added: 'Klant toegevoegd.',
    saved: 'Klant opgeslagen.',
    deleted: 'Klant verwijderd.',
    deleteDialog: {
      title: 'Klant verwijderen?',
      description: (naam: string) => `"${naam}" wordt definitief verwijderd. Dit kan niet ongedaan worden gemaakt.`,
    },
    dialog: {
      createTitle: 'Klant toevoegen',
      editTitle: 'Klant bewerken',
      name: 'Naam',
      email: 'E-mailadres (optioneel)',
      note: 'Notitie (optioneel)',
      submit: 'Opslaan',
      cancel: 'Annuleren',
    },
    errors: {
      nameEmpty: 'Vul een naam in.',
      nameTooLong: 'De naam mag maximaal 200 tekens zijn.',
      emailInvalid: 'Vul een geldig e-mailadres in.',
      noteTooLong: 'De notitie mag maximaal 2000 tekens zijn.',
    },
  },
  inviteDialog: {
    title: 'Account uitnodigen',
    name: 'Naam',
    email: 'E-mailadres',
    role: 'Rol',
    submit: 'Uitnodiging versturen',
    cancel: 'Annuleren',
    sent: (email: string) => `Uitnodiging voor ${email} staat klaar om te versturen.`,
    exists: 'Er bestaat al een account met dit e-mailadres.',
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
