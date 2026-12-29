import { describe, expect, test, vi } from 'vitest';
import { differences } from '../ui/language-differences.ts';

// Spec ui-language, point 6: the app files of the template pick their sets by APP_LANGUAGE. Only the template has this
// test: an app may write its own words in ui.ts, errors.ts, themes.ts and account.ts.
vi.mock('#core/web/copy/override.ts', () => ({ overrideTexts: (texts: unknown) => texts }));

describe('ui-language/AC-2: the Dutch app set has exactly the key tree of the English one', () => {
  test('screen texts and error texts', async () => {
    const [english, dutch] = [await enSets(), await nlSets()];

    expect(differences(english, dutch, 'app')).toStrictEqual([]);
    expect(Object.keys(english.ui).length).toBeGreaterThan(5);
    expect(Object.keys(english.errors).length).toBeGreaterThan(0);
  });

  test('dev texts', async () => {
    const { devTextsEn } = await import('#web/dev/texts.en.ts');
    const { devTextsNl } = await import('#web/dev/texts.nl.ts');

    expect(differences(devTextsEn, devTextsNl, 'dev')).toStrictEqual([]);
    expect(Object.keys(devTextsEn).length).toBeGreaterThan(0);
  });
});

describe('ui-language/AC-8: the English mail texts', () => {
  test('follow the English word list', async () => {
    const { mailTextSets } = await import('#core/api/mail/texts.ts');
    const { englishViolations, texts } = await import('#web/copy/word-list.test-helper.ts');
    const mails = texts(mailTextSets.en, 'mailTexts');

    expect(mails.length).toBeGreaterThan(5);
    expect(englishViolations(mails)).toStrictEqual([]);
  });
});

describe.each(['en', 'nl'] as const)('ui-language: the app with APP_LANGUAGE %s', (language) => {
  const load = async () => {
    vi.resetModules();
    vi.doMock('#shared/app.ts', () => ({ APP_NAME: 'App-template', APP_LANGUAGE: language }));
    const sets = language === 'en' ? await enSets() : await nlSets();
    return { sets, ui: await import('#web/copy/ui.ts') };
  };

  test('takes its screen texts and labels from that set', async () => {
    const { sets, ui } = await load();
    const { roleLabels, fileTypeLabels, themeLabels, nav, menu, home, dashboard, files } = sets.ui;

    expect(ui.copy).toMatchObject({ nav, menu, home, dashboard });
    expect(ui.copy.files.title).toBe(files.title);
    expect(ui.copy.files.uploadDialog.required).toBe(files.uploadDialog.required);
    expect(ui.roleLabels).toStrictEqual(roleLabels);
    expect(ui.fileTypeLabels).toStrictEqual(fileTypeLabels);
    expect(ui.themeLabels).toStrictEqual(themeLabels);
    const { themes } = await import('#web/styles/themes.ts');
    expect(themes).toStrictEqual({ strak: { label: themeLabels.strak }, zacht: { label: themeLabels.zacht } });
  });

  test('takes its error texts and validation messages from that set', async () => {
    const { sets } = await load();
    const { errorTexts } = await import('#web/copy/errors.ts');
    const { accountContracts } = await import('#shared/account.ts');
    const { validationTextSets } = await import('#core/shared/account/validation-texts.ts');

    expect(errorTexts).toMatchObject(sets.errors);
    expect(accountContracts.validationTexts).toBe(validationTextSets[language]);
  });
});

async function enSets() {
  const { appUiTextsEn } = await import('#web/copy/ui.en.ts');
  const { appErrorTextsEn } = await import('#web/copy/errors.en.ts');
  return { ui: appUiTextsEn, errors: appErrorTextsEn };
}

async function nlSets() {
  const { appUiTextsNl } = await import('#web/copy/ui.nl.ts');
  const { appErrorTextsNl } = await import('#web/copy/errors.nl.ts');
  return { ui: appUiTextsNl, errors: appErrorTextsNl };
}
