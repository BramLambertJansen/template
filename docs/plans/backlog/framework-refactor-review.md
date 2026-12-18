# Framework refactor: review and plan

> **Frozen record (18 December 2026).** Evidence and owner decisions O1–O25 only; do not act on its steps. The living
> plan, its stages and the decision register are in `docs/plans/backlog/framework-refactor.md`.

**16 December 2026 · Review of `framework-refactor.md` (15 December draft), updated with the owner's answers of the
same day.** Research only; nothing is built. Measured at `1f7803fc`. Sources: the repo at HEAD, the GitHub API (last
90 days), the official Claude Code docs, nine external repos, and two runs of the `claude-code-setup` recommender (one
on the repo, one on a bare copy of `src/`, `db/` and configs).

## 0. Summary

1. **Keep the house, rebuild the building site.** Product code (`src/core`, UI kit, migrations, pgTAP security suite,
   generators) stays, with its tests. The process machinery around it (role gate, rulebook, process docs, lesson bot,
   translation tooling) becomes small, learning and separate.
2. **Apps get the house plus its ecosystem, never the building site.** The ecosystem is what an app needs to keep
   building itself: the consultant, own skills and recipes, agents, checks, and the learning loop.
3. **Plan to 1 January (soft deadline):** step 1 cheaper work and a baseline, step 2 the new way of working, step 3
   clean up and draw the boundary. Step 4, the split into a kit repo and app repos, if time allows; otherwise after
   1 January. English follows the cleanup, so nothing is translated that later disappears.
4. **"Nothing gets worse" is measured on outcomes**, not mechanisms: the floor's negative tests stay green, the example
   app builds, and a fixed test task gets equal or better results in tokens and rounds than today's baseline.
5. **Every change is small and one revert away.** No technical debt is added to remove technical debt.

## 1. Owner decisions (16 December 2026)

| # | Topic | Decision |
|---|---|---|
| O1 | Strength that must not be lost | Safe data (RLS, permission checks with negative tests); core locked; consistent building (recipes, generators); real checks (green means done, risk work gets a separate review). Plus **modular**: an app extends core through extension points and never edits core, so a core update breaks nothing |
| O2 | What bothers the owner | All of it: apps carry the factory, sessions mix, the process is too heavy for the factory |
| O3 | Physical split | Kit repo plus app repos is the target; timing in section 3 |
| O4 | Existing apps | None. Free to rebuild |
| O5 | Users | The owner now; soon non-developers |
| O6 | Modules | Extension points first; reusable feature modules (a marketplace) later |
| O7 | Brief approval | In the conversation; the consultant files it in GitHub |
| O8 | Plan | Max 5x |
| O9 | External repos (sharpened the same day) | The line runs by subject, not by repo. **How we work** (the werkstraat, intake, brief, tiers, review process, retro, learning loop, talking with the user) is always our own, built from the gurus' principles. **Technical knowledge** (dependencies, the stack, servers, APIs, MCP servers, vendor integrations, security scanning) may come from plugins that are validated or published by the vendor, in the factory and in apps alike. **Anthropic's own plugins are welcome** in both; inside the werkstraat they are building blocks of our own route, not a replacement for it |
| O10 | Learning loop | In both worlds, after every run: agents, workflow, use of subagents, interaction with the user |
| O11 | Factory "how to" | Recipes for: extend core, improve a recipe or skill, add a check, update dependencies |
| O12 | Principle | Nothing gets worse, but the current design is not the truth. A better design with an equal or better result wins. Challenge the owner |
| O13 | A strong foundation means | The example app builds, safety is proven by tests, agents build a standard task right the first time, the UI is good and accessible |
| O14 | The vision | Written down once. Each release a fresh agent checks it against practice and against what is new; it proposes changes with evidence; the owner decides. No "we once decided this" lock-in |
| O15 | Intake | Also for factory work, with a fixed route that says which skill is used when |
| O16 | Language | English, but only after the cleanup |
| O17 | Factory first | The building site is made good before work on the house resumes. Volume of factory PRs is not a problem in itself |
| O18 | Tiers | Three named tiers, lite, full and ultra (from Ponytail, in our own form), for app and factory work alike |
| O19 | OmniRoute | Not used (section 7) |
| O20 | Codex Pro | Available for well-scoped mechanical tasks |
| O21 | Design track | Open point, out of scope for this refactor |
| O22 | Plugins in apps | Allowed: the kit keeps a list of approved technical plugins; an app picks from it (for example the vendor's Stripe plugin for a payment integration). A plugin not on the list goes through the kit first |
| O24 | Only what is needed is on | The framework switches on only the plugins and MCP servers a task needs, from the approved list (6.2). Measured reason: `/context` in this session showed ~90K tokens of fixed load per turn, of which 46.1K MCP tools, 5.4K MCP instructions and 7.8K skill descriptions, against 10.7K of conversation; 39.9M cache-read tokens in 51 minutes |
| O25 | Fresh sessions | The consultant proposes `/clear` or a new session only when work is really finished (a PR delivered, a topic closed), once, and never during a long task that simply has to run to the end. It writes the handoff itself and tells the user exactly what to type |
| O23 | Security scanners | Technical knowledge: a validated plugin does the scanning (claude-security, Trail of Bits skills); our own route decides when it runs (always in ultra) |

## 2. Findings

### 2.1 Section 1 numbers at HEAD

| Claim in the proposal | Verdict |
|---|---|
| Framework tests / app-facing tests 210,100 / 37,184 lines; 1,422 of 1,592 test files | **Wrong.** 1,236 test files, 189,932 lines. Framework (`test/scripts`, `test/rails`, `test/hooks`, `test/docs`): 740 files, 124,005 lines. Product: ~496 files, ~66,000 lines |
| `scripts/` + `rails/` / `src/` 40,336 / 53,449 | **Roughly confirmed:** 38,649 / 52,879 code lines |
| `docs/template/` 3.09 MB, 77 ADRs, 128 specs | **Confirmed** |
| 199 R-ids | **Confirmed** |
| Mandatory reading per feature ~103 KB | **Wrong:** 116,306 B (`pnpm leespad`) |
| Loaded every session 12.3 KB | **Confirmed** (`CLAUDE.md` + `AGENTS.md` + `docs/app.md` = 12,345 B) |
| Developer model `inherit` | **Confirmed.** Architect and reviewer `opus`; tester and docs `sonnet` |
| 13 excluded sandbox commands, 34 ask, 36 allow | **Confirmed.** Plus 58 deny rules |
| Role gate ~10,000 lines, 582 test files | **Partly wrong.** `rails/` is 10,137 lines; the role gate proper ~4,900 (`rolhek.mjs` 3,202, own shell parser 1,052); 492 test files |
| ~20 of 77 ADRs are product | **Confirmed by title** |
| `docs/template/` travels to every app | **Confirmed.** `app-init.mjs` strips none of the factory; updates merge `main` |

### 2.2 New facts

| Fact | Value |
|---|---|
| Merged PRs, last 90 days | 1,061 |
| Last 100 merged PRs | 68 factory only, 2 product only, 27 mixed (19 English sweeps), 3 docs only |
| `fix` PRs, 90 days | 235; 64% fixed the framework itself, 18% app code |
| Lessons (`leerpunt`) | 279 in 7 weeks; median 2 days to close; 125 with a linked PR; 15–22 from an app, none after 18 November |
| Failed CI runs | 509; mostly flaky `ui:check` and `gate:fast` |
| Coupling | `src/` imports nothing from `rails/` or `scripts/`. But `package.json`, `eslint.config.js` and `vitest.config.ts` do: 27 custom ESLint rules in `rails/eslint` are product guardrails and belong to the house |
| Safety already in code and config | `createApp` refuses routes not made with `defineRoute`; `withUser` sets the RLS context and reads the role from the database; negative permission tests; pgTAP invariants; `pnpm-workspace.yaml` with `minimumReleaseAge` 7 days and `trustPolicy: no-downgrade`; a hardened test runner |
| Role gate friction in this review | Six of eight subagents were refused normal actions (clone, scratch writes, plain read commands) and had to work with less |

### 2.3 What two independent designs agree on

The clean-slate agent (section 3 of the first draft) and the bare-copy recommender run both converge on:

- a consultant main session with an `intake` skill and a fixed brief;
- one cheap builder (Sonnet) and one fresh-context reviewer (strong model for risk only);
- recipes with templates for migration, route, screen and new resource;
- one guard hook of ~150 lines instead of a shell-parsing role gate;
- format and lint on edit, and a stop gate that blocks red (both already exist and are good);
- always-loaded text of about 60 lines (~2 KB), path-scoped rules, no rule written in prose that a check enforces;
- a learning skill that turns failures into skill changes, owner-approved;
- `typescript-lsp` and `context7` (read-only, pinned); no GitHub or Postgres MCP;
- total setup about 1,100 lines.

The recommender run on today's repo adds: rules load two to three times (`.claude/rules`, `AGENTS.md`, `feiten.mjs`);
20 near-identical secret deny rules where one would do; `opleveren` is 179 lines and should be a skeleton plus
reference files; `meting.mjs` runs 8 hook registrations on nearly every call (latency only); unused session plugins
(design, Figma, document skills) put descriptions in every context and four MCP servers fail to connect. Switching
those off is in the owner's Claude settings and costs nothing.

## 3. The plan

Every step: small PRs, each one revert away; the floor's negative tests green; measured where it matters. The
refactor itself runs under today's rules until step 2 lands. Codex Pro may take mechanical packets in step 3.

### Step 1: cheaper work and a baseline (about 3 days)

- Agent frontmatter: developer `model: sonnet`; `effort` on every agent; `omitClaudeMd: true` and a narrow `tools:` on
  read-only helpers; a new read-only `explorer` (haiku, low effort, returns paths and facts).
- Let a research subagent write to `$TMPDIR` and clone into it (today's main friction).
- `typescript-lsp` plugin; `context7` read-only and pinned, after owner approval (R-SEC-09).
- Measure with `/usage` and `/context`, before and after.
- **Only what is needed is on (O24).** Project `.claude/settings.json` lists every plugin of the approved list in
  `enabledPlugins` (on or off by default) and no others; project MCP servers only through `.mcp.json` with
  `enabledMcpjsonServers`; subagents get `tools:` and `mcpServers:` limited to their packet. Account-level claude.ai
  connectors cannot be switched from the repo (to verify): the consultant checks `/context` at session start through
  the user and names the connectors to switch off. A CI check fails when `enabledPlugins` names a plugin that is not on
  the approved list.
- **Fresh sessions (O25).** The status line shows the share of the context window in use, so the user sees it without
  being told. The consultant proposes a fresh start only when work is really finished: a PR delivered, or a topic
  closed and the next one not yet started. It proposes it once per finish, and never in the middle of a long task; a
  long task keeps running, using subagents and the normal compaction. No hook nags on size. The consultant cannot type
  `/clear` for the user, so it writes the handoff file (goal, decisions, state, next step, paths; "true then, may have
  moved on") and gives the user two lines to paste: `/clear`, then `Read <handoff path> and continue with
  <next step>`.
- **Baseline:** one standard CRUD task ("manage customers": table with RLS, routes, permissions, list and form screen,
  tests) built in today's repo, measured in tokens, rounds, owner questions and first-time-right.

### Step 2: the new way of working (about 5 days)

- **Vision page** (at most 60 lines): the principles of section 1, each with its reason and a review trigger (O14).
  Replaces the constitution draft and R-PRIN-09/10.
- **Consultant and intake** for app work and factory work (O15): questions in rounds, a recommendation per question,
  facts looked up by the explorer, plain language for non-developers, a brief approved in the conversation (O7).
- **Tiers lite, full, ultra** (O18). The paths set the minimum tier; the consultant states tier and reason in the brief
  and may raise it, never lower it.

  | Tier | When | What happens |
  |---|---|---|
  | lite | Small fix or text, no risk path | The consultant builds; one fresh reviewer |
  | full | New feature, skill, check or recipe | Brief or plan of at most 20 lines; fresh review of the plan; failing test first; builder, then reviewer |
  | ultra | Floor: auth, permissions, data isolation, hooks, permissions config, CI | Challenge questions; separate tester; risk review on the strongest model; the owner merges |

- **Skill route:** one table that says which skill runs at which step and tier (section 6).
- **Retro and learning loop** (O10): four fixed questions in every PR (agents, workflow, subagent use, user
  interaction) plus late questions and tokens. Per release `skill-sharpen` groups repeats and proposes the lowest
  form (remove, check, skill, routing, text); a skill change ships only with an eval gain.
- **Evals:** a deterministic trigger test per skill in CI (at least 3 should-load and 2 should-not prompts, zero
  tokens); with-skill versus baseline runs (`skill-creator`) only when a skill changes.
- **Guards on the learning loop** (borrowed from research on self-evolving skills; none adopted as a dependency):
  1. A held-out set of real past tasks, used only to test a skill change, never to write one (EvoSkill).
  2. A separate verifier session per skill change, before the owner sees it (CoEvoSkills).
  3. CI as an opaque oracle: the loop sees pass or fail, not the test text, so a skill cannot learn the test
     (CoEvoSkills).
  4. A minimum eval score before a candidate reaches the owner; below it, the candidate is dropped (SkillClaw
     `validated` mode).
  5. A lockfile for every skill taken in from outside: content hash plus pinned commit (`vercel-labs/skills`).
  6. Batch per release, not per run, to keep cost low. No self-modification without the owner.

### Step 3: clean up and draw the boundary (about 5 days)

- For each factory part, one question: which outcome of O1 does it protect, and does something else already cover
  it? Keep, shrink or remove accordingly.
- Role gate → thin guard of ~150 lines: `.env*`, generated files, committed migrations, push to main, `--no-verify`,
  `docker`, dependency changes. Sandbox, CI, GitHub ruleset and CODEOWNERS carry the rest.
- Remove: English-conversion tooling, the R-id ledger as a separate layer, the lesson proof bot, shadow mode, reading
  budget meters (replaced by `/usage` and one size budget in CI), duplicate rules.
- Move what protects the product into the house: `rails/eslint` rules, migration, policy and security-definer checks,
  the pgTAP suite.
- Process docs (`docs/template/` process ADRs and specs, `reviews/`, roadmap, changelog, `agent-doorloop.md`) leave
  the shipped tree; open roadmap items become issues (D12).
- Factory goes into one folder that `pnpm app:init` leaves out. A new app gets the house and the ecosystem only.
- One-off `egm-bootstrap`-style folder contracts (interface, invariants, side effects) for the core folders, so agents
  know how each part works without exploring (O11).
- `ponytail-audit` on the factory folder first, to rank the cleanup.

### Step 4: two repos (if time allows, else after 1 January)

Move the factory folder to a kit repo; publish core as a package and the ecosystem as a Claude Code plugin; apps
pin versions, and an update is a version bump, not a merge. With the boundary of step 3 in place this is mostly
mechanical. English is applied to what remains, in this step or right after.

### Proof that nothing got worse (O12, O13)

- Every negative security test and every core e2e test green after each step.
- The example app builds from scratch.
- The baseline CRUD task, repeated after step 3: equal or better in tokens, rounds and first-time-right.
- Per PR only cheap checks; the CRUD task only when a PR changes a skill, recipe or agent; the mini-app per release.

## 4. Per section of the proposal: keep, change or drop

| Section | Verdict |
|---|---|
| 1 Goals | **Change:** goal 0 is a good building site first (O17); the yardstick is outcomes, not mechanisms |
| 1 Permission classes | **Keep.** Docs confirm excluded sandbox commands still prompt unless an allow rule covers them |
| 2a Operating model | **Keep**, brief approved in the conversation (O7) |
| 2a Two tracks | **Change** to the three tiers of step 2 |
| 2b Principles | **Keep** |
| 2c Two kinds of work | **Change:** one factory folder now, two repos later; `check:mode` and a session kind guard only as long as both live in one repo |
| 2c Work in tickets | **Keep** |
| 3 Orchestrator | **Keep, simplify:** `model` and `effort` in agent frontmatter, per-call override to escalate; no routing file plus refusing hook (a PreToolUse hook does not reliably see `effort`) |
| 3 Context packets | **Keep** |
| 4 Factory route | **Keep**, with intake (O15), the tiers and the skill route |
| 5 Learning loop | **Keep and widen** (O10) |
| 6 Token levers | **Change** order to section 5 below |
| 7 Guardrails | **Keep**; the canary becomes the baseline task and the example app |
| 8 External repos | **Change** to section 6 below |
| Appendix A Constitution | **Replace** with the vision page (O14) |
| Appendix B Cleanup | **Keep** as input to step 3 |
| Appendix C Setup advice | **Keep**, minus the routing hook and minus `frontend-design` (design track, O21) |

## 5. Token levers, verified and ranked

| # | Lever | Source |
|---|---|---|
| 1 | Cheap builders and helpers: `model`, `effort`, `omitClaudeMd`, narrow `tools` per agent | Docs; both recommender runs |
| 2 | `/clear` between tasks, handoff in a small file; cache reads count toward the limit | code.claude.com costs |
| 3 | Always-loaded text about 2 KB, rules once, detail in skills | Docs; both runs |
| 4 | Measure first with `/usage` (per skill, subagent, MCP; cache hit rate) and `/context` | Docs |
| 5 | Stable prefix: no model switch mid-task, no `opusplan`, no MCP changes mid-session | Docs, prompt caching |
| 6 | Switch off unused session plugins and MCP servers | Recommender run |
| 7 | Intake and packets: vague requests trigger broad scanning | Docs |
| 8 | `typescript-lsp` instead of grep plus whole-file reads | Docs; both runs |
| 9 | Cap test and log output via a hook (`tail -n 100`) | Docs |
| 10 | Compact at task boundaries; rarely used skills `disable-model-invocation: true` | Docs |
| 11 | Ponytail band: live cost and tokens above the prompt | Ponytail |

Not now: codebase-memory-mcp (lower answer quality in one study, background daemon), rtk (no measured gain on the
bill). Ponytail's −45% tokens is self-reported; an independent run found about −10% cost.

### 5.1 Ponytail pilot (measure before widening)

Hypothesis: Ponytail's "shortest and easiest route" cuts the amount of code and tokens per task. Today the plan uses
it only selectively (`/ponytail-review`, `/ponytail-debt`, `/ponytail-audit`, the ladder in `build`; always-on modes
are in "Not", section 6.2). The pilot decides whether that changes.

- **Setup:** 3 to 5 representative template tasks (for example a small route, a screen, a migration with tests,
  a limited fix). Each runs twice from the same `origin/main` commit, in separate worktrees: baseline, and with
  Ponytail on (lite first, then full if lite shows an effect). Install session-only, pinned, telemetry off, no change
  to the shipped tree.
- **Measure per run:** total tokens from `/usage` (cache reads included, per lever 4; tokens only, no dollars),
  diff size in lines (production code and tests apart), whether `pnpm` checks pass first time, number of review
  findings by the `reviewer`, number of correction rounds.
- **Also:** `/ponytail-audit` on one folder (the factory folder, step 3), compared against what a manual cleanup list
  would flag.
- **Decision rule (proposal, the owner sets the numbers before the first run):** adopt a mode for the factory route
  only if tokens or diff size drop clearly and checks, review findings and rules (R-CODE, R-LAYER) do not get worse.
  A saving that costs more review findings or weakens a gate is a no.
- **Risk to watch:** "shortest route" must not bypass the golden path (`defineRoute`, `<Form>`, kit components) or
  skip tests; any such run counts as a fail for that mode.
- **Outcome:** a short result note in this plan, then one of: stay selective (today), switch a mode on for the factory
  route, or drop it. No always-on mode in the shipped tree without an owner decision (R-PRIN-08).
- **Where it fits:** before step 3 (cleanup), so the audit result can rank it; independent of the repo split.

## 6. External repos and skill route

### 6.1 The rule (O9, O22, O23)

| Subject | Source | Examples |
|---|---|---|
| How we work: werkstraat, intake, brief, tiers, review process, retro, learning loop, talking with the user | **Own**, built from the gurus' principles (6.3) | `intake`, `brief`, `build`, `review`, `deliver`, `retro` |
| Technical knowledge: dependencies, stack, servers, APIs, MCP servers, vendor integrations, security scanning | **Validated or vendor plugins**, in factory and apps, from the kit's approved list | `typescript-lsp`, `context7`, Stripe or Sentry plugins for an integration, `claude-security`, Trail of Bits skills |
| Anthropic's own plugins | **Welcome** in both; inside the werkstraat as building blocks of our route | `skill-creator`, `code-review`, `pr-review-toolkit`, `hookify`, `plugin-dev`, `claude-md-management`, `session-report` |

**Admission check for any plugin** (part of the factory route, tier full):

1. Publisher is Anthropic, the vendor of the technology, or an established security firm; licence known.
2. Pinned to a version (`#ref`) and auto-update off: plugin hooks, MCP servers and monitors run outside the sandbox
   and outside permission rules.
3. Always-on context cost checked (`claude plugin details <name>`); skills-only and on-demand preferred.
4. MCP read-only and pinned (R-SEC-09); no write tokens without an ultra-tier decision.
5. No SessionStart injection, no always-on mode, no hook that edits files, no telemetry that cannot be switched off.
6. No trigger overlap with an own skill (trigger test).

Cloud sessions take plugins from claude.ai/customize/plugins, not from project or user settings: the owner enables the
approved list there too.

### 6.2 Approved list (first version)

| Mode | Plugin or skill | Kind | Use |
|---|---|---|---|
| Always on | `typescript-lsp` (Anthropic) | Technical | Navigation and diagnostics instead of whole-file reads |
| Always on | `context7` (Upstash, read-only, pinned; after owner approval) | Technical | Current docs for Hono, Better Auth, Vite, zod, TanStack |
| Per situation | `claude-security` (Anthropic) | Technical, security | Ultra tier; once over core in step 3 |
| Per situation | Trail of Bits: `agentic-actions-auditor`, `supply-chain-risk-auditor`, `insecure-defaults`, `differential-review` | Technical, security | `.github/` changes, dependency updates (O11), ultra review |
| Per situation | `pr-review-toolkit` (Anthropic): silent-failure-hunter, type-design-analyzer, pr-test-analyzer | Anthropic | Building blocks of our `review` step in full and ultra |
| Per situation | `skill-creator` (Anthropic) | Anthropic | Every skill change: evals and trigger tests |
| Per situation | Vendor plugin of an integration (for example Stripe, Sentry, Resend) | Technical | The `integration` recipe picks it when the app adds that vendor |
| Per situation, factory | `egm-lite`, `egm-review-loop`, `egm-brainstorm`; Pocock `grilling`, `to-tickets`, `handoff`, `writing-for-agents`; `/ponytail-review`, `/ponytail-debt` | Principles in use | Factory route per tier (6.4); they inform our own skills |
| Per release | `egm-drift-report`, `/ponytail-audit` on one folder, `session-report` (Anthropic) | Mixed | Release checklist |
| Trial | `hookify` (Anthropic) | Anthropic | Learning loop: a correction becomes a rule |
| Trial | `security-guidance` (Anthropic), regex rules and commit scan only, Stop review off | Anthropic | Measure cost against catches |
| Later | `plugin-dev` (Anthropic) | Anthropic | Step 4: the ecosystem as a plugin |
| Available, off | `code-review` (Anthropic), `egm-review`, `egm-bootstrap` (one-off in step 3), `/ponytail band` | Mixed | Switched on with a reason |
| Reference | Supabase `postgres-best-practices`, `anthropics/skills` | Technical | Sources for the `migration` recipe and skill format |
| Later, measured pilot | `graphify` (Graphify Labs, pinned, `GRAPHIFY_BACKEND=none`, no hooks) | Technical | Compare tokens with and without a graph report; vendor-only evidence so far |
| Later, design track | `impeccable` (Paul Bakaus): its deterministic anti-pattern detector | Design | When the design track opens (O21); telemetry off |
| Idea only | `find-skills` (lockfile with hash and pinned commit), `caveman` (trim tool output; terse voice saves ~3% against "be concise"), EvoSkill, CoEvoSkills, SkillClaw (learning-loop guards above) | — | No install: open registry without vetting; SessionStart injection and telemetry; benchmarks we lack; unreviewed self-publishing by default |
| Not | `using-superpowers`, Ponytail always-on modes, BMAD install, claude-mem and other memory plugins, codebase-memory-mcp, ECC, ruflo, OmniRoute, `ralph-loop` as installed, GitHub MCP, unpinned launchers (playwright `@latest`, serena HEAD), AutoSkill (chat-preference mining via a proxy), PenguinHarness (a competing agent runtime), fastsh (Windows-only MCP shell; bypasses the sandbox and the role gate; per-turn tool cost; one-person project) | — | Section 7 and `claude-code-plugins-sweep.md` |

### 6.3 Own werkstraat skills (shipped as the ecosystem)

Each credits its sources and has evals and a trigger test.

| Skill | Built from |
|---|---|
| `intake` | Pocock `grilling`, Superpowers `brainstorming`, EGM goldfish readiness check, BMAD size threshold |
| `brief` | Pocock `to-spec`, `to-tickets` (thin vertical slices) |
| `build` | Superpowers TDD and fresh subagent per task, Ponytail ladder |
| `review` | Anthropic per-finding validation, Pocock standards and spec axes, EGM citations for blockers |
| `deliver` | Superpowers verification-before-completion |
| `debug` | Superpowers systematic debugging |
| `retro` and `skill-sharpen` | Superpowers `writing-skills`, Anthropic `skill-creator`, Pocock `writing-for-agents` |
| Recipes | `new-resource`, `screen`, `route`, `migration`, `integration` (today's domain skills, with templates) |

### 6.4 Skill route

| Step | lite | full | ultra |
|---|---|---|---|
| Intake | `intake` (short) | `intake` | `intake` + challenge questions (+ `egm-brainstorm` for factory) |
| Plan | in the brief | `brief`; factory: plan ≤ 20 lines + `egm-lite` | `brief` + `egm-review-loop` |
| Build | consultant, recipe | builder per slice, recipe, failing test first | tester first, then builder |
| Review | `fresh-reviewer` | `review` (+ `pr-review-toolkit` agents as building blocks) | `review` on the strongest model + per-finding validation + `claude-security` scan; owner merges |
| Deliver | `deliver` | `deliver` | `deliver` |
| Learn | `retro` | `retro` | `retro` |

## 7. OmniRoute: not used

A self-hosted gateway that routes Claude Code and other clients to many providers, largely free tiers. Not used,
because: it advertises TLS fingerprint spoofing and header reordering "to reduce account flagging" and shared
subscriptions, which conflicts with subscription terms and risks the account; source code would pass through
providers of unknown trust; and silent model downgrades are the wrong risk for a foundation. Cheaper capacity comes
from Codex Pro for mechanical work and cheaper Claude models for helpers.

## 8. Research questions R1–R25

| ID | Answer |
|---|---|
| R1 | Not measured here (transcripts live on the owner's machine). Step 1 measures with `/usage` and `ccusage` |
| R2 | Section 2.1 |
| R3 | Yes, frontmatter and per call (installed 2.1.348). A PreToolUse hook sees `model` in the Agent input; `effort` is not documented there |
| R4 | Editing `CLAUDE.md` does not break the cache; a model switch, `opusplan`, MCP or tool changes do. Cache reads count. Subagents get a 5-minute TTL |
| R5 | `werkstraat.mjs` injects text only on failure (max 40 lines) plus one docs-drift reminder; `meting.mjs` adds latency, no context |
| R6 | CI reds are mostly flaky `ui:check`. Which role-gate rule caught a real error needs the local `meting` logs |
| R7 | Cloud sessions take plugins from claude.ai/customize/plugins; local user or project installs do not carry over. The owner enables the approved list there |
| R8 | 279 lessons, 222 closed, 125 with a PR, median 2 days, 15–22 from apps |
| R9 | Replaced by the baseline task before and after step 3 |
| R10 | Not adopted (section 5) |
| R11 | Replaced by the example app build |
| R12 | No skill has evals today; step 2 adds them |
| R13 | First measured trial in step 2 (packet helper versus exploring helper) |
| R14 | Not measurable on GitHub (0 visible owner decisions in 40 PRs); the retro counts late questions |
| R15 | A factory folder now; unnecessary after step 4 |
| R16 | Needs the local `meting` logs |
| R17 | Sandbox plus allow rules for read-only and own scripts, plus a narrow `PermissionRequest` hook for the closed list of loop commands; `auto` mode only for factory work, as a trial |
| R18 | `omitClaudeMd` exists (2.1.271+): explorer, reviewer, packet helpers |
| R19 | ~20 product ADRs by title; specs grouped per element in step 3 |
| R20 | No apps exist |
| R21 | `/usage` and `/cost` work in cloud sessions |
| R22 | Done twice: clean-slate agent and bare-copy recommender (section 2.3) |
| R23 | BMAD v2: "smallest process that safely fits", one-shot ≤ ~100 lines and 5 files. Threshold adopted into the tiers; not installed |
| R24 | Process docs listed in step 3 leave the shipped tree |
| R25 | Baseline task per skill or agent change; mini-app per release |

## 9. Challenges to the owner

1. The deadline. Steps 1–3 fit before 1 January on Max 5x if scope holds; step 4 and English probably do not. Haste
   is how new technical debt starts, so step 4 slips before quality does.
2. Non-developers soon (O5): they cannot judge a floor warning. Ultra-tier work in an app built by a non-developer
   waits for the owner.
3. Max 5x: consultant on Opus at medium effort, builders on Sonnet, reviewer on Sonnet with Opus only for ultra.
   Check with `/usage` after a week.
4. Modules (O6): design extension points now, a shared-module format only when a second app needs one.

## 10. First three PRs

1. **Step 1 levers (full tier).** Agent frontmatter (`model`, `effort`, `omitClaudeMd`, `tools`), the `explorer` agent,
   research subagents allowed to use `$TMPDIR`. `/usage` and `/context` before and after in the PR. Nothing removed.
2. **Baseline (full tier).** The CRUD test task as a fixed brief plus a script that records tokens, rounds and result;
   one run in today's repo, results in the PR.
3. **Vision page and skill route (ultra tier, owner merges).** The vision page, the tiers, the skill route and the
   factory list; R-PRIN-09/10 limited to the floor outcomes of O1.
