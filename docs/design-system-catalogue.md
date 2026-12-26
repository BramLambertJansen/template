# Using the UI catalogue

The admin page `/design-system` is the toolbox of the app: the same UI kit as the app, with live examples in the real
theme ([spec designsystem-toolbox](template/specs/designsystem-toolbox.md)). At the top is the **Componentenindex**:
search by name or variant, with the search parameter `q`. The list of all components (internal parts too, with tab,
variants and a Toon button) is collapsed and opens as soon as you search. Source path and import name are not on the
page; you look them up with `node scripts/kit/feiten.mjs componenten` ([ADR 0048](template/adr/0048-ui-catalogus.md)).

Below the index are the examples, spread over tabs. The search parameter `vak` opens the matching tab. On
`/design-system?vak=schillen`, for example, you compare navigation in a sidebar and in the top bar. To add such a layout
to your app, follow [Een tweede schil](gouden-pad.md#een-tweede-schil).
The tab names and their URL values are in [vakken.ts](../src/web/features/design-system/vakken.ts). An unknown value
opens Basis.
Every example has a title, one sentence on its use and a framed example area
([Section](../src/core/web/ui/section.tsx) with `description` and `framed`).

The Basis tab shows the tokens: the section "Tokens" (color, typography, density, layers, motion) and the section
"Componenttokens" with, per token, the component, the default and the computed value in the current theme
([component tokens](ui-kit-basics.md#component-tokens), `src/web/features/design-system/component-tokens.ts`).

Above the tabs is the picker "Thema" ("Standaard" plus every theme from `src/web/styles/themes.ts`): the examples are
then in a `ThemeScope` with that theme; notifications and `<html>` follow the theme of the document and the choice is
not stored ([app themes](ui-kit-basics.md#app-themes), `src/web/features/design-system/theme-picker.tsx`). Without
themes in the registry there is no picker. The column "Waarde" of "Componenttokens" shows the value on `<html>`, not
the one in the scope.

The examples come with the following usage recipes.

| You are building | Recipe |
|---|---|
| A table, tabs, gallery or filters | [Data display and navigation](ui-data-display.md) |
| A searchable select field, accordion or list | [Combobox and collections](ui-collections.md) |
| A date field, password field, breadcrumb trail or copy button | [Input and utilities](ui-input-utilities.md) |
| An editable detail, a form with unsaved changes or a bulk action | [Form and list patterns](ui-ux-patterns.md) |
| A form in steps, as on the Patronen tab | [Step form](ui-stappenformulier.md) |
| An avatar, image or key figure | [Avatar, Image and StatTile](ui-weergave-basis.md) |

Every index row has **Toon [component]**. That button opens the tab of the example, scrolls to it and moves the
keyboard focus to the named section. The search is kept. Parts such as CardHeader and TableCell are shown in their
composition. The location text explains when you have to open a menu or operate a button. Layout components work in
the real navigation and top bar; providers are demonstrated through their visible results.

## Example states

- **ConfirmDialog:** "Bevestiging laten mislukken" shows, after confirming, the error with a reference in the dialog;
  after Annuleren and opening again it is gone.
- **Mislukte verversing op de achtergrond:** Verversen and then Verversen laten mislukken; the content stays with a notice above
  it, and Opnieuw proberen starts the refresh again.
- **Mislukte volgende pagina:** Meer laden fails the first time; the rows stay and Opnieuw proberen fetches the rest.
- **AsyncView:** choose Resultaat, Laden, Fout met opnieuw proberen or Leeg: standaardtekst. Laden stays; Opnieuw
  proberen recovers from the local error. Every new choice of Fout met opnieuw proberen starts with an error again.
  Leeg: standaardtekst shows the default text; the other EmptyState example demonstrates custom empty content with a
  description and an action.
- **Formulier: toestanden:** submit empty for errors on Input, Select, FormCheckboxField and FormRadioGroupField.
  Fill in Naam, Rol, Meldingen and Voorkeur to try an outcome. Serverfout shows the form message;
  Serverfout bij Naam links the existing ALREADY_EXISTS code to Naam and puts the focus there.
  With Blijft bezig tot Afronden the submit button stays disabled until you choose Afronden.
  Velden uitschakelen demonstrates disabled input fields and both form adapters.
- **Input en Select: disabled en invalid:** permanently inspectable basic examples with labels and linked error text.
- **RouteError en NotFound:** generic error, forbidden access and not found as previews, without an extra main/h1 or a
  real session error. The existing dialog, toast, busy and validation examples remain available.
- **ErrorReference:** its own section with a fictitious server error as a RouteError preview and on its own:
  "Referentie: <id>" with **Referentie kopiëren**; see [Error reference](ui-error-reference.md).

The query and submit outcomes are local example data. They make no API call and change no accounts.
[queries.ts](../src/web/features/design-system/queries.ts) holds the local queries; Form and the adapters carry out the
actual validation and error handling.

## Extending and checking

For a new UI part, the source index, barrel export and a reachable example remain mandatory (ADR 0048).

An **own component of an app** goes in `src/web/ui/`, with its export in [index.ts](../src/web/ui/index.ts) and one entry
in [examples.tsx](../src/web/features/app-examples/examples.tsx): the component names, the `id` of its Section, one
sentence and the content ([app-example.ts](../src/web/features/design-system/app-example.ts)). It shows in the last tab,
`Eigen onderdelen`, which exists only with at least one entry. The code of the examples can be downloaded without signing
in and every example is mounted on each visit, so only invented data, and no requests or effects. No kit file changes. A test names a wrong entry, and
`check:catalogus` refuses an own export with the name of a kit export. Own examples count in `bundleBudgetKb.catalogus`
([bundle-budget.ts](../src/web/bundle-budget.ts)).

For a **kit component**, export it in [kit.ts](../src/web/ui/kit.ts); `index.ts` passes it on, and kit screens import
from `kit.ts`. In addition, add the location, the tab (`vak`) and a short operating instruction in
[example-targets.ts](../src/web/features/design-system/example-targets.ts), and put the section in the right tab in
[vak-panels.tsx](../src/web/features/design-system/vak-panels.tsx), with `description` and `framed`. The target is the
`id` of a Section; it only becomes programmatically focusable with an explicit id. New Section calls without an id do
not change. In e2e tests you open a tab with a local `openVak` helper (click the tab in the list "Onderdelen per soort")
or directly via `?vak=`.

`pnpm check:catalogus` checks source reachability and finite string variants. The e2e test
[design-system-coverage.spec.ts](../e2e/design-system-coverage.spec.ts) operates the example button for every index row
and checks the existing focus target, also in another tab.
The same test checks local states, form errors, mobile overflow, CSP and axe in light/dark.
[catalogue-states.test.tsx](../src/web/features/design-system/catalogue-states.test.tsx) tests the query and form
interactions without a network.

A green source check does not prove that a local server runs the same version. First check the working directory and
commit of the server. Never silently update another developer branch with local changes: use an up-to-date checkout
and follow the existing dev workflow. The audit of 14 October found an old server in `/home/bmj/template`; updating
GitHub main does not change that server by itself.
