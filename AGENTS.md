# AGENTS.md

Web app template, built by agents within enforced boundaries. Binding rulebook: `docs/framework.md` (R-ids; in case of doubt it wins, then the owner); progress `docs/roadmap.md`; the why `docs/template/adr/` (app: `docs/adr/`).

## Status

What is not in `package.json` or the repo does not exist: do not invent commands, scripts or files; done = output of the proving check (R-PRIN-11).

## Stack

- `src/web`: Vite + React SPA. `src/api`: Hono, entry `src/api/server.ts` (:8787); host adapters only in `deploy/<host>/` (R-ARCH-05). `src/core/api/auth`: Better Auth, session cookie (R-AUTH-01, R-AUTH-02).
- `db/`: dbmate, pgTAP, `schema.snapshot.sql` (generated), roles in `db/init/` (R-DB-01). Versions: `mise.toml`, `package.json` (R-PROV-04). Provider per app ADR (R-PRIN-05, R-PROV-01). Local: `compose.yaml` (Postgres 17 + pgTAP, Mailpit).
- `src/core/shared`: `can()`, base error codes and limits, branded IDs, `Cents`, cursor, `assert()`, `unsafeCast()`. `src/shared`: zod schemas, `permissions.ts`, own error codes, `limits.ts`, IDs of the app.

## Rules

If a rule conflicts with the task: stop and ask, circumvent or weaken nothing (R-WORK-20, R-PRIN-09). Exceptions: a closed list in framework §3.

**Layers**
- `src/core` is template: an app does not change it but registers extensions; core never imports app code (R-LAYER-01, R-LAYER-02, R-ARCH-01).
- `src/web`: data only via `src/web/lib/api.ts`; no database driver, ORM, provider SDK or import from `src/api`, not even types (R-LAYER-03). `shared` imports nothing from `web` or `api` (R-LAYER-04).
- Database connections only in `src/core/api/db` and `src/core/api/auth` (R-LAYER-05); `src/core/api/db` exports only `withUser()`, `withJob()`, `checkJobsDatabase()`, `purgeAppTables()`, `pingDatabase()`, `closeDatabase()`, `createAuditFn()` (only `app.audit` in the `tx`, no pool), `readIntegrationSwitch()`, `testing.ts` (R-LAYER-06).
- `process.env` only in `src/core/api/env.ts`, `import.meta.env` only in `src/core/web/lib/env.ts`, `MIGRATOR_DATABASE_URL` only in `scripts/`, `test/`, `e2e/`; `VITE_` only public (R-LAYER-08).

**API**
- Route only via `defineRoute(contract, handler[, { prepare }])` or `definePartnerRoute`, contract from `defineContract` (input `.strict()`); new permission in `src/shared/permissions.ts` with a test per forbidden role (R-WORK-09, R-CODE-03, R-TEST-03).
- Handler uses `ctx.actor`; do not look up the user yourself, do not catch Postgres errors (R-DB-04). Error to the outside only `{ code, requestId }`, never a stack trace or SQL (R-SEC-02).

**Database**
- Every table: RLS enabled and forced, explicit grants in the same migration, policies with `(select app.current_user_id())`, per policy a pgTAP test by name; no provider functions such as `auth.uid()` (R-DB-05, R-PROV-02).
- `security definer` only with `set search_path = ''`, fully qualified names, owner `app_definer` (R-DB-09).
- Never change a committed migration, make a new one (expand/contract); no roles in migrations (R-DB-07, R-DB-01).
- Never `SET ROLE` or `set_config(…, false)` (leaks to the next user); `set_config`/`current_setting` only in `src/core/api/db` (R-CODE-08).

**Types and code**
- No `x as T`, `any`, `@ts-ignore` or `eslint-disable`; the way out is `unsafeCast(value, reden)` (R-CODE-04).
- Amounts in whole cents (`Cents`), time `timestamptz`/ISO string, limits only from `limits.ts` (R-CODE-07).
- Functions ≤ 60 lines (`.ts`) or 120 (`.tsx`), max 3 parameters, depth 3 (R-CODE-02).

**Frontend**
- No raw `<button> <input> <select> <textarea> <dialog> <a>` outside `src/core/web/ui` and `src/web/ui` (R-UI-05); in `features/` only layout classes, no colors, arbitrary values, `!` or `dark:` (R-UI-04).
- `useQuery`/`useMutation` only in `queries.ts`, `fetch(` only in the API client, forms via `<Form>` (R-WEB-02, R-WEB-03, R-WEB-04).
- No global store or `matchMedia`/`userAgent`/`isMobile`; every route has a `can()` guard and an ErrorBoundary (R-WEB-01). If no component fits: stop and propose a variant (R-UI-03).

**Tests**
- Add tests; change an existing one only when a spec or task changes the behavior, with the reason in the PR; delete or skip only with owner approval; if it seems wrong: put it to the owner (R-TEST-02).
- Unit `*.test.ts(x)` next to the code, integration `*.int.test.ts` (`pnpm test:db`), e2e in `e2e/`; integration and e2e against the real local stack, never mocked (R-TEST-01). New resource in `test/security/resources.ts` (`pnpm new:resource`, samples: tester) (R-TEST-04).

**Repo and boundaries**
- Do not edit generated files or `.env*`; `.env.example` is protected (R-REPO-03, R-SEC-05).
- Two axes per path, `node scripts/kit/feiten.mjs pad <pad>` (R-REPO-03): **gate path** (`schrijven` ≥ `gate`): the role gate enforces R-WORK-10; **owner path**: the owner merges. Functional UI in the template: mini spec, code, tests, user docs in one PR without a prior decision, limited fixes without a mini spec; not for auth, other core, dependencies, agent instructions, safeguards (R-WORK-18, R-EXC-04, R-WORK-03). In an app core is closed (R-ARCH-07).
- The architect or main session sets the status in the proposal, the owner merge is the decision; `gebouwd` follows from the AC coverage (R-WORK-08). Only the owner merges (temporarily, until repo split step 3 and before 2027-01-01 UTC, the main session may also land owner-path PRs, never floor, deleted-test, settings, hook or workflow PRs: framework R-REPO-01), except a PR without an owner path and without a changed status line of a spec: the main session merges it via `pnpm pr:merge`, reports PR and SHA and follows the CI on `main` (R-REPO-01). No new dependency without approval (R-SEC-06).
- Never push to `main` or use `--no-verify`, merge only via `pnpm pr:merge`; one topic per PR, conventional commits (R-REPO-05). No self-review, PR label or check status (R-WORK-17, R-ROLE-08, R-ROLE-12).
- A command that can delete or overwrite outside its worktree and that you did not literally write yourself (corpus row, fragment, generated), or a destructive experiment: only in the cage (`node scripts/kit/kooi.mjs`, `inKooi`); a worktree is no boundary, also outside the repo and in the cloud (R-TOOL-03).
- No `docker` or runner override; run runner checks yourself or fetch CI evidence (`pnpm pr:verify`, `docs/operations/agent-doorloop.md`) (R-TOOL-02, R-RUNNER-03). External services via their CLI (`gh`); MCP only read-only, version pinned, except a lesson issue (create, update, close) or a PR in the cloud (ADR 0078, 0101) (R-SEC-09, R-ROLE-12).

## Working agreements

- Commands for the user: numbers, terminal, worktree, outcome in text; commands bare in one block, one per line, values filled in, no numbers or prompt characters; split only for interaction, verification or another terminal; not in prose (R-WORK-21).
- If a decision is missing: ask, no assumption (R-WORK-20). Ask right away via the question prompt (concrete, short options, bundled, apart from explanation); without a question tool: say so and ask the question separately; no confirmation for permitted work (R-WORK-21).
- Behavior, API, configuration or conventions changed: the doc goes along in the same PR, briefly with `bestand:regel` (R-WORK-15).
- New feature/page/interaction, migration, route or permission: spec (app: architect; template: main session, architect at the request of the owner or main session; for risk work the main session proposes it to the owner), after spec review build in the same PR; reuse a fitting spec; a separate tester only for risk work, also light (R-WORK-03); critical work: the owner approves the PR, in an app first a decision PR (R-WORK-04, R-WORK-05, R-WORK-07).
- Route: light only for limited fixes within existing behavior, otherwise full: framework §8 (R-WORK-03, R-WORK-04). Follow `docs/dod.md` aware of the phase; deliver only with a passing result of existing checks (or owner approval), report what does not exist yet (R-WORK-22).
- Reply in the language the user writes in. Everything written to git or GitHub, and everything code prints, is English (R-CODE-10; UI text and parsed keywords switch in their own phase). Roadmap item, rail or ADR only with a trigger, otherwise ask the owner (R-PRIN-08). If a rule demonstrably makes the work worse or slower: report rule, cost, proposal; follow it until the owner decides (R-PRIN-12).
- Start with task-relevant facts (`node scripts/kit/feiten.mjs gates specs fase`; `componenten` only for UI; `recepten` for git, gh and CI); the rulebook per affected chapter: `feiten.mjs hoofdstuk <n>` (R-WORK-01, R-DOC-05).
- Runtime-specific instructions apply only to that runtime: hooks in `.claude/` work only in Claude Code; elsewhere CI, the ruleset on GitHub and the owner merge are the boundary. Never claim a setting you cannot read (R-WORK-23).

## Where a rule lives

Type or `defineRoute` → lint rule or check → golden path/template → `.claude/rules/` → this file; prose that could be a check is a roadmap task (R-DOC-02).
