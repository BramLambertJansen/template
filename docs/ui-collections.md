# Collections and searchable select fields

Import from `src/web/ui/index.ts`. The admin catalog shows Combobox, FormComboboxField, Accordion, List/ListItem and
DescriptionList. Every row in the component index has an example button; internal popup and accordion parts can only be
used through their parent component.

## Combobox

Combobox picks one string from local `options: { value, label, disabled? }[]`. The search text is temporary: only
picking and clearing change the value. Use `value` and `onValueChange`; give it a name with Field/id or aria-label.
`placeholder` and `emptyText` can be supplied by the app. Without emptyText the existing empty message is used.
`clearable` requires an accessible `clearLabel`. Labels and values belong to the app; the component knows no roles.

Inside the field, at its end (`src/core/web/ui/combobox.tsx:172`): with `clearable` and a value a cross named by
`clearLabel`, then always an arrow named "Show list" that opens and closes the list and leaves the focus in the input.
The arrow is out of the Tab order: Tab goes input, cross, next field. Disabled and read-only disable both. The chosen row
has a check mark.

Focus opens the listbox, also with `autoFocus` or focus during mounting. That does not yet pick or change a value.
ArrowDown/ArrowUp navigate along enabled options, Enter picks, Escape cancels and Tab does not silently pick anything.
DOM focus stays on the text input; the active option is announced with aria-activedescendant and scrolled into view.
Text editing and IME stay native. The popup stays in the same DOM composition and works inside Dialog.
A chosen value that disappears from options is not replaced: the placeholder appears until the parent restores a value.
Option values are unique and not empty; programming errors are refused explicitly.

For real forms you use FormComboboxField with form, name, label and options. The field accepts only string paths
and requires a string default. The adapter uses the same Field/RHF structure for help text, touched, error focus and
server field errors. It passes a resetKey to Combobox, so form.reset also clears a search when the value stays
the same. The native input stays mounted. In the catalog example Annuleren is above the fields, so an open listbox
does not cover the reset control. A standalone parent can use the same optional resetKey for such a reset.
No network search, free input or multiselect in this version.

## Accordion

Give items with a stable id, title, content and optionally disabled. Mode single (default) has at most one open id;
multiple can keep several items open. Use defaultValue for local state, or value/onValueChange for a
controlled instance. Open ids are readonly string arrays; unknown ids open no other item.
headingLevel is 2, 3 or 4, default 3. Each trigger is a plain button over the full width of one box, with a chevron
that turns (`src/core/web/ui/accordion.tsx:44`); it follows `--card-*`, `--border` and `--ring`, without tokens of its own. Panels stay mounted when they are hidden,
so content is kept; closed content cannot be reached with Tab. If the parent closes a panel while focus is
inside it, focus returns to the trigger. Disabled triggers use aria-disabled and do not toggle; they stay focusable
for recovery from a panel the parent closed. No extra region landmarks are added.

## Lists and metadata

List/ListItem use ul/li. ListItem receives title and optionally description, leading and actions. Leading is decorative;
put interactive controls in title or actions. A whole row is not an enclosing button. Give distinguishable action names
when several rows have the same action.
DescriptionList uses dl/dt/dd with items { id, term, value }. On mobile, terms are above values, from md beside them.
Both patterns leave empty content to the parent; use EmptyState/AsyncView where needed. No query or loading mechanism
of their own.

## Verification per criterion

| Criteria | Evidence |
| --- | --- |
| AC-1 exports and existing use | typecheck, check:catalog and existing feature tests |
| AC-2/3/4 choice, filter, cancel, IME, disabled, ids | combobox.test.tsx and ui-collections.spec.ts |
| AC-5 string type, touched, reset and server error | form-combobox-field.test.tsx and ui-collections.spec.ts |
| AC-6 accordion state and close focus | accordion.test.tsx and ui-collections.spec.ts |
| AC-7 semantics and standalone actions | collections.test.tsx and ui-collections.spec.ts |
| AC-8 index and real examples | check:catalog and existing design-system-coverage.spec.ts |
| AC-9 browser, touch, Dialog, CSP, axe, theme and overflow | ui-collections.spec.ts at 375/1280 px |
| AC-10 local data only | existing design-system.spec.ts checks API calls; demos use local state |

New component tests are next to the core components; the real-stack browser test is under e2e/. Existing tests and
limits stay intact. DataTable and Gallery were built later: see [data display](ui-data-display.md);
Carousel was dropped again there (ADR 0114).
