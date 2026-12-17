# Starter ecosystem: design

**17 December 2026 · Design only, nothing is built.** Step 2 of `docs/plans/backlog/split-inventory.md` §4, decision S1:
the starter gets a new lean ecosystem; the role gate, werkstraat and ratchet stay in the kit. Token levers from
`docs/plans/backlog/framework-refactor-review.md` §5 (cheap builders, about 2 KB always-loaded text, detail in skills)
set the budgets below. `starter/` is a staging folder; nothing in the template reads it.

Principle: the app gets the full agent street (architect, developer, reviewer, tester; docs optional) and all three
routes of framework §8, but the routes are guarded by agent prompts, the reviewer, CI and the merge rule, not by
today's role gate. The hook guards what an app cannot undo (secrets, history, schema, hooks) plus one role check (the
tester writes only tests). No path table, no Dutch/English word table, no `feiten.mjs`.

## 1. Thin guard hook (`starter/hooks/guard.mjs`, ~180 lines)

One PreToolUse hook for Bash, Edit, Write, MultiEdit and NotebookEdit. The refusals below hold for every agent; the only
role logic is the tester check after the table. Tokenizes a
Bash command with a small splitter (`;`, `&&`, `||`, `|`, env prefixes); anything it cannot parse (`eval`, `$(…)` as
command word, `sh -c`) is refused. Fails closed: an internal error is exit 2, as `rails/hooks/rolhek.mjs:25-32`.

| Refusal in the starter | Based on (`rails/hooks/lib/rolhek.mjs` unless noted) |
|---|---|
| Edit/Write of `.env`, `.env.*` (except `.env.example` read) and Bash that names them | `.claude/settings.json:6-9`, sandbox `denyRead` (`:162-166`); the hook adds the Bash path, which settings miss |
| `--no-verify`, `commit -n`, `LEFTHOOK=…`, `core.hooksPath` (config or `-c`), any `GIT_CONFIG_*`/`GIT_DIR`-style env (also via `export`) | `gitForbidden` `:2270-2273`, `forbidden` `:1931-1932`, `:1938-1940` (`GIT_ENV`), `setsHooksPath` `:2517` |
| Moving the trusted base: `git update-ref`/`config` on `refs/remotes/origin/*` or `remote.origin.*`; only `git fetch` may | `movesTrustedBase` `:2429`, `TRUSTED_CONFIG` `:2416`, `:2274-2275` (minimal subset) |
| Push to `main`, force-push (`-f`, `--force*`, `+ref`), delete `main` | `pushesMain` `:2526`, `forcePushes` `:2543`, `deletesMain` `:2377` |
| Edit of a generated file (`db/schema.snapshot.sql`, `src/api/db/schema.ts`, router tree) | `decideFile` `:509-511`; list hard-coded in the hook, not from `gates.json` |
| Edit of a migration that exists on `origin/main`; fails closed (every existing migration counts) when `origin/main` is unreadable | `decideFile` `:513-517` (`git cat-file -e origin/main:<path>`, `'zonder-origin'` at `:515`) |
| `gh pr merge`, auto-merge, `gh pr review`, labels, the same via `gh api` (merge, reviews, labels), `gh alias set`, unknown `gh` groups | `ghForbidden` `:2841-2862` |
| Setting `CI=` locally | `forbidden` `:1933-1934` |
| `git alias` with `!` | `gitForbidden` `:2279-2280` |

**Tester check (~30 lines).** Role from the payload's `agent_type` (as `roleOf` `:394-397`, which reads it at `:120`).
For `tester` only: Edit, Write, MultiEdit and NotebookEdit outside the test paths are refused, and so are Bash write
forms with a target outside them (`>`/`>>` redirects, `tee`, `sed -i`, `cp`/`mv` destination). Test paths are a
hard-coded list equal to today's `testpaden` (`.claude/gates.json:95`: `**/*.test.*`, `**/*.spec.*`, `e2e/**`,
`db/tests/**`, `test/**`). Based on `decideByRole` `:729-731` (write rights per role), reduced to this one role. The
reviewer is read-only through its `tools` list, not through the hook; architect, developer and docs have no hook
limits beyond the table.

Stays in the kit: the rest of the role split (main session vs subagent, reviewer read list from `REVIEWER_COMMANDS` `:1438`, write rights of other roles), gate
paths and owner paths (`padtabel.mjs`), spec status transitions (`:536-660`), existing-test protection (`:697-720`),
the full trusted-base logic beyond the subset above, MCP write routes, network-form drift, glob-to-`gh` heuristics, `pnpm format` whole-repo ask,
`new:resource` role check, werkstraat and SubagentStop feedback. Rationale: they protect the factory's process, not an
app's data; the owner merge and CI cover them in an app.

Known gap, accepted: Bash writes (`sed -i`, `>`) to a migration or generated file are not parsed; CI catches them
(`check:migrations`, `check:snapshot`). The hook is a first line; the GitHub ruleset (no push to `main`, required
checks, owner review) is the real merge boundary (decision 6).

The starter ships `.claude/settings.json` with the hook registration, the `.env`/secret deny list and the sandbox
block (`settings.json:5-29`, `:162-166`), and keeps `kooi.mjs` (on the manifest) for destructive experiments; the app
`CLAUDE.md` keeps one line on that.

Tests: one table-driven `guard.test.mjs` (~50 cases, allowed and refused, including tester writes in and outside test
paths), no corpus.

## 2. App skills

All five keep their golden-path steps and lose: `allowed-tools: Bash(node scripts/kit/feiten.mjs *)` and the
`!feiten.mjs` injections (replace with "read `src/shared/permissions.ts`, `src/shared/errors.ts`, `db/schema.snapshot.sql`"),
R-ids and ADR numbers (inline the one-line rule instead), `pnpm ratchet` mentions, template-vs-app branches,
`docs/template/**` links. Role names stay (architect, developer, reviewer, tester), with the app route only.

| Skill | Keeps | Loses additionally |
|---|---|---|
| `migratie` | RLS forced, grants, policies with `(select app.current_user_id())`, pgTAP per policy, `app.retention`, `security definer` rules, `pnpm db:generate`, proof (`check:secdef`, `check:migrations`, `test:db`) | `--van-pr` cloud route (kit tooling); decision-PR wording |
| `nieuw-route` | contract, `defineRoute`, permission with test per forbidden role, error code, int tests first (tester for a new or widened permission) | owner-path lookup via `feiten.mjs pad` |
| `nieuw-scherm` | kit components only, queries in `queries.ts`, `can()` guard, ErrorBoundary, e2e with axe | `check:catalogus` stays only if the catalogue ships (S4 manifest says yes) |
| `nieuwe-koppeling` | classification, stop conditions, six fields per call, app ADR, safety | about half its 101 lines: factory cross-references, ADR 0077 history |
| `spec` | `docs/specs/_template.md`, written by the architect, AC must be able to fail, `Test:` per AC, reuse check, spec review by reviewer, risk marking | ac-toets/ratchet enforcement text (S2: no "built" status), template branch (main session writes) |

Budget: each skill ≤ 40 lines except `nieuwe-koppeling` ≤ 60. Rarely used skills (`nieuwe-koppeling`) get
`disable-model-invocation: true` (lever 10).

## 3. Agents and routes

Routes (framework §8, app variant), chosen by the main session and stated in the PR:

- **Light** (limited fix within existing behaviour): developer writes a failing test, fixes, reviewer reviews.
- **Full** (new feature, page, route, permission, migration): architect writes the spec, reviewer reviews the spec,
  developer builds with tests first, reviewer reviews the code.
- **Risk** (auth, permissions, RLS, money, integrations): as full, but the tester writes the tests before the developer
  builds, and the owner approves the PR (the merge script refuses it, decision 5).

Guarding: each agent prompt states its step and hand-off; the reviewer checks the route was followed (spec present, tests
before code, tester commits first for risk work); CI and the merge rule do the rest. Only the tester boundary is in
the hook (section 1).

| Agent | Model, tools | Prompt keeps | Prompt drops |
|---|---|---|---|
| architect | opus, high; Read, Grep, Glob, Bash, Write, Edit | writes specs (skill `spec`) and app ADRs; reuse first; marks risk work | template branch, `feiten.mjs`, ADR 0090 history |
| developer | sonnet, medium; no `Agent`, no MCP | tests first per AC (outside risk work), build against spec and tester's tests, targeted checks (`vitest run <path>`, `typecheck`, `test:db`), report scope growth | `feiten.mjs`, SubagentStop wording, existing-test refusal text |
| reviewer | opus, high; Read, Grep, Glob, read-only Bash | spec review and code review, route check, layers, RLS and policy tests, permission tests, error output, DoD list, flags changed or deleted tests (decision 2); budget 25 calls; blocking / non-blocking | reviewer read-list enforcement prose, R-ROLE ids |
| tester | sonnet, medium; no `Agent`, no MCP | risk work only: failing tests per AC before the build, only in test paths | template lesson references, `feiten.mjs` |
| docs (optional) | sonnet, low | larger docs restructuring on request | template doc paths |

Budget: each prompt ≤ 30 lines (architect ≤ 40); `omitClaudeMd` where the prompt carries the rules it needs (lever 1).

## 4. Short `CLAUDE.md` for apps (≤ 80 lines, about 3 KB)

Outline: what the app is (pointer to `docs/app.md`) · stack in 4 lines · hard rules in one list (layers, `defineRoute`,
RLS, no `as`/`any`, cents, no raw HTML controls, tests next to code) · the three routes in 6 lines with the agent per
step (detail in the agent prompts) · merge rule (decision 5) · stop-and-ask triggers · destructive commands in the
cage · where detail lives (skills, `docs/gouden-pad.md`, `.claude/rules/`). Split into `AGENTS.md` plus a thin
`CLAUDE.md` is open (question 3).

## 5. Lean gate

- **pre-commit**: prettier, eslint on staged files, betterleaks (as `lefthook.yml:3-13`).
- **commit-msg**: conventional commit (small inline regex instead of `scripts/kit/commit-msg.mjs`).
- **pre-push**: `pnpm lint`, `pnpm typecheck`, `pnpm test:unit`; no scoping logic (`gate-push.mjs` stays in the kit).
- **CI**: the pre-push set plus a new small `check:house` script (replaces ratchet for the app: runs
  `dependencyViolations` from `depcruise.mjs` for layers and `pgTapVormViolations` from `check-policies.mjs`),
  `check:migrations`, `check:secdef`, `check:catalogus`, `test:db` (with `check-policies`), `ui:check` (e2e + axe),
  `check:snapshot`, and the security suite `test/security`.
- **Manifest (S4)**: `scripts/kit/depcruise.mjs`, `scripts/kit/check-migrations.mjs`, `scripts/kit/betterleaks.toml` and
  `commit-msg.mjs` (or its inline replacement) must join `.kit/starter.json` before step 3.
- **Out**: `ratchet.mjs` and everything else it imports (check-docs, language, glossary, bilingual table, schaduw,
  ac-toets, old R-ids, rename map, suppression ledger). Suppressions are already blocked by the shipped ESLint product
  rules; their messages lose R-ids in the starter.

## 6. Owner decisions (17 December 2026)

1. Guard hook location: a copy in the app (`.claude/hooks/guard.mjs`), versioned there; no runtime fetch from the kit.
   Updates arrive through a kit release and a PR in the app.
2. Existing tests: agents may edit them; the hook does not refuse. The reviewer flags every changed or deleted test.
5. Merging in an app: the main session merges a PR without a migration or permission change, through a small starter
   merge script that the hook allows (it still refuses `gh pr merge` and merges via `gh api`); every other PR goes to
   the owner.
6. GitHub ruleset: part of the starter setup, as a script or doc shipped with the starter (no push to `main`, required
   checks, owner review for PRs the merge script refuses).

7. Agent street: the app gets architect, developer, reviewer and tester (docs optional) and all three routes (light,
   full, risk), guarded by prompts, reviewer, CI and the merge rule; the hook adds only the tester check.

## 7. Open questions for the owner

3. Agent instructions: (a) `CLAUDE.md` only; (b) `AGENTS.md` plus a thin `CLAUDE.md`, as today.
4. Skill language and names: (a) keep Dutch names (`migratie`, …); (b) rename to English (`migration`, `new-route`, …).
