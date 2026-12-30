import { createContext, useContext, useLayoutEffect, useMemo, type ReactNode } from 'react';
import { DEFAULT_UI_LANGUAGE, UI_LOCALES } from '../../shared/language.ts';
import { uiTexts, type UiTexts } from '../copy/ui.ts';
import { createFormat, type Format } from '../lib/format.ts';

// The app passes the set and locale of its language once in main.tsx (spec ui-language); core components read them
// here, at render time. The provider takes texts and a BCP 47 tag, not one of the shipped languages, so an app can hand
// it a language of its own.
interface Language {
  readonly locale: string;
  readonly texts: UiTexts;
}

const LanguageContext = createContext<Language>({ locale: UI_LOCALES[DEFAULT_UI_LANGUAGE], texts: uiTexts });

export interface UiLanguageProviderProps extends Language {
  readonly children: ReactNode;
}

/** @purpose Sets the language and fixed texts that the whole app uses. Also: locale, translation, i18n, dutch, english. */
export function UiLanguageProvider({ locale, texts, children }: UiLanguageProviderProps) {
  // Before paint, so a screen reader never gets the text under the other language.
  useLayoutEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  const language = useMemo(() => ({ locale, texts }), [locale, texts]);
  return <LanguageContext.Provider value={language}>{children}</LanguageContext.Provider>;
}

export function useUiTexts(): UiTexts {
  return useContext(LanguageContext).texts;
}

export function useUiLocale(): string {
  return useContext(LanguageContext).locale;
}

// The same object as long as the locale stays.
export function useFormat(): Format {
  return createFormat(useUiLocale());
}
