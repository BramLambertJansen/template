import type { TextsOf } from '#core/shared/override-texts.ts';
import type { appUiTextsEn } from '#web/copy/ui.en.ts';

// The Dutch set; what a key is for stands in ui.en.ts.
export const appUiTextsNl = {
  roleLabels: { user: 'Gebruiker', admin: 'Beheerder' },
  fileTypeLabels: { 'application/pdf': 'PDF' },
  themeLabels: { strak: 'Strak', zacht: 'Zacht' },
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
    actions: 'Acties',
    empty: 'Je hebt nog geen bestanden.',
    download: 'Downloaden',
    delete: 'Verwijderen',
    more: 'Meer laden',
    loadingMore: 'Meer bestanden laden…',
    uploaded: 'Bestand geüpload.',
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
} as const satisfies TextsOf<typeof appUiTextsEn>;
