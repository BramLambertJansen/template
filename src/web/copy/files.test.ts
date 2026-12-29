import { expect, test } from 'vitest';
import { appErrorTextsNl } from './errors.nl.ts';
import { appUiTextsNl } from './ui.nl.ts';

// Spec bestandsopslag: the Dutch wordings of the files screen that the spec gives word for word.
test('files: the delete confirmation', () => {
  expect(appUiTextsNl.files.deleteDialog.title).toBe('Bestand verwijderen?');
  expect(appUiTextsNl.files.deleteDialog.description('offerte.pdf')).toBe(
    '"offerte.pdf" wordt definitief verwijderd. Dit kan niet ongedaan worden gemaakt.',
  );
});

test('files/AC-8 and AC-9: the texts of a refused type and a file that is too large', () => {
  expect(appErrorTextsNl.FILE_TYPE_NOT_ALLOWED).toBe('Dit bestandstype is niet toegestaan.');
  expect(appErrorTextsNl.FILE_TOO_LARGE).toBe('Dit bestand is te groot.');
});

test('files: the list and its messages', () => {
  const { files } = appUiTextsNl;

  expect([files.name, files.size, files.uploadedAt]).toEqual(['Naam', 'Grootte', 'Geüpload op']);
  expect([files.download, files.delete]).toEqual(['Downloaden', 'Verwijderen']);
  expect(files.empty).toBe('Je hebt nog geen bestanden.');
  expect(files.uploaded).toBe('Bestand geüpload.');
  expect(files.deleted).toBe('Bestand verwijderd.');
});

test('files: the upload dialog', () => {
  const { upload, uploadDialog } = appUiTextsNl.files;

  expect([upload, uploadDialog.title]).toEqual(['Bestand uploaden', 'Bestand uploaden']);
  expect([uploadDialog.field, uploadDialog.submit]).toEqual(['Bestand', 'Uploaden']);
  expect(uploadDialog.help('PDF', '10 MB')).toBe('Toegestaan: PDF. Maximaal 10 MB.');
});
