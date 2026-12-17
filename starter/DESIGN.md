# Starter ecosystem: design

**17 December 2026 · Design only, nothing is built.** Step 2 of `docs/plans/backlog/split-inventory.md` §4, decision S1:
the starter gets a new lean ecosystem; the role gate, werkstraat and ratchet stay in the kit. Token levers from
`docs/plans/backlog/framework-refactor-review.md` §5 (cheap builders, about 2 KB always-loaded text, detail in skills)
set the budgets below. `starter/` is a staging folder; nothing in the template reads it.

Principle: the starter guards what an app cannot undo (secrets, history, schema, hooks) and leaves the rest to CI,
review and the owner merge. No roles in the hook, no path table, no Dutch/English word table, no `feiten.mjs`.

## 1. Thin guard hook (`starter/hooks/guard.mjs`, ~150 lines)

One PreToolUse hook for Bash, Edit, Write, MultiEdit and NotebookEdit. Same for every agent (no role logic). Tokenizes a
Bash command with a small splitter (`;`, `&&`, `||`, `|`, env prefixes); anything it cannot parse (`eval`, `$(…)` as
command word, `sh -c`) is refused. Fails closed: an internal error is exit 2, as `rails/hooks/rolhek.mjs:25-32`.

| Refusal in the starter | Based on (`rails/hooks/lib/rolhek.mjs` unless noted) |
|---|---|
| Edit/Write of `.env`, `.env.*` (except `.env.example` read) and Bash that names them | `.claude/settings.json:6-9`, sandbox `denyRead` (`:162-166`); the hook adds the Bash path, which settings miss |
| `--no-verify`, `commit -n`, `LEFTHOOK=…`, `core.hooksPath` (config or `-c`) | `gitForbidden` `:2270-2273`, `forbidden` `:1931-1932`, `setsHooksPath` `:2517` |
| Push to `main`, force-push (`-f`, `--force*`, `+ref`), delete `main` | `pushesMain` `:2526`, `forcePushes` `:2543`, `deletesMain` `:2377` |
| Edit of a generated file (`db/schema.snapshot.sql`, `src/api/db/schema.ts`, router tree) | `decideFile` `:509-511`; list hard-coded in the hook, not from `gates.json` |
| Edit of a migration that exists on `origin/main` | `decideFile` `:513-517` (`git cat-file -e origin/main:<path>`) |
| `gh pr merge`, auto-merge, `gh pr review`, labels via `gh` | `ghForbidden` `:2849-2866` (subset: merge, review, label) |
| Setting `CI=` locally | `forbidden` `:1933-1934` |
| `git alias` with `!` | `gitForbidden` `:2279-2280` |

Stays in the kit: role split (main session vs subagent, reviewer read list `:1531-1900`), gate paths and owner paths
(`padtabel.mjs`), spec status transitions (`:536-660`), existing-test protection (`:697-720`), trusted-base checks
(`movesTrustedBase`), MCP write routes, network-form drift, glob-to-`gh` heuristics, `pnpm format` whole-repo ask,
`new:resource` role check, werkstraat and SubagentStop feedback. Rationale: they protect the factory's process, not an
app's data; the owner merge and CI cover them in an app.

Tests: one table-driven `guard.test.mjs` (~40 cases, allowed and refused), no corpus.

## 2. App skills

All five keep their golden-path steps and lose: `allowed-tools: Bash(node scripts/kit/feiten.mjs *)` and the
`!feiten.mjs` injections (replace with "read `src/shared/permissions.ts`, `src/shared/errors.ts`, `db/schema.snapshot.sql`"),
R-ids and ADR numbers (inline the one-line rule instead), `pnpm ratchet` mentions, template-vs-app branches, role
names other than builder and reviewer, `docs/template/**` links.

| Skill | Keeps | Loses additionally |
|---|---|---|
| `migratie` | RLS forced, grants, policies with `(select app.current_user_id())`, pgTAP per policy, `app.retention`, `security definer` rules, `pnpm db:generate`, proof (`check:secdef`, `check:migrations`, `test:db`) | `--van-pr` cloud route (kit tooling); decision-PR wording |
| `nieuw-route` | contract, `defineRoute`, permission with test per forbidden role, error code, int tests first | owner-path lookup via `feiten.mjs pad`, tester role |
| `nieuw-scherm` | kit components only, queries in `queries.ts`, `can()` guard, ErrorBoundary, e2e with axe | `check:catalogus` stays only if the catalogue ships (S4 manifest says yes) |
| `nieuwe-koppeling` | classification, stop conditions, six fields per call, app ADR, safety | about half its 101 lines: factory cross-references, ADR 0077 history |
| `spec` | `docs/specs/_template.md`, AC must be able to fail, `Test:` per AC, reuse check, spec review by reviewer | ac-toets/ratchet enforcement text (S2: no "built" status), architect role |

Budget: each skill ≤ 40 lines except `nieuwe-koppeling` ≤ 60. Rarely used skills (`nieuwe-koppeling`) get
`disable-model-invocation: true` (lever 10).

## 3. Agents: builder and reviewer

- **builder** (`model: sonnet`, `effort: medium`, no `Agent`, no MCP): tests first per AC, build against the spec, run
  targeted checks (`vitest run <path>`, `typecheck`, `test:db` when DB), report scope growth, never review itself.
  Drops: route choice light/full, tester hand-off, `feiten.mjs`, SubagentStop wording.
- **reviewer** (`model: opus`, `effort: high`, tools Read, Grep, Glob, read-only Bash): spec review before building,
  code review after; checks layers, RLS and policy tests, permission tests, error output, DoD list; budget 25 calls,
  findings as blocking / non-blocking. Drops: reviewer read-list enforcement prose, R-ROLE ids, framework §8 references.

Each prompt ≤ 30 lines; `omitClaudeMd` where the prompt already carries the rules it needs (lever 1).

## 4. Short `CLAUDE.md` for apps (≤ 60 lines, about 2 KB)

Outline: what the app is (pointer to `docs/app.md`) · stack in 4 lines · hard rules in one list (layers, `defineRoute`,
RLS, no `as`/`any`, cents, no raw HTML controls, tests next to code) · route: spec → reviewer → builder → reviewer →
PR, owner merges · stop-and-ask triggers · where detail lives (skills, `docs/gouden-pad.md`, `.claude/rules/`). No
`AGENTS.md` split unless the owner wants Codex support (question 3).

## 5. Lean gate

- **pre-commit**: prettier, eslint on staged files, betterleaks (as `lefthook.yml:3-13`).
- **commit-msg**: conventional commit (small inline regex instead of `scripts/kit/commit-msg.mjs`).
- **pre-push**: `pnpm lint`, `pnpm typecheck`, `pnpm test` (unit); no scoping logic (`gate-push.mjs` stays in the kit).
- **CI**: the pre-push set plus `depcruise` (layers), `check:migrations`, `check:secdef`, `test:db` (with
  `check-policies`), `ui:check` (e2e + axe), `check:snapshot`, and the security suite `test/security`.
- **Out**: `ratchet.mjs` and everything it imports apart from `pgTapVormViolations` and `dependencyViolations`
  (check-docs, language, glossary, bilingual table, schaduw, ac-toets, old R-ids, rename map, suppression ledger).
  Suppressions are already blocked by ESLint (`R-CODE-04` rules ship with the product rules).

## 6. Open questions for the owner

1. Guard hook location: (a) `.claude/hooks/guard.mjs` in the app, versioned with it; (b) loaded from the kit repo per
   release tag.
2. Edits to existing tests: (a) allowed, the reviewer checks; (b) the hook refuses them for the builder (needs roles).
3. Agent instructions: (a) `CLAUDE.md` only; (b) `AGENTS.md` plus a thin `CLAUDE.md`, as today.
4. Skill language and names: (a) keep Dutch names (`migratie`, …); (b) rename to English (`migration`, `new-route`, …).
5. Who merges in an app: (a) always the owner; (b) the main session for PRs without migrations or permissions.
