import type { UiLanguage } from '../core/shared/language.ts';

// Name of the app in mails and titles; an app replaces it (docs/nieuwe-app.md).
export const APP_NAME = 'App-template';

// The one UI language of the app, fixed at build time (spec ui-language); no environment variable and no switcher.
export const APP_LANGUAGE: UiLanguage = 'nl';
