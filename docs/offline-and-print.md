# Offline notice and printing

Belongs to [the spec](template/specs/offline-en-print.md). Every app with a shell (`SidebarShell`, `TopbarShell` or a
custom shell on `ShellFrame`, spec schillen) gets both without code of its own; this
extension adds no dependency, route, permission, migration, token or stylesheet.

## Offline notice

`OfflineNotice` (`src/core/web/ui/offline-notice.tsx`, via `src/web/ui/index.ts`) reads only `navigator.onLine` and the
events `online` and `offline` of `window`; no request goes to the server. After attaching the listeners it reads
`navigator.onLine` once more, so a change before the attaching is not lost. There are three states:

- online: nothing rendered;
- offline: warning "Je bent offline. Wijzigingen worden niet opgeslagen tot de verbinding terug is.", stays until
  recovery and cannot be closed;
- recovered: success notice "Weer online.", gone after 5000 ms (the same as a success toast). If the network drops
  again within that time, the warning is back at once.

The notice has `role="status"` (read out politely), is not a Tab stop and does not move the focus. The colors come
from the recipe of Notice (`noticeVariants` in `src/core/web/ui/notice.tsx`, tones `warning` and `success`); the texts
come from `useUiTexts()` (the sets `src/core/web/copy/ui.en.ts` and `ui.nl.ts`).

The frame under every shell (`ShellFrame` in `src/core/web/ui/shell-frame.tsx`) already renders the notice once,
above `main` (below the top bar, where the bar is above the content), in the normal flow: it pushes the content down and covers nothing. So do not place
`OfflineNotice` yourself inside a shell (it would then appear twice). On a screen without a shell (`/login`,
`/uitnodiging`, CenteredCard) the template shows no notice; if the app wants it there, it puts
`<OfflineNotice />` in that screen itself.

`navigator.onLine` only says whether the device has a network, not whether the API is reachable. Failed requests keep
going through the error handling of the API client as usual; there is no queue or resending.

## Printing

Printing is done with Ctrl+P / Cmd+P or the browser menu; there is no print button. When printing (`print:` variants
in `src/core/web/ui`, not in `features/`, R-UI-04):

- the skip link, the sidebar (`aside` in `sidebar-shell.tsx` and the `nav` in `sidebar.tsx`), the top bar
  (`topbar.tsx`), the offline notice and the toasts (`toast.tsx`) disappear;
- the outer container of the shell becomes `block` and `main` loses its padding and maximum width: the content gets
  the full page width;
- a table that is cards on a phone prints as the table, also from a phone: the cards are for screens only, and so are
  the controls above them (`src/core/web/styles/index.css:20`);
- the app prints in the light theme: on `beforeprint` the frame temporarily sets `data-theme` to `light`, and on
  `afterprint` it restores the previous theme (`usePrintInLightTheme` in `src/core/web/ui/shell-frame.tsx`). The stored
  theme choice (`thema` in localStorage) does not change.

A print preview via `page.emulateMedia({ media: 'print' })` in Playwright fires no `beforeprint`: there you see the
layout, not the light theme. Print styles for Dialog, DataTable scroll regions and the menu sheet are outside this
spec.

## Acceptance criteria and tests

| AC | Test |
|---|---|
| AC-1 to AC-9 notice: states, timer, cleanup, classes | `src/core/web/ui/offline-notice.test.tsx` |
| AC-10 place in the AppShell, Tab order | `src/core/web/ui/app-shell-print.test.tsx` |
| AC-11 print classes on shell, topbar, sidebar, toaster | `src/core/web/ui/app-shell-print.test.tsx` |
| AC-12, AC-13 light theme when printing | `src/core/web/ui/app-shell-print.test.tsx` |
| AC-14 real stack: offline, recovery, print layout at 375/1280 px | `e2e/offline-and-print.spec.ts` |
| AC-15 export from the barrel, example target `example-layout` | `src/web/ui/offline-notice-index.test.ts` |
| Regression: network change between render and attaching the listeners | `src/core/web/ui/offline-notice-sync.test.tsx` |

Test coverage is not a passing check result; that is reported when the work is shipped.
