# Framework refactor

**Status: living plan, the only one.** Revised 18 December 2026 at `bbdf9218`; updated 19 December (work list in
`framework-refactor-tickets/`), 21 December (own skills plugin, D31–D41) and 22 December (plan card and clear instruction, D42–D43; review of the whole
template: §2, P16, P19, P20, P22, P23 and D44 decided after a council review, tickets 33–48) and 23 December (F1 before measurement round 1,
D47–D51; tickets 64–73).
Decisions are in §3, terms in `docs/how-it-works.md`, measurements in `docs/operations/token-baseline.md`. Frozen records, for evidence only:

- `framework-refactor-review.md`: the 16 December review, owner decisions O1–O25, answers to R1–R25;
- `split-inventory.md`: the starter split, decisions S1–S4;
- `starter-design.md`: the starter as built, decisions 1–12;
- `claude-code-plugins-sweep.md`: the plugin survey;
- `skills-plugin.md`: the own skills plugin, design behind D31–D43 and D53 (F3);
- `app-updates.md`: how an app is built on the kit and gets its updates, design behind D26, D27, D30, D35 and D46 (F2).

The 15 December proposal is in git history: `git show ed419170:docs/plans/backlog/framework-refactor.md`.

## 1. Goals

**Above every goal: quality.** What is built, in the template and in every app, gets better or stays as good, never worse. That
holds for apps of every size, small and large. The goals below count only within this (D51).

The owner keeps hitting usage limits and full context windows. In order:

1. Lower cost (tokens and money) and less owner time building **with** the template (apps).
2. Lower cost building **the** template (factory).
3. The safety floor intact: authentication, authorization, data isolation, secrets, supply chain, negative security
   tests, review of risk work, required checks, agent boundaries, data access.
4. A system that learns from every run, mainly by sharpening its skills.
5. Hands-off runs: after intake, a planned run shows zero permission prompts.
6. Learn from others: borrow principles and patterns from proven external sources (Pocock, Superpowers, Ponytail,
   graphify and new ones), measured against our own targets, and adopt only what gives a measured gain. How we work
   stays our own (O9). Goal 6 never outweighs goals 1 to 5.

Principles (O12, O14): nothing gets worse, measured on outcomes, not mechanisms. The current design is not the truth. Build
only what is needed, change surgically, write no prose an agent does not act on.

## 2. Where we stand

As of 22 December 2026 (`f0a9ec0a`; ticket 14 part C: 23 December): steps 1 to 3 of the order of work, stage C and stage D are done. Of the two stage B
levers that decide the token target, the fixed load (ticket 11) is done and the consultant's context (ticket 14, part C)
was tried and rejected: earlier compaction gave fewer tokens, not lower cost. The other levers of stage B that round 1 waited for (tickets 38, 39
and 46) are on `main` since 23 December 2026. The small lite run of D47 showed no gain (n=1). Next: F1, then round 1.

| Fact | Evidence |
|---|---|
| Run 3 (reference): 46.3M tokens, 96.4 % cache reads; consultant (main session) 73.3 % with an average context of 251K | `docs/operations/token-baseline.md`, run 3 |
| Three starting values: lite 8.4M, full 45.1M, ultra 50.1M tokens; the consultant's average context is about 250K on full and ultra | same file, starting measurements |
| Fixed load at the first call of a cloud session: about 93K tokens by `Min ctx`. Composition measured on 22 December 2026: 99.2K by `/context`, 40 % MCP tools. After the plugins, servers and tools switched off that day (#1625, #1626): 79.4K (ticket 11) | same file, `Min ctx` and fixed load |
| Three `ask` rules stopped run 3, about an hour on `new:resource`. They were removed on 18 December (#1498); `pnpm pr:merge`, `pr:resolve`, `format`, `test:db`, `ui:check`, `gate:slow`, `db:generate` and `check:snapshot` still ask, among others | `.claude/settings.json` `permissions.ask`; baseline run 3 |
| Two of the three CI runs in run 3 were red: the first by design (tests before the build), the second on five test defects and one build defect; the cloud has no `test:db` | `docs/operations/token-baseline.md`, run 3 |
| The floor list, the vision page and a blocking `check:budget` exist. The list names the security outcomes of the product and a keep list for cleanup candidate 10 (ticket 40) | `.kit/floor.json`, `docs/vision.md`, `scripts/kit/budget.mjs` |
| The small lite run of D47 is the first measured cloud run with 0 prompts. It set no check-in of its own, so the fix for cancelling one (#1663) is not proven there yet | `token-baseline.md`, defect 13; ticket 38 |
| Starter guard: 2,411 lines and a 1,575-line test, against a target of about 150 | `starter/hooks/guard.mjs`, `test/starter/guard.test.ts` |
| Starter proven in its own repository on 23 December 2026, database tests, e2e and security suite included; before that offline only | `split-inventory.md` §6 (ticket 41) |
| Bugs and security gaps found in the product by reading, apart from the refactor | tickets 33 to 35 |

## 3. Decisions

| ID | Decision | Status |
|---|---|---|
| D1 | Adopt the vision page (§8) and `.kit/floor.json`, which lists the tests that prove each floor outcome. On merge, R-PRIN-09/10 hold only for the floor and `check:budget` blocks, with an exemption for additions to the floor | **Accepted** 18 December 2026. The CI check compares the list of floor tests, not only their count (lesson #1521: a guard test vanished with its folder). Stage C; the owner lands it |
| D2 | The agent merges its own factory PRs | **Accepted, narrow** 18 December 2026 (P11). Most factory paths are owner paths and stay owner-landed; plan-only PRs land by the agent. The `ask` rule on the merge script goes only together with the new refusals in `pr-merge.mjs` (stage B, B1) |
| D3 | Targets | **Accepted** 18 December 2026: §5, per task in the three-task measurement set (D21), with a cap of two measurement rounds |
| D4 | Pause the English conversion | Accepted. The tooling stays until stage H (owner, 20 December 2026), rather than being removed in stage D and rebuilt later; ticket 25 is paused |
| D5 | A canary proves that apps did not get worse | Accepted; form in P5 |
| D6 | Clean up until the targets are met | Replaced by the stop rule in §5 and the cap in D21 (18 December 2026) |
| D7 | The consultant picks model and effort per task | Accepted and built as agent frontmatter (`b7907b4a`); no routing file |
| D8 | Agents apply tested skill changes below the floor | Assumed; P7 proposes owner approval instead |
| D9 | The retro lives in the PR description | Assumed; P7 |
| D10 | Model of the consultant | **Trial** from 18 December 2026: consultant on Sonnet, Opus for review, specs and ultra work, measured in the measurement set (D21). It becomes the default when quality holds. The owner decides after the last round. Timing: round 2 (P16), or a separate comparison when round 2 is not needed |
| D11 | An app sharpens its own skills in an app layer | Accepted 18 December 2026 as D26 (extension files, `docs/app-skills/`, `.claude/skills/app-<name>/`) |
| D12 | Roadmap, plans and briefs move to GitHub Issues | Accepted; P10 and D37 keep this file until stage H |
| D13 | One toolset, two profiles (V13). Kit and app share routes, skills and one guard; the kit profile has more rights, the app profile fewer. The factory does not apply the product's build skills to its own scripts. A change to a tool that guards the work goes ultra and the owner lands it | Accepted; P6 drops the kind guard. Reworded 19 December 2026 from "the framework is not built with the framework" |
| D14 | Design track | Later, as its own brief |
| D15 | Order: first the cheap levers and the floor (stages B–E); the starter is frozen until D1 lands; split, English and the learning machinery after stage E | **Accepted** 18 December 2026; the 1 January date is replaced by the round cap in D21 (owner decision, 18 December 2026). F2 starts earlier: P19. F1 comes before stage E: D47 |
| D16 | Routes are **lite / full / ultra** for app and factory work (confirms O18). They replace light/full/risk work and every other set. lite: small fix or text, no floor path, the consultant builds, one fresh reviewer. full: a new feature, skill, check or recipe, a spec or plan first, a failing test first, builder then reviewer. ultra: a floor path, challenge questions, a separate tester, review on the strongest model, the owner lands it. The rulebook, starter and glossary keep today's names until stage F renames them in one owner PR | **Accepted** 18 December 2026 |
| D17 | Part names: **template**, **starter**, **app**; inside the template: **product**, **agent setup**, **factory**. After the split the template is called the **kit**. "House", "ecosystem" and "building site" are no longer used | **Accepted** 18 December 2026 |
| D18 | Our own name for the main session is the **consultant**. "Main session" stays the Claude Code term in code, the role gate and the rulebook | **Accepted** 18 December 2026 |
| D19 | `docs/how-it-works.md` is the living concept page, in English. `docs/glossary.md` stays the Dutch-to-English bridge | **Accepted** 18 December 2026 |
| D20 | External tools may run once, outside the shipped tree. Conditions: pinned, release at least 7 days old (as `minimumReleaseAge`), no hooks, no telemetry, nothing written to `package.json`, `.claude/` or the tree, a report as the only output. Such a run is neither a dependency (R-SEC-06) nor a cage case (R-TOOL-03). `dependency-cruiser` is not external: it is already a dependency. Codex has no role gate, so it only reads. Auto mode does not override deny rules, the role gate, the sandbox or owner paths, and earns no credit for the zero-prompt target | **Accepted** 18 December 2026; in force once Owner PR 0 (§4, order of work step 1) lands: the rulebook records it as R-EXC-08 (ADR 0121), and R-SEC-06 and R-TOOL-03 name it |
| D21 | Measurement set: three fixed tasks, lite, full and ultra (the customers brief). Each has its own starting measurement (at least two runs, run 2 excluded because it continued run 1) and a pass rule per target set before the first run. Target: at most 60 % of its own starting value. One full run in an assembled starter belongs to the stop condition. After F and G, lite and full run again. **Cap: two rounds.** After round two the owner decides | **Accepted** 18 December 2026; the lite and full briefs are written in `token-baseline.md` first |
| D22 | A spec only for ultra work. Full work gets a brief of at most 20 lines in the PR; behaviour lives in tests. Specs of built features leave the shipped tree (candidate 7) | **Accepted** 18 December 2026; applies from stage F |
| D23 | One guard engine with two profiles stays the goal (P9), but the hard core only: secrets, push to `main`, hook skipping, writes outside the worktree, unparsable commands. Every other refusal is judged on proven catches from the measurement logs, each with a corpus test that the protection holds | **Accepted** 18 December 2026, replaces the "lose nothing" wording of P9 |
| D24 | For now the owner is the only user. The app profile of the guard and the starter keep a lower ambition until a second user exists; the floor stays whole | **Accepted** 18 December 2026 |
| D25 | `TIJDELIJK_TOT = '2027-01-01'` (`scripts/kit/pr-merge.mjs`, R-REPO-01) is not extended. From 1 January the owner lands every PR on an owner path, so factory work is prepared in bundles and landed per stage part | **Accepted** 18 December 2026 |
| D26 | Modular foundation. Protected: `src/core`, `docs/template` and the floor files. One manifest `.kit/owned.json` (path to hash), emitted by `starter-assemble.mjs` `plan()`, replaces the hard-coded `ZONES` in `scripts/kit/check-core.mjs:19-22`; the verifier runs from the kit tag, as `check-core` fetches template `main` today, so an app-local copy proves nothing. `.kit/**` is an owner path. Skills, agents and `CLAUDE.kit.md` are the kit base; an app extends them with `CLAUDE.app.md`, `docs/app-skills/<skill>.md` and `.claude/skills/app-<name>/`, which may add or narrow steps and never lift a rule. `pnpm kit:update <tag>` overwrites only kit-owned files, opens a PR, refuses on a locally edited kit file or a path collision and never touches app files. Proof: a fixture test where an app edit of a protected file fails, and an update that changes zero app files. Starter-born apps share no git history with the kit, so for them the merge route does not work and `kit:update` is the route | **Accepted** 18 December 2026; replaces the open design in `starter-design.md` §7; built in stage F, before the first real app; the verifier's source is revised by D46 |
| D27 | When an app needs something the foundation cannot do (a missing extension point), the agent stops, uses no patch on core, and files a lesson in the kit. When a kit update meets an app edit of a kit-owned file, the update blocks; only the owner may force it (`--take-kit`), and forcing files a lesson automatically ("why did the app want this?") | **Accepted** 18 December 2026 |
| D28 | Friction record. The role gate stores a fixed rule id (a closed list, no free text) with every refusal. `scripts/kit/frictie.mjs` (or a `--pr-tabel` option of `meting.mjs`) prints at most 15 lines: refusals per rule and role, retries after a refusal (labelled "candidate"), the same refusal three times (the stop rule of `opleveren`). The numbers go into the `## Retro` heading of the PR, because the event log is local and a cloud container loses it | **Accepted** 18 December 2026; the rule-id change touches a floor file, so it is a small owner PR with a test |
| D29 | Circumvention signals. `reviewpakket.mjs` gets a `Signals` block: growth of `eslint-suppressions.json`, changes to `.kit/*.json` baselines, added `.skip`/`.only`/`.todo`, removed `expect`, deleted tests, edits to workflow, lint, vitest, tsconfig and gates files, a refused command followed by a similar one. The reviewer answers each non-zero line with `Omzeiling: geen` or `signal file:line`. A real circumvention blocks the PR until the owner approves it in the PR. The block does not replace the review (R-WORK-17, R-ROLE-05); the manual evasion list in `docs/operations/review-checklists.md` goes only after the signals exist | **Accepted** 18 December 2026 |
| D30 | Apps send lessons to the kit. The app agent files a `leerpunt` issue in the kit repo through REST. A body linter in `issue:leerpunt` refuses app names, foreign URLs, emails, secrets, paths and stack traces and names the rule without echoing the match. New fields: where it got stuck, which check was bypassed, rounds, tokens (pre-filled from `pnpm meting --json`). Dedupe: refuse on a matching open lesson and comment instead. Fallback when the token cannot write to the kit: a `## Lesson (to file)` block in the app PR body. Open: verify that an app session can write to the kit repo before building. A report over app-owned layers ("two apps wrote the same extension") is built only after two real apps exist | **Accepted** 18 December 2026 |
| D31 | Own skills plugin. One plugin family in `plugins/` (`core`: generic process skills, extractable to other repos later; `kit`: template layer, build skills and agents; `factory`: eval harness, skill-sharpen, upstream sync, proposal triage) replaces the process skills of superpowers, mattpocock-skills, supermatt and agentic-council. The source is in plugin form; `scripts/kit/skills-compose.mjs` (plain code) generates `.claude/skills/` and `.claude/agents/`, and a CI check proves they match, so every session, cloud included, runs the skills of its own branch. The marketplace delivers only once `core` moves to another repo. Design: `skills-plugin.md` | **Accepted** 21 December 2026 (owner interview); built in stage F |
| D32 | O9 holds for the plugin: process skills are our own, forked from the source text with credit and licence and merged; technical knowledge stays an external dependency. The bar for an own skill is the original it replaces, measured in the eval harness (held-out split, several runs, cost cap), not "better than no skill" | **Accepted** 21 December 2026; sharpens the eval line of §10; revised by D53 |
| D33 | Upstream. Each forked skill pins its source commit in `plugins/sources.json`. A weekly GitHub Actions cron diffs the sources without a model and opens an `upstream` issue on a change. Judging and adopting stay batched once per measurement round (19 December decision) | **Accepted** 21 December 2026; revised by D53 |
| D34 | The agent merges its own changes to non-floor skills and agents when the eval shows a gain and a `reviewer` pass approves; a change that makes the next measurement round worse is reverted. Floor skills and agents (`security-review`, `deliver`, `migratie`, `nieuw-route`, `nieuwe-koppeling`, `spec`, `dependency-vetting`, `reviewer`, `tester`), the compose script and its linter, and the eval sets and decision rule stay with the owner. `.claude/gates.json` changes in an owner PR | **Accepted** 21 December 2026; replaces P7's "the owner approves each skill change" for non-floor skills. In force once its safe form is built (P23); revised by D53 |
| D35 | Apps never edit a core skill. An app writes its improvement as an extension (`docs/app-skills/<skill>.md`, fixed form, composed into one skill by the script) and files a proposal with its eval result through the D30 route. Accepted: into core, `kit:update` removes the extension. Rejected: the extension stays in that app and the closed issue stops a resend. On a floor step an extension may only add | **Accepted** 21 December 2026; refines D26; revised by D53 |
| D36 | The plugin holds skills and agents. Guard hooks and settings stay in `.claude/` (plugin hooks run outside the sandbox and a plugin is one switch to disable; D23). Hooks that refuse nothing may live in a plugin | **Accepted** 21 December 2026 |
| D37 | New work (tickets, lessons, skill proposals, upstream reports) is filed as GitHub issues from now on; this plan stays in the repo until stage H (P10) | **Accepted** 21 December 2026; brings part of D12 forward |
| D38 | One-off audits (claude-security scan and attack surface, supermatt `improve-architecture`, `improve-tests`, `improve-file-structure`, `claude-automation-recommender`, backend-design `audit`) run once after stage G under D20, as a final check | **Accepted** 21 December 2026 |
| D39 | New own skills: `context` (fresh session, subagent reads, hand-over packet), `preflight` (run the CI checks for the touched paths before a push), a proof block in `deliver` that lists what was not checked, the eval harness, and `council` (parked draft; default-on in ultra only after a measurement). Mutation testing: not now | **Accepted** 21 December 2026; revised by D53 |
| D40 | External plugins after the move: `typescript-lsp`, `context7` (local only), `claude-security` (never forked; its always-on hooks go through the admission check) and, in the factory, `skill-creator`. Source plugins are switched off once their skills are replaced; the fixed load is measured before and after | **Accepted** 21 December 2026; changed 22 December 2026 (owner, ticket 11): the source plugins except `agentic-council` go off now, before their replacement; revised by D53 |
| D41 | The template is MIT licensed. `plugins/THIRD-PARTY-NOTICES.md` carries the MIT texts and Apache-2.0 notices of the sources | **Accepted** 21 December 2026 (owner delegated the choice); the `LICENSE` file lands in its own PR |
| D42 | Every intake ends with a **plan card** in the conversation, in the user's language, before the spec and the build. At most five short lines without jargon: what, why it matters, what you will see, what we leave out, what to watch; plus one line with the route and its reason. If the agent does not know why it matters, it asks. lite: two lines (what and why) plus the route, and the agent goes on without waiting. full and ultra: the agent waits for a yes; on ultra the "what to watch" line names what can go wrong. After the yes it works on and returns only when the plan changes or a stop rule applies (R-WORK-20). No Claude Code plan mode: it is read-only, so no spec can be written in it, it does not make a plan understandable, and it stalls an unattended session. **Route:** provisional at the start of the intake (it sets how many questions), final on the card. One rule for changing it: the work sets the minimum route (P14); the user may always go higher, never below the minimum. If the build touches more than expected, the route goes up, never down, and a new full or ultra route gets a new card and a new yes. Someone who wants it lighter makes the plan smaller | **Accepted** 22 December 2026 (owner); built in stage F with the `intake` skill, for every route. Until then `docs/framework.md` §8 applies; the PR that builds it changes R-WORK-21 and its copy in `AGENTS.md` (the card is an exception to "no confirmation for allowed work") and R-WORK-02 (the user may raise the route). **Unattended run** (owner, 23 December 2026): a complete assignment that is given to run without the owner (such as the fixed briefs of D21) is itself the yes. When the route goes up, the run puts the new card in the PR and goes on along the heavier route; when the work falls outside the assignment, it stops. Ultra work still reaches `main` only when the owner lands it |
| D43 | `intake` covers two owner requests; no extra skills, to limit the fixed load. **Clear instruction:** it rewrites a vague idea into goal, context, scope, constraints and done criteria. It asks for every missing decision and names other assumptions. On request it returns only the instruction, also for use elsewhere; then no plan card, as nothing is built. **Own words:** the plan card (D42) restates the request in the agent's own words, never as a copy, on every route before any code | **Accepted** 22 December 2026 (owner asked for both; one skill is the agent's choice); built in stage F |
| D44 | The plan does not go backwards. Nothing in it is dropped, narrowed or closed to save work; work may move or get sharper, and dropping a part takes an explicit owner decision | **Accepted** 22 December 2026 (owner) |
| D45 | ST-17 is done in F2, before the first real app: the account code (login, invitation, own account, account management) moves into core as one module that the app registers. Fixes then reach every app through an update; an app changes theme, texts, menu and paths, not the screens. Design: `app-updates.md` §5 | **Accepted** 22 December 2026 (owner choice); built in tickets 52 to 54 |
| D46 | The starter has a repository of its own, `BramLambertJansen/app-starter`, as its production version. Every release of the kit is assembled into it through a PR that the owner lands and tags; apps start from it and fetch updates and the check from it, never from the kit. Nobody edits it by hand. This revises one part of D26: the verifier runs from the starter tag, not from the kit tag. The owner's condition: if it becomes too much work or upkeep, the repository goes. Design: `app-updates.md` §13 | **Accepted** 22 December 2026 (owner choice); built in ticket 63 |
| D47 | Order: one small lite run now as a first impression, then F1, then the full measurement round (round 1) once, after F1 and before stage G. The small run belongs to no round and decides no target. The refactor goes on after round 1, also when every target is met. Why: the full round costs an estimated $52 to $82 (six runs; token tables of `token-baseline.md` times list prices), and F1 changes the routes it measures, so measuring first would mean paying twice. The price: round 1 measures the levers and F1 together; the small run is the only number between them (n=1, a coarse signal) | **Accepted** 23 December 2026 (owner); revises the order of D15 and P19 |
| D48 | The work sets the route, the path sets who lands it. A small text change in a protected file (an ADR, the PR template) that alters no rule, decision, right or instruction takes the route of the work, as today, and the owner still lands it. A change to what guards the work itself stays ultra, also when it is only text (D13), and so does all risk work (R-WORK-04) | **Accepted** 23 December 2026 (owner); revises P14, which put all critical work on ultra |
| D49 | At the end of the refactor the measurements are cleaned up. What stays: the last benchmark per kind of task (price in dollars, tokens, calls, quality; the canary counts as one), the fixed briefs, the measuring scripts, the side-by-side review (D51), and in one or two sentences with the decision each conclusion that explains a choice. What goes: the separate runs, interim results and trials, and with them the starting values and the pass rules of the rounds; git history keeps them. Not before the last measurement that is compared with the starting values: the lite and full run after F and G (D21), the second canary (ticket 42), and a comparison still open under D10. Until then nothing is deleted | **Accepted** 23 December 2026 (owner) |
| D50 | Learn only from what repeats or is serious. A one-off stays as one line in its PR; a lesson issue comes at the second occurrence, or at once in the few cases that ADR 0127 point 2 lists. Each app keeps its own problems and sends those of the template itself | **Accepted** 23 December 2026 (owner: the stricter filter, apps send); the details of ADR 0127 on its landing; built in tickets 59, 61, 69 and 72 |
| D51 | Quality comes before cost, also in the measurements. The work has to get better, and cheaper only at the same or a better quality; it never goes down. A task of the measurement set fails when its result is worse than that of the starting run, however few tokens it took: a blind side-by-side review decides (`token-baseline.md`, "Side-by-side review"). The framework is meant for apps of every size, so a choice is judged for small and large apps alike. The principle stands in `docs/vision.md`, R-PRIN-10 and §1 | **Accepted** 23 December 2026 (owner); sharpens D21. The owner accepts the method by landing it |
| D53 | A new skill or agent text gets three to five trial tasks to see that it does what it should; no comparison with the original it replaces, and no eval harness. After that the retro of real work sharpens it. This revises, wherever they ask for an eval, a measured gain or a measurement round: **D32** (the bar is: needed, and its trial tasks pass), **D33** (changes in a source are judged once per kit release), **D34** (the agent lands a non-floor skill change when its trial tasks pass and a `reviewer` approves; a change whose effect does not show in the retros is undone), **D35** (an app proposal says what it changed in practice), **D39** (no eval harness; `council` by default on ultra is looked at again after five uses in real work) and **D40** (`skill-creator` only if ticket 87 uses it). Also decided by the agent, for the owner to accept by landing: `preflight` is a command and not a skill (P15), the skill `context` is called `handoff`, and the plugin form comes last instead of first. Design and expected price: `skills-plugin.md` §6 and §8 | **Accepted** 23 December 2026 (owner: "aanscherpen as we go"); built in tickets 74 to 91 |

Still in force unless a row above or an accepted proposal changes them: O1–O25 (review §1), S1–S4 (split-inventory
§5), starter decisions 1–12 (starter-design §6).

**Decided 18 December 2026.** Accepted as written: P1, P2, P3 (list check, see D1), P5, P7 (the owner approves each skill
change with its measured gain; eval tools only when a skill changes), P10, P12, P13, P14, P15. P11 is accepted narrowly
(D2). P9 is accepted with the hard-core wording of D23. P6 (do not build the kind guard, `check:mode` or
`.kit/routing.json`), P8 (reviewer stays on Opus, high effort) and P4 (test a narrow token first) were not answered by the
owner and are assumed as written. The table below keeps the reasons.

**Decided 19 December 2026** (owner, intake round with the `grilling` pattern):

- P4 is dropped: the agent keeps its current GitHub rights; a cloud session cannot narrow the Claude GitHub App's rights
  per permission.
- B4 is a small spike: sort the five run-3 test defects by suite for a go or no-go on an early CI job for changed and
  new tests. The local-Postgres option is dropped.
- D23 replaces P9 (the hard core is fixed; other refusals prove themselves in the measurement logs).
- `.kit/floor.json` comes ahead of P11, so the landing script can refuse floor files; the rest of stage C stays in step 5.
- Developer comparison: fold only when tokens per accepted task drop by at least 20 % and first-time-green, `reviewer`
  findings and correction rounds are no worse (margin one per task); then the owner decides separately.
- Ponytail pilot: adopt a mode for factory work only when tokens or diff lines drop by at least 20 % and checks,
  findings and R-CODE/R-LAYER rules are no worse; bypassing the golden path fails the mode.
- Goal 6 (learn from others) added; one external sweep per measurement round (§10).
- D13 and V13 reworded to "one toolset, two profiles".
- The conversion lessons stay open until stage H (ticket 25, paused). Lessons outside the plan get ticket 29.

**Proposals**, with the reason for each:

| ID | Proposal | Why |
|---|---|---|
| P1 | D3 targets and the stop rule in §5 | Without numbers, D6 never ends |
| P2 | Starter decision 11: an unknown command is refused with a reason, never asked | A non-developer cannot judge an `ask`, so it works as an allow; it also breaks goal 5 |
| P3 | Close the starter floor gap with a check in `pr-merge` and CI, derived from `.kit/floor.json`: no floor test deleted and the floor test list does not shrink | Today an agent can weaken `test/security/` or `src/core/` and merge its own PR. Adding those paths to CODEOWNERS would make every feature owner-landed, because `new:resource` and every migration touch them |
| P4 | Reopen decision 10: the agent's GitHub token has no Administration or Workflows permission | Closes residual risks (b) and (c) of decision 10. Not verified that a cloud session can use such a token |
| P5 | Canary = the baseline brief, run in an app made by `scripts/kit/starter-assemble.mjs` in a clean directory | One artifact instead of five names (canary, mini-app, example app, R11, ST-09). `docs/nieuwe-app.md:570` forbids an example app in the template |
| P6 | Do not build the kind guard, `check:mode` or `.kit/routing.json` (none exists). Rewrite C11 of the 15 December proposal as V8 in §8 | Existing parts already do the job: the starter manifest draws the product/factory boundary; model and effort live in agent frontmatter |
| P7 | The learning loop is the core of the system. Every run records cost (tokens) and quality (first-time-right, CI rounds, review findings, prompts, owner questions) and ends with a `Retro` heading in the PR (the four O10 questions, written in `opleveren` step 8). The consultant groups repeats and turns them into changes in the lowest form (remove, check, skill, agent text). The next run is the test: a change that does not improve cost or quality is reverted. A skill change goes to the owner with its measured gain | The goal is agents that keep getting cheaper and better. Heavy guards (held-out sets, verifier sessions, lockfiles) wait until there are apps and more runs to learn from |
| P8 | The reviewer stays on Opus, high effort | 4.4 % of run 3 tokens; quality of review guards the floor |
| P9 | One guard engine, two rule sets, without losing any protection. The kit and every app keep a guard (owner, 18 December 2026). In stage G the role gate and the starter guard become one shared engine (shell parser, the rules that hold everywhere: secrets, hook skipping, push to `main`, writes outside the worktree, unparsable commands) with two profiles. **Kit profile**: more room, factory paths and floor files may change on the ultra route after the challenge questions. **App profile**: stricter, core locked, no factory files, floor paths only through the owner. Condition: every refusal of both guards stays in its profile. Proof: every existing role-gate and guard test (`test/hooks/`, `test/starter/guard.test.ts`) runs green against its profile before the old code goes; a test shows the app profile refuses what the kit profile allows; the owner lands the merge PR | Owner: one guard encouraged "as long as we lose nothing"; guards in kit and app, the kit may do more and an app less. One engine avoids double maintenance and rules that drift apart |
| P10 | This plan file stays in the repo until stage H (D37; first written as stage E), then moves to issues (D12) | Cloud agents read repo files at no cost; `gh` GraphQL is refused there |
| P11 | Merging is all or nothing. Remove the `ask` rule on `pnpm pr:merge`. The script itself refuses a PR that touches an owner path or a floor file, deletes a test, or changes settings, hooks or workflows; such a PR the owner lands. Every other green, reviewed PR the agent merges without a prompt. This is also the form of D2 | A merge that still asks the owner protects nothing extra and blocks hands-off runs |
| P12 | "Workflow" is used only for a CI workflow file and the Claude Code Workflow tool. The agent process is called "the routes", the whole "the way of working". Changes the frozen glossary row `werkstraat → workflow` | "Workflow" means three different things today |
| P13 | The skills that build one kind of thing (`migratie`, `nieuw-route`, `nieuw-scherm`, `nieuwe-koppeling`, `nieuw-component`) are "build skills". "Recipes" stays the command card `docs/operations/recepten.md` (`feiten.mjs recepten`) | "Recipe" means both today |
| P14 | The ultra route covers at least today's risk work (R-WORK-04) and critical work (R-WORK-05; revised by D48: only where the work itself asks for it); lite covers at most today's light limit (R-WORK-03) | Renaming must not lower the rigor of any path |
| P15 | What a script can do, a script does. A step with a fixed input and a checkable answer moves from agent prose to a script that returns only the conclusion (pass or fail, file, line). Each such script has a test. The model keeps intake, specs, building, review judgment and reading the retro. First candidate: `pr:preflight`, which checks every changed file against the path table and prints one line per owner path | A script costs no tokens per run and gives every agent the same answer. #1499 changed an owner path (`docs/operations/token-baseline.md`) unnoticed, which a preflight would have shown; a fixed script output also tells an agent what to do next without reading prose |

**Decided 22 December 2026** (owner, after the review of the template and a council review of this plan). Smaller owner
choices are in tickets 35 to 38, 44 and 45.

| ID | Decision | Why |
|---|---|---|
| P16 | Round 1 keeps the consultant on Opus; the Sonnet trial of D10 moves to round 2 as its only planned change | With every lever and the model changed at once, at two runs per task, nobody can say what helped, so P7 cannot revert what did not |
| P19 | Split stage F into F1 (routes, intake, retro), F2 (starter, foundation, updates, app lessons) and F3 (skills), as in §4. F2 starts now, next to the token work; F1 waits for round 1 (revised by D47: F1 comes before round 1). The first real app waits for F1 and F2, not for F3; F3, G and H do not wait for an app. All of D26 to D43 stays | Stage F is one long stage, and the foundation for the first app would wait for the measurements and the skills plugin |
| P20 | The canary is always run, not only "if budget is left" (stage E), because the stop rule of §5 needs it; its first run comes right after ticket 41 and is the starting value for app work; a second run, after F1 and F2 and before the first real app, may not be dearer than that beyond a wide margin set beforehand (n=1 is an alarm, not proof) | The vision refuses a change that makes app work dearer, and nothing measures app work today |
| P22 | A gate "before the first production data" (ticket 44), separate from "before the first real app" | Backup, monitoring, release and incidents each have a roadmap item, but nothing in the order joins them |
| P23 | D34 stays the goal. Until stage F has built a safe form for it, the owner also lands non-floor skills and agents | The landing script refuses every change under `.claude/`, and that refusal is part of the floor work. Loosening it for D34 needs its own design and test |

No hard-core protection is lost by this plan (D23). The role gate (`rails/hooks/lib/rolhek.mjs`, `rails/hooks/lib/shell.mjs`) and the
starter guard stay until P9 merges them into one engine with a kit profile and an app profile, each passing every test of
the guard it replaces. A single rule goes only when it
blocks legitimate work without protecting anything, with a test that the protection holds, and with the owner's
approval per rule.

## 4. Stages

Every PR is one revert away and keeps the floor tests green. Stage letters follow the execution order, except that F1 and the build of
F2 do not wait for stage E (P19, D47).

**Order of work (18 December 2026).** Five dependencies fix the order:

- Measure only with instruments in place.
- Change levers only after a starting measurement.
- Delete only once guards are in place.
- Build the module manifest only on the floor list.
- Build the app lesson route only on `issue:leerpunt`.

1. **Owner PR 0:** `docs/roadmap.md` "Now", the lite and full briefs with pass rules in `token-baseline.md`, and the D20
   exception text. The owner lands #1202 and #1203.
2. **Instruments (B10, B5):**
   - the rule id on refusals (owner PR);
   - `frictie.mjs`;
   - the split per model in `meting:tokens`;
   - the `## Retro` heading filled from script numbers.

   Without these, the starting measurements have no friction data to compare against.
3. **Starting measurements (D21):** at least two runs per brief, with the instruments on.
4. **Stage B levers:**
   - B1 and P11;
   - B2 fixed load;
   - B6 scripts, including build PRs a, b and c of `github-route`;
   - the hands-off cloud package;
   - the B4 spike;
   - the docs-only CI lane.

   The tool exploration (D20) runs alongside and ranks §9.
5. **Guards before removal:**
   - the `Signals` block for the reviewer (D29);
   - stage C (`.kit/floor.json` with the list check, `check:budget` blocking, vision page).
6. **Stage D cleanup**, with the signals and the floor list in place.
7. **Stage E:** the measurement set, at most two rounds. Round 1 runs after F1 (D47).
8. **Stage F** (F1 before step 7, F2 next to it, F3 after round 1):
   - the routes;
   - the retro loop;
   - the modular foundation (D26, D27);
   - the app lesson route (D30, on top of `issue:leerpunt`).
9. **Stage G**, then **stage H**. F3 (skills) comes before G, as before; neither waits for a real app (P19). The last step of H
   cleans up the measurements (D49, ticket 71).

Added on 22 December 2026, apart from these steps: tickets 33 to 35 (bugs and security gaps in the product) do not wait for
any stage. Ticket 36 has a date, 1 January. Ticket 43 comes before stage G, ticket 44 before an app holds production data.
Two tracks run side by side. Guideline, not a rule: the app track goes first when both need the owner.

- **App:** 41 (starter proof), then the first canary (42), with 40, 49, 50 and 52 alongside; then the build of F2 (51–63, `app-updates.md` §12).
- **Tokens:** 11, 14 part C (rejected), 38, 39 and 46, all settled except the check-in proof of 38; the small lite run is done; now F1 (64–70), then round 1 (28), then F3 and G (D47).

The first real app needs F1 and F2. The `ask` on landing goes only after 37 and 40 (ticket 09).

The work list is `docs/plans/backlog/framework-refactor-tickets/`: one file per ticket with its blocking tickets, in
this order. Work the frontier (every ticket whose blockers are done).

Until 1 January the temporary exception of R-REPO-01 still lets the main session land most owner-path PRs. It never
covers floor files, deleted tests, `.claude/`, `.github/`, `rails/hooks/` and the lefthook files. After that date (D25) the owner
lands every owner-path PR. The nine allow rules that came with the exception are gone since 23 December 2026 (ticket 36).

**A. Done.** Agent models and effort (`b7907b4a`); `pnpm meting:tokens` (`679e0fc6`); report-only `check:budget`
(`2fab74af`); baseline runs 1–3, run 3 the reference; starter v1 assembled and proven offline for lint, typecheck and
unit tests; the `ask` rules for `new:resource`, `pr:log` and `pr:snapshot` removed (#1498, `02b9b322`).

**B. Unattended and cheap** (no date; the cap in D21 applies; the agent prepares each part, the owner lands it per part):

1. Settings (owner path). **Done:** 1a (see A) and 1b (#1501).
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
   the consultant fixes CI itself without a handover; until then a subagent may read a long log and return the cause; cap test and log output; no earlier compaction (ticket 14, part C). A subagent only for isolation (`reviewer`, `tester`), parallel work or
   a large read whose conclusion is enough. A CI fix is tightly coupled to what was just built: a fresh subagent has to
   rebuild that context. Its own load is smaller than the consultant's (§5), so the replay of ticket 28 also tries a CI fix in a helper.
4. The tester fails before CI: see 7.
5. A split per model in `pnpm meting:tokens` with the cost at list price next to the tokens (step 1d: dropped by the owner on
   2026-12-18, back by owner decision of 2026-12-23, because raw tokens mislead); add `pnpm meting --branch` to the baseline
   protocol so prompts and CI rounds come from the events (defect 8).
6. If P15 is accepted, scripts instead of model steps, in this order. New: `pr:preflight`, every changed file against the
   path table, one line per owner path; it reuses `beschermdPad` in `scripts/kit/merge-door.mjs` (shared by
   `pr-merge.mjs` and `feiten.mjs pad`), or `feiten.mjs pad` takes several paths (today it silently handles only the
   first). Changed: `pr:verify --watch` prints only changes and the final result (`scripts/kit/pr-verify.mjs` prints the
   whole check block every 10 s round; one session showed about 40 near-identical blocks, not measured); `pr:log` returns
   only cause and line. Mechanical review checks (changed or deleted tests flagged, tests before code) extend
   `reviewpakket.mjs`, which already reports a missing spec.
   `pr:create` and `pr:cleanup` wait for cleanup candidate 12 in stage F, because they need
   the ADR that revises R-SEC-09; add `pr:cleanup` to that candidate. Step 1c (independent of P15) is decided: ADR 0120
   is accepted, the spec `github-route` is approved and the measurement is done (#1513, `docs/operations/github-rest-meting.md`,
   revised in #1519). Open: measure the cloud column and the `Bot` row again, then build PRs a, b and c (`pr:create`,
   `pr:reply` in place of `pr:resolve`, `issue:leerpunt`), ahead of stage F. `pr:ready` does not exist; `pr:cleanup` and
   `pr:preflight` are in no spec yet (16 and 18 December; `pr:preflight` is now agent-samenvoegen/AC-17). Rule: a script prints a conclusion, not a log.
7. **B4: go** (ticket 20). The `ask` rules for
   `test:db`, `ui:check`, `gate:slow`, `db:generate` and `check:snapshot` need Docker: do not count them toward the
   zero-prompt target.
8. **Hands-off cloud package** (lessons): triage #1381 and its children; #1118 (the role gate refuses read-only `gh api`)
   through the specs `rolhek-lezen` AC-21 and `rolhek-herstel` AC-1; #1503, #1127, #1225, #1250, #1099, #1508, #1491 and
   #1455 each get a recipe, a script or one role-gate rule with a corpus test. Add a lockfile diff to `reviewpakket.mjs`
   (#1440) and a head check to `pr:merge` for #1517.
9. **Docs-only CI lane** (owner PR, gate change). A docs-only PR runs about 16 jobs today. The lane must fail closed: the
   aggregators `gate-slow` and `new-resource` fail on `skipped`, so a classifier job feeds them; docs are executable input
   (`check-docs` reads `docs/operations/recepten.md`), so `docs/operations/**` is never skipped.
10. **Friction and circumvention record** (D28, D29): the rule-id enum on refusal events (small owner PR with a test), then
    `scripts/kit/frictie.mjs`, then the `Signals` block in `reviewpakket.mjs`, then the reviewer line. The `## Retro`
    heading of the PR carries the numbers. Measure per run: refusals per rule, retries per branch, signals answered.

**C. Floor** (the D1 PR; the owner lands it; before any removal):

- the vision page (§8);
- `.kit/floor.json` with the proving tests per outcome, including ones that live in folders marked for pruning (the
  supply chain pins are asserted in `test/rails/claude-sandbox-werkstraat.test.ts`);
- a CI check and a `pr-merge` check that the list of floor tests loses no entry (a count alone misses a guard test that
  vanishes with its folder, lesson #1521); this also closes the starter gap (P3);
- `check:budget` blocking, with additions to the floor exempt;
- the roadmap's Now points at this plan (owner path).

**D. Cleanup round 1:** only what taxes every PR or moves a target: shadow mode; the lesson-evidence bot. Each PR
states the floor test list before and after. The English-conversion tooling and its fixtures (ticket 25) moved to stage
H (D4, owner, 20 December 2026). In stage H, candidate 1 starts with a floor-first classification: `bilingual.mjs` is imported by the role gate, and lessons #1347, #1237 and #1171 describe check gaps in
guards that stay (#1347 and #1171 go first, before stage G: ticket 43). The same PR removes the dead references to `docs/reviews/` (`scripts/kit/check-language.mjs`,
`doc-refs.mjs`, `old-rids.mjs`, `scripts/kit/templates/migratie.sql.tmpl`, the example comment in
`scripts/kit/check-docs.mjs`) and leaves frozen history alone. The open
lessons from the conversion (about 26) and the tracking issues #1382, #1383 and #1387 are triaged by the owner in stage
H (owner, 20 December 2026): each is closed as not planned with a one-line reason, or stays open when stage H reuses the
tooling it describes.

**E. Proof:** the measurement set (D21) after B–D and F1 (D47), at most two rounds. A small lite run before F1 gives a first impression; it counts
for no round. Compare each task with its own starting
measurement against §5. After round two the owner decides: adjust, continue or finish. D10 (model of the consultant) is
tried in these rounds. The first measurement round's retro is the first turn of the learning loop (P7): its repeats become the first skill and agent changes. The
canary (P5, P20, ticket 42) is the first measurement for apps. It is always run, as soon as the starter has proven itself without
an agent (ticket 41), and does not wait for round 1.

**Developer comparison** (in or right after the first measurement round). Hypothesis, after Anthropic's Applied AI guidance of 22 October
2026 to fold subagents into one loop with skills (only secondary coverage found, e.g.
https://i10x.ai/news/anthropic-single-agent-loop-subagents-guidance): on the full route the consultant builds with the
build skills as cheaply and as well as a separate `developer`. First a replay of the build step only; the full runs below
only when that shows a gain and the owner agrees (22 December 2026, ticket 28). 3 to 5 full tasks, each run twice from the same
`origin/main` commit: consultant builds, and consultant plus `developer`. Per run: tokens per accepted task, checks green
first time, `reviewer` findings, correction rounds and the consultant's average context. In a replay the build calls count
at the consultant's real average context, not at that of a fresh helper. Decision rule, numbers set by
the owner before the first run: fold only if tokens drop clearly and the rest does not get worse. Folding is not only
an efficiency choice: the role gate refuses the developer specs, existing tests and review gate paths (R-ROLE-01,
R-TEST-02), and R-WORK-04, R-WORK-10, R-WORK-11 and R-WORK-17 name the role. So the owner decides the fold under
"No protection is lost" (end of §3), with a test that whoever builds still cannot change existing tests or specs. `reviewer` and `tester`
stay out of this comparison: their separation is the protection (role gate, `tools`, R-ROLE-05). `architect` and
`docs` follow the same test afterwards; folding `architect` in an app changes R-WORK-03 and needs the owner.

After round 1 (F1 already ran before it, D47):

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
  the `spec` skill (a spec only for ultra work, D22) and ends with the plan card (D42, D43). Work out there how the minimum route is
  read from the expected paths (`feiten.mjs pad`) and the risk list of R-WORK-04, when in doubt the higher route, and
  checked again on the real diff. The intake council (§7) is part of
  F3 (ticket 82). Add the retro and the learning loop (P7). Close the starter floor gap (P3). Build the modular
  foundation in this order (D26 to D28, D30): the layer list in `.kit/starter.json` and the `CLAUDE.app.md` import;
  `.kit/owned.json` and its check; the fixture proof test; the verifier fetched from the starter tag (D46); `pnpm kit:update`; then
  `issue:leerpunt` with the body linter and the lesson route from an app (first verify that an app session can write to
  the kit repo), and cut step 8 of `opleveren` from 66 to about 20 lines. The cut of step 8 no longer waits
  for round 1 (D47), only for the numbers of ticket 64 and for `issue:leerpunt`. Finish all of this before the first real app, except the report over extensions (D30). Work out the roles, skill route and the
  external-source rule of §10 here, and build the own skills plugin in the order of `skills-plugin.md` §8 (D31–D43),
  in tickets 74 to 91 (D53).

  Split (P19). F1: routes, intake, plan card, retro. F2: everything else the first real app needs, `kit:update` and the lesson
  route included. F3: the skills and agents, tickets 74 to 91.

  **F1** is tickets 64 to 70. They were to wait for round 1 because its results would change them. That reason is gone: the owner has
  fixed what F1 holds (D16, D18, D22, D42, D43, D48), and F1 changes what round 1 measures. What round 1 can still change is kept open: `developer` stays
  the builder on full, named in one place, so a fold (developer comparison) stays a small change. F3 still gets its tickets after round 1:
  its first skill changes come from that round's retro. Cleanup candidate 11 (§9) is not in F1: it stays in stage F, is put to the owner when F1 is
  done, and gets its ticket then.

  The design of F2 is `app-updates.md` (ticket 47); tickets 49 to 63 build it, in the order of
  its §12. Two things there are conditions for the first real app: the proof of an update from tag N to N+1 with zero changed app files
  (59), and one real update in a real repository (62). **ST-17** is part of F2 (D45): tickets 52 to 54.

  With D22, in the same step: gaps in the coverage of acceptance criteria. Keep two checks for the specs that remain: only a
  test title counts as coverage (#1247), and a spec with tests in the same PR is approved (#1138). #1553 and #1149 become one
  line for the reviewer; #1210, #1570 and #1128 stay open and are weighed here.
- **G. Kit cleanup.** The rest of §9, and one guard engine with a kit and an app profile (P9) once each profile passes every test of the guard it
  replaces. Two acceptance criteria for the app profile: landing a PR gives no prompt, and only after the landing floor of an
  app exists (F2). Tickets 40, 43 and 48 come first.
- **H. Split, English, issues.** Two repos (weigh `cruft` or `copier` for app updates and a plugin marketplace for
  skills and agents; the update channel `docs/template-changelog.md` is replaced here, not in G), English for what
  remains (with ticket 25: reuse or remove the conversion tooling, see stage D), open items to issues (D12), with a
  label and title convention first (all titles English, R-CODE-10). After F
  and G, run lite and full again so that the renames and the guard merge cannot undo the gains. After that run, clean up the
  measurements (D49, ticket 71).

## 5. Targets and stop rule (D3)

| Measure | Run 3 | Target |
|---|---|---|
| Permission prompts after the brief | 3 | 0 |
| Interventions by a lead session or the owner | 1 | 0 |
| CI runs until green | 3 | ≤ 2 |
| Quality of the built result | the starting runs | no worse on any point of the side-by-side review (D51); decides before cost |
| Consultant share of tokens | 73.3 % | reported, not targeted |
| Consultant average context | 251K | ≤ 130K; reported, not a pass rule (owner decision, 23 December 2026) |
| Cost at list price | not measured | reported next to the tokens, not targeted (same decision) |
| Fixed load | about 93K (`Min ctx`; 78K after #1626); 99.2K by `/context` at the start of ticket 11 | ≤ 80K by `/context`, without messages (79.4K on 22 December 2026); reported, not a pass rule |
| Tokens per accepted task (the main token target) | 46.3M | ≤ 60 % of the task's own starting value (D21): lite 5.0M, full 27.0M, ultra 30.1M |
| Floor | — | floor test list not shorter; no floor file removed; negative security tests green |

The consultant share, and the total of a run that does not end green, are reported, not targeted. A share target
rewards moving work to a subagent even when the total rises (each helper reads its own load again), so the token target
is tokens per accepted task (`docs/operations/token-baseline.md`, "How it is measured"). The fixed load and the average
context have a target that is reported and does not decide a round. One run is n=1 (run 2 and
run 3 differed by 33M tokens; run 2 was a continuation of run 1, not a clean run, so the true spread is unknown), so
each target is set per task from at least two starting measurements. Token work stops when a measurement round meets
every target and one canary (P5) ends green (the second one of ticket 42: the first runs before the levers; when round 1 meets every target, no second round is needed while that canary waits; the Sonnet trial of D10 then still runs as a separate comparison, unless the owner drops it), or after two rounds (D21), never later without the owner. The end of the token work does not end the refactor: F2, F3, G and H go on (D47). Scope is cut by the cap, never floor work.

**130K is not enough by itself** (computed from the starting runs on 22 December 2026). With today's number of calls
and today's subagent use, 60 % needs a lower average context of the consultant:

| Task | Consultant calls (mean) | Subagents (mean) | Average context needed for 60 % |
|---|---|---|---|
| lite | 46 | 1.75M | about 71K, below the fixed load of 93K before ticket 11 |
| full | 136 | 11.1M | about 118K |
| ultra | 140 | 15.4M | about 105K |

So at today's number of calls lite cannot pass without a much smaller fixed load. Without any MCP load lite would still be at
about 72 % of its starting value (council, 22 December 2026), so the number of calls is a lever of its own: ticket 46.

A helper is lighter than the consultant: in lite run 1 the reviewer averaged about 41K per call and the developer 66K, below the
93K the consultant started with before ticket 11.

**Close results.** When the mean of the two accepted runs of a task is between 55 and 65 % of its starting value, a third run
decides with the mean of all three. A protection is never traded for the last points.

The targets cover the work up to a green draft PR. Landing, the retro and lessons are outside every brief, while stage F
changes exactly those steps: record their tokens and prompts for two or three real PRs before and after F1,
without a pass rule (ticket 64).

## 6. Token levers, ranked by measured share

| Lever | Expected gain | Why |
|---|---|---|
| Remove the `ask` rules (B1; first part done) | Largest in time | Run 3 waited more than an hour on prompts |
| Fixed load (B2) | Large | About 93K (`Min ctx`, before ticket 11) re-read on every consultant call |
| Small consultant context (B3) | Large | Average context 251K, re-read on every call; 73.3 % of tokens. Earlier compaction rejected (ticket 14, part C) |
| Tester fails before CI (B4) | Medium | Each CI round costs 15–20 minutes and a consultant fix loop |
| `omitClaudeMd`, shorter always-loaded files | Small, about 2 % | 12,465 bytes is about 3.3K tokens per call |
| Recipes instead of exploring | Unknown until measured | The hour on `new:resource` was the prompt, not a missing recipe |

## 7. Reuse instead of build

| Planned | Use instead |
|---|---|
| Canary, mini-app, example app | The baseline brief in an assembled starter (P5) |
| `werkpakket`, context packets | Fixed headings in the message for a helper's handover (R-WORK-14, owner decision 22 December 2026); a ledger for the consultant was tried and rejected (ticket 14, part C) |
| Explorer agent | The built-in Explore subagent; an unknown agent type already gets read-only rights (`rolhek.mjs:397-400`) |
| `fresh-reviewer` | The `reviewer` agent with `reviewpakket` |
| Retro, learning log | Step 8 of `opleveren` (today the lesson step), reshaped into the retro with the four O10 questions |
| Evals and trigger tuning | A few trial tasks per skill (D53, ticket 74); skill size and description length as counts in `check:budget` |
| Separate brief format | A short plain-language part plus the spec draft; the spec's open questions are the readiness check |
| `owned.json` and `kit:update` | `starter-assemble` `plan()` as the owned-file list, plus a diff against the app's `template-v*` tag |
| Intake council | Pattern of `github.com/hex/claude-council` (MIT) as a read-only skill with intake roles, not the plugin: `docs/plans/backlog/counsil/` |
| Consultant tone (V14) | A Claude Code output style |
| Context share in the status line (O25) | A few lines in `rails/hooks/lib/statusregel.mjs` |

## 8. Vision page draft (for D1)

> **Purpose.** The owner says what; agents build, test, review and deliver an app that finishes itself, safely. Quality
> comes before cost: the result gets better or stays as good, never worse, and only then as cheap as possible in tokens,
> money and owner time. It is meant for apps of every size: the way of working holds in a large app and stays light in a
> small one. Building with the template comes first: a change that makes factory work cheaper but app work dearer is
> refused.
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
> **V12** Learn from every run: a retro per PR, lessons in the lowest form that holds, skills changed on what real
> work shows.
> **V13** One set of routes, skills and guard for kit and app. The kit profile has more rights, the app profile fewer.
> The factory does not apply the product's build skills to its own scripts. A change to a tool that guards the work
> (guard, checks, the landing script, floor files) goes through the ultra route, and the owner lands it.
> **V14** The consultant speaks without jargon, short and to the point. Tone is a setting; a setting never changes
> what it does.
>
> Each principle is reviewed once per release by a fresh agent against practice; it proposes changes with evidence and
> the owner decides (O14). Only the owner changes this page. It stays under 60 lines.

## 9. Cleanup candidates (input to stages D and G)

Each one is checked under V5 first and keeps the floor tests green.

| # | Candidate | Stage |
|---|---|---|
| 1 | English-conversion tooling: `.kit/parser-keywords.json`, `.kit/parser-dutch-words.json`, `.kit/language-words.json`, `.kit/rename-map.json`, `check:language`, `check:invariance`, the per-part string tests; floor-first classification first (moved from stage D, D4) | H |
| 2 | Shadow mode (R-PRIN-13) | D |
| 3 | The lesson-evidence bot (`leerpunt-bewijs`) | D |
| 4 | `docs/reviews/`: **done** in #1520. Left: the dead references (see stage D; with ticket 25) | H |
| 5 | The app update channel (`docs/template-changelog.md`, `template-release.mjs`, `template-status.mjs`, check-docs rule 19): replace it, with an ADR that revises ADR 0094 and a proof that an app still updates. Not a document move | H |
| 6 | `docs/roadmap.md` and the archive: open items to issues (D12) | H |
| 7 | Specs of built features whose ACs live in tests; factory ADRs and specs out of what ships (R19) | G |
| 8 | The R-id ledger (R-DOC-07) | G |
| 9 | Duplicates across `framework.md`, `AGENTS.md`, `.claude/rules/` and `docs/dod.md` | G |
| 10 | Tests that pin wording instead of behavior. The files in `.kit/floor.json` stay (spec `floor-list` AC-6) | G |
| 11 | The separate decision PR for critical work in an app (R-WORK-05, ADR 0062), together with the `besluit-pr` value of the path table and the reviewer's spec-review mode | F |
| 12 | One GitHub route, decided in ADR 0120 (accepted): build PRs a, b, c for `pr:create`, `pr:reply` (in place of `pr:resolve`) and `issue:leerpunt`, ahead of stage F. Left for the rulebook PR: the text of R-SEC-09. `pr:cleanup` is in no spec yet; `pr:preflight` is agent-samenvoegen/AC-17 | B, then F |
| 13 | Role-gate rules that only fight the sandbox, each with a test that the protection holds and the owner's approval per rule | G, with P9 |
| 14 | Legacy process docs: `docs/operations/agent-doorloop.md` (about 60 KB; nine tests and the skills `opleveren` and `spec` pin its text), `docs/nieuwe-app.md` (about 1,160 lines) and `START-NIEUWE-APP.md`. Rewrite them around the routes and the starter, with proof that starting an app still works | TBD, after F |
| 15 | Old names left after D16 and D18: light/full/risk work, "werkstraat", Dutch skill names (`opleveren`, `nieuw-scherm`, …), `rails/` as a folder name; one rename PR in F, Dutch identifiers in code wait for H | F, H |
| 16 | `docs/english-conversion.md`, ADR 0116 and the specs `english-conversion-*`: frozen or withdrawn once D4 holds, so no agent still reads them as binding | H |
| 17 | `docs/roadmap-archief.md` and the closed roadmap items: out of the tree with D12 | H |
| 18 | ST-14 remnants (roadmap): duplicate blocks in `.github/workflows` (a composite action), superfluous `.gitkeep` files in protected folders | TBD, G |
| 19 | Skills and agents nobody uses (count from `meting` and the retros), and skill text longer than the budget in `check:budget` | G |
| 20 | The measurements in `docs/operations/token-baseline.md`: keep the last benchmark, the briefs and the conclusions, drop the separate runs (D49, ticket 71) | H, last |

## 10. Way of working: skills, roles, routes and external sources

Skills: D31–D43; the rest is recorded here so it is not lost. Source: `framework-refactor-review.md` §6
(frozen record; O9, O15, O18, O22, O23) and `starter-design.md` §2–§3. Each open row is worked out in stage F, measured
against §5, and decided by the owner.

**Routes** (decided in D16): lite, full and ultra. Open: the skill route per step and route below.

**Roles** (TBD). Today: consultant (main session, D18), `architect`, `developer`, `tester`, `reviewer`, `docs`.

- **Fold or keep:** the developer comparison (stage E) decides whether `developer` folds into the consultant; `architect`
  and `docs` follow.
- **Kept:** `reviewer` and `tester` stay separate (R-ROLE-05).
- **Missing role:** a read-only explorer; today the built-in Explore agent covers it (§7).

**Own way-of-working skills** (D31–D43): see `skills-plugin.md` §2–§6. Build skills (P13) move into the `kit` plugin unchanged and
are renamed in F. Modular foundation (D26): Pocock `codebase-design` stays input, not a skill.

**Skill route** (TBD; review §6.4 as the starting draft):

| Step | lite | full | ultra |
|---|---|---|---|
| Intake | short | yes | with challenge questions |
| Plan card (D42) | two lines and the route, no waiting | whole card, wait for a yes | whole card with what can go wrong, wait for a yes |
| Plan | in the PR | brief (D22) | spec |
| Build | consultant with a build skill | failing test first | tester first, then builder |
| Review | one fresh reviewer | reviewer with the Signals block | reviewer on the strongest model and a security scan; the owner lands it |
| Deliver and learn | `deliver`, `retro` | `deliver`, `retro` | `deliver`, `retro` |

**Learning from external repos** (TBD; O9, O22, O23):

- The rule: how we work is our own. Technical knowledge (stack, APIs, vendor integrations, security scanning) may come
  from vendor-published or validated plugins. Anthropic plugins are welcome as building blocks.
- Admission check (review §6.1): known publisher and licence; pinned; auto-update off; always-on context cost checked;
  MCP read-only; no SessionStart injection or telemetry; no trigger overlap with our own skills.
- Approved list v1 (review §6.2):
  - candidates: `typescript-lsp`, `context7`, `claude-security`, Trail of Bits auditors, `pr-review-toolkit`,
    `skill-creator`, vendor plugins per integration;
  - trial: `hookify`, `security-guidance`;
  - later: `plugin-dev`;
  - measured pilots: `graphify` (D20), Ponytail.
- How we keep learning: a periodic sweep of external repos and the plugin marketplace
  (`claude-code-plugins-sweep.md` is the first one), each idea rated by the lowest form that holds and adopted when
  trial tasks or real work show that it helps (D53). Frequency: once per kit release; the first is ticket 31. graphify runs once under D20 in ticket 30. In stage F each own skill gets a short
  "what we borrow and why" line with the credit, plus a few trial tasks (D53);
  Superpowers and Pocock get no separate pilot.
- The external plugins kept after the move are in D40; the rest of the approved list (Trail of Bits, `hookify`,
  `security-guidance`, `plugin-dev`, the Supabase RLS skill, `claude-md-management`) is still to decide.
- The owner enables the D40 plugins on claude.ai too, for cloud sessions.

## 11. Risks

| Risk | Mitigation |
|---|---|
| A cleanup removes a check that guarded the floor | Stage C before any removal; each removal PR states the floor test list before and after |
| Measuring never ends, or costs more than it saves | D21: at most two rounds, then the owner decides; floor work is never cut. The developer comparison starts as a cheap replay (ticket 28) |
| Round 1 cannot tell which lever helped | P16; per lever its own indicator (ticket 28); on lite a difference under about 20 % is noise. F1 is in the same round (D47): the small lite run before F1 separates the two on lite only, and coarsely |
| A cleanup thins out a security test, on the floor list or not | Ticket 40 before F2 is built and before stage G; the floor list sees names, not content, so ticket 48 shows the counts |
| The owner lands nearly everything and clicks through | Ticket 48: a PR that touches a guard shows by script what shrank, what it changes and how to undo it. A guard change is never bundled with other work; guideline: at most three such PRs a week |
| An app gets production data before backup, monitoring and a release route exist | Ticket 44 (P22) |
| The temporary self-merge exception lapses on 1 January (D25) and the owner lands all owner-path PRs | Prepare in bundles per stage part (a series of separate PRs, one topic each); plan-only PRs still land by the agent |
| The starter is used before stage F closes its floor gap | No real app before F1 and F2; until F2 is built the starter gets repairs only (ticket 41) |
| The measurement set is used before the cleanup and nothing is left to compare | The measurement set only after B–D and F1 (stage E, D47) |
| Merging the two guards loses a refusal, or the app gets the kit's room | P9: each profile runs every test of the guard it replaces before old code goes; the app profile is tested to refuse what the kit profile allows; the owner lands it |
| Settings changes break the pinned fixtures | B1 updates `test/rails/claude-sandbox-werkstraat.test.ts` in the same owner PR |
| The plan forks again into several documents | One living file; other documents carry a frozen header; terms live only in `docs/how-it-works.md` |
