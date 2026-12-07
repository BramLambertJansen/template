---
status: approved
namespace: offline-en-print
template: mini
scope: functionele-ui
---

# Offline notice and print styles in the AppShell

## Goal

Every new app from the template reports, without code of its own, that the network drops and comes back, and prints a
screen without navigation, top bar and notifications, with the content at full width in light colours.

## Roles and who sees what

All signed-in users on a screen with the AppShell, whatever their role; no new role, permission or `can()` change.
Screens without the AppShell (`/login`, `/uitnodiging`, CenteredCard) do not show the notice; an app can place
`OfflineNotice` there itself (see "Reuse and UX").

## Routes and error codes

n/a — only existing UI components in `src/core/web/ui` and fixed texts in `src/core/web/copy`; no route, API, permission,
error code, migration, provider or dependency. The notice reads only `navigator.onLine` and the `online` and `offline`
events of `window`; no network request (no ping), no `matchMedia` or `userAgent` (R-WEB-01), no global store.

## Copy the shape of

- `src/core/web/ui/toast.tsx` — status message with `role="status"` without an aria-live container around it, a timer of
  5000 ms like `SUCCESS_MS`, timers cleaned up on unmount; texts from `uiTexts`.
- `src/core/web/ui/notice.tsx` — the colour classes per tone (`warning`, `success`) in one CVA recipe.
- `src/core/web/ui/app-shell.tsx` — place in the shell, skip link, effect with a cleanup function.
- `src/core/web/ui/notice.test.tsx` — shape of a component test on role and text.
- `e2e/shell.spec.ts` — signing in as admin and testing the shell against the real stack.

## Acceptance criteria

Offline notice (`OfflineNotice`, unit tests with simulated `navigator.onLine` and `window` events, fake timers):

- **offline-en-print/AC-1** — Given `navigator.onLine` is `true` on mount, then `OfflineNotice` renders nothing: no element
  with `role="status"`, no text "Je bent offline." and no text "Weer online.".
  Test: `src/core/web/ui/offline-notice.test.tsx`
- **offline-en-print/AC-2** — Given online, when `window` receives an `offline` event (with `navigator.onLine` `false`), then
  there is exactly one element with `role="status"` with the text "Je bent offline. Wijzigingen worden niet opgeslagen tot de
  verbinding terug is." and `document.activeElement` is unchanged. Test: `src/core/web/ui/offline-notice.test.tsx`
- **offline-en-print/AC-3** — Given `navigator.onLine` is `false` on mount, then the offline text is there at once (without
  an event) and "Weer online." does not appear. Test: `src/core/web/ui/offline-notice.test.tsx`
- **offline-en-print/AC-4** — Given offline, when an `online` event arrives, then "Weer online." replaces the offline text in
  the same kind of `role="status"` element; after 4999 ms that text is still there, after 5000 ms `OfflineNotice` renders
  nothing any more. Test: `src/core/web/ui/offline-notice.test.tsx`
- **offline-en-print/AC-5** — Given online without a preceding offline state, when an `online` event arrives (also twice in
  a row), then "Weer online." does not appear. Test: `src/core/web/ui/offline-notice.test.tsx`
- **offline-en-print/AC-6** — Given "Weer online." is shown, when an `offline` event arrives within 5000 ms, then the offline
  text is there at once and is still there after another 5000 ms (the old timer does not remove it). A following `online`
  event starts a new period of 5000 ms. Test: `src/core/web/ui/offline-notice.test.tsx`
- **offline-en-print/AC-7** — Two `offline` events in a row give one element and the offline text once.
  Test: `src/core/web/ui/offline-notice.test.tsx`
- **offline-en-print/AC-8** — After unmount the listeners for `online` and `offline` are removed (spy on
  `removeEventListener` with the same handler) and no timer is running any more (`vi.getTimerCount()` is 0); events after
  that give no React warning. Test: `src/core/web/ui/offline-notice.test.tsx`
- **offline-en-print/AC-9** — The notice contains no button, link or `tabindex`; the offline state has the classes
  `border-warning` and `text-warning`, the recovered state `border-success` and `text-success` (equal to Notice `warning`
  and `success`), and both have the class `print:hidden`. Test: `src/core/web/ui/offline-notice.test.tsx`

AppShell and print styles (component tests on classes, e2e on computed style):

- **offline-en-print/AC-10** — Given the AppShell and an `offline` event, then the notice is in the DOM exactly once, after
  the `header` of the Topbar and before `main`; the skip link "Naar de inhoud" stays the first Tab stop and the notice is no
  Tab stop. Online, the AppShell renders no extra element with `role="status"`.
  Test: `src/core/web/ui/app-shell-print.test.tsx`
- **offline-en-print/AC-11** — In the AppShell the skip link, the `aside` with the Sidebar and the notice have the class
  `print:hidden`; the outer container has `print:block` and `main` has `print:p-0`. Rendered separately, the `header` of
  `Topbar`, the `nav` of `Sidebar` and the outer container of `Toaster` have the class `print:hidden`.
  Test: `src/core/web/ui/app-shell-print.test.tsx`
- **offline-en-print/AC-12** — Given `data-theme="dark"` on `<html>` and the AppShell mounted, when `window` receives a
  `beforeprint` event, then `data-theme` is `light`; after `afterprint` it is `dark` again. The localStorage key `thema` does
  not change in either step. Test: `src/core/web/ui/app-shell-print.test.tsx`
- **offline-en-print/AC-13** — Given `data-theme="light"`, then `beforeprint` and `afterprint` leave `data-theme` at
  `light`. An `afterprint` without a preceding `beforeprint` changes nothing. Unmount between `beforeprint` and `afterprint`
  restores the original theme and removes both listeners. Test: `src/core/web/ui/app-shell-print.test.tsx`
- **offline-en-print/AC-14** — E2e against the real stack, signed in as admin on a screen with the AppShell (1280 px): after
  `context.setOffline(true)` the offline text is visible with role `status`; after `context.setOffline(false)` "Weer online."
  appears. With `page.emulateMedia({ media: 'print' })` and offline, the skip link, `aside`, the Topbar `header`, the notice
  and the toast container have computed `display: none`, and the width of `main` equals the width of `body` (margin 1 px).
  Back to `media: 'screen'` the Topbar is visible again. At 375 px the same print check applies.
  Test: `e2e/offline-en-print.spec.ts`
- **offline-en-print/AC-15** — `OfflineNotice` can be imported from `src/web/ui/index.ts` and is in `example-targets.ts` in
  the example target `example-layout`. Test: `src/web/ui/offline-notice-index.test.ts`

## Reuse and UX

- Existing components: AppShell, Topbar, Sidebar, Toaster (`src/core/web/ui`); the CVA recipe of Notice supplies the colour
  classes (`notice.tsx` exports `noticeVariants` for that; the behaviour of `Notice` does not change). New public component
  `OfflineNotice` in `src/core/web/ui/offline-notice.tsx`, without props; the online hook inside it is not exported. No
  `Notice` inside `OfflineNotice` (that would nest a second `role="status"`).
- Place: the AppShell renders `OfflineNotice` once in the content column, between Topbar and `main`, in the normal flow (not
  `fixed`, not `sticky`): the notice pushes the content down and covers nothing. An app renders `OfflineNotice` itself only
  on screens without the AppShell; not inside the AppShell (it would then appear twice). The user doc says so.
- States of the notice: online (nothing rendered), offline (warning, stays until recovery, cannot be closed), recovered
  (success, 5000 ms, then gone; no pause on hover, it is only information). Loading, empty, error, busy and stale: n/a — the
  notice fetches nothing.
- Print: skip link, sidebar, top bar, toasts and notice disappear; the outer grid becomes `block`, `main` without padding, so
  the content gets the full page width. Light colours: on `beforeprint` the AppShell temporarily sets `data-theme` to `light`
  and on `afterprint` restores the previous theme, without `setTheme` (the stored choice stays). All print classes are in
  `src/core/web/ui`, not in `features/` (R-UI-04). An open mobile menu sheet while printing: out of scope.
- All visible text verbatim (new in `uiTexts` in `src/core/web/copy/ui.ts`):
  - `offline`: "Je bent offline. Wijzigingen worden niet opgeslagen tot de verbinding terug is."
  - `backOnline`: "Weer online."
  - Catalogue text for `example-layout` becomes: "Bekijk de echte navigatie en topbalk rondom deze pagina; open op mobiel het
    hoofdmenu. Zet het netwerk uit (ontwikkelhulpmiddelen, Offline) voor de offlinemelding, of druk af voor de printweergave."
- Focus order and keyboard: the notice is no Tab stop and does not move the focus; the screen reader announces it politely
  through `role="status"`. The skip link stays the first Tab stop. Printing through Ctrl+P / Cmd+P or the browser menu; no
  print button of its own.

## Data changes (with grants)

n/a — no migration, table or grant (see "Routes and error codes").

## Also affects

Source (kit and text):

- `src/core/web/ui/offline-notice.tsx` (new: `OfflineNotice`)
- `src/core/web/ui/app-shell.tsx` (placing the notice, print classes, `beforeprint`/`afterprint`)
- `src/core/web/ui/topbar.tsx`, `src/core/web/ui/sidebar.tsx`, `src/core/web/ui/toast.tsx` (only `print:hidden`)
- `src/core/web/ui/notice.tsx` (only the export of `noticeVariants`)
- `src/core/web/copy/ui.ts` (`offline`, `backOnline`)

Barrel and catalogue:

- `src/web/ui/index.ts` (export `OfflineNotice`)
- `src/web/features/design-system/example-targets.ts` (`OfflineNotice` at `example-layout`, text above)

Tests (new; do not change or skip existing tests):

- `src/core/web/ui/offline-notice.test.tsx` (AC-1 to AC-9)
- `src/core/web/ui/offline-notice-sync.test.tsx` (regression for AC-3/AC-4: read `navigator.onLine` again after attaching
  the listeners)
- `src/core/web/ui/app-shell-print.test.tsx` (AC-10 to AC-13)
- `e2e/offline-en-print.spec.ts` (AC-14)
- `src/web/ui/offline-notice-index.test.ts` (AC-15)

Outside the ACs, as evidence in the PR: `pnpm check:catalogus` green, existing tests (including `app-shell.test.tsx`,
`toast.test.tsx`) unchanged and green, no new dependency, token or stylesheet change.

User doc: `docs/offline-en-print.md` (what the notice does, where you place it yourself, how printing works, ACs to tests).

Checks: `pnpm check:catalogus`, `check-docs` (AC traceability after `gebouwd`), `pnpm ui:check` (375/1280, axe light and
dark), lint/typecheck/format. Not affected: `check:migrations`, `check:secdef`, `test:db`/policies,
`test/security/resources.ts`, permission tests (no resource, route or permission).

If an existing test cannot stay green unchanged, or the build needs another path (stylesheets in `src/core/web/styles`,
tokens, `src/core/web/lib/theme.ts`), the builder stops and reports it; no detour through app code.

## Out of scope

Real connection checking (a ping to the API), a queue or resending of failed changes, a service worker or offline cache,
the template placing the notice on screens without the AppShell, a print button, a print header/footer, page breaks per
component, print styles for Dialog, DataTable scroll regions or the menu sheet, changes to tokens or `src/core/web/styles`.
No roadmap item is ticked off by this.

## Open questions

- **OV-1** — Light colours when printing in the dark theme: (a) `data-theme` temporarily on `light` through
  `beforeprint`/`afterprint` in the AppShell, (b) an `@media print` block in `src/core/web/styles/semantic.css` (outside the
  UI scope of this mini spec), (c) do nothing (light text on white paper). Recommendation: (a); it stays within
  `src/core/web/ui`, does not touch the stored choice and works with Ctrl+P. Drawback: a print preview with `emulateMedia`
  fires no `beforeprint`, so AC-12 tests the events and AC-14 only the layout.
- **OV-2** — Place of the notice: (a) in the flow below the Topbar, (b) `sticky` at the top, (c) `fixed` at the bottom like
  toasts. Recommendation: (a); it covers no content and needs no new z-layer. Someone who has scrolled far does hear the notice
  through `role="status"` but only sees it at the top.
- **OV-3** — Duration of "Weer online.": Recommendation: 5000 ms, equal to a success toast.
