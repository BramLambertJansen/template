# Own skills plugin: design record

> **Design record (21 December 2026).** The decisions are D31–D43 in `docs/plans/backlog/framework-refactor.md` §3;
> act on that file. This file holds the design and the evidence behind them. Built in stage F.

Written after an owner interview (13 questions), an inventory of the 19 installed plugins (about 170
skills and 70 agents) and an independent review.

## 1. What and why

One own plugin family replaces the process skills of superpowers, mattpocock-skills, supermatt and agentic-council.
Process skills are our own, forked from the best sources and merged (O9). Technical knowledge stays an external
dependency. An own skill ships only when an eval shows it is at least as good as the original it replaces.

Owner pain points, in the order the measurements give (`docs/operations/token-baseline.md`): context and usage limits
(the main session uses about 73 % of tokens; fixed load about 94K), CI rounds, permission prompts, trust in the result,
review findings, intake. Every installed skill adds its description to the fixed load, so fewer skills is a token lever
in itself.

## 2. Layout

| Plugin | Holds | Factory | App | Extractable |
|---|---|---|---|---|
| `core` | Generic process skills | yes | yes | yes, knows nothing of the template |
| `kit` | Build skills, `spec`, `security-review`, `preflight`, `dependency-vetting`, the agents, and extensions on core skills | yes | yes | no |
| `factory` | Eval harness, `skill-sharpen`, `upstream-sync`, proposal triage | yes | no | partly |

- **Source in plugin form, delivery through the repo.** `plugins/` holds the source with a `marketplace.json`.
  `scripts/kit/skills-compose.mjs` (plain code, no model) writes `.claude/skills/` and `.claude/agents/` from `core` +
  `kit` (+ app extensions); a CI check proves the generated files match the source. Every session, cloud included, then
  runs the skills of its own branch without a toggle on claude.ai. Cloud sessions do not load plugins from a repo
  marketplace (`extraKnownMarketplaces` needs the trust dialog), so the marketplace becomes a delivery route only when
  `core` moves to another repo. `plugin.json` supports `dependencies`, so `kit` and `factory` declare `core`.
- **Core stays template-agnostic** through per-repo adapter files that skills read (pattern of supermatt
  `setup-supermatt-skills`), and through extensions in `kit`.
- **Extensions** have a fixed form: "after step N add" and, outside floor steps, "step N becomes stricter". On a floor
  step only additions are allowed: a script cannot judge whether a rewrite is stricter. A linter refuses anything else.
- **Guard hooks and settings stay in `.claude/`.** Plugin hooks run outside the sandbox and a plugin is one switch to
  disable; the guard must come with every clone (D23). Convenience hooks that refuse nothing may live in a plugin.
- **Names are English** (R-CODE-10). The build skills are renamed in stage F (D16, §9 row 15).
- **Fixed load:** rare or route-invoked skills (council, retro, eval, upstream-sync, merge-conflicts) get
  `disable-model-invocation`; words per skill and total description length become blocking rows in `check:budget`.

## 3. Catalogue

| Skill | Plugin | Built from | Pain point |
|---|---|---|---|
| `context` (new) | core | supermatt `handoff` (outside the worktree, carries state); ticket 14 | context |
| `preflight` (new) | kit | ticket 12; superpowers `verification-before-completion` | CI rounds |
| `intake` | core | supermatt `grilling`, `to-questionnaire`; question format of `what-would-you-do` and Pocock `loop-me`; superpowers `brainstorming` for ideas only (long, aggressive trigger); `prompt-design`; `prompt-master` (`nidhinjs/prompt-master`): intent dimensions and failure checklist, not its per-tool advice or silent fixes. Turns a vague idea into a clear instruction (D43); ends with the plan card and the route (D42) | intake |
| `council` | core | parked draft `docs/plans/backlog/counsil/` (pattern of hex/claude-council); supermatt `jury`; agentic-council Skeptic lenses (edge cases, failure modes, STRIDE). Runs on a large or unclear intake; default-on in ultra only after a measurement | intake, review |
| `plan` | core | superpowers `writing-plans`; supermatt `to-spec`, `to-tickets`, `wayfinder` | intake |
| `tdd` | core | superpowers and supermatt `tdd`; supermatt `improve-tests` principles ("name the break", cheapest level) | review |
| `debug` | core | superpowers `systematic-debugging`; supermatt `diagnosing-bugs`; backend-design `debugging-discipline` | CI rounds |
| `deliver` | core + kit | `opleveren`; superpowers `finishing-a-development-branch`; supermatt `ship-pr`; supermatt `pr` (summary diagram, before/after, merge danger) plus a proof block that lists what was not checked | prompts, CI, trust |
| `retro` | core | supermatt `retro` with transcript evidence (`scripts/session-evidence.mjs`); superpowers `diagnosing-superpowers` ("no path:line, no finding"); friction record (D28); P7 | all |
| `merge-conflicts` | core | supermatt `resolving-merge-conflicts` | CI rounds |
| `dependency-vetting` | kit | supermatt `dependency-vetting` (trust runs from the upstream project to the install command; stop on a mismatch) | floor (R-SEC-06) |
| `skill-sharpen` | factory | superpowers `writing-skills` (match the form to the failure; red-green for skills); `skill-creator`; supermatt `writing-for-agents`; `prompt-design` | all |
| `eval` (new) | factory | `skill-creator` (`run_loop.py`, benchmark) | all |
| `upstream-sync` (new) | factory | own | all |
| proposal triage | factory | supermatt `triage` (label state machine, redundancy and prior-rejection check, verify the claim before the brief) | all |
| Build skills | kit | today's `migratie`, `nieuw-route`, `nieuw-scherm`, `nieuwe-koppeling`, `nieuw-component`, `ontwerp-overnemen`, `spec`, `security-review`; enriched with backend-design `error-handling-as-design`, `idempotency-and-side-effects` (outbox), `query-discipline`, `security-discipline` (IDOR/BOLA), `migration-safety` | — |

**Agents.** Agents get the same harvest, eval and compose as skills. Review harvest goes into the `reviewer` agent,
because only that agent counts as review (R-ROLE-05): the confidence filter of 80 or more (pr-review-toolkit
`code-reviewer`) and an adversarial axis (supermatt `code-review`). supermatt `fix-findings` (root cause, no scope creep,
one line per finding: fixed, partly, skipped) goes into handling review findings. pr-review-toolkit `silent-failure-hunter`
and `pr-test-analyzer` stay separate read-only readers in ultra, so their independence is kept.

**Checks, not skills.** The migration rules of backend-design (`CONCURRENTLY`, `NOT VALID`, `DROP COLUMN`, backfill
outside the migration) become a check in `scripts/kit/`, not a hook (P15).

**Not harvested:** agentic-council except the three Skeptic lenses (its 10,500-word engine, `deepen`, `handover`,
`ship`, the domain councils); superpowers `using-superpowers`, `executing-plans`, `using-git-worktrees`; Pocock
`writing-*`, `teach`, `ideate`, `scaffold-exercises`, `migrate-to-shoehorn`, `git-guardrails` (the role gate covers
it), `setup-pre-commit` (lefthook covers it); supermatt `refactor` (built-in `/simplify` covers it), `commit`,
`orchestrate`, `implement-spec`; backend-design's Python hooks. Pocock and supermatt: only supermatt is tracked
upstream, since it covers every Pocock engineering skill. Still to decide from the 16 December sweep: hookify, Trail of
Bits (CC-BY-SA carries over to derived skills), the Supabase RLS skill, claude-md-management. Mutation testing: not now;
reconsider when three or more runs in one measurement round have a review finding about weak tests, first as a one-off
run under D20.

## 4. Dependencies and setup

| Plugin | Status | Note |
|---|---|---|
| `typescript-lsp` | dependency | needs a `typescript-language-server` binary that is not installed: a new dependency (R-SEC-06) |
| `context7` | dependency, local only | blocked by the cloud network policy |
| `claude-security` | dependency | proprietary: never forked. It has always-on hooks (a Bash guard, a scan suggestion after every push): put it through the admission check |
| `skill-creator` | dependency, factory only | engine of the eval harness; needs Python and nested `claude -p`: check both against the role gate and the cloud |
| superpowers, mattpocock-skills, supermatt, agentic-council, pr-review-toolkit, backend-design | source, then off | `agentic-council` off once its skills are replaced; the others are off (all but `superpowers` since 22 December 2026, owner, ticket 11) |
| code-simplifier, product-management, data, reverse-engineering, adhd-ste100-eli5, frontend-design, explanatory-output-style | off for this project | no role in the work; per session on demand |

`scripts/kit/plugins-setup.mjs` reads a pinned list, installs locally and prints what the owner enables at
claude.ai/customize/plugins. Pin with `#ref` or a full `sha`; auto-update off per marketplace (`autoUpdate`). The gain
in fixed load is measured before and after with `claude plugin details` and `Min ctx` of `pnpm meting:tokens`.

**One-off audits after stage G** (under D20, session-only, a report as the only output): claude-security scan and
attack surface, supermatt `improve-architecture`, `improve-tests`, `improve-file-structure`, claude-code-setup
`claude-automation-recommender`, backend-design `audit`.

## 5. Loops

Every loop ends in a GitHub issue with a label, so approval, rejection and dedupe follow the issue state (REST only;
GraphQL is refused in the cloud).

1. **Upstream** (label `upstream`). `plugins/sources.json` records per forked skill: source repo, path, pinned commit,
   licence. A weekly GitHub Actions cron diffs each source against its pin, with no model: no diff costs nothing; a diff
   opens an issue. Judging and adopting are batched once per measurement round (the 19 December decision stands); the
   pin moves only after the decision.
2. **Improve** (label `skill-voorstel`). The retro (P7) and the friction record (D28) give repeats; the agent proposes a
   change in the lowest form that holds; the eval harness runs original and proposal; built-in
   `fewer-permission-prompts` feeds goal 5. With a gain and no floor skill, the agent merges after a `reviewer` pass.
   A floor skill goes to the owner. No gain: the issue closes with the measurement. A change that makes the next
   measurement round worse is reverted automatically.
3. **App extensions** (label `leerpunt`, route of D30). An app writes the improvement as an extension in
   `docs/app-skills/<skill>.md`; the compose script makes one skill of it at once. The app files a proposal with its eval
   result. Accepted: it goes into core and `kit:update` removes the extension. Rejected: the extension stays in that app,
   and the closed issue stops the same proposal from returning.

## 6. Eval harness

Built first: without it loops 2 and 3 prove nothing.

- Per skill and agent 3 to 5 tasks with checkable outcomes in `plugins/evals/<name>/`, preferably replays of real
  failures (the five run-3 test defects, past review findings). A seeded-defect corpus measures the `reviewer`.
- A 60/40 held-out split and 3 runs per trigger query (skill-creator `run_loop.py`), with near-miss negatives, so a
  change cannot win by dropping steps the visible tasks do not test.
- The baseline is the original: the upstream skill for a fork, the current own version for a change. A changed skill
  is tested from its path on the branch.
- Decision rule: an equal or better pass rate with fewer tokens, or a clearly better pass rate.
- A cost cap per eval run, set before the first run and reported in the issue.
- Each run is stamped with the skill-set hash, so outcomes trace to skill versions (`meting-tokens.mjs` already labels
  Skill calls); production trigger counts find dead skills.

## 7. Floor and owner paths

Owner paths: `security-review`, `review` in the `reviewer` agent, `deliver`, `migratie`, `nieuw-route`,
`nieuwe-koppeling`, `spec`, `dependency-vetting`, the agents `reviewer` and `tester`, the compose script and its linter,
the eval sets and the decision rule. Without the last two an agent could lower the bar and then merge. Every other
skill and agent may be merged by the agent (D34); `.claude/gates.json` changes in an owner PR.

## 8. Order (stage F)

1. Eval harness and the first task sets.
2. Plugin skeleton: `plugins/`, `marketplace.json`, three empty plugins, `sources.json` with licences,
   `THIRD-PARTY-NOTICES.md`, the compose script with linter and tests, the generated-files check.
3. Move today's skills and agents into `kit` unchanged; prove everything works as before.
4. Core skills one at a time, by pain: `context`, `preflight`, `reviewer` harvest, `deliver`, `debug`, `tdd`, `intake`,
   `council`, `plan`, `retro`, `merge-conflicts`. Each with an eval against the best source. `intake` and the retro exist by then: F1 builds
   them first as plain skill text (tickets 68 and 69), and here they get their eval and move into `core`.
5. Switch source plugins off once their skills are replaced; measure the fixed load before and after.
6. Setup script and the cloud list.
7. Upstream sync with its weekly cron.
8. App extension route together with `kit:update` and `issue:leerpunt` (D26, D30).
9. After stage G: the one-off audits.

## 9. Licences

The template is MIT (D41); the repository is public and has no licence today. `sources.json` records each source's
licence; `plugins/THIRD-PARTY-NOTICES.md` carries the MIT texts (superpowers, mattpocock-skills, supermatt,
prompt-design, prompt-master, backend-design) and the Apache-2.0 NOTICE and change marks (agentic-council, skill-creator,
pr-review-toolkit). Transitive sources count too (supermatt `code-review` credits Every). claude-security is proprietary
and is never forked.
