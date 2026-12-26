---
status: approved # voorstel | goedgekeurd | vervallen — architect of hoofdsessie zet de status in het voorstel, de merge door de eigenaar is het besluit (ADR 0046); gebouwd volgt uit de AC-dekking (ADR 0104)
namespace: schillen
---

# Shells: sidebar and top bar, several per app, and own layouts

Second of three specs for "Designsystem → Appstyling" (owner decisions, 2026-11-15: the template delivers two shells,
sidebar and top bar; layouts can be adapted or newly made per app). See also [app-thema](app-thema.md) and
[stijlladder](stijlladder.md).

Current state: one shell, `AppShell` in `src/core/web/ui/app-shell.tsx` (sidebar with top bar), which the app fills in
`src/web/features/layout/app-layout.tsx`. An app that wants a different layout can only change core (forbidden,
R-ARCH-07) or skip the shell and thereby rebuild skip link, focus after navigation, offline notice, toasts and print style.

Part A is functional UI in core (R-WORK-18): spec, code, tests and user docs in one PR. Part A also touches two
gate paths for the contract test (`.dependency-cruiser.mjs`, `eslint.config.js`); the owner gives that approval with this spec.
Part B adds a check to `gate:fast` and touches the skill `new-screen`: protected paths, risk work with a separate
tester (R-WORK-04).

| Part | Content | ACs |
|---|---|---|
| **A — frame and two shells** | `ShellFrame` with the fixed guarantees, `SidebarShell` (the current shell on the frame) and `TopbarShell`, shell tokens, the contract test, one notification place, examples on `/design-system` | AC-1 to AC-9, AC-15 to AC-19 |
| **B — own shells and several per app** | the check that ties every shell to the contract test, the pattern for a second layout route, section in the golden path | AC-10 to AC-14 |

## Goal

An app chooses a shell per part of the app (sidebar, top bar or an own layout) and keeps, without its own code,
the same accessibility and the same behavior as the existing shell.

## Roles and who sees what

A shell shows navigation that the app already filters per role (`visibleNavItems` with `can()`); the shell itself
authorises nothing. The examples on `/design-system` are behind `guard('design-system:read')`.

## Data changes (with grants)

n/a — no table or migration.

## Routes and error codes

n/a — no API route; the shells are frontend only.

## Integration

n/a — no external service.

## Reuse and UX

**Part A**

- **`ShellFrame`** (new, `src/core/web/ui/shell-frame.tsx`) holds everything every shell has in common and that is now in
  `AppShell`: the skip link as the first Tab stop, exactly one `main` with the target of the skip link, focus to the `h1`
  after a route change (`routeKey`), `OfflineNotice` exactly once above `main`, the light theme when printing and the
  `print:` rules. The frame has named slots: `header`, `nav`, `aside` (optional), `children`. The frame decides no
  layout: the shell does that with layout classes.
- **Focus on a shell change**: one rule. On mount the frame puts the focus on the `h1`, except at the first
  render of the document; in addition, as now, on every change of `routeKey`. This way "login → app" and
  "portal → admin" also get the focus on the `h1`, and on page load it stays where the browser puts it. Today that
  focus is lost, because `useFocusOnRouteChange` in `src/core/web/ui/app-shell.tsx` only reacts to a change within one
  mount.
- **Mechanism**: `ShellSessionProvider` (core, `src/core/web/ui/shell-frame.tsx`; in `src/web/main.tsx` around the router)
  keeps a ref "a screen has already been shown". Not the provider sets it, but the first screen itself: `ShellFrame` and
  `CenteredCard` call `useMarkScreenShown()`. `ShellFrame` passes down an "inside a frame" context; inside a frame,
  with `CenteredCard preview` and without a provider `useMarkScreenShown` does nothing. This way a `CenteredCard` in a shell
  (such as `src/core/web/account/own-account/email-confirm-page.tsx` under `/_app`) cannot set the ref before the frame reads it:
  effects of children run before those of the parent. So only the commit of the first real screen counts as first render,
  even if that comes later than the provider (the guard loads the session async and `AppLayout` renders `null` while it is
  missing, `src/web/features/layout/app-layout.tsx`). The frame reads the ref on its first effect run and records the
  decision ("focus" or "not") in a ref of its own, and then sets the shared ref. Every effect run carries out that recorded
  decision with its own cleanup; this way the extra run of `StrictMode` does not move the focus on the first screen,
  and on a later mount the focus is not lost because the cleanup of the first run cancels it. No
  router state in core UI, no module variable. Without a provider the frame behaves as now: focus only on a
  change of `routeKey`.
- **One notification place** (owner, 2026-11-24): `ToastProvider` renders the notifications itself, once for the whole app,
  after its children, so a notification survives a shell change, except when the signed-in layout goes away or
  another user is signed in: then `AppLayout` clears them (`src/web/session-switch-messages.test.tsx`). The list gets `data-toaster`, so tests can count it
  without a role or `aria-live` that would cause the double announcement from `src/core/web/ui/toast.tsx`. `Toaster` is then internal: no longer exported from
  `src/core/web/ui/toast.tsx` and `src/web/ui/index.ts`. An app that still imports it fails at the typecheck instead
  of silently showing double notifications. The eight tests that now render `<ToastProvider>` plus `<Toaster />` drop that
  second line (reason in the PR, R-TEST-02): `src/core/web/ui/toast.test.tsx`, `src/core/web/ui/toast-effect-timers.test.tsx`,
  `src/core/web/ui/app-shell-print.test.tsx` and five tests in `src/web/features/design-system/`. The toast example on
  `/design-system` stays. Consequence: `/login` and `/uitnodiging` now also show notifications. Notifications always follow
  the theme of the document, also inside a part with its own `ThemeScope` (owner, 2026-11-24).
- **`SidebarShell`**: the current `AppShell`, built on the frame, same props and same behavior. `AppShell` stays as an
  export and points to it, so existing apps need not change anything.
- **`TopbarShell`** (new): no sidebar. From `md`, once the bar is at least 48rem wide, the navigation sits
  horizontally in the top bar, the items on the left, `topbarActions` and the profile menu on the right. If the number of
  items does not fit (more than `TOPBAR_INLINE_ITEMS`, OV-1), the first items are in the bar and the rest in a "Meer" menu.
  Below `md`, or while the bar is narrower than 48rem, the bar shows the menu button with the same sheet as the
  `SidebarShell`. Props equal to `SidebarShell` (`nav`, `userName`, `menuItems`, `topbarActions`, `routeKey`, `children`).
- **Breakpoints in CSS**, no `matchMedia` or width measurement in script (R-WEB-01); the number of items in the bar is
  therefore a fixed number and not a measured width. In addition the bar has a container query with a threshold in `rem`:
  if the bar is narrower than that threshold, it shows the menu button instead of the items. A threshold in `rem` scales
  with the text size, so the bar does not overflow at 200 % text.
- **Shell tokens** (component tokens via the mechanism of the spec app-thema part A, at most six): `--shell-sidebar-width`, `--shell-topbar-height`,
  `--shell-content-max`, `--shell-content-padding`, `--shell-nav-gap`, `--shell-border-width`. The fixed size
  `md:grid-cols-[16rem_1fr]` goes away. Default values equal to now: `--shell-sidebar-width: 16rem`,
  `--shell-topbar-height: 3.5rem` (now `min-h-14`), `--shell-content-max: none`.
- **Content width**: `main` gets `--shell-content-max` as its maximum width, centred; the default is no maximum, so
  the current screens do not change.
- **Existing components**: `Sidebar`, `Topbar`, `NavLink`, `DropdownMenu` (for "Meer" and the profile menu), `Dialog` in
  the shape `sheet`, `OfflineNotice`, `Avatar`. New: `ShellFrame` and `TopbarShell` (reason: the guarantees and the second
  layout do not exist anywhere yet).
- **Examples** (owner, 2026-11-24: real switching): a shell inside a shell is not possible (two `main`, two skip links,
  axe fails). That is why `/design-system` does not show scaled-down shells; instead the whole page switches shell. The tab
  "Schillen" has a choice "Sidebar" / "Topbalk" and a choice "3 items" / "9 items", both in the URL
  (`?schil=topbalk&items=9`, R-WEB-01); `src/web/routes/_app/design-system.tsx` validates them next to `q` and `vak`, with `.catch`
  to the default. On `/design-system` with `schil=topbalk`, `AppLayout` renders the `TopbarShell` instead of
  `SidebarShell`, only if the actor has `design-system:read`; elsewhere, or without that permission, it ignores the parameter.
  The example navigation is in `src/web/features/layout/schil-voorbeeld.ts` (not in `features/design-system`, so the
  catalog stays lazy), with texts in `src/core/web/copy/design-system.ts`. Every item points to a section and keeps the choice
  (`/design-system?schil=topbalk&items=9&vak=formulieren`); the section ids are written out literally, and a test compares
  them with `src/web/features/design-system/vakken.ts`, so the layout does not import from the catalog. In `topbarActions`
  is the link "Gewone navigatie" (to `/design-system` without `schil`), not as a navigation item. This is example data
  (R-WEB-08) and not a second shell of the app: a consequence of the decision "real switching". `SidebarShell` and `ShellFrame`
  are thus also reachable via `AppLayout` (R-UI-07). `TopbarShell` and `SidebarShell` are rendered literally in
  `src/web/features/layout/app-layout.tsx`, because the catalog coverage follows that file; `schil-voorbeeld.ts`
  holds only data.
- **`NavLink` with search parameters**: if `href` has a query, the link is active when the path is equal and every parameter
  from `href` has the same value in the URL; without a query the behavior stays as now (path or subpath). This way exactly
  the chosen section is active in the example navigation, even if it is in "Meer".
- **States**: a shell has no loading, empty or error state of its own; without `nav` items it shows no empty bar or sheet
  but leaves out the navigation.
- **All visible text verbatim**: in `src/core/web/copy/ui.ts` the menu "Meer" and the accessible name of the
  horizontal navigation "Hoofdnavigatie"; in `src/web/features/design-system/vakken.ts` the section "Schillen"; in
  `src/core/web/copy/design-system.ts` the choices "Sidebar", "Topbalk", "3 items", "9 items", the link "Gewone navigatie" and the names of
  the example items. The existing texts of skip link and menu button stay.
- **Contract test** (in part A, because AC-5 and AC-16 use it): core provides `shellContract(Schil, opties)` for Vitest
  (like `fileStorageContract` in the spec bestandsopslag) in `src/core/web/ui/testing.tsx`, following the existing convention
  `<map>/testing.ts`. The first argument is the shell component as an identifier, so `check:schillen` sees statically which
  shell a suite tests; `opties` gives the props and whether a `ShellSessionProvider` with a previously rendered document
  surrounds it. The file imports Vitest and Testing Library and exports no components (fixtures are in
  `*.test.tsx`), so the catalog asks nothing for it. It is not in the barrel; the rule `testing-alleen-in-tests` in
  `.dependency-cruiser.mjs` and the matching list in `eslint.config.js` get this path added, so only test files
  import it. It requires: one `main`; the skip link is the first Tab stop and moves the focus to `main`; after a change
  of `routeKey`, and on a mount after the document has already been rendered, the focus is on the `h1`; at the first render
  the shell does not move the focus, not under `StrictMode` either; `OfflineNotice` is there exactly once; the shell
  renders no notifications (no `[data-toaster]` inside the shell); on `print` navigation and bar are hidden.
- **Focus order and keyboard**: skip link → navigation (in `TopbarShell`: items from left to right, then "Meer") →
  `topbarActions` → profile menu → `main`. "Meer" is a regular `DropdownMenu` (arrow keys, Escape, focus back on the button). The
  active item has `aria-current="page"`, also when it is in "Meer"; then the "Meer" button has the active style.

**Part B**

- **Own shell**: an app builds its own layout in `src/web/ui/` on `ShellFrame` (for example a full screen without
  navigation for a fixed-mounted device, or a shell with a tab bar at the bottom). The app fills the slots and chooses the
  layout with layout classes and shell tokens; the guarantees come from the frame. An own shell is the fifth step of the
  [stijlladder](stijlladder.md) and therefore needs the owner's approval.
- **Terms for the check**: a *layout route* is a route file in `src/web/routes/` whose route id has exactly one
  segment that starts with `_` (`/_app`, `/_portaal`); child routes such as `/_app/account` and the root route (`__root.tsx`)
  are not layout routes. Nested layouts without a path (`/_app/_stap`) deliberately fall outside the check: they belong inside
  the shell of their parent and render no frame of their own. A
  *registered shell* is `SidebarShell`, `TopbarShell`, the export `AppShell`, or a component in `src/web/ui/` that
  renders `ShellFrame` and on which a test runs `shellContract`.
- **Check**: `pnpm check:schillen` (in `gate:fast`) fails if:
  1. a component in a non-test file in `src/core/web/ui/` or `src/web/ui/` renders `ShellFrame` without a test that
     runs `shellContract` on that component;
  2. the component of a layout route, or the layout component it renders, renders no registered shell;
  3. `ShellFrame` is rendered outside `src/core/web/ui/`, `src/web/ui/` and test files.
  Every message names the file and points to the section "Een tweede schil" in the golden path. Failing fixtures: a shell
  without a suite, a suite on another shell, a layout route with a raw `main`, a feature that renders `ShellFrame`.
  Green fixture: the existing child routes under `/_app` do not make the check fail.
- **`ShellFrame` in the catalog** (owner, 2026-11-24): like every UI component the frame is in `src/web/ui/index.ts` and
  is reachable via `AppLayout` (R-UI-07, no exception). That a feature does not use the frame as a shell is guarded by
  point 3 of the check, not by the import boundary.
- **Several shells in one app**: every shell belongs to its own layout route (`src/web/routes/_app.tsx` is the existing one; a
  second is for example `_portaal.tsx`), with its own layout component in `src/web/features/layout/`, its own guard and
  optionally a `ThemeScope` (spec app-thema, part C). An app puts the navigation per shell as its own export in
  `src/web/lib/nav.ts`; the template keeps one list there (`navItems`). The template itself delivers no second layout route,
  shell, navigation list or permission in the app: it makes it possible, proves it with a fixture in a test path, and
  describes how an app builds it.
- **Fixture "two shells"**: `src/web/features/layout/twee-schillen.test.tsx` (new), in the app layer so that it uses the same
  building blocks as the recipe (`guard`, `visibleNavItems`, `navItems` from `#web/lib/nav` for the first shell). The navigation
  list of the second shell is in the test itself. It builds two layout routes in code with `createRootRoute` and `createRoute` in a
  memory router (shape: `src/web/features/design-system/account-links.test.tsx`), so `routeTree`, the catalog and
  `check:schillen` do not see it. The second route uses an existing permission (`accounts:read`), and the themes are
  two fixture themes from the test itself, not the example themes of the app (an app may remove those, lesson #983).
- **Recipe "Een tweede schil"** (new section in `docs/gouden-pad.md`): an app that starts from the template can connect
  without research. The section names in order:
  1. the choice: `SidebarShell`, `TopbarShell` or an own shell on `ShellFrame` in `src/web/ui/` (then first the owner's
     approval, step five of the stijlladder);
  2. for an own shell: a test with `shellContract(MijnSchil, …)`;
  3. the layout route in `src/web/routes/` with an id of one segment that starts with `_` and a `guard()` in `beforeLoad`
     (the guard is guarded by the lint rule `route-guard`, R-WEB-01; that the route renders a registered shell is guarded by
     rule 2 of `check:schillen`; the fixture builds routes in code and does not prove this step);
  4. the permission in `src/shared/permissions.ts` with a test per forbidden role (R-TEST-03), or an existing permission;
  5. the layout component in `src/web/features/layout/` that fills the shell, optionally with a `ThemeScope`;
  6. an own navigation list as an export in `src/web/lib/nav.ts`, filtered with `visibleNavItems`;
  7. an e2e spec with axe at 375 and 1280 px in the shape of `e2e/shell.spec.ts`; `ui:check` runs that spec as well, but
     does not discover a new layout route by itself.
  Each step names the template file whose shape the app copies, and the fixture as a complete example.
  Example names that the app chooses itself are written in the recipe with a placeholder (`src/web/routes/_<naam>.tsx`). The
  recipe stays correct because the test of AC-13 checks every path in the section against the repo, and `check:schillen` and
  `shellContract` enforce the same requirements the recipe names.
- **Findable at the moment it is needed**: the error message of `check:schillen` points to the section in the golden path,
  and the skill `new-screen` asks, for a new screen, which layout route it belongs in and points to the same section for a
  new layout route.

## Copy the shape of

- `src/core/web/ui/app-shell.tsx` — the current shell: skip link, focus to the `h1`, sheet, `usePrintInLightTheme`.
- `src/core/web/ui/app-shell.test.tsx` and `src/core/web/ui/app-shell-print.test.tsx` — the tests that the contract test generalises.
- `src/core/web/ui/sidebar.tsx` and `src/core/web/ui/topbar.tsx` — navigation and bar as separate parts.
- `src/web/features/layout/app-layout.tsx` — the app fills the shell with navigation per role and the profile menu.
- `src/web/routes/_app.tsx` — layout route with guard.
- `src/web/lib/nav.ts` — the navigation list of the app.
- `e2e/shell.spec.ts` — e2e of the shell at 375 and 1280 px.

## Acceptance criteria

**Part A**

- **schillen/AC-1** — Given the existing tests of `AppShell`, then they pass without a change in behavior (only the
  comment that the shell renders the `Toaster` goes along), and the export `AppShell` is the same component as
  `SidebarShell`. Test: `src/core/web/ui/app-shell.test.tsx`
- **schillen/AC-2** — Given `TopbarShell` at 1280 px with three items, then all three are in a `nav` named
  "Hoofdnavigatie" in the bar, and there is no sidebar and no "Meer" button; an item with a long name has that full name as
  its accessible name. Test: `src/core/web/ui/topbar-shell.test.tsx`
- **schillen/AC-3** — Given `TopbarShell` with more than `TOPBAR_INLINE_ITEMS` items, then the first
  `TOPBAR_INLINE_ITEMS` are in the bar and the rest in "Meer", in the same order; if the active item is one from "Meer", then
  that item has `aria-current="page"`. Test: `src/core/web/ui/topbar-shell.test.tsx`
- **schillen/AC-4** — Given `TopbarShell` at 375 px, then the bar shows the menu button and it opens a sheet with all items; a
  click on an item closes the sheet. Test: `e2e/schillen.spec.ts`
- **schillen/AC-5** — Given both shells, then `shellContract` passes on each. Test: `src/core/web/ui/shell-contract.test.tsx`
- **schillen/AC-6** — Given `--shell-sidebar-width`, `--shell-topbar-height` and `--shell-content-max` in `theme.css`, then
  sidebar, bar and `main` have those computed sizes; with the default values the sidebar is 256 px wide, the bar at least
  56 px high and `main` has no maximum width. Test: `e2e/schillen.spec.ts`
- **schillen/AC-7** — Given a shell without `nav` items, then there is no `nav`, no menu button and no empty sheet. Test: `src/core/web/ui/topbar-shell.test.tsx`
- **schillen/AC-8** — Given both shells at 375 and 1280 px, light and dark, then there is no horizontal scroll, axe finds
  nothing, and every item in the bar is at least 44 px high; at 1280 px with `html { font-size: 200% }` (as a fixture stylesheet of the same origin, as in the spec app-thema)
  `TopbarShell` with nine items shows the menu button and there is no horizontal scroll. Test: `e2e/schillen.spec.ts`
- **schillen/AC-9** — Given `/design-system?schil=topbalk&items=9`, then the page is in `TopbarShell` with nine
  example items, exactly one `main` and one skip link, and axe finds nothing; given `?schil=sidebar&items=3`, then in
  `SidebarShell` with three; on another route `schil` changes nothing; after a
  click on an example item `schil` and `items` stay and exactly that item has `aria-current="page"`. Test: `e2e/schillen.spec.ts`
- **schillen/AC-17** — Given the production build, then the entry chunk does not contain the catalog of `/design-system` and
  the bundle fits within `src/web/bundle-budget.ts`. Test: `test/ui/bundle.test.ts`
- **schillen/AC-18** — Given a `NavLink` with `href` `/design-system?vak=formulieren`, then it is active at
  `/design-system?vak=formulieren&schil=topbalk` and not at `/design-system?vak=basis`; without a query in `href` the behavior
  is the same as now. Test: `src/core/web/ui/nav-link.test.tsx`
- **schillen/AC-19** — Given the section ids in `src/web/features/layout/schil-voorbeeld.ts`, then each exists as a section in
  `src/web/features/design-system/vakken.ts`. Test: `src/web/features/layout/schil-voorbeeld.test.ts`
- **schillen/AC-15** — Given `ToastProvider` with a child that switches from `SidebarShell` to `TopbarShell` after a toast,
  then the toast is still visible after the switch and there is exactly one `[data-toaster]`; `Toaster` is no longer an export of
  `src/core/web/ui/toast.tsx` or `src/web/ui/index.ts`. Test: `src/core/web/ui/toast.test.tsx`
- **schillen/AC-16** — Given `ShellSessionProvider` under `StrictMode`: if the shell mounts in a later commit than the
  provider (as after an async guard), also with a `CenteredCard` as a child in the same commit, then the focus stays on
  `body`; given a `CenteredCard` and then a shell, or a
  shell that replaces another, then the focus is on the `h1`; without a provider only on a change of `routeKey`. Test: `src/core/web/ui/shell-contract.test.tsx`

**Part B**

- **schillen/AC-10** — Given an own shell on `ShellFrame` in a fixture, then `shellContract` passes; a fixture that
  leaves out the skip link, renders a second `main` or places `OfflineNotice` once more itself makes the suite fail. Test: `src/core/web/ui/shell-contract.test.tsx`
- **schillen/AC-11** — Given a component with `ShellFrame` without a test with `shellContract`, a suite on another shell,
  or a layout route with a raw `main`, then `pnpm check:schillen` fails, names the file and points to the
  section "Een tweede schil" in the golden path; given the existing child routes under `/_app`, then it passes. Test: `test/rails/check-schillen.test.ts`
- **schillen/AC-12** — Given the fixture `src/web/features/layout/twee-schillen.test.tsx` (new) with two layout routes in a
  memory router, each with its own shell, navigation list and `ThemeScope` with a fixture theme, when the test navigates from one
  route to the other, then the shell and `data-app-theme` on the wrapper change, the focus is on the `h1` and there is
  always exactly one `main`, one `OfflineNotice` and one `[data-toaster]`; and a role without `accounts:read` is refused by the guard of the second route and sees
  no link to it in the first shell. The template app gets no second route or permission. Test: `src/web/features/layout/twee-schillen.test.tsx`
- **schillen/AC-13** — Given the section "Een tweede schil" in `docs/gouden-pad.md`, then it names `ShellFrame`,
  `shellContract`, `src/shared/permissions.ts`, `src/web/features/layout/`, `src/web/lib/nav.ts`, `e2e/shell.spec.ts` and the
  fixture from AC-12, every path in backticks in that section exists (text that starts with `src/`, `e2e/`, `test/`, `docs/` or
  `.claude/` and contains no `<`), and the skill `new-screen` points to it; if a
  reference or path is missing, the test fails. Test: `test/rails/check-schillen.test.ts`
- **schillen/AC-14** — Given a file outside `src/core/web/ui/`, `src/web/ui/` and test files that renders `ShellFrame`,
  then `pnpm check:schillen` fails. Test: `test/rails/check-schillen.test.ts`

## Edge cases

| Situation | Behaviour |
|---|---|
| Long item name in the top bar | does not break and does not push actions aside: the name is cut off with an ellipsis, the full name stays the accessible name |
| Text at 200 % at 1280 px | the container query (threshold in `rem`) shows the menu button as soon as the items no longer fit (AC-8) |
| A shell inside a shell | the contract test fails on two `main` elements |
| Printing from `TopbarShell` | bar and navigation hidden, content at full width, light theme |
| Screens without a shell (`/login`, `/uitnodiging`) | unchanged: `CenteredCard`, no frame; notifications now appear there too, via `ToastProvider` |
| Notification just before a shell change | stays: `ToastProvider` renders the notifications above all shells (AC-15), except when the signed-in layout goes away |
| Logging in and then the app | focus on the `h1` of the first screen in the app (AC-16) |
| First screen after loading, also under `StrictMode` and with a `CenteredCard` in the shell | the shell does not move the focus (AC-16) |
| Notification inside a part with its own `ThemeScope` | follows the theme of the document, not that of the part |
| Change to another layout route | focus on the `h1` of the new screen (AC-16) |

## Also affects

- `docs/framework.md` §7 (shells and frame at R-UI-02), R-WEB-01 (every layout route a guard); `docs/gouden-pad.md`;
  `docs/ui-ux-patterns.md`; `docs/offline-en-print.md` (the notice sits in the frame, no longer in `AppShell`).
- `scripts/kit/gates.mjs` (new check in `gate:fast`: gate path, owner approval), `pnpm check:catalogus`, `pnpm ui:check`.
- `src/web/bundle-budget.ts`: `TopbarShell` is in the start bundle, because `AppLayout` can render it for the catalog
  example (owner's choice: real switching); the increase must fit within the existing budget.
- `src/web/features/layout/app-layout.tsx` (choice of the shell on `/design-system`), `src/web/routes/_app/design-system.tsx`
  (search parameters `schil` and `items`), `src/web/features/design-system/vakken.ts` (section "Schillen"),
  `src/core/web/ui/nav-link.tsx` (active with search parameters), `src/web/main.tsx` (`ShellSessionProvider`),
  `test/ui/bundle.test.ts` (AC-17).
- Notifications: `src/core/web/ui/toast.tsx` (provider renders the notifications, `Toaster` internal, comment at the top),
  `src/web/ui/index.ts` (export removed), the eight tests with `<Toaster />` (reason in the PR), `docs/gouden-pad.md` line 9,
  `.claude/rules/web.md` ("plaatsing van `Toaster`"), `docs/template-changelog.md` (new line: "`Toaster` is geen export
  meer; verwijder een eigen `<Toaster />`"), `docs/roadmap.md` (toast item names the AppShell).
- `.dependency-cruiser.mjs` and `eslint.config.js`: `src/core/web/ui/testing.tsx` at the testing rules (gate paths,
  owner approval with this spec).
- The spec [app-thema](app-thema.md), edge case about the `Toaster`: notifications follow the document theme; is
  adjusted in this PR (already done).
- `package.json` (script `check:schillen`), `src/web/ui/index.ts` (export of `ShellFrame`, `SidebarShell`, `TopbarShell`,
  `ShellSessionProvider`), `src/core/web/ui/centered-card.tsx` (`useMarkScreenShown`),
  `src/web/features/design-system/example-targets.ts` (section layout names `ShellSessionProvider`),
  `src/core/web/copy/ui.ts` (texts "Meer", "Hoofdnavigatie"), `src/web/copy/ui.ts` (choices and example items).
- The skill `new-screen` names the choice of the layout route and points to the recipe (protected path; `.claude/skills/` is
  not writable from the Bash sandbox: Edit in the main session with the owner's approval).
- Order: part A after app-thema part A (the mechanism for component tokens); part B after app-thema part C, because AC-12
  uses `ThemeScope`.

## Out of scope

- A shell with navigation at the bottom, a shell for a fixed-mounted device or a shell with two columns in the content: those
  are an app's own shells on the frame, not part of the template until two apps need the same one (lesson).
- Breadcrumbs and page headers (existing components inside `main`).
- A setting with which an end user chooses the shell.

## Test plan

- Part A: the existing tests of `AppShell` green unchanged; the eight toast tests without their own `<Toaster />` green; the
  focus on a mount, also under `StrictMode`; `NavLink` with search parameters; unit tests for `TopbarShell`; the
  contract test on both; the bundle test; e2e with the text enlargement.
- Part B: failing and green fixtures for the check (R-PRIN-04); the "two shells" fixture as a component test in a
  memory router, so the template app carries no second route or permission; the rails test on the recipe.
- `pnpm gate:fast`, `pnpm ui:check`, `pnpm check:catalogus` and `pnpm ratchet` green; result in the PR.

## Open questions

A question without a recommendation (the owner chooses) blocks `goedgekeurd`; a question with a recommendation may stay. `check-docs` counts every line in this section with the warning sign and "open" (also with U+FE0F or a capital letter, also without a bullet).

- **OV-1** — `TOPBAR_INLINE_ITEMS`, the number of items in the bar before "Meer". Recommendation: five; more does not fit
  reliably at 1280 px next to actions and profile menu, and an app with many items chooses the sidebar.
- **OV-2 ✅ decided** — The template delivers two shells: sidebar and top bar (owner, 2026-11-15).
- **OV-3** — Keep `AppShell` as a name next to `SidebarShell`. Recommendation: yes, as an export that points through; a
  rename forces every existing app into a change at the template update without gain.
- **OV-4** — Whether an own shell always needs owner approval. Recommendation: yes (step five of the stijlladder); a shell
  touches every page below it.
- **OV-5** — Default of `--shell-content-max`. Recommendation: no maximum, so existing screens stay the same; an app
  sets it in its theme.
