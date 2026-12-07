import type { FILE_LIMITS } from '#shared/limits.ts';
import type { Role } from '#shared/roles.ts';

// Nederlandse schermteksten, inclusief toegankelijke namen en validatie. Specs en featurebeschrijvingen leggen het
// bijbehorende gedrag vast.
// Naam per rol: Record<Role, …>, dus een nieuwe rol in het register (src/shared/roles.ts) zonder naam is een typefout
// (accounts, rolwisselaar).
export const roleLabels = { user: 'Gebruiker', admin: 'Beheerder' } as const satisfies Record<Role, string>;

// De naam van een rol zoals de API hem geeft (tekst); een rol zonder naam (alleen in de database) toont zijn eigen naam.
export function roleLabel(rol: string): string {
  const labels: Readonly<Record<string, string>> = roleLabels;
  return labels[rol] ?? rol;
}

// Naam per toegestaan bestandstype (spec bestandsopslag): een volledige afbeelding van FILE_LIMITS.allowedTypes, dus een nieuw
// type zonder naam is een typefout. {typen} in de hulptekst volgt de volgorde van allowedTypes.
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
  // Spec accountbeheer-uitbreiding (ADR 0113): inloggen met een herstelcode in plaats van TOTP.
  backupCode: {
    title: 'Herstelcode',
    explanation: 'Voer een van je herstelcodes in.',
    code: 'Herstelcode',
    submit: 'Bevestigen',
    useTotp: 'Gebruik je authenticator-app',
  },
  // De codes zelf, één keer getoond: na inschrijven en na opnieuw maken op /account.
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
    // Toegankelijke naam van de QR-code en het label van de sleutel.
    qrLabel: 'QR-code voor je authenticator-app',
    keyLabel: 'Sleutel',
  },
  invitation: {
    title: 'Wachtwoord instellen',
    passwordLabel: 'Wachtwoord',
    repeat: 'Wachtwoord herhalen',
    help: 'Minstens 12 tekens.',
    submit: 'Wachtwoord instellen',
    // Spec accountbeheer-uitbreiding: dezelfde pagina via een resetlink (`/uitnodiging?soort=reset`).
    resetTitle: 'Nieuw wachtwoord instellen',
  },
  nav: { home: 'Home', dashboard: 'Dashboard', files: 'Bestanden' },
  menu: { account: 'Mijn account', logout: 'Uitloggen' },
  home: { title: 'Home' },
  dashboard: { title: 'Dashboard', accounts: 'Accounts', designSystem: 'Design system' },
  // Spec design-system: de paginatitel; de voorbeeldteksten staan bij de catalogus.
  designSystem: { title: 'Design system' },
  // Spec schillen: de schilwissel op /design-system (vak Schillen) en de voorbeeldnavigatie in de gekozen schil.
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
    // Kop van de kolom met het menu per rij; alleen voor schermlezers.
    actions: 'Acties',
    roleName: roleLabel,
    statuses: {
      actief: 'Actief',
      uitgenodigd: 'Uitgenodigd',
      geblokkeerd: 'Geblokkeerd',
      gedeactiveerd: 'Gedeactiveerd',
    },
    // Spec mail-outbox, deel C: status van de uitnodigingsmail naast 'Uitgenodigd'.
    invitationQueued: 'Uitgenodigd · mail in de wachtrij',
    invitationFailed: 'Uitgenodigd · mail mislukt',
    reinvite: 'Opnieuw uitnodigen',
    // Spec accountbeheer-uitbreiding: menu per rij en de blokkeerdialoog.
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
    // Spec accountbeheer-uitbreiding: uitnodiging intrekken; ALREADY_ACTIVE heeft hier een eigen tekst (de algemene blijft
    // voor opnieuw uitnodigen).
    revoke: 'Uitnodiging intrekken',
    revokeDialog: {
      title: 'Uitnodiging intrekken?',
      description: (email: string) => `De link aan ${email} werkt niet meer en het account verdwijnt uit de lijst.`,
      confirm: 'Intrekken',
      alreadyActive: 'Dit account is inmiddels actief; de uitnodiging is al gebruikt.',
    },
    revoked: (email: string) => `De uitnodiging aan ${email} is ingetrokken.`,
    // Spec accountbeheer-uitbreiding: resetlink sturen (ConfirmDialog, niet rood); ACCOUNT_DEACTIVATED heeft hier een eigen
    // tekst (de algemene blijft de inlogfout).
    resetLink: 'Resetlink sturen',
    resetLinkDialog: {
      title: 'Resetlink sturen?',
      description: (naam: string) =>
        `${naam} krijgt een mail met een link om een nieuw wachtwoord in te stellen. Het huidige wachtwoord blijft werken tot dan.`,
      confirm: 'Link sturen',
      deactivated: 'Dit account is gedeactiveerd. Activeer het eerst.',
    },
    resetLinkSent: (email: string) => `Resetlink voor ${email} staat klaar om te versturen.`,
    // Spec privacy, deel C: account verwijderen (laatste rijactie, destructief); annuleren is de standaardtekst van ConfirmDialog.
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
    // Spec lijstpagina: alle zichtbare tekst van zoeken, filteren en sorteren.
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
  // Spec bestandsopslag, "Hergebruik en UX": alle teksten letterlijk.
  files: {
    title: 'Bestanden',
    upload: 'Bestand uploaden',
    name: 'Naam',
    size: 'Grootte',
    uploadedAt: 'Geüpload op',
    // Kop van de kolom met de rijknoppen; alleen voor schermlezers.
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
      // Geen tekst in de spec: het formulier zonder gekozen bestand.
      required: 'Kies een bestand.',
      submit: 'Uploaden',
      cancel: 'Annuleren',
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
  // Spec eigen-account: /account, letterlijk uit de tabel "Alle zichtbare tekst".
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
      // Kop van de kolom met "Beëindigen"; alleen voor schermlezers.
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
    // Spec privacy, deel B (privacy/AC-10): de export van de eigen gegevens.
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
