# 0091 — The effect check is dropped; the check in advance and the review by code owners stay

Status: accepted

Revised: 2026-11-18 (#796): gewijzigd door [0093](0093-agent-onder-eigenaaraccount.md) punt 2 en 6, punt 5 vervalt: de identiteitsregels van het rolhek blijven en er komt geen bypass; in Context en Gevolgen is de review van een code-eigenaar geen grens meer, het mergescript houdt een beschermd pad tegen (vangnet)
Revised: 2026-11-19: punt 3, gewijzigd door [0099](0099-rolhek-leeslijst-ruimer.md): voor lezen wordt de toets vooraf ruimer (de leeslijst van de reviewer, en de vangnetten op de mergescriptnaam en op `gh` in tekst wijken voor een zeker gelezen lezer); voor schrijven geldt punt 3, behalve dat architect en hoofdsessie de inhoud van een vervallen spec mogen wijzigen (0099 punt 4, OV-2)
Revised: 2026-11-19: verwijzingen naar verwijderde documenten wijzen naar de opvolger of zijn weg (spec vervallen-documenten-weg); punt 3: de spec is verwijderd in plaats van naar `vervallen` gezet
Revised: 2026-11-22: gewijzigd door 0106 (deleted, see the line of 2026-12-20) punt 3, 5 en 7: het bezwaar onder Alternatieven tegen alleen loggen geldt niet voor een nieuwe controle met een vooraf genoemde drempel, een tijdgrens en een verplicht besluit; punt 1 blijft voor de effecttoets, die niet terugkomt
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision
Revised: 2026-12-20: shadow mode is removed and ADR 0106 deleted ([spec schaduwmodus-weg](../specs/schaduwmodus-weg.md)); the change of 2026-11-22 lapses and the objection to only logging under Alternatives applies again

Changes [0071](0071-rolhek-vooraf-vaste-lijst.md) points 3, 4 and
6, [0083](0083-bewaking-met-minder-wrijving.md) point 2, [0084](0084-sandbox-afscherming-geen-effect.md) (only the
placeholders for `pr:verify` stay) and [0089](0089-templateregime.md) points 9 and 10. Threshold: A3 (a check is dropped).
Decision of the owner, 2026-11-12.

## Context

The role gate checks a write action by a subagent twice: beforehand on the text of the command, and afterwards on what changed on
disk (the effect check). The check afterwards does not know who changed something, only that it changed while
a subagent was running. A branch switch or move by the main session, a command by the owner in a terminal of their own,
the editor and placeholders of the sandbox were therefore attributed to a subagent. On 12 November 2026 the check gave, in one
session, well over 340 reports, none of which was a violation; lessons #642 and #674 describe the same. Every report blocked
the Stop hook, `pnpm pr:verify` and `pnpm pr:merge` until someone dismissed it.

Since ADR 0089 GitHub requires the review of a code owner on every protected path. `.github/CODEOWNERS` names the test files
(`**/*.test.*`, `/test/`, `/e2e/`, `/db/tests/`), `src/core`, migrations, scripts, hooks, workflows, the rulebook, ADRs and specs.

## Decision

1. **The effect check is dropped**, with the open list, the shadow mode for the main session, `pnpm rolhek:overnemen` and the check
   on that list in the Stop hook, `pnpm pr:verify` and `pnpm pr:merge`.
2. **What stays:** the check in advance on Bash, Edit and Write, the write access per role from the path table, the identity rules, the
   check on self-loading paths, the other Stop checks, and in `pnpm pr:verify` the check for a clean worktree with the
   exception for placeholders of the sandbox.
3. **The check in advance is not stripped down further.** The third step of the shrink plan is dropped: without a check
   afterwards, the check in advance is the only thing that stops a write action outside the role before the PR. What of the shrink plan has been
   built (the fixed list beforehand, the corpus, the self-loading paths) stays in code and tests, with the ACs in
   [spec rolhek-vooraf](../specs/rolhek-vooraf.md).
4. **Order.** First the logic and the calls go and the entry file of the hook stays as an empty stub, so that
   a worktree with the old `.claude/settings.json` does not fail closed. Then the owner removes the calls from
   `.claude/settings.json` and the stub disappears. Until then the role gate refuses every command that
   starts `pnpm rolhek:overnemen`, for every role: that pattern is still outside the sandbox in `.claude/settings.json` and the script
   no longer exists.
5. ADR 0089 points 9 and 10: the effect check does not wait for the identity of the agent; the identity rules of the role gate and the
   bypass do wait for it.

## Alternatives

- **Only letting `pnpm pr:verify` look at its own worktree:** a sticking plaster; the false reports within the session remain.
- **Letting the check only log, without blocking:** removes the friction, but leaves code in place whose
  reports nobody reads until it goes wrong.
- **Teaching the check who wrote:** requires tracking per process what it writes; that is more machinery than it catches.

## Consequences

- Accepted risk: a subagent that gets around the check in advance (an interpreter or its own script, a program that the check does not
  know as writing, a path that is only known at execution, a background process) no longer stands out automatically. On a
  protected path the review by the code owner stops the merge. In app code under `src/` outside `src/core` and in ordinary
  docs only the review of the diff still sees it (R-WORK-11).
- The directory `rolhek-effect` in the git directory of an existing checkout no longer has a function; the owner deletes it.
- R-ROLE-09, R-ROLE-10, R-ROLE-11 and R-REPO-01 follow this ADR; the placeholders are in [spec sandbox-plaatshouders](../specs/sandbox-plaatshouders.md).
- Acceptance criteria of built specs that name the effect check as a means are dropped for that part:
  `samenhang-checks-rollen` AC-4 (refusal "via de toets op effect"; the refusal beforehand stays), `bewaking-zichtbaar` (the
  message no longer names the effect check) and `specarchief-en-bouwvorm` (the archive check afterwards).
- Three process criteria without a test (`kooi` AC-9, `tests-naar-vermogen` AC-9 and AC-10) are now listed as a known deviation in
  `.kit/baseline.json`: `check-docs` found them by chance via a name in a deleted test file.
