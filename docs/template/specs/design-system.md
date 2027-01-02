---
status: approved # built in PR #51
namespace: design-system
---

# Design system: the component catalog as a protected page in the app

Do not omit a heading; "n/a — reason" is allowed. If an answer is missing, the agent asks for it.

## Goal

The component catalog `/design-system` (now only in dev) becomes a real page in the app: also in the production bundle, inside the
AppShell, behind `guard('design-system:read')` (admin only), without axe errors and within the bundle budget. Architecture decision:
ADR 0015 (`voorgesteld`).

## Current state (facts, 2026-10-10)

- Route `src/web/routes/design-system.tsx`: outside the layout `_app`, without a guard; `beforeLoad` throws `notFound()` outside dev; the page
  comes lazily from `src/web/dev/design-system-page.tsx`.
- `devOnlyModules()` in `vite.config.ts` turns every module from `src/web/dev/` into an empty module on `build`. As long as the page lives
  there, it does not exist in production, whatever changes in the route.
- The admin dashboard shows the link "Design system" locally through `src/web/dev/dashboard-links.tsx` (PR #39; spec accountbeheer, row Dashboard).
- `check:catalog` (`scripts/kit/catalog.mjs`) reads the catalog from the fixed path `src/web/dev/design-system-page.tsx`.
- The catalog shows a full demo `AppShell` (own `<main>`, `<aside>`, `<header>`, navigation "Hoofdmenu", buttons "Menu openen" and
  "Profielmenu …"). That works now because the page itself is not inside an AppShell.
- Framework §3 (exception to the `can()` guard), §6 ("`/design-system` en `/design` bestaan alleen in dev-builds") and §7 ("alleen in dev")
  lay down the dev-only rule; so does roadmap phase 1, part 3c.
- Bundle budget: `test/ui/bundle-budget.test.ts` (JS total 260 kB, largest chunk 115 kB, CSS 15 kB gzip; at introduction 209,8 / 91,7 / 5,1 kB).
  That test runs in the Vitest project `unit`, so in `test:unit` and with it in `gate:fast` (roadmap phase 1, part 4, #38), not in `gate:slow`.
- Dev-only evidence: `test/ui/bundle.test.ts`, test "bevat de catalogus en de rolwisselaar uit src/web/dev niet (spec accounts/AC-8)".

## Roles and who sees what

| Role | `/design-system` | Link "Design system" on the dashboard |
|---|---|---|
| anonymous | to `/login` (guard) | — (no dashboard) |
| `user` | "Je hebt geen toegang tot deze pagina." | — (no dashboard) |
| `admin` without an MFA session | to sign-in (`MFA_REQUIRED`), like `/admin` | — |
| `admin` with MFA | the catalog, inside the AppShell | visible (`can(actor, 'design-system:read')`) |

- New permission `design-system:read` with roles `['admin']`; core requires MFA for every admin permission.
- The guard hides the page; it protects no secret. The catalog goes into the static production bundle and anyone can
  download that. The page therefore shows only example data, never real data or API calls (AC-10).
- The dev role switcher stays local only (ADR 0014); this spec does not touch it.

## Data changes (with grants)

n/a — no migration, table, policy or grant; the page shows no data and calls no API.

## Routes and error codes

| Method | Path | Permission | Error codes |
|---|---|---|---|
| — (screen route, no API) | `/design-system` (child route of `_app`: `src/web/routes/_app/design-system.tsx`) | `design-system:read` | no API route; on `FORBIDDEN` the guard shows "Je hebt geen toegang tot deze pagina." and on `UNAUTHENTICATED`/`MFA_REQUIRED` sends to `/login` |

- No new API route and no new error code. The permission goes into `src/core/shared/permissions.ts` (kit part, spec kit-and-app-parts) and with it into the
  table test per forbidden role (`src/shared/permissions.test.ts`).

## Integration

n/a — no external service; the page shows only local example data and calls no API (AC-10).

## Copy the shape of

n/a — no new path from `docs/golden-path.md`; the existing catalog moves, see Current state, Decisions (OV-2, OV-8) and Also affects.

## Reuse and UX

- **Existing components** (from `node scripts/kit/facts.mjs`): the catalog shows Button, Card*, CenteredCard, Dialog, DropdownMenu,
  Field, Form, FormField, Input, Notice, PageHeader, QrCode, Select, Table* and ThemeToggle. It no longer shows `AppShell` separately: the page
  itself is inside the real AppShell (exception in `scripts/kit/catalog.mjs`). The page uses `PageHeader` for the title (instead
  of its own `<h1>` with `ThemeToggle`: the theme switch is already in the top bar) and on the dashboard `Button asChild` with `Link`, like
  "Accounts". No sidebar item and no new component.
- **States per screen:** loading: the lazy chunk loads (router pending, like the other lazy routes); empty, busy, succeeded, stale:
  n/a (no data); error: the ErrorBoundary of the route (`RouteError`), and "Je hebt geen toegang tot deze pagina." on `FORBIDDEN`.
  The examples in the catalog (form, dialog) keep their own demo states.
- **All visible text verbatim:**

| Place | Text |
|---|---|
| Page | title "Design system" (existing), from `src/core/web/copy/design-system.ts` |
| Dashboard | link "Design system" (existing), from `src/web/copy/ui.ts`; visible to whoever has `design-system:read` instead of "alleen lokaal" |
| Section titles and examples | unchanged compared to `src/web/dev/design-system-page.tsx`, with the catalog (examples, no app texts); the section "AppShell" is dropped |
| Section Button | the variant names (`default`, `outline`, …) stay visible as code names (owner decision) |

  A new visible text that the developer turns out to need is not here and first requires the owner's approval.
- **Focus order and keyboard:** like every page inside the AppShell: menu button (narrow, where the bottom menu does not show), top bar, content, and on a phone the bottom menu last
  (spec schillen, part D). Within the content the sections from top to bottom; dialog and menu: Esc closes and focus returns to the button (existing e2e conventions).
  There is exactly one `main`, one main menu (spec schillen, part C) and one profile button (name starts with "Profielmenu", spec accountbeheer) on the page.

## Decisions

Decisions of the owner (2026-10-10, passed on by the coordinator): for every question the architect's recommendation.

| Question | Decision | Rejected |
|---|---|---|
| OV-1 Role | New permission `design-system:read`, roles `['admin']`; one line added to the table test `src/shared/permissions.test.ts` (both moved to core by ticket 51) | also `user`; existing `accounts:read` or `app.use` |
| OV-2 Path | `/design-system`, child route of `_app` | `/admin/design-system` (touches references in `scripts/`, `.claude/`, framework) |
| OV-3 Menu item | No sidebar item; the existing dashboard link gets the condition `can(actor, 'design-system:read')` instead of `isDev` | sidebar item; no link |
| OV-4 Texts | Page title (moved to core by ticket 51) and dashboard link in `src/web/copy/ui.ts`; example texts with the catalog; English variant names stay as code names | everything in copy; everything with the catalog |
| OV-5 Nested AppShell | The demo AppShell is dropped; `AppShell` gets an exception with a reason in `scripts/kit/catalog.mjs` ("de catalogus staat zelf in de AppShell") | `preview` variant in core; iframe (CSP `frame-ancestors 'none'`); route outside `_app` |
| OV-6 Bundle budget | Lazy chunk; budget stays 260 / 115 / 15 kB; new test: the catalog is not in the entry chunk. If the measurement exceeds the budget, the developer stops and asks the owner | raise the budget; lazy chunks outside the total |
| OV-7 Bundle test | `test/ui/bundle.test.ts`: the assertions on 'Design system' and 'Dialoog openen' removed, test name "bevat de rolwisselaar uit src/web/dev niet (spec accounts/AC-8)" | replace the test entirely |
| OV-8 Place | `src/web/features/design-system/`, own classes replaced by `PageHeader` and existing components; if that fails, the developer stops and proposes a variant | `src/web/ui/design-system/` |
| OV-9 ADR | ADR 0015, status at the decision `voorgesteld`, since then `geaccepteerd` | only the spec |

**Changed existing tests** (each with a reason in the PR, label `gate-wijziging`, owner approval):
- `test/ui/bundle.test.ts` — reason: "spec design-system: de catalogus hoort nu in de productiebundel; het dev-only-bewijs blijft voor de rolwisselaar".
- `e2e/design-system.spec.ts` — signs in as admin with MFA first; the test that checks the initials AV in the profile menu changes, because the demo shell with "Anna Vaughan" is dropped.
- `e2e/start-screens.spec.ts`, test "themaschakelaar in de topbalk … lokaal een link naar het design system" — "lokaal" is dropped in name and behavior.
- `src/web/dev/design-system-page.test.tsx` — moves to `src/web/features/design-system/`; content the same.
- `src/core/shared/permissions.test-helper.ts` — one line `'design-system:read': ['admin']` in `kitExpected`.
- `test/rails/catalog.test.ts` — only if it pins the path of the catalog or the exception list.

## Acceptance criteria

Addition by the owner 2026-10-13 (ADR 0028): the exceptions from OV-5 and the original
AC-9 are dropped. Source inventory, reuse through the barrel and reachable examples apply to the whole UI kit. The same source index
is searchable on the page (search parameter `q`) and in the agent facts; `AsyncView` uses exclusively local example data. The
screen examples use `preview` so as not to create extra landmarks or document titles. Guard, permission, lazy chunk and bundle budget stay the same.

- **design-system/AC-1** — Given an anonymous visitor, when they open `/design-system`, then they land on `/login` (with `redirect` to `/design-system`).
  Test: `e2e/design-system.spec.ts`
- **design-system/AC-2** — Given a `user`, when they open `/design-system`, then they see "Je hebt geen toegang tot deze pagina.".
  Test: `e2e/design-system.spec.ts`
- **design-system/AC-3** — Given an admin with MFA, when they open `/design-system`, then they see the heading "Design system" inside the AppShell
  of the app; the route also exists in a production build (evidence: AC-6). Test: `e2e/design-system.spec.ts`
- **design-system/AC-4** — Given an admin without an MFA session, when they open `/design-system`, then they are sent to sign-in
  (`MFA_REQUIRED`), as with `/admin`. Test: `src/web/routes.test.tsx`
- **design-system/AC-5** — Given an admin with MFA on `/design-system`, when the page is scanned at 375 and 1280 px, light and dark,
  then `scanAxe` gives no errors, there is no CSP violation and no horizontal scrolling, and the page has exactly one `main`, one
  main menu and one profile button (name starts with "Profielmenu"). Test: `e2e/design-system.spec.ts`
- **design-system/AC-6** — Given the production bundle, then "Dialoog openen" is in a chunk other than the entry chunk, and the bundle does not contain
  "Lokaal inloggen als" and "Rol wisselen (alleen lokaal)" (accounts/AC-8 stays). Test: `test/ui/bundle.test.ts`
- **design-system/AC-7** — Given the production bundle, then `test/ui/bundle-budget.test.ts` stays green unchanged (260 / 115 / 15 kB gzip).
  Test: `test/ui/bundle-budget.test.ts`
- **design-system/AC-8** — Given an admin with MFA on the dashboard, when they click "Design system", then `/design-system` opens;
  given an actor without `design-system:read`, then the dashboard does not render the link (`can()`), and there is no sidebar item "Design system".
  Test: `src/web/routes.test.tsx`
- **design-system/AC-9** — Given `pnpm check:catalog`, then it discovers all components in both UI folders, requires public barrel exports
  and reachable examples with finite string variants on `src/web/features/design-system/`, without exceptions. The existing AppShell
  and providers count through their render path; a title, import or unused example does not count. Test: `test/rails/catalog.test.ts`
- **design-system/AC-10** — Given `/design-system` opened by an admin with MFA, then the page makes no call at all to `/api/`
  beyond what the AppShell itself already does (`/api/me`). Test: `e2e/design-system.spec.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Session expires while the catalog is open | Only at the next navigation or guard to `/login` with "Je sessie is verlopen. Log opnieuw in."; the page itself requests nothing | `UNAUTHENTICATED` |
| Lazy chunk cannot load (network, new deploy) | ErrorBoundary of the route (`RouteError`) | — |
| Someone opens the JS chunk of the catalog directly without signing in | Possible; static bundle. Hence only example data (AC-10, ADR 0015) | — |
| A component or variant is added | `check:catalog` fails until it is in the catalog (unchanged) | — |
| Submitting the example form | Does nothing outside the page (`Promise.resolve()`), no API | — |
| Admin is demoted while the page is open | Only at the next guard (navigation) "Je hebt geen toegang tot deze pagina." | `FORBIDDEN` |

## Also affects

- `vite.config.ts` (`devOnlyModules`: "catalogus" out of the comment; the plugin stays for the role switcher); `src/web/routes/design-system.tsx`
  becomes `src/web/routes/_app/design-system.tsx` with a guard; `src/web/routeTree.gen.ts` (generated); `src/web/dev/dashboard-links.tsx` is dropped
  and `src/web/features/dashboard/dashboard-page.tsx` shows the link through `can()`; `src/web/copy/ui.ts` gets the page title and the link text.
- Protected paths, only with owner approval and label `gate-wijziging`: `src/shared/permissions.ts`, `scripts/kit/catalog.mjs`
  (path and exception `AppShell`), `docs/framework.md` §3, §6, §7, `docs/roadmap.md` phase 1, part 3c, `.claude/rules/web.md` ("`/design-system`
  alleen in dev").
- Spec accountbeheer, row Dashboard: "alleen lokaal ook link Design system" no longer holds after the build. Only the owner amends that approved
  spec; this spec does not change it.
- No query invalidation, no error code, no limit.

## Out of scope

`/design` (prototypes from `designs/`) stays dev only. Screenshot baselines of the catalog (roadmap phase 1, part 3c, open). New
components or variants beyond the addition of ADR 0028. The dev role switcher. A sidebar item. Live examples with real data.

## Test plan

- **Unit:** `src/shared/permissions.test.ts` (one line; the table tests `user` → `FORBIDDEN` and admin without MFA → `MFA_REQUIRED`);
  `src/web/routes.test.tsx` gets tests for AC-1, AC-2, AC-4 and the visibility of the dashboard link (AC-8); the section test moves along.
- **Bundle (unit project):** `test/ui/bundle.test.ts` changed according to OV-7; new test for AC-6 (own chunk, not the entry chunk);
  `test/ui/bundle-budget.test.ts` unchanged (AC-7).
- **Rails:** `pnpm check:catalog` (AC-9).
- **E2E (`pnpm ui:check`, real stack, CSP on):** `e2e/design-system.spec.ts` signs in as admin with MFA first, then axe at 375 and 1280 px
  in light and dark, CSP, no horizontal scrolling, one `main` (AC-3, AC-5), dialog and menu keyboard (existing), no extra
  `/api/` call (AC-10); a `user` sees the no-access message (AC-2); `e2e/start-screens.spec.ts` dashboard link (AC-8).
- **Production build:** the e2e runs against the Vite dev server (`playwright.config.ts`); that the page exists in production is proven by the
  bundle test (AC-6). An e2e against `vite preview` does not exist and is out of scope for this spec.

## Open questions

n/a — the owner decided OV-1 up to and including OV-9 on 2026-10-10, see Decisions.
