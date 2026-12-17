# Starter ecosystem: design

**17 December 2026 · Design only, nothing is built.** Step 2 of `docs/plans/backlog/split-inventory.md` §4, decision S1:
the starter gets a new lean ecosystem; the role gate, werkstraat and ratchet stay in the kit. Token levers from
`docs/plans/backlog/framework-refactor-review.md` §5 (cheap builders, about 2 KB always-loaded text, detail in skills)
set the budgets below. The `starter/` paths below are planned; the folder is created at step 3.

Principle: the app gets the full agent street (architect, developer, reviewer, tester; docs optional) and all three
routes of framework §8, but the routes are guarded by agent prompts, the reviewer, CI and the merge rule, not by
today's role gate. The hook guards what an app cannot undo (secrets, history, schema, hooks) plus two role checks (the
tester writes only tests, the reviewer only reads). No path table, no Dutch/English word table, no `feiten.mjs`.

**Hard boundary from day one:** CI, the GitHub ruleset and the owner merge. The hook is a first line that stops
mistakes early; it is not what makes the app safe.

## 1. Thin guard hook (`starter/hooks/guard.mjs`, size in section 1b)

One PreToolUse hook for Bash, Edit, Write, MultiEdit, NotebookEdit and `mcp__*` (the MCP matcher is needed for #19).
The KEEP rows of section 1b are the list to build from; they hold for every agent, except the two role checks below
(tester, reviewer). Bash is read with a tokenizer trimmed from `shell.mjs`; anything it cannot parse (`eval`, `$(…)`
as command word, `sh -c`) is refused. Fails closed: an internal error is exit 2, as `rails/hooks/rolhek.mjs:25-32`.
Where today's role gate asks the main session (#4), the starter hook asks the user (`ask`), for every agent.

**Tester check (~50 lines).** Role from the payload's `agent_type` (as `roleOf` `:394-397`, which reads it at `:120`).
For `tester` only: Edit, Write, MultiEdit and NotebookEdit outside the test paths are refused. Bash is an allow-list,
not a block-list (a block-list misses `node -e`, `perl -pi`, `git apply`, `dd of=`, `git diff --output`): the
reviewer's read list plus the test runners (`pnpm exec vitest run`, `pnpm test:unit`, `pnpm test:db`,
`pnpm exec playwright test`) and `mkdir`, `cp`, `mv`, `rm` with every path inside the test paths; output redirects
only to a test path; anything else is refused. Test paths are a
hard-coded list equal to today's `testpaden` (`.claude/gates.json:95`: `**/*.test.*`, `**/*.spec.*`, `e2e/**`,
`db/tests/**`, `test/**`). Based on `decideByRole` `:729-731` (write rights per role), reduced to this one role.

**Reviewer check (~80 lines, owner decision on #20).** Its `tools` list already excludes Edit and Write; the hook makes
its Bash read-only too. For `reviewer` only: Bash passes when every segment is a program on a short read list
(`git log|diff|show|status|grep|ls-files|blame`, `cat`, `head`, `tail`, `wc`, `ls`, `grep`, `rg`) with no output
redirect, no `-o`/`--output`-style write option, no option that starts a program (`rg --pre`/`--pre-glob`,
`git grep -O`/`--open-files-in-pager`, `--ext-diff`, `--textconv`) and no `.env` path; anything else is refused.
A simplified form of today's list (`REVIEWER_COMMANDS` `:1438`, `reviewerBash` `:1881`, the `rg --pre` warning at
`:210`, `-O` at `:2320`). Architect, developer and docs have no hook limits beyond section 1b.

What stays in the kit, and why, is in the refusal table (section 1b).

Known gap, accepted: Bash writes (`sed -i`, `>`) to a migration or generated file are not parsed; CI catches them
(`check:migrations`, `check:snapshot`). The hook is a first line; the GitHub ruleset (no push to `main`, required
checks, owner review) is the real merge boundary (decision 6).

The starter ships `.claude/settings.json` with the hook registration, the `.env`/secret deny list and the sandbox
block (permissions deny `settings.json:5-29`, sandbox `denyRead`/`allowRead` from `:162`), and keeps `kooi.mjs` (on the manifest) for destructive experiments; the app
`CLAUDE.md` keeps one line on that.

Tests: one table-driven `guard.test.mjs`, filled from the evidence tests named in section 1b, no corpus.

## 1b. Role-gate refusal table (owner approves before building)

Every refusal category of today's role gate (`rails/hooks/lib/rolhek.mjs`, `rails/hooks/rolhek.mjs`, the hook libraries)
with a verdict: **KEEP** in the starter v1 hook, or **KIT** (comes back per kit release when an app needs it, S3). Rule:
what protects the app or the repo goes along; in doubt, KEEP. Evidence: the `test/hooks/` files (or other test path)
whose cases the starter test copies.

| # | Category | Source | Verdict | Evidence tests |
|---|---|---|---|---|
| 1 | Secrets and `.env`: read, edit, Bash naming them; token release (`git credential`, `gh auth token`) | `settings.json:6-29`, `subagentTokens` `:2146` | KEEP (all agents; deliberately wider than today, where token release is refused for subagents only) | `test/rails/sandbox-settings.test.ts`, `rolhek-lezen` |
| 2 | Hook skipping: `--no-verify`, `commit -n`, `LEFTHOOK=`, `core.hooksPath` | `:1931`, `:2270-2273` | KEEP | `rolhek.test.ts:218-219`, `rolhek-onderhoud` |
| 3 | Git config or directory via env (`GIT_CONFIG_*`, `GIT_DIR`, also `export`) | `:1938-1940` | KEEP | `rolhek-vertrouwde-basis-env` |
| 4 | Config that persists a program (`core.pager`, `core.fsmonitor`, …) | `gitPersistsProgram` `:2476` | KEEP (ask) | `rolhek-git-config` |
| 5 | Writes into `.git/` (hooks, config) | `inGitMap` `:797` | KEEP | `rolhek-git-map` |
| 6 | Moving the trusted base (`update-ref`, `remote.origin.*`) | `movesTrustedBase` `:2429` | KEEP | `rolhek-vertrouwde-basis`, `vertrouwde-basis-anker` |
| 7 | Push to `main`, force-push, delete `main` (also via `gh api`) | `:2276-2278`, `apiVerzetMain` `:2962` | KEEP | `rolhek-onderhoud`, `rolhek-aanvalscorpus`, `rolhek-netwerkvorm` |
| 8 | Merge and auto-merge via `gh`, `gh api`, GraphQL, raw-text safety net | `ghForbidden` `:2862`, `rawForbidden` `:1216` | KEEP | `rolhek-pr-merge`, `rolhek-merge-woord`, `rolhek-gh-allowlist` |
| 9 | Approve, review comments, statuses by the agent | `:2852`, `apiWritesSelfReview` `:2894`, `:2905` | KEEP | `rolhek-gh-allowlist`, `rolhek.test.ts` |
| 10 | Labels on PRs | `zetLabel` `:2875` | KEEP | `rolhek-label` |
| 11 | Hidden `gh`: alias, unknown group, glob or variable that can be `gh` | `:2850-2851`, `globForGh` `:2004` | KEEP | `rolhek-gh-allowlist`, `shell-glob-klasse-bash` |
| 12 | Unparsable command: `eval`, `sh -c`, `env -S`, non-literal command word | `vangnetten` `:856`, `:880` | KEEP (fail closed) | `rolhek-beslisroute`, `rolhek-aanvalscorpus` |
| 13 | Git alias with `!` or `--config-env` | `shellAlias` `:2363` | KEEP | `rolhek-gh-allowlist` |
| 14 | Setting `CI=` locally | `:1933` | KEEP | none yet: new case |
| 15 | Generated files (also via heredoc) | `decideFile` `:509` | KEEP | `rolhek.test.ts:88,191` |
| 16 | Committed migrations, fail closed without `origin/main` | `:513-517` | KEEP | `rolhek-migratie`, `rolhek-migratie-basis`, `rolhek-anker-migratie` |
| 17 | Tester writes only in test paths (Edit and Bash) | `decideByRole` `:729-731` | KEEP (one role) | `rolhek-railgaten`, `werkstraat-tester-rol` |
| 18 | Destructive writes outside the worktree (`rm -rf ..`, `find / -delete`, archives) | `treeRoot` `:1422`, `archiefViaBash` `:1360` | KEEP | `rolhek-schrijfgaten`, `rolhek-archief-bash`, `rolhek-indirect-writes` |
| 19 | MCP file-write tools (skip lefthook) | `decide` `:127` | KEEP | `rolhek-netwerkvorm-vervolg` |
| 20 | Reviewer Bash read list (simplified) | `:1438-1900` | KEEP (owner decision) | `rolhek-lezen`, `rolhek-reviewer-opties` |
| 21 | Write rights of other roles, unknown agent = strictest | `:729`, `roleOf` `:394` | KIT | `rolhek-beslisroute`, `rolhek-onbekende-rol` |
| 22 | Subagent-only refusals (push, rebase, `reset --hard`, `gh issue`, formatting) | `:2283-2286`, `subagentGitHub` `:2126` | KIT | `rolhek-developer`, `rolhek.test.ts` |
| 23 | Gate paths and owner paths, `package.json` scripts | `padtabel.mjs`, `:734-760` | KIT (ruleset + review) | `rolhek-voorreview`, `rolhek-onderhoud` |
| 24 | Spec status transitions, "built" status | `:536-660` | KIT (S2) | `rolhek-gebouwd-afgeleid`, `rolhek-template-specs` |
| 25 | Existing-test protection | `:697-720` | KIT (decision 2) | `rolhek-nieuwe-test`, `rolhek-testakkoord-melding` |
| 26 | `git` write options (`--output`, pager) | `gitWriteOptions` `:2314` | KIT for other roles; tester and reviewer are covered by their allow-lists (17, 20) | `rolhek-schrijfgaten` |
| 27 | Whole-repo `pnpm format`, `new:resource` role check | `wholeRepoFormat` `:1942-1947`, `:1956-1957` | KIT | `rolhek-format-write` |
| 28 | Kit scripts and runner trust (`pr:merge`, `pr:resolve`, anchors, fresh main) | `kitScript` `:196`, `verse-main.mjs` | KIT; the starter merge script gets one allow rule (decision 5) | `rolhek-pr-merge`, `rolhek-script`, `rolhek-verse-main` |
| 29 | Lesson-issue route | `ghIssue` `:2645` | KIT (S3) | `rolhek-leerpunt` |
| 30 | Network-form drift, sandbox placeholders | `decideNetwerkvorm` `:3082`, `sandbox-plaatshouders.mjs` | KIT (cloud tooling) | `rolhek-netwerkvorm-context`, `sandbox-plaatshouders` |
| 31 | Hooks loaded from `main`, werkstraat, SubagentStop feedback | `zelfladend.mjs`, `werkstraat.mjs` | KIT (decision 1: copy in app) | `rolhek-zelfladend`, `werkstraat` |

Totals: 31 categories, 20 KEEP, 11 KIT (approved by the owner on 17 December 2026, with #20 moved to KEEP).

**Honest size (full variant, approved).** The KEEP set needs a real shell tokenizer: categories 11, 12, 18 and 20 are
only safe on top of one (today `shell.mjs`, 1052 lines). Estimate for v1: tokenizer trimmed from `shell.mjs` ~300
lines, git rules (2-4, 6-7, 13, 14) ~120, `gh` rules (8-11) ~120, file rules (1, 5, 15, 16, 19) ~80, tester check
(17) ~50, destructive writes (18) ~60, reviewer check (20) ~80, unparsable forms (12), glue and fail-closed ~40: about
**850 lines** (range 700-950), plus a test of ~170
cases copied from the evidence files. That is far below today's ~9,500 lines of hook code, but not 150. The cheaper
variant (drop 18, refuse instead of parse for 11-12) was declined.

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
  builds, and the owner approves the PR. GitHub enforces this through `CODEOWNERS` on the risk paths (decision 6,
  extended by decision 9); the merge script refuses migration and permission changes (decision 5).

Guarding: each agent prompt states its step and hand-off; the reviewer checks the route was followed (spec present, tests
before code, tester commits first for risk work); CI and the merge rule do the rest. Only the tester and reviewer boundaries are in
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
cage · where detail lives (skills, `docs/gouden-pad.md`, `.claude/rules/`). Split (decision 3): these neutral rules
go in `AGENTS.md` (the budget above); `CLAUDE.md` imports it and adds only Claude Code specifics (hooks, agents,
skills, sandbox) in ≤ 30 lines, as today.

## 5. Lean gate

- **pre-commit**: prettier, eslint on staged files, betterleaks (as `lefthook.yml:3-13`).
- **commit-msg**: conventional commit via `scripts/kit/commit-msg.mjs` (already on the starter manifest).
- **pre-push**: `pnpm lint`, `pnpm typecheck`, `pnpm test:unit`; no scoping logic (`gate-push.mjs` stays in the kit).
- **CI**: the pre-push set plus a new small `check:house` script (replaces ratchet for the app: runs
  `dependencyViolations` from `depcruise.mjs` for layers and `pgTapVormViolations` from `check-policies.mjs`),
  `check:migrations`, `check:secdef`, `check:catalogus`, `test:db` (with `check-policies`), `ui:check` (e2e + axe),
  `check:snapshot`, and the security suite `test/security`.
- **Manifest (S4)**: `scripts/kit/betterleaks.toml`, `commit-msg.mjs` and `main-achterstand.mjs` are already on
  `.kit/starter.json`; `scripts/runner.sh`, `scripts/db-generate.sh`, `scripts/db-introspect.mjs` and `scripts/db/schema-source.mjs` have joined it; `check-snapshot.sh` waits for `migratie-volgorde.mjs`. `scripts/kit/depcruise.mjs` and
  `scripts/kit/check-migrations.mjs` must still join before step 3; `check-migrations.mjs` (with `migratie-volgorde.mjs`, which
  the two snapshot scripts call) imports `rails/hooks/lib/padtabel.mjs`, `check-core.mjs` and reads `.claude/gates.json`, so it
  needs decoupling first. `starter/docs/gouden-pad.md` is the app version of the golden path (overlays `docs/gouden-pad.md`).
- **Out**: `ratchet.mjs` and everything else it imports (check-docs, language, glossary, bilingual table, schaduw,
  ac-toets, old R-ids, rename map, suppression ledger). Suppressions are already blocked by the shipped ESLint product
  rules; their messages lose R-ids in the starter.

## 6. Owner decisions (17 December 2026)

1. Guard hook location: a copy in the app (`.claude/hooks/guard.mjs`), versioned there; no runtime fetch from the kit.
   Updates arrive through a kit release and a PR in the app.
2. Existing tests: agents may edit them; the hook does not refuse. The reviewer flags every changed or deleted test.
3. Agent instructions: apps get both `AGENTS.md` (neutral rules) and `CLAUDE.md` (Claude Code additions), as today.
4. Skill names: English in the starter: `migration`, `new-route`, `new-screen`, `new-integration`, `spec` (section 2
   still names today's Dutch sources).
5. Merging in an app: the main session merges a PR without a migration or permission change, through a small starter
   merge script that the hook allows (it still refuses `gh pr merge` and merges via `gh api`); every other PR goes to
   the owner. The script checks the whole PR diff (every changed file, including the old name of a rename) and merges
   with the head `sha` it checked (match-head-commit), so a later push cannot slip in.
6. GitHub ruleset: part of the starter setup, as a script or doc shipped with the starter: no push to `main`, required
   checks, and "require review from code owners" with a `CODEOWNERS` file naming the owner for `db/migrations/**`,
   `src/shared/permissions.ts`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `.npmrc`, `mise.toml`, the merge
   script, `scripts/github-ruleset.mjs`, `.claude/**` (guard hook, settings, agents) and `.github/**`. That
   makes the owner boundary a GitHub rule: the main session cannot complete such a PR even with an edited script,
   while PRs outside those paths need no review.
7. Agent street: the app gets architect, developer, reviewer and tester (docs optional) and all three routes (light,
   full, risk), guarded by prompts, reviewer, CI and the merge rule; the hook adds the tester check (extended by
   decision 8 with the reviewer check).
8. Refusal table (section 1b): approved with #20 (reviewer Bash read-only) moved to KEEP: 20 KEEP, 11 KIT; full
   variant. Building waits for the owner's go-ahead.
9. Risk paths in `CODEOWNERS` (extends decision 6): the owner's review is also required on auth, money and
   integration paths: `src/core/api/auth/**`, `src/core/api/integrations/**`, `src/core/api/http/partner-route.ts`,
   `src/api/integrations/**`, and the money paths the app ADR names (code that handles `Cents`, payments, invoices;
   `app:init` asks for them), plus `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `.npmrc` and `mise.toml`
   (what gets installed), and `scripts/github-ruleset.mjs`. The merge script refuses the same path list, so it and the ruleset agree.
10. Agent identity: the agent works under a machine user (a second GitHub account, not a GitHub App) with a fine-grained
    PAT scoped to the repo only, without the Workflows permission; the owner is the sole code owner and approves
    owner-path PRs (GitHub does not count an author's own approval). Setup detail:
    `starter/docs/landing-boundary.md`.

No open questions remain.
