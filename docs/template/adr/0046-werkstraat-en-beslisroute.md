# 0046 — Workflow and decision route

Status: accepted

Revised: 2026-10-30 (#385): task mandate and gate label are withdrawn ([0063](0063-compacte-kennisbasis-en-lichtere-werkstraat.md));
removed in points 5, 7, 8, 9, 11 and 15.
Revised: 2026-11-03 (#469): changed by [0054](0054-gebouwd-in-de-bouw-pr.md) points 5, 6 and 10;
[0056](0056-functionele-ui-in-een-pr.md) points 8–9 and 12–15; [0057](0057-risicogestuurde-werkstraat.md) the fixed
role order; [0062](0062-spec-en-bouw-in-een-pr.md) points 5, 10, 12, 14 and 15; [0069](0069-agent-merge-niet-kritiek.md)
points 30, 31, 33, 34 and 35; [0074](0074-herziene-adr-punten-gemarkeerd.md) point 2
Revised: 2026-11-04 (#535): changed by [0079](0079-een-padtabel.md) points 27 and 28, the list `voorReview` becomes the
column `schrijven` of the path table in `.claude/gates.json` (what belongs in it stays the same), and CODEOWNERS follows the derived
gates plus `jsonGates`
Revised: 2026-11-05 (#541): changed by [0080](0080-specarchief-en-bouwvorm.md) points 5 and 10, a built spec gets new
ACs with `(nog niet gebouwd)` in a decision PR, and `gebouwd` names only the PR (`# #<PR>`), without a validated SHA
Revised: 2026-11-12 (#692): by ADR 0089 points 1–3, in the template partly: point 2, lapses: A4 and the revision route; stays: never back to `voorgesteld`, the strict status rule; point 5, lapses: the decision PR without code; stays: the allowed transitions; point 6, lapses: the local A4 refusal, only for architect and main session in maintenance mode and only for the cases from spec templateregime AC-10; stays: only architect and main session write an owner status; point 10, lapses: after that only status lines may change; stays: the build proof; points 12 and 15 (a third lane `template` is added)
Revised: 2026-11-12 (#696): by ADR 0089 points 2, 5, 8 and 9, the previous line lapses: no light regime and no lane `template`; as soon as the GitHub App is proven, `check-document-status` disappears and points 2, 5, 10, 12 and 15 become conventions that the owner decides with their approval on the PR; point 6, the role gate keeps the write access per role and loses its A4 logic in a later step (ADR 0089 point 9); point 31, who merges follows `CODEOWNERS` and the ruleset
Revised: 2026-11-12 (#703): point 1, architect in the template on request; point 18, model per spec lapses; no decision PR in the template (ADR 0090 points 1, 4 and 5)
Revised: 2026-11-14 (#713): shortened to what still applies; an overtaken point is one line with the place where it is now, the point numbers are unchanged, the old text is in git
Revised: 2026-11-17 (#778): Consequences, the role gate fails closed on a fault (R-ROLE-09) and stays a safety net, not a boundary (R-ROLE-10); it said "fail-open"
Revised: 2026-11-18 (#805): changed by [0095](0095-gebouwd-zonder-pr-nummer.md) points 1, 3 and 7, point 6: the developer
no longer writes `gebouwd`; point 10: `status: gebouwd` without a PR number in the build PR, `pnpm docs:status` lapses
Revised: 2026-11-19: point 6, changed by [0099](0099-rolhek-leeslijst-ruimer.md): only architect and main session also change the content of a withdrawn spec (the status stays `vervallen`); a withdrawn ADR stays unchangeable (point 2)
Revised: 2026-11-19: point 2: a withdrawn or superseded ADR does not change in an app; in the template it disappears and `check-docs` refuses it (R-CI-05, R-CI-06, spec vervallen-documenten-weg)
Revised: 2026-11-22: changed by [0104](0104-gebouwd-uit-ac-dekking.md) points 2, 5 and 7, points 5 and 6: `gebouwd` is no longer a status that anyone writes; point 10: a spec is built as soon as every live AC has a test on `main`; applies from the build PR
Revised: 2026-11-23 (#927): point 20, the role gate looks in the tip of `origin/main` or the anchor, not in the merge base with HEAD, because an agent can move HEAD; `check:migrations` in CI keeps using the merge base
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Revised: 2026-12-23: P6 and point 37, a workflow change is judged on the retros of real PRs, no measurement before and after (R-PRIN-07, owner decision)
Revised: 2026-12-28: by [0134](0134-issues-instead-of-the-roadmap.md): point 27: the roadmap is gone and with it its place in the list

Supersedes 0025, 0027, 0030 and 0038; takes over the parts of 0029 that still applied through 0038 point 8. Threshold: A4.

## Context

The workflow (framework §8) ran from architect to reviewer; after that, push, PR, CI and status bookkeeping lay with the owner,
who only wants to merge. Each decision cost two or three PRs (proposal, status step, record), while the only real reference point is the
merge by the owner. This ADR bundles the workflow up to the merge, the CI loop and the decision route. Since 0089, GitHub guards
who decides (review by code owners, ruleset), and the template no longer has its own document safeguards, lanes or decision PR.

## Decision

**Principles** (was 0029 P1–P7; owner decision 2026-10-15)

- **P1 Evidence before extension:** no new template capability, rail or meta ADR without an app need, a missed error or measured friction.
- **P2 Rails stay:** never weaken a check, test, hook, RLS rule or type for the sake of autonomy.
- **P3 Prompts only for what takes effect before review:** code that runs on the owner's machine or in CI, and the agent's own instructions and permissions.
- **P4 One round per decision.** **P5 What a check can do is a check:** every acceptance criterion is a test.
- **P6 Judge on real work:** the retros of the next PRs show whether a change to the workflow helped. **P7 One source per
  fact,** which describes how things work now.

**Decision route**

1. **Merge is acceptance** (core of owner decision 2026-10-21). The architect or main session writes an ADR or spec directly with
   the intended status (`geaccepteerd`, `goedgekeurd`, `vervallen`, `vervangen door NNNN`). The merge by the owner is the decision;
   rejecting means closing the PR. `voorgesteld`/`voorstel` only for a deliberately parked proposal. A status does not approve
   itself; content, scope, withdrawal and replacement are owner decisions. Who writes the spec: 0090 point 1.
2. **A4 after 0089 and 0090.** In the template, any PR may rewrite or delete an accepted ADR; in an app, only a decision PR may,
   with a revision line (R-CI-05). No ADR goes back to `voorgesteld`; a withdrawn or superseded ADR does not change in an app,
   and in the template it disappears (R-CI-06, `check-docs`); the status line keeps its strict form. The role gate lets only the
   architect and main session rewrite or delete an accepted ADR. Apart from the refusal of a withdrawn or superseded ADR in the
   template (`check-docs`, R-CI-06), no check tests this (0089 point 5
   and 8): the owner's approval is the decision.
3. **Short ADRs** (core of owner decision). Guideline of one page: context, decision, alternatives, consequences; no line numbers
   and no work instructions (those belong in `docs/`).
4. **Threshold** (core of owner decision). An ADR is needed for A2 (hard to reverse: a migration on existing rows, the roles/RLS
   model, auth or identity, a provider or a new dependency), A3 (widening permissions, or weakening a check, hook or gate), A4
   (changing or superseding an accepted ADR) and, of A1, only a change to the contract between zones. The ADR says which one. A
   stricter check needs no ADR; otherwise it is a rule in `docs/`. The test: "if the two people who decided this
   are gone tomorrow, does everyone else still know why?"
5. **Status transitions.** Allowed: a new document with an owner status; `voorstel`/`voorgesteld` to an owner status; an ADR
   from `geaccepteerd` to `vervangen door NNNN` or `vervallen`; a spec from `goedgekeurd` or `gebouwd`
   to `vervallen`; a spec back to `voorstel` (R-WORK-08). The role gate checks this per role; `check-document-status` no longer
   exists (0089 point 5), so in CI it is an agreement the owner decides with their approval.
6. **Role gate.** Only the architect and main session write an owner status or change the content of an approved spec; other
   roles do not, and they do not write `gebouwd` either (0095 point 7).
7. **Reference point.** Commit order, content after the status and committer do not matter; the reference point is the code owner's review on
   GitHub, with a separate identity for the agent (0089 point 2 and 3).

**Task mandate**

8. **Registry only for `requiredChecks`.** `.claude/decisions.json` on main holds the mandatory checks for `pr:verify`.
   Permissions apply only after the merge; a working version, prompt, label or commit author does not replace that.
9. *(withdrawn, see 0063)*
10. **Built with build evidence.** A spec goes to `gebouwd` with `status: gebouwd`, without a PR number, in the PR with the
    implementation, or by hand in a later PR (0095 point 1 and 3). Built means delivered and checked, not merged or released. ADRs have no `gebouwd`.
11. *(withdrawn, see 0063)* A label does not replace an owner review.

**Mini spec**

12. *(withdrawn, see 0089 point 5 and 0090 point 4)* There are no lanes any more.
13. **Mini spec** (owner decision 2026-10-15). Its own template `docs/specs/_mini.md` with the marker `sjabloon: mini`, for a
    route, a permission or a new table. Migrations only as a new table through `pnpm new:resource`; everything under A2 (existing
    rows, the roles/RLS model, `security definer`) and every change in `src/core` goes through the full template.
14. *(withdrawn, see 0089 point 5)* The route for work with a mini spec is in 0056 and 0062.
15. *(withdrawn, see 0089 point 5)*

**Workflow up to the merge**

16. **Delivery step.** Between reviewer and owner, only by the main session: push the branch, open the PR, CI loop, resolve
    conflicts, final report. Pushing to `main` and force-pushing stay forbidden.
17. **Conflicts through `git merge origin/main`**, never rebase.
18. *(withdrawn, see 0090 point 5)*
19. **Runner.** Runner, host check and fixed runner checks: see [0044](0044-tests-buiten-de-sandbox.md).
20. **A committed migration**, for the role gate, is one that is in the merge base with `origin/main`, as for `check:migrations`.
21. **Merging and force-pushing closed** for every role in the role gate, also `--auto`, `gh api …/merge` and a GraphQL merge,
    except `pnpm pr:merge` (0069 point 3 and 4).
22. **Role gate gaps and MCP.** Test helper files and configs as a gate, hooks with the root from the payload; MCP tools under
    the role gate, with an allowlist `mcpLezen` for read tools.
23. **Proving red for migrations.** The tester proves red with one `pnpm test:db` run; the result is in the PR.
24. **Unfinished stays unfinished.** The developer reports a refusal to the main session with the actual role gate output; the
    main session handles the block or proposes a concrete scope extension. The green requirement of the stop hook gets no
    textual exception; a red or missing check is not a finished task.
25. **CI loop until green.** The main session waits with `pnpm pr:verify <nr> --watch` (SHA, branch, origin GitHub Actions),
    fixes red and repeats, with no fixed number of rounds. Stop and ask if the fix weakens a rule, check, hook or test; the same
    error occurs three times in a row; the cause lies outside the code; or a gate or protected path must change. The reviewer
    sees fixes made after the review again. The loop lives only in the session: no timer, token or credential.
26. **Cleaning up after the merge**, by the main session, only after a confirmed merge: fast-forward main, remove only its own
    branch and worktree; stop at a dirty worktree or unpushed work. Never rebase, `reset --hard`, `--force` or `--delete main`.

**Prompt policy and merging**

27. **Paths that take effect before review** (borderline cases by owner decision 2026-10-15). A subset of the protected paths
    takes effect before the review: (a) tools that run locally or in CI (scripts, CI, hooks, dependencies, environment,
    configs; not app and test code, which run in the runner), (b) the agent's instructions, permissions or hooks, (c) the
    trusted base of checks. The roadmap, ADRs, specs, `docs/nieuwe-app.md`, `src/api`, `src/core`, `deploy/**` and test paths
    do not belong in it. The list is every path with `schrijven` set to `voorReview` or `altijdVragen` in the path table in `.claude/gates.json` (0079).
28. **Prompts.** Outside maintenance mode the role gate asks the main session on a path from point 27; on the other protected
    paths it gives a notice. Command `ask`s, migrations, generated files and existing tests stay unchanged.
    Which Edit rules are `ask` and what subagent roles get on protected paths: [0045](0045-railwerk.md). `CODEOWNERS` follows
    the path table (0089 point 3).
29. *(withdrawn, see 0089 point 5)* The diff guard no longer exists.
30. *(withdrawn, see 0069 point 3 to 5 and 0089)*
31. **Who merges.** The owner, except for a PR without a code owner's path: the main session merges that one through
    `pnpm pr:merge` (0089 point 2 and 3, R-REPO-01).
32. **`src/api/app.ts` and `src/shared/permissions.ts` are not protected paths** (owner decision 2026-10-15; A3). Compensation:
    `defineRoute`, a test per forbidden role and `can()` stay, and the reviewer checks every new or changed permission and route
    (0089 point 8). Weakness: less human review of who may do what.
33. *(withdrawn, see 0089 point 5)*
34. **The hard boundary is GitHub** (owner decision 2026-10-14). The ruleset requires green checks; the agent sets no review or
    label directly.
35. *(withdrawn, see 0089 point 5)*

**Measuring**

36. Per decision: PRs until the final status on main, and lead time; target a median of one PR (baseline: 2 PRs, 2u03m). Per
    session and branch: prompts, refusals, turns, CI rounds and corrections by the owner (every owner message after the task,
    as an upper bound; owner decision 2026-10-15), through fail-open hooks without network and without prompt content or secrets.
37. No baseline measurement and no repeat of it for a workflow change: the retros of the next PRs show whether it helped
    (R-PRIN-07). Revisit at once on one unintended status on main, and when prompts, refusals, blocking findings or
    corrections rise.

**Limit of trust.** Main rests on the code owner's review and the ruleset on GitHub (0089). A role name is no independent
evidence of review. The Claude hooks are runtime-specific; CI and GitHub stay the boundary for other runtimes.

## Alternatives

- **Status step in the web editor or session approval (0029, 0035):** an extra round or machinery without a stronger reference point.
- **Auto-merge after green, or approval through a label or comment:** no moment at which the owner sees the head; the agent can
  set a label or comment itself.
- **Rebase with force-push; a fixed maximum of CI rounds; `gh pr checks --watch`:** rejected.
- **Status, label or agent review as approval; lasting access for every developer:** rejected.
- **Removing protected paths from `CODEOWNERS` for fewer prompts:** rejected (P2), except point 32.

## Consequences

- Work instructions (commands, cleanup steps) are in `docs/operations/agent-doorloop.md` and the skill `opleveren`.
- Residual risks: the reviewer approval is a session artefact; the role gate fails closed on a fault but is a backstop, not a boundary (R-ROLE-09, R-ROLE-10); the owner's token is still in the
  agent environment (0089 point 2 and 9).
