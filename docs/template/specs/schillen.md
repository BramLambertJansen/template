---
status: approved # proposed | approved | withdrawn — the architect or the main session sets the status in the proposal, the owner's merge is the decision (ADR 0046); built follows from the AC coverage (ADR 0104)
namespace: schillen
---

# Shells: sidebar and top bar, several per app, and own layouts

Second of three specs for "Designsystem → Appstyling" (owner decisions, 2026-11-15: the template delivers two shells,
sidebar and top bar; layouts can be adapted or newly made per app). See also [app-thema](app-thema.md) and
[style-book](style-book.md).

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
| **C — the menu on top or on the side** | the choice of an app, the side menu that collapses, with groups, counters and the profile at the bottom, the top menu that stays in view | AC-20 to AC-31 |
| **D — the bottom menu on a phone** | one bar at the bottom for both menus, in place of the menu button; the list "More" from below; the room it takes | AC-32 to AC-57 |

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
- **`SidebarShell`**: the current `AppShell`, built on the frame, same props and same behavior; part C later moves
  its bar into the column from `md`. `AppShell` stays as an export and points to it, so existing apps need not change anything.
- **`TopbarShell`** (new): no sidebar. From `md`, once the bar is at least 48rem wide, the navigation sits
  horizontally in the top bar, the items in the middle (part C), `topbarActions` and the profile menu on the right. If the number of
  items does not fit (more than `inlineItems`, by default `TOPBAR_INLINE_ITEMS`, OV-1; spec [app-thema](app-thema.md), part E),
  the first items are in the bar and the rest in a "Meer" menu.
  Below `md`, or while the bar is narrower than 48rem, the bar shows the menu button with the same sheet as the
  `SidebarShell`, except where the bottom menu takes its place (part D). Props equal to `SidebarShell` (`nav`, `userName`, `menuItems`, `topbarActions`, `routeKey`, `children`), plus `inlineItems`.
- **Breakpoints in CSS**, no `matchMedia` or width measurement in script (R-WEB-01); the number of items in the bar is
  therefore a fixed number and not a measured width. In addition the bar has a container query with a threshold in `rem`:
  if the bar is narrower than that threshold, it shows the menu button instead of the items. A threshold in `rem` scales
  with the text size, so the bar does not overflow at 200 % text.
- **Shell tokens** (component tokens via the mechanism of the spec app-thema part A, at most six): `--shell-sidebar-width`, `--shell-topbar-height`,
  `--shell-content-max`, `--shell-content-padding`, `--shell-nav-gap`, `--shell-border-width`; part C adds a seventh (at most ten now, R-UI-01). The fixed size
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
  (`?schil=topbalk&items=9`, R-WEB-01); `src/web/routes/_app/design-system.tsx` validates them next to `q` and `vak` (`src/core/web/lib/shell-search.ts`), with `.catch`
  to the default. On `/design-system` with `schil=topbalk`, `AppLayout` renders the `TopbarShell` instead of
  `SidebarShell`, only if the actor has `design-system:read`; elsewhere, or without that permission, it ignores the parameter.
  The example navigation is in `src/web/features/layout/shell-example.ts` (not in `features/design-system`, so the
  catalog stays lazy), with texts in `src/core/web/copy/design-system.ts`. Every item points to a section and keeps the choice
  (`/design-system?schil=topbalk&items=9&vak=formulieren`); the section ids are written out literally, and a test compares
  them with `src/web/features/design-system/sections.ts`, so the layout does not import from the catalog. In `topbarActions`
  is the link "Gewone navigatie" (to `/design-system` without `schil`), not as a navigation item. This is example data
  (R-WEB-08) and not a second shell of the app: a consequence of the decision "real switching". `SidebarShell` and `ShellFrame`
  are thus also reachable via `AppLayout` (R-UI-07). `TopbarShell` and `SidebarShell` are rendered literally in
  `src/web/features/layout/app-layout.tsx`, because the catalog coverage follows that file; `shell-example.ts`
  holds only data.
- **`NavLink` with search parameters**: if `href` has a query, the link is active when the path is equal and every parameter
  from `href` has the same value in the URL; without a query the behavior stays as now (path or subpath). This way exactly
  the chosen section is active in the example navigation, even if it is in "Meer".
- **States**: a shell has no loading, empty or error state of its own; without `nav` items it shows no empty bar or sheet
  but leaves out the navigation.
- **All visible text verbatim**: in `src/core/web/copy/ui.ts` the menu "Meer" and the accessible name of the
  horizontal navigation "Hoofdnavigatie"; in `src/web/features/design-system/sections.ts` the section "Schillen"; in
  `src/core/web/copy/design-system.ts` the choices "Sidebar", "Topbalk", "3 items", "9 items", the link "Gewone navigatie" and the names of
  the example items. The existing texts of skip link and menu button stay.
- **Contract test** (in part A, because AC-5 and AC-16 use it): core provides `shellContract(Shell, opties)` for Vitest
  (like `fileStorageContract` in the spec bestandsopslag) in `src/core/web/ui/testing.tsx`, following the existing convention
  `<map>/testing.ts`. The first argument is the shell component as an identifier, so `check:shells` sees statically which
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
  navigation for a fixed-mounted device, or a shell with two columns in the content). The app fills the slots and chooses the
  layout with layout classes and shell tokens; the guarantees come from the frame. An own shell is an own component
  with a row in the [style book](style-book.md), and as the whole layout of an app it needs the owner's approval.
- **Terms for the check**: a *layout route* is a route file in `src/web/routes/` whose route id has exactly one
  segment that starts with `_` (`/_app`, `/_portaal`); child routes such as `/_app/account` and the root route (`__root.tsx`)
  are not layout routes. Nested layouts without a path (`/_app/_stap`) deliberately fall outside the check: they belong inside
  the shell of their parent and render no frame of their own. A
  *registered shell* is `SidebarShell`, `TopbarShell`, the export `AppShell`, or a component in `src/web/ui/` that
  renders `ShellFrame` and on which a test runs `shellContract`.
- **Check**: `pnpm check:shells` (in `gate:fast`) fails if:
  1. a component in a non-test file in `src/core/web/ui/` or `src/web/ui/` renders `ShellFrame` without a test that
     runs `shellContract` on that component;
  2. the component of a layout route, or the layout component it renders, renders no registered shell;
  3. `ShellFrame` is rendered outside `src/core/web/ui/`, `src/web/ui/` and test files.
  Every message names the file and points to the section "A second shell" in the golden path. Failing fixtures: a shell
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
- **Fixture "two shells"**: `src/web/features/layout/two-shells.test.tsx` (new), in the app layer so that it uses the same
  building blocks as the recipe (`guard`, `visibleNavItems`, `navItems` from `#web/lib/nav` for the first shell). The navigation
  list of the second shell is in the test itself. It builds two layout routes in code with `createRootRoute` and `createRoute` in a
  memory router (shape: `src/web/features/design-system/account-links.test.tsx`), so `routeTree`, the catalog and
  `check:shells` do not see it. The second route uses an existing permission (`accounts:read`), and the themes are
  two fixture themes from the test itself, not the example theme of the app (an app may remove it, lesson #983).
- **Recipe "A second shell"** (new section in `docs/golden-path.md`): an app that starts from the template can connect
  without research. The section names in order:
  1. the choice: `SidebarShell`, `TopbarShell` or an own shell on `ShellFrame` in `src/web/ui/` (then first the owner's
     approval);
  2. for an own shell: a test with `shellContract(MijnSchil, …)`;
  3. the layout route in `src/web/routes/` with an id of one segment that starts with `_` and a `guard()` in `beforeLoad`
     (the guard is guarded by the lint rule `route-guard`, R-WEB-01; that the route renders a registered shell is guarded by
     rule 2 of `check:shells`; the fixture builds routes in code and does not prove this step);
  4. the permission in `src/shared/permissions.ts` with a test per forbidden role (R-TEST-03), or an existing permission;
  5. the layout component in `src/web/features/layout/` that fills the shell, optionally with a `ThemeScope`;
  6. an own navigation list as an export in `src/web/lib/nav.ts`, filtered with `visibleNavItems`;
  7. an e2e spec with axe at 375 and 1280 px in the shape of `e2e/shell.spec.ts`; `ui:check` runs that spec as well, but
     does not discover a new layout route by itself.
  Each step names the template file whose shape the app copies, and the fixture as a complete example.
  Example names that the app chooses itself are written in the recipe with a placeholder (`src/web/routes/_<naam>.tsx`). The
  recipe stays correct because the test of AC-13 checks every path in the section against the repo, and `check:shells` and
  `shellContract` enforce the same requirements the recipe names.
- **Findable at the moment it is needed**: the error message of `check:shells` points to the section in the golden path,
  and the skill `new-screen` asks, for a new screen, which layout route it belongs in and points to the same section for a
  new layout route.

**Part C** (piece 8 of the design track; both menus keep the props and the guarantees of parts A and B)

- **The choice**: an app sets `menuPlace: 'side' | 'top'` in `src/web/lib/nav.ts`; `AppLayout` renders `SidebarShell` or
  `TopbarShell` with the same `navItems`. The template and a new app start with `top`. No screen file knows the menu, and no test of the template
  pins it: a test of a screen finds the main menu through one helper for both names, a test of one shell asks for it with
  `?schil=`. An existing app gets the new column with the update; `menuPlace`, `appName`, `group` and `counter` it adds by hand,
  because `src/web/lib/nav.ts` and `app-layout.tsx` are its own (steps in the changelog). Which one fits, and how to switch, is a section in the golden path; the choice gets a line in the
  style book of the app.
- **One list for both menus**: `NavItem` gets two optional fields. `group` is the heading an item belongs to. `counter` is
  `{ value, label }`: `label` says what is counted ("2 almost empty") and is part of the accessible name of the link; a value
  of 0 or less shows nothing, above 99 it shows "99+" while `label` keeps the real number. An app fills `counter` in its layout from a query.
- **Groups**: the side menu shows first the items without a group, then each group in the order in which it first appears, with
  its heading; the group is a `role="group"` named by that heading. The top menu has no headings and keeps the order of the list.
- **Column of the side menu** (from `md`): app name, items, collapse button, actions and profile menu. `ShellFrame` gets the
  option `headerInColumn`: `aside` and `header` then stand together in one wrapper before the content. The header is thus rendered once: a bar
  above the content on a narrow screen, the bottom of the column from `md`. The column stays in view, is as high as the
  window, and only its list of items scrolls; in a window lower than 40rem the column scrolls as a whole. The wrapper is hidden when printing, and
  `header` stands outside `aside`, so it stays the banner. Focus order: skip link, items, collapse button, actions, profile menu, `main`.
- **Collapse**: a button in the column, "Collapse menu" with `aria-expanded`; collapsed it is called "Expand menu". The choice is stored in this
  browser (`localStorage`, key `menu-collapsed`, next to the shell in `src/core/web/ui/`, shape of `src/core/web/lib/theme.ts`) and holds without storage until the page
  reloads. It is a preference like dark mode, so not in the URL. Collapsed, an item shows its icon, or the first letter of its name without
  one; the name stays the accessible name and shows as a tip on hover and on keyboard focus, and so does "Expand menu" at its button. The tip stays while the pointer is on it,
  Escape hides it without moving the focus. Scrolling hides a tip of the pointer; a tip of the focus moves along with its item. Its place is computed
  from the item (a computed `style`, which the rail and the CSP allow). `topbarActions` are hidden while collapsed, because an app may
  put a wide button there; the profile menu stays. Without items there is no collapse button and the column is never collapsed. The sheet on a narrow
  screen is never collapsed.
- **Top menu**: at most `inlineItems` items (by default `TOPBAR_INLINE_ITEMS`), the rest under "More" (AC-3 stays). The bar stays in view from `md` in a
  window at least 40rem high; a focused element never ends up behind it (`scroll-padding`, which follows the real height of the bar). The page color stands opaque behind the
  whole height of the bar and fades only below it, so the app name keeps its contrast. The items stand on a slightly
  see-through surface (`--shell-glass-opacity`, spec [app-thema](app-thema.md), part E): at most so see-through that text on it reaches 4.5 on any color behind it; opaque where the browser cannot blur,
  when the user asks for less transparency, and in high contrast mode. Actions and profile menu stand together on one pill of that surface, so
  each button keeps the background the app gave it. The color, text, focus ring and rounding of the row of items are `--menu-bg`, `--menu-fg`, `--menu-ring` and `--shell-menu-radius`, and under the pointer items, "More" and the collapse button have the `--sidebar-accent` pair ([app-thema](app-thema.md), part F); the pill with the actions keeps `--popover`.
- **App name**: optional prop `appName` in `ShellProps`: at the top of the side menu, in its narrow bar (without the tile), at the start of the top bar and above the items in the sheet (`src/core/web/ui/shell-menu.tsx:79`). No heading. `AppLayout` passes `APP_NAME`.
  It is a link to the start screen: `/`, or the optional prop `homeHref` (`src/core/web/ui/shell-frame.tsx:255`), at least 44 px by 44 px with a focus ring, outside the `nav` and without `aria-current`; its accessible name is "(name), to the start screen" (`homeLink` in the language sets). A click follows the router, so unsaved input asks first and a sheet closes. Without menu items the narrow bar still shows it.
  In the top bar the name gives way before the labels of the items; where the bar shows its items but is narrower than 56rem, only the tile with the first letter shows and the name stays for screen readers.
- **Current page**: one look in every menu, `--menu-current-fill`, `--menu-current-fg` and `--menu-current-font-weight` with the rounding `--button-chosen-radius`; by default that of the primary button in the weight of the other items ([app-thema](app-thema.md), part F). Who asks for more contrast sees an edge around it. The counter on the icon of a collapsed item uses the
  warning pair, because white on the orange of the design reaches only 3.9.
- **Narrow screen**: the bottom menu of part D; where it does not show, the menu button with the sheet, with groups and counters. The name of the app stands at the top in both cases (above). The bar does not overlap at 320 px: the name is cut off with an ellipsis, and the actions wrap to a next line when they do not fit beside the button and the name.
- **Texts** in `src/core/web/copy`: "Collapse menu" / "Menu inklappen", "Expand menu" / "Menu uitklappen".
- **Tokens**: `--shell-sidebar-collapsed-width: 4.5rem`.
- **Example**: the choices of 3 and 9 items on `/design-system` stay as they are; a third choice `items=groups` shows nine items with groups and
  counters, only through the URL: the switch on the page also goes to existing apps, which do not have its text. `e2e/shells.spec.ts` also runs in existing apps, whose example data is their own, so it does not use the third choice; `e2e/menu-template.spec.ts` does.
  Its texts are in `src/web/copy/ui.en.ts` and `ui.nl.ts`.
- **Counter under "More"**: `MenuItem` gets the same optional `counter`.

**Part D** (piece 13a of the design track; route full: no auth, right, data or skill, but a mechanism under every screen. The owner said yes on 2027-01-02 to: four places at most, or three and "More"; "More" slides a list open from below; name of the app and profile stay at the top; out of the way while typing; nothing changes on the computer)

- **Where**: both shells show the bar in a window from 20rem up to `md` wide and at least 24rem high; there the menu button is hidden. Everywhere else the button
  and its sheet stay as they are: a phone on its side, 400 % zoom, a phone with a doubled text size in the browser (375 px is then under 12rem), and a top bar narrower than 48rem from `md` up.
  One custom variant `bottom-menu` in `src/core/web/styles/index.css` holds the condition, as `@media screen and …`, so it is off in print. The bar is `hidden` and shows
  with the variant; the button hides with the same variant. No second, negated condition: the two cannot drift apart. CSS only, no `matchMedia`.
- **The bar**: `shellBottomMenu({ nav, label })` in `src/core/web/ui/bottom-menu.tsx`, a plain function as in `shell-menu.tsx`; both shells pass it to the slot `nav` of `ShellFrame`, next to the sheet.
  The outer box carries `data-bottom-menu` and the class `print:hidden` (`shellContract` asks for it), lies fixed at the bottom on the layer `z-sticky`, lets clicks through and draws the fade (`--background` to transparent). In it stands the `nav`: utility `glass`, rounding `--shell-menu-radius`, 14 px from the sides, 16 px from the bottom
  and 6 px around the places, with equal columns. These distances follow `--bottom-menu-gap` (16px by default); with `0px` the bar fills the bottom edge in the same room ([app-thema](app-thema.md), part F). They are px in utilities in `index.css`, as in the room below, and no spacing classes: those follow `--density-space`. Without items nothing is rendered.
- **Places**: four items or fewer: all. More: the first three of `nav` and "More". The order of `navItems` decides, also in the side menu with groups. A place is a `NavLink` with the icon above the label, or the first letter of the name without an icon
  (shared with the collapsed column: `nav-item.tsx`). The counter stands on the icon (`navCounter` with `corner`). The label is 14 px on one line and is cut off with an ellipsis; the full name and the label of the counter are the accessible name.
  "More" is a ghost `Button` with the icon `Ellipsis` and `aria-haspopup="dialog"`; it looks like the current page (`data-active`, as in the top menu) when its list holds that page. It shows no counter, as in the top menu.
- **The list "More"**: `Dialog` gets the variant `sheet-bottom`: full width, against the bottom, as high as its content and at most the window less 3rem, top corners `--dialog-radius`, a 1 px edge on top, the transitions and the backdrop click of `sheet`. Its head stays, the list scrolls:
  the `dialog` itself is the column with the maximum height, only while it is open (the `h-full` of `sheet` does nothing in a window as high as its content). It stands beside the box with `data-bottom-menu`, never in it: the box disappears when the phone turns, and it lets clicks through.
  Inside stands `Sidebar` with the items that are not in the bar. The title is "More". It closes on a click on an item, Escape, the backdrop and "Close", with the focus back on "More"; when the item changes the path, `ShellFrame` then moves it to the `h1`.
  `MenuSheet` is reused for it, with the variant written as a literal, so that `check:catalog` sees it. No handle and no dragging.
- **Landmark and focus order**: skip link, header, `main`, footer, bar: the bar is last in the document, as it is last on the screen. One main menu is in the accessibility tree at a time. In a test without CSS both are found.
  That is why the bar takes the name the other menu of its shell does not have: "Main navigation" in `SidebarShell`, "Main menu" in `TopbarShell`. A test that asks for one menu by its name still finds one; a test that asks for the absence of the other name does not hold any more. `mainMenu(page)` finds the bar.
  While "More" is open `mainMenu(page)` finds two: Playwright also counts the bar behind the window, which a screen reader does not reach (tried in Chromium). Such a test looks inside the dialog.
- **The room it takes**: a variable `--bottom-menu-room` on `:root`, `0px` by default. With the variant, and only with `:root:has([data-bottom-menu])`, it is `max(var(--shell-bottom-menu-height), var(--control-h) + 12px) + 28px`: the bar, 16 px under it and 12 px above it. A `--bottom-menu-gap` above 16px and the safe area of the phone (0 unless the page asks for the whole screen) come on top ([app-thema](app-thema.md), part F). The bar takes its height from it (the room less what lies above and under the bar), so the two cannot differ. It is no component token: nobody sets it. It is added to:
  the bottom padding of the content column of `ShellFrame` (end of the content, footer); `scroll-padding-bottom` of the page, only under the same condition, so that it never stands in the way of a rule of an app, and also on top of `--bottom-bar-height`; the bottom of `BulkActions` with `placement="bottom"`; the bottom of `[data-toaster]`.
  With `BulkActions` on the page the messages stand at the larger of `--bottom-bar-room` and 1rem plus the room: once that bar has scrolled to the upper half, its own room is only 0.75rem (`src/core/web/ui/bulk-actions.tsx:117`). An own shell on `ShellFrame` has no bar, so its room is `0px` and nothing changes.
- **While typing**: where the main pointer is a finger (`pointer: coarse`), the bar slides out of view as long as a `textarea` or an `input` that opens a keyboard has the focus (every type except `checkbox`, `radio`, `file`, `range`, `color`, `button`, `submit`, `reset` and `image`): `:has(…:focus)` in `index.css`, no script. It moves (`translate`) and is not removed, so Tab from
  the last field still reaches it and then it is back. Its room stays, so nothing jumps. The low window alone does not do this: a tall phone whose page gets lower by a keyboard of about 300 px keeps more than 24rem.
  With a mouse the bar stays: there is no keyboard on the screen, and a bar that returns on the press of a button would catch the release.
- **Token**: `--shell-bottom-menu-height: 4rem`, the ninth of at most ten for the shell. The bar is never lower than a control (`--control-h`, at least 44 px) plus its own 12 px, so a place always fits in it. An app changes the rest through the values `--bottom-menu-*`, `--menu-*` and `--shell-menu-radius` ([app-thema](app-thema.md), part F), which by default follow `--popover` (surface),
  `--button-radius` (shape) and `--primary` (current page), and through `--dialog-radius` (list), `--background` (fade) and `--shell-glass-opacity`, which counts for both menus.
- **Texts**: no new ones in the shells; `more`, `mainMenu`, `mainNavigation` and `close` in `src/core/web/copy` exist. On `/design-system` two change. "Navigation and layout": "The main menu, profile menu and theme switch around this page are the real components; on a phone the main menu stands at the bottom, and where it does not show Open menu opens it."
  The line of `Dialog` in the list of components: "Open the dialog. The sheets open with Open menu and, on a phone with more than four items, with More in the main menu."
- **Bundle**: the shells are in the chunk of the layout behind the sign-in. Measured, gzipped: a screen in the shell grows by about 1 kB, the start bundle from 178.96 to 179.10 kB (limit 180), the CSS by 0.6 kB. What keeps it small: no second dialog component, `MenuSheet`,
  `Sidebar`, `NavLink` and the corner counter reused, no measuring script. Above 180 `test/ui/bundle-budget.test.ts` is red: first shorten within this design, else stop and ask the owner; the builder does not raise the limit.

| Part | Source | Component | File |
|---|---|---|---|
| Bar at the bottom | new: no component stays at the bottom with links; `TopbarNav` is nearest, but stands in a container inside the header, with other places | `BottomMenu` (private) | `src/core/web/ui/bottom-menu.tsx` |
| Place | reused | `NavLink`, `navCounter` | `src/core/web/ui/nav-link.tsx`, `nav-counter.tsx` |
| Icon or first letter | adapted: taken out of the collapsed item | `nav-item.tsx` | `src/core/web/ui/nav-item.tsx` |
| "More" | reused | `Button` | `src/core/web/ui/button.tsx` |
| Window from below | adapted: variant `sheet-bottom` | `Dialog`, `MenuSheet` | `src/core/web/ui/dialog.tsx`, `shell-menu.tsx` |
| List in it | reused | `Sidebar` | `src/core/web/ui/sidebar.tsx` |
| Bar with chosen rows | adapted: stands above the menu | `BulkActions` | `src/core/web/ui/bulk-actions.tsx` |

## Copy the shape of

- `src/core/web/ui/app-shell.tsx` — the current shell: skip link, focus to the `h1`, sheet, `usePrintInLightTheme`.
- `src/core/web/ui/app-shell.test.tsx` and `src/core/web/ui/app-shell-print.test.tsx` — the tests that the contract test generalises.
- `src/core/web/ui/sidebar.tsx` and `src/core/web/ui/topbar.tsx` — navigation and bar as separate parts.
- `src/web/features/layout/app-layout.tsx` — the app fills the shell with navigation per role and the profile menu.
- `src/web/routes/_app.tsx` — layout route with guard.
- `src/web/lib/nav.ts` — the navigation list of the app.
- `e2e/shell.spec.ts` — e2e of the shell at 375 and 1280 px.
- `src/core/web/ui/topbar-shell.tsx` — part D: a place and "More" that look like the current page.
- `src/core/web/ui/shell-menu.tsx` — part D: plain functions with private components, and the sheet.
- `e2e/trial-screen.spec.ts` — part D: nothing with focus under a bar, messages above it.

## Acceptance criteria

**Part A**

- **schillen/AC-1** — Given the existing tests of `AppShell`, then they pass without a change in behavior (only the
  comment that the shell renders the `Toaster` goes along), and the export `AppShell` is the same component as
  `SidebarShell`. Test: `src/core/web/ui/app-shell.test.tsx`
- **schillen/AC-2** — Given `TopbarShell` at 1280 px with three items, then all three are in a `nav` named
  "Hoofdnavigatie" in the bar, and there is no sidebar and no "Meer" button; an item with a long name has that full name as
  its accessible name. Test: `src/core/web/ui/topbar-shell.test.tsx`
- **schillen/AC-3** — Given `TopbarShell` without `inlineItems` and with more than `TOPBAR_INLINE_ITEMS` items, then the first
  `TOPBAR_INLINE_ITEMS` are in the bar and the rest in "Meer", in the same order; if the active item is one from "Meer", then
  that item has `aria-current="page"`. Test: `src/core/web/ui/topbar-shell.test.tsx`
- **schillen/AC-4** — Given `TopbarShell` in a window of 667 x 375 px (a phone on its side), then the bar shows the menu button and it opens a sheet with all items; a
  click on an item closes the sheet. Test: `e2e/shells.spec.ts`
- **schillen/AC-5** — Given both shells, then `shellContract` passes on each. Test: `src/core/web/ui/shell-contract.test.tsx`
- **schillen/AC-6** — Given `--shell-sidebar-width`, `--shell-topbar-height` and `--shell-content-max` in `theme.css`, then
  sidebar, bar and `main` have those computed sizes; with the default values the sidebar is 256 px wide, the bar at least
  56 px high and `main` has no maximum width. Test: `e2e/shells.spec.ts`
- **schillen/AC-7** — Given a shell without `nav` items, then there is no `nav`, no menu button, no bottom menu and no empty sheet. Test: `src/core/web/ui/topbar-shell.test.tsx`
- **schillen/AC-8** — Given both shells at 375 and 1280 px, light and dark, then there is no horizontal scroll, axe finds
  nothing, and every item in the bar is at least 44 px high; at 1280 px with `html { font-size: 200% }` (as a fixture stylesheet of the same origin, as in the spec app-thema)
  `TopbarShell` with nine items shows the menu button and there is no horizontal scroll. Test: `e2e/shells.spec.ts`
- **schillen/AC-9** — Given `/design-system?schil=topbalk&items=9`, then the page is in `TopbarShell` with nine
  example items, exactly one `main` and one skip link, and axe finds nothing; given `?schil=sidebar&items=3`, then in
  `SidebarShell` with three; on another route `schil` changes nothing; after a
  click on an example item `schil` and `items` stay and exactly that item has `aria-current="page"`. Test: `e2e/shells.spec.ts`
- **schillen/AC-17** — Given the production build, then the entry chunk does not contain the catalog of `/design-system` and
  the bundle fits within `src/web/bundle-budget.ts`. Test: `test/ui/bundle.test.ts`
- **schillen/AC-18** — Given a `NavLink` with `href` `/design-system?vak=formulieren`, then it is active at
  `/design-system?vak=formulieren&schil=topbalk` and not at `/design-system?vak=basis`; without a query in `href` the behavior
  is the same as now. Test: `src/core/web/ui/nav-link.test.tsx`
- **schillen/AC-19** — Given the section ids in `src/web/features/layout/shell-example.ts`, then each exists as a section in
  `src/web/features/design-system/sections.ts`. Test: `src/web/features/layout/shell-example.test.ts`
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
  or a layout route with a raw `main`, then `pnpm check:shells` fails, names the file and points to the
  section "A second shell" in the golden path; given the existing child routes under `/_app`, then it passes. Test: `test/rails/check-shells.test.ts`
- **schillen/AC-12** — Given the fixture `src/web/features/layout/two-shells.test.tsx` (new) with two layout routes in a
  memory router, each with its own shell, navigation list and `ThemeScope` with a fixture theme, when the test navigates from one
  route to the other, then the shell and `data-app-theme` on the wrapper change, the focus is on the `h1` and there is
  always exactly one `main`, one `OfflineNotice` and one `[data-toaster]`; and a role without `accounts:read` is refused by the guard of the second route and sees
  no link to it in the first shell. The template app gets no second route or permission. Test: `src/web/features/layout/two-shells.test.tsx`
- **schillen/AC-13** — Given the section "A second shell" in `docs/golden-path.md`, then it names `ShellFrame`,
  `shellContract`, `src/shared/permissions.ts`, `src/web/features/layout/`, `src/web/lib/nav.ts`, `e2e/shell.spec.ts` and the
  fixture from AC-12, every path in backticks in that section exists (text that starts with `src/`, `e2e/`, `test/`, `docs/` or
  `.claude/` and contains no `<`), and the skill `new-screen` points to it; if a
  reference or path is missing, the test fails. Test: `test/rails/check-shells.test.ts`
- **schillen/AC-14** — Given a file outside `src/core/web/ui/`, `src/web/ui/` and test files that renders `ShellFrame`,
  then `pnpm check:shells` fails. Test: `test/rails/check-shells.test.ts`

**Part C**

- **schillen/AC-20** — Given `menuPlace` `side` or `top`, then `AppLayout` shows the same screen and the same items in
  `SidebarShell` or `TopbarShell`, and an item a role may not see is in neither. Test: `src/web/features/layout/menu-place.test.tsx`
- **schillen/AC-21** — Given items with and without `group`, then the side menu shows first those without, then each group once,
  named by its heading, with its items in the order of the list; the top menu shows the order of the list without headings. Test: `src/core/web/ui/sidebar.test.tsx`
- **schillen/AC-22** — Given an item with a counter, then its link has the name and the label of the counter as accessible name in the side menu, in the bar and under
  "More" (a test per place); 0 shows nothing and 120 shows "99+". Test: `src/core/web/ui/sidebar.test.tsx`
- **schillen/AC-23** — Given the collapse button, when it is used, then its name and `aria-expanded` change, the focus stays on it, the names of the items stay
  their accessible names, and a new mount starts collapsed; when storage refuses, collapsing still works. Test: `src/core/web/ui/sidebar-shell.test.tsx`
- **schillen/AC-24** — Given the side menu at 1280 px, when it collapses, then the column goes from 256 to 72 px, `main` gets the space, nothing in the column is wider than the column,
  a reload keeps it, axe finds nothing in light and dark, and there is no horizontal scroll. Test: `e2e/shells.spec.ts`
- **schillen/AC-25** — Given a collapsed item, on hover and on keyboard focus its name shows beside it, also when Tab scrolls the list to an item at its end; it stays
  while the pointer moves onto it, and Escape hides it while the focus stays. Test: `e2e/shells.spec.ts`
- **schillen/AC-26** — Given the side menu, then there is one profile menu: at 1280 px at the bottom of the column, still in view after scrolling the page to
  its end, and at 375 px in the bar at the top. In a window of 1280 x 360 px, expanded and collapsed, every item, the collapse
  button and the profile menu are fully visible once they have the focus. Test: `e2e/shells.spec.ts`
- **schillen/AC-27** — Given the top menu at 1280 x 900 px, then the bar is still in view after scrolling, and an element that gets the focus with Shift+Tab is
  not behind it, also with `--shell-topbar-height` at 5rem; at 1280 x 500 px the bar scrolls along. Test: `e2e/shells.spec.ts`
- **schillen/AC-28** — Given the surface of the top menu and of the bottom menu with black or white behind it, then its text reaches 4.5 in light and dark; and the pair of the current
  page and of the counters reach their limit in every theme. Test: `test/ui/contrast-menu.test.ts`
- **schillen/AC-29** — Given a shell without `appName`, `group` and `counter`, then no empty heading, tile or counter is shown; without items there is no collapse
  button. Test: `src/core/web/ui/sidebar-shell.test.tsx`
- **schillen/AC-30** — Given the example with groups and counters, in both menus at 1280 px, light and dark, then axe finds nothing, a heading, counter
  or app name never makes the page scroll sideways, and a long app name stays on one line without covering an item. Test: `e2e/menu-template.spec.ts`
- **schillen/AC-31** — Given high contrast mode or less transparency, then the surface of the top menu is opaque, and in high contrast mode the current page is
  recognisable in both menus without its color. Test: `e2e/menu-template.spec.ts`

**Part D** (`e2e/bottom-menu.spec.ts` also runs in an app, so it opens only `/design-system?schil=…` and the sign-in screen: an app with its own shell has no bar elsewhere; `e2e/bottom-menu-template.spec.ts` only in the template)

- **schillen/AC-32** — Given both shells with nine items, then the bar shows and the menu button does not at 320 x 900, 375 x 900, 767 x 900 and 375 x 384 px; the button shows and the bar does not at 319 x 900, 375 x 383 and 667 x 375 px, and at 375 x 900 px with a text size of 32 px in the browser; at 768 and 1280 px
  there is no bar. In each of these exactly one of bar, menu button, column and top items is visible, and `mainMenu(page)` finds at most one. Test: `e2e/bottom-menu.spec.ts`
- **schillen/AC-33** — Given three or four items, then the bar has those and no "More"; given five, then the first three in the order of the list and "More", and its list holds the other two. Test: `src/core/web/ui/bottom-menu.test.tsx`
- **schillen/AC-34** — Given the current page in the bar, then only its place has `aria-current="page"`; given it in the list, then "More" has `data-active` and the item in the list has `aria-current="page"`. Test: `src/core/web/ui/bottom-menu.test.tsx`
- **schillen/AC-35** — Given an item with a counter and one without an icon, then the first is named by its name and the label of the counter, and the second shows the first letter of its name and is named by the whole name. Test: `src/core/web/ui/bottom-menu.test.tsx`
- **schillen/AC-36** — Given items with groups past the third, then the list "More" shows them under their headings with their counters, and none that is in the bar. Test: `src/core/web/ui/bottom-menu.test.tsx`
- **schillen/AC-37** — Given "More" at 375 px, when it is pressed, then a dialog named "More" stands against the bottom over the full width, lower than the window; Escape, the backdrop, "Close" and a click on an item close it with the focus on "More"; the item also changes the address. Test: `e2e/bottom-menu.spec.ts`
- **schillen/AC-38** — Given both shells with nine items at 320 and 375 px, then each place is at least 44 by 44 px, its label is at least 14 px, a long name is cut off while the link keeps it as its name, and the page does not scroll sideways; `checkScreen` finds nothing with "More" open (closed: `e2e/screens.spec.ts` on every screen, AC-8 on both shells). Test: `e2e/bottom-menu.spec.ts`
- **schillen/AC-39** — Given both shells at 375 x 900 px, then at the end of the page the last control stands above the bar, and while Tab goes through the page no element of `main` with the focus lies behind it, over more than ten of them. Test: `e2e/bottom-menu.spec.ts`
- **schillen/AC-40** — Given the bar at 375 px, then a message stands above it. Test: `e2e/bottom-menu.spec.ts`
- **schillen/AC-41** — Given a window of 375 x 812 px with touch, when a text field gets the focus, then the bar is out of view and the page does not scroll or change height; when the field loses it, or Tab moves from the field to the bar, the bar is back in view. Test: `e2e/bottom-menu.spec.ts`
- **schillen/AC-42** — Given `--shell-bottom-menu-height` at 6rem, then the bar is 96 px high and message, last control and focus stay clear of it, over more than ten elements with the focus; at 1rem each place is at least 44 px high and lies inside the bar. Test: `e2e/bottom-menu.spec.ts`
- **schillen/AC-43** — Given no bar on the page (the sign-in screen at 375 px; a shell at 1280 px; a shell at 375 px with the box of the bar taken out of the page, as in an own shell), then the page has no scroll padding at the bottom, the messages stand 16 px from the bottom and the content column has no padding at the bottom. Test: `e2e/bottom-menu.spec.ts`
- **schillen/AC-44** — Given the example with groups and counters at 375 px, light and dark, then axe finds nothing in the bar and the list. Test: `e2e/bottom-menu-template.spec.ts`
- **schillen/AC-45** — Given the bar at 375 px and media `print`, then it is not displayed and the content column has no padding at the bottom. Test: `e2e/bottom-menu-template.spec.ts`
- **schillen/AC-46** — Given a list "More" that is longer than the window of 375 x 384 px allows, then it scrolls to its last item while its head stays in view. Test: `e2e/bottom-menu.spec.ts`
- **schillen/AC-47** — Given a shell with five items whose `routeKey` follows the path, when an item in "More" is clicked, then the list is closed and the focus is on the `h1` of the new screen, also when closing first puts the focus back on "More", as a browser does. Test: `src/core/web/ui/bottom-menu.test.tsx`
- **schillen/AC-48** — Given "More" open at 375 x 900 px, when the window becomes 667 x 375 px, then the list is still in view and "Close" closes it, the page scrolls again and the menu button opens its sheet. Test: `e2e/bottom-menu.spec.ts`
- **schillen/AC-49** — Given touch and a checkbox or an `input` of type `range` with the focus, then the bar stays in view. Test: `e2e/bottom-menu-template.spec.ts`
- **schillen/AC-50** — Given a mouse and a text field with the focus, then the bar stays in view. Test: `e2e/bottom-menu.spec.ts`
- **schillen/AC-51** — Given less transparency, then the surface of the bar is opaque; given high contrast mode, then it is too, the current page has an edge, also on "More", and the list has one on top. Test: `e2e/bottom-menu-template.spec.ts`
- **schillen/AC-52** — Given reduced motion, then the list opens and the bar moves without a transition. Test: `e2e/bottom-menu-template.spec.ts`
- **schillen/AC-53** — Given products chosen on the trial screen at 375 x 812 px, then `BulkActions` stands above the bar and a message above `BulkActions`, in the middle and at the end of the page. Test: `e2e/bottom-menu-template.spec.ts`
- **schillen/AC-54** — Given 2000 px of content below the box that holds `BulkActions`, when the page is scrolled until that bar is in the upper half or out of view, then a message stands above the bottom menu. Test: `e2e/bottom-menu-template.spec.ts`
- **schillen/AC-55** — Given the accounts page at 375 px, scrolled to its end, then the footer stands above the bar. Test: `e2e/bottom-menu-template.spec.ts`
- **schillen/AC-56** — Given either shell with items, then its bar is the last thing with a Tab stop in the document, apart from what a closed `dialog` holds, and is named "Main navigation" in `SidebarShell` and "Main menu" in `TopbarShell`. Test: `src/core/web/ui/bottom-menu.test.tsx`
- **schillen/AC-57** — Given a button under the fade, just above the bar, then a click on it works. Test: `e2e/bottom-menu-template.spec.ts`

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
| The phone turns on its side while "More" is open | the list stays open and closes as usual (AC-48); the menu button is there. The focus goes to no control, because "More" is hidden: the next Tab starts over at the page. The same the other way round for the sheet. Moving it to the other button would take script for a rare case |
| A narrow window or very large text on a computer, a small tablet held upright | the phone layout, as today, now with the bar (OV-6) |
| The keyboard is put away with the back button (Android) or its Search or Done key | the field can keep the focus; then the bar stays away until a tap elsewhere |
| A `ThemeScope` with its own `--shell-bottom-menu-height` | does nothing: bar and room follow the theme of the document, where an app sets the height |
| A tap on the fade above the bar | reaches what lies under it (AC-57) |

## Also affects

- `docs/framework.md` §7 (shells and frame at R-UI-02), R-WEB-01 (every layout route a guard); `docs/golden-path.md`;
  `docs/ui-ux-patterns.md`; `docs/offline-and-print.md` (the notice sits in the frame, no longer in `AppShell`).
- `scripts/kit/gates.mjs` (new check in `gate:fast`: gate path, owner approval), `pnpm check:catalog`, `pnpm ui:check`.
- `src/web/bundle-budget.ts`: `TopbarShell` is in the start bundle, because `AppLayout` can render it for the catalog
  example (owner's choice: real switching); the increase must fit within the existing budget.
- `src/web/features/layout/app-layout.tsx` (choice of the shell on `/design-system`), `src/web/routes/_app/design-system.tsx`
  (search parameters `schil` and `items`), `src/web/features/design-system/sections.ts` (section "Schillen"),
  `src/core/web/ui/nav-link.tsx` (active with search parameters), `src/web/main.tsx` (`ShellSessionProvider`),
  `test/ui/bundle.test.ts` (AC-17).
- Notifications: `src/core/web/ui/toast.tsx` (provider renders the notifications, `Toaster` internal, comment at the top),
  `src/web/ui/index.ts` (export removed), the eight tests with `<Toaster />` (reason in the PR), `docs/golden-path.md` line 9,
  `.claude/rules/web.md` ("plaatsing van `Toaster`"), `docs/template-changelog.md` (new line: "`Toaster` is geen export
  meer; verwijder een eigen `<Toaster />`"), `docs/roadmap.md` (toast item names the AppShell).
- `.dependency-cruiser.mjs` and `eslint.config.js`: `src/core/web/ui/testing.tsx` at the testing rules (gate paths,
  owner approval with this spec).
- The spec [app-thema](app-thema.md), edge case about the `Toaster`: notifications follow the document theme; is
  adjusted in this PR (already done).
- `package.json` (script `check:shells`), `src/web/ui/index.ts` (export of `ShellFrame`, `SidebarShell`, `TopbarShell`,
  `ShellSessionProvider`), `src/core/web/ui/centered-card.tsx` (`useMarkScreenShown`),
  `src/web/features/design-system/example-targets.ts` (section layout names `ShellSessionProvider`),
  `src/core/web/copy/ui.ts` (texts "Meer", "Hoofdnavigatie"), `src/web/copy/ui.ts` (choices and example items).
- The skill `new-screen` names the choice of the layout route and points to the recipe (protected path; `.claude/skills/` is
  not writable from the Bash sandbox: Edit in the main session with the owner's approval).
- Order: part A after app-thema part A (the mechanism for component tokens); part B after app-thema part C, because AC-12
  uses `ThemeScope`.

**Part D**

- Existing tests that change, because the menu button is no longer there at 375 x 900 px; each opens the sheet at 667 x 375 px instead, with its expectations unchanged unless named:
  - in an app too, replaced by the update: `e2e/shells.spec.ts` (AC-4), `e2e/app-theme.spec.ts` (app-thema/AC-28), `e2e/semantic-tokens-motion.spec.ts` (semantische-tokens/AC-16), and `e2e/design-system.spec.ts` (at 375 px it opens `?schil=topbalk` before it counts, and expects one main menu, was none; without `schil` an app with its own shell may have none);
  - in an app too, replaced by the update, without CSS: `src/core/web/ui/topbar-shell.test.tsx` (app-thema/AC-41: no "More" inside the header, was none at all; AC-7: also no bottom menu);
  - in an app too, its own copy: `e2e/start-screens.spec.ts` ("narrow screen": the sheet is 375 px high, the click beside it at 500, 190), and `src/web/features/layout/two-shells.test.tsx`, in two ways: the links "Portal" and "Back to app" are found twice, so it looks inside the `aside` and the `header`; and the first shell
    now has a navigation "Main navigation", so the test that there is none looks for any navigation inside the `header`;
  - only in the template: `e2e/crooked-parts-template.spec.ts` (the click on the name in the sheet), `test/ui/fixtures/default-look.txt` (the record of the look).
- Existing tests that stay as they are: `e2e/owner-look-template.spec.ts` at 320 px and `e2e/trial-screen.spec.ts` at 320 and 375 px with text at 200 % (the button stays there; at 1280 px that text size gives the bar, OV-6, which those tests do not look at), `e2e/shells.spec.ts` AC-8 and AC-26, `e2e/shell.spec.ts`, `e2e/kit-shell.spec.ts`, `mainMenu` in `e2e/support/language.ts`,
  `shellContract` and `check:shells` with every own shell, `src/web/routes.test.tsx` (takes the first menu), the other unit tests of the shells. Not read, run during the build because they measure or click at 320 or 375 px: `e2e/ui-paged-view.spec.ts`, `e2e/tabs-and-row-actions-template.spec.ts`, `e2e/step-form.spec.ts` and `e2e/step-form-long-title.spec.ts`.
- `.kit/starter.json`: `e2e/bottom-menu-template.spec.ts` in the exclude list of `e2e`, `e2e/bottom-menu.spec.ts` in the list of kit files; both names also in the lists of `test/scripts/starter-classes.test.ts`, the check on it.
- `src/web/features/design-system/page-examples.tsx` (the text of "Navigation and layout").
- `src/web/features/design-system/component-tokens.ts` (the token), `src/web/features/design-system/example-targets.ts` (`BottomMenu`, and the line of `Dialog`). The example is the shell switch itself on a phone: `?schil=topbalk&items=9`. Checks: `check:catalog`, `check:shells`, `test/ui/component-tokens.test.ts`, `test/ui/contrast-menu.test.ts` (the same surface and text, no new pair).
- Other living specs, changed with this spec: [design-system](design-system.md) ("Focus order and keyboard"), [trial-screen](trial-screen.md) (`BulkActions`), [app-thema](app-thema.md) (part E and AC-41), [designsystem-toolbox](designsystem-toolbox.md) (the text of "Navigation and layout").
- Docs: `docs/golden-path.md` and `starter/docs/golden-path.md`, "The main menu" (the phone: first three and "More", so put the most used first; in a unit test without CSS ask for the menu by its name; with "More" open `mainMenu(page)` finds two, so look inside the dialog); under 1 kB more in the first, because the reading path counts growth; `docs/design/_style-recipes.md` (the token and the solid surface);
  `docs/plans/backlog/design-track.md` (piece 13 in 13a and 13b).
- Changelog fragment, kind changed, with "When updating": what an app sees; the order of `navItems` now decides what stands in the bar; the two own copies above, with the lines to change; an own e2e test that opens the menu button at a phone width uses 667 x 375 px or `mainMenu(page)`; an own unit test that looks for a menu link or "More"
  without its menu can find two, and one that tells the shells apart by the absence of "Main navigation" or "Main menu" breaks: look inside the `header` or the `aside`; something of its own that is fixed at the bottom adds `var(--bottom-menu-room)`; a screen behind the sign-in grows by about 1 kB and the start bundle by 0.2 kB (`src/web/bundle-budget.ts` is the app's own).

## Out of scope

- A shell for a fixed-mounted device or a shell with two columns in the content: those
  are an app's own shells on the frame, not part of the template until two apps need the same one (lesson).
- Of the bottom menu: a setting for its places, dragging the list, a counter on "More", a bottom menu from `md` up, and tables as cards (piece 13b).
- Breadcrumbs and page headers (existing components inside `main`).
- A setting with which an end user chooses the shell; an end user only collapses the side menu.
- The sliding shape behind the current item from the owner's design, and the name beside the initials in the profile button (it would change the accessible name every app tests on).

## Test plan

- Part A: the existing tests of `AppShell` green unchanged; the eight toast tests without their own `<Toaster />` green; the
  focus on a mount, also under `StrictMode`; `NavLink` with search parameters; unit tests for `TopbarShell`; the
  contract test on both; the bundle test; e2e with the text enlargement.
- Part B: failing and green fixtures for the check (R-PRIN-04); the "two shells" fixture as a component test in a
  memory router, so the template app carries no second route or permission; the rails test on the recipe.
- Part D: the unit tests first, then the bar, then `e2e/bottom-menu.spec.ts`; the text size of 32 px through `Page.setFontSizes`, touch through `hasTouch` (Chromium then says `pointer: coarse`). `e2e/screens.spec.ts` runs `checkScreen` with the bar on every screen, also in an app. The PR names the measured start bundle.
- Part D, only on a real phone (iPhone with Safari, Android with Chrome), by the owner after landing: that the bar is out of view while typing and returns after it, also after the Search or Done key; that it, and the last row of the list "More", stand free of the line at the bottom edge and of the address bar that comes and goes; that it stays readable with larger text set in the phone.
  What is known: by their documentation Safari and Chrome (from 108) lay the keyboard over the page and keep its height, unless the page asks otherwise, and `src/web/index.html` does not. This design does not rest on that. Not tried on a device.
- `pnpm gate:fast`, `pnpm ui:check`, `pnpm check:catalog` and `pnpm ratchet` green; result in the PR.

## Open questions

A question without a recommendation (the owner chooses) blocks `goedgekeurd`; a question with a recommendation may stay. `check-docs` counts every line in this section with the warning sign and "open" (also with U+FE0F or a capital letter, also without a bullet).

- **OV-1** — `TOPBAR_INLINE_ITEMS`, the number of items in the bar before "Meer". Recommendation: five; more does not fit
  reliably at 1280 px next to actions and profile menu, and an app with many items chooses the sidebar.
- **OV-2 ✅ decided** — The template delivers two shells: sidebar and top bar (owner, 2026-11-15).
- **OV-3** — Keep `AppShell` as a name next to `SidebarShell`. Recommendation: yes, as an export that points through; a
  rename forces every existing app into a change at the template update without gain.
- **OV-4** — Whether an own shell always needs owner approval. Recommendation: yes; a shell
  touches every page below it.
- **OV-5** — Default of `--shell-content-max`. Recommendation: no maximum, so existing screens stay the same; an app
  sets it in its theme.
- **OV-6** — May the bottom menu also show on a computer or tablet that has as little room as a phone? The yes was for the phone, with nothing changing on the computer. Four cases have the phone layout today and would get the bar: a window narrower than `md`; 200 % zoom in a window of 1280 px; a full window of 1280 x 900 px
  with the text in the browser twice as large; a small tablet held upright (744 px). Option A: yes, the size of the window decides, as for the rest of the layout, and the checks at phone widths look at the bar. Option B: only where a finger is the main pointer; the computer stays as it is, the tablet still gets the bar,
  and those checks need touch to see it. Recommendation: A, and this spec is written for it; the owner decides by landing the PR, which names it.
