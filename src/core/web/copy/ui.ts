// Fixed texts of the core components (AsyncView, RouteError, NotFound, Form, Wizard).
export const uiTexts = {
  loading: 'Laden…',
  retry: 'Opnieuw proberen',
  notFoundTitle: 'Pagina niet gevonden',
  errorTitle: 'Er ging iets mis',
  forbiddenTitle: 'Geen toegang',
  empty: 'Er is nog niets om te tonen.',
  mainMenu: 'Hoofdmenu',
  // Spec schillen: the horizontal navigation in TopbarShell and the menu with the items that do not fit in it.
  mainNavigation: 'Hoofdnavigatie',
  more: 'Meer',
  openMenu: 'Menu openen',
  // WCAG 2.5.3 (label in name): the visible initials are part of the accessible name of the profile button.
  profileMenuLabel: (initials: string) => `Profielmenu ${initials}`,
  close: 'Sluiten',
  // Empty DataTable and Gallery without their own emptyContent; ListToolbar: clear all filters and the search term.
  noResults: 'Geen resultaten.',
  clearFilters: 'Filters wissen',
  // AsyncView: loading the next page of an infinite list failed; the loaded rows stay in place.
  loadMoreFailed: 'Meer laden is niet gelukt.',
  // AsyncView: a background refresh failed; the content stays.
  refreshFailed: 'Verversen is niet gelukt.',
  busy: 'Bezig…',
  cancel: 'Annuleren',
  darkTheme: 'Donker thema',
  skipToContent: 'Naar de inhoud',
  // Spec release-versie: the footer of the shell.
  buildInfo: (version: string, build: string | undefined) =>
    build === undefined ? `Versie ${version}` : `Versie ${version} · build ${build}`,
  visibilityToggle: 'Wachtwoord tonen',
  openCalendar: 'Kalender openen',
  breadcrumbs: 'Kruimelpad',
  copy: 'Kopiëren',
  copied: 'Gekopieerd.',
  copyFailed: 'Kopiëren is niet gelukt. Selecteer en kopieer de tekst zelf.',
  wizardNext: 'Volgende',
  wizardPrevious: 'Vorige',
  wizardSubmit: 'Versturen',
  wizardStepHeading: (step: number, total: number, title: string) =>
    `Stap ${String(step)} van ${String(total)}: ${title}`,
  // Spec csv-export: button and notices of ExportCsvButton.
  exportCsv: 'CSV exporteren',
  exportCsvDone: 'CSV-bestand aangemaakt.',
  exportCsvFailed: 'Exporteren is niet gelukt. Probeer het opnieuw.',
  // Spec foutreferentie: the requestId with an unexpected server error, for support.
  errorReference: 'Referentie:',
  copyErrorReference: 'Referentie kopiëren',
  errorReferenceCopied: 'Referentie gekopieerd.',
  offline: 'Je bent offline. Wijzigingen worden niet opgeslagen tot de verbinding terug is.',
  backOnline: 'Weer online.',
  // Spec app-thema: the section with component tokens on /design-system.
  componentTokens: 'Componenttokens',
  componentTokensIntro:
    'Vorm en kleur per component; een app overschrijft ze in src/web/styles/theme.css op :root, [data-app-theme].',
  componentTokensTable: 'Lijst van componenttokens',
  tokenColumn: 'Token',
  componentColumn: 'Component',
  defaultColumn: 'Standaard',
  valueColumn: 'Waarde',
  // Spec app-thema (part C): the theme picker on /design-system.
  appTheme: 'Thema',
  defaultAppTheme: 'Standaard',
} as const;
