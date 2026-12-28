// The languages core ships a text set for (spec ui-language). An app can hand the web provider a set and locale of its
// own for another one, so nothing in core is limited to these.
export const UI_LANGUAGES = ['en', 'nl'] as const;

export type UiLanguage = (typeof UI_LANGUAGES)[number];

// Only where no provider and no app choice is: a component outside UiLanguageProvider, code outside React.
export const DEFAULT_UI_LANGUAGE: UiLanguage = 'nl';

// The BCP 47 tag of each shipped language, for Intl and `<html lang>`.
export const UI_LOCALES: Readonly<Record<UiLanguage, string>> = { en: 'en-GB', nl: 'nl-NL' };
