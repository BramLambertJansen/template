# Framework refactor: review

**16 December 2026 · Review of `framework-refactor.md` (15 December draft).** Research only; nothing is built. Measured
at `1f7803fc`. Sources: the repo at HEAD, the GitHub API (last 90 days), the official Claude Code docs, and nine external
repos read through the web. Owner answers from this session are recorded in section 1 as decisions.

## 0. Verdict in five lines

1. The proposal diagnoses the wrong main cost. The framework mainly builds itself: about 10% of the last 100 merged PRs
   changed app behaviour, and 64% of all `fix` PRs in 90 days repaired the framework itself. Token levers come second.
2. The separation between building **the** framework and building **with** it should be physical, not a path check:
   a kit repo (core and modules as packages, agents and skills as a plugin, an example app) and clean app repos. There
   are no apps yet, so this is the cheapest moment it will ever be (owner decision O2).
3. Keep the operating model of section 2a (consultant, brief, one writer, clean-context reviewer). It matches what
   every external repo converges on.
4. Shrink the in-session role gate to a thin deny list. The sandbox, CI, the GitHub ruleset and the safety code already
   in `src/` carry the floor. Today the gate also blocked three of four research subagents in this review.
5. Measure first with `/usage` and `/context`; then apply the cheap, verified token levers (agent `model`, `effort`,
   `omitClaudeMd`, `tools`; `/clear` discipline).

## 1. Owner answers in this session (16 December 2026)

| # | Question | Answer |
|---|---|---|
| O1 | What strength must not be lost? | All four: safe data (RLS, permission checks with tests), core locked, consistent building (recipes, generators), real checks (green means done; risk work gets a separate review). Added: **modular**. An app extends core through extensions and never edits core, so a core update breaks nothing. Later something like a marketplace |
| O2 | What bothers you about the mix of factory and app? | All of it: apps carry the factory, sessions mix, and the process is too heavy for the factory |
| O3 | How to separate? | **Kit repo plus app repos** |
| O4 | Do apps exist on the template? | **No.** Free to rebuild |
| O5 | Who builds with the framework? | The owner now; soon non-developers |
| O6 | What is a module? | Both reusable features and extension points, **later**. Extension points first |
| O7 | Where is a brief approved? | **In the conversation.** The consultant then files it in GitHub itself |
| O8 | Plan | Max 5x |
| O9 | External repos | **Factory:** use them, on a curated list (always on / per situation / available but off), as long as they do not clash. **Product:** build our own skills from the gurus' principles and maintain them |
| O10 | Learning | A self-learning loop in both worlds: agents, workflow, use of subagents and interaction with the user are sharpened after every run |
| O11 | Building in the framework | Must be easy because agents already know how: a "how to" per kind of factory task |
| O12 | Principle | Nothing may get worse, but the current design is not the truth. A different design with the same result is welcome. Challenge the owner |

Still open, asked but not answered: Q1, whether the new kit repo goes English at once (the English-conversion tooling
then disappears); Q2, whether to finish the rebuild first or let the first real app drive it.

## 2. Section 1 numbers at HEAD

Method: `git ls-files`, Node line counts (script in the session scratchpad), `pnpm leespad`, `.claude/settings.json`.

| Claim | Verdict |
|---|---|
| Framework tests / app-facing tests 210,100 / 37,184 lines; 1,422 of 1,592 test files | **Wrong.** 1,236 test files, 189,932 lines. Framework (`test/scripts`, `test/rails`, `test/hooks`, `test/docs`): 740 files, 124,005 lines. Product (`src/**` tests, `db/tests`, `e2e`, other `test/*`): ~496 files, ~66,000 lines. Ratio about 65/35, not 85/15. Still large |
| `scripts/` + `rails/` / `src/` 40,336 / 53,449 | **Roughly confirmed:** 38,649 / 52,879 code lines (`.ts/.tsx/.mjs/.js/.cjs`). Of `src/`, 29,539 lines are tests |
| `docs/template/` 3.09 MB, 77 ADRs, 128 specs | **Confirmed:** 3,087,862 B; 77; 128. Specs alone are 2.6 MB |
| 199 R-ids | **Confirmed** |
| Mandatory reading per feature ~103 KB | **Wrong:** 116,306 B for `nieuwe-feature` (`pnpm leespad`); light fix 28 KB; review 37 KB. All three are above their own threshold |
| Loaded every session 12.3 KB | **Confirmed** for `CLAUDE.md` + `AGENTS.md` + `docs/app.md` (12,345 B). Excludes the skill listing, tool definitions and path-scoped rules (up to 27 KB when triggered) |
| Developer model `inherit` | **Confirmed.** The tester and docs agents run on `sonnet`; architect and reviewer on `opus` |
| 13 excluded sandbox commands, 34 ask, 36 allow | **Confirmed.** Also 58 deny rules; `defaultMode: acceptEdits` |
| Role gate ~10,000 lines with 582 test files | **Partly wrong.** `rails/` is 10,137 lines, but the role gate proper is ~4,900 (`rolhek.mjs` 3,202, own shell parser `shell.mjs` 1,052, context and authority modules). Test files: `test/rails` 372 + `test/hooks` 120 = 492 |
| ~20 of 77 ADRs are product decisions | **Confirmed by title.** Borderline: 0096 (CI cache) and 0110 (pnpm 12) are toolchain and ship |
| `docs/template/` travels to every app | **Confirmed.** `app-init.mjs` removes none of `docs/template`, `rails/`, `scripts/kit`, `test/rails`; updates merge `main` (`bijhalen.mjs`) |

New facts the proposal lacks (GitHub API, 17 September to 16 December 2026):

| Fact | Value |
|---|---|
| Merged PRs in 90 days | 1,061 |
| Last 100 merged PRs | 68 factory only, 2 product only, 27 mixed (19 of them English sweeps), 3 docs only. **About 10 change app behaviour** |
| `fix` PRs in 90 days | 235; 64% framework (kit, role gate, hooks, rails), 18% app code |
| Lessons (`leerpunt`) | 279 in 7 weeks; 57 open; median 2 days to close; 125 closed with a linked PR; ~15–22 came from an app, none after 18 November |
| Failed CI runs | 509; mostly `ui:check` (flaky, 13 of 15 sampled reds on `main`) and `gate:fast`; `guard` failures are one burst on 3–4 November |
| Visible owner decisions on GitHub after a PR opened | 0 of the last 40 PRs. Decisions happen in chat, so R14 cannot be measured on GitHub |

## 3. Clean-slate comparison (R22)

A fresh agent that read only `package.json`, `src/`, `db/` and the external repos designed the smallest workflow.
Summary:

- **Separation:** kit repo (`@kit/core`, eslint config, base migrations and pgTAP invariants, a reusable CI workflow, a
  Claude Code plugin) and app repos that pin it. Core sits in `node_modules`, so `check-core`, core path rules and core
  owner paths become unnecessary.
- **Roles:** the main session as consultant (strong model), a `builder` (Sonnet, Opus for risk) and a `reviewer` (fresh
  context; brief plus diff; re-checks each finding). No architect or tester agent; research uses built-in Explore.
- **Skills (~410 lines, loaded on use):** `intake`, `deliver`, `new-resource`, `migration`, `screen`, `retro`. Kit only:
  `core-change`, `release`.
- **Hooks (~110 lines):** a deny list (`.env*`, generated files, committed migrations, `node_modules/@kit`,
  `--no-verify`, push to main), check-on-stop, format-on-edit.
- **Always loaded:** about 2 KB of `CLAUDE.md` plus two path-scoped rule files.
- **Floor by layer:** types and `createApp` (routes), `withUser` (RLS context), ESLint and dependency-cruiser (layers),
  pgTAP invariants (RLS forced, grants, policy tests), gitleaks and push protection (secrets), CODEOWNERS on risk paths,
  a ruleset with required checks.

Its key observation: most of the floor already lives in code. `createApp` refuses routes not made with `defineRoute`;
`withUser` refuses an unclean connection, sets the role and reads the user role from the database; the permission
table has negative tests; pgTAP invariant files exist.

**Comparison: what today's framework has and the clean slate lacks**

| Part today | Caught a real error? (R6 evidence) | Verdict |
|---|---|---|
| Role gate with own shell parser (~4,900 lines, 492 test files) | 21 `fix(rolhek)` PRs in 90 days fixed the gate itself. No data shows it stopped an app-level error that the sandbox, CI or the ruleset would have missed. It blocked three of four research agents in this review (clone and scratch writes refused) | Shrink to a thin deny list (~100–150 lines). Keep the negative security tests |
| R-id ledger, 199 R-ids, 73 KB rulebook | Not a check | Drop as a separate layer; rules live in the check, the skill or the type that enforces them (C3) |
| `feiten.mjs` facts tool | Saves reading; no catch | Keep the idea as recipes and a slim facts command in the kit |
| Architect and tester agents | Unknown | Keep as tiers, not as fixed steps. The tester only for risk work (already so) |
| Lessons with proof bot (`leerpunt-bewijs`, 35 failed runs) | Process only | Replace with the retro (section 5 of the proposal) |
| Spec and ADR machinery for every change | Process | One living spec per base element; ADRs only for product decisions |
| Cage (`kooi`) for destructive commands | Unknown | Keep if R6 shows use; otherwise the sandbox is the cage |
| English-conversion tooling | Transitional | Drop with Q1 |
| Shadow mode, readiness meters, reading budgets | Measurement only | Replace with `/usage`, `/context` and one size budget in CI |

The clean slate also lacks things that today's framework has and should keep: the generators (`new:resource`), the UI
kit checks, the pgTAP security suite, the release mechanics. Those are product strength (O1).

## 4. Per section: keep, change or drop

| Section | Verdict | Reason |
|---|---|---|
| 1 Problem and goals | **Change.** Add goal 0: the factory stops building itself; growth only when an app needs it | The PR data (section 2) shows this is the largest cost |
| 1 Permission prompt classes | **Keep** | Matches the docs: excluded sandbox commands still prompt unless an allow rule covers them; a `PermissionRequest` hook can allow or deny by rule |
| 2a Operating model | **Keep.** Brief approved in the conversation (O7), filed in GitHub by the consultant | Consensus across Superpowers, Pocock, EGM, feature-dev and BMAD: intake with a recommendation per question, approval gate, one writer, fresh-context review |
| 2a Two tracks | **Change:** use a measurable threshold, as BMAD does (one-shot at most ~100 lines and 5 files, no risk path), instead of judgement | Fewer arguments, fewer misroutes |
| 2b Principles | **Keep** | — |
| 2c Two kinds of work, `check:mode`, kind guard | **Change:** replace with two repos (O3). `check:mode` and the session kind guard become unnecessary: a session works in one repo | A physical boundary needs no guard (C9) |
| 2c Docs that ship | **Keep** the rule; it falls out of the repo split. App repos get product ADRs and living specs only | — |
| 2c Work in tickets | **Keep** | The board already exists implicitly; 65 open issues |
| 3 Orchestrator and routing table | **Keep, simplify.** Put `model` and `effort` in agent frontmatter, not in `.kit/routing.json` plus a hook. Per-call overrides exist (`model`, `effort`) for escalation | Verified: frontmatter supports `model`, `effort`, `skills`, `omitClaudeMd`, `tools`, `maxTurns`. A PreToolUse hook on the Agent tool sees `model`; `effort` in its input is not documented, so a refusing hook may not work (R3) |
| 3 Context packets and return contract | **Keep** | The return codes copy Superpowers; the report goes to a file and the chat gets the path (EGM) |
| 4 Factory route C | **Keep**, as a `CLAUDE.md` of at most 60 lines plus recipe skills in the kit repo (O11) | One page and the checkers, as proposed |
| 4 Risk tiers and challenge questions | **Keep** | — |
| 5 Learning loop | **Keep and widen** (O10): the retro asks about agents, workflow, subagent use and user interaction | — |
| 5 Skill rules | **Change:** cheap evals first. A deterministic trigger test in CI (addyosmani: ≥3 positive and ≥2 negative prompts per skill, TF-IDF, zero tokens), then skill-creator style with-skill versus baseline runs only when a skill changes | Evals cost tokens; the cheap layer catches most misfires |
| 6 Token levers | **Change:** reorder by verified effect (section 6 below) | — |
| 7 Guardrails, max five mechanisms | **Keep**; the canary becomes "build the example app in the kit repo" | — |
| 8 External repos | **Change:** split into a factory list and a product rule (O9, section 7 below) | — |
| Appendix A Constitution | **Change** C11 (frontmatter instead of routing file) and C17 (two repos instead of path enforcement). Add C19: the factory grows only when an app needs it | — |
| Appendix B Cleanup | **Keep**; most items disappear by not copying them into the kit repo | Moving is cheaper than deleting in place |
| Appendix C Setup advice | **Keep**, minus the routing hook | — |

Better option the proposal missed: **do not clean up in place; rebuild by moving.** Start the kit repo, move in what
earns its place (core, generators, UI kit, pgTAP suite, CI, recipes), and leave the rest behind in this repo, which
becomes the archive. Every moved part keeps its tests. "Nothing gets worse" (O12) is then checkable: the floor's
negative tests run green in the new repo before anything is called done.

## 5. Research questions R1–R25

| ID | Answer |
|---|---|
| R1 | Not measured yet. Transcripts of the owner's machine are not in this cloud session. Use `/usage` (7-day view: share per subagent, skill and MCP server, cache hit rate) and `ccusage blocks --active` locally |
| R2 | Done, section 2 |
| R3 | Yes: frontmatter `model` and `effort`, and per-call `model` and `effort` (v2.1.292+; installed 2.1.348). A PreToolUse hook sees `model` in the Agent tool input; `effort` is not documented there. Test with a logging hook before relying on it |
| R4 | Editing `CLAUDE.md` mid-session does not break the cache. A model switch, `opusplan` toggles, a changed MCP or tool set and fast-mode toggles do. Cache reads count toward the limit. Subagents get a 5-minute cache TTL, the main session 1 hour on a subscription |
| R5 | `werkstraat.mjs` injects text only on failure (Stop: typecheck, lint, related tests, max 40 lines) plus one docs-drift reminder per session; `postEdit` injects a migration hint. `meting.mjs` runs on every tool call (Pre and Post, no matcher) but adds no context. Extra Stop turns: not countable without transcripts |
| R6 | Partly answered (section 2). Failing CI is dominated by flaky `ui:check`. Which role-gate rule caught a real error cannot be read from GitHub; `meting` logs on the owner's machine hold the `PermissionDenied` records |
| R7 | Cloud sessions do not load user-level plugins. Whether committed project `enabledPlugins` load in the cloud is not documented: test it. Consequence: factory plugins must be enabled in the kit repo's `.claude/settings.json`, not at user level, or the cloud will not have them |
| R8 | 279 lessons; 222 closed; 125 with a linked PR (56%); median 2 days; 15–22 from apps, none after 18 November |
| R9 | Not run. Do it in the kit repo, where route C is the only route |
| R10 | Not run. External evidence: about 10 times fewer tokens on structural queries, but lower answer quality (83% versus 92%) in one preprint, plus a background daemon. Do not adopt now |
| R11 | Not run. In the two-repo design the canary is "build the example app from scratch in CI", which needs no unattended app-init |
| R12 | Not run. No current skill has evals or trigger tests |
| R13 | Not run. Propose it as the first measured trial in the kit repo |
| R14 | Not measurable on GitHub: 0 visible owner decisions in 40 PRs. Measure in the retro: "late questions: n" |
| R15 | Made unnecessary by two repos |
| R16 | Needs the local `meting` logs |
| R17 | Docs: `auto` mode uses a classifier and blocks force push, `curl \| bash`, mass deletes and the like; available on all plans. A `PermissionRequest` hook can allow or deny by rule. Recommendation: sandbox plus allow rules for the 13 excluded commands where they are read-only or our own scripts, plus a narrow `PermissionRequest` hook. Try `auto` for factory work only |
| R18 | `omitClaudeMd: true` exists (v2.1.271+). Candidates: explorer, reviewer, any packet-driven helper. Built-in Explore and Plan already skip `CLAUDE.md` |
| R19 | By title: ~20 product ADRs (0039–0043, 0047–0052, 0060, 0075, 0077, 0092, 0108, 0113–0115, 0117). Specs not yet grouped per element; do it while moving them into the kit repo |
| R20 | No apps exist (O4). The only real app trial was `declaraties` (ST-09) |
| R21 | Cloud sessions show `/usage` and `/cost`; OpenTelemetry works where an endpoint is allowed |
| R22 | Done, section 3 |
| R23 | Read in part. BMAD v2 dropped the old track names: "smallest amount of process that safely fits", one-shot at most ~100 lines and 5 files, retro per epic. Learn the threshold; do not install (Python toolchain, `_bmad/` tree) |
| R24 | Most of `docs/` outside `docs/template/adr` (product part), living specs and security docs: `roadmap*.md` (110 KB), `template-changelog.md` (211 KB), `reviews/` (378 KB), `operations/agent-doorloop.md` (66 KB), `nieuwe-app.md` (80 KB), `english-conversion.md`. Leave them behind in the archive repo |
| R25 | Not run. Example app in CI is cheap in tokens if it runs the generators and recipes, not a full agent build. An agent canary only per release |

## 6. Token levers, verified and ranked

Sources: code.claude.com docs on costs, prompt caching, subagents, skills and model config; Anthropic engineering on
multi-agent systems. Community numbers are marked.

| # | Lever | Why |
|---|---|---|
| 1 | The factory stops building itself (goal 0) | 1,061 PRs in 90 days, about 10% product work |
| 2 | `/clear` between tasks, handoff in a small file | Every turn re-reads the whole history; cache reads count. `/clear` costs nothing, `/compact` is a large request |
| 3 | Agent frontmatter: `model` (developer `inherit` → `sonnet`), `effort: low` for mechanical helpers, `omitClaudeMd: true` and a narrow `tools:` for packet helpers | Each spawn pays the system prompt, tool definitions and 12.3 KB of project text. Multi-agent runs cost about 15 times chat (Anthropic) |
| 4 | Measure with `/usage` and `/context` before setting targets | `/usage` names the expensive skills, subagents and MCP servers and suggests fixes |
| 5 | Stable prefix: no model switch mid-task, no `opusplan`, no MCP changes mid-session | Each change means an uncached re-read |
| 6 | Always-loaded under 3 KB in the app repo; detail in skills | Skills load on use; descriptions load always (budget 1% of context) |
| 7 | Intake and packets | Vague requests trigger broad scanning (docs) |
| 8 | Bash output caps via a hook (`tail -n 100` on test runs) | Logs drop from tens of thousands of tokens to hundreds |
| 9 | Compact at task boundaries; keep autocompact on `auto` | Automatic compaction mid-task is the most expensive kind |
| 10 | Rarely used skills: `disable-model-invocation: true` | Removes them from the always-loaded listing |
| — | Not now: codebase-memory-mcp (quality loss, daemon), rtk (no measured gain on the bill: JetBrains snippet) | Community data |

Ponytail claims −45% output tokens on its own benchmark; an independent JetBrains run of 80 paired tasks found about
−10% cost (snippet only; the host was blocked in this session).

## 7. External repos: factory list and product rule (O9)

**Factory (kit repo), enabled in the kit repo's project settings so the cloud has them too (R7):**

| Mode | Item | When |
|---|---|---|
| Always on | `fresh-reviewer` agent (own, ~30 lines), Ponytail ladder (as text in the factory page) | Every factory PR |
| Per situation | `egm-review` (plan or skill text), `skill-creator` (skill change: evals and trigger tests), `session-report` (monthly cost review), Pocock `grilling`, `to-tickets`, `handoff`, `writing-for-agents` | Named in the factory route per tier |
| Available, off | Anthropic `code-review` (several agents, per-finding validators; floor work only), `egm-drift-report` (per release), `claude-md-management` | Switched on by the consultant with a reason in the PR |
| Not | Superpowers `using-superpowers` (SessionStart injection, "1% → must invoke"), BMAD install, claude-mem, codebase-memory-mcp, ECC, ruflo | Size, background services or a second harness |

Clash check before adding one: no SessionStart injection, no always-on mode, no hook that edits files, no overlapping
trigger with an own skill (trigger test).

**Product (app repos via the kit plugin):** own skills only, in our words, each crediting its sources: `intake`
(Pocock `grilling`, Superpowers `brainstorming`, BMAD threshold), `brief`, `build` (Superpowers TDD, Ponytail ladder),
`review` (Anthropic per-finding validation, Pocock standards and spec axes, EGM citations), `deliver` (Superpowers
verification-before-completion), `debug`, `retro`, plus the recipes (`new-resource`, `screen`, `route`, `migration`,
`integration`). Each has evals and a trigger test.

**Learning loop (O10), both repos:** the retro in the PR description answers four fixed questions (agents, workflow,
subagent use, user interaction) plus "late questions: n" and the token count. Per release, `skill-sharpen` groups
repeats and proposes the lowest form (remove, check, skill, routing, text); a skill change ships only with an eval
gain. App lessons that need the kit become an issue in the kit repo.

## 8. Challenges to the owner

1. "Nothing gets worse" needs a yardstick, or it blocks every removal as R-PRIN-09/10 do now. The yardstick should be
   the outcomes in O1, each proven by a named negative test, not the mechanisms.
2. Modules and a marketplace (O6) pull towards packages. That supports the kit repo, but design only the extension
   points now; a shared-module format before a second app needs one breaks C9.
3. Non-developers soon (O5): the brief in the conversation (O7) works, but a non-developer cannot judge a floor
   warning. Floor work in an app built by a non-developer should then wait for the owner.
4. Max 5x (O8) makes an Opus consultant plus Opus reviewers expensive. Proposal: consultant on Opus with medium effort,
   builders on Sonnet, the reviewer on Sonnet with Opus only for risk tiers; check with `/usage` after a week.

## 9. First three PRs

All in this repo until the kit repo exists, then there. Each is one revert away.

1. **Measure and cheap levers (this repo, factory tier medium).** Agent frontmatter: developer `model: sonnet`,
   `effort` on every agent, `omitClaudeMd: true` on the reviewer and a new read-only explorer (haiku, low effort,
   narrow `tools`). Widen the role gate's read-only research role so that a research subagent may write to `$TMPDIR` and
   clone into it. Record `/usage` and `/context` before and after in the PR. Nothing is removed.
2. **Decision PR (owner merges).** The constitution with the changes in section 4 (C11, C17, C19), the owner answers of
   section 1, and the target layout of the kit repo: what moves in (core, generators, UI kit, pgTAP security suite, CI,
   recipes, the floor's negative tests) and what stays behind as archive.
3. **Kit repo skeleton.** A new private repo with `packages/core`, the example app, the reusable CI workflow, a thin deny
   hook, the factory `CLAUDE.md` (at most 60 lines) and the first recipe skill (`new-resource`) with evals. Done means
   the example app builds and the floor's negative tests run green there.
