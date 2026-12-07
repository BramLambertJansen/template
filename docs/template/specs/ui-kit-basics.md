---
status: approved # #145
namespace: ui-kit-basics
---

# Extension of the basic UI kit

## Goal

Extend the existing kit with ordinary input, status and feedback elements, so that new screens need not build their own
controls, form binding or presentation patterns outside the kit.

On 2026-10-13 the owner asked for a branch to make the proposed UI elements. Build branch:
`codex/ui-kit-basics`. On 2026-10-13 the owner gave approval in the chat to the build proposal and the recommendations.
The design choices below make those recommendations concrete. The status stays proposed until the evidence-bound
administration of ADR 0027 is possible; the exact source code mandate only becomes active from main.

Trigger: the UI inventory and recommendations from the review of 2026-10-13. That review stays a separate
handover. This spec is self-contained and implements the shortlist, not all the optional components named in it.
The existing behavior is in ADR 0028 and [the golden path](../../gouden-pad.md).
No new dependency.

## Roles and who sees what

No new role, permission or route. Components are reusable presentation; they decide no authorization.
The existing design-system route and its guard stay in force. Catalogue examples use exclusively
fictitious data and make no new API call.

A possible follow-up action element in EmptyState comes from the composition of the app and keeps the existing
rights check. A status badge contains text of the app and knows no account statuses or database codes.

## Data changes (with grants)

n/a — no migration, database connection, storage or data model change.

## Routes and error codes

n/a — extending the existing component catalogue; no API route, permission or error code added.

## Integration

n/a — no external service; the controls and examples use only local data.

## Copy the shape of

n/a — presentation components without a resource or route of account management from `docs/gouden-pad.md`; the basis is
the existing kit under Reuse and UX.

## Reuse and UX

The existing UI kit, the Form/RHF path and the protected catalogue stay the basis for this extension.

### Proposed scope

| Part | Work | Keep |
|---|---|---|
| A — form binding and input | Textarea, Checkbox, RadioGroup and an extension of FormField | Existing string fields, native Input/Select, RHF/Zod and error focus |
| B — status and emptiness | StatusBadge, EmptyState and a connection to AsyncView | App texts, the current emptyText fallback and centralized async state |
| C — being busy | Busy variant for Button and menu actions | Existing Button variants, ConfirmDialog and form behavior |

First part A working and proven; then B and C in separately reviewable changes. Dialog already has a
sheet variant. No new Sheet, Drawer, AlertDialog, form library or second query/feedback mechanism.

### Design proposal for part A

- Textarea uses existing input tokens, focus ring, invalid/disabled presentation and native textarea semantics.
  Length limits stay props from the schema/limits of the app; the component invents no domain limit.
- Checkbox uses a native checkbox and a clickable label; the form value stays boolean.
  No array selection or indeterminate state in this first scope.
- RadioGroup uses native radios with a shared group name and a group label; one string value from the
  options. No free input, multi-select or custom arrow-key engine.
- The existing FormField stays usable for string fields, including Textarea. Add a typed boolean binding
  within the same form path; do not silently make an unsuitable schema/field type empty.
- Ref, touched validation, reset and server field error keep running via RHF/Zod. Existing consumer code may not
  be forced into a rewrite by a broad type change.

The boolean binding is called FormCheckboxField, the group binding FormRadioGroupField. They use the existing
useZodForm/Form path. FormField keeps its string interface; the allowed name is limited to string fields.
FormCheckboxField accepts exclusively boolean fields; FormRadioGroupField exclusively string fields.
Use no any, type assertions or alternative useForm path to make new fields fit.

### Design proposal for part B

- StatusBadge is a text label with semantic presentation. Proposal for finite tones: neutral, accent and
  destructive, exclusively from existing tokens. No new success/warning colors without a separate decision.
- EmptyState has a title, an optional explanation and an optional action composition. The component calls no hook/API
  and handles no rights. Use the existing Button/NavLink where fitting.
- AsyncView can show a composed empty view for an empty outcome established by isEmpty.
  The existing emptyText stays the default fallback; no extra isLoading/isError logic in features.

The badge tones are neutral/accent/destructive. EmptyState uses title, description and action.
AsyncView gets emptyContent as an optional composed empty view and keeps emptyText as the fallback.

### Design proposal for part C

- Proposal: Button gets an explicit busy prop and a supplied busy label. A pending action is
  recognizable and cannot be activated again; prevent an extra spinner from making the name be read out twice.
- Assess focus retention together with the existing aria-disabled pattern of ConfirmDialog. Do not replace this
  automatically with native disabled if focus would be lost during the action as a result.
- Menu actions get an explicit busy/disabled state. A new destructive menu variant is outside
  this scope; existing menu items stay compatible. A busy/disabled item does not select and does not close.
- No new automatic toast, timeout, retry or confirmation dialog in a basic control.

Button and menu item use busy and busyLabel. A busy element keeps focus and presents aria-disabled;
the activation path refuses both mouse and key activation. Busy has no own timeout or automatic retry.
The caller ends the state. The existing disabled keeps its existing behavior.

### States, texts and keyboard

Show in the catalogue default, filled/chosen, disabled, invalid with help/error, reset and pending where applicable.
Show new finite tone variants explicitly for the existing catalogue check. Keep the focus ring, tokens, reduced
motion and the repo requirements for touch targets/contrast. Test light/dark and 375/1280 px via the existing UI checks.

Product texts are props or come from the app copy. No new fixed core texts are added.
The catalogue reuses these existing texts: Naam, Rol, Meldingen, Gebruiker, Beheerder, Versturen,
Vul een naam in., Actief, Uitgenodigd, Geblokkeerd and Bezig… . The empty state uses the existing text
from uiTexts.empty: Er is nog niets om te tonen. Examples of errors reuse the existing error texts.

Focus order follows the DOM. A label click reaches the right control; group and field error have an understandable
name/linking. Reset restores the default values. A server field error focuses the right control or the agreed
group anchor. A rejected submit keeps the input available.

## Acceptance criteria

- **ui-kit-basics/AC-1** — Existing Input/Select forms keep value, touched validation, submit payload,
  reset and server field error behavior; existing acceptance tests stay substantively unchanged.
  Test: `src/core/web/ui/form-controls.test.tsx`
- **ui-kit-basics/AC-2** — Textarea is linked to label/help/error, supports text and reset via FormField
  and focuses correctly after a server field error. Test: `src/core/web/ui/form-controls.test.tsx`
- **ui-kit-basics/AC-3** — Checkbox toggles with a label click and the keyboard; submit/reset use boolean values,
  a disabled control does not change, and schema/server errors follow the existing form procedure.
  Test: `src/core/web/ui/form-controls.test.tsx`
- **ui-kit-basics/AC-4** — RadioGroup has one selected option, fitting native keyboard operation, a
  group name and error linking; default/reset and the submit value are substantively tested.
  Test: `src/core/web/ui/form-controls.test.tsx`
- **ui-kit-basics/AC-5** — Unsuitable field types are not silently converted to an empty string. A typecheck
  proves the agreed string/boolean contract without any, casts or a new wrapper exception.
  Test: `src/core/web/ui/form-controls.test.tsx`
- **ui-kit-basics/AC-6** — StatusBadge shows understandable text in all agreed tones, in light/dark with
  existing tokens and applicable contrast; app statuses are not fixed in core.
  Test: `e2e/ui-kit-basics.spec.ts`
- **ui-kit-basics/AC-7** — AsyncView keeps the existing empty text fallback and can render the agreed EmptyState.
  Loading/error/retry stay on the existing path; the action follows the authorization of the app.
  Test: `src/core/web/ui/empty-state.test.tsx`
- **ui-kit-basics/AC-8** — A busy Button/menu action shows the agreed name/state, prevents double activation
  and has demonstrable focus/recovery behavior. After an error the same action can be tried again.
  Test: `src/core/web/ui/button-busy.test.tsx`
- **ui-kit-basics/AC-9** — All public parts are reusable via the app barrel and all own finite
  variants/applicable states have reachable catalogue examples; no baseline/catalogue exception.
  Test: `test/ui/barrel.test.ts`
- **ui-kit-basics/AC-10** — The form controls and composed examples work with the real local stack,
  CSP on, axe without exceptions at 375/1280 px and the existing light/dark coverage.
  Test: `e2e/ui-kit-basics.spec.ts`

## Edge cases

| Situation | Proposed behavior | Error code |
|---|---|---|
| Checkbox default is false | Stays a boolean; a label click changes it to true; reset restores false | n/a |
| Radio without a choice or an invalid option | The schema decides valid/default; no implicit first option by the UI | Existing validation |
| Long textarea content | The component layout stays usable; the schema/limit of the app decides acceptance | Existing validation |
| Busy action fails | No automatic retry; the agreed presentation recovers so that trying again is possible | Existing error handling |
| Custom EmptyState without an action | Informative empty view; no missing/invented permission | n/a |
| Existing string field | Compatible per AC-1; migration of consumers exclusively on explicit necessity | n/a |

## Also affects

Exact proposed source paths for the task mandate:

- New core parts: `src/core/web/ui/textarea.tsx`, `src/core/web/ui/checkbox.tsx`,
  `src/core/web/ui/radio-group.tsx`, `src/core/web/ui/status-badge.tsx`, `src/core/web/ui/empty-state.tsx`,
  `src/core/web/ui/form-checkbox-field.tsx`, `src/core/web/ui/form-radio-group-field.tsx`.
- Existing core parts: `src/core/web/ui/form.tsx`, `async-view.tsx`, `button.tsx`, `dropdown-menu.tsx`.
- App exports: `src/web/ui/index.ts`.
- Catalogue: `src/web/features/design-system/design-system-page.tsx` and a new example file
  `src/web/features/design-system/ui-basics-examples.tsx`.

This is the exact proposed list for the decision record, not an active mandate.
Test paths, any contrast coverage and documentation keep their own protection.
No permission for scripts, gate changes, tokens, dependency changes or generated files.

## Out of scope

Switch, tabs, accordion, breadcrumb, tooltip, popover, combobox, multi-select, calendar/datepicker, uploads,
money input, rich text, charts, tree/grid, bulk actions and page numbers. Toast repairs, lazy route focus,
extra roles and roadmap restructuring are also outside this first UI assignment.

## Test plan

- Additive unit/component tests per new control and per new binding; payload, reset, error focus,
  keyboard operation and pending/recovery are substantive assertions. Change no existing test to hide red.
- Add a separate test file for the extension of FormField instead of rewriting existing tests.
  Add type-oriented checks for the agreed field contract; give unsuitable types no runtime fallback.
- The catalogue shows all public parts/variants; check:catalogus and the existing contrast/bundle checks
  stay in force. New color pairs must be proven by the fitting existing check.
- E2e exercises the examples via the existing real design-system route; no mocked API/database and no
  new product route only to make a UI test run.
- When building: the applicable gate:fast, build and ui:check/gate:slow per the DoD and the agent workflow. Report missing
  toolchain or runner evidence concretely; a local example without check output is not built.

## Choices recorded at the owner's approval

- **OV-1 — Form interface:** keep the string FormField; an explicit FormCheckboxField for boolean and
  FormRadioGroupField for a string choice. Group name/error focus are proven with native radio semantics.
- **OV-2 — Badge tones:** neutral/accent/destructive from existing tokens; no new palette.
- **OV-3 — EmptyState:** title, optional description/action; AsyncView keeps emptyText and gets emptyContent.
- **OV-4 — Busy:** busy/busyLabel; focus retention with aria-disabled and refused activation; a menu item does not close
  during busy/disabled. Add no destructive menu variant, retry or timing policy.
- **OV-5 — Example texts:** product texts stay supplied; the catalogue reuses the existing texts listed
  above. No new fixed core copy or domain rule.

Origin: the recommendations from the proposal, substantively approved by the owner with "akkoord" on 2026-10-13;
the prop/component names and the choice to postpone optional variants are concretization within that scope.
The decision record and the merge by the owner stay the technical evidence from main.

## Start state

Branch created from `24edbba` on 2026-10-13. Source code not yet changed. The local facts check fails
because of TypeScript resolution; the available Node is 24.15.0 while Node 26 is required. Before implementation the
substantive choices and the exact source code mandate per ADR 0027 must be on main. The review handover is
still a separate local file in the worktree.

## Open questions

n/a — no open questions; the choices are under "Choices recorded at the owner's approval".
