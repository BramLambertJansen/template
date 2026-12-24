# Own skills plugin: design record

> **Design record (21 December 2026).** The decisions are D31–D43 in `docs/plans/backlog/framework-refactor.md` §3;
> act on that file. This file holds the design and the evidence behind them. Built in stage F3, tickets 74 to 91.
>
> **Revised 23 December 2026 (D53):** a new skill gets a few trial tasks, no comparison with the original it replaces, and is sharpened from the retros
> of real work. The text follows that throughout; what changed against the first design is named in D53.

Written after an owner interview (13 questions), an inventory of the 19 installed plugins (about 170
skills and 70 agents) and an independent review.

## 1. What and why

One own plugin family replaces the process skills of superpowers, mattpocock-skills, supermatt and agentic-council.
Process skills are our own, forked from the best sources and merged (O9). Technical knowledge stays an external
dependency. An own skill ships when it is needed and its trial tasks show that it does what it should (D53).

Owner pain points, in the order the measurements give (`docs/operations/token-baseline.md`): context and usage limits
(the main session uses about 73 % of tokens; fixed load about 94K), CI rounds, permission prompts, trust in the result,
review findings, intake. Every installed skill adds its description to the fixed load, so fewer skills is a token lever
in itself.

## 2. Layout

| Plugin | Holds | Factory | App | Extractable |
|---|---|---|---|---|
| `core` | Generic process skills | yes | yes | yes, knows nothing of the template |
| `kit` | Build skills, `spec`, `security-review`, `preflight`, `dependency-vetting`, the agents, and extensions on core skills | yes | yes | no |
| `factory` | Trial tasks, `skill-sharpen` with proposal triage, the upstream check (a script and a workflow) | yes | no | partly |

- **First plain files, then the plugin form.** Until ticket 91 a skill is one file under `.claude/skills/<name>/`, also for the starter: the assembly takes it
  from there, and what differs per repository stands in the repo file (`.claude/repo.md`, spec shared-skills, ticket 74). The packaging below comes last, when the content is finished.
- **Source in plugin form, delivery through the repo.** `plugins/` holds the source with a `marketplace.json`.
  `scripts/kit/skills-compose.mjs` (plain code, no model) writes `.claude/skills/` and `.claude/agents/` from `core` +
  `kit` (+ app extensions); a CI check proves the generated files match the source. Every session, cloud included, then
  runs the skills of its own branch without a toggle on claude.ai. Cloud sessions do not load plugins from a repo
  marketplace (`extraKnownMarketplaces` needs the trust dialog), so the marketplace becomes a delivery route only when
  `core` moves to another repo. `plugin.json` supports `dependencies`, so `kit` and `factory` declare `core`.
- **Core stays template-agnostic** through one repo file per repository that skills read (pattern of supermatt
  `setup-supermatt-skills`), and through extensions in `kit`.
- **Extensions** have a fixed form (places and examples: spec `app-extensions`): "after step N add" and, outside floor steps, "step N becomes stricter". On a floor
  step only additions are allowed: a script cannot judge whether a rewrite is stricter. A linter refuses anything else.
- **Guard hooks and settings stay in `.claude/`.** Plugin hooks run outside the sandbox and a plugin is one switch to
  disable; the guard must come with every clone (D23). Convenience hooks that refuse nothing may live in a plugin.
- **Names are English** (R-CODE-10). The build skills are renamed in stage F (D16, §9 row 15).
- **Fixed load:** skills that only the user starts get
  `disable-model-invocation` (the model cannot load such a skill, so none that a route or another skill calls); words per skill and total description length become blocking rows in `check:budget`.

## 3. Catalogue

| Skill | Plugin | Built from | Pain point |
|---|---|---|---|
| `handoff` (new; called `context` in D39) | core | supermatt `handoff` (outside the worktree, carries state); ticket 14 | context |
| `preflight` (new; a command, not a skill: P15) | kit | ticket 12; superpowers `verification-before-completion` | CI rounds |
| `intake` | core | supermatt `grilling`, `to-questionnaire`; question format of `what-would-you-do` and Pocock `loop-me`; superpowers `brainstorming` for ideas only (long, aggressive trigger); `prompt-design`; `prompt-master` (`nidhinjs/prompt-master`): intent dimensions and failure checklist, not its per-tool advice or silent fixes. Turns a vague idea into a clear instruction (D43); ends with the plan card and the route (D42) | intake |
| `council` | core | pattern of hex/claude-council; supermatt `jury`; agentic-council Skeptic lenses (edge cases, failure modes, STRIDE). On request, or offered by `intake` for a large or unclear idea; default-on in ultra is looked at again after five uses (D53) | intake, review |
| `plan` | core | superpowers `writing-plans`; supermatt `to-spec`, `to-tickets`, `wayfinder` | intake |
| `tdd` | core | superpowers and supermatt `tdd`; supermatt `improve-tests` principles ("name the break", cheapest level) | review |
| `debug` | core | superpowers `systematic-debugging`; supermatt `diagnosing-bugs`; backend-design `debugging-discipline` | CI rounds |
| `deliver` | core + kit | `opleveren`; superpowers `finishing-a-development-branch`; supermatt `ship-pr`; supermatt `pr` (summary diagram, before/after, merge danger) plus a proof block that lists what was not checked | prompts, CI, trust |
| `retro` | core | supermatt `retro` with transcript evidence (`scripts/session-evidence.mjs`); superpowers `diagnosing-superpowers` ("no path:line, no finding"); friction record (D28); P7 | all |
| `merge-conflicts` | core | supermatt `resolving-merge-conflicts` | CI rounds |
| `dependency-vetting` | kit | supermatt `dependency-vetting` (trust runs from the upstream project to the install command; stop on a mismatch) | floor (R-SEC-06) |
| `skill-sharpen` | factory | superpowers `writing-skills` (match the form to the failure; red-green for skills); `skill-creator`; supermatt `writing-for-agents`; `prompt-design` | all |
| Trial recipe (in place of `eval`) | factory | `docs/operations/gedragsbaseline.md`; the trials of ticket 68 | all |
| Upstream check (new; a script and a workflow, not a skill: ticket 89) | factory | own | all |
| proposal triage (part of `skill-sharpen`) | factory | supermatt `triage` (label state machine, redundancy and prior-rejection check, verify the claim before the brief) | all |
| Build skills | kit | `migration`, `new-route`, `nieuw-scherm`, `nieuwe-koppeling`, `nieuw-component`, `ontwerp-overnemen`, `spec`, `security-review`; enriched with backend-design `error-handling-as-design`, `idempotency-and-side-effects` (outbox), `query-discipline`, `security-discipline` (IDOR/BOLA), `migration-safety` | — |

**Agents.** Agents get the same harvest, trial and compose as skills. Review harvest goes into the `reviewer` agent,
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
reconsider when three retros name a review finding about weak tests, first as a one-off
run under D20.

## 4. Dependencies and setup

| Plugin | Status | Note |
|---|---|---|
| `typescript-lsp` | dependency | needs a `typescript-language-server` binary that is not installed: a new dependency (R-SEC-06) |
| `context7` | dependency, local only | blocked by the cloud network policy |
| `claude-security` | dependency | proprietary: never forked. It has always-on hooks (a Bash guard, a scan suggestion after every push): put it through the admission check |
| `skill-creator` | dependency, factory only | stays only when ticket 87 uses it; the eval harness it was meant for is not built (D53) |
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

1. **Upstream** (label `upstream`). `plugins/sources.json` records per source: repo, pinned commit, licence, and per skill the
   paths. A weekly GitHub Actions cron diffs each source against its pin, with no model: no diff costs nothing; a diff
   opens an issue. Judging and adopting are batched once per kit release, together with loop 2; the
   pin moves only after the decision.
2. **Improve** (skill `skill-sharpen`; a proposal is a lesson issue with the label `leerpunt`, the only label a kit script may set, R-WORK-13). The retro (P7) and the friction record (D28) give repeats; the agent proposes a
   change in the lowest form that holds; the changed skill runs the trial tasks it touches and the failure that caused the change; built-in
   `fewer-permission-prompts` feeds goal 5. No floor skill and the trials pass: the agent merges after a `reviewer` pass, once ticket 88 has built
   the safe form; until then the owner lands it. A floor skill always goes to the owner. The PR names the retro in which the effect should show; when it does not, the change is undone.
3. **App extensions** (label `leerpunt`, route of D30). An app writes the improvement as an extension in
   `docs/app-skills/<skill>.md`; the compose script makes one skill of it at once. The app files a proposal with
   what it changed in practice. Accepted: it goes into core and `kit:update` removes the extension. Rejected: the extension stays in that app,
   and the closed issue stops the same proposal from returning.

## 6. Trial tasks

The owner chose on 23 December 2026 (D53): try a skill briefly, then sharpen it on real work. The eval harness that stood here (held-out split, three runs per
query, the original as baseline, a benchmark) is not built.

- Three to five tasks per skill, with the pass criterion written down before the first run; at least one where the skill must not load. Real failures go
  before invented tasks.
- One run per task in a fresh session, on a copy that cannot push. A failed task runs again after the fix. At most eight runs; still failing: stop and look at the
  design again.
- The tasks are kept, outside what ships. A later change runs only the ones it touches.
- What a few runs cannot show, the retros show: did the skill load when it had to, and did the problem stay away. That is ticket 87.
- Not built with the harness either: a stamp per run and trigger counts. Ticket 87 reads from the retros which skills load.
- The price of the trials is in the PR.

**Expected price.** Basis: the 34 trial sessions of `intake` cost $25.61, so about $0.75 each (#1686). Four to eight sessions make **$3 to $6 per skill**. More
for `council` (each run is several sessions, estimated $6 to $15) and for the build skills together (about 16 to 24 sessions, $12 to $18). The whole of F3 then comes to
roughly $50 to $90 of trials. A task that builds a lot costs more than the average, and the work of writing the skill is not in it. The old form would have
taken 18 to 30 sessions per skill, about $14 to $23.

## 7. Floor and owner paths

Owner paths: `security-review`, `review` in the `reviewer` agent, `deliver`, `migration`, `new-route`,
`nieuwe-koppeling`, `spec`, `dependency-vetting`, the agents `reviewer` and `tester`, the compose script and its linter,
all trial tasks and the trial recipe. Without the last two an agent could lower the bar and then merge. Every other
skill and agent may be merged by the agent (D34); `.claude/gates.json` changes in an owner PR.

## 8. Order (stage F3)

Content first, packaging last. The original order began with the eval harness and the plugin skeleton; the harness goes (D53), and the skeleton moves to the end,
because until a second project uses the skills one source file per skill does the same. Nothing else is dropped (D44).

| Step | Tickets | Why here |
|---|---|---|
| 1. The frame | 74 | Every next skill uses it |
| 2. Where work hurts most | 76 preflight, 77 reviewer, 78 `deliver`, 75 `handoff` | CI rounds, trust in the result, context |
| 3. How we build | 79 `debug` and `merge-conflicts`, 80 `tdd`, 85 migration checks, 83 `dependency-vetting` | Fewer correction rounds, fewer mistakes that reach an app |
| 4. Large work | 81 `plan`, 82 `council` | Only for ideas of more than one PR |
| 5. The rest in one source | 84 build skills, 86 the other agents | Needs the skills above |
| 6. Keep sharpening | 87 `skill-sharpen`, 88 landing own skills, 89 upstream | Needs skills and retros to work with |
| 7. Finish | 90 external plugins, 91 plugin form | Only when the replacements are there |

76 and 85 wait for nothing. `intake` (68) and the retro (69) come from F1; they get no second trial. What an app needs of this before the first real app is not a condition (P19), but
84 is best done before its first update (62), because an extension carries the name of its skill.

## 9. Licences

The template is MIT (D41); the repository is public and has no licence today. `sources.json` records each source's
licence; `plugins/THIRD-PARTY-NOTICES.md` carries the MIT texts (superpowers, mattpocock-skills, supermatt,
prompt-design, prompt-master, backend-design) and the Apache-2.0 NOTICE and change marks (agentic-council, skill-creator,
pr-review-toolkit). Transitive sources count too (supermatt `code-review` credits Every). claude-security is proprietary
and is never forked.
