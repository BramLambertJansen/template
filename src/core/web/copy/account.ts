// Dutch texts of the account screens (ADR 0124); an app overrides them in src/web/copy/ui.ts with overrideTexts. Role
// names are not here: they are of the app (roleLabels) and reach the screens through createAccountWeb.
export const accountTexts = {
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
  invitation: {
    title: 'Wachtwoord instellen',
    passwordLabel: 'Wachtwoord',
    repeat: 'Wachtwoord herhalen',
    help: 'Minstens 12 tekens.',
    submit: 'Wachtwoord instellen',
    // Spec accountbeheer-uitbreiding: the same page through a reset link (`/uitnodiging?soort=reset`).
    resetTitle: 'Nieuw wachtwoord instellen',
  },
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
  // Spec accountbeheer-uitbreiding (ADR 0113): logging in with a recovery code instead of TOTP.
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
    // Accessible name of the QR code and the label of the key.
    qrLabel: 'QR-code voor je authenticator-app',
    keyLabel: 'Sleutel',
  },
  // The codes themselves, shown once: after enrolment and after regenerating on /account.
  backupCodes: {
    title: 'Herstelcodes',
    explanation:
      'Bewaar deze codes op een veilige plek. Elke code werkt één keer, als je je authenticator-app niet bij de hand hebt. Je ziet ze maar één keer.',
    saved: 'Ik heb ze bewaard',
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
  signOut: {
    notLoaded: 'Uitloggen is niet gelukt. Vernieuw de pagina en probeer het opnieuw.',
  },
  // Spec idle-sign-out: the warning before the automatic sign-out and the text while leaving.
  idleSignOut: {
    title: 'Ben je er nog?',
    description: (time: string) =>
      `Je wordt om ${time} automatisch uitgelogd, omdat je een tijd niets hebt gedaan. Wat je nog niet hebt opgeslagen, gaat dan verloren.`,
    stay: 'Ingelogd blijven',
    signOut: 'Uitloggen',
    ended: 'Je sessie is verlopen. Log opnieuw in.',
  },
} as const;
