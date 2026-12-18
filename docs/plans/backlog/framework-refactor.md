# Framework refactor

**Status: living plan, the only one.** Revised 18 December 2026 at `ed419170`. Decisions are in §3, terms in
`docs/how-it-works.md`, measurements in `docs/operations/token-baseline.md`. These documents are frozen records: read
them for evidence, act on this file:

- `framework-refactor-review.md`: the 16 December review, owner decisions O1–O25, answers to R1–R25;
- `split-inventory.md`: the starter split, decisions S1–S4;
- `starter-design.md`: the starter as built, decisions 1–12;
- `claude-code-plugins-sweep.md`: the plugin survey.

The 15 December proposal is in git history: `git show ed419170:docs/plans/backlog/framework-refactor.md`.

## 1. Goals

The owner keeps hitting usage limits and full context windows. In order:

1. Fewer tokens and less owner time building **with** the template (apps).
2. Fewer tokens building **the** template (factory).
3. The safety floor intact: authentication, authorization, data isolation, secrets, supply chain, negative security
   tests, review of risk work, required checks.
4. A system that learns from every run, mainly by sharpening its skills.
5. Hands-off runs: after intake, a planned run shows zero permission prompts.

Principles (O12, O14): nothing gets worse, measured on outcomes, not mechanisms. The current design is not the truth. Build
only what is needed, change surgically, write no prose an agent does not act on.

## 2. Where we stand

The work ran almost in reverse order. The starter split, which the review called optional ("if time allows"), took most
of 16–17 December. The costs that baseline run 3 measured as largest are still open:

| Fact | Evidence |
|---|---|
| Run 3 (reference): 46.3M tokens, 96.4 % cache reads; consultant (main session) 73.3 % with an average context of 251K | `docs/operations/token-baseline.md`, run 3 |
| Fixed load at the first call of a cloud session: about 94K tokens; its composition is not measured | same file, static load |
| Three `ask` rules stopped run 3, about an hour on `new:resource`. They were removed on 18 December (#1498); `pnpm pr:merge`, `pr:resolve`, `format`, `test:db`, `ui:check`, `gate:slow`, `db:generate` and `check:snapshot` still ask, among others | `.claude/settings.json` `permissions.ask`; baseline run 3 |
| Five of six CI failures in run 3 were test defects; the cloud has no `test:db` | `docs/operations/token-baseline.md`, run 3 |
| No floor list, no vision page; `check:budget` cannot block | no `.kit/floor.json`; `scripts/kit/budget.mjs:16` `BLOCKING = false` |
| The factory still grows unseen: 79 ADRs against 78 in the budget | `.kit/budget.json`; ADR 0119 |
| Starter guard: 2,411 lines and a 1,575-line test, against a target of about 150 | `starter/hooks/guard.mjs`, `test/starter/guard.test.ts` |
| Starter proven offline with lint, typecheck and unit tests only; `test:db`, e2e and the security suite not run | `split-inventory.md` §6 |
| The roadmap still puts English first and freezes all other work | `docs/roadmap.md`, Now |

## 3. Decisions

| ID | Decision | Status |
|---|---|---|
| D1 | Adopt the vision page (§8) and `.kit/floor.json`, which lists the tests that prove each floor outcome. On merge, R-PRIN-09/10 hold only for the floor and `check:budget` blocks, with an exemption for additions to the floor | **Open.** Stage C; the owner lands it |
| D2 | The agent merges its own factory PRs | Open; proposal P11 |
| D3 | Targets | Open; proposal in §5 |
| D4 | Pause the English conversion | Accepted. Tooling removal in stage D |
| D5 | A canary proves that apps did not get worse | Accepted; form in P5 |
| D6 | Clean up until the targets are met | Replaced by the stop rule in §5 once D3 is decided |
| D7 | The consultant picks model and effort per task | Accepted and built as agent frontmatter (`b7907b4a`); no routing file |
| D8 | Agents apply tested skill changes below the floor | Assumed; P7 proposes owner approval instead |
| D9 | The retro lives in the PR description | Assumed; P7 |
| D10 | Model of the consultant | Open. Decide after run 4 |
| D11 | An app sharpens its own skills in an app layer | Assumed; starter-design §7 |
| D12 | Roadmap, plans and briefs move to GitHub Issues | Accepted; P10 keeps this file until stage E |
| D13 | The framework is not built with the framework | Accepted; P6 drops the kind guard |
| D14 | Design track | Later, as its own brief |
| D15 | Order: first the cheap levers and the floor (stages B–E); the starter is frozen until D1 lands; split, English and the learning machinery after 1 January | **Accepted** 18 December 2026 |
| D16 | Routes are **lite / full / ultra** for app and factory work (confirms O18). They replace light/full/risk work and every other set. lite: small fix or text, no floor path, the consultant builds, one fresh reviewer. full: a new feature, skill, check or recipe, a spec or plan first, a failing test first, builder then reviewer. ultra: a floor path, challenge questions, a separate tester, review on the strongest model, the owner lands it. The rulebook, starter and glossary keep today's names until stage F renames them in one owner PR | **Accepted** 18 December 2026 |
| D17 | Part names: **template**, **starter**, **app**; inside the template: **product**, **agent setup**, **factory**. After the split the template is called the **kit**. "House", "ecosystem" and "building site" are no longer used | **Accepted** 18 December 2026 |
| D18 | Our own name for the main session is the **consultant**. "Main session" stays the Claude Code term in code, the role gate and the rulebook | **Accepted** 18 December 2026 |
| D19 | `docs/how-it-works.md` is the living concept page, in English. `docs/glossary.md` stays the Dutch-to-English bridge | **Accepted** 18 December 2026 |

Still in force unless a row above or an accepted proposal changes them: O1–O25 (review §1), S1–S4 (split-inventory
§5), starter decisions 1–12 (starter-design §6).

**Open proposals**, each with a recommendation for the owner:

| ID | Proposal | Why |
|---|---|---|
| P1 | D3 targets and the stop rule in §5 | Without numbers, D6 never ends |
| P2 | Starter decision 11: an unknown command is refused with a reason, never asked | A non-developer cannot judge an `ask`, so it works as an allow; it also breaks goal 5 |
| P3 | Close the starter floor gap with a check in `pr-merge` and CI, derived from `.kit/floor.json`: no floor test deleted and the floor test count does not drop | Today an agent can weaken `test/security/` or `src/core/` and merge its own PR. Adding those paths to CODEOWNERS would make every feature owner-landed, because `new:resource` and every migration touch them |
| P4 | Reopen decision 10: the agent's GitHub token has no Administration or Workflows permission | Closes residual risks (b) and (c) of decision 10. Not verified that a cloud session can use such a token |
| P5 | Canary = the baseline brief, run in an app made by `scripts/kit/starter-assemble.mjs` in a clean directory | One artifact instead of five names (canary, mini-app, example app, R11, ST-09). `docs/nieuwe-app.md:570` forbids an example app in the template |
| P6 | Do not build the kind guard, `check:mode` or `.kit/routing.json` (none exists). Rewrite C11 of the 15 December proposal as V8 in §8 | Existing parts already do the job: the starter manifest draws the product/factory boundary; model and effort live in agent frontmatter |
| P7 | The learning loop is the core of the system. Every run records cost (tokens) and quality (first-time-right, CI rounds, review findings, prompts, owner questions) and ends with a `Retro` heading in the PR (the four O10 questions, written in `opleveren` step 8). The consultant groups repeats and turns them into changes in the lowest form (remove, check, skill, agent text). The next run is the test: a change that does not improve cost or quality is reverted. A skill change goes to the owner with its measured gain | The goal is agents that keep getting cheaper and better. Heavy guards (held-out sets, verifier sessions, lockfiles) wait until there are apps and more runs to learn from |
| P8 | The reviewer stays on Opus, high effort | 4.4 % of run 3 tokens; quality of review guards the floor |
| P9 | One guard engine, two rule sets, without losing any protection. The kit and every app keep a guard (owner, 18 December 2026). In stage G the role gate and the starter guard become one shared engine (shell parser, the rules that hold everywhere: secrets, hook skipping, push to `main`, writes outside the worktree, unparsable commands) with two profiles. **Kit profile**: more room, factory paths and floor files may change on the ultra route after the challenge questions. **App profile**: stricter, core locked, no factory files, floor paths only through the owner. Condition: every refusal of both guards stays in its profile. Proof: every existing role-gate and guard test (`test/hooks/`, `test/starter/guard.test.ts`) runs green against its profile before the old code goes; a test shows the app profile refuses what the kit profile allows; the owner lands the merge PR | Owner: one guard encouraged "as long as we lose nothing"; guards in kit and app, the kit may do more and an app less. One engine avoids double maintenance and rules that drift apart |
| P10 | This plan file stays in the repo until stage E, then moves to issues (D12) | Cloud agents read repo files at no cost; `gh` GraphQL is refused there |
| P11 | Merging is all or nothing. Remove the `ask` rule on `pnpm pr:merge`. The script itself refuses a PR that touches an owner path or a floor file, deletes a test, or changes settings, hooks or workflows; such a PR the owner lands. Every other green, reviewed PR the agent merges without a prompt. This is also the form of D2 | A merge that still asks the owner protects nothing extra and blocks hands-off runs |
| P12 | "Workflow" is used only for a CI workflow file and the Claude Code Workflow tool. The agent process is called "the routes", the whole "the way of working". Changes the frozen glossary row `werkstraat → workflow` | "Workflow" means three different things today |
| P13 | The skills that build one kind of thing (`migratie`, `nieuw-route`, `nieuw-scherm`, `nieuwe-koppeling`, `nieuw-component`) are "build skills". "Recipes" stays the command card `docs/operations/recepten.md` (`feiten.mjs recepten`) | "Recipe" means both today |
| P14 | The ultra route covers at least today's risk work (R-WORK-04) and critical work (R-WORK-05); lite covers at most today's light limit (R-WORK-03) | Renaming must not lower the rigor of any path |
| P15 | What a script can do, a script does. A step with a fixed input and a checkable answer moves from agent prose to a script that returns only the conclusion (pass or fail, file, line). Each such script has a test. The model keeps intake, specs, building, review judgment and reading the retro. First candidate: `pr:preflight`, which checks every changed file against the path table and prints one line per owner path | A script costs no tokens per run and gives every agent the same answer. #1499 changed an owner path (`docs/operations/token-baseline.md`) unnoticed, which a preflight would have shown; a fixed script output also tells an agent what to do next without reading prose |

No protection is lost by this plan. The role gate (`rails/hooks/lib/rolhek.mjs`, `rails/hooks/lib/shell.mjs`) and the
starter guard stay until P9 merges them into one engine with a kit profile and an app profile, each passing every test of
the guard it replaces. A single rule goes only when it
blocks legitimate work without protecting anything, with a test that the protection holds, and with the owner's
approval per rule.

## 4. Stages

Every PR is one revert away and keeps the floor tests green. Stage letters follow the execution order.

**A. Done.** Agent models and effort (`b7907b4a`); `pnpm meting:tokens` (`679e0fc6`); report-only `check:budget`
(`2fab74af`); baseline runs 1–3, run 3 the reference; starter v1 assembled and proven offline for lint, typecheck and
unit tests; the `ask` rules for `new:resource`, `pr:log` and `pr:snapshot` removed (#1498, `02b9b322`).

**B. Unattended and cheap** (before 1 January):

1. Settings (owner path). **Step 1a done:** the `ask` rules for `pnpm new:resource`, `pnpm pr:log` and
   `pnpm pr:snapshot` are gone (#1498, `02b9b322`, 18 December), with the pinned fixture and ADR 0102 and 0119 updated.
   **Step 1b done:** the `check-runs` deny is narrowed to the write forms of `gh api` and anchored on `/check-runs`, in
   the starter too (#1501).
   The role gate already releases `pr:log` and `pr:snapshot` in their exact form from the consultant at the repo root
   (`rails/hooks/lib/rolhek.mjs:335`) and refuses `new:resource` only for subagents (`:1959`). **Still open:** let the
   role gate release the kit scripts from a worktree under the same anchor check (this loosens one rule, so it comes
   with a test that the protection holds and the owner's approval), and, with P11 accepted, remove the `ask` on
   `pnpm pr:merge`, in the same PR that adds the new refusals to `scripts/kit/pr-merge.mjs` (floor files, deleted tests,
   changes to settings, hooks or workflows); today it refuses only an owner path and a spec status line, so the `ask`
   stays until then. Keep the `ask` rules on hooks, settings, `.github/` and the gate files. The `deny` on
   `check-runs` covers only the write forms of `gh api` (owner decision 2026-12-18); the role gate
   refuses every mutating call, also in a flag cluster. Update the pinned fixture of
   `test/rails/claude-sandbox-werkstraat.test.ts` again for each change.
2. Fixed load: take one `/context` dump in a cloud session and add it to `docs/operations/token-baseline.md`. Then switch off
   unused MCP servers, connectors and plugins, and give subagents narrow `tools`. Re-measure `Min ctx`.
3. Small consultant context: scripts return the conclusion (B6, if P15 is accepted: `pr:log` only cause and line), so
   the consultant fixes CI itself without a handover; until then a subagent may read a long log and return the cause; cap test and log output; compact at phase ends, after which the consultant picks up
   from the context packet (§7) like any helper. A subagent only for isolation (`reviewer`, `tester`), parallel work or
   a large read whose conclusion is enough. A CI fix is tightly coupled to what was just built: a fresh subagent pays
   the fixed load again and rebuilds that context.
4. The tester fails before CI: a light local database check or faster CI feedback per test.
5. A split per model in `pnpm meting:tokens` (cost in dollars, step 1d, is dropped by owner decision of 2026-12-18:
   tokens are enough); add `pnpm meting --branch` to the baseline
   protocol so prompts and CI rounds come from the events (defect 8).
6. If P15 is accepted, scripts instead of model steps, in this order. New: `pr:preflight`, every changed file against the
   path table, one line per owner path; it reuses `beschermdPad` in `scripts/kit/merge-door.mjs` (shared by
   `pr-merge.mjs` and `feiten.mjs pad`), or `feiten.mjs pad` takes several paths (today it silently handles only the
   first). Changed: `pr:verify --watch` prints only changes and the final result (`scripts/kit/pr-verify.mjs` prints the
   whole check block every 10 s round; one session showed about 40 near-identical blocks, not measured); `pr:log` returns
   only cause and line. Mechanical review checks (changed or deleted tests flagged, tests before code) extend
   `reviewpakket.mjs`, which already reports a missing spec, so the reviewer keeps its attention for judgment. The local
   test check before CI is B4. `pr:create` and `pr:cleanup` wait for cleanup candidate 12 in stage F, because they need
   the ADR that revises R-SEC-09; add `pr:cleanup` to that candidate. Step 1c (independent of P15) is decided in
   ADR 0120, that ADR, and the spec `github-route` (decision PR in progress on branch `docs/adr-github-route`): a
   measurement PR first, then build PRs a, b and c, ahead of stage F. Rule: a script prints a conclusion, not a log.

**C. Floor** (the D1 PR; the owner lands it; before any removal):

- the vision page (§8);
- `.kit/floor.json` with the proving tests per outcome, including ones that live in folders marked for pruning (the
  supply chain pins are asserted in `test/rails/claude-sandbox-werkstraat.test.ts`);
- a CI check that the floor test count does not drop;
- `check:budget` blocking, with additions to the floor exempt;
- the roadmap's Now points at this plan (owner path).

**D. Cleanup round 1:** only what taxes every PR or moves a target: English-conversion tooling and its fixtures; shadow
mode; the lesson-evidence bot. Each PR states the floor test count before and after.

**E. Proof:** baseline run 4, the last capped run, after B–D. Compare it with run 3 against §5. Then decide D3 and
D10. Run 4's retro is the first turn of the learning loop (P7): its repeats become the first skill and agent changes. If
budget is left, run the canary (P5) as the first measurement for apps.

**Developer comparison** (in or right after run 4). Hypothesis, after Anthropic's Applied AI guidance of 22 October
2026 to fold subagents into one loop with skills (only secondary coverage found, e.g.
https://i10x.ai/news/anthropic-single-agent-loop-subagents-guidance): on the full route the consultant builds with the
build skills as cheaply and as well as a separate `developer`. 3 to 5 full tasks, each run twice from the same
`origin/main` commit: consultant builds, and consultant plus `developer`. Per run: tokens per accepted task, checks green
first time, `reviewer` findings, correction rounds and the consultant's average context. Decision rule, numbers set by
the owner before the first run: fold only if tokens drop clearly and the rest does not get worse. Folding is not only
an efficiency choice: the role gate refuses the developer specs, existing tests and review gate paths (R-ROLE-01,
R-TEST-02), and R-WORK-04, R-WORK-10, R-WORK-11 and R-WORK-17 name the role. So the owner decides the fold under
"No protection is lost" (end of §3), with a test that whoever builds still cannot change existing tests or specs. `reviewer` and `tester`
stay out of this comparison: their separation is the protection (role gate, `tools`, R-ROLE-05). `architect` and
`docs` follow the same test afterwards; folding `architect` in an app changes R-WORK-03 and needs the owner.

After 1 January:

- **Ponytail pilot** (before G, so its audit can rank the cleanup). Hypothesis: Ponytail's "shortest route" cuts code and
  tokens per task; today it is used only selectively (review §6.2). 3 to 5 representative template tasks (a small route,
  a screen, a migration with tests, a limited fix), each run twice from the same `origin/main` commit in separate
  worktrees: baseline, and with Ponytail lite (full only if lite shows an effect). Session-only install, pinned, telemetry
  off, no change to the shipped tree. Per run: tokens (`pnpm meting:tokens`), diff lines (code and tests apart), checks
  green first time, `reviewer` findings, correction rounds. Plus `/ponytail-audit` on one folder against the manual list
  of §9. Decision rule, numbers set by the owner before the first run: adopt a mode for factory work only if tokens or
  diff size drop clearly and checks, findings and rules (R-CODE, R-LAYER) do not get worse; a run that bypasses the
  golden path (`defineRoute`, `<Form>`, kit components) or skips tests fails that mode. Outcome in this file: stay
  selective, switch a mode on for factory work, or drop it. No always-on mode in the shipped tree without an owner
  decision (R-PRIN-08).
- **F. Way of working.** Rename routes and roles (D16, D18) in the rulebook, starter and glossary. Intake becomes step 0 of
  the `spec` skill; the parked draft of an intake council, which the orchestrator can start on an unclear or large idea,
  is in `docs/plans/backlog/counsil/` and is part of that step, measured against §5 first. Add the retro and the learning loop (P7). Close the starter floor gap (P3). Build the starter
  extension layer (starter-design §7). Finish all of this before the first real app.
- **G. Kit cleanup.** The rest of §9, and one guard engine with a kit and an app profile (P9) once each profile passes every test of the guard it
  replaces.
- **H. Split, English, issues.** Two repos, English for what remains, open items to issues (D12).

## 5. Targets and stop rule (proposal for D3)

| Measure | Run 3 | Target |
|---|---|---|
| Permission prompts after the brief | 3 | 0 |
| Interventions by a lead session or the owner | 1 | 0 |
| CI runs until green | 3 | ≤ 2 |
| Consultant share of tokens | 73.3 % | reported, not targeted |
| Consultant average context | 251K | ≤ 130K |
| Fixed load | about 94K | set after the `/context` dump (B2) |
| Tokens per accepted task (the main token target) | 46.3M | ≤ 60 % of run 3 (about 27.8M) |
| Floor | — | floor test count not lower; no floor file removed; negative security tests green |

The consultant share, and the total of a run that does not end green, are reported, not targeted. A share target
rewards moving work to a subagent even when the total rises (each helper re-reads the fixed load), so the token target
is tokens per accepted task (`docs/operations/token-baseline.md`, "How it is measured"). One run is n=1 (run 2 and
run 3 differed by 33M tokens), so the targets carry margin. Token work stops when run 4 meets every target. On 1 January scope is cut (split, English, pruning above the
floor, learning machinery), never floor work.

## 6. Token levers, ranked by measured share

| Lever | Expected gain | Why |
|---|---|---|
| Remove the `ask` rules (B1; first part done) | Largest in time | Run 3 waited more than an hour on prompts |
| Fixed load (B2) | Large | About 94K re-read on every consultant call |
| Small consultant context (B3) | Large | Average context 251K, re-read on every call; 73.3 % of tokens |
| Tester fails before CI (B4) | Medium | Each CI round costs 15–20 minutes and a consultant fix loop |
| `omitClaudeMd`, shorter always-loaded files | Small, about 2 % | 12,465 bytes is about 3.3K tokens per call |
| Recipes instead of exploring | Unknown until measured | The hour on `new:resource` was the prompt, not a missing recipe |

## 7. Reuse instead of build

| Planned | Use instead |
|---|---|
| Canary, mini-app, example app | The baseline brief in an assembled starter (P5) |
| `werkpakket`, context packets | `scripts/kit/reviewpakket.mjs` with a role option, for a helper's handover (R-WORK-14) and for the consultant after a compaction (B3) |
| Explorer agent | The built-in Explore subagent; an unknown agent type already gets read-only rights (`rolhek.mjs:397-400`) |
| `fresh-reviewer` | The `reviewer` agent with `reviewpakket` |
| Retro, learning log | Step 8 of `opleveren` (today the lesson step), reshaped into the retro with the four O10 questions |
| Evals and trigger tuning | The installed `skill-creator`; skill size and description length as counts in `check:budget` |
| Separate brief format | A short plain-language part plus the spec draft; the spec's open questions are the readiness check |
| `owned.json` and `kit:update` | `starter-assemble` `plan()` as the owned-file list, plus a diff against the app's `template-v*` tag |
| Intake council | Pattern of `github.com/hex/claude-council` (MIT) as a read-only skill with intake roles, not the plugin: `docs/plans/backlog/counsil/` |
| Consultant tone (V14) | A Claude Code output style |
| Context share in the status line (O25) | A few lines in `rails/hooks/lib/statusregel.mjs` |

## 8. Vision page draft (for D1)

> **Purpose.** The owner says what; agents build, test, review and deliver an app that finishes itself, safely, at the
> lowest cost in tokens and owner time. Building with the template comes first: a change that makes factory work cheaper
> but app work dearer is refused.
>
> **V1** The owner decides what, agents decide how. The consultant asks every decision up front, in rounds, each with a
> recommendation, and looks up every fact itself. Rights, privacy, money, data loss and product choices go to the owner.
> **V2** An app finishes itself. Core never imports app code. A generic need becomes a lesson.
> **V3** Enforce, don't explain. What a check enforces gets no prose. One source per fact.
> **V4** The floor never drops. It is the outcomes in `.kit/floor.json`, proven by the tests listed there; a mechanism
> may be replaced by a smaller one that keeps those tests green. Owner-only.
> **V5** Everything above the floor is removable when its reason is gone, it is covered elsewhere, or it caught nothing
> in 90 days.
> **V6** Shrink before you grow. Reading budgets and the factory size only go down. Nothing new without a trigger; the
> smallest form wins: configuration, an existing tool, a skill, a check, code.
> **V7** Proven by building: no release when the baseline run or the canary regresses.
> **V8** Each agent file sets model and effort. The consultant escalates per call only with a reason in the PR. A helper
> gets one handover and works from it.
> **V9** Git is the memory. No external memory service.
> **V10** Unattended, in the cloud and on WSL. After intake a planned run shows no permission prompt. A prompt the owner
> cannot judge is a fault: allow it by rule, deny it, or move the decision to intake.
> **V11** Agent text is plain, short English. Delete what does not change behavior.
> **V12** Learn from every run: a retro per PR, lessons in the lowest form that holds, skills changed only on measured
> gain.
> **V13** The framework is not built with the framework. The factory follows the same routes (lite, full, ultra) with
> its own small checks; floor files change only on the ultra route after the challenge questions.
> **V14** The consultant speaks without jargon, short and to the point. Tone is a setting; a setting never changes
> what it does.
>
> Each principle is reviewed once per release by a fresh agent against practice; it proposes changes with evidence and
> the owner decides (O14). Only the owner changes this page. It stays under 60 lines.

## 9. Cleanup candidates (input to stages D and G)

Each one is checked under V5 first and keeps the floor tests green.

| # | Candidate | Stage |
|---|---|---|
| 1 | English-conversion tooling: `.kit/parser-keywords.json`, `.kit/language-words.json`, `.kit/rename-map.json`, `check:language`, `check:invariance`, the per-part string tests | D |
| 2 | Shadow mode (R-PRIN-13) | D |
| 3 | The lesson-evidence bot (`leerpunt-bewijs`) | D |
| 4 | `docs/reviews/`: move what a rule cites into that rule, delete the rest | G |
| 5 | `docs/template-changelog.md`: move to GitHub releases | G |
| 6 | `docs/roadmap.md` and the archive: open items to issues (D12) | H |
| 7 | Specs of built features whose ACs live in tests; factory ADRs and specs out of what ships (R19) | G |
| 8 | The R-id ledger (R-DOC-07) | G |
| 9 | Duplicates across `framework.md`, `AGENTS.md`, `.claude/rules/` and `docs/dod.md` | G |
| 10 | Tests that pin wording instead of behavior | G |
| 11 | The separate decision PR for critical work in an app (R-WORK-05, ADR 0062), together with the `besluit-pr` value of the path table and the reviewer's spec-review mode | F |
| 12 | One GitHub route: kit scripts that return only the conclusion (`pr:create`, `pr:cleanup`, `pr:ready`, `issue:leerpunt` next to today's), `gh api` REST with `--jq` underneath, no porcelain, GraphQL or GitHub MCP; an ADR revises R-SEC-09 and replaces ADR 0078 and 0101 on this point | F |
| 13 | Role-gate rules that only fight the sandbox, each with a test that the protection holds and the owner's approval per rule | G, with P9 |

## 10. Risks

| Risk | Mitigation |
|---|---|
| A cleanup removes a check that guarded the floor | Stage C before any removal; each removal PR states the floor test count before and after |
| Deadline pressure creates new debt | §5 stop rule: scope is cut on 1 January, never floor work |
| The starter is used before stage F closes its floor gap | The starter stays frozen (D15); no real app before stage F |
| Run 4 is used before the cleanup and nothing is left to compare | Run 4 only after B–D (stage E) |
| Merging the two guards loses a refusal, or the app gets the kit's room | P9: each profile runs every test of the guard it replaces before old code goes; the app profile is tested to refuse what the kit profile allows; the owner lands it |
| Settings changes break the pinned fixtures | B1 updates `test/rails/claude-sandbox-werkstraat.test.ts` in the same owner PR |
| The plan forks again into several documents | One living file; other documents carry a frozen header; terms live only in `docs/how-it-works.md` |
