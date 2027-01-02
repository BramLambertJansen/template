# Using the UI catalogue

The admin page `/design-system` is the toolbox of the app: the same UI kit as the app, with live examples in the real
theme ([spec designsystem-toolbox](template/specs/designsystem-toolbox.md)). At the top is the **Component index**:
search by name or variant, with the search parameter `q`. The list of all components (internal parts too, with tab,
variants and a Show button) is collapsed and opens as soon as you search. Source path and import name are not on the
page; you look them up with the component search, on what a component must do:
`node scripts/kit/code-map.mjs --components <words>` ([component-search](template/specs/component-search.md),
[ADR 0048](template/adr/0048-ui-catalogus.md)). Without a word it lists every component that a screen can import; `node scripts/kit/facts.mjs components` also has the internal parts.

Below the index are the examples, spread over tabs. The search parameter `vak` opens the matching tab. On
`/design-system?vak=schillen`, for example, you compare navigation in a sidebar and in the top bar. To add such a layout
to your app, follow [A second shell](golden-path.md#a-second-shell).
The tab names and their URL values are in [sections.ts](../src/web/features/design-system/sections.ts). An unknown value
opens Basics.
Every example has a title, one sentence on its use and a framed example area
([Section](../src/core/web/ui/section.tsx) with `description` and `framed`).

The Basics tab shows the tokens: the section "Tokens" (color, typography, density, layers, motion) and the section
"Componenttokens" with, per token, the component, the default and the computed value in the current theme
([component tokens](ui-kit-basics.md#component-tokens), `src/web/features/design-system/component-tokens.ts`).

Above the tabs is the picker "Theme" ("Default" plus every theme from `src/web/styles/themes.ts`): the examples are
then in a `ThemeScope` with that theme; notifications and `<html>` follow the theme of the document and the choice is
not stored ([app themes](ui-kit-basics.md#app-themes), `src/web/features/design-system/theme-picker.tsx`). Without
themes in the registry there is no picker. The column "Waarde" of "Componenttokens" shows the value on `<html>`, not
the one in the scope. The trial screen has a second picker, which sets the theme of the whole app
(`src/web/features/design-system/app-theme-choice.tsx:8`).

Between the picker and the tabs stands "Adjust the look": a main color (light and dark each), rounding and space. The
page follows through one constructed stylesheet that holds exactly the shown lines for `src/web/styles/theme.css`;
nothing is stored, and leaving the page or "Start again" removes it
(`src/web/features/design-system/look-adjuster.tsx`).

The examples come with the following usage recipes.

| You are building | Recipe |
|---|---|
| A table, row actions, tabs, gallery or filters | [Data display and navigation](ui-data-display.md) |
| A searchable select field, accordion or list | [Combobox and collections](ui-collections.md) |
| A date field, password field, breadcrumb trail or copy button | [Input and utilities](ui-input-utilities.md) |
| An editable detail, a form with unsaved changes or a bulk action | [Form and list patterns](ui-ux-patterns.md) |
| A form in steps, as on the Patterns tab | [Step form](ui-step-form.md) |
| An avatar, image or key figure | [Avatar, Image and StatTile](ui-display-basics.md) |

Every index row has **Show [component]**. That button opens the tab of the example, scrolls to it and moves the
keyboard focus to the named section. The search is kept. Parts such as CardHeader and TableCell are shown in their
composition. The location text explains when you have to open a menu or operate a button. Layout components work in
the real navigation and top bar; providers are demonstrated through their visible results.

## Example states

- **ConfirmDialog:** "Let confirmation fail" shows, after confirming, the error with a reference in the dialog;
  after Cancel and opening again it is gone.
- **Failed background refresh:** Refresh and then Let refreshing fail; the content stays with a notice above
  it, and Try again starts the refresh again.
- **PagedView:** 30 local rows, 4 per page, the page in the address. "Show as blocks" switches between table and
  cards; ticked rows are counted over all pages; "Export this page" writes the rows shown.
- **Failed next page:** Load more fails the first time; the rows stay and Try again fetches the rest.
- **Skeleton:** the four shapes, and below them "Load list" and "Load table", which show the skeleton for
  two seconds and then the real one, at the same height (`src/web/features/design-system/skeleton-examples.tsx`).
- **AsyncView:** choose Result, Loading, Error with retry or Empty: default text. Loading stays; Try again recovers from the local error. Every new choice of Error with retry starts with an error again.
  Empty: default text shows the default text; the other EmptyState example demonstrates custom empty content with a
  description and an action.
- **Form: states:** submit empty for errors on Input, Select, FormCheckboxField and FormRadioGroupField.
  Fill in Name, Role, Notifications and Preference to try an outcome. Server error shows the form message; Server error on Name links the existing ALREADY_EXISTS code to Name and puts the focus there.
  With Stays busy until Finish the submit button stays disabled until you choose Finish.
  Disable fields demonstrates disabled input fields and both form adapters.
- **Input and Select: disabled and invalid:** permanently inspectable basic examples with labels and linked error text;
  the invalid Select has a disabled option. `Select` is the browser's own `<select>` (`src/core/web/ui/select.tsx:15`).
  Where the browser has the customizable select (`appearance: base-select`), its open list has the look of the Combobox
  list, also on a phone; in Firefox and Safari before 27 the closed field looks the same and the browser draws its own
  list (utility `select-list` in `src/core/web/styles/index.css`). A select with `multiple` or a `size` above 1 keeps the
  list box of the browser. `onBlur` fires only when the focus leaves the select and its options.
- **RouteError and NotFound:** generic error, forbidden access and not found as previews, without an extra main/h1 or a
  real session error. The existing dialog, toast, busy and validation examples remain available.
- **ErrorReference:** its own section with a fictitious server error as a RouteError preview and on its own:
  "Referentie: <id>" with **Referentie kopiëren**; see [Error reference](ui-error-reference.md).

The query and submit outcomes are local example data. They make no API call and change no accounts.
[queries.ts](../src/web/features/design-system/queries.ts) holds the local queries; Form and the adapters carry out the
actual validation and error handling.

## Extending and checking

For a new UI part, the source index, barrel export and a reachable example remain mandatory (ADR 0048).
Directly above its declaration it has one line that the component search reads:
`/** @purpose <what it is for>. Also: <other words>. */`, in English, at most 160 characters, with at least three words
that are not in the name. `check:catalog` refuses a component without a good line, of the kit or own
(`scripts/kit/component-search.mjs:213`).

An **own component of an app** goes in `src/web/ui/`, with its export in [index.ts](../src/web/ui/index.ts) and one entry
in [examples.tsx](../src/web/features/app-examples/examples.tsx): the component names, the `id` of its Section, one
sentence and the content ([app-example.ts](../src/web/features/design-system/app-example.ts)). It shows in the last tab,
`Own components`, which exists only with at least one entry. The code of the examples can be downloaded without signing
in and every example is mounted on each visit, so only invented data, and no requests or effects. No kit file changes. A test names a wrong entry, and
`check:catalog` refuses an own export with the name of a kit export, and an own component without a row with its reasons
in the [style book](design/style-book.md) (`scripts/kit/style-book.mjs:89`; how: [recipes](design/_style-recipes.md)). Own examples count in `bundleBudgetKb.catalogus`
([bundle-budget.ts](../src/web/bundle-budget.ts)).

For a **kit component**, export it in [kit.ts](../src/web/ui/kit.ts); `index.ts` passes it on, and kit screens import
from `kit.ts`. In addition, add the location, the tab (`vak`) and a short operating instruction in
[example-targets.ts](../src/web/features/design-system/example-targets.ts), and put the section in the right tab in
[section-panels.tsx](../src/web/features/design-system/section-panels.tsx), with `description` and `framed`. The target is the
`id` of a Section; it only becomes programmatically focusable with an explicit id. New Section calls without an id do
not change. In e2e tests you open a tab with a local `openSection` helper (click the tab in the list "Components by kind")
or directly via `?vak=`.

`pnpm check:catalog` checks source reachability and finite string variants. The e2e test
[design-system-coverage.spec.ts](../e2e/design-system-coverage.spec.ts) operates the example button for every index row
and checks the existing focus target, also in another tab.
The same test checks local states, form errors, mobile overflow, CSP and axe in light/dark.
[catalogue-states.test.tsx](../src/web/features/design-system/catalogue-states.test.tsx) tests the query and form
interactions without a network.

A green source check does not prove that a local server runs the same version. First check the working directory and
commit of the server. Never silently update another developer branch with local changes: use an up-to-date checkout
and follow the existing dev workflow. The audit of 14 October found an old server in `/home/bmj/template`; updating
GitHub main does not change that server by itself.
