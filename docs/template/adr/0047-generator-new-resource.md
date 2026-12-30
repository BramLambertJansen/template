# 0047 — Generator `pnpm new:resource`

Status: accepted
Revised: 2026-11-03 (#477): point 9 follows [0073](0073-een-proefkopie-per-pr.md): the check runs in the template after `app:init`
in the same copy, one suite for both

Revised: 2026-11-03 (#469): changed by [0073](0073-een-proefkopie-per-pr.md) point 9
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision
Revised: 2026-12-18: the findings of the table pattern review (a file in the removed review folder) moved into Consequences; no change in decision
Revised: 2026-12-27: by [0133](0133-apps-only-from-the-starter.md) point 4, in point 9: the copy is the assembled starter, and the steps are the fast checks of the starter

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
- The table-pattern review (security review of 2026-10-10 on PostgreSQL 17; its file is removed, the labels below are the
  ones the templates and the invariant cite). A1 to A3 and B2 to B6 went into the generator templates (#52); B1 is the invariant.
  - **A1, A2** Table-wide insert and update grants let a client set `id` (a duplicate key answers 409: an existence
    oracle across owners) and change `id` or `created_at` of its own row (a forged order, broken references). So
    `scripts/kit/templates/migratie.sql.tmpl` grants only `select, delete` on the table, and insert and update only per
    column of the spec, never `id`, `owner_id` or `created_at`.
  - **A3** The generator makes no fields, so `app_authenticated` has no insert or update right until the spec's
    migration adds the columns and their grants. A policy without a right gives `permission denied`; a right without a
    policy gives silent 0 rows. The generator writes all four policies, so a forgotten policy is caught by B1.
  - **B1** The invariant `pg_temp.eigenaartabellen()` in `db/tests/invarianten.sql` guards this for every table with
    `owner_id`: no insert or update grant on those three columns, the four policies `to app_authenticated`, and an index
    that starts with `owner_id`.
  - **B2** An admin role with `<name>:read` still sees only its own rows through RLS. The spec skeleton asks whether an
    admin sees rows of others; if so a separate `<name>_select_admin` policy with `(select app.is_mfa_admin())`, never
    `using (true)`.
  - **B3** `on delete cascade` is the default (right for privacy, wrong for data with a retention duty); the skeleton asks
    what happens to the rows when the account goes.
  - **B4** A list has a fixed maximum page size (`queries.ts` and the list contract); a list without a limit is API4.
  - **B5** `force row level security` also binds the owner: a seed or data migration as `app_migrator` sees 0 rows.
    The generator makes no seed; a later one goes through a security definer function.
  - **B6** `owner_id` is `text` (like `better_auth."user".id`); `id` is `uuid` with `gen_random_uuid()`, branded in
    `db/ids.json`.
  - **What holds** (`Wat standhoudt` in the original review; observed on PostgreSQL 17; the minimum for the tester's pgTAP per policy, each assert starting with
    the policy name, A1 and A2 as `throws_ok … '42501'`):
    - reading, changing or deleting a row of another owner affects 0 rows and raises nothing (policy `using`);
    - an insert with another owner's `owner_id` and an `update … set owner_id` that gives the row away both raise
      `42501` (policy `with check`); an unknown `owner_id` gives `42501` before any foreign-key error, so no oracle;
    - without an actor (`app.user_id` empty) nothing is visible and an insert fails;
    - `api_user` without `set local role` gets `permission denied for schema public` (noinherit);
    - `TRUNCATE` by `app_authenticated` is refused (also in `invarianten.sql`);
    - deleting a user through `auth_service` removes the rows (`on delete cascade`; referential integrity ignores RLS);
    - the select policy plans as an InitPlan on `(select app.current_user_id())` with an index scan on `owner_id`;
    - a 501 handler is reached only by a caller with the right, in the order session, input, role, permission.
  - Open, low: `create-app.ts` validates input before the role and permission check, so a signed-in user without the
    right gets `VALIDATION` (400) instead of `FORBIDDEN` (403) and can probe a route's input schema. No change without
    owner approval; the contracts are public in `src/shared` anyway.
- The diff guard is the real boundary for what the script writes (was 0016 context 4).
- The file plan, the flags and the steps are in `docs/gouden-pad.md`, not in this ADR. Later extensions of the
  output follow from specs: the declaration for the security suite as a printed change
  ([security-suite](../specs/security-suite.md)) and the list page pattern ([lijstpagina](../specs/lijstpagina.md)).
