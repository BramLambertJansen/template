# A shared development workflow for Claude Code, Codex and local models

**Future proposal v0.6 · 14 December 2026 · Awaiting triage**

This plan records a proposed direction. It grants no permissions, changes no priorities and approves no implementation.
The [framework](../../framework.md), accepted decisions and [roadmap](../../roadmap.md) remain authoritative.

**Decision requested.** After the English conversion, should we ship a small, reversible workflow improvement before
building the ST-09 trial app? The current roadmap puts the trial first. Resolve D7 through the existing decision process
before changing that order. Respect the freeze through phase 9 of [ADR 0116](../../template/adr/0116-english-as-repository-language.md).

**First release.** A user can start with a short request. A fresh session can continue the task without asking the
user to repeat decisions. It can find one previously verified solution, show the checks that still apply and stop
safely if required information or isolation is missing. This should work without an external skill service, memory
server or compression proxy.

Start triage with [the work packages](#delivery-sequence) and [the decisions](#decisions-for-triage). For each ID,
recommend keep, simplify, replace, defer or drop. Identify the main risk, missing evidence, owner and any step that
can be retired. Existing processes and new candidates face the same test.

## Evidence and limits

The review used [main at 513080aa](https://github.com/BramLambertJansen/template/tree/513080aaa51a69f4de430b7be77f8ff82cca23ea).
Reading measurements came from [41852f63](https://github.com/BramLambertJansen/template/tree/41852f630ec1405b6845600b57adc9032199f5ef).
Repeat the measurements on one post-conversion commit before comparing variants.

- The template already has light and full routes, living specifications, acceptance criteria (ACs), tests,
  review, CI and a bounded correction loop. R-WORK-14 already defines handover content. Start there.
- The [reading path](../../../scripts/kit/leespad.mjs) measured 116,295 bytes for a feature, 28,044 for a light fix
  and 37,347 for review. The warning thresholds were 88, 22 and 34 KiB respectively. AGENTS.md used 8,834 of
  9,216 bytes. These figures include Claude-specific inputs. Measure actual tokens separately for each runtime.
  A packet must eventually replace redundant reading to earn its upkeep.
- The developer inherited the session model. Planning with a costly model can unintentionally make every
  implementation task use it too. Model choice needs a separate decision at assignment time.
- Of 100 sampled lessons, 60 were open and 12 closed as duplicates. Conversion work dominated the sample.
  Two groups of ten merged PRs each averaged 0.3 failed CI runs per PR. Local review measurements were incomplete.
  These observations do not establish which workflow improves outcomes.
- The inspected GitHub configuration required ten checks and zero approvals. New Codex and shared skill paths had
  weaker write restrictions than Claude settings. Verify current protections before loading new instructions.
  Review [earlier adoption research](../../reviews/2026-11-18-overnameplan-agentic.md) and [the review of assumptions](../../reviews/2026-12-01-solidificeren.md).

## From a short request to working software

The session receiving the request remains the orchestrator and the user's single point of contact. The user decides
product outcomes and trade-offs. The orchestrator challenges assumptions, verifies critical facts, selects expertise,
integrates work and demonstrates the outcome. Specialists choose methods within scope. The runtime and CI enforce
the checks they can actually verify. Orchestration adds no permissions.

### Intake, design and delivery

1. **Find the outcome.** Separate the problem, requested solution and assumptions. Check whether configuration,
   an existing feature or a smaller change already solves it. Recommend doing nothing when appropriate.
2. **Follow evidence.** Look up terminology, existing and completed specs, routes, tables, screens, interfaces,
   tests, ADRs and relevant lessons. A read-only explorer may answer a bounded question. Report source locations,
   contradictions and gaps. Verify decisive claims directly.
3. **Ask about decisions.** Bundle only questions whose prerequisites are settled, usually one to three. Give a
   recommendation, consequence and alternative. Record agreed terms and exceptions once. Resolve rights, privacy,
   money, data loss and material product choices with the owner. Continue independent work while waiting.
4. **Select the existing route.** For a bounded fix, capture reproduction, scope and proof, with a failing test
   first for changed behaviour. For full work, update one fitting spec. Split by usable behaviour, name interfaces
   and tests and tackle uncertainty first. Preserve the separate tester for risk work, including light risk work.
5. **Challenge the design.** Try the [Elephant-Goldfish approach](https://github.com/google/elephant-goldfish-model).
   The author retains project context. A fresh reader gets the spec without the chat and identifies decisions a
   builder would have to invent. A source-aware reviewer checks facts against the repository. Use the existing
   spec review where possible. Record unavailable fresh context explicitly. An informal check cannot replace
   formal review.
6. **Resolve gaps.** Fix missing facts in the packet and missing requirements in the spec. Ask only for outstanding
   decisions. Under R-WORK-21, allowed work needs no routine confirmation. Preserve the separate decision PR
   for critical app work and the template's single PR for spec, code and tests under R-WORK-05.
7. **Build and verify.** Choose the smallest sufficient team. Reuse existing code where behaviour and permissions
   match. Justify new abstractions or dependencies with a current need. Preserve validation, accessibility and
   error handling. Follow the existing test, review, CI and merge rules. Demonstrate the user journey and its most
   important exception. Report remaining risks and recovery steps.

**Example.** A request to let managers approve expenses leaves self-approval and manager changes unresolved.
Find the existing relationship first. Recommend excluding self-approval and ask who substitutes. If the owner
chooses the current manager, test a reassignment while an approval screen is open. The previous manager must
be refused without a state change. The new manager must succeed. Reuse the screen if possible and verify the
current relationship on the server. A generic workflow engine would need a separate justification.

### Product security and design

For changes to permissions, sensitive data, integrations or trust boundaries, record the asset, possible misuse,
control and positive and negative tests alongside the ACs. Use [OWASP threat modeling](https://owasp.org/www-community/Threat_Modeling)
and relevant [ASVS](https://github.com/OWASP/ASVS) requirements. Reuse the [security review](../../../.claude/skills/security-review/SKILL.md)
and existing checks for ownership, database isolation, authentication, sessions, secrets, audit and rate limits.

Agree on the primary task and visual direction per app. Show two variants for consequential choices. Use the
[existing catalogue](../../design-system-catalogue.md) and [screen workflow](../../../.claude/skills/nieuw-scherm/SKILL.md).
Propose a missing variant before adding a second component family. Compare the same task and content across designs.
Observe wrong turns, completion time, explanations needed and user preference. Check hierarchy, copy, keyboard,
focus, contrast and loading, empty, error and success states. Keep axe and screenshots at 375 and 1280 px.
Mark visual review incomplete when images are absent.

| Optional source | Test in isolation |
|---|---|
| [Astryx](https://github.com/meta/astryx) | Study component discovery and examples. Keep the current kit and avoid automatic edits to startup instructions. |
| [Hallmark](https://github.com/Nutlope/hallmark) | Explore a visual identity when the app lacks one. |
| [Unslop](https://github.com/heydamir/unslop) and [Vercel guidelines](https://github.com/vercel-labs/agent-skills/tree/main/skills/web-design-guidelines) | Review hierarchy, decoration, usability and wording. Keep the reviewer read-only. |
| [21st MCP](https://github.com/21st-dev/magic-mcp) | Default off. Require approved data handling, licensing, read-only access and version pinning under R-SEC-09. |
| [Hairline](https://github.com/lucasmarkes/hairline) | Consider illustrations only for a specific need. Test without motion or a pointer. |

## Context, handover and delegation

Keep requirements and tests in Git. Produce temporary packets outside Git per task and role. Begin with a hand-built
packet on a clean commit. Compare it with R-WORK-14 before automating anything.

| Packet field | Minimum useful content |
|---|---|
| Identity | Task, attempt, role, base and work commits, spec, policy, generator and context profile versions |
| Assignment | Goal, scope, ACs, prior decisions, dependencies, permitted paths, forbidden actions, stop conditions and checks |
| Sources | Exact critical excerpts, relevant symbols, one working example, verified lessons, omissions and paths to more detail |
| Return | Changed files, checks actually run, failures, open risks, missing facts and the next concrete action |

Use Git, TypeScript definitions, references and imports plus the [facts command](../../../scripts/kit/feiten.mjs)
to locate the contract, implementation and tests. Give testers requirements and fixtures, developers interfaces and
examples, reviewers the original criteria and actual diff. Deduplicate logs and search results while retaining errors,
counts, exit codes and originals. Keep security rules, evidence and exact requirements intact. Reserve space for
tools and verification. Split the task if mandatory context does not fit.

The [review packet](../../../scripts/kit/reviewpakket.mjs) covers committed changes and warns about a dirty tree.
Block claims of complete handover on a mismatch. Test changed and untracked files separately before supporting them,
including safe transfer of actual changes between machines. Regenerate stale material after a changed commit,
policy, spec or integration. The same inputs should produce the same packet.

Keep one compact task overview derived from decisions and results. Track one active lead, owners, dependencies,
status, commit, evidence, remaining time and cost, and next action. Aim for at most 15 lines per return with
`DONE`, `DONE_WITH_CONCERNS`, `NEEDS_CONTEXT` or `BLOCKED`. Retain the full evidence separately. A worker
names the exact missing fact and why it matters. Pause affected tasks on conflict, refresh dependent packets and
ignore late results from superseded attempts. Transfer leadership explicitly when resuming.

### Staffing and model choice

1. Work within the lead session for bounded or tightly coupled tasks. Preserve mandatory independent controls.
2. Delegate a verifiable question or task to a specialist when the benefit justifies setup and review.
3. Parallelize independent tasks only after interfaces are stable. Assign one writer per scope, agree integration
   order and rerun the complete scenario. Collaboration across runtimes defaults to off.
4. Defer subordinate teams beyond this plan. A future trial requires a lead able to start, inspect, direct,
   pause, resume, cancel, collect and close one subordinate level with expiring rights and bounded resources.

Select role, expertise, runtime and model separately. Two developers can use different profiles. Prefer scripts
for facts and status, a light profile for extraction, a strong one for intake and complex planning, a mid-range
profile for routine coding and tests, and a reviewer qualified for the risk. Configure models by task type.
Filter by data policy, permissions, isolation, context and measured ability before optimizing cost and latency.
Record actual model, version and effort where available. Separate subscription quotas from API prices.

Diagnose missing context before escalating to a stronger model. Qualify local models gradually on equivalent tasks.
Never silently send local data to an external provider or grant additional rights on a model change.

## Maintain skills centrally

Keep candidate ideas outside agent discovery paths. Start with a small versioned catalogue and one source per
active capability using the [Agent Skills format](https://github.com/agentskills/agentskills). Adapters expose only
the relevant descriptions and load details on demand. Share process rules across runtimes. Keep native tool,
permission, hook and context integration in the adapters.

| Category | Management |
|---|---|
| Reference | Record source, insight, applicability and rejection reason. No installation or startup cost. |
| Approved skill | Record ID, purpose, maintainer, revision, licence, triggers, exclusions, roles, runtimes, permissions, output, test and previous safe version. |
| Executable dependency | Also pin integrity, audit network and data flows and define isolation and fallback. Include scripts bundled with skills. |

Start with a demonstrated problem. Compare the incumbent with an unchanged upstream skill. Adapt only paths or
calling conventions where possible. Write a small local method when process rules clash. A fork needs an owner,
attribution and a maintenance case. Compare installation, operation, updates, removal and distribution costs.
Activate one lead method per responsibility. Retire duplicated instructions when replacing it.

| Responsibility | Proposed comparison |
|---|---|
| Intake | Use [Pocock's decision rounds](https://github.com/mattpocock/skills/tree/main/skills/productivity/grilling) and [brainstorming](https://github.com/obra/superpowers/tree/main/skills/brainstorming). Keep delegation and approvals under local rules. |
| Planning | Try [Superpowers task structure](https://github.com/obra/superpowers/tree/main/skills/writing-plans). Compare [OpenSpec](https://github.com/Fission-AI/OpenSpec) for changed behaviour and [Spec Kit](https://github.com/github/spec-kit) for task generation only where duplication costs time. Keep one authoritative spec. |
| Handover | Take source references and freshness checks from [handoff](https://github.com/mattpocock/skills/tree/main/skills/productivity/handoff). |
| Debugging | Use [root cause analysis](https://github.com/obra/superpowers/tree/main/skills/systematic-debugging). Its three-failure guidance conflicts with the two-attempt rule. Preserve ADR 0105 and existing exceptions. |
| Security | Evaluate [Trail of Bits](https://github.com/trailofbits/skills) design checks, property-based tests and spec compliance separately. |
| Runtime maintenance | Use [Claude Code Setup](https://github.com/anthropics/claude-plugins-official/tree/main/plugins/claude-code-setup) for read-only advice. Consider [Codex Security](https://github.com/openai/codex-security/blob/main/docs/agent-workflows.md) and [Claude guidance](https://github.com/anthropics/claude-plugins-official/tree/main/plugins/security-guidance) only after cost and data review. |

**Conflict handling.** Security and project policy bound the approved task. The workflow assigns roles and scope.
Skills and lessons advise within those limits. Drop conflicting optional instructions. If mandatory rules clash,
pause affected work and present both sources and consequences to the decision maker. Recompute required checks
against the actual diff. A screen change that expands rights requires risk controls even if intake missed it.

**Enforcement.** Protect auto-loaded paths, scripts, model profiles and evaluation rules. Inspect candidates
outside discovery paths. Treat web pages, issues, lessons and reports as data. Enforce file, network and credential
limits outside the model. A worktree alone provides no isolation. Test refusal with synthetic data. Keep secrets,
production records and transcripts out of packets and telemetry. A skill invocation proves no outcome.

Under R-WORK-23 and R-ROLE-05, a fresh informal agent provides advice. Record reviewer, context, effective rights,
commit and evidence. The owner reviews if no formal reviewer is available and also reviews critical work.
Only the authorized Claude Code lead currently has agent merge rights within existing limits. Preserve CI and owner
paths. Allow optional generation, learning retrieval, compression, routing and delegation to be disabled separately.
Fall back to the existing permitted path or stop if unavailable. Mandatory checks remain active.

**Updates.** At release time, compare pinned revisions for active components and a small watchlist. Ask an agent
to assess relevant changes only. Consider monthly checks only if useful. Evaluate security alerts immediately.
Disable unsafe options, identify affected releases and restore the last safe version or block the feature.
Never load upstream changes automatically. Ship through numbered template releases with a changelog and app update
PR. Surface local differences before overwriting. Test discovery, permissions, outcomes and rollback. Track manual
minutes per release and unactionable alerts. Drop unproductive watchlist entries while retaining security monitoring.

## Two learning loops

1. **Reuse a solution.** Capture the signal, failed attempt, working fix, likely cause, role, evidence and limits.
   Verify independently before reuse. Search by task, path, symbol and error, including closed duplicates and
   comments. Return at most three verified matches initially. Record helpful, irrelevant and harmful results.
   Invalidate stale advice and withdraw harmful lessons. Keep app knowledge local and share only sanitized generic
   lessons. In [#1378](https://github.com/BramLambertJansen/template/issues/1378), a closed duplicate of
   [#1230](https://github.com/BramLambertJansen/template/issues/1230), a comment held a useful search method.
   Test whether searching several distinctive old output fragments catches stale documentation on an unseen task.
2. **Improve the process.** Locate the earliest preventable cause. A missing business rule points to intake, an
   omitted interface to packet selection, and a repeated implementation mistake to tests or tooling. Compare one
   change against the prior version on matching and counterexample tasks. Require independent evaluation. Promote
   stable knowledge to a test, type, check, example or skill and remove redundant reminders. Lessons cannot change
   permissions or scoring. Use [Agent Skills evaluation](https://agentskills.io/skill-creation/evaluating-skills)
   and [skill-creator](https://github.com/anthropics/skills/tree/main/skills/skill-creator) during maintenance.

## Delivery sequence

Retain stable IDs. Table order reflects dependencies. Use small reversible PRs after the priority decision.

| ID | Deliverable | Evidence and stop condition | Upkeep |
|---|---|---|---|
| WP0 | After conversion and D7, freeze one reference commit, permissions, baseline and expected outcomes per runtime. | Reproduce the reference before claiming improvement. | Low |
| WP1 | Inventory active methods, protect loaded paths and test routing and rollback. | Refuse unknown roles, unsafe inputs and conflicting updates. No external execution without isolation. | Medium |
| WP3 | Compare intake, fresh reading and manual handover separately. | Detect a missing reassignment rule and resume correctly without extra steps on a light fix. | Low |
| WP2 | Improve discovery only where WP3 exposes search friction. | Reach the right sources sooner without missing contracts. Stop if current tools suffice. | Low to medium |
| WP4 | After WP3 and optionally WP2, automate useful selection and remove duplicate reading. | Reproduce packets, reject stale evidence and resume safely. Keep manual handover if automation adds no value. | Medium |
| WP5 | Collect observations from WP0. After WP3 test one reusable solution and one intake improvement. | Help on an unseen case with no misleading advice on a counterexample. | Low |
| WP6 | Test model profiles once handover works. Evaluate optional tools independently. | Qualify by task type. Optional experiments cannot hold up the first release. | Medium per tool |
| WP7 | From WP1 compare Claude Code and Codex separately. Package verified capabilities and limits. | Test handover, denied actions, outages and rollback. Qualify local models and cross-runtime cooperation separately. | Medium |

### Evaluation and release

Before ST-09, use isolated template cases with synthetic data. Cover eight scenarios: an incomplete request,
a light fix, a change to an existing spec, a UI change, a permission change, interrupted work, a recurring error
and an update conflict. Reserve unseen variants. Expand to about thirty representative cases if early results
warrant it. Small samples can expose regressions but cannot guarantee equivalence.

Start WP3 with two fresh sessions on the same clean commit. Compare current R-WORK-14 handover with a manual
packet. Hold the model, permissions and mandatory reading constant. Ask both to state the goal, next edit and
missing evidence and finish the task. Count preparation too. Defer automation if essential requirements disappear,
resumption is unsafe or total effort fails to improve.

Change one variable at a time. Record actual input, output and cache use where available, time to first useful
source, repeated reads, avoidable questions, late decisions, missed defects, recovery rounds, integration time,
cost and elapsed time per accepted task. Include failed attempts and all agents. Report unknowns by runtime.
Initial hypotheses are 30% less context and 50% less rereading. Set minimum gains and acceptable overhead in advance.
Follow ADR 0107 where applicable, including three runs before and after instruction changes. Follow ADR 0106 for
time-limited shadow checks. Preserve hard security checks. Reject lost controls, unauthorized actions or new
critical misses regardless of averages. Keep the existing route if evidence is insufficient.

- Compare Git and TypeScript with [Serena](https://github.com/oraios/serena) and [Aider](https://github.com/Aider-AI/aider).
  Test [Repomix](https://github.com/yamadashy/repomix) for selected inputs only. Compare raw logs separately with
  [RTK](https://github.com/rtk-ai/rtk) and [Headroom](https://github.com/headroomlabs-ai/headroom). Preserve the
  same diagnosis and verification. Compare lesson retrieval with [Compound Engineering](https://github.com/EveryInc/compound-engineering-plugin).
- Compare the current workflow, local simplicity guidance and the pinned [Ponytail](https://github.com/DietrichGebert/ponytail)
  development skill without its PR workflow. Include a follow-up change by a fresh developer. Blind the reviewer
  to the variant and compare readability, duplication, dependencies and effort. Code size is descriptive only.
- Start delegation trials at levels 1 and 2. Prefer the simpler route when gains are uncertain. Defer a custom
  runtime, knowledge database, dashboard, central proxy and nested teams. Use [AGENTBench](https://github.com/eth-sri/agentbench)
  and [SkillsBench](https://github.com/benchflow-ai/skillsbench) as evaluation references.

**Ready for ST-09** when selected runtimes demonstrate intake, safe resumption, one useful verified lesson,
mandatory evidence and rollback. Publish remaining manual steps. Then build a real app in a separate repository
with owner-scoped data and an admin operation. Test denied access. Apply a real template release via PR and check
that app code and settings survive. Record manual work and unexpected conflicts. Return generic lessons only.

## Decisions for triage

Start with D7 through D10. Record the decision, date, evidence and owner next to each ID. Move accepted rules
through the existing ADR or specification process and link back to the authoritative source.

| ID | Question | Proposed direction |
|---|---|---|
| D7 | How should sequencing change? | After translation, reconcile the roadmap and applicable ADRs before framework work. Bound the effort by the release criteria above, then run ST-09. |
| D8 | Who maintains the selection? | One template maintainer. The owner decides policy, permissions and exceptions. |
| D9 | What can we retire? | Compare intake and handover first. Require equivalent evidence before replacing an incumbent. |
| D10 | What maintenance is affordable? | Assign a time budget and owner. Start with release checks and immediate security triage. |
| D1 | Which choices require the user? | Ask only unresolved material questions. Preserve formal decision rules. |
| D2 | Which reads can packets replace? | Prove coverage and review R-WORK-01, 14, 20 and 21 together before changing obligations. |
| D3 | Where do validated solutions live? | Start with small versioned project records and a derived index. |
| D4 | When is a runtime equivalent? | Verify isolation, review and evidence provenance. Revisit ADR 0093 before granting rights. |
| D5 | What improvement justifies adoption? | Specify failure, minimum gain and tolerable overhead per WP0 case, including maintenance. |
| D6 | When may the lead delegate? | Start with direct work or one bounded assignment and set cost and time limits before comparison. |
