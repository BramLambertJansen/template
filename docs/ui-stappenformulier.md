# Step form (Wizard)

`Wizard` spreads input over several steps: a progress list, validation per step, Vorige without data loss and one
submit action on the last step ([spec stappenformulier](template/specs/stappenformulier.md)). Import from
`src/web/ui/index.ts`; the component is in [wizard.tsx](../src/core/web/ui/wizard.tsx). Working example:
`/design-system?vak=patronen`, section "Stappenformulier"
([wizard-example.tsx](../src/web/features/design-system/wizard-example.tsx)).

## Contract

- Every step has its own form (`useZodForm` with its own schema) that the caller owns. Create the step with
  `wizardStep({ id, title, form, content, errorSummary?, fieldForCode? })`: the helper fixes the generics per step, so
  steps with different schemas fit in one list `steps` without `any` or casts.
- `Wizard` gets `label` (name of the progress list), `steps`, `onSubmit: () => Promise<unknown>` and optionally
  `submitLabel` (default "Versturen") and `headingLevel` (2 or 3, default 2; 4 is not possible because
  `FormErrorSummary` renders an h3). `onSubmit` gets no arguments: read the values from your own forms. A second submit
  during "Bezig…" (for example Enter in a field) shares the running promise and does not call `onSubmit` again
  (`useSubmitOnce` in [wizard.tsx](../src/core/web/ui/wizard.tsx)).
- Per step, `Wizard` renders an existing `Form`: Volgende is the submit button of a step that is not the last (so zod
  validation, `errorSummary` and Enter in a text field work as always); Vorige is the `secondaryAction` and does not
  validate.
- All steps stay mounted; inactive sections get `hidden`. Values, including input not yet validated, therefore
  stay in place on Vorige and Volgende. Every step validates again on Volgende.
- After a step change the step heading ("Stap 2 van 3: Adres") gets the focus, via a timer so that a still scheduled
  focus of the error summary of that step does not win ([wizard.tsx](../src/core/web/ui/wizard.tsx),
  `useHeadingFocus`). The first render and shortening `steps` move no focus.
- Empty list, empty or duplicate `id`: `assert` (programming error). If the list becomes shorter than the active step,
  the last existing step becomes active.
- The progress list is not clickable. Resetting to step 1 is done with a new React `key` plus `form.reset()` per step.

## Guard and completion

`Wizard` renders no `UnsavedChangesGuard`. Put one next to it yourself, with `when` = "one of the step forms is dirty
and not yet submitted" and `busy` = `isSubmitting` of the form of the last step; see `WizardExample` in
[wizard-example.tsx](../src/web/features/design-system/wizard-example.tsx). What happens after a successful submit is
up to the caller; the example shows a success notice with focus and a button "Nieuwe aanmelding". The example
takes an optional `send` (by default immediately successful) as a placeholder for the server request; a test passes it
a deferred promise to see the guard during "Bezig…".

Fictitious example input: "Anna de Vries", "anna@example.test", "Dorpsstraat 1", "1234 AB", "Voorbeeldstad".

## Acceptance criteria and tests

| AC | Test |
|---|---|
| AC-1 to AC-13, AC-18, AC-19 (component contract and edge cases) | `src/core/web/ui/wizard.test.tsx`; second submit during "Bezig…" (AC-6): `src/core/web/ui/wizard-busy.test.tsx` |
| AC-14 (texts, source index, barrel imports only) | `src/web/features/design-system/wizard-example.test.tsx`, `pnpm check:catalogus` |
| AC-15 (guard on change, not without or after success, blocks during "Bezig…") | `wizard-example.test.tsx`, `wizard-example-busy.test.tsx`, `e2e/stappenformulier.spec.ts` |
| AC-16 (success focus and reset) | `wizard-example.test.tsx`, `e2e/stappenformulier.spec.ts` |
| AC-17 (375/1280 px, light/dark, axe, long step titles wrap) | `e2e/stappenformulier.spec.ts`, `e2e/stappenformulier-lange-titel.spec.ts` |
