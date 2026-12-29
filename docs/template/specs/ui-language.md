---
status: goedgekeurd
namespace: ui-language
---

# UI language sets: English by default, one language per app

## Doel

Every text a user of an app sees comes from a language set, and the template ships two complete, tested sets: English
(the default) and Dutch. An app fixes its language once, at build time, in source; there is no language switcher for
end users and no i18n library (no new dependency). The two sets of a module have equal keys, enforced by the type
checker. Basis: ADR 0116 point 3, plan `docs/english-conversion.md`, section "UI language"; R-CODE-10 ("UI text: English
by default with a language per app; it stays Dutch until the UI language sets are built").

Owner decisions (2026-12-06):

- D1: the language is a typed constant `APP_LANGUAGE` in `src/shared/app.ts`, next to `APP_NAME`, read by the web
  composition root and by the API composition root (mails). No environment variable.
- D2: the Dutch smoke test renders the main screens and the mails with the Dutch set in Vitest, without a second build;
  the e2e suite runs in English only.
- D3: the English set formats dates and numbers with locale `en-GB`; the Dutch set keeps `nl-NL`. Currency (`EUR`) and
  time zone (`Europe/Amsterdam`) do not depend on the language.

Owner decisions (2026-12-28):

- D4: code is always English; the UI language is one choice per app.
- D5: the framework ships both languages for the screens every app gets. An app writes its own screens in its own
  language only: its own texts stand in one language next to the shipped set, outside the key-equality check.
- D6: several languages in one app are not built now, but the design may not block them, nor a third language. So core
  components read their texts at render time from a provider that takes the texts themselves, never from a module
  constant, and an app can hand it a set of its own (point 4).

Core never imports app code (R-LAYER-02), so core does not read `APP_LANGUAGE`: core exports both of its sets and gets
the texts from the composition root, the way `ErrorTextsProvider` gets the error texts today
(`src/core/web/ui/error-texts.tsx:5-15`, `src/web/main.tsx`). App code (`src/web`, `src/shared`, `src/api`) picks its
own set from the constant.

Parts, one PR each, in this order. Parts A, B1, B2, D1 and D2 use the full route. Parts C and D1b use the ultra route because they touch
`src/core/api/auth`. The owner merges every part because `src/core/**` is an owner path.

| Part | Content |
|---|---|
| deel A | `APP_LANGUAGE`, the core sets and `UiLanguageProvider`, language-aware `format`, `<html lang>`, key-equality tests |
| deel B1 | app copy, error texts and validation messages as language sets; the dev role switcher, sample theme labels and the literals outside copy (`list-toolbar.tsx:166`, `:171`, `:190`) into the sets; `pnpm new:resource` writes the texts of the new screen in the language of the app (D5) |
| deel B2 | the design-system catalog in English (point 9), with its tests; independent of B1 |
| deel C | mail texts (core and app) as language sets, `runServer` takes the mail texts and a locale, `lang` in the mail layout |
| deel D1 | the tests of the template no longer pin a language (point 8, AC-10); nothing on a screen changes and `APP_LANGUAGE` stays `'nl'` |
| deel D1b | the API sends no words for a device in the list of sessions (point 11), and the tests in an auth path that pin the Dutch mails follow point 8 |
| deel D2 | the template switches to `APP_LANGUAGE = 'en'`: the Dutch smoke test, the word list per language, the scan on visible text, the `check:language` exceptions for the Dutch set files, replacing the interim directory entries `src/web/copy/` and `src/core/web/copy/` (english-conversion-tools, shadow adjustment 2026-12-16), and the rule texts |

"Deel D" elsewhere in this spec is D1, D1b and D2 together. Until deel D2 merges, the template keeps `APP_LANGUAGE = 'nl'` and core keeps `DEFAULT_UI_LANGUAGE = 'nl'`, so every
screen, test and e2e run stays as it is while deel A to C restructure (P1: expand before the switch), except the design-system page and its tests (deel B2) and the device names in the list of sessions (deel D1b). Deel D2 sets both
to `'en'`.

## Rollen en wie wat ziet

n.v.t. — no role, permission or route changes; every user of an app sees that app's one language.

## Datawijzigingen (met grants)

n.v.t. — no table, migration or grant. Mail texts are built in the API at send time; the outbox stores no text
(`docs/operations/mail-outbox.md`).

## Routes en foutcodes

n.v.t. — no route or error code. The API keeps answering `{ code, requestId }` only (R-SEC-02); the error text comes from
the error-text set of the web app (`src/web/copy/errors.ts`).

## Koppeling

n.v.t. — no external service.

## Kopieer de vorm van

- `src/core/web/ui/error-texts.tsx`: a React context with a default set, filled once by the composition root; the
  same form for `UiLanguageProvider`.
- `src/web/main.tsx`: the composition root that passes the set (`ErrorTextsProvider texts={errorTexts}`).
- `src/shared/app.ts`: the per-app constant that an app replaces (`APP_NAME`, `docs/nieuwe-app.md`).
- `src/web/copy/errors.ts`: `satisfies Record<ErrorCode, string>`, the existing type check on complete keys.

## Hergebruik en UX

No new component and no visual change. Design of the sets:

1. **Language type.** `src/core/shared/language.ts`: `UI_LANGUAGES`, `type UiLanguage = 'en' | 'nl'`
   (the languages core ships) and `DEFAULT_UI_LANGUAGE` (used only where no provider is).
   `src/shared/app.ts`: `export const APP_LANGUAGE: UiLanguage = 'nl'` until deel D, then `'en'`.
2. **One file per language.** Every text module becomes a pair `<name>.en.ts` and `<name>.nl.ts` next to a small
   `<name>.ts` that keeps today's import path. In core that file exports the sets by language (`uiTextSets`,
   `coreErrorTextSets`, `accountTextSets`, each `satisfies Record<UiLanguage, …>`) and, under today's name (`uiTexts`,
   `coreErrorTexts`, `accountTexts`), the set of `DEFAULT_UI_LANGUAGE`:
   - core: `src/core/web/copy/ui.{en,nl}.ts`, `src/core/web/copy/errors.{en,nl}.ts`, `src/core/web/copy/account.{en,nl}.ts`,
     `src/core/api/mail/texts.{en,nl}.ts` (password reset, the four e-mail change mails, the layout line),
     `src/core/shared/account/mail-texts.{en,nl}.ts` (invitation; the app keeps only its own wording, in `src/shared/account.ts`);
   - app: `src/web/copy/ui.{en,nl}.ts` (the texts of the sample screens, `roleLabels`, `fileTypeLabels`, theme labels),
     `src/web/copy/errors.{en,nl}.ts`;
   - core, deel B: `src/core/shared/account/validation-texts.{en,nl}.ts` (the zod messages of `contracts.ts` and
     `schemas.ts` there, point 7);
   - dev only: `src/web/dev/texts.{en,nl}.ts` (the role switcher; not in the production bundle);
   - `src/core/web/copy/design-system.ts` stays one file: English in deel B2 (OV-1).

   `overrideTexts` stays: an app still lays its own words over a shipped set. The texts of an app's own screens stand in
   `src/web/copy/ui.ts`, next to the picked set and in one language (D5).
3. **Equal keys by type.** The English file is the source: `{ … } as const`. The existing type
   `TextsOf<T>` (`src/core/shared/override-texts.ts`) widens every text to `string` and keeps the groups and the
   parameters of a function. The Dutch file ends with `satisfies TextsOf<typeof <english set>>`: a missing key, an extra key
   (also nested, by the excess-property check on the fresh literal), a non-string value or a parameter of another type
   is a type error in `pnpm typecheck`. A Dutch function with fewer parameters is still assignable in TypeScript; AC-2
   catches that at runtime (`fn.length`). No cast (R-CODE-04).
4. **Core reads through the provider.** `UiLanguageProvider` (`src/core/web/ui/ui-language.tsx`) takes `locale`
   (a BCP 47 tag: `en-GB`, `nl-NL`; `UI_LOCALES` in `language.ts` gives the one per shipped language) and `texts` (a
   full set, `UiTexts` = `TextsOf` of the English one), and gives `useUiTexts()`, `useFormat()` and `useUiLocale()`.
   Without a provider they give the set and locale of `DEFAULT_UI_LANGUAGE`. Because it takes texts and a tag and not a
   member of `UiLanguage`, an app can hand it a third language without a change in core, and a later switcher only has
   to change its props (D6). Every core component that imports `uiTexts` (`git grep -l uiTexts -- src/core/web`, about 25
   files) reads `useUiTexts()` instead; the props that let an app replace a word stay, and an absent prop falls back to
   the hook. `ErrorTextsProvider` and `createAccountWeb({ texts })` stay; the app passes the sets of its language.
   `toLocaleLowerCase('nl')` in `combobox.tsx` uses `useUiLocale()`. Code outside React that reads a core text gets it as
   an argument: `themeOptions(themes, texts)` in `src/core/web/lib/theme.ts`, with `uiTexts` as the default of `texts`.
5. **Format.** `src/core/web/lib/format.ts` gets `createFormat(locale)` with the same functions as today's `format`,
   `EUR` and `Europe/Amsterdam` fixed; `useFormat()` returns the one for the provider's locale, the same object as long as
   the locale stays. `format` stays exported for the default locale, for code outside React. The production files that
   import `format` (`relative-time.tsx`, `files-page.tsx`, `upload-dialog.tsx`, `account-row.tsx`, `idle-sign-out.tsx`,
   `sessions-section.tsx`, `display-basics-examples.tsx`) move to the hook in deel A; a use in a module constant
   (the columns of `files-page.tsx`, the help text of `upload-dialog.tsx`) moves into the component. The generator
   template `scripts/kit/templates/page.tsx.tmpl` follows in deel B1, with its columns inside the component.
6. **App picks by constant.** `src/web/copy/ui.ts` exports `copy = sets[APP_LANGUAGE]` (and so on for every app
   module, deel B); already in deel A `src/web/copy/ui.ts` and `src/web/copy/errors.ts` lay the app's words over
   `accountTextSets[APP_LANGUAGE]` and `coreErrorTextSets[APP_LANGUAGE]`, and `src/web/main.tsx` wraps the tree in
   `UiLanguageProvider` with `UI_LOCALES[APP_LANGUAGE]` and `uiTextSets[APP_LANGUAGE]`. The provider sets
   `document.documentElement.lang` to its locale before paint and again when the locale changes; `src/web/index.html`
   gets `lang="en"` in deel D. Before deel B an app that picks `'en'` still sees the app's own screens in Dutch.
   `src/api/domain/mail-language.ts` selects the mail sets of `APP_LANGUAGE` and `UI_LOCALES[APP_LANGUAGE]`.
   `src/api/server.ts` imports this configuration and passes it to `runServer`. The recovery commands select the same
   sets and locale in `scripts/db/recovery-steps.mjs`. The mail layout writes `<html lang>` from the locale and uses
   `DEFAULT_UI_LANGUAGE` when the caller omits it. Core takes full text sets and a BCP 47 tag (D6).
7. **Validation messages** are shared by API and web; the API never sends them out (it answers `VALIDATION`). The sets
   stand in core, next to the schemas that use them (core may not import app code, R-LAYER-02); core makes the schemas
   from texts it is given (`createAccountContracts` and a factory for `schemas.ts`), and the app calls it once with the
   set of `APP_LANGUAGE`. The second argument of `createAccountContracts` is optional and the exported schemas and contracts
   stay, made from the set of `DEFAULT_UI_LANGUAGE`, so an app from before deel B1 needs no change. The contracts carry
   the texts, and an account screen makes its form schemas from them in its own chunk: `schemas.ts` stays out of the entry
   (`test/ui/bundle.test.ts`). A check without its own message (for example `.max(MAX_EMAIL_LENGTH)` at
   `src/core/shared/account/contracts.ts`) gets an explicit message from the validation set, so a Dutch app never shows
   zod's English default.
8. **Tests do not pin a language.** A test of the template that checks visible text takes it from the set of
   `APP_LANGUAGE` (or selects by role or structure); no literal UI text in either language, in e2e and in unit tests of
   the template (lesson #983), so an app that picks `'nl'` keeps a green `ui:check`.
   Where the text comes from decides which set a test reads: a text of the app through `copy`, `errorTexts` or
   `accountContracts.validationTexts`; a core component under the provider through `uiTextSets[APP_LANGUAGE]`; a core
   component without a provider through `uiTexts`, the default of core. In an app with `'nl'` those last two differ, so the
   tests stay green in three states: core and app both Dutch, both English, and core English with the app Dutch. A test
   whose subject is the text or the format itself names its set or locale (`coreErrorTextSets.nl`, `createFormat('nl-NL')`)
   and keeps its literals. A wording that a spec quotes stays pinned that way, in a copy test next to its set.
9. **Design-system catalog** (`src/web/features/design-system/`, about 206 attribute literals and 60 text lines): a
   developer page, not app UI; it becomes English in deel B2 and is not part of a language set (OV-1).
   Older specs quote Dutch texts of this page, some as "literal texts" (among others `csv-export`, `design-system`,
   `designsystem-toolbox`, `kit-and-app-parts`, `relatieve-tijd`, `semantische-tokens`, `stappenformulier`, `text-link`,
   `typografie-en-layout`, `ui-collections`, `ui-data-display`, `ui-weergave-basis`). For a text of this page, and for the file names and
   the headers of its example downloads, the English one on the page and in its tests replaces the quoted Dutch one; what those specs ask of the behaviour stays.
10. **Not translated by this spec:** Better Auth error messages and server log text (not shown to a user, R-SEC-02),
   the stop messages of `src/core/api/env.ts` (operator text), internal messages such as `ongeldige cursor`
   (`src/core/shared/cursor.ts:51`): they are script or log output and follow phase 6.
11. **The API sends no words of a language.** What a screen shows from an API answer is data (a name, a time, a code) or `null`, and the web adds the
   words from its set. The one place that broke this is `device` of `GET /api/me/sessions` ("Firefox op Windows", "Onbekend apparaat"): it becomes
   `Firefox, Windows` or `null`, and the web shows `unknownDevice`. The criteria are eigen-account/AC-41 to AC-49 in spec
   [eigen-account](eigen-account.md).

English words (word list for the English set, deel D): labels are imperative verbs (`Cancel`, `Save`, `Delete`, `Send`,
`Close`, `Edit`, `Confirm`), `Sign in`/`Sign out` (not `Log in`, `Login`), `Email address` as a label and `email` in a
sentence (not `E-mail`, `Username`), `Password`, `Two-step verification`; sentence case for every label and heading.

## Acceptatiecriteria

- **ui-language/AC-1** — `src/shared/app.ts` exports `APP_LANGUAGE` typed `UiLanguage`, and its value is a member of
  `UI_LANGUAGES` (`'en'`, `'nl'`); the test does not pin which one, so an app may pick either. Toets:
  `src/shared/app.test.ts`
- **ui-language/AC-2** — For every pair of language files of "Hergebruik en UX" point 2 that exists (each deel adds its
  own) the Dutch set has exactly the key tree of the English set, every leaf is a non-empty string or a function with the same
  number of parameters, and calling it with sample values gives a non-empty string; a fixture with a missing key and one
  with an extra key make the comparison fail. The tests are outside `src`, because no layer may import all the sets. Toets:
  `test/ui/language-sets.test.ts` (core), `test/starter/app-language-sets.test.ts` (the template's app files; it stays in the
  template, because an app may reword or drop those texts)
- **ui-language/AC-3** — A core component without a provider shows the text of the set of `DEFAULT_UI_LANGUAGE`; inside
  `UiLanguageProvider` with the English set it shows the English text, with the Dutch set the Dutch one, and with a set
  of its own (a third language) that text; a prop that replaces the word still wins (tested on the dialog close label and
  the copy button, compared with the sets, not with literals). Toets: `src/core/web/ui/ui-language.test.tsx`
- **ui-language/AC-12** — When the provider gets another set and locale, the same mounted component shows the new text,
  and a component that formats (`RelativeTime`) and the search in `Combobox` follow the new locale. Toets:
  `src/core/web/ui/ui-language.test.tsx`
- **ui-language/AC-13** — `UiLanguageProvider` sets `document.documentElement.lang` to its locale, and to the new one
  when it changes. Toets: `src/core/web/ui/ui-language.test.tsx`
- **ui-language/AC-14** — No production file in `src/core/web` except `copy/ui.ts`, `ui/ui-language.tsx`, `lib/theme.ts`
  and the shell contract suite `ui/testing.tsx` imports `uiTexts`. Toets: `test/ui/language-sets.test.ts`
- **ui-language/AC-4** — `createFormat('en-GB')` gives `6 December 2026` for `2026-12-06T10:00:00Z` and `€1,234.50` for
  123450 cents; `createFormat('nl-NL')` gives `6 december 2026` and `€ 1.234,50`; both show 11:00 for that instant (time zone
  `Europe/Amsterdam`); relative time one day back is `yesterday` and `gisteren`. The space after `€` in `nl-NL` is U+00A0
  and the test compares it as such. Toets: `src/core/web/lib/format.test.ts`
- **ui-language/AC-5** — `runServer`, given the mail texts and locale of a language, sends every core mail (password reset, the four e-mail change mails)
  and the app invitation with subject and body from the set of that language, and the mail HTML has `<html lang>` of that
  language; no Dutch set text appears in an English mail and the other way round. Toets:
  `src/core/api/mail/mail-language.test.ts`, `src/api/domain/mail-language.test.ts`
- **ui-language/AC-6** — The login schema made with the English validation set rejects an empty e-mail with the message of
  that set, made with the Dutch set with the Dutch one, and made with a set of its own with that text; the password-repeat
  refine gives the message of the same set. Toets: `src/core/shared/account/validation-language.test.ts`
- **ui-language/AC-7** — Dutch smoke test: with `APP_LANGUAGE` mocked to `'nl'` by a hoisted `vi.mock` of
  `src/shared/app.ts` in the test file (so `copy` and the zod schemas load Dutch) and the screens wrapped in
  `UiLanguageProvider` with the Dutch set (as `main.tsx` does, which tests do not render), the login screen, the accounts list,
  the own-account page and a form with a field error render texts of the Dutch sets, and none of their English texts that
  differ from the Dutch one. The test stays in the template: an app has one language and may reword the sets. Toets:
  `src/web/ui-language-nl.test.tsx`
- **ui-language/AC-8** — The English word-list test reports a label from the avoid list of "Hergebruik en UX" (for
  example `Login`, `E-mail`) in any English set, and passes on the template's sets; the Dutch word-list test keeps its
  rules and runs on the Dutch sets only. Toets: `src/web/copy/word-list-en.test.ts`; the API mail texts, which web may not
  import, in `test/starter/app-language-sets.test.ts`
- **ui-language/AC-9** — Outside the language files, the design-system catalog and test files, no production file in
  `src/core/web` or `src/web` has a JSX text node or an `aria-label`, `placeholder`, `title` or `alt` value that is a
  string literal or a template literal with a letter in its fixed part, except the names on an allow-list in the test
  (brand names, `APP_NAME`); `src/core/web/ui/list-toolbar.tsx:166`, `:171` and `:190`,
  `src/web/dev/role-switcher.tsx:63-89` and `src/web/styles/themes.ts:7-8` were the hits before deel B1. Toets:
  `test/ui/visible-text.test.ts`
- **ui-language/AC-10** — No file under `e2e/` and no test file outside `src/core/web/copy/` and `src/web/copy/` holds a
  string literal equal to a text of the English or the Dutch set (texts of at least two words, so a shared name does not
  count): template tests take visible text from the set of `APP_LANGUAGE` or select by role or structure. Two exceptions: a
  text that the design-system catalog itself writes out (it is English in every app, point 9) in a test of that page, and
  the test files whose subject is one named set or locale, on a list in the test with the reason per file. The scan
  stays in the template, because an app may write its own texts out in its own tests. It reads string literals; a text in
  a regular expression, in JSX or built by a text function is for the review. Toets:
  `test/starter/test-language.test.ts`
- **ui-language/AC-11** — `check:language` skips the Dutch set files (the `*.nl.ts` of point 2, listed by path in
  `EXCEPTIONS`, `scripts/kit/check-language.mjs:26`) and counts the English ones. Toets:
  `test/scripts/check-language.test.ts`

## Randgevallen

| Situatie | Gedrag | Foutcode |
|---|---|---|
| A Dutch key is missing or extra | `pnpm typecheck` red (point 3); AC-2 red | — |
| An app removes or rewords texts of a set | allowed: tests check structure and compare with the sets, never a template literal (lesson #983) | — |
| A core component is rendered without a provider (unit test, an app from before this spec) | the set of `DEFAULT_UI_LANGUAGE`: Dutch until deel D, then English | — |
| An app picks `APP_LANGUAGE = 'nl'` | the template's unit and e2e tests stay green: they read the set of `APP_LANGUAGE` (point 8, AC-1, AC-10) | — |
| A user's browser is set to another language | ignored: the app has one language | — |
| An app wants a third language | the framework ships no set for it; the app gives the provider, `ErrorTextsProvider` and `createAccountWeb` a full set of its own, without a change in core (D6) | — |
| An app offers several languages | not built; what is there does not block it: core reads the texts at render time, and only the app's own module constants would have to become a hook (D6) | — |
| A server error code has no text in the set | the general text, as today (`useErrorText`) | `INTERNAL_ERROR` |

## Raakt ook

- Rule text, in deel D2, when the screens turn English (no R-id changes): R-WEB-05 (`docs/framework.md:105` and `.claude/rules/web.md:22`) becomes "all visible
  text in the language sets, following the word list of its language"; R-CODE-10 names the Dutch set files as the fixed
  exception; the word-list bullet of `.claude/rules/web.md:33`; `docs/gouden-pad.md:33`, `:220`, `:279`, `:291`;
  `docs/nieuwe-app.md` (choose `APP_LANGUAGE`).
- Tests that pin Dutch texts move in deel D1 with the reason in the PR (R-TEST-02): about 915 text selectors in 40 e2e
  specs and about 954 in 110 unit test files (heaviest `src/core/web/ui/wizard.test.tsx`,
  `src/web/account-deel2.test.tsx`, `e2e/accounts.spec.ts`); `src/web/copy/eigen-account.test.ts` and
  `src/web/copy/errors.test.ts` pin spec texts and get an English and a Dutch variant.
- Specs that quote UI text (the heading "Tekst letterlijk" in `beheeroverzichten`, and prose quotes of UI sentences in other
  specs): their texts become the Dutch set; the English text is added in the same PR as the set
  (deel B), the spec line names both.
- The generator `pnpm new:resource`: `scripts/kit/new-resource.mjs:130`, `:256`, `:493`, `:527` reads and writes keys in
  `src/web/copy/ui.ts` (regex on `^  <naam>: `) and `scripts/kit/templates/page.tsx.tmpl:6` imports `copy`; in deel B
  it writes the key to `src/web/copy/ui.ts` in the language of `APP_LANGUAGE` (D5), with its fixtures under
  `test/scripts/` and the required check `check:new-resource`.
- Deel A changes no test of a visible text: core's default stays Dutch until deel D. Two tests name the text files by
  path and follow the split, just as strict (R-TEST-02): `test/rails/new-resource-kit-texts.test.ts` copies the language
  files too, and `test/scripts/helpers/e2e-app-content.ts` counts the `.en` and `.nl` files of `account` and `errors` as
  texts an app can override.
- Deel D1 also moves the tests that read `uiTexts` through the app to `uiTextSets[APP_LANGUAGE]` (ten files in `e2e/`), so that an app with `'nl'` stays green.
- The catalog files that import `uiTexts` (`component-tokens-examples.tsx`, `theme-picker.tsx`,
  `ui-basics-examples.tsx`) move to `useUiTexts()` in deel A; `theme-picker.tsx` passes the texts to `themeOptions`.
- `relatieve-tijd` and `docs/ui-relative-time.md` name one fixed `nl-NL`; deel A makes that "the locale of the provider".
- The shell contract suite that apps run, `src/core/web/ui/testing.tsx`, renders without a provider and compares with
  `uiTexts`, the same default set; that stays right in every language.
- `pnpm check:catalogus` (the catalog stays reachable) and the bundle budget (`src/web/bundle-budget.ts`): `sets[APP_LANGUAGE]`
  is an indexed lookup, so both sets always ship. Deel A: 3,0 kB more, `entry` from 175 to 178; deel B1 measures its own growth.
- `check:language` baseline: goes down in deel B to D.
- Plan `docs/english-conversion.md`, section "UI language".

## Buiten scope

- A language switcher, browser-language detection, shipping a third language, right-to-left text.
- An i18n library or ICU message format; plural rules beyond what the text functions already do.
- Translating Better Auth messages, logs, env stop messages and script output (phase 6).
- The API contract field names (`naam`, `rol`, …): section "API contracts" of the plan.

## Testplan

- Deel A to C keep Dutch in the template and as core's default: the e2e suite and the unit tests stay green unchanged,
  proof that the restructure changes no text, except the tests of the catalog, which follow its English text in deel B2; AC-1 to AC-4 and AC-12 to AC-14 come with deel A, AC-6 with deel B1, AC-5 with deel C.
- Deel D1: move the selectors to the set of `APP_LANGUAGE` or to role and structure (point 8) and add AC-10; the unit
  tests are run in the three states of point 8 (a step in the PR), the e2e suite is green in Dutch.
- Deel D1b, an ultra PR of its own before deel D2: the criteria of point 11, and the tests in an auth path that pin the Dutch mails.
  `src/core/api/auth/options-reset.test.ts` names the Dutch set (`mailLanguage`) and keeps its literals. `test/auth/eenmalig.int.test.ts` and
  the shared steps in `test/api/end-open-access-harness.ts` take the two subjects from `mailTexts`, the default that the test app sends with;
  `src/core/api/mail/texts.test.ts` pins their wording. The harness is no test file, so the scan of AC-10 does not see it. In the list of
  AC-10 `options-reset.test.ts` gets its lasting reason, and `eenmalig.int.test.ts`, `user-agent.test.ts` and
  `test/api/eigen-account-deel2.int.test.ts` leave it: the scan then proves that they hold no whole text of a set. The last one also compares the mail
  for a taken address with `mailTexts.addressTaken.intro` instead of a Dutch fragment, which the scan cannot see. No assertion gets weaker.
- Deel D2: switch to `'en'` and add AC-7 to AC-9 and AC-11; `pnpm ui:check` (e2e with axe) green in English, and once in the runner with `APP_LANGUAGE = 'nl'` as proof
  that the template tests do not pin a language (a step in the PR, not an AC).
- `pnpm typecheck` proves point 3; `pnpm gate:fast` and `pnpm gate:slow` per part; evidence `pnpm pr:verify <nr>`.

## Open vragen

- **OV-1** — Design-system catalog. Taken: English only, outside the language sets (a developer page; two sets
  would double about 270 literals that no end user reads).
- **OV-2** — Third language later. Answered by D6: not shipped, not blocked.
- **OV-3** — Order against phase 6 (strings and tests). Taken: deel D before the phase 6 PRs of `src/web` and
  `e2e`, so test names and selectors move once.
