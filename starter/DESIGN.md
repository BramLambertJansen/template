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
| `--no-verify`, `commit -n`, `LEFTHOOK=…`, `core.hooksPath` (config or `-c`), any `GIT_CONFIG_*`/`GIT_DIR`-style env (also via `export`) | `gitForbidden` `:2270-2273`, `forbidden` `:1931-1932`, `:1938-1940` (`GIT_ENV`), `setsHooksPath` `:2517` |
| Moving the trusted base: `git update-ref`/`config` on `refs/remotes/origin/*` or `remote.origin.*`; only `git fetch` may | `movesTrustedBase` `:2429`, `TRUSTED_CONFIG` `:2416`, `:2274-2275` (minimal subset) |
| Push to `main`, force-push (`-f`, `--force*`, `+ref`), delete `main` | `pushesMain` `:2526`, `forcePushes` `:2543`, `deletesMain` `:2377` |
| Edit of a generated file (`db/schema.snapshot.sql`, `src/api/db/schema.ts`, router tree) | `decideFile` `:509-511`; list hard-coded in the hook, not from `gates.json` |
| Edit of a migration that exists on `origin/main`; fails closed (every existing migration counts) when `origin/main` is unreadable | `decideFile` `:513-517` (`git cat-file -e origin/main:<path>`, `'zonder-origin'` at `:515`) |
| `gh pr merge`, auto-merge, `gh pr review`, labels, the same via `gh api` (merge, reviews, labels), `gh alias set`, unknown `gh` groups | `ghForbidden` `:2841-2862` |
| Setting `CI=` locally | `forbidden` `:1933-1934` |
| `git alias` with `!` | `gitForbidden` `:2279-2280` |

Stays in the kit: role split (main session vs subagent, reviewer read list from `REVIEWER_COMMANDS` `:1438`), gate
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
2. Existing tests: agents may edit them; the hook does not refuse (no roles). The reviewer flags every changed or
   deleted test.
5. Merging in an app: the main session merges a PR without a migration or permission change, through a small starter
   merge script that the hook allows (it still refuses `gh pr merge` and merges via `gh api`); every other PR goes to
   the owner.
6. GitHub ruleset: part of the starter setup, as a script or doc shipped with the starter (no push to `main`, required
   checks, owner review for PRs the merge script refuses).

## 7. Open questions for the owner

3. Agent instructions: (a) `CLAUDE.md` only; (b) `AGENTS.md` plus a thin `CLAUDE.md`, as today.
4. Skill language and names: (a) keep Dutch names (`migratie`, …); (b) rename to English (`migration`, `new-route`, …).
