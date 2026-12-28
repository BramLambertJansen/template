---
soort: toegevoegd
---

- UI language sets, part B1 (spec `ui-language`): validation messages
  (`src/core/shared/account/validation-texts.{en,nl}.ts`), the template's screen and error texts
  (`src/web/copy/ui.{en,nl}.ts`, `errors.{en,nl}.ts`), the dev role switcher (`src/web/dev/texts.{en,nl}.ts`) and the
  sample theme labels follow `APP_LANGUAGE`. The chips of `ListToolbar` take their texts from the language provider
  (`UiTexts` has `activeFilters` and `removeFilter`). `pnpm new:resource` writes the texts of the new screen in the
  language of `APP_LANGUAGE` (Dutch without that constant), and its page formats with `useFormat()`. With `'nl'` the
  screens read as before; the invitation form now says in Dutch that an email address is too long.

### Bij een update

- Nothing has to happen: an app that does nothing keeps its Dutch texts. `src/web` and `src/shared` of an app are not
  replaced by an update.
- The two sets of validation messages are part of the first load of every app (below 1 kB in the template). An app close to
  the `entry` budget in `src/web/bundle-budget.ts` may have to raise it.
- Do not set `APP_LANGUAGE = 'en'` in a finished app yet: the browser tests of the kit still look for Dutch words until
  the last part (D).
- For validation messages in the language of the app, in `src/shared/account.ts` pass
  `validationTextSets[APP_LANGUAGE]` as the second argument of `createAccountContracts`, with `validationTextSets` from
  `#core/shared/account/validation-texts.ts` and `APP_LANGUAGE` from `./app.ts`.
- With `APP_LANGUAGE = 'en'`, write the other texts in `src/web` in English yourself: the language files of the template
  and the split of `ui.ts`, `errors.ts`, `themes.ts` and the role switcher come only with a new app.
- A set of your own that you give `UiLanguageProvider` needs the keys `activeFilters` and `removeFilter`.
