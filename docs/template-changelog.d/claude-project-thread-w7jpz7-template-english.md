---
soort: gewijzigd
---

- UI language sets, part D1 (spec `ui-language`, point 8): the unit, integration and browser tests of the template
  take visible text from the language sets instead of writing Dutch out, so they stay green with English or Dutch.
  Tests whose subject is one text or format name their set or locale. Nothing changes on a screen or in production code.

### Bij een update

- Nothing has to happen. An update replaces the tests of the kit; the tests of the screens of an app are the app's own.
- The advice of deel B stays until deel D2: do not set `APP_LANGUAGE = 'en'` in a finished app yet. The browser tests of
  the kit no longer look for Dutch words, but deel D2 is the first to run them in English.
