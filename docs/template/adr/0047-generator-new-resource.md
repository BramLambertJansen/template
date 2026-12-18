# 0047 — Generator `pnpm new:resource`

Status: accepted
Revised: 2026-11-03 (#477): punt 9 volgt [0073](0073-een-proefkopie-per-pr.md): de check draait in de template na `app:init`
in dezelfde kopie, één suite voor beide

Revised: 2026-11-03 (#469): gewijzigd door [0073](0073-een-proefkopie-per-pr.md) punt 9
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision
Revised: 2026-12-18: the findings of the table pattern review (a file in the removed review folder) moved into Consequences; no change in decision

Supersedes 0016.
Threshold: A4. Consolidation without a change in substance (owner decision 2026-10-21, 0038 Consequences).

## Context

A new resource is the same manual work along the golden path every time. Account management, the golden path, is not an
ordinary resource: its data comes from a view over `better_auth` and from security definer functions, with no table of its own
that has an owner. So a generator derives a new pattern from it: a table with `owner_id`. Two files are generated
(`src/api/db/schema.ts` through the runner, `src/web/routeTree.gen.ts` through the router plugin), and the role gate does not
see what a script writes; only the diff guard in CI catches that. The workflow (`docs/framework.md` §8) keeps the tester
independent of the builder. The choices OV-1 to OV-7 came from the owner (2026-10-10), each time the architect's recommendation.

## Decision

1. **Workflow step 2, no tests** (was 0016 OV-1). The generator creates the contract, handlers with `defineRoute` that return 501,
   permissions (plus the row in the table test, as a printed change), the migration with the table pattern, `queries.ts`, a screen, a route with
   `guard()`, a menu item and texts. The tester writes the tests. Deliberately not: error codes, security definer functions,
   `ctx.services`, new components, generated files and reading from `better_auth`; those follow from the spec.
2. **`NOT_IMPLEMENTED`** (was 0016 OV-1). 501 is a base error code in core.
3. **Table pattern reviewed first** (was 0016 OV-1). The pattern with `owner_id` only went into the templates after one full
   security review (2026-10-10; findings under Consequences).
4. **Two phases next to the spec requirement** (was 0016 OV-2). Without a spec it only creates the spec skeleton (`status: voorstel`,
   with derived routes, permissions and policies; roles and texts as open questions). On `voorstel` it refuses; on `goedgekeurd`
   it creates the rest. It reads the status only locally from the file.
5. **Templates** (was 0016 OV-3). In `scripts/kit/templates/`, protected like the rest of `scripts/`. Kept in sync through the check
   from point 9 and a test that compares the file plan with the skills and `docs/gouden-pad.md`.
6. **Roles** (was 0016 OV-4). Only the main session runs the generator (`ask`); the role gate refuses it for every subagent
   (only in Claude Code; elsewhere nothing enforces it). The architect only delivers the spec skeleton (phase 1), without running
   the generator. The generator does not write a gate file: it prints the exact change and the main session applies it with
   Edit. Since 0029 point 18 (kept by 0038 point 8), `src/shared/permissions.ts` and `src/api/app.ts` are no longer a gate; the
   generator writes them itself, and existing tests stay a printed change.
7. **Name and input** (was 0016 OV-5). One name: plural, kebab-case, English, a fixed regex, no inflection. A mandatory
   `--rollen` in phase 2 with no default; no fields; not interactive. If a target exists, it writes nothing; `--dry-run`
   shows the plan.
8. **No dependency** (was 0016 OV-6). The route tree through the already installed `@tanstack/router-plugin`; if that is not
   possible without Vite, a new dependency comes up for a separate decision.
9. **Evidence `gate:fast`** (was 0016 OV-7). A check generates in a temporary copy (`git ls-files`) and runs the steps of
   `gate:fast` there, as its own job in CI, not in every `gate:fast`. `gate:slow` is deliberately left out: without the
   tester's pgTAP tests, `check-policies` fails.

## Alternatives

- **No generator, only skills and the golden path** (was 0016): nothing to maintain, but every resource stays manual work.
- **Working CRUD with tests, or empty test files** (was 0016 OV-1): the tester is no longer independent, or empty tests
  give a false green.
- **Refusing without a spec, or a spec afterwards** (was 0016 OV-2): no help with the spec, or it clashes with the spec requirement.
- **Templates in `src/core/` or `.claude/`** (was 0016 OV-3): no runtime code in core; `.claude/` only works in Claude Code.
- **Role gate reads the file plan** (was 0016 OV-4): the hook grows, while hooks stay short and deterministic.
- **`--enkelvoud`, roles from the spec, `--veld`, skipping existing files** (was 0016 OV-5): guessing, parsing prose, a
  type mapping the golden path does not have, or a half result that nobody sees.
- **Plop, Hygen or `@tanstack/router-cli`** (was 0016 OV-6): a dependency for what text replacement can do.
- **Snapshot fixture or generating in the worktree** (was 0016 OV-7): does not prove that the output compiles, or leaves files
  behind in the repo.
- **Generator as an npm package** (was 0016): only makes sense once core is stable.

## Consequences

- Every run that adds a permission changes `src/shared/permissions.test.ts`; the PR names that change with a reason.
- The table pattern is in every resource of every app; an error in it is everywhere.
- What the security review of the pattern (2026-10-10, PostgreSQL 17) found, and where it lives now:
  - Table-wide insert and update grants let a client set `id` (a duplicate key answers 409: an existence oracle across
    owners) and `created_at` (a forged order). So `scripts/kit/templates/migratie.sql.tmpl` grants only `select, delete`
    on the table, and insert and update only per column of the spec, never `id`, `owner_id` or `created_at`.
  - The invariant `pg_temp.eigenaartabellen()` in `db/tests/invarianten.sql` guards this for every table with `owner_id`: no
    insert or update grant on those three columns, the four policies `to app_authenticated`, and an index that starts
    with `owner_id`.
  - Held without change: rows of other owners are invisible, an insert or update with a foreign `owner_id` gives `42501`
    (the policy fails before any foreign-key check, so no oracle), no actor sees nothing, and deleting a user cascades.
  - Spec questions the skeleton asks: may an admin see other owners' rows (then a separate `<name>_select_admin` policy with
    `(select app.is_mfa_admin())`, never `using (true)`), and what happens to the rows when the account is deleted
    (cascade is the default; retention duty needs another choice).
  - `force row level security` also binds the owner: a seed or data migration as `app_migrator` sees 0 rows. The generator
    makes no seed; a later one goes through a security definer function.
  - Open, low: `create-app.ts` validates input before the role and permission check, so a signed-in user without the right
    gets `VALIDATION` (400) instead of `FORBIDDEN` (403) and can probe a route's input schema. No change without owner
    approval; the contracts are public in `src/shared` anyway.
- The diff guard is the real boundary for what the script writes (was 0016 context 4).
- The file plan, the flags and the steps are in `docs/gouden-pad.md`, not in this ADR. Later extensions of the
  output follow from specs: the declaration for the security suite as a printed change
  ([security-suite](../specs/security-suite.md)) and the list page pattern ([lijstpagina](../specs/lijstpagina.md)).
