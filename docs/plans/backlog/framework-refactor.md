# Framework refactor

**Status: closed on 30 December 2026.** The refactor is done; this file and its tickets stay as a record and get no new work.
What waits for a later moment stands in #1958, #1959, #1960 and #1975 (the next kit release, before a first real app) and in the issues that §3 and the tickets name; new work is an issue (D37).

Revised 18 December 2026 at `bbdf9218`; updated 19 December (work list in
`framework-refactor-tickets/`), 21 December (own skills plugin, D31–D41) and 22 December (plan card and clear instruction, D42–D43; review of the whole
template: §2, P16, P19, P20, P22, P23 and D44 decided after a council review, tickets 33–48) and 23 December (D47–D52, with no more
measurement rounds or token target: D52; tickets 64–73).
Decisions are in §3, terms in `docs/how-it-works.md`, measurements in `docs/operations/token-baseline.md`. Frozen records, for evidence only:

- `framework-refactor-review.md`: the 16 December review, owner decisions O1–O25, answers to R1–R25;
- `split-inventory.md`: the starter split, decisions S1–S4;
- `starter-design.md`: the starter as built, decisions 1–12;
- `claude-code-plugins-sweep.md`: the plugin survey;
- `external-sweep-2026-12-25.md`: the first sweep of external sources, five ideas with their reason (ticket 31);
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
   graphify and new ones), and adopt only what solves a problem we saw in real work (D52). How we work
   stays our own (O9). Goal 6 never outweighs goals 1 to 5.

Principles (O12, O14): nothing gets worse, measured on outcomes, not mechanisms. The current design is not the truth. Build
only what is needed, change surgically, write no prose an agent does not act on.

## 2. Where we stand

As of 22 December 2026 (`f0a9ec0a`; ticket 14 part C: 23 December): steps 1 to 3 of the order of work, stage C and stage D are done. Of the two stage B
levers that weighed most, the fixed load (ticket 11) is done and the consultant's context (ticket 14, part C)
was tried and rejected: earlier compaction gave fewer tokens, not lower cost. The other levers of stage B (tickets 38, 39
and 46) are on `main` since 23 December 2026. The small lite run of D47 showed no gain (n=1). F1, F2 and F3 are done since, except ticket 91, and the trial build (42) has run; G and H are done too, with
the retro of each job to steer by (D52).

| Fact | Evidence |
|---|---|
| Run 3 (reference): 46.3M tokens, 96.4 % cache reads; consultant (main session) 73.3 % with an average context of 251K | `docs/operations/token-baseline.md`, run 3 |
| Three starting values: lite 8.4M, full 45.1M, ultra 50.1M tokens; the consultant's average context is about 250K on full and ultra | same file, "The benchmark" |
| Fixed load at the first call of a cloud session: about 93K tokens by `Min ctx`. Composition measured on 22 December 2026: 99.2K by `/context`, 40 % MCP tools. After the plugins, servers and tools switched off that day (#1625, #1626): 79.4K (ticket 11) | same file, "Fixed load" |
| Three `ask` rules stopped run 3, about an hour on `new:resource`. They were removed on 18 December (#1498); `pnpm pr:merge`, `pr:resolve`, `format`, `test:db`, `ui:check`, `gate:slow`, `db:generate` and `check:snapshot` still ask, among others | `.claude/settings.json` `permissions.ask`; baseline run 3 |
| Two of the three CI runs in run 3 were red: the first by design (tests before the build), the second on five test defects and one build defect; the cloud has no `test:db` | `docs/operations/token-baseline.md` at `fcf6678ae`, run 3 |
| The floor list, the vision page and a blocking `check:budget` exist. The list names the security outcomes of the product and a keep list for cleanup candidate 10 (ticket 40) | `.kit/floor.json`, `docs/vision.md`, `scripts/kit/budget.mjs` |
| The small lite run of D47 is the first measured cloud run with 0 prompts. It set no check-in of its own, so the fix for cancelling one (#1663) is not proven there yet | `token-baseline.md`, defect 13; ticket 38 |
| Starter guard: 2,411 lines and a 1,575-line test, against a target of about 150 | `starter/hooks/guard.mjs`, `test/starter/guard.test.ts` |
| Starter proven in its own repository on 23 December 2026, database tests, e2e and security suite included; before that offline only | `split-inventory.md` §6 (ticket 41) |
| Bugs and security gaps found in the product by reading, apart from the refactor | tickets 33 to 35 |

## 3. Decisions

| ID | Decision | Status |
|---|---|---|
| D1 | Adopt the vision page (§8) and `.kit/floor.json`, which lists the tests that prove each floor outcome. On merge, R-PRIN-09/10 hold only for the floor and `check:budget` blocks, with an exemption for additions to the floor | **Accepted** 18 December 2026. The CI check compares the list of floor tests, not only their count (lesson #1521: a guard test vanished with its folder). Stage C; the owner lands it |
| D2 | The agent merges its own factory PRs | **Accepted, narrow** 18 December 2026 (P11). Most factory paths are owner paths and stay owner-landed; plan-only PRs land by the agent. The `ask` rule on the merge script would go only together with the new refusals in `pr-merge.mjs` (stage B, B1); it **stays** (owner, 2 January 2027, ticket 09) |
| D3 | Targets | **Accepted** 18 December 2026: §5, per task in the three-task measurement set (D21), with a cap of two measurement rounds. **Replaced** by D52: no token target any more; §5 says what we steer by |
| D4 | Pause the English conversion | Accepted. The tooling stays until stage H (owner, 20 December 2026), rather than being removed in stage D and rebuilt later; ticket 25 was paused until then and is done |
| D5 | A canary proves that apps did not get worse | Accepted; form in P5 |
| D6 | Clean up until the targets are met | Replaced by the stop rule in §5 and the cap in D21 (18 December 2026), and those by D52 |
| D7 | The consultant picks model and effort per task | Accepted and built as agent frontmatter (`b7907b4a`); no routing file |
| D8 | Agents apply tested skill changes below the floor | Assumed; P7 proposes owner approval instead |
| D9 | The retro lives in the PR description | Assumed; P7 |
| D10 | Model of the consultant | **Trial** from 18 December 2026: consultant on Sonnet, Opus for review, specs and ultra work, measured in the measurement set (D21). It becomes the default when quality holds. The owner decides after the last round. Timing: round 2 (P16), or a separate comparison when round 2 is not needed. **Lapsed** with the rounds (D52): the consultant stays on Opus; another model only when real work gives a reason |
| D11 | An app sharpens its own skills in an app layer | Accepted 18 December 2026 as D26 (extension files, `docs/app-skills/`, `.claude/skills/app-<name>/`) |
| D12 | Roadmap, plans and briefs move to GitHub Issues | Accepted; P10 and D37 keep this file until stage H |
| D13 | One toolset, two profiles (V13). Kit and app share routes, skills and one guard; the kit profile has more rights, the app profile fewer. The factory does not apply the product's build skills to its own scripts. A change to a tool that guards the work goes ultra and the owner lands it | Accepted; P6 drops the kind guard. Reworded 19 December 2026 from "the framework is not built with the framework" |
| D14 | Design track | Agreed 30 December 2026, as its own plan: [design-track](design-track.md) |
| D15 | Order: first the cheap levers and the floor (stages B–E); the starter is frozen until D1 lands; split, English and the learning machinery after stage E | **Accepted** 18 December 2026; the 1 January date is replaced by the round cap in D21 (owner decision, 18 December 2026). F2 starts earlier: P19. The measurement round (stage E) is gone: D52 |
| D16 | Routes are **lite / full / ultra** for app and factory work (confirms O18). They replace light/full/risk work and every other set. lite: small fix or text, no floor path, the consultant builds, one fresh reviewer. full: a new feature, skill, check or recipe, a spec or plan first, a failing test first, builder then reviewer. ultra: a floor path, challenge questions, a separate tester, review on the strongest model, the owner lands it. The rulebook, starter and glossary keep today's names until stage F renames them in one owner PR | **Accepted** 18 December 2026 |
| D17 | Part names: **template**, **starter**, **app**; inside the template: **product**, **agent setup**, **factory**. After the split the template is called the **kit**. "House", "ecosystem" and "building site" are no longer used | **Accepted** 18 December 2026 |
| D18 | Our own name for the main session is the **consultant**. "Main session" stays the Claude Code term in code, the role gate and the rulebook | **Accepted** 18 December 2026 |
| D19 | `docs/how-it-works.md` is the living concept page, in English. `docs/glossary.md` stays the Dutch-to-English bridge | **Accepted** 18 December 2026 |
| D20 | External tools may run once, outside the shipped tree. Conditions: pinned, release at least 7 days old (as `minimumReleaseAge`), no hooks, no telemetry, nothing written to `package.json`, `.claude/` or the tree, a report as the only output. Such a run is neither a dependency (R-SEC-06) nor a cage case (R-TOOL-03). `dependency-cruiser` is not external: it is already a dependency. Codex has no role gate, so it only reads. Auto mode does not override deny rules, the role gate, the sandbox or owner paths, and earns no credit for the zero-prompt target | **Accepted** 18 December 2026; in force once Owner PR 0 (§4, order of work step 1) lands: the rulebook records it as R-EXC-08 (ADR 0121), and R-SEC-06 and R-TOOL-03 name it |
| D21 | Measurement set: three fixed tasks, lite, full and ultra (the customers brief). Each has its own starting measurement (at least two runs, run 2 excluded because it continued run 1) and a pass rule per target set before the first run. Target: at most 60 % of its own starting value. One full run in an assembled starter belongs to the stop condition. After F and G, lite and full run again. **Cap: two rounds.** After round two the owner decides | **Accepted** 18 December 2026; the lite and full briefs are written in `token-baseline.md` first. **Replaced** by D52: no rounds, targets or rerun. The briefs and the starting values stay as a benchmark (D49) |
| D22 | A spec only for ultra work. Full work gets a brief of at most 20 lines in the PR; behaviour lives in tests. Specs of built features leave the shipped tree (candidate 7) | **Accepted** 18 December 2026; applies from stage F |
| D23 | One guard engine with two profiles stays the goal (P9; its form: D54), but the hard core only: secrets, push to `main`, hook skipping, writes outside the worktree, unparsable commands. Every other refusal is judged on proven catches from the measurement logs, each with a corpus test that the protection holds | **Accepted** 18 December 2026, replaces the "lose nothing" wording of P9 |
| D24 | For now the owner is the only user. The app profile of the guard and the starter keep a lower ambition until a second user exists; the floor stays whole | **Accepted** 18 December 2026 |
| D25 | `TIJDELIJK_TOT = '2027-01-01'` (`scripts/kit/pr-merge.mjs`, R-REPO-01) is not extended. From 1 January the owner lands every PR on an owner path, so factory work is prepared in bundles and landed per stage part | **Accepted** 18 December 2026; done with ticket 36: the exception is gone from the script and the rules |
| D26 | Modular foundation. Protected: `src/core`, `docs/template` and the floor files. One manifest `.kit/owned.json` (path to hash), emitted by `starter-assemble.mjs` `plan()`, replaces the hard-coded `ZONES` in `scripts/kit/check-core.mjs:19-22`; the verifier runs from the kit tag, as `check-core` fetches template `main` today, so an app-local copy proves nothing. `.kit/**` is an owner path. Skills, agents and `CLAUDE.kit.md` are the kit base; an app extends them with `CLAUDE.app.md`, `docs/app-skills/<skill>.md` and `.claude/skills/app-<name>/`, which may add or narrow steps and never lift a rule. `pnpm kit:update <tag>` overwrites only kit-owned files, opens a PR, refuses on a locally edited kit file or a path collision and never touches app files. Proof: a fixture test where an app edit of a protected file fails, and an update that changes zero app files. Starter-born apps share no git history with the kit, so for them the merge route does not work and `kit:update` is the route | **Accepted** 18 December 2026; replaces the open design in `starter-design.md` §7; built in stage F, before the first real app; the verifier's source is revised by D46 |
| D27 | When an app needs something the foundation cannot do (a missing extension point), the agent stops, uses no patch on core, and files a lesson in the kit. When a kit update meets an app edit of a kit-owned file, the update blocks; only the owner may force it (`--take-kit`), and forcing files a lesson automatically ("why did the app want this?") | **Accepted** 18 December 2026 |
| D28 | Friction record. The role gate stores a fixed rule id (a closed list, no free text) with every refusal. `scripts/kit/frictie.mjs` (or a `--pr-tabel` option of `meting.mjs`) prints at most 15 lines: refusals per rule and role, retries after a refusal (labelled "candidate"), the same refusal three times (the stop rule of `opleveren`). The numbers go into the `## Retro` heading of the PR, because the event log is local and a cloud container loses it | **Accepted** 18 December 2026; the rule-id change touches a floor file, so it is a small owner PR with a test |
| D29 | Circumvention signals. `reviewpakket.mjs` gets a `Signals` block: growth of `eslint-suppressions.json`, changes to `.kit/*.json` baselines, added `.skip`/`.only`/`.todo`, removed `expect`, deleted tests, edits to workflow, lint, vitest, tsconfig and gates files, a refused command followed by a similar one. The reviewer answers each non-zero line with `Omzeiling: geen` or `signal file:line`. A real circumvention blocks the PR until the owner approves it in the PR. The block does not replace the review (R-WORK-17, R-ROLE-05); the manual evasion list in `docs/operations/review-checklists.md` goes only after the signals exist | **Accepted** 18 December 2026 |
| D30 | Apps send lessons to the kit. The app agent files a `leerpunt` issue in the kit repo through REST. A body linter in `issue:leerpunt` refuses app names, foreign URLs, emails, secrets, paths and stack traces and names the rule without echoing the match. New fields: where it got stuck, which check was bypassed, rounds, tokens (pre-filled from `pnpm meting --json`). Dedupe: refuse on a matching open lesson and comment instead. Fallback when the token cannot write to the kit: a `## Lesson (to file)` block in the app PR body. Open: verify that an app session can write to the kit repo before building. A report over app-owned layers ("two apps wrote the same extension") is built only after two real apps exist | **Accepted** 18 December 2026 |
| D31 | Own skills plugin. One plugin family in `plugins/` (`core`: generic process skills, extractable to other repos later; `kit`: template layer, build skills and agents; `factory`: eval harness, skill-sharpen, upstream sync, proposal triage) replaces the process skills of superpowers, mattpocock-skills, supermatt and agentic-council. The source is in plugin form; `scripts/kit/skills-compose.mjs` (plain code) generates `.claude/skills/` and `.claude/agents/`, and a CI check proves they match, so every session, cloud included, runs the skills of its own branch. The marketplace delivers only once `core` moves to another repo. Design: `skills-plugin.md` | **Accepted** 21 December 2026 (owner interview); built in stage F |
| D32 | O9 holds for the plugin: process skills are our own, forked from the source text with credit and licence and merged; technical knowledge stays an external dependency. The bar for an own skill is the original it replaces, measured in the eval harness (held-out split, several runs, cost cap), not "better than no skill" | **Accepted** 21 December 2026; sharpens the eval line of §10; revised by D53 |
| D33 | Upstream. Each forked skill pins its source commit in `plugins/sources.json`. A weekly GitHub Actions cron diffs the sources without a model and opens an `upstream` issue on a change. Judging and adopting stay batched once per measurement round (19 December decision) | **Accepted** 21 December 2026; revised by D53 |
| D34 | The agent merges its own changes to non-floor skills and agents when the eval shows a gain and a `reviewer` pass approves; a change that makes the next measurement round worse is reverted. Floor skills and agents (`security-review`, `deliver`, `migratie`, `nieuw-route`, `nieuwe-koppeling`, `spec`, `dependency-vetting`, `reviewer`, `tester`), the compose script and its linter, and the eval sets and decision rule stay with the owner. `.claude/gates.json` changes in an owner PR | **Accepted** 21 December 2026; replaces P7's "the owner approves each skill change" for non-floor skills. Safe form: ticket 88, ADR 0129, narrower than this row: nine skills, not `intake` and not the agents (owner, 24 December 2026); revised by D53 |
| D35 | Apps never edit a core skill. An app writes its improvement as an extension (`docs/app-skills/<skill>.md`, fixed form, composed into one skill by the script) and files a proposal with its eval result through the D30 route. Accepted: into core, `kit:update` removes the extension. Rejected: the extension stays in that app and the closed issue stops a resend. On a floor step an extension may only add | **Accepted** 21 December 2026; refines D26; revised by D53 |
| D36 | The plugin holds skills and agents. Guard hooks and settings stay in `.claude/` (plugin hooks run outside the sandbox and a plugin is one switch to disable; D23). Hooks that refuse nothing may live in a plugin | **Accepted** 21 December 2026 |
| D37 | New work (tickets, lessons, skill proposals, upstream reports) is filed as GitHub issues from now on; this plan stays in the repo until stage H (P10) | **Accepted** 21 December 2026; brings part of D12 forward |
| D38 | One-off audits (claude-security scan and attack surface, supermatt `improve-architecture`, `improve-tests`, `improve-file-structure`, `claude-automation-recommender`, backend-design `audit`) run once after stage G under D20, as a final check | **Accepted** 21 December 2026; since D55 only the security scan is part of the refactor (done 30 December 2026), the rest waits in #1941 |
| D39 | New own skills: `context` (fresh session, subagent reads, hand-over packet), `preflight` (run the CI checks for the touched paths before a push), a proof block in `deliver` that lists what was not checked, the eval harness, and `council` (parked draft; default-on in ultra only after a measurement). Mutation testing: not now. Since 25 December 2026 whoever builds code breaks it once by hand, as a fixed step in `tdd`; a tool for it stays out | **Accepted** 21 December 2026; revised by D53 and on 25 December 2026 |
| D40 | External plugins after the move: `typescript-lsp`, `context7` (local only), `claude-security` (never forked; its always-on hooks go through the admission check) and, in the factory, `skill-creator`. Source plugins are switched off once their skills are replaced; the fixed load is measured before and after | **Accepted** 21 December 2026; changed 22 December 2026 (owner, ticket 11): the source plugins except `agentic-council` go off now, before their replacement; revised by D53; changed 24 December 2026 (owner, ticket 90): `agentic-council`, `skill-creator` and `typescript-lsp` off, `claude-security` and `context7` stay |
| D41 | The template is MIT licensed. `plugins/THIRD-PARTY-NOTICES.md` carries the MIT texts and Apache-2.0 notices of the sources | **Accepted** 21 December 2026 (owner delegated the choice); the `LICENSE` file lands in its own PR. Owner, 25 December 2026: it covers the template, not an app; `app:init` removes it |
| D42 | Every intake ends with a **plan card** in the conversation, in the user's language, before the spec and the build. At most five short lines without jargon: what, why it matters, what you will see, what we leave out, what to watch; plus one line with the route and its reason. If the agent does not know why it matters, it asks. lite: two lines (what and why) plus the route, and the agent goes on without waiting. full and ultra: the agent waits for a yes; on ultra the "what to watch" line names what can go wrong. After the yes it works on and returns only when the plan changes or a stop rule applies (R-WORK-20). No Claude Code plan mode: it is read-only, so no spec can be written in it, it does not make a plan understandable, and it stalls an unattended session. **Route:** provisional at the start of the intake (it sets how many questions), final on the card. One rule for changing it: the work sets the minimum route (P14); the user may always go higher, never below the minimum. If the build touches more than expected, the route goes up, never down, and a new full or ultra route gets a new card and a new yes. Someone who wants it lighter makes the plan smaller | **Accepted** 22 December 2026 (owner); built in stage F with the `intake` skill, for every route. Until then `docs/framework.md` §8 applies; the PR that builds it changes R-WORK-21 and its copy in `AGENTS.md` (the card is an exception to "no confirmation for allowed work") and R-WORK-02 (the user may raise the route). **Unattended run** (owner, 23 December 2026): a complete assignment that is given to run without the owner (such as the fixed briefs of D21) is itself the yes. When the route goes up, the run puts the new card in the PR and goes on along the heavier route; when the work falls outside the assignment, it stops. Ultra work still reaches `main` only when the owner lands it |
| D43 | `intake` covers two owner requests; no extra skills, to limit the fixed load. **Clear instruction:** it rewrites a vague idea into goal, context, scope, constraints and done criteria. It asks for every missing decision and names other assumptions. On request it returns only the instruction, also for use elsewhere; then no plan card, as nothing is built. **Own words:** the plan card (D42) restates the request in the agent's own words, never as a copy, on every route before any code | **Accepted** 22 December 2026 (owner asked for both; one skill is the agent's choice); built in stage F |
| D44 | The plan does not go backwards. Nothing in it is dropped, narrowed or closed to save work; work may move or get sharper, and dropping a part takes an explicit owner decision | **Accepted** 22 December 2026 (owner) |
| D45 | ST-17 is done in F2, before the first real app: the account code (login, invitation, own account, account management) moves into core as one module that the app registers. Fixes then reach every app through an update; an app changes theme, texts, menu and paths, not the screens. Design: `app-updates.md` §5 | **Accepted** 22 December 2026 (owner choice); built in tickets 52 to 54 |
| D46 | The starter has a repository of its own, `BramLambertJansen/app-starter`, as its production version. Every release of the kit is assembled into it through a PR that the owner lands and tags; apps start from it and fetch updates and the check from it, never from the kit. Nobody edits it by hand. This revises one part of D26: the verifier runs from the starter tag, not from the kit tag. The owner's condition: if it becomes too much work or upkeep, the repository goes. Design: `app-updates.md` §13 | **Accepted** 22 December 2026 (owner choice); built in ticket 63 |
| D47 | Order: one small lite run now as a first impression, then F1, then the full measurement round (round 1) once, after F1 and before stage G. The small run belongs to no round and decides no target. The refactor goes on after round 1, also when every target is met. Why: the full round costs an estimated $52 to $82 (six runs; token tables of `token-baseline.md` times list prices), and F1 changes the routes it measures, so measuring first would mean paying twice. The price: round 1 measures the levers and F1 together; the small run is the only number between them (n=1, a coarse signal) | **Accepted** 23 December 2026 (owner); revises the order of D15 and P19. The full round lapsed with D52, the same day |
| D48 | The work sets the route, the path sets who lands it. A small text change in a protected file (an ADR, the PR template) that alters no rule, decision, right or instruction takes the route of the work, as today, and the owner still lands it. A change to what guards the work itself stays ultra, also when it is only text (D13), and so does all risk work (R-WORK-04) | **Accepted** 23 December 2026 (owner); revises P14, which put all critical work on ultra |
| D49 | At the end of the refactor the measurements are cleaned up. What stays: the last benchmark per kind of task (price in dollars, tokens, calls, quality), the fixed briefs, the measuring scripts, the side-by-side review (D51), and in one or two sentences with the decision each conclusion that explains a choice. What goes: the separate runs, interim results and trials, and with them the pass rules of the rounds; git history keeps them. It no longer waits for a last measurement (D52): the benchmark is the starting runs, and for lite also the run of 23 December 2026 | **Accepted** 23 December 2026 (owner) |
| D50 | Learn only from what repeats or is serious. A one-off stays as one line in its PR; a lesson issue comes at the second occurrence, or at once in the few cases that ADR 0127 point 2 lists. Each app keeps its own problems and sends those of the template itself | **Accepted** 23 December 2026 (owner: the stricter filter, apps send); the details of ADR 0127 on its landing; built in tickets 59, 61 and 69; failed commands are not counted: ticket 72 stopped at its first look. Where ADR 0127 still counts them (point 7) or waits for ticket 72, read that ticket |
| D51 | Quality comes before cost, also in the measurements. The work has to get better, and cheaper only at the same or a better quality; it never goes down. A task of the measurement set fails when its result is worse than that of the starting run, however few tokens it took: a blind side-by-side review decides (`token-baseline.md`, "Side-by-side review"). The framework is meant for apps of every size, so a choice is judged for small and large apps alike. The principle stands in `docs/vision.md`, R-PRIN-10 and §1 | **Accepted** 23 December 2026 (owner); sharpens D21. The owner accepts the method by landing it. With D52 the pass rule and its review have no round to work in; the principle stays, guarded by tests and reviews |
| D52 | No measurement rounds and no token target any more. We sharpen as we go: finish building; every job ends with a short retro, and a problem that comes back changes a skill or removes something; efficiency work comes at the end, on what real work showed to be expensive or slow (ticket 28). Code tests and reviews stay as they are. Why: a round costs $52 to $82, a few runs on fixed tasks can differ by chance, and real work teaches more. The price: a slow decline is noticed later; the retros catch part of it. What follows from it: tickets 28 (as a round) and 70 lapse, and so do the comparisons that needed fixed runs: Sonnet as consultant (D10), a smaller helper model (ticket 14), the developer comparison and the Ponytail pilot; one comes back only when ticket 28 finds a reason in real work, as an owner decision; the canary becomes one trial build without numbers (42), so nothing compares the cost of app work before and after; the roadmap puts the refactor first until F, G and H are done. The vision page follows with D53: V7, whose new text the owner chose the same day, and V12. Where an ADR or a spec still says "after measurement round 1", read ticket 28 | **Accepted** 23 December 2026 (owner: "Stop meetronden voor te stellen als we nog niet klaar zijn met de refactor", then yes to dropping the rounds and the target); replaces D3, D21 and the round in D47, P1, P16 and P20. The owner accepts the consequences by landing |
| D53 | A new skill or agent text gets three to five trial tasks to see that it does what it should; no comparison with the original it replaces, and no eval harness. After that the retro of real work sharpens it. This revises, wherever they ask for an eval, a measured gain or a measurement round: **D31** (no eval harness in `factory`), **D32** (the bar is: needed, and its trial tasks pass), **D33** (changes in a source are judged once per kit release), **D34** (the agent lands a non-floor skill change when its trial tasks pass and a `reviewer` approves; a change whose effect does not show in the retros is undone), **D35** (an app proposal says what it changed in practice), **D39** (no eval harness; `council` by default on ultra is looked at again after five uses in real work) and **D40** (`skill-creator` only if ticket 87 uses it). The trial tasks stay with the owner, like the eval sets before. Also decided by the agent, for the owner to accept by landing: `preflight` is a command and not a skill (P15), the skill `context` is called `handoff`, and the plugin form comes last instead of first. Design and expected price: `skills-plugin.md` §6 and §8 | **Accepted** 23 December 2026 (owner: "aanscherpen as we go"); built in tickets 74 to 91 |
| D54 | One shared core instead of one guard: the reader and the hard-core rules (D23) exist once, and the role gate and the guard of an app both use them. Each keeps its own file and its own rules, because a large part belongs to one side only: kit roles and gate paths, or the allow-list of an app. In five pieces, and the work can stop after each: ticket 94 | **Accepted** 27 December 2026 (owner); sharpens the form of P9 and D13, their conditions stay. Closed on 29 December 2026 after pieces 1, 2 and 4a: one list of commands and one reader; the owner let the rest lapse |
| D55 | What the refactor still needs, and what not. Needed: tickets 25, 28, 36, 71 and 94, one security scan of the whole codebase after 25, and closing this plan with its leftovers as issues (all done since; the scan ran on 30 December 2026 at `4f604188`: the whole search but the last follow-ups, and a check of the most important reports, as the owner chose; the outcome and the unchecked rest are with the owner). Lapsed: the separate decision PR for critical work in an app (candidate 11), a script that cleans up after a merge (`pr:cleanup`, candidate 12) and a script that files plan pieces as issues (D37). Kept as they are: the R-id ledger and the rules that stand in two places (candidates 8 and 9). To an issue: the other checks of D38 (#1941) and counting unused skills (#1942). Tickets 44 and 91 wait for their moment (09 too, until 2 January 2027) and do not hold up the end. The leftovers stand in #1958 (before an app holds real personal data), #1959 (proofs that need the first real app or a local session) and #1960 (parts of the kit that wait for a first need) | **Accepted** 29 December 2026 (owner) |

Still in force unless a row above or an accepted proposal changes them: O1–O25 (review §1), S1–S4 (split-inventory
§5), starter decisions 1–12 (starter-design §6).

**Decided 18 December 2026.** Accepted as written: P1, P2, P3 (list check, see D1), P5, P7 (the owner approves each skill
change; the measured gain and the eval tools lapsed with D53), P10, P12, P13, P14, P15. P11 is accepted narrowly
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
- (Lapsed with D52) Developer comparison: fold only when tokens per accepted task drop by at least 20 % and first-time-green, `reviewer`
  findings and correction rounds are no worse (margin one per task); then the owner decides separately.
- (Lapsed with D52) Ponytail pilot: adopt a mode for factory work only when tokens or diff lines drop by at least 20 % and checks,
  findings and R-CODE/R-LAYER rules are no worse; bypassing the golden path fails the mode.
- Goal 6 (learn from others) added; one external sweep per kit release (§10; first per measurement round, D53).
- D13 and V13 reworded to "one toolset, two profiles".
- The conversion lessons stayed open until stage H (ticket 25); the owner decides on them there. Lessons outside the plan get ticket 29.

**Proposals**, with the reason for each:

| ID | Proposal | Why |
|---|---|---|
| P1 | D3 targets and the stop rule in §5 | Without numbers, D6 never ends. Replaced by D52 |
| P2 | Starter decision 11: an unknown command is refused with a reason, never asked | A non-developer cannot judge an `ask`, so it works as an allow; it also breaks goal 5 |
| P3 | Close the starter floor gap with a check in `pr-merge` and CI, derived from `.kit/floor.json`: no floor test deleted and the floor test list does not shrink | Today an agent can weaken `test/security/` or `src/core/` and merge its own PR. Adding those paths to CODEOWNERS would make every feature owner-landed, because `new:resource` and every migration touch them |
| P4 | Reopen decision 10: the agent's GitHub token has no Administration or Workflows permission | Closes residual risks (b) and (c) of decision 10. Not verified that a cloud session can use such a token |
| P5 | Canary = the baseline brief, run in an app made by `scripts/kit/starter-assemble.mjs` in a clean directory | One artifact instead of five names (canary, mini-app, example app, R11, ST-09). `docs/nieuwe-app.md:570` forbids an example app in the template. Since D52 it is a trial build without numbers (ticket 42) |
| P6 | Do not build the kind guard, `check:mode` or `.kit/routing.json` (none exists). Rewrite C11 of the 15 December proposal as V8 in §8 | Existing parts already do the job: the starter manifest draws the product/factory boundary; model and effort live in agent frontmatter |
| P7 | The learning loop is the core of the system. Every run records cost (tokens) and quality (first-time-right, CI rounds, review findings, prompts, owner questions) and ends with a `Retro` heading in the PR (the four O10 questions, written in `opleveren` step 8). The consultant groups repeats and turns them into changes in the lowest form (remove, check, skill, agent text). The next run is the test: a change that does not improve cost or quality is reverted. A skill change goes to the owner with its measured gain | The goal is agents that keep getting cheaper and better. Heavy guards (held-out sets, verifier sessions, lockfiles) wait until there are apps and more runs to learn from. Since D52 the retros of the next real PRs show whether a change helped, not a measured run |
| P8 | The reviewer stays on Opus, high effort | 4.4 % of run 3 tokens; quality of review guards the floor |
| P9 | One guard engine (its form: D54), two rule sets, without losing any protection. The kit and every app keep a guard (owner, 18 December 2026). In stage G the role gate and the starter guard become one shared engine (shell parser, the rules that hold everywhere: secrets, hook skipping, push to `main`, writes outside the worktree, unparsable commands) with two profiles. **Kit profile**: more room, factory paths and floor files may change on the ultra route after the challenge questions. **App profile**: stricter, core locked, no factory files, floor paths only through the owner. Condition: every refusal of both guards stays in its profile. Proof: every existing role-gate and guard test (`test/hooks/`, `test/starter/guard.test.ts`) runs green against its profile before the old code goes; a test shows the app profile refuses what the kit profile allows; the owner lands the merge PR | Owner: one guard encouraged "as long as we lose nothing"; guards in kit and app, the kit may do more and an app less. One engine avoids double maintenance and rules that drift apart |
| P10 | This plan file stays in the repo until stage H (D37; first written as stage E), then moves to issues (D12). Done 30 December 2026: the open work is in issues, the file stays as a record | Cloud agents read repo files at no cost; `gh` GraphQL is refused there |
| P11 | Merging is all or nothing. Remove the `ask` rule on `pnpm pr:merge`. The script itself refuses a PR that touches an owner path or a floor file, deletes a test, or changes settings, hooks or workflows; such a PR the owner lands. Every other green, reviewed PR the agent merges without a prompt. This is also the form of D2 | A merge that still asks the owner protects nothing extra and blocks hands-off runs. Replaced for the `ask` rule on 2 January 2027: the owner keeps it. Reason given with the question: the script does not see changed behavior on route full, which the owner lands |
| P12 | "Workflow" is used only for a CI workflow file and the Claude Code Workflow tool. The agent process is called "the routes", the whole "the way of working". Changes the frozen glossary row `werkstraat → workflow` | "Workflow" means three different things today |
| P13 | The skills that build one kind of thing (`migratie`, `nieuw-route`, `nieuw-scherm`, `nieuwe-koppeling`, `nieuw-component`) are "build skills". "Recipes" stays the command card `docs/operations/recepten.md` (`feiten.mjs recepten`) | "Recipe" means both today |
| P14 | The ultra route covers at least today's risk work (R-WORK-04) and critical work (R-WORK-05; revised by D48: only where the work itself asks for it); lite covers at most today's light limit (R-WORK-03) | Renaming must not lower the rigor of any path |
| P15 | What a script can do, a script does. A step with a fixed input and a checkable answer moves from agent prose to a script that returns only the conclusion (pass or fail, file, line). Each such script has a test. The model keeps intake, specs, building, review judgment and reading the retro. First candidate: `pr:preflight`, which checks every changed file against the path table and prints one line per owner path | A script costs no tokens per run and gives every agent the same answer. #1499 changed an owner path (`docs/operations/token-baseline.md`) unnoticed, which a preflight would have shown; a fixed script output also tells an agent what to do next without reading prose |

**Decided 22 December 2026** (owner, after the review of the template and a council review of this plan). Smaller owner
choices are in tickets 35 to 38, 44 and 45.

| ID | Decision | Why |
|---|---|---|
| P16 | Round 1 keeps the consultant on Opus; the Sonnet trial of D10 moves to round 2 as its only planned change | With every lever and the model changed at once, at two runs per task, nobody can say what helped, so P7 cannot revert what did not. Lapsed with the rounds (D52) |
| P19 | Split stage F into F1 (routes, intake, retro), F2 (starter, foundation, updates, app lessons) and F3 (skills), as in §4. F2 starts now, next to the token work; F1 waits for round 1 (revised: there is no round any more, D52). The first real app waits for F1, F2 and the trial build (42, D52), not for F3; F3, G and H do not wait for an app. All of D26 to D43 stays | Stage F is one long stage, and the foundation for the first app would wait for the measurements and the skills plugin |
| P20 | The canary is always run, not only "if budget is left" (stage E), because the stop rule of §5 needs it; its first run comes right after ticket 41 and is the starting value for app work; a second run, after F1 and F2 and before the first real app, may not be dearer than that beyond a wide margin set beforehand (n=1 is an alarm, not proof). Replaced by D52: one trial build in the finished starter before the first real app, without a comparison (ticket 42) | The vision refuses a change that makes app work dearer, and nothing measures app work today |
| P22 | A gate "before the first production data" (ticket 44), separate from "before the first real app" | Backup, monitoring, release and incidents each have a roadmap item, but nothing in the order joins them |
| P23 | D34 stays the goal. Until stage F has built a safe form for it, the owner also lands non-floor skills and agents | The landing script refuses every change under `.claude/`, and that refusal is part of the floor work. Loosening it for D34 needs its own design and test: ticket 88, spec `land-own-skills` |

No hard-core protection is lost by this plan (D23). The role gate (`rails/hooks/lib/rolhek.mjs`, `rails/hooks/lib/shell.mjs`) and the
starter guard stay as the two profiles; P9 gives them one shared core (D54, ticket 94), and each keeps passing every test it
has today. A single rule goes only when it
blocks legitimate work without protecting anything, with a test that the protection holds, and with the owner's
approval per rule.

## 4. Stages

Every PR is one revert away and keeps the floor tests green. Stage letters follow the execution order; stage E
(the measurement rounds) is gone (D52).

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
7. **Stage F** (F1, with F2 and F3 next to it):
   - the routes;
   - the retro loop;
   - the modular foundation (D26, D27);
   - the app lesson route (D30, on top of `issue:leerpunt`).
8. **Stage G**, then **stage H**. F3 (skills) comes before G, as before; neither waits for a real app (P19).
   H ends with efficiency from real work (28, D52), the cleanup of the measurements (71, D49) and, as the very last, one security scan of the whole codebase (D55). All done by 30 December 2026.

Added on 22 December 2026, apart from these steps: tickets 33 to 35 (bugs and security gaps in the product) do not wait for
any stage. Ticket 36 had a date, 1 January, and is done. Ticket 43 comes before stage G, ticket 44 before an app holds production data.
Two tracks run side by side. Guideline, not a rule: the app track goes first when both need the owner.

- **App:** 40, 41, 49 to 53, 54, 56, 57, 60, 62 and 63 are done, 55 except a setting of the owner in the starter, 58 and 59 except the pieces that wait for a first need, and 61 except a try from a local session. F2 is done, and the trial build in the starter (42) ran on 29 December 2026.
- **Tokens:** 11, 14 part C (rejected), 38, 39 and 46, all settled except the check-in proof of 38 (#1959); the small lite run, F1, F3 (except 91, #1960), the sweep (31), G, 25, 28, 71 and the security scan (D55) are done.

The first real app needed F1, F2 and the trial build (42), all done; it now waits for the next kit release (#1975). The `ask` on landing (ticket 09) stays (owner, 2 January 2027).

The work list is `docs/plans/backlog/framework-refactor-tickets/`: one file per ticket with its blocking tickets, in
this order. The plan is closed, so there is no next ticket to pick up.

The owner lands every owner-path PR (D25). The temporary exception that let the main session land most of them from
17 December 2026 is gone with ticket 36, and so are, since 23 December 2026, the nine allow rules that came with it.

**A. Done.** Agent models and effort (`b7907b4a`); `pnpm meting:tokens` (`679e0fc6`); report-only `check:budget`
(`2fab74af`); baseline runs 1–3, run 3 the reference; starter v1 assembled and proven offline for lint, typecheck and
unit tests; the `ask` rules for `new:resource`, `pr:log` and `pr:snapshot` removed (#1498, `02b9b322`).

**B. Unattended and cheap** (no date; the cap in D21 applies; the agent prepares each part, the owner lands it per part):

1. Settings (owner path). **Done:** 1a (see A) and 1b (#1501).
   The role gate already releases `pr:log` and `pr:snapshot` in their exact form from the consultant at the repo root
   (`rails/hooks/lib/rolhek.mjs:335`) and refuses `new:resource` only for subagents (`:1959`). **Done:** the
   role gate releases the kit scripts from a worktree under the same anchor check (#1618), and
   `scripts/kit/pr-merge.mjs` refuses floor files, deleted tests and changes to settings, hooks or workflows (#1527). The `ask` on
   `pnpm pr:merge` stays (owner, 2 January 2027, ticket 09), and so do the `ask` rules on hooks, settings, `.github/` and the gate files. The `deny` on
   `check-runs` covers only the write forms of `gh api` (owner decision 2026-12-18); the role gate
   refuses every mutating call, also in a flag cluster. Update the pinned fixture of
   `test/rails/claude-sandbox-werkstraat.test.ts` again for each change.
2. Fixed load: take one `/context` dump in a cloud session and add it to `docs/operations/token-baseline.md`. Then switch off
   unused MCP servers, connectors and plugins, and give subagents narrow `tools`. Re-measure `Min ctx`.
3. Small consultant context: scripts return the conclusion (B6, if P15 is accepted: `pr:log` only cause and line), so
   the consultant fixes CI itself without a handover; until then a subagent may read a long log and return the cause; cap test and log output; no earlier compaction (ticket 14, part C). A subagent only for isolation (`reviewer`, `tester`), parallel work or
   a large read whose conclusion is enough. A CI fix is tightly coupled to what was just built: a fresh subagent has to
   rebuild that context. Its own load is smaller than the consultant's (§5).
4. The tester fails before CI: see 7.
5. A split per model in `pnpm meting:tokens` with the cost at list price next to the tokens (step 1d: dropped by the owner on
   2026-12-18, back by owner decision of 2026-12-23, because raw tokens mislead); add `pnpm meting --branch` to the baseline
   protocol so prompts and CI rounds come from the events (defect 8).
6. If P15 is accepted, scripts instead of model steps, in this order. New: `pr:preflight` (on `main`, ticket 12), every changed file against the
   path table, one line per owner path; it reuses `beschermdPad` in `scripts/kit/merge-door.mjs` (shared by
   `pr-merge.mjs` and `feiten.mjs pad`), or `feiten.mjs pad` takes several paths (today it silently handles only the
   first). Changed: `pr:verify --watch` prints only changes and the final result (`scripts/kit/pr-verify.mjs` prints the
   whole check block every 10 s round; one session showed about 40 near-identical blocks, not measured); `pr:log` returns
   only cause and line. Mechanical review checks (changed or deleted tests flagged, tests before code) extend
   `reviewpakket.mjs`, which already reports a missing spec.
   `pr:cleanup` lapsed (D55). Step 1c (independent of P15) is decided: ADR 0120
   is accepted, the spec `github-route` is approved and the measurement is done (#1513, `docs/operations/github-rest-meting.md`,
   revised in #1519). **Done:** the cloud column is measured, and `pr:create`,
   `pr:reply` in place of `pr:resolve` and `issue:leerpunt` are built (tickets 15 to 17). `pr:ready` does not exist; `pr:preflight` is agent-samenvoegen/AC-17. Rule: a script prints a conclusion, not a log.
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
guards that stay (#1347 and #1171 go first, before stage G: ticket 43). The dead references to `docs/reviews/` are gone, except
the one in `scripts/kit/check-language.mjs`, which stays (ticket 25); frozen history stays. The open
lessons from the conversion, all under the tracking issue #1383 (nine left since 26 December 2026), were triaged by the owner in stage
H: #1383, #1230 and #1349 stay open, the others are closed.

**E. Proof** is gone (D52): no measurement rounds, no developer comparison and no Ponytail pilot. `developer` stays the builder on full;
`/ponytail-audit` on one folder may still help rank §9 before G. What takes its place: the retro of each job (ticket 69), and efficiency from real
work at the end (ticket 28).

- **F. Way of working.** Rename routes and roles (D16, D18) in the rulebook, starter and glossary. Intake becomes step 0 of
  the `spec` skill (a spec only for ultra work, D22) and ends with the plan card (D42, D43). Work out there how the minimum route is
  read from the expected paths (`feiten.mjs pad`) and the risk list of R-WORK-04, when in doubt the higher route, and
  checked again on the real diff. The intake council (§7) is part of
  F3 (ticket 82). Add the retro and the learning loop (P7). Close the starter floor gap (P3). Build the modular
  foundation in this order (D26 to D28, D30): the layer list in `.kit/starter.json` and the `CLAUDE.app.md` import;
  `.kit/owned.json` and its check; the fixture proof test; the verifier fetched from the starter tag (D46); `pnpm kit:update`; then
  `issue:leerpunt` with the body linter and the lesson route from an app (first verify that an app session can write to
  the kit repo), and cut step 8 of `opleveren` from 66 to about 20 lines. The cut of step 8 waits
  only for the numbers of ticket 64 and for `issue:leerpunt`. Finish all of this before the first real app, except the report over extensions (D30). Work out the roles, skill route and the
  external-source rule of §10 here, and build the own skills plugin in the order of `skills-plugin.md` §8 (D31–D43),
  in tickets 74 to 91 (D53).

  Split (P19). F1: routes, intake, plan card, retro. F2: everything else the first real app needs, `kit:update` and the lesson
  route included. F3: the skills and agents, tickets 74 to 91.

  **F1** is tickets 64 to 69; 70 lapsed (D52). The owner has
  fixed what F1 holds (D16, D18, D22, D42, D43, D48). `developer` stays
  the builder on full, named in one place, so another builder stays a small change. Cleanup candidate 11 (§9) is not in F1: the owner let the
  separate decision PR lapse on 29 December 2026 (D55).

  The design of F2 is `app-updates.md` (ticket 47); tickets 49 to 63 build it, in the order of
  its §12. Two things there are conditions for the first real app: the proof of an update from tag N to N+1 with zero changed app files
  (59), and one real update in a real repository (62). **ST-17** is part of F2 (D45): tickets 52 to 54.

  With D22, in the same step: gaps in the coverage of acceptance criteria. Keep two checks for the specs that remain: only a
  test title counts as coverage (#1247), and a spec with tests in the same PR is approved (#1138). #1553 and #1149 become one
  line for the reviewer; #1210 and #1570 became text in the brief and the skill `spec` (ticket 67), and #1128 was closed as not needed.
- **G. Kit cleanup.** The rest of §9, and one shared core for the guards of kit and app (P9, D54, ticket 94), with every existing test of both
  guards green. Two acceptance criteria for the app profile: landing a PR gives no prompt (lapsed, owner, 2 January 2027), and only after the landing floor of an
  app exists (F2). Tickets 40, 43 and 48 come first.
  Refusals that no other test noticed, and one gap to close: [`guard-test-strength.md`](guard-test-strength.md).
- **H. Split, English, issues.** Two repos (weigh `cruft` or `copier` for app updates and a plugin marketplace for
  skills and agents; the update channel `docs/template-changelog.md` is replaced here, not in G), English for what
  remains (with ticket 25: reuse or remove the conversion tooling, see stage D), open items to issues (D12), with a
  label and title convention first (all titles English, R-CODE-10). Efficiency from real work (ticket 28, D52) and
  the cleanup of the measurements (D49, ticket 71) are done, and so is the security scan (D55).

## 5. What we steer by (D52)

There is no token target and no stop rule any more. Quality comes before cost (D51), and these hold on every PR:

- the code tests, the floor (`.kit/floor.json`) and the independent review stay as they are;
- every job ends with a retro (ticket 69). A problem that comes back changes a skill or removes something, in the lowest form that holds (P7).

The numbers stay visible in the `## Retro` heading of each PR and decide nothing by themselves: tokens and cost at list price, CI rounds until green,
permission prompts after the brief (aim: 0, V10), questions to the owner, blocking review findings. The fixed load keeps the aim of at most 80K by
`/context` (ticket 11). Ticket 28 uses them at the end, to pick the work that was really expensive or slow.

The starting values of 20 and 21 December 2026 (lite 8.4M, full 45.1M, ultra 50.1M tokens) stay as a benchmark in `docs/operations/token-baseline.md`
(D49). They are no yardstick for a PR.

## 6. Token levers, ranked by measured share

Input for ticket 28, next to the retros.

| Lever | Expected gain | Why |
|---|---|---|
| Remove the `ask` rules (B1; done, the one on landing stays) | Largest in time | Run 3 waited more than an hour on prompts |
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
| Intake council | Pattern of `github.com/hex/claude-council` (MIT) as a read-only skill with intake roles, not the plugin: skill `council` (ticket 82) |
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
> **V7** Proven by building: no release while the tests, the reviews or a trial build in the starter show a problem.
> **V8** Each agent file sets model and effort. The consultant escalates per call only with a reason in the PR. A helper
> gets one handover and works from it.
> **V9** Git is the memory. No external memory service.
> **V10** Unattended, in the cloud and on WSL. After intake a planned run shows no permission prompt. A prompt the owner
> cannot judge is a fault: allow it by rule, deny it, or move the decision to intake.
> **V11** Agent text is plain, short English. Delete what does not change behavior.
> **V12** Learn from every run: a retro per PR, lessons in the lowest form that holds, skills changed on what real work
> shows.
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
| 4 | `docs/reviews/`: **done** in #1520. The dead references are gone too; the exception in `scripts/kit/check-language.mjs` stays (ticket 25) | H |
| 5 | The app update channel (`docs/template-changelog.md`, `template-release.mjs`, `template-status.mjs`, check-docs rule 19): replace it, with an ADR that revises ADR 0094 and a proof that an app still updates. Not a document move | H |
| 6 | `docs/roadmap.md` and the archive: open items to issues (D12): **done** (ADR 0134) | H |
| 7 | Specs of built features whose ACs live in tests; factory ADRs and specs out of what ships (R19) | G |
| 8 | The R-id ledger (R-DOC-07): **stays** (D55) | G |
| 9 | Duplicates across `framework.md`, `AGENTS.md`, `.claude/rules/` and `docs/dod.md`: **stay**, `check-docs` keeps them equal (D55) | G |
| 10 | Tests that pin wording instead of behavior. The files in `.kit/floor.json` stay (spec `floor-list` AC-6) | G |
| 11 | The separate decision PR for critical work in an app (R-WORK-05, ADR 0062), together with the `besluit-pr` value of the path table and the reviewer's spec-review mode: the PR **lapses** (D55), the starter works without it. The value and the mode stay, this repository uses both. The texts that still name the PR: #1943 | F |
| 12 | One GitHub route, decided in ADR 0120 (accepted): build PRs a, b, c for `pr:create`, `pr:reply` (in place of `pr:resolve`) and `issue:leerpunt`, ahead of stage F. Left for the rulebook PR: the text of R-SEC-09. `pr:cleanup` **lapsed** (D55); `pr:preflight` is agent-samenvoegen/AC-17 | B, then F |
| 13 | Role-gate rules that only fight the sandbox, each with a test that the protection holds and the owner's approval per rule. Lapsed on 29 December 2026: the role gate refused none of 305 real commands, so there is nothing to win (ticket 94) | G, with P9 |
| 14 | Legacy process docs: `docs/operations/agent-doorloop.md` (about 60 KB; nine tests and the skills `opleveren` and `spec` pin its text), `docs/nieuwe-app.md` (about 1,160 lines) and `START-NIEUWE-APP.md`. Rewrite them around the routes and the starter, with proof that starting an app still works. Ticket 92 | F |
| 15 | Old names left after D16 and D18: light/full/risk work, "werkstraat", Dutch skill names (`opleveren`, `nieuw-scherm`, …), `rails/` as a folder name; one rename PR in F, Dutch identifiers in code wait for H | F, H |
| 16 | The conversion plan, ADR 0116 and the specs `english-conversion-*`: frozen or withdrawn once D4 holds, so no agent still reads them as binding. **Done**: the plan and five specs are out (spec `english-conversion-contract`) | H |
| 17 | `docs/roadmap-archief.md` and the closed roadmap items: out of the tree with D12: **done** (ADR 0134) | H |
| 18 | ST-14 remnants (roadmap): the superfluous `.gitkeep` files in `.claude` folders. Done with spec `workflow-shared-steps` (taken out of the parking, OV-4): the shared steps of `ci.yml` stand once (anchors), all six superfluous `.gitkeep` files are removed; the SHA block in `guard.yml` was already gone and the other workflows stay | TBD, G |
| 19 | Skills and agents nobody uses (count from `meting` and the retros; after the first real app, #1942), and skill text longer than the budget in `check:budget` | G |
| 20 | The measurements in `docs/operations/token-baseline.md`: keep the last benchmark, the briefs and the conclusions, drop the separate runs (D49, ticket 71) | H, last |

## 10. Way of working: skills, roles, routes and external sources

Skills: D31–D43; the rest is recorded here so it is not lost. Source: `framework-refactor-review.md` §6
(frozen record; O9, O15, O18, O22, O23) and `starter-design.md` §2–§3. Each open row is worked out in stage F
and decided by the owner.

**Routes** (decided in D16): lite, full and ultra. Open: the skill route per step and route below.

**Roles** (TBD). Today: consultant (main session, D18), `architect`, `developer`, `tester`, `reviewer`.

- **Kept as they are (D52):** `developer` and `architect`. `docs` was dropped by the owner on 24 December 2026 (ticket 86): it was not used. Folding one into the consultant only when the retros give a reason, decided by the owner.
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
- Decided in ticket 90 (owner, 24 December 2026): what stays, what is off and what was not taken, with the reasons, is in `docs/ENVIRONMENT.md`, "Plugins from others".
  That list replaces the lists above and those in review §6.2. The owner has the ones that stay on at claude.ai.

## 11. Risks

| Risk | Mitigation |
|---|---|
| A cleanup removes a check that guarded the floor | Stage C before any removal; each removal PR states the floor test list before and after |
| Measuring never ends, or costs more than it saves | No measurement rounds (D52); the numbers come from the retros of real PRs |
| A cleanup thins out a security test, on the floor list or not | Ticket 40 before F2 is built and before stage G; the floor list sees names, not content, so ticket 48 shows the counts |
| The owner lands nearly everything and clicks through | Ticket 48: a PR that touches a guard shows by script what shrank, what it changes and how to undo it. A guard change is never bundled with other work; guideline: at most three such PRs a week |
| An app gets production data before backup, monitoring and a release route exist | Ticket 44 (P22) |
| The temporary self-merge exception is gone (D25, ticket 36) and the owner lands all owner-path PRs | Prepare in bundles per stage part (a series of separate PRs, one topic each); plan-only PRs still land by the agent |
| The starter is used before stage F closes its floor gap | No real app before F1, F2 and the trial build (42); until F2 is built the starter gets repairs only (ticket 41) |
| Quality or cost slips slowly and nobody sees it, because nothing is measured on fixed tasks (D52) | Floor tests, the reviewer on every PR, one revert per PR, and the retros of real PRs, grouped at each kit release (ticket 69) |
| Merging the two guards loses a refusal, or the app gets the kit's room | P9: each profile runs every test of the guard it replaces before old code goes; the app profile is tested to refuse what the kit profile allows; the owner lands it |
| Settings changes break the pinned fixtures | B1 updates `test/rails/claude-sandbox-werkstraat.test.ts` in the same owner PR |
| The plan forks again into several documents | One file; other documents carry a frozen header; terms live only in `docs/how-it-works.md` |
