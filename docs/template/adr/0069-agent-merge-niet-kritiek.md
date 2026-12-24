# 0069 — The main session merges non-critical work itself

Status: accepted

Revised: 2026-11-03 (#456): punt 3 (Codex-voorwaarde drieledig, omvanggrens `agentMerge.maxRegels`), punt 5
(steekproef, terugval, overgang), Gevolgen en Meten; versoepelt de Codex-voorwaarde; uitwerking in
spec
Revised: 2026-11-03 (#468): punt 3 (een 👀 van Codex of een review die nog bezig is, telt als spoor en houdt de merge tegen),
punt 5 (overgang) en Gevolgen; verscherpt de Codex-voorwaarde; uitwerking in spec
Revised: 2026-11-03 (#473): punt 3, bytegrens `agentMerge.maxBytes` naast `maxRegels`; verscherpt de omvanggrens;
uitwerking in spec agent-merge-bytegrens (vervallen)
Revised: 2026-11-04 (#535): gewijzigd door [0079](0079-een-padtabel.md) punt 1, `agentMerge.toegestaan` en
`agentMerge.kritiek` worden de kolom `besluit` van de padtabel (`agent` of strenger); de uitslag per pad blijft gelijk
Revised: 2026-11-05 (#568): punt 3 en 5, Alternatieven, Gevolgen en Meten; versoepelt de Codex-voorwaarde: ze vervalt,
met `agentMerge.codex`, ook als Codex wél reviewt; elke agent-merge is een steekproef (leerpunt #562: Codex is geen
vereiste); uitwerking in
spec agent-merge-niet-kritiek (vervallen), AC-7 tot en met AC-10
Revised: 2026-11-12 (#696): door ADR 0089 punt 2, 3 en 5, punt 1, 2 en 3 worden: geen pad van een code-eigenaar geraakt en checks groen; de lijst uit de padtabel wordt `CODEOWNERS`, de job `agent-merge` en de inhoudstoets van `pnpm pr:merge` verdwijnen, de omvanggrens en het reviewcommentaar op de head vervallen als check (de review blijft een werkafspraak)
Revised: 2026-11-14 (#713): ingekort tot wat nog geldt na ADR 0089; de puntnummers zijn ongewijzigd, de oude tekst staat in git
Revised: 2026-11-18 (#781): punt 3, het script merget alleen als op `main` een ruleset met review van een code-eigenaar actief is die wie het draait niet kan passeren, en `CODEOWNERS` geen fouten heeft; verscherpt (spec templateregime AC-14)
Revised: 2026-11-18 (#796): gewijzigd door [0093](0093-agent-onder-eigenaaraccount.md) punt 2, 3 en 5, punt 1, 2 en 3 worden: de PR raakt geen beschermd pad volgens de padtabel op `main` (de padtoets van het script) en de checks zijn groen; de controle op de ruleset en `CODEOWNERS` uit de vorige regel vervalt; punt 4 en 5 vervallen niet meer met ADR 0089 punt 9
Revised: 2026-11-18: aangevuld door [0098](0098-botgesprekken-sluiten.md) punt 4 en 7, punt 4: dezelfde ankertoets laat de hoofdsessie ook `pnpm pr:resolve <nr>` draaien (botgesprekken sluiten, geen merge-route); `pnpm pr:merge` blijft de enige route om samen te voegen
Revised: 2026-11-19: verwijzingen naar verwijderde documenten wijzen naar de opvolger of zijn weg (spec vervallen-documenten-weg)
Revised: 2026-11-21: gewijzigd door [0102](0102-pr-log-buiten-de-sandbox.md) punt 2, punt 4: de ankertoets zonder de modus laat de hoofdsessie ook `pnpm pr:log <nr>` draaien (alleen lezen, geen merge-route)
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision
Revised: 2026-12-18: changed by [0119](0119-pr-snapshot-outside-the-sandbox.md) point 3, point 4: the anchor check without the mode also lets the main session run `pnpm pr:snapshot <nr>` (writes only the two generated schema files, no merge route)
Revised: 2026-12-22: changed by [0120](0120-one-github-route.md) point 4, point 4: the anchor check is hardened (no git data of the worktree is trusted)
and also holds from a registered worktree root
Revised: 2026-12-22: changed by [0120](0120-one-github-route.md) points 1 and 3, points 3 and 4: `pnpm pr:merge` also refuses while a review thread is
neither answered nor outdated, and `pnpm pr:reply` replaces the close script under the same anchor check
Revised: 2026-12-24: by [0129](0129-land-own-skills.md), point 1: the main session also lands text changes of nine skills under `.claude/`

Changes [0046](0046-werkstraat-en-beslisroute.md) points 30, 31, 33, 34 and 35, the sentence "automatic agent merges are dropped" from
[0057](0057-risicogestuurde-werkstraat.md), in [0064](0064-leesbudget-per-laag.md) "as soon as the GitHub App exists" (R-DOC-09) and in
[0068](0068-samenhang-checks-en-rollen.md) point 3 the owner merge as the boundary; supplements
[0062](0062-spec-en-bouw-in-een-pr.md). Threshold: A3 (widening permissions). Worked out in:
[spec agent-samenvoegen](../specs/agent-samenvoegen.md), agent-samenvoegen/AC-8 to agent-samenvoegen/AC-11.

## Context

The owner wants an agent to merge work itself if it is not critical and the agent cannot break it (task of 3 November
2026). Until then only the owner merged, even a small fix with green CI and a clean review. That costs a waiting moment per
PR and scales with the owner's time, not with the output (same argument as 0068 point 5).

When this decision was made, the agent worked under the owner's account and GitHub could not tell an agent merge from an
owner merge. The boundary between critical and non-critical therefore lay with the merge script and the role gate, with an
allowed list, its own CI job and a size limit. Since 0089 the agent has a GitHub App and GitHub guards the boundary:
a path of a code owner requires its review.

## Decision

1. **What the agent may merge.** A PR that touches no path of a code owner (0089 point 3: `CODEOWNERS` follows the path table in
   `.claude/gates.json`). Every PR with a spec, ADR, test, `src/core`, script, hook, workflow or agent instruction is therefore merged by the
   owner. *Why an allowed list and not a deny list:* "cannot break it" cannot be closed as a deny list;
   every new config file that a tool loads automatically would slip through. In `CODEOWNERS` therefore everything first gets the
   owner and only the paths with decision `agent` are released. In case of doubt, critical.
2. *(withdrawn, see 0089 point 5)* The job `agent-merge` and the diff guard no longer exist; the judgement is the review of the
   code owner that the ruleset demands.
3. **Merge only via `pnpm pr:merge <nr>`.** The script reads everything via the GitHub API and merges (squash, with the head SHA
   as a condition) only if: the mode `merge` in `.claude/gates.json` at the head of `main` is `"niet-kritiek"` (missing or
   unreadable: `"eigenaar"`); the PR is open, not a draft, base `main`, head in the same repository and equal to the local `HEAD`;
   every check from `requiredChecks` is `success` on the head SHA; the latest result of `requiredChecks` at the head of `main`
   is green; on `main` an active ruleset with review by a code owner is in place that whoever runs the script cannot bypass,
   and `CODEOWNERS` has no errors (unreadable counts as no; spec templateregime AC-14); and the lesson rule of 0078 point 2
   gives no reason to wait. The content check, the size limit, the requirement that the
   PR contains the head of `main` and the review comment on the head have been dropped as a check (0089 point 5 and Consequences); the review
   by a fresh reviewer before the push stays a working agreement. *Why:* every condition covers its own failure mode: wrong PR
   or SHA, red CI, building on a red `main`, a repo where GitHub does not enforce the review of a code owner. Accepted risk: a PR that lags behind can make `main` red after the merge; the
   agent follows the CI on `main` after the merge.
4. **All other merge routes stay closed, and only in Claude Code.** `gh pr merge`, `gh api …/merge`, auto-merge,
   MCP merge and merging by a subagent stay refused for every role (role gate and deny rules in `.claude/settings.json`).
   The role gate allows the main session `pnpm pr:merge <nr>` without a prompt, only if on disk the script, its imports and the
   files that determine what `pnpm` runs are equal to the anchor on `main`. If the role gate fails open, the main session gets
   a prompt. *Why:* one narrow route can be tested; a modified script on one's own branch may not grant itself a right.
   This lapses with the identity rules of the role gate (0089 point 9); after that `pnpm pr:merge` is convenience and GitHub the boundary.
5. **The owner keeps the switch.** The mode is `"eigenaar"` by default; switching back is one line in a protected
   file. After every agent merge the agent reports PR and SHA in the thread, with the word "steekproef" (`pr:merge` prints that line);
   the owner checks the first ten afterwards and then says whether the message stays. The agent repairs an error with a
   revert PR. Fallback: after a revert of an agent merge, one red `main` caused by an
   agent merge or an agent merge that afterwards turns out critical, the main session merges nothing more via `pr:merge`, opens a PR that
   sets `merge` to `"eigenaar"` and reports that, and this decision is revised; only after a decision by the owner does it continue. Sample check and fallback are
   conventions, not a check. The switch lapses with 0089 point 9; after that the owner sets one required approval if needed.
6. *(withdrawn: the build PR has been merged)*

## Alternatives

- **Text only ("merge if it is not critical"):** the agent then chooses itself. Rejected.
- **Deny list:** a new config file slips through. Rejected in favour of the allowed list.
- **Auto-merge after green, or a label or comment as approval:** the agent sets it itself, and it does not look at content. Rejected.
- **A workflow that merges itself:** gives the Actions token write access (against R-REPO-02). Rejected.
- **An external reviewer (Codex) as a condition:** autonomy then depends on a paid service and stops when the credit
  runs out. Rejected; an app that wants this records it in its own app ADR.
- **Wider (`src/core` outside auth):** then an agent merges template code that every app inherits. Not now.

## Consequences

- Light work in app code and ordinary docs goes to `main` without a waiting moment. In the template most work falls under paths
  of the code owner and stays with the owner; in an app most of the light fixes are agent-mergeable.
- Residual risk: the fresh reviewer is the only reader of the substance in an agent merge; an error it misses, the owner only sees
  in the sample check or after a red `main`.
- Measure (0046 point 36): number of agent merges, reverts of them and red `main` after an agent merge.
