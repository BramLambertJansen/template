---
status: approved # piece 18 of docs/plans/backlog/design-track.md
namespace: field-as-one
---

# A field as one: the styled dropdown and the button inside the field

## Goal

Every choice from a list opens a list in the look of the app, and what belongs to one field (show, open, clear) stands inside that field as an icon with a name. Piece 18 of
[the design track](../../plans/backlog/design-track.md), points 2 and 9 of the owner. Route: ultra (it is in every form, also sign-in and account management). The owner lands it.

## Roles and who sees what

Everyone who uses a form, also before sign-in. No new role or permission. A developer of an app changes the look with tokens in `src/web/styles/theme.css`.

## Data changes (with grants)

n/a — components, styles and one text; no data is stored or logged.

## Routes and error codes

n/a — no route, permission or error code.

## Integration

n/a — no external service.

## Copy the shape of

- `src/core/web/ui/input.tsx` — the file field: the real input stays the visible box, the button lies on top at the end, `pe-control` keeps the value free of it, and a hidden input hides its wrapper.
- `src/core/web/ui/combobox.tsx` — the rows of the list, which the open `Select` gets too.
- `src/core/web/ui/date-input.tsx` — the fallback without `showPicker`, unchanged.
- `e2e/file-field-template.spec.ts` — a browser test that stays in the template.

## Reuse and UX

Every part exists already; the table under "Parts" names the source of each. No new component.

### Select

- The real `<select>` with its `<option>`s stays. The technique is the customizable select of the browser: `appearance: base-select` on the select and on `::picker(select)`. No list of our own and no new dependency.
- One new utility `select-list` in `src/core/web/styles/index.css` holds it. `appearance: none` stands outside `@supports (appearance: base-select)`, everything else inside, so an older browser keeps the closed field of today and draws its own list.
  The class `appearance-none` leaves `select.tsx`: next to the utility it wins, and then nothing is styled.
- It leaves out a select with `multiple` or a `size` above 1; that one stays as it is today.
- **The only script:** in the open list the focus is on the option, so the browser reports that the select is left (`focusout`) at opening, at every arrow and at closing. `Select` calls the `onBlur` of the caller only when the focus goes
  somewhere other than the select and its own options. Otherwise a form shows the error of an empty required field below a list that the user is still reading. `onFocus` is left as the browser gives it: nothing in the kit uses it.
- **`Dialog` with `dismissible={false}`** stops Escape for everything in it, also for an open list. It lets Escape pass when the key comes from an option; the browser then closes only the list.
- **Closed field:** one line, as high as now. A longer text is cut off before the chevron (`white-space: nowrap`, `overflow: clip`, `overflow-clip-margin: content-box`). Without this the text wraps and the field grows.
  The chevron stays our icon; `::picker-icon` is hidden. The utility sets no `display`: it would win from `className="hidden"`.
- **Open list:** `popup` with the padding of the Combobox list, at least as wide as the field and at most the window minus a margin. At most 24rem high and never higher than the room above or below
  (`calc-size(stretch, min(size, 24rem))`; a browser without it keeps its own `stretch`), then it scrolls. Combobox keeps its 16rem.
- **Rows:** as in the Combobox: height, padding, type, a long label wraps, the chosen row is semibold. The check mark stands at the end.
- `SelectOption` gets `disabled?: boolean`, as `ComboboxOption` has. `ListToolbar` already passes such options to `Select`, which ignored it.

### One look for the lists

Two more small utilities, so that no list has values of its own:

| Utility | What | Used by |
|---|---|---|
| `popup-item-active` | `--accent` with `--accent-foreground`, and a transparent outline that high contrast mode makes visible | `Select`, `Combobox`, `DropdownMenu` |
| `popup-check` | the check mark, drawn with a border in the text color, so it needs no image and shows in high contrast mode | `Select` (`::checkmark`), `Combobox` (a `span` with `aria-hidden`) |

The outline comes after `outline-none` of the menu row. A disabled row is half visible in every list; in `Select` with the text color of the list, not the gray of the browser.

**No new token.** The lists follow `--popover`, `--popover-foreground`, `--border`, `--toast-shadow`, `--radius`, `--accent`, `--accent-foreground`, `--control-h` and `--density-space`; the field follows `--control-*`.

### The button inside the field

One shape, as class constants next to `inputBase` in `src/core/web/ui/input.tsx` (no new component, so no catalogue entry):

- `fieldFrame`: the wrapper, `relative`, which goes when its input or select is hidden (today's `wrapperOfHidden`, extended to `select`).
- `fieldEnd`: the place at the end of the field, as high as the field.
- `fieldButton`: classes on `Button` `variant="ghost" size="icon"`: a muted icon that takes the hover color, and flat when disabled, without the gray fill and line of a disabled button. `Button` sets both `disabled` and `aria-disabled`, and the recipe has a fill and line for each: both are reset.

The input gets `pe-control` for one button and the new utility `pe-control-2` for two. Logical sides only. Each button is as wide and high as `--control-h`, which is never under 44 px.

| Field | Inside, at the end |
|---|---|
| `PasswordInput` | the eye |
| `DateInput` | the calendar, when the browser can open it; otherwise the browser's own control and no extra padding |
| `Combobox` | the cross, only with `clearable` and a value, then the chevron, always |
| `Input type="file"` | as it is; it uses `fieldFrame` and `fieldEnd` with the same classes as today |
| `Select` | the chevron stays decoration, not a button |

`CopyButton` stays a button with words: it stands next to text, not in a field.

**Password.** Name, `aria-pressed`, `aria-controls`, `title` and the fixed name stay. The state shows in the icon (eye, crossed-out eye); the filled look of the pressed button goes. Edge's own eye (`::-ms-reveal`) is hidden, otherwise two eyes stand side by side.

**Combobox.** The cross is `clearLabel` as an icon with that name. After it the choice is empty, the focus is in the input and the list is closed, as now. The chevron has the name "Show list" with `aria-expanded` and, while open, `aria-controls`.
It opens and closes the list and leaves the focus in the input; that needs `preventDefault` on `mousedown`, otherwise the focus moves and comes back, which opens the list again.
The chevron is out of the Tab order (`tabIndex={-1}`): in the input ArrowDown opens the list already. Tab goes input, cross, next field.

**What an app passes** lands on the same element as today: `className`, `id`, `ref`, `hidden`, `name`, `value`, `defaultValue`, own handlers and `aria-*` on the input or select. A missing `id` is still generated.

### ListToolbar

A styled select is as wide as its chosen text, where today it is as wide as its longest option. So from `md` every filter, also a searchable one, and the sort field stand in a wrapper of one fixed width, `md:w-56`; otherwise the bar moves with each choice. (`Field` takes no `className`, and that of a `Combobox` lands on its input.)
"Clear filters" still comes and goes, and the search field makes room for it, as today. Elsewhere in the kit a `Select` fills its container. See OV-3.

### Text

New core text `showList`: "Show list" (en), "Lijst tonen" (nl). All other texts stay.

### States

| State | Behaviour |
|---|---|
| Empty option | an ordinary row with its own label, as today |
| Disabled | the field half visible, does not open; its buttons are disabled |
| Invalid | the border of `aria-invalid`, open and closed |
| Read-only | `Combobox` and `DateInput` as today: the buttons are there and disabled. `PasswordInput` as today: its eye keeps working. A select has no read-only state |
| Focus | the ring of today on the field; in the open list the row of the focus has the active look |
| Dark, high contrast, app theme, `ThemeScope` | through the tokens; the list inherits from its select |
| Reduced motion | nothing moves: opening has no animation |
| Print | the closed field, as today |
| Loading, error, success, stale | n/a — the screen around the field shows them |

### Parts

| Part | Origin |
|---|---|
| `Select`, `Combobox`, `DropdownMenu`, `PasswordInput`, `DateInput`, `ListToolbar`, `Dialog` | adjusted |
| `Input`, `Button`, `popup`, `popup-item` | reused |

## Acceptance criteria

Browser criteria run on `/design-system` and the invite dialog, unless the criterion says otherwise.

**The dropdown**

- **field-as-one/AC-1** — Given a `Select`, when Space opens it, then the select and its list have `appearance: base-select`, and the list has the background, radius, shadow and distance to the field of the open `Combobox` list. Test: `e2e/field-as-one-template.spec.ts`
- **field-as-one/AC-2** — Given both lists open in turn, then an option of `Select` and one of `Combobox`, neither chosen, have equal height, padding, font size, weight, radius, and equal colors when active. Test: `e2e/field-as-one-template.spec.ts`
- **field-as-one/AC-3** — Given an open `Select`, then only the chosen option has a visible check mark, at the end of its row and as large as that of the `Combobox`. Test: `e2e/field-as-one-template.spec.ts`
- **field-as-one/AC-4** — Given an open `Combobox`, then only the option with `aria-selected="true"` holds a check mark, which is `aria-hidden` and does not change the name of the option. Test: `src/core/web/ui/combobox-field.test.tsx`
- **field-as-one/AC-5** — Given a closed `Select` with focus, when the user types the first letters of an option, then that option is chosen without opening. Test: `e2e/field-as-one-template.spec.ts`
- **field-as-one/AC-6** — Given an open `Select`, when the user types the first letters of an option and presses Enter, then it is chosen, the list closes, the focus is on the select and the form is not sent. Test: `e2e/field-as-one-template.spec.ts`
- **field-as-one/AC-7** — Given an open `Select`, when the user moves with the arrows and presses Escape, then the value is the old one. Test: `e2e/field-as-one-template.spec.ts`
- **field-as-one/AC-8** — Given a `Select` in a `Dialog`, when it is open, then the list lies above the dialog and an option can be clicked; the first Escape closes only the list, the second the dialog. Test: `e2e/field-as-one-template.spec.ts`
- **field-as-one/AC-9** — Given 60 options and the select at the bottom edge of the window, then the list lies wholly inside the window, is at most 24rem high, scrolls, and End brings the last option into view. Test: `e2e/field-as-one-template.spec.ts`
- **field-as-one/AC-10** — Given a window of 320 px, with text at 100 % and at 200 %, and an option longer than the field, then the closed field is as high as an `Input`, its text stands in the middle and ends before the chevron, the option wraps inside the list, and the page does not scroll sideways. Test: `e2e/field-as-one-template.spec.ts`
- **field-as-one/AC-11** — Given a `Select` inside a nested `[data-app-theme]` with its own `--popover`, `--accent` and `--radius`, then its open list has those values and a `Select` outside does not. Test: `e2e/field-as-one-template.spec.ts`
- **field-as-one/AC-12** — Given high contrast mode, then the active row of `Select`, `Combobox` and `DropdownMenu` each has a visible outline that the other rows do not have. Test: `e2e/field-as-one-template.spec.ts`
- **field-as-one/AC-13** — Given an open `Select`, in light and in dark, then `scanAxe` finds nothing and no CSP violation is reported. Test: `e2e/field-as-one-template.spec.ts`
- **field-as-one/AC-14** — Given a select with `multiple` or with `size="4"`, then its computed `appearance` is `none`; with `size="1"` it is `base-select`. Test: `e2e/field-as-one-template.spec.ts`
- **field-as-one/AC-15** — Given a touch screen of 375 px, when the user taps a `Select` and then an option, then that option is chosen. Test: `e2e/field-as-one-template.spec.ts`
- **field-as-one/AC-16** — Given the production build, then its CSS holds `::picker(select)`, `::checkmark` and `appearance:base-select`, all inside `@supports (appearance:base-select)`, and for `select-list` only `appearance:none` outside it. (The browser tests run on the dev server, so they do not see this.) Test: `test/ui/bundle.test.ts`
- **field-as-one/AC-17** — Given `disabled: true` on an option of `Select`, also through a filter of `ListToolbar` that is not searchable, then that `<option>` is disabled and the others are not. Test: `src/core/web/ui/select.test.tsx`
- **field-as-one/AC-18** — Given `className`, `id`, `ref`, `name`, `defaultValue`, `aria-describedby`, `aria-invalid` and `onChange` on `Select`, then all land on the `<select>`. Test: `src/core/web/ui/select.test.tsx`
- **field-as-one/AC-32** — Given a required `Select` without a value in a `<Form>`, when the user opens it, moves with the arrows and presses Escape, then no error shows; when Tab then leaves the field, the error shows. Test: `e2e/field-as-one-template.spec.ts`
- **field-as-one/AC-33** — Given `onBlur` on `Select`, when the focus goes from the select to its option, from option to option and back, then it is not called; when the focus goes from the select or an option to elsewhere, or to nothing, it is called once. Test: `src/core/web/ui/select.test.tsx`
- **field-as-one/AC-34** — Given a closed `Select` in a form, when ArrowDown or Enter is pressed, then the list opens, the value is unchanged and the form is not sent. Test: `e2e/field-as-one-template.spec.ts`
- **field-as-one/AC-35** — Given an open `Select` with another row focused, when Tab or Shift+Tab is pressed, then the list is closed, the value is the old one and the focus is on the select. Test: `e2e/field-as-one-template.spec.ts`
- **field-as-one/AC-36** — Given a `Select` in a `Dialog` with `dismissible={false}`, when Escape is pressed on an option, then the dialog does not stop that key, so the browser closes the list (AC-8); on the select itself or on the dialog it does. Test: `src/core/web/ui/dialog-open-list.test.tsx`

**The button inside the field**

- **field-as-one/AC-19** — Given `PasswordInput` and `DateInput` at 375 and 1280 px, then the button lies wholly inside the box of its input, at its end, is at least 44 by 44 px, and the padding of the input at that side is at least the width of the button. Test: `e2e/compound-input-controls.spec.ts`
- **field-as-one/AC-20** — Given a clearable `Combobox` with a value, at 320 and 1280 px, then the cross and the chevron lie inside the input, next to each other without overlap, each at least 44 by 44 px, and the padding of the input is at least their width together. Test: `e2e/field-as-one-template.spec.ts`
- **field-as-one/AC-21** — Given `dir="rtl"` on the document, then the button of `PasswordInput` lies at the left edge of the field. Test: `e2e/field-as-one-template.spec.ts`
- **field-as-one/AC-22** — Given a clearable `Combobox`, then the button with the name `clearLabel` holds an icon and no visible text, and is absent without a value. Test: `src/core/web/ui/combobox-field.test.tsx`
- **field-as-one/AC-23** — Given a value, when the cross is clicked, then the value is empty, the focus is in the input and the list is closed. Test: `e2e/field-as-one-template.spec.ts`
- **field-as-one/AC-24** — Given a value, when Tab reaches the cross and Enter presses it, then the value is empty, the focus is in the input and the list is closed. Test: `e2e/field-as-one-template.spec.ts`
- **field-as-one/AC-25** — Given a closed `Combobox` without focus, when "Show list" is clicked, then the list is open with every option and the focus is in the input; a second click closes it and the focus stays; a third opens it again. Test: `e2e/field-as-one-template.spec.ts`
- **field-as-one/AC-26** — Given a `Combobox`, then the chevron has the core text `showList` as its name in the language of the app, `aria-expanded` that follows the list, `tabindex="-1"` and type `button`. Test: `src/core/web/ui/combobox-field.test.tsx`
- **field-as-one/AC-27** — Given a disabled or a read-only `Combobox` with a value, then the cross and the chevron are disabled and a click changes nothing and opens nothing. Test: `src/core/web/ui/combobox-field.test.tsx`
- **field-as-one/AC-28** — Given a disabled `PasswordInput`, then its button has no fill and no line of its own, and is as faint as the field. Test: `e2e/field-as-one-template.spec.ts`
- **field-as-one/AC-29** — Given `hidden` or `className="hidden"` on `PasswordInput`, `DateInput`, `Combobox` or `Select`, then neither the field nor its icon or button is visible. Test: `e2e/field-as-one-template.spec.ts`
- **field-as-one/AC-30** — Given a browser without `showPicker`, then `DateInput` has no button and no `pe-control`. Test: `src/core/web/ui/date-input-field.test.tsx`
- **field-as-one/AC-31** — Given `ListToolbar` at 1280 px with a filter already chosen, when another option of that filter or another sort order is chosen, then no field of the bar changes its place or width. Test: `e2e/field-as-one-template.spec.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Firefox, or Safari before 27 | the closed field as designed, the open list of the browser itself (AC-16) | n/a |
| ArrowDown or Enter on a closed `Select` (AC-34) | opens the list; on some systems the old one changed the value at once | n/a |
| The mouse rests on one row while the arrows move to another | both rows look active; Enter takes the one with the focus, as the browser does | n/a |
| Tab in an open `Select` (AC-35) | closes the list without a choice, the focus stays on the select | n/a |
| An app puts a width or margin on `className` | it lands on the input, the button stays at the end of the wrapper: put it on an element around the field, as with the file field | n/a |
| A password manager with an icon of its own | it draws over the end of the input and can touch the eye; looked at by hand (Test plan) | n/a |

## Also affects

- **Screens:** sign-in, invitation, own account (`PasswordInput`), the invite dialog and account list (`Select`), every `ListToolbar`, the catalogue with its look adjuster and theme picker. All follow by themselves.
- **Existing tests that change:**
  - `e2e/compound-input-controls.spec.ts`, "compound input fields have a separate button of equal height …": it demands a gap between field and button; now the button is inside (AC-19). Title and `expectCompoundControl` change.
  - `test/ui/fixtures/default-look.txt`: recorded anew with the command in `test/ui/default-look.ts`; the reviewer reads the diff. It must show the `@apply` lines and the parts inside `@supports`; the core has no `@apply` yet.
  - `test/ui/bundle.test.ts`: gets AC-16.
- **Existing tests that must stay green unchanged:** `combobox*.test.tsx`, `form-combobox-field.test.tsx`, `password-input.test.tsx`, `date-input*.test.tsx`, `compound-input-controls.test.tsx`, `list-toolbar*.test.tsx`, `*dialog*.test.tsx`,
  `e2e/ui-collections.spec.ts`, `e2e/input-utilities.spec.ts`, `e2e/login-password-visibility.spec.ts`, `e2e/crooked-parts-template.spec.ts`, `e2e/app-theme*.spec.ts` and every `selectOption`. They find the cross by its name, not by visible text.
- **Living specs:** no criterion text becomes untrue. Of [ui-collections](ui-collections.md) and [datumkiezer-fallback](datumkiezer-fallback.md) every criterion holds, and [app-thema](app-thema.md) AC-20 asks for the new record. The row about `e2e/compound-input-controls.spec.ts` in [kit-and-app-parts](kit-and-app-parts.md) tells what an earlier PR did and stays.
- **Starter:** `e2e/field-as-one-template.spec.ts` goes in the `exclude` of `e2e` in `.kit/starter.json`. `e2e/compound-input-controls.spec.ts` ships and keeps measuring without a value of a theme.
- **Docs:** `docs/ui-input-utilities.md` (button inside instead of 8 px beside it, no filled button), `docs/ui-collections.md` (cross, chevron), `docs/design-system-catalogue.md` (what `Select` does in which browser), and piece 18 of the design track.
- **Catalogue:** the example of `Select` gets a disabled option.
- **API of the kit:** nothing is removed. Changelog fragment `docs/template-changelog.d/claude-styled-select.md`, kind `changed`, with under "When updating":
  - a full language set of the app needs `showList`;
  - `disabled` on an option of a filter that is not searchable now works;
  - a width or margin goes around `PasswordInput`, `DateInput` and `Combobox`, not on `className`;
  - a `Select` in a row that shrinks to its content is as wide as its chosen text: give it a width;
  - an app test that looks for the visible text of the clear button looks for its name;
  - to keep the browser's own list: `select { appearance: none; }` in `src/web/styles/theme.css`. The buttons beside the field do not come back; an app that wants them makes its own component in `src/web/ui`.
- **Checks:** `check:catalog`, `ui:check`, `ratchet`, lint rail `classes-kit`. No migration, policy or permission check.

## Out of scope

- An own calendar, choosing several at once, groups or icons in the options, and a list of our own for browsers without the technique.
- The cross that the browser draws in a search field, and `CopyButton`.
- The rule for whoever designs a screen ("what belongs to one field stands inside it"): it goes into the skill `design` with piece 19.

## Test plan

- The tester writes the new files and the changed test before the build; the criteria name them. `pnpm ui:check` runs the browser tests; `selectOption` in the existing ones proves that forms still work.
- An open list is reachable for Playwright: `getByRole('option')` counts the options open and closed, and clicks one once the list is open.
- The look of the list is read with `getComputedStyle(select, '::picker(select)')` and the check mark with `getComputedStyle(option, '::checkmark')`; both give real values, also the height. Where the list stands follows from the boxes of its
  first and last visible option and the padding. Whether it is open: `select.matches(':open')`.
- Where the catalogue has no such example (AC-9, AC-11, AC-14), the test itself adds options, attributes or a style to a `Select` of the catalogue in the page. No example is added only for a test.
- AC-5, AC-18 and the parts of AC-14 and AC-30 about today's behavior are regression checks: they can pass before the build.
- By hand, by the owner, reported in the PR: a real Android phone and iPhone; Firefox (which can show its own calendar icon beside ours) and Safari; Edge; a password manager on the sign-in screen; the keyboard and a screen reader on one `Select`, on a Mac or Windows.

## Open questions

- **OV-1 ✅ decided** — The browser's own customizable select, no list of our own. Until a browser supports it, its open list looks like the browser's own.
- **OV-2 ✅ decided** — On a phone this list shows too, instead of the list of the phone.
- **OV-3** — How wide are the filters and the sort field above a list on a wide screen? A: one fixed width for all (14rem), so the bar stands still between choices; a longer text is cut off in the closed field. B: as wide as the chosen text, so the
  bar moves with each choice. Recommendation: A, taken in the build; a bar that stands still is calmer and the full text is in the list.
