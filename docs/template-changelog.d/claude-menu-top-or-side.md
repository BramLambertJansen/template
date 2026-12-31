---
kind: changed
---

- The main menu can be a column on the side or a bar on top, chosen by `menuPlace` in `src/web/lib/nav.ts`. A new
  app starts with the menu on top; an existing app keeps its side menu. Which one fits: "The main menu: on top or on the side" in `docs/golden-path.md`.
- What an existing app sees with the update: from `md` the top bar is gone. Its actions and the profile menu now sit at the
  bottom of the side column, which stays in view and has a "Collapse menu" button (icons only; `topbarActions` are hidden
  while collapsed). The top menu (`TopbarShell`) stays in view from `md` in a window at least 40rem high and has its items
  on a see-through surface.
- Items are pills, and the current page looks like the primary button.
- `NavItem` has optional `group` and `counter`, `MenuItem` an optional `counter`, both shells an optional `appName`,
  `ShellFrame` an option `headerInColumn`. New token `--shell-sidebar-collapsed-width` (4.5rem); new texts
  `collapseMenu` and `expandMenu`.

### When updating

- `test/ui/contrast-menu.test.ts` runs on the app's own theme. It turns red when `--muted-foreground` is too weak on
  `--sidebar` (make it darker, in the dark theme lighter), or `--foreground` or `--sidebar-foreground` on the see-through
  menu surface (that token, or `--popover`, which colours the surface).
- `src/web/lib/nav.ts` and `src/web/features/layout/app-layout.tsx` are the app's own, so an app adds what follows by
  hand, each only when it wants it.
- The menu on top: `export const menuPlace: 'side' | 'top' = 'top';` in `nav.ts`, and in `app-layout.tsx` render
  `TopbarShell` instead of `SidebarShell` when it is `'top'`, with the same props;
- The name of the app: `appName={APP_NAME}` (from `#shared/app.ts`) on the shell.
- Groups and counters: `group` and `counter` on the items of `navItems`.
- An own e2e spec that finds the menu under one name (`coreTexts.mainMenu`) can use `mainMenu(page)` from
  `e2e/support/language.ts`, which holds for both menus.
- A test of an app that looks for the bar above the content from `md` in the side menu, or for the `aside` as the only
  child beside the content, has to follow: the column now holds the `aside` and the `header`.
