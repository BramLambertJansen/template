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
  });

  test('stappenformulier/AC-10: the heading of a step', () => {
    expect(uiTexts.wizardStepHeading(2, 3, 'Adres')).toBe('Stap 2 van 3: Adres');
  });

  test('release-versie/AC-11: version and build', () => {
    expect(uiTexts.buildInfo('0.2.0', 'abcdef1')).toBe('Versie 0.2.0 · build abcdef1');
    expect(uiTexts.buildInfo('0.2.0', undefined)).toBe('Versie 0.2.0');
  });

  test('web-kit-correctheid/AC-8: loading more failed', () => {
    expect(uiTexts.loadMoreFailed).toBe('Meer laden is niet gelukt.');
  });
});
