---
soort: gewijzigd
---

- UI language sets, part D2 (spec `ui-language`): the default of core (`DEFAULT_UI_LANGUAGE`,
  `src/core/shared/language.ts`) and the template (`APP_LANGUAGE`, `src/shared/app.ts`) are English now. Dutch stays as
  the second set: an app picks it with `APP_LANGUAGE = 'nl'`. A new app gets `<html lang="en">`; on a running screen the
  language provider sets `lang` to the locale of the app.

### Bij een update

- Do this in the update PR if your app is Dutch. An app is only Dutch where it passes its sets to core; everywhere else
  core now shows English, also where an earlier note said that nothing had to happen or that leaving something out keeps
  the Dutch defaults. Check each of these:
  - `export const APP_LANGUAGE: UiLanguage = 'nl'` in `src/shared/app.ts` (the step of 0.9.0).
  - `src/web/main.tsx` wraps the tree in
    `<UiLanguageProvider locale={UI_LOCALES[APP_LANGUAGE]} texts={uiTextSets[APP_LANGUAGE]}>`. Without it the fixed
    texts of the components are English and dates and amounts are written the English way.
  - `src/web/copy/ui.ts` lays your words over `accountTextSets[APP_LANGUAGE]`, and `src/web/copy/errors.ts` over
    `coreErrorTextSets[APP_LANGUAGE]`, not over the imported `accountTexts` and `coreErrorTexts`.
  - `src/shared/account.ts` passes `validationTextSets[APP_LANGUAGE]` as the second argument of
    `createAccountContracts`. Without it the form messages are English.
  - `src/api/server.ts` passes `mailLanguage` to `runServer`, with the texts, invitation texts and locale of
    `APP_LANGUAGE` (the steps of the mail part in this release). Without it password resets, address changes and
    invitations are sent in English.
  - Code of your own that imports `format`, `uiTexts`, `accountTexts`, `coreErrorTexts`, `validationTexts` or
    `mailTexts` from core gets the English one. In a component use `useFormat()` and `useUiTexts()`; elsewhere take the
    set of `APP_LANGUAGE`. Every screen that `pnpm new:resource` made up to
    and including 0.9.0 imports `format`, as does a files screen from before 0.9.0. Find them with
    `git grep -n -F -e 'import { format' -- src/web`.
  - A test of your own that renders a core component without the provider and looks for a Dutch text: wrap it in the
    provider, or take the text from the set that it renders.
- An app without `APP_LANGUAGE`, made before 0.9.0, needs the steps above before the update reaches `main`.
- `<html lang>` in your own `src/web/index.html` is not changed by an update; the provider sets it on a running screen.
- The advice to wait with `'en'` in a finished app is over. With `APP_LANGUAGE = 'en'`, write the texts in `src/web`
  that are your own in English; the language files of the template come only with a new app, and so do the English
  word list `src/web/copy/word-list-en.test.ts` and its helper.
