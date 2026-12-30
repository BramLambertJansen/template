# 0048 — UI catalogue in the app and one source index

Status: accepted

Supersedes 0015 and 0028.
Revised: 2026-11-03 (#501): point 8 and Consequences, `/design-system` no longer shows a source path and import name; those are only in
`feiten.mjs componenten` (owner decision B3, spec [designsystem-toolbox](../specs/designsystem-toolbox.md)).
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision
Threshold: A4. Consolidation without a change in substance (owner decision 2026-10-21, 0038 Consequences).

## Context

The component catalogue `/design-system` only existed in dev. The owner wants it as a real page in the app, also in
production, so that whoever administers the app sees the components in the real environment (choices OV-1 to OV-9 in the spec
[design-system](../specs/design-system.md), 2026-10-10). Later it turned out that the old `check:catalogus` only read barrel exports
and accepted a section title as an example; exceptions masked missing examples. The owner asked (2026-10-13) to
recognize all UI elements, index them for reuse and show them in the catalogue, without exceptions.

## Decision

**The page**

1. **In production, behind a guard** (was 0015 point 1). `/design-system` is a child route of `_app` with
   `guard('design-system:read')`. That permission applies only to `admin`, so only with MFA (through core). No exception to
   the `can()` guard.
2. **Sample data only** (was 0015 point 2 and Consequences). No API call and no real data; the guard hides the page,
   but protects no secret, because the static bundle can be downloaded. Real data or API calls need a new ADR.
3. **Lazy chunk** (was 0015 point 3). The page loads only when opened, a test proves that it is not in the entry chunk, and the
   bundle budget stays the same.
4. **Place** (was 0015 point 4). `src/web/features/design-system/`.
5. **In the real AppShell, without exceptions** (was 0015 point 5, superseded by 0028 point 5). No demo AppShell. AppShell
   and the providers are proven through the existing composition. `CenteredCard`, `RouteError`, `NotFound` and `PageTitle` have
   a `preview` option for their example, without a second main, an extra h1 or a change to the document title.
6. **What stays dev-only** (was 0015 point 6). `/design` (prototypes) and the dev role switcher
   (0014); `devOnlyModules()` stays for those.

**The source index and the coverage**

7. **Discovery from the source** (was 0028 point 1). Components from `src/core/web/ui` and `src/web/ui` are discovered with the
   existing TypeScript compiler, independent of the barrel, including internal render parts. Public components can be
   imported through `src/web/ui/index.ts`.
8. **One source** (was 0028 point 2). `scripts/kit/catalogus-source.ts` feeds the CLI index and the searchable index in the catalogue.
   The browser gets only compact metadata, as a Vite transform (`scripts/kit/catalogus-index.ts`) of
   `src/web/ui/component-metadata.ts`: no virtual import, no exception to dependency-cruiser, no compiler or
   script code in the production bundle. The page shows per component the name, tab, variants and example; source path and
   import name are build information for whoever writes code and are only in `feiten.mjs componenten` (revised 2026-11-03). In dev the index is rebuilt on add, change and delete.
9. **Search** (was 0028 point 3). Through the existing `useListSearch()` and the validated search parameter `q`; no state
   convention of its own.
10. **Render evidence** (was 0028 point 4). `scripts/kit/catalogus-graph.ts` follows local JSX, import aliases, passed-down JSX and
    composed components from the catalogue and its composition roots. A title, import, comment or unused
    example proves nothing. Every finite string variant of own component props and public UI hook methods needs a
    reachable example; dynamic values prove nothing. Interaction and accessibility stay in unit and e2e tests.
11. **Enforcement** (was 0028 point 6). `check:catalogus` stays in `gate:fast`, with negative fixtures for the old gaps and the
    new boundary.

## Alternatives

- **Keep it in dev only** (was 0015): no new risk, but it cannot be seen outside the local environment.
- **An existing permission** (`accounts:read` or `app.use`, was 0015): moves along with account management, or every user sees
  a developer page.
- **Demo AppShell in an iframe, a `preview` variant of AppShell, or a route outside `_app`** (was 0015): needs a
  CSP change, changes core for a demo, or gives a screen without navigation.
- **A manual registration list, checking titles or imports, or an exception list** (was 0028): misses new
  components, proves no example, or grows into a second truth.
- **A separate check next to the existing gate** (was 0028): fragments the workflow.
- **Keeping source path and import name collapsed on the page** (2026-11-03): keeps page and CLI equal, but the administrator
  sees build details they have no use for; whoever writes code asks for them through `feiten.mjs componenten`.

## Consequences

- `design-system:read` is in `src/core/shared/permissions.ts` (since ticket 51); the table test covers every forbidden role and the admin without MFA.
- Every new or changed section of the catalogue goes to production (was 0015).
- A new component or a new finite variant blocks CI until export and example are complete;
  `feiten.mjs componenten --json` and `/design-system` come from the same source; the page leaves out source path and import name,
  so that it is a toolbox for the administrator and not a reference for developers (revised 2026-11-03; was 0028:
  the same metadata).
- No API route, migration, dependency or baseline exception is added (was 0028). Using and extending it is described in
  [using the UI catalogue](../../design-system-catalogue.md).
