---
soort: toegevoegd
---

- UI language sets, part A (spec `ui-language`): core ships an English and a Dutch set of its screen texts
  (`src/core/web/copy/{ui,errors,account}.{en,nl}.ts`), `UiLanguageProvider` with `useUiTexts`, `useFormat` and
  `useUiLocale` (`src/core/web/ui/ui-language.tsx`), `createFormat(locale)` (`src/core/web/lib/format.ts`) and
  `APP_LANGUAGE` (`src/shared/app.ts`). Core's default and the template stay Dutch.
- `WizardStepControls` has `previousLabel`, and `themeOptions` takes the texts as a second argument.

### Bij een update

- To pick a language: add `export const APP_LANGUAGE: UiLanguage = 'nl'` (or `'en'`) to `src/shared/app.ts` (type from
  `src/core/shared/language.ts`); in `src/web/copy/ui.ts` lay your words over `accountTextSets[APP_LANGUAGE]` instead
  of the imported `accountTexts`, and in `src/web/copy/errors.ts` over `coreErrorTextSets[APP_LANGUAGE]` instead of the
  imported `coreErrorTexts`; in `src/web/main.tsx` wrap the tree in
  `<UiLanguageProvider locale={UI_LOCALES[APP_LANGUAGE]} texts={uiTextSets[APP_LANGUAGE]}>`. Without these steps the app
  keeps the default set, Dutch for now. The screens of the app itself are not translated by this.
- Do not pick `'en'` for a finished app yet: the kit texts turn English, but validation messages, mails and the screens
  of the app stay Dutch until parts B and C.
- The entry bundle grows by about 3 kB, because both sets ship. `src/web/bundle-budget.ts` belongs to the app: if
  `test/ui/bundle-budget.test.ts` turns red on `entry`, raise the number there (the template: 175 to 178).
