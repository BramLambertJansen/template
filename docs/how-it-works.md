# How it works

**Status: living.** This page names the parts of the template, how one piece of work runs, and the terms we use for
them, so that the owner and every agent mean the same thing. It describes what is on `main` today. A term that is decided
but not built yet says so in the table. Change this page in the same PR as the change it describes. Decisions behind the
terms are in `docs/plans/backlog/framework-refactor.md` §3; the binding rules are in `docs/framework.md`. Dutch words
from the history are translated in `docs/glossary.md`.

## The parts

| Part | What it is | Where |
|---|---|---|
| **Template** | This repository: the product, the agent setup and the factory together. After the split it is called the **kit** | the whole repo |
| **Product** | The code an app runs and the checks that protect it | `src/`, `db/`, `e2e/`, `deploy/`, `designs/`, product tests |
| **Core** | The part of the product the template owns. An app extends it and never edits it | `src/core/` |
| **App code** | The part of the product an app owns | `src/api/`, `src/web/`, `src/shared/` |
| **Agent setup** | What makes agents build the right way: instructions, agents, skills, rules, hooks, settings | `AGENTS.md`, `CLAUDE.md`, `.claude/` |
| **Factory** | What exists only to maintain the template itself | most of `scripts/kit/`, `rails/`, `docs/template/`, `test/hooks/`, `test/rails/`, `test/docs/` |
| **Starter** | What the template exports to start an app: product, a lean agent setup, product checks. Proven in a repository of its own on 23 December 2026 (plan ticket 41). A kit release goes there as one PR with `pnpm starter:release` ([kit release](operations/kit-release.md)) | `.kit/starter.json`, `starter/`, `node scripts/kit/starter-assemble.mjs <dir> --trial` |
| **App** | A repository made from the starter. None exists yet | — |
| **Kit check** | `check:kit`, a required check in an app: the PR combined with `main` is compared with the kit release of the birth card `.kit/owned.json`. An edited, missing or extra kit file is red ([spec check-kit](template/specs/check-kit.md)), and so is a changed kit part of a shared file, a changed script that a check runs or an own config that hides one of the kit ([spec check-kit-shared](template/specs/check-kit-shared.md)); in the starter it assembles the kit tag and wants an equal tree ([spec check-kit-starter](template/specs/check-kit-starter.md)) | `scripts/kit/check-kit.mjs`, `scripts/kit/kit-compare.mjs`, `scripts/kit/kit-merged.mjs`, `starter/github/workflows/kit.yml` |
| **Kit update** | `pnpm kit:update <tag>` in an app fetches the release that the app has and the asked one, judges both and prints what an update would do and everything that blocks it, and writes nothing ([spec kit-update](template/specs/kit-update.md)). With `--apply` the plan becomes one commit on the new branch `kit-update/<tag>`, built and judged outside the app, or nothing changes ([spec kit-update-apply](template/specs/kit-update-apply.md)). The text for its PR and the difference in the files of the app are stored beside the branch, under `refs/kit-update-text/<tag>` ([spec kit-update-text](template/specs/kit-update-text.md)) | `scripts/kit/kit-update.mjs`, `scripts/kit/kit-release.mjs`, `scripts/kit/kit-plan-read.mjs`, `scripts/kit/kit-plan-show.mjs`, `scripts/kit/kit-plan-apply.mjs`, `scripts/kit/kit-plan.mjs`, `scripts/kit/kit-pr-text.mjs` |

## Who does what

| Who | Does | Model |
|---|---|---|
| **Owner** | Decides what is built, approves the plain-language part, lands PRs on owner paths | — |
| **Consultant** | Talks with the owner, asks every decision up front, picks the route, builds lite work, directs the subagents, ships. In Claude Code terms it is the *main session* | the session's model |
| **Architect** | Writes the specs (ultra), and ADRs when asked | Opus, high |
| **Developer** | Builds full work against the brief, ultra work against the spec and the tests | Sonnet, low (higher on ultra or hard work) |
| **Tester** | Writes failing tests before the build, only in test paths, only on ultra | Sonnet, medium |
| **Reviewer** | Reviews brief, spec or diff with a clean context; reads only | Opus, high |

The agent files are in `.claude/agents/`. No agent reviews its own work. A larger cleanup of the docs is work of the consultant.

## How one piece of work runs

1. **Intake.** The consultant asks the owner on in rounds until no decision is open, each question with a recommendation, and looks up facts itself. It ends with a **plan card**:
   a few plain lines on what is built, why it matters and which route it takes (skill `intake`). For a large or unclear idea the consultant first offers a
   **council**, with its price; its questions join those of the intake (skill `council`). Work of more than one PR first becomes a list of pieces, each useful on
   its own; after a yes each piece is filed (in an app as an issue, here in a file) and starts here again (skill `plan`).
2. **Route.** `node scripts/kit/feiten.mjs route <path>…` gives the lowest allowed route for the files expected; the consultant picks the
   route and says why, never below that minimum except the way down: a small text change, or a PR that only moves pins.
3. **Brief or spec.** Full work gets a brief of at most 20 lines, written by the consultant; ultra work gets a spec (`docs/specs/_template.md`),
   written by the architect. Both come from the answers of the intake, and the reviewer reads both before the build.
4. **Tests first.** On ultra the tester writes them, on full the developer, on lite the consultant (when behavior changes).
5. **Build.** The developer builds until the tests pass; on lite the consultant does.
6. **Review.** The consultant runs `node scripts/kit/reviewpakket.mjs --route "<route>: <reason>"`, which puts the minimum of the real diff
   next to the chosen route, and hands the result to a fresh reviewer.
7. **Ship.** The consultant follows the skill `deliver`: push, PR, `pnpm pr:verify <nr> --watch` until green.
8. **Merge.** A PR with an owner path, one that changes the status line of a spec, one on ultra, or one on full with new or changed behavior goes to the owner. Any other PR
   the consultant merges with `pnpm pr:merge <nr>`.
9. **Learn.** The PR ends with a short retro. A generic problem that came back, or is serious, becomes a lesson issue.

When a piece is finished, the consultant offers once to go on in a fresh session, with a short handover (skill `handoff`).

## Routes

The work sets the route, the path sets who lands it. One set of three routes holds for app and factory work; in doubt the consultant takes
the higher one. The binding rules are `docs/framework.md` §8 (R-WORK-02 to R-WORK-05):

| | **lite** | **full** | **ultra** |
|---|---|---|---|
| When | A limited fix or small adjustment within existing behavior, or a PR that only moves pins | Everything between lite and ultra, such as a new feature or page | Risk work (permissions, data isolation, money, dependencies, integrations and the rest of the list in R-WORK-04), a floor file, or a change to what guards the work; not a PR that only moves pins |
| Plan card | Two lines and the route, then on | The whole card, wait for a yes; in a project thread no wait for a ready ticket with nothing left to choose | The whole card with what can go wrong, wait for a yes; challenge questions first |
| Before the build | Nothing written | Brief, read by the reviewer | Spec and spec review |
| Tests | The consultant, a failing test first when behavior changes | The developer, failing tests first | The tester, before the developer; the developer when only words or one number change and nothing gets looser |
| Build | The consultant | The developer | The developer, at medium effort |
| Review | One fresh reviewer | A fresh reviewer | Two extra readers (swallowed errors, tests that prove nothing), then a fresh reviewer on the strongest model, and the skill `security-review` |
| Lands | By path: the owner on an owner path, otherwise the consultant | The owner when behavior is added or changes (also after a yes on the card), otherwise by path | The owner, always |

In a protected file, such as a decision record, only a small text change that alters no rule, decision, right or instruction may be
lite; the owner still lands it. The same holds, on every path, for a PR that only moves pinned versions (newer, no major, each at least 7 days old,
nothing else changed; R-WORK-03): the reviewer agrees, in doubt not, and the owner lands it. On lite the consultant may change an existing test, so the reviewer blocks such a change without a
reason in the PR.

A complete assignment to run without the owner counts as the yes; its card is in the PR. When the route goes up there, a new card comes in the PR
and the work goes on along the heavier route.

On full the owner's own request for a ready ticket or issue also counts as the yes, when nothing is left to choose and no outsider wrote it.
That holds only where the consultant can send the card as a message while it works, such as in a project thread; plain Claude Code shows only a summary of such text, so there it waits.
When the route goes up there, the work stops for a new card and a new yes.

## Safeguards, hardest first

| Safeguard | Role | Where |
|---|---|---|
| **GitHub ruleset** and **owner merge** | The boundary: no push to `main`, required checks, the owner lands owner paths | GitHub settings |
| **CI** | Runs every required check on the PR | `.github/workflows/` |
| **Sandbox** | Limits what a Bash command can read, write and reach | `.claude/settings.json` |
| **Git hooks** | Format, lint and secret scan on commit; conventional commit message; `pnpm gate:push` on push | `lefthook.yml` |
| **Role gate** | The template's in-session safety net: refuses forbidden actions per role before they run | `rails/hooks/lib/rolhek.mjs` (loaded by `.claude/hooks/rolhek.mjs`) |
| **Guard** | The starter's in-session safety net, smaller than the role gate; both read a command with the same reader | `starter/hooks/guard.mjs`, with `starter/hooks/lib/shell-exact.mjs` (a copy that `scripts/kit/starter-overlays.mjs` makes) |
| **Floor** | The outcomes that never weaken, each proven by named tests; `test/rails/floor-list.test.ts` is red when a listed test is gone, and `pnpm check:floor` refuses a PR that drops an entry or title unless the PR body names it. The review package shows per touched floor file the assertions and table rows before and after, and marks a drop (`scripts/kit/guard-shrink.mjs:1`) | `.kit/floor.json`, specs `floor-list`, `floor-gate`, `guard-shrink` |
| **Brief gate** | On full, each line under "Done when" of the brief in the PR has a live test with that title; `pnpm check:brief` refuses the PR otherwise, and a full PR without a brief or spec | `scripts/kit/brief-gate.mjs`, spec `brief-gate` |

## Learning and measuring

| Term | Meaning |
|---|---|
| **Lesson** | A GitHub issue with label `leerpunt`: what went wrong twice, or once when it is serious (ADR 0127), a generic reproduction, the proposed place to fix it. An app files its own, after a check on what may not become public; a workaround in the app carries the marker `kit-lesson:` with the number, or `to-file` while nothing is filed |
| **Retro** | The end of every PR, also one that never lands. First: was the ticket needed. Then four questions, each with evidence or "nothing": the agents, the way of working, the use of subagents, the interaction with the owner. `scripts/kit/retro.mjs` prints the numbers and the form; the lesson step of `deliver` decides what becomes a lesson |
| **Learning loop** | Retro → group repeats (skill `skill-sharpen`) → change a skill, check or agent text → the next run shows whether cost or quality improved; a change that does not help is reverted; see [Learning loop](operations/leerpunten-voorsorteren.md#learning-loop) |
| **Baseline run** | One of the three fixed briefs of the measurement set (lite, full, ultra "manage customers"), run in a fresh cloud session. The starting runs stay as a benchmark; there are no measurement rounds any more (`docs/operations/token-baseline.md`, plan D52) |
| **Canary** | One trial build in a freshly assembled starter before the first real app: a feature from request to green PR, to see what does not work there; no numbers to pass. Run on 29 December 2026 (plan D52, ticket 42) |
| **Fixed load** | The tokens in the context before any work: system prompt, tools, skill and MCP listings, always-loaded files |
| **Lead session** | A session that supervises another run, such as a baseline run |

## Terms

| Term | Meaning | Not to be confused with |
|---|---|---|
| **owner** | The person who decides what is built and lands owner paths | "PO", "user" (`user` is an app role) |
| **consultant** | Our name for the main session (D18) | "orchestrator" (not used), a subagent |
| **main session** | The Claude Code term for the consultant; used in code, the role gate and the rulebook | — |
| **subagent** | An agent the consultant starts for one task: architect, developer, tester, reviewer | an ad-hoc research agent, which only reads and never counts as review |
| **handover** | What a subagent gets: goal, spec, paths, constraints and open choices, check results, under fixed headings (R-WORK-14). Also what a fresh session gets to go on from: goal, decisions, state, next step (skill `handoff`) | "context packet", "werkpakket" (not used) |
| **spec** | The living record of one feature's behavior, each acceptance criterion linked to its test | a plan |
| **brief** | At most 20 lines that full work starts from: goal, done criteria each with its test, what may break, choices. In the handover and the PR, not a file (ADR 0128) | a spec, a baseline brief |
| **mini spec** | The short spec form (`docs/specs/_mini.md`), for short ultra work in an app; older ones for functional UI stay living | a brief |
| **plan** | For factory work: goal, what changes, the proof, what is removed | a spec |
| **plan card** | The end of the intake: at most five short lines and the route, in the user's language. A yes is about the plan, never the right to land | a plan, a brief |
| **extra reader** | On ultra: a read-only helper with one question about the diff, before the reviewer, who checks every hit (`.claude/review/README.md`) | a review |
| **council** | Several readers that look at one idea apart from each other, before anything is written, and one note from the consultant with tensions, blind spots and questions (skill `council`). Only when the owner wants it. All the same model, so agreement proves nothing | a review |
| **piece** | One PR out of a larger piece of work, useful on its own (skill `plan`). The list of pieces holds the order, the open decisions and what is not known yet | a plan card, a brief; a ticket (the word of the framework refactor) |
| **route** | Which steps a piece of work runs: lite, full or ultra | "track", "tier" (not used) |
| **owner path** | A path whose PR only the owner lands; `node scripts/kit/feiten.mjs pad <path>` says which | gate path |
| **gate path** | A path the role gate guards per role when writing | owner path, a CI gate |
| **path table** | The list of paths with their write level and who merges | `.claude/gates.json` |
| **gate** | A bundle of checks: `pnpm gate:fast`, `pnpm gate:slow`, `pnpm gate:push` | role gate, gate path |
| **role gate** | The template's in-session hook that refuses actions per role | guard, a CI gate |
| **guard** | The starter's in-session hook | role gate |
| **floor** | The safety outcomes that never weaken | a single check or mechanism |
| **skill** | A loadable instruction for one kind of task (`.claude/skills/`) | an agent |
| **shared skill** | A skill that template and starter both use: one file, sent along with the starter (`trees` in `.kit/starter.json`) | a copy under `starter/` |
| **shared agent** | `architect`, `developer` or `tester`: one text for template and starter, with an own last section `## In this repository` in each | the reviewer, which has two files |
| **repo file** | `.claude/repo.md`: what differs per repository for the shared skills, such as commands, routes and who lands; the template and the starter each have their own | `AGENTS.md` |
| **app rules** | The rules an app adds for itself (`CLAUDE.app.md` in the app); they add to the kit or make it stricter, and the owner lands them | `docs/app.md`, which holds facts |
| **extension** | What an app adds to one kit skill or agent, in `docs/app-skills/<name>.md` of the app (form: `starter/docs/app-skills/_template.md`) | an own skill of the app (`app-<name>`) |
| **trial task** | A fixed task with a criterion that a new or changed skill has to pass in a fresh session (`plugins/evals/<name>/tasks.md`) | a test in CI |
| **build skill** | A skill that builds one kind of thing: `migration`, `new-route`, `new-screen`, `new-integration`, `new-component`. Proposed name (plan P13) | recipes |
| **recipes** | The command card for git, `gh` and CI (`docs/operations/recepten.md`) | build skills |
| **golden path** | The standard way to build a feature in this stack (`docs/gouden-pad.md`) | — |
| **workflow** | A CI workflow file, or the Claude Code Workflow tool. Proposed (plan P12); the glossary still translates `werkstraat` as workflow | the routes, the way of working |
| **cage** | Where a destructive or untrusted command runs (`node scripts/kit/kooi.mjs`) | a worktree, which is no boundary |
| **runner check** | A check that runs in a container through `scripts/runner.sh`, locally as in CI | a CI job |
| **starter manifest** | The list of files the starter ships and, per file, whose it is in an app: the kit's, the app's, merged or generated (`.kit/starter.json`), guarded by `test/scripts/starter-manifest.test.ts` and `starter-classes.test.ts` | — |
