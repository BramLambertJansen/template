// Vaste teksten van de core-componenten (AsyncView, RouteError, NotFound, Form, Wizard).
export const uiTexts = {
  loading: 'Laden…',
  retry: 'Opnieuw proberen',
  notFoundTitle: 'Pagina niet gevonden',
  errorTitle: 'Er ging iets mis',
  forbiddenTitle: 'Geen toegang',
  empty: 'Er is nog niets om te tonen.',
  mainMenu: 'Hoofdmenu',
  // Spec schillen: de horizontale navigatie in TopbarShell en het menu met de items die er niet in passen.
  mainNavigation: 'Hoofdnavigatie',
  more: 'Meer',
  openMenu: 'Menu openen',
  // WCAG 2.5.3 (label in naam): de zichtbare initialen staan in de toegankelijke naam van de profielknop.
  profileMenuLabel: (initials: string) => `Profielmenu ${initials}`,
  close: 'Sluiten',
  // Lege DataTable en Gallery zonder eigen emptyContent; ListToolbar: alle filters en de zoekterm leegmaken.
  noResults: 'Geen resultaten.',
  clearFilters: 'Filters wissen',
  // AsyncView: het laden van de volgende pagina van een oneindige lijst faalde; de geladen rijen blijven staan.
  loadMoreFailed: 'Meer laden is niet gelukt.',
  busy: 'Bezig…',
  cancel: 'Annuleren',
  darkTheme: 'Donker thema',
  skipToContent: 'Naar de inhoud',
  // Spec release-versie: de voet van de schil.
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
  // Spec csv-export: knop en meldingen van ExportCsvButton.
  exportCsv: 'CSV exporteren',
  exportCsvDone: 'CSV-bestand aangemaakt.',
  exportCsvFailed: 'Exporteren is niet gelukt. Probeer het opnieuw.',
  // Spec foutreferentie: de requestId bij een onverwachte serverfout, voor support.
  errorReference: 'Referentie:',
  copyErrorReference: 'Referentie kopiëren',
  errorReferenceCopied: 'Referentie gekopieerd.',
  offline: 'Je bent offline. Wijzigingen worden niet opgeslagen tot de verbinding terug is.',
  backOnline: 'Weer online.',
  // Spec app-thema: de sectie met componenttokens op /design-system.
  componentTokens: 'Componenttokens',
  componentTokensIntro:
    'Vorm en kleur per component; een app overschrijft ze in src/web/styles/theme.css op :root, [data-app-theme].',
  componentTokensTable: 'Lijst van componenttokens',
  tokenColumn: 'Token',
  componentColumn: 'Component',
  defaultColumn: 'Standaard',
  valueColumn: 'Waarde',
  // Spec app-thema (deel C): de themakiezer op /design-system.
  appTheme: 'Thema',
  defaultAppTheme: 'Standaard',
} as const;
