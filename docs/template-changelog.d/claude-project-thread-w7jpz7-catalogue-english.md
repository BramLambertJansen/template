---
soort: gewijzigd
---

- UI language sets, part B2 (spec `ui-language`, point 9): the design-system catalogue on `/design-system` is in
  English, in every app and whatever `APP_LANGUAGE` says. It is a developer page without a language set
  (`src/web/features/design-system/`, `src/core/web/copy/design-system.ts`, `src/web/ui/type-sample.tsx`). Texts that
  come from the core language sets keep following the app language.

### Bij een update

- A seed or own test that opens `/design-system` and looks for a Dutch catalogue text must look for the English one, for
  example `e2e/login-user-switch.spec.ts`: the region "Detail bekijken en bewerken" is "View and edit details", the
  button "Contactgegevens bewerken" is "Edit contact details" and the field "Naam" there is "Name".
- The same holds for the seed test `src/web/session-expiry-unsaved.test.tsx`: "Contactgegevens bewerken" is
  "Edit contact details", "Contactgegevens opslaan" is "Save contact details" and "Pagina verlaten?" is "Leave page?".
  Its "Annuleren" comes from the core texts and stays.
- The example downloads are called `example-data.csv` (header `Name;Role`) and `example-data.json`.
- The explanations on the page name the buttons of the core with their English words ("Cancel", "Try again"). In an app
  with `APP_LANGUAGE = 'nl'` those buttons themselves stay Dutch.
- Words an app lays over `designSystemTexts` with `overrideTexts` in `src/web/copy/ui.ts` keep working, the keys are the
  same. Keep them to have your own words there, or remove them to get the English ones.
- The example texts that an app adds in `src/web/features/app-examples/examples.tsx` stay as they are.
