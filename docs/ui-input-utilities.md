# PasswordInput, Breadcrumbs, CopyButton and DateInput

The four components are available via `src/web/ui/index.ts`. The reachable examples and search targets are on
`/design-system`. This extension adds no dependency, API route, permission or migration.

`PasswordInput` and `DateInput` combine an input field with a separate icon button on the right: both 44 px high, with
8 px spacing. The input field fills the remaining width; the button keeps its touch target, also on narrow screens.

- `PasswordInput` builds on Input and Button. The field starts masked; a fixed button name and `aria-pressed` indicate
  the visibility. `id`, ref, value, autocomplete, blur and error attributes stay on the same input element.
  The eye button gets its accessible name via hidden text, so the password label points only at the field.
  `visibilityLabel` can replace the default text “Wachtwoord tonen”. Disabled also disables the toggle.
  The visibility is local and disappears on unmount; a form reset clears the value via RHF. The sign-in screen uses
  this component while keeping the existing behavior (`src/core/web/account/login/login-page.tsx`).
- `DateInput` uses Input with `type="date"`. The browser takes care of the date display and calendar; form values are
  `YYYY-MM-DD` or an empty string. There is no conversion to Date, UTC or Europe/Amsterdam. Pass `min`, `max`, `step`,
  disabled and readOnly where needed. Validation in Form stays with the zod schema; native limits do not replace it.
  The extra calendar button uses `showPicker()` when the function is available; the built-in calendar icon is then
  hidden.
  If the function is missing or the call is refused, the native calendar control stays visible and the field can be
  filled in by hand. Disabled and readOnly disable the
  calendar button. `pickerLabel` can replace the accessible default name “Kalender openen”.
- `Breadcrumbs` receives ancestors as `items` with a stable `id`, `label` and internal `href`, plus `currentPage`.
  NavLink takes care of router navigation and native modifier clicks. Only the current page has `aria-current="page"`
  and is text. Without ancestors only that page remains. `label` names the navigation (default “Kruimelpad”).
  The account link in the catalog example opens the existing account page at `/admin/accounts`.
- `CopyButton` writes `value` via the Clipboard API exclusively after activation. While waiting, the button refuses
  double actions and keeps focus. “Gekopieerd.” only appears after success, via a live status. On refusal or a
  missing API an alert follows: “Kopiëren is niet gelukt. Selecteer en kopieer de tekst zelf.” The app keeps the source
  text visible; there is no automatic retry, stale success message for a changed value or hidden fallback.
  `label`, `copiedLabel` and `errorLabel` can be changed. The browser requires a secure context and clipboard
  permission.

Use both input fields inside the existing Form/FormField binding. No new recipes are needed: focus ring,
touch targets and colors follow Input, Button and NavLink. Sources: `src/core/web/ui/password-input.tsx`,
`date-input.tsx`, `breadcrumbs.tsx`, `copy-button.tsx`; texts in `src/core/web/copy/ui.en.ts` and `ui.nl.ts`, read with `useUiTexts()`.

Behavior tests are next to the components; `input-utilities-form.test.tsx` checks the real RHF binding, payload,
validation, error focus and reset. `e2e/input-utilities.spec.ts` checks the real stack at 375/1280 px, light/dark,
native input, clipboard, router navigation, CSP and axe. The existing `e2e/login-password-visibility.spec.ts` stays
unchanged as a regression check. `compound-input-controls.test.tsx` covers the password selection, calendar button,
locking and fallback;
`e2e/compound-input-controls.spec.ts` measures height, alignment and spacing at both screen widths and in both themes.
Test coverage is not a passing check result; that is reported when the work is shipped.

## Showing the password at sign-in

On `/login`, **Wachtwoord tonen** temporarily makes the entered password visible; activating it again masks it again.
The field starts masked and keeps its value and autocomplete setting when switching. Automatic capitalisation,
autocorrect and spell check are off for this field, also with visible input.

The Button is a toggle with a fixed name, `aria-pressed` for the state and `aria-controls` pointing to the field; this
combination is in `PasswordInput` (`src/core/web/ui/password-input.tsx`). The active variant also makes the state
visually recognisable. The button works with mouse, Enter and Space and does not submit the form; Enter in the field
still signs in, also with visible characters.

The visibility stays only in the memory of the sign-in form; after a reload the form starts masked again. This changes
no authentication, validation or MFA rules
and introduces no route, permission or storage. `e2e/login-password-visibility.spec.ts` checks against the real stack at
375 and 1280 px: masked by default, show/hide while keeping input, keyboard operation without submit, accessible
toggle, no horizontal overflow, axe, reload and one successful sign-in via Enter with a visible password.
