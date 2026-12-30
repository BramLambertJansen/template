---
status: approved
namespace: proza-checks
---

# Prose checks for R-WEB-01 and R-TEST-05

## Goal

Three lint rules make R-WEB-01 (guard, ErrorBoundary, no device detection or global store) enforceable, and a strict
ratchet check enforces the shape of pgTAP tests from R-TEST-05 (review findings G-01 and G-10, R-DOC-02).

## Roles and who sees what

Lint rules and a check for developers; no behaviour in the app.

## Data changes (with grants)

n/a — no table or migration.

## Routes and error codes

n/a — no API route, permission or error code.

## Integration

n/a — no external service.

## Copy the shape of

- `eslint.config.js` — rails `fetch` and `kooi`: `restrict()`, name in `ruleNames`, `fromModule` for imports, `WEB` and
  `TESTS` as scope and exclusion.
- `test/rails/eslint-web.test.ts` — fixtures as `{ name, file, code, rule }` via `railsIn`.
- `scripts/kit/conflictmarkers.mjs` — check in the channel `strict` of `scripts/kit/ratchet.mjs`: `Violation[]` with
  `key` and `message`; `pgtap-vorm` has no CLI entry of its own, the ratchet runs it.
- `test/rails/check-secdef.test.ts` — per violation a fixture that fails, plus a good one.

## Reuse and UX

- No UI. Guard: `guard` from `src/web/lib/session.ts`; ErrorBoundary: `RouteError` via `defaultErrorComponent` in
  `src/web/lib/router.ts`.
- Owner decision 2026-11-19: the guard appears literally as `beforeLoad: guard('…')`, not as an own beforeLoad with
  `can()`; `no_plan()` is refused; every `set local role` counts, not only `app_authenticated`.
- Messages verbatim:
  - `rails/route-guard`: "Every screen route in src/web/routes sets `beforeLoad: guard('<permissie>')` in createFileRoute(…)({ … }),
    with guard from '#web/lib/session.ts', or is the thin form of a screen of the account module:
    `{ ...accountRoutes.<screen>, component: <Page> }` (R-WEB-01, R-EXC-03)."
  - `rails/router`: "Routes only as a file route in src/web/routes (no createRoute, createLazyRoute or
    createLazyFileRoute); createRouter sets defaultErrorComponent and a route does not switch errorComponent off (R-WEB-01)."
  - `rails/web-globaal`: "No matchMedia, userAgent, isMobile or store library in the web zone: breakpoints in CSS,
    UI state in the URL, server data via queries.ts (R-WEB-01)."
  - `pgtap-vorm` (ratchet, strict): "pgTAP form (R-TEST-05): after `begin;` first `set search_path = tap, public;`, and
    `select plan(<n>);` before the first `set local role`; no no_plan()." Key `db/tests/<file>: <reason>`, with
    reason `search_path`, `plan is missing`, `plan after set local role` or `no_plan`.

## Acceptance criteria

Lint fixtures in `test/rails/eslint-route.test.ts`; per fixture the set of rail messages is exactly one of
`{'rails/route-guard'}`, `{'rails/router'}`, `{'rails/web-globaal'}` or empty. Scope: `rails/route-guard`
`src/web/routes/**/*.{ts,tsx}` (R-EXC-03; `uitnodiging.tsx` is no exception since account-module PR 4 and `login.tsx` since PR 6, both have the thin route form of account-module/AC-11); `rails/router`
`WEB` without `TESTS`; `rails/web-globaal` all of `WEB`, tests included. Without another path, a fixture is in
`src/web/routes/_app/x.tsx` (example).

- **proza-checks/AC-1** — Given `createFileRoute('/_app/x')({ component: X })`, or with
  `beforeLoad: async () => {}`, `beforeLoad: guard(p)` (no string literal), `beforeLoad: guard()`,
  `beforeLoad: guard('a', 'b')`, `beforeLoad: other('a')`, `beforeLoad: async () => can('a')`, or the options as a variable
  (`createFileRoute('/_app/x')(opts)`), then `rails/route-guard` reports. Test: `test/rails/eslint-route.test.ts`
- **proza-checks/AC-2** — Given an own guard (`const guard = (p: string) => async () => {}`,
  `function guard() {}`), `import { guard } from '#web/lib/other.ts'`, `import { guard } from '../../lib/session.ts'` or
  `import { other as guard } from '#web/lib/session.ts'`, then `rails/route-guard` reports. Test: `test/rails/eslint-route.test.ts`
- **proza-checks/AC-3** — Given a public route with its own `validateSearch` and no guard in
  `src/web/routes/_app/x.tsx` (example), `src/web/routes/login/index.tsx` (example), `src/web/routes/uitnodiging-nieuw.tsx` (example) or
  `src/web/routes/uitnodiging.tsx`, then `rails/route-guard` reports; so does a route without guard in `src/web/routes/login.tsx`.
  `src/web/routes/__root.tsx` as it is now and `src/web/routes/-delen/x.tsx` (example) with only a component (no
  `createFileRoute`) stay silent; the selectors hook onto a `createFileRoute` call. Test: `test/rails/eslint-route.test.ts`
- **proza-checks/AC-4** — Given `import { guard } from '#web/lib/session.ts'; export const Route =
  createFileRoute('/_app/x')({ beforeLoad: guard('accounts:read'), component: X });`, or the same code with `validateSearch` and `loaderDeps` added, then no rail reports anything. Test: `test/rails/eslint-route.test.ts`
- **proza-checks/AC-5** — Given in `src/web/lib/x.ts` (example) `createRouter({ routeTree })`,
  `createRouter({ routeTree, defaultErrorComponent: undefined })` or `createRouter(opts)` (options as a variable), or a route with `errorComponent: false`, `null` or `undefined`, then `rails/router` reports;
  `src/web/lib/router.ts` as it is now and `createRouter({ routeTree })` in `src/web/lib/x.test.tsx` (example) stay silent. Test: `test/rails/eslint-route.test.ts`
- **proza-checks/AC-6** — Given in `src/web/features/a/x.tsx` (example) or `src/core/web/ui/x.tsx` (example) an import of
  `createRoute`, `createLazyRoute` or `createLazyFileRoute` from `'@tanstack/react-router'` (also as a namespace import with
  `rr.createRoute(…)`), then `rails/router` reports; in a `*.test.tsx` it stays silent (the router plugin does not pick up
  `createFileRoute` outside `src/web/routes`). Test: `test/rails/eslint-route.test.ts`
- **proza-checks/AC-7** — Given in `src/web/features/a/x.tsx` (example), `src/core/web/ui/x.tsx` (example) or `src/web/features/a/x.test.tsx` (example)
  `window.matchMedia('(min-width: 1px)')`, `matchMedia('x')`, `window['matchMedia']('(min-width: 1px)')`, `navigator.userAgent`,
  `window.navigator.userAgent`, `navigator['userAgent']`, `navigator.userAgentData`, `const { userAgent } = navigator;`,
  `const isMobile = true;`, `useIsMobile()` or `{ isMobileDevice: 1 }`, then `rails/web-globaal` reports. Test: `test/rails/eslint-route.test.ts`
- **proza-checks/AC-8** — Given in `src/web/features/a/x.tsx` (example) an import (static, `export … from` or `import()`) from
  `zustand`, `zustand/middleware`, `jotai`, `valtio`, `recoil`, `mobx`, `mobx-react-lite`, `redux`, `react-redux`,
  `@reduxjs/toolkit`, `nanostores`, `@nanostores/react`, `effector`, `@tanstack/store` or `@tanstack/react-store`, then
  `rails/web-globaal` reports. Test: `test/rails/eslint-route.test.ts`
- **proza-checks/AC-9** — Given `const css = '@media (min-width: 640px)';`, `const userAgentLabel = 'x';`,
  `const thisMobile = 1;`, `session.userAgent` (an object other than `navigator`/`window.navigator`) or
  `import { useQuery } from '@tanstack/react-query'` in `src/web/features/a/queries.ts` (example), and `navigator.userAgent` in
  `src/api/x.ts` (example), then `rails/web-globaal` reports nothing. Test: `test/rails/eslint-route.test.ts`
- **proza-checks/AC-10** — Given a pgTAP fixture in `test/rails/fixtures/pgtap-vorm/`, then the check gives exactly the
  named reason: `good.sql` (psql meta lines `\set …`, comment, `begin;`, `set search_path = tap, public;`,
  `select plan(3);`, `set local role app_authenticated;`) none; `without-begin.sql` (without `begin;`, otherwise good) none;
  `search-path-missing.sql`, `search-path-different.sql` (`set search_path = public, tap;`) and `search-path-later.sql`
  (an `insert` first) `search_path`; `plan-missing.sql` `plan is missing`; `plan-after-role.sql` and `plan-after-definer.sql`
  (`set local role app_definer;` before the plan) `plan after set local role`; `no-plan.sql` (`select no_plan();`) `no_plan`.
  Capitals and extra spaces (`SET search_path=tap,public;`) count as good. Test: `test/rails/pgtap-form.test.ts`
- **proza-checks/AC-11** — Given a fixture root without a `db/tests` directory, then the check gives no violation and no error. Test: `test/rails/pgtap-form.test.ts`
- **proza-checks/AC-12** — Given a pgTAP violation in `db/tests/`, then `pnpm ratchet` is red with the message of
  `pgtap-vorm` and the key does not enter `.kit/baseline.json`, not even with `pnpm ratchet:update`. Test: `test/rails/pgtap-form.test.ts`
- **proza-checks/AC-13** — Given the current repo, then `pnpm lint` and `pnpm ratchet` are green without new lines in
  `eslint-suppressions.json` or `.kit/baseline.json`: all files in `db/tests/` and all routes under
  `src/web/routes/_app*` comply now. Test: `test/rails/eslint-route.test.ts`

## Edge cases

| Situation | Behaviour |
|---|---|
| `beforeLoad: (c) => guard('a')(c)` | refused; write it inline |
| spread (`{ ...base, beforeLoad: guard('a') }`) | silent if `beforeLoad: guard('<tekst>')` appears literally |
| alias (`const n = navigator; n['user' + 'Agent']`) | known gap; review |
| store without a library (module-level `let`, own `createStore`) | known gap; review |
| `set role` without `local`, `set_config('role', …)` | not by `pgtap-vorm`; R-CODE-08 and review |
| `plan(` in a dollar quote (any tag), string or comment | does not count; only a line that starts in code with `select plan(` |
| `set local role` in a comment, string, dollar quote or `execute '…'` | does not count; only at the start of a line (after whitespace) outside a string, dollar quote or comment |
| tokens as Postgres reads them | a small scanner follows `--`, nested `/* */`, `'…'` with `''`, `E'…'` with `\`, `"…"` and `$tag$ … $tag$` across lines |
| several statements on one line, a statement after `/* … */` on the same line, or a continuation line that starts with `select plan(` | known gap: only the start of a line counts |
| `standard_conforming_strings = off`, psql variables and `\if` | known gap: the scanner assumes the default and does not evaluate psql |

## Also affects

- `eslint.config.js`: three names in `ruleNames` (`route-guard`, `router`, `web-globaal`) and three `restrict()` blocks;
  voorReview path, owner decision. Regex in a selector without `/` (esquery): `[/]` or `[.]`.
- `scripts/kit/check-policies.mjs`: export `pgTapFormViolations(root)` next to `pgTapSources`, with the file name per source;
  `scripts/kit/ratchet.mjs`: `pgtap-vorm` in `strict`.
- `scripts/kit/gates.mjs` (besluit-pr path, ADR 0090): `guarded` of `ratchet`
  ends with "… en elk pgTAP-bestand in db/tests in de vorm van R-TEST-05".
- `docs/framework.md` and the mirrors `.claude/rules/web.md` and `.claude/rules/database.md` (word for word equal):
  - R-WEB-01: after "…`isMobile`" comes "(lint rules rails/route-guard, rails/router, rails/web-globaal)", without backticks: check-docs reads an
    identifier between backticks in `.claude/rules` as a path.
  - R-TEST-05: the pgTAP sentence becomes "pgTAP starts (after `begin;` and psql meta lines) with `set search_path = tap, public`, `select plan(n)` before the first
    `set local role`, no `no_plan()` (strict in `pnpm ratchet`)".
- `docs/roadmap.md`, item "Claimed checks that do not exist": "the lint rules on a route without a `can()` guard, on
  store libraries and " is removed; `unsafeCast` and `.isLoading`/`.isError` stay, so do not tick it off.
- `pnpm lint`, `pnpm test:unit`, `pnpm ratchet`, `pnpm typecheck`, `pnpm format:check`.

## Out of scope

UI state in the URL (R-WEB-01, not syntactically testable); the `unsafeCast` count and `.isLoading`/`.isError` from the same
roadmap item; shortening the `AGENTS.md` rule "No global store …" (its own topic, R-WORK-18); the CSRF matrix and table tests from R-TEST-05; the end of a pgTAP file (`finish()`, `rollback;`).

## Test plan

- Unit `test/rails/eslint-route.test.ts`: AC-1 to AC-9 as `test.each`, per message one fixture that tests the literal
  text.
- Unit `test/rails/pgtap-form.test.ts`: AC-10 and AC-11 per fixture; AC-12 with the pure function in a temporary root and
  `pgtap-vorm` in `strict` of `ratchet.mjs`.
- Regression: AC-13 with `pnpm lint` and `pnpm ratchet`. No database needed.

## Open questions

None.
