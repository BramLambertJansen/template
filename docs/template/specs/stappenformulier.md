---
status: approved
namespace: stappenformulier
template: mini
scope: functionele-ui
---

# Step form (Wizard)

## Goal

A kit component `Wizard` for multi-step input: progress, validation per step via the existing `<Form>`/zod pattern,
back without data loss and one submit action on the last step, so that no new app has to build this itself.

## Roles and who sees what

No new roles or rights. The component knows no accounts. The catalog example is on the existing
admin route `/design-system` (tab "Patronen"), behind the existing guard, with fictional local data.

## Routes and error codes

| Method | Path | Permission | Error codes |
|---|---|---|---|

n/a — no route, API, permission or error code. Errors of the submit action go through the existing `Form`
(`useErrorText`, `fieldForCode`); the example sends nothing to the server.

## Copy the shape of

- `src/core/web/ui/form.tsx` — `Form`, `FormField` and `useZodForm`: one form per step with its own schema;
  reuse the submit button with `uiTexts.busy`, the form message and `fieldForCode` unchanged.
- `src/core/web/ui/form-error-summary.tsx` — error summary per step via the existing `errorSummary` prop of `Form`.
- `src/core/web/ui/tabs.tsx` — ids per instance (`useId`), assert on empty/duplicate ids, no focus theft on first render.
- `src/core/web/account/login/login-page.tsx` — only as inspiration: steps within one route, values in memory;
  this file does not change.
- `src/web/features/design-system/editable-details-example.tsx` — catalog example with `UnsavedChangesGuard`,
  `NavLink` to leave the page and local storage.
- `src/web/features/design-system/editable-details-example.test.tsx` — example test within a memory router.

## Acceptance criteria

Component contract (`src/core/web/ui/wizard.tsx`):

- **stappenformulier/AC-1** — Given `Wizard` with steps `{ id, title, form, content, errorSummary?, fieldForCode? }`,
  `label` and `onSubmit`, when it renders for the first time, then it shows step 1 with the heading
  "Stap 1 van 3: Gegevens" (format `Stap <n> van <totaal>: <titel>`), a named ordered list (`<ol>` with
  `aria-label` = `label`) with all step titles, `aria-current="step"` exclusively on the active item, and it keeps the
  focus where it was (the heading gets no focus on the first render). Test: `src/core/web/ui/wizard.test.tsx`
- **stappenformulier/AC-2** — Given a step that is not the last, when the user activates "Volgende" (click or
  Enter in a text field) with invalid input, then the same step stays active, the field errors from the
  zod schema of that step appear and the `FormErrorSummary` with the given title gets the focus; without `errorSummary`
  the first invalid field gets the focus (existing RHF behavior). Test: `src/core/web/ui/wizard.test.tsx`
- **stappenformulier/AC-3** — Given valid input on a step that is not the last, when the user activates "Volgende",
  then the next step becomes active, `aria-current="step"` moves along and the step heading
  ("Stap 2 van 3: Adres") gets the focus; `onSubmit` has not been called. Test: `src/core/web/ui/wizard.test.tsx`
- **stappenformulier/AC-4** — Given step 2 or later, when the user activates "Vorige", then the previous step becomes
  active without validation of the current step, that step heading gets the focus, and the values entered earlier in the
  previous step and the not yet validated input of the step left behind are there unchanged on return. "Vorige" does
  no step validation: `submitCount` stays the same, no error summary appears and the focus does not go to an
  error (a blur error on the field that had the focus may appear). "Vorige" gets `preventDefault()` on `pointerdown` with
  the primary button, just like the submit button. Test: `src/core/web/ui/wizard.test.tsx`
- **stappenformulier/AC-5** — Given step 1, then there is no button "Vorige"; given a step that is not the last, the
  submit button is called "Volgende"; given the last step it is called `submitLabel` (default "Versturen"). Test: `src/core/web/ui/wizard.test.tsx`
- **stappenformulier/AC-6** — Given valid input on the last step, when the user activates "Versturen", then
  `Wizard` calls `onSubmit` exactly once; while that promise runs the button shows "Bezig…", the submit button and
  "Vorige" are disabled and a second click does not lead to a second call. Test: `src/core/web/ui/wizard.test.tsx`
- **stappenformulier/AC-7** — Given a rejected `onSubmit`, then the last step stays active with all values of all
  steps intact, `Form` shows the existing form message (or the field error via `fieldForCode` of the last step) and
  the button is "Versturen" again and usable. Test: `src/core/web/ui/wizard.test.tsx`
- **stappenformulier/AC-8** — Given invalid input on the last step, when the user activates "Versturen",
  then `onSubmit` is not called and the error summary of the last step gets the focus. Test: `src/core/web/ui/wizard.test.tsx`

Edge cases:

- **stappenformulier/AC-9** — Given an empty step list, a step with an empty `id` or two steps with the same `id`,
  then `Wizard` fails with an `assert` (programming error), not with a silent fallback. Test: `src/core/web/ui/wizard.test.tsx`
- **stappenformulier/AC-10** — Given exactly one step, then the heading shows "Stap 1 van 1: <titel>", there is no "Vorige" and
  the button is called `submitLabel`. Test: `src/core/web/ui/wizard.test.tsx`
- **stappenformulier/AC-11** — Given that the caller shortens the list to below the active step, then the last
  existing step becomes active, without an `onSubmit` call and without moving the focus. Test: `src/core/web/ui/wizard.test.tsx`
- **stappenformulier/AC-12** — Given two `Wizard` instances on one page, then all ids in the document are unique,
  `aria-labelledby` of each step section points to the step heading within the same instance, each step heading points only
  to its own list and a step change in one changes nothing in the other. Test: `src/core/web/ui/wizard.test.tsx`
- **stappenformulier/AC-13** — Given a step that returns after "Vorige" and "Volgende" again, then that step validates
  again with the current values (a step that was valid earlier and is now invalid stops the user). Test: `src/core/web/ui/wizard.test.tsx`
- **stappenformulier/AC-18** — Given step 2 with invalid input, when the user activates "Vorige" and on step 1
  (valid) "Volgende", then the step heading of step 2 keeps the focus, also after all timers have run out
  (`vi.runAllTimers()`); the error summary of step 2 is visible but does not take the focus away. Test: `src/core/web/ui/wizard.test.tsx`
- **stappenformulier/AC-19** — All steps are in the DOM as a section with `aria-labelledby` pointing to their own step heading
  (`tabIndex={-1}`); only the active section has no `hidden` attribute. Test: `src/core/web/ui/wizard.test.tsx`

Catalog (`/design-system?vak=patronen`):

- **stappenformulier/AC-14** — The example "Stappenformulier" shows three steps with the literal texts from
  "Reuse and UX", is reachable via the search function and the source index (`check:catalogus` and
  `component-index.test.tsx` stay green without exceptions) and imports its components exclusively from `src/web/ui/kit.ts`; besides,
  only the path of its link comes from `src/shared/account.ts` (account-module/AC-103). Test: `src/web/features/design-system/wizard-example.test.tsx`
- **stappenformulier/AC-15** — Given changed input in the example, when the user activates "Terug naar accounts",
  then `UnsavedChangesGuard` opens with the texts "Pagina verlaten?" / "Je hebt onopgeslagen wijzigingen. Bij
  verlaten gaan deze verloren." / "Wijzigingen verwerpen en verlaten"; without a change, or after a successful submit,
  the dialog does not open; during "Bezig…" the guard blocks leaving (existing `busy`). Test: `src/web/features/design-system/wizard-example.test.tsx`
- **stappenformulier/AC-16** — After a successful submit the example shows the success message with focus on it, and
  "Nieuwe aanmelding" resets all three steps empty back to step 1, without focus theft to the step heading. Test: `src/web/features/design-system/wizard-example.test.tsx`
- **stappenformulier/AC-17** — The example works at 375 and 1280 px without page overflow (long step titles wrap),
  in light and dark theme without axe violations, with only existing tokens and without a new dependency. Test: `e2e/stappenformulier-lange-titel.spec.ts`

## Reuse and UX

- Existing components: `Form`, `FormField`, `useZodForm`, `FormErrorSummary` (via `errorSummary`), `Button`, `Input`,
  `FormCheckboxField`, `DescriptionList`, `Notice`, `UnsavedChangesGuard`, `NavLink`, `Section`. The new `Wizard`
  builds on `Form` and `Button`; no own validation, no second form layer, no step bar dependency.
- Contract: each step supplies its own form (`useZodForm` with its own schema) that the caller owns. `Wizard` keeps
  all steps mounted and hides the inactive ones with `hidden` (AC-19), so that values and focus stay reliable; an
  approach with `clearErrors` on switching has a race with the asynchronous blur validation. Type-safe per step without `any`, `as` or
  `@ts-ignore` (R-CODE-04); a helper that fixes the generics per step is allowed. `Wizard` has internal state (active step);
  resetting goes via a new React `key`. The progress list is not clickable: skipping without validation is not possible.
  `onSubmit: () => Promise<unknown>` gets no arguments; the caller reads the values from its forms.
  `headingLevel` (2 or 3, default 2) sets the level of the step heading; 4 is not possible, because `FormErrorSummary` always
  renders an h3. `Wizard` renders no `UnsavedChangesGuard`;
  the caller sets `when` to "one of the step forms is dirty" and `busy` to the submit state of the last step.
- States per screen: loading — n/a (local component, the caller uses `AsyncView` for its data); empty — n/a
  (an empty step list is an `assert`); error — field errors plus `FormErrorSummary` per step, submit error as the existing
  form message on the last step; busy — "Bezig…" on the submit button, "Vorige" disabled; success — decided by the
  caller (example: success message); stale — n/a (no server data).
- All visible text verbatim:
  - Fixed kit texts (new in `src/core/web/copy/ui.ts`): `wizardNext` "Volgende", `wizardPrevious` "Vorige",
    `wizardSubmit` "Versturen" (default `submitLabel`) and `wizardStepHeading: (step: number, total: number, title: string) => string`
    for the step heading `Stap <n> van <totaal>: <titel>`; the word list test calls functions with one sample value.
    Existing and reused: "Bezig…".
  - Example, section title "Stappenformulier", description "Meerstaps-invoer met voortgang, validatie per stap en
    terugbladeren zonder dataverlies.", usage sentence "Vul drie stappen in; Vorige bewaart je invoer. Dit voorbeeld
    bewaart niets buiten de browser.", list label `label` = "Voortgang aanmelding".
  - Step 1 "Gegevens": fields "Naam" (error "Vul een naam in.") and "E-mailadres" (error "Vul een geldig e-mailadres in.").
  - Step 2 "Adres": fields "Straat en huisnummer" (error "Vul een straat en huisnummer in."), "Postcode" (help text
    "Bijvoorbeeld 1234 AB.", error "Vul een geldige postcode in, bijvoorbeeld 1234 AB.") and "Plaats" (error "Vul een
    plaats in.").
  - Step 3 "Controleren": a `DescriptionList` with "Naam", "E-mailadres", "Straat en huisnummer", "Postcode",
    "Plaats" and the entered values, plus the checkbox "Ik bevestig dat deze gegevens kloppen." (error
    "Bevestig de gegevens om te versturen.").
  - Error summary per step: title "Controleer de invoer", with the field labels of that step.
  - After submitting: `Notice` (tone `success`) "Aanmelding verstuurd. Dit voorbeeld bewaart niets." and the button
    "Nieuwe aanmelding". Link "Terug naar accounts" to `/admin/accounts`; guard texts as in AC-15.
  - Fictional data as sample input in the documentation: Anna de Vries, anna@example.test, Dorpsstraat 1, 1234 AB,
    Voorbeeldstad.
- Focus order and keyboard: Tab follows the document order: progress list (not focusable), step heading (only
  programmatically, `tabIndex={-1}`), error summary (when visible), fields of the step, then "Vorige" and the
  submit button in the existing button row of `Form` ("Vorige" as `secondaryAction`, left of the submit button on wide
  screens). Enter in a text field submits the step (= "Volgende" or "Versturen"); Space/Enter activates buttons.
  After a step change the new step heading gets the focus; screen readers thus read "Stap 2 van 3: Adres". After an error the
  focus goes to the error summary. No arrow keys or shortcuts. In the example the success message gets the focus after
  submitting (`tabIndex={-1}` on a wrapping element in the example; `Notice` does not change).

## Data changes (with grants)

n/a — no table, migration, storage or provider; all example data stays in the memory of the page.

## Also affects

Build in one PR with this spec (R-WORK-18):

- `src/core/web/ui/wizard.tsx` — new component `Wizard` (+ types `WizardProps`, `WizardStep`).
- `src/core/web/ui/wizard.test.tsx` — new; AC-1 to AC-13, AC-18 and AC-19 with `stappenformulier/AC-n` in the test name.
- `src/core/web/copy/ui.ts` — four new keys for "Volgende", "Vorige", "Versturen" and the step heading;
  existing keys stay unchanged (`src/web/copy/woordenlijst.test.ts` covers them automatically).
- `src/web/ui/index.ts` — export of `Wizard`, `WizardProps`, `WizardStep`.
- `src/web/features/design-system/wizard-example.tsx` — new catalog example.
- `src/web/features/design-system/wizard-example.test.tsx` — new; AC-14 to AC-16 within a memory router.
- `src/web/features/design-system/vak-panels.tsx` — add the example to the tab "Patronen".
- `src/web/features/design-system/example-targets.ts` — location `{ names: ['Wizard'], id: 'example-wizard',
  vak: 'patronen' }` with the usage sentence.
- `e2e/stappenformulier.spec.ts` — new; AC-15 to AC-17 at 375/1280 px, light/dark, axe, against the real local stack.
- `src/core/web/ui/wizard-busy.test.tsx`, `src/web/features/design-system/wizard-example-busy.test.tsx` and `e2e/stappenformulier-lange-titel.spec.ts` — new; double submit and long title (AC-6, AC-15, AC-17).
- `docs/ui-stappenformulier.md` — new user documentation (contract, guard composition, AC → test).
- `docs/design-system-catalogue.md` — one line for the example; `docs/README.md` — link to the user doc.

Checks the build touches: `pnpm check:catalogus`, `component-index.test.tsx`, word list test, lint (R-UI-04/R-UI-05,
function length R-CODE-02), typecheck, `check-docs` (AC traceability once `gebouwd`). Not touched: `check:migrations`,
`check:secdef`, `test:db`/policies, `test/security/resources.ts`, permission tests (no table, route or permission).

## Out of scope

No change to `src/core/web/account/login/login-page.tsx`, `Form`, `FormErrorSummary`, `UnsavedChangesGuard`,
`Notice` or other existing components and tests. No route, API, query, permission, migration, provider, dependency,
token, configuration or rule set (`docs/framework.md`, `AGENTS.md`, `CLAUDE.md`, `.claude/**`, `scripts/**`, `rails/**`,
`.github/**`). Not in this tranche: clickable/skippable steps, steps in the URL or storage (saving a draft),
conditional or dynamically branching steps, routing server field errors back to an earlier step, vertical
step bar, animation. No roadmap item is ticked off by this.

## Test plan

- Unit (`wizard.test.tsx`, jsdom): heading and `aria-current` per step, no focus on mount, focus after Volgende/Vorige,
  error summary and no step change on invalid input, value retention after Vorige (also unvalidated input),
  revalidation, busy with a deferred promise and double click, rejected `onSubmit`, asserts, one step, shortening,
  two instances.
- Example (`wizard-example.test.tsx`): texts, guard when dirty/busy/after success, success focus and reset.
- E2E (`e2e/stappenformulier.spec.ts`): full run-through with the keyboard, 375/1280 px without overflow, axe light/dark.
- Existing tests unchanged and green; no test changed, skipped or deleted.

## Open questions

- **OV-1 ✅ decided** — Package and scope: the owner chose this package in the session of 2026-11-13; texts and
  sample data as above.
- **OV-2 ✅ decided** — The example goes in the tab "Patronen", next to the comparable
  edit-with-guard example; it is a composite pattern, not a single input field (owner, 2026-11-13).
- **OV-3 ✅ decided** — The progress list does not make completed steps clickable in this tranche; "Vorige" suffices and
  prevents skipping without validation. Can be added later as a variant (owner, 2026-11-13).
- **OV-4 ✅ decided** — All steps stay mounted and the inactive ones are hidden with `hidden` (AC-19), instead of rendering
  only the active step with `clearErrors` on switching (owner, 2026-11-13).
