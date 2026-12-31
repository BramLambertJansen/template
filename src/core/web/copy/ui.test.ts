import { describe, expect, test } from 'vitest';
import { uiTextSets } from './ui.ts';

const uiTexts = uiTextSets.nl;

// The Dutch wordings that specs ask for word for word. The component tests read the sets, so the wording is checked here.
describe('uiTexts: wordings of the specs', () => {
  test('offline-en-print/AC-3 and AC-4: offline and back online', () => {
    expect(uiTexts.offline).toBe('Je bent offline. Wijzigingen worden niet opgeslagen tot de verbinding terug is.');
    expect(uiTexts.backOnline).toBe('Weer online.');
  });

  test('csv-export/AC-9: the button and the messages of the export', () => {
    expect(uiTexts.exportCsv).toBe('CSV exporteren');
    expect(uiTexts.exportCsvDone).toBe('CSV-bestand aangemaakt.');
    expect(uiTexts.exportCsvFailed).toBe('Exporteren is niet gelukt. Probeer het opnieuw.');
  });

  test('foutreferentie/AC-7 and AC-9: the error reference and its copy button', () => {
    expect(uiTexts.errorReference).toBe('Referentie:');
    expect(uiTexts.copyErrorReference).toBe('Referentie kopiëren');
    expect(uiTexts.errorReferenceCopied).toBe('Referentie gekopieerd.');
    expect(uiTexts.copyFailed).toBe('Kopiëren is niet gelukt. Selecteer en kopieer de tekst zelf.');
  });

  test('stappenformulier/AC-10: the heading of a step and the buttons', () => {
    expect([uiTexts.wizardNext, uiTexts.wizardPrevious, uiTexts.wizardSubmit]).toEqual([
      'Volgende',
      'Vorige',
      'Versturen',
    ]);
    expect(uiTexts.wizardStepHeading(2, 3, 'Adres')).toBe('Stap 2 van 3: Adres');
  });

  test('release-versie/AC-11: version and build', () => {
    expect(uiTexts.buildInfo('0.2.0', 'abcdef1')).toBe('Versie 0.2.0 · build abcdef1');
    expect(uiTexts.buildInfo('0.2.0', undefined)).toBe('Versie 0.2.0');
  });

  test('web-kit-correctheid/AC-8: loading more failed', () => {
    expect(uiTexts.loadMoreFailed).toBe('Meer laden is niet gelukt.');
  });

  test('schillen, kit-and-app-parts and accountbeheer: the shell', () => {
    expect(uiTexts.mainNavigation).toBe('Hoofdnavigatie');
    expect(uiTexts.more).toBe('Meer');
    expect(uiTexts.skipToContent).toBe('Naar de inhoud');
    expect(uiTexts.openMenu).toBe('Menu openen');
    expect(uiTexts.profileMenuLabel('AV')).toBe('Profielmenu AV');
    expect(uiTexts.darkTheme).toBe('Donker thema');
  });

  test('design-system, idle-sign-out and eigen-account: the menu, a dialog and a busy button', () => {
    expect(uiTexts.mainMenu).toBe('Hoofdmenu');
    expect(uiTexts.close).toBe('Sluiten');
    expect(uiTexts.cancel).toBe('Annuleren');
    expect(uiTexts.busy).toBe('Bezig…');
  });

  test('app-thema: the choice of a theme', () => {
    expect(uiTexts.appTheme).toBe('Thema');
    expect(uiTexts.defaultAppTheme).toBe('Standaard');
  });

  test('ui-kit-basics, foutreferentie and account-module: loading, empty and error states', () => {
    expect(uiTexts.loading).toBe('Laden…');
    expect(uiTexts.retry).toBe('Opnieuw proberen');
    expect(uiTexts.empty).toBe('Er is nog niets om te tonen.');
    expect(uiTexts.errorTitle).toBe('Er ging iets mis');
    expect(uiTexts.notFoundTitle).toBe('Pagina niet gevonden');
  });

  test.each([
    [
      'en',
      [
        '1 to 25 of 180',
        'more than 10,000',
        'Pages of Accounts',
        'Page 3',
        'Page 2 of 12',
        'Previous page',
        'Next page',
      ],
    ],
    [
      'nl',
      [
        '1 tot 25 van 180',
        'meer dan 10.000',
        'Pagina’s van Accounts',
        'Pagina 3',
        'Pagina 2 van 12',
        'Vorige pagina',
        'Volgende pagina',
      ],
    ],
  ] as const)('page-buttons/AC-4: the texts of the page buttons (%s)', (language, expected) => {
    const texts = uiTextSets[language];
    // The numbers arrive formatted in the language.
    const count = language === 'en' ? '10,000' : '10.000';

    expect([
      texts.pageRange('1', '25', '180'),
      texts.moreThan(count),
      texts.pagesOf('Accounts'),
      texts.page('3'),
      texts.pageOf('2', '12'),
      texts.previousPage,
      texts.nextPage,
    ]).toStrictEqual(expected);
  });

  test('ui-data-display, ui-collections and datumkiezer-fallback: lists and the calendar', () => {
    expect(uiTexts.noResults).toBe('Geen resultaten.');
    expect(uiTexts.clearFilters).toBe('Filters wissen');
    expect(uiTexts.activeFilters).toBe('Actieve filters');
    expect(uiTexts.openCalendar).toBe('Kalender openen');
  });
});
