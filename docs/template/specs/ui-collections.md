---
status: approved # #150
namespace: ui-collections
---

# UI collections and searchable choice fields

## Goal

Extend the template with Accordion, List/ListItem, DescriptionList and Combobox/FormComboboxField, as the first tranche
of the UI build proposal. On 2026-10-14 the owner asked to add Combobox
and to start building. The choices below form the concrete proposal; the status and the mandate only become
active through the evidence procedure of ADR 0027. Build branch: `codex/ui-collections`.

DataTable, Gallery and Carousel stay explicit follow-up steps from the same build proposal. This tranche delivers
working, tested controls and catalog examples; no new UI or form dependency.

## Roles and who sees what

No new role or authorization. Components are presentation and know no accounts, roles or permissions of the app.
Examples are on the existing admin route `/design-system`, under the existing guard and with exclusively local data.
The page and providers keep their current composition. The static catalog chunk contains no real user data.

## Data changes (with grants)

n/a — no migration, storage, provider, database connection or data model change.

## Routes and error codes

n/a — no new route, permission or API error code. Form errors stay Zod/RHF and the existing server error mapping.

## Integration

n/a — no external service; the components and examples use only local data.

## Copy the shape of

n/a — presentation components without a resource, route or form path of account management from `docs/golden-path.md`;
the basis is the existing kit under Reuse and UX.

## Reuse and UX

The existing Button, Input/inputBase, Field, Form/useZodForm, tokens, cn, Dialog and catalog stay the basis.
No second Select or DropdownMenu; Combobox is for choosing a value, DropdownMenu stays for actions.

### Build order and API

1. **Combobox + FormComboboxField**: first the searchable choice field the owner added, directly with a form path.
2. **Accordion**: expand and collapse sections with an explicit single/multiple choice.
3. **List/ListItem and DescriptionList**: composition for overviews and metadata.
4. All parts get, in the same tranche, a fully reachable example and operating instructions in the index.

The props below form the contract; the implementer may split types internally without changing the scope or semantics.
Only existing tokens and recipes; no new color, breakpoint, arbitrary value in features or inline styles.

### Combobox

The semantics follow the [editable Combobox/listbox pattern of the WAI-ARIA APG](https://www.w3.org/WAI/ARIA/apg/patterns/combobox/).
The choices for local options, explicit commit and cancel are fixed below.

- Controlled string value: `value`, `onValueChange`, `options` with a unique non-empty `value`, `label` and optional `disabled`.
  An empty string means no choice. Duplicates and empty option values are programming errors and are refused with the
  existing assert; labels need not be unique. Never silently replace an unknown value with the first option.
- One native text input with combobox semantics; `id`, `name`, `ref`, `onBlur`, `disabled`, `aria-invalid` and
  `aria-describedby` are passed through. An optional `clearable` with a mandatory `clearLabel` when active.
  `placeholder` and `emptyText` are text props. A name/label is given by the composition via Field or the form adapter.
- Typing filters case-insensitively on label (Dutch locale, substring, whitespace at the edges ignored).
  Search text and chosen value are separate: only explicitly choosing or clearing calls onValueChange.
  Opening without new search text shows all options; the chosen option stays recognizable. No automatic selection.
- Focus or ArrowDown opens. ArrowDown/ArrowUp moves the active option and skips disabled options; at the edges
  the active option stays put. DOM focus stays on the input, `aria-activedescendant` points only to an existing,
  visible option. Each instance gets its own ids. The popup is a named listbox with options and a selected state.
- Enter with an active enabled option chooses and closes, without submitting the form. Enter without such an option
  selects nothing. IME composition gets no select action. Left/Right/Home/End and ordinary text editing stay native.
- Escape closes and restores the label of the previous choice. Tab and a click outside the control also close, without
  choosing a suggestion; the search text is discarded on close. Pointer/touch on an option chooses that option without
  a preceding blur losing the choice. The control may not unintentionally close a parent Dialog with the same Escape.
- Clearing explicitly chooses the empty string and puts focus back on the input. Disabled makes the whole control
  inoperable, including popup and clearing. Invalid uses the same input recipe and the same ARIA linking as existing fields.
- The popup stays in the same DOM composition (no new portal/floating dependency), with a bounded height and its own
  scrolling. The active option stays visible. Inside Dialog, focus containment, opening, choosing and Escape work.
- No options or no matches: show emptyText as a non-selectable message. All options disabled: no active,
  selectable option. When the parent removes a chosen option, no other value is emitted; show the
  placeholder as long as the label is missing. A new value or form.reset restores the visible label and clears the search.

### FormComboboxField

Follows FormCheckboxField/FormRadioGroupField with `useController`, `FieldPathByValue<Input, string>` and an assert on a string default.
Props: form, name, label, options, description, disabled, placeholder, emptyText and optionally clearable/clearLabel.
The chosen value and onValueChange run through RHF; ref focuses the real input, onBlur marks touched, reset and server errors
stay intact. Field shows label/help/error; aria-invalid and aria-describedby link these to the input.
No changes to the existing FormField or Form contract and no loss of selection on a validation error.

### Accordion

Props: stable item ids with title/content and optional disabled; mode single/multiple; value/onValueChange or
uncontrolled defaultValue. The representation is a readonly array of open item ids, also for single (at most one).
All items may be closed. With single a new item closes the previous one; with multiple the other items stay the same.
A controlled instance waits for the parent value and keeps no competing open state.

Every trigger is a plain button over the full width in a fitting heading (spec tabs-and-row-actions); headingLevel is 2, 3 or 4, default 3. No h1 in an accordion.
Triggers get aria-expanded and aria-controls; panels their own ids and aria-labelledby. No region landmark per panel,
to avoid a large number of extra regions. Closed content stays mounted but hidden and not reachable with Tab.
Enter/Space operates the trigger; Tab follows the native order. Collapsing leaves focus on the trigger; disabled cannot
be toggled. When the parent closes the active content while focus is inside it, focus goes back to that trigger.
No separate arrow-key engine. IDs stay unique between instances; unknown/removed open ids open no other item.

### List and DescriptionList

List and ListItem are native ul/li with readonly ReactNode children. List optionally gets a name via aria-label;
ListItem offers the composition slots title, trailing (an amount at the end of the line of the title), description, leading and actions. Titles and actions are separate content: no
enclosing clickable row with nested buttons. Existing NavLink/Button may go in the fitting slots.
One default presentation, no extra compact variant in this tranche; a theme can draw lines in place of the box (spec [app-thema](app-thema.md), part F). Responsive wrapping prevents page overflow.

DescriptionList shows native dl/dt/dd from a readonly items array with a stable id, term and ReactNode value.
Terms are above their value on mobile and next to it from the existing md breakpoint. Empty children/items produce
empty semantic containers; the parent uses EmptyState if desired. No local queries or own async state.
Long terms/values may break. Decorative leading icons get no extra accessible name.

### Example texts and states

All visible example text below is a proposal and is offered for review with this spec. Core receives labels
as props; no new protected copy file needed. Domain copy of real features does not change.

- Sections: “Combobox”, “FormComboboxField”, “Accordion”, “List” and “DescriptionList”.
- Labels: “Role”, “Preference”, “Name”, “Notifications”. Options: “User”, “Administrator”, “Disabled”.
- Placeholder “Choose an option”; empty list/no matches “No results.”; clear “Clear choice”.
- Form: “Send”, “Cancel”, “Enter a name.”, “Choose a role.”, “Choose a preference.”.
- Accordion titles: “General”, “Notifications”, “Disabled”; content: “Example content.”.
- List: “Anna Vaughan”, “Bert Johnson”; description “User”; action “View”.
- DescriptionList: terms “Name” and “Role”, values “Anna Vaughan” and “Administrator”.
- Catalogue instructions may explain the operation above in short Dutch sentences; no new product claims.

Show Combobox empty/chosen, opened, searched, without matches, entirely disabled and invalid with help/error, with a disabled option,
plus pointer/touch, clearing and reset. Show the adapter with real required validation and a server field error via the existing
Form pattern. Show Accordion single/multiple, default open, controlled and disabled with interactive content.
Show lists/metadata blocks with actions, empty content and long text. No API call or artificial server search.
The existing AsyncView, busy, toast and table examples are kept.

## Acceptance criteria

- **ui-collections/AC-1** — All new public components and their public types are available via the app barrel;
  existing components and import names keep working. No dependency or gate changes.
  Test: `test/ui/barrel.test.ts`
- **ui-collections/AC-2** — A Combobox filters local labels according to the rules described, with the chosen value separate from
  the search text; typing and closing change no form value, explicitly choosing and clearing do.
  Test: `src/core/web/ui/combobox.test.tsx`
- **ui-collections/AC-3** — Pointer/touch and keyboard choose the same option value. Disabled options are never chosen;
  Enter during IME does not select, Enter on choosing does not submit, Escape cancels and Tab keeps the previous choice.
  Test: `src/core/web/ui/combobox.test.tsx`
- **ui-collections/AC-4** — ARIA label, popup, active/selected option and ids are correct, also with two instances,
  no options/matches and after an option change. No dangling active-descendant to hidden/removed options.
  Test: `src/core/web/ui/combobox.test.tsx`
- **ui-collections/AC-5** — FormComboboxField keeps string values, touched, ref/error focus, reset, help/error linking and
  server field error. Unsuitable field types fail at typecheck; a missing string default is not silently made empty.
  Test: `src/core/web/ui/form-combobox-field.test.tsx`
- **ui-collections/AC-6** — Accordion single/multiple, controlled/default, disabled and closing work as specified;
  hidden content receives no Tab focus and programmatic closing restores trigger focus where needed.
  Test: `src/core/web/ui/accordion.test.tsx`
- **ui-collections/AC-7** — List/ListItem and DescriptionList have native list/term semantics, separate actions,
  stable keys and usable wrapping without nested interactive controls.
  Test: `src/core/web/ui/collections.test.tsx`
- **ui-collections/AC-8** — All parts have real, operable catalog examples and a working example button
  from the source index. Check:catalogus stays green without exceptions, with all new finite variants.
  Test: `e2e/ui-collections.spec.ts`
- **ui-collections/AC-9** — The examples work at 375/1280 px, in light/dark, with CSP, axe, reduced motion and
  without horizontal page overflow; Combobox also works inside the existing Dialog with correct Escape/focus.
  Test: `e2e/ui-collections.spec.ts`
- **ui-collections/AC-10** — All new examples use exclusively local data; no new API call,
  query convention, role or account mutation. Documentation contains usage and an AC-to-test overview.
  Test: `e2e/ui-collections.spec.ts`

## Edge cases

| Situation | Behavior | Error code |
| --- | --- | --- |
| No options or no filter matches | EmptyText, no fictitious selectable option | n/a |
| All options disabled | No selection or active enabled option | n/a |
| Chosen value missing from options | Placeholder, no replacing onValueChange | n/a |
| Duplicate/empty option values | Existing assert reports a programming error | n/a |
| Search text without selection, then Tab/Escape/outside click | Previous choice is restored | n/a |
| Form reset while the popup is open | Label/value restored, search cleared | n/a |
| Accordion with an unknown open id | No other item opens; no invalid panel relation | n/a |
| Long titles, many options, multiple instances | Wrap/scroll within the component, unique ids and visible focus | n/a |

## Also affects

Exact proposed protected source code mandate for `codex/ui-collections`:

- `src/core/web/ui/combobox.tsx`
- `src/core/web/ui/form-combobox-field.tsx`
- `src/core/web/ui/accordion.tsx`
- `src/core/web/ui/list.tsx`
- `src/core/web/ui/description-list.tsx`

App code: exports in `src/web/ui/index.ts`; examples and targets under `src/web/features/design-system/`;
user documentation under docs/. New tests next to components and in e2e/. No permission for other core paths,
copy files, scripts, tokens, existing tests, dependencies, fixtures, generated files or roadmap statuses.
A missing shared extension point is first reported concretely; not moved to app code to get around core protection.

## Out of scope

DataTable/LoadMore, Gallery/MediaTile and Carousel stay the next tranches from the review. Further: multiselect,
free input, server searches, virtualization, groups, autocomplete with automatic commit, drag/drop, a new popup library,
API/data changes, auth, bulk actions, new themes, rebuilding existing feature forms and gate/roadmap changes.
No reimplementation of the existing Select, DropdownMenu, Dialog, Form or error handling.

## Test plan

- New component tests: filtering/commit/cancel, pointer and keyboard, IME, disabled/invalid, ids, option change,
  clear/reset and error focus. Typechecks for the RHF field type. No snapshots as a replacement for interaction assertions.
- Accordion tests for controlled/default and single/multiple, hidden content, disabled and programmatic close focus.
- List/DescriptionList tests for semantics, content and standalone actions.
- New real-stack e2e at 375/1280 px for all catalog examples, Combobox inside Dialog, keyboard/pointer,
  axe light/dark, CSP, reduced motion and overflow. The index-to-example test must include the new components.
- Existing format, lint, types, ratchet/check-docs, check:catalogus and other gate:fast checks; full gate:slow and
  mandatory CI on the right SHA. Change no existing test without a changed requirement and an explicit reason in the build PR.

## Open questions

n/a — no open questions; the choices are under Reuse and UX, the merge by the owner is the decision.
