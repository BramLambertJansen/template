# 0068 — One list of required checks, enforcement that exists, roles without contradiction

Status: accepted

Revised: 2026-11-03 (#469): changed by [0069](0069-agent-merge-niet-kritiek.md) point 3
Revised: 2026-11-12 (#696): by ADR 0089 points 2 and 5, point 1, the ruleset demands exactly the checks from `requiredChecks`; point 3, the diff guard disappears instead of becoming mandatory
Revised: 2026-11-16 (#744): shortened to what still applies; the point numbers are unchanged, the old text is in git
Revised: 2026-11-18 (#805): changed by [0095](0095-gebouwd-zonder-pr-nummer.md) points 3 and 7, point 4: the exception
"a status line with valid proof" lapses; Consequences: the `gebouwd` proof of `pnpm docs:status` no longer exists
Revised: 2026-12-01: point 5, only the agent `reviewer` counts as review, an ad-hoc subagent does not (decision B4 of the owner
in the review of 2026-12-01, R-ROLE-05)
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Revised: 2026-12-23: by [0126](0126-three-work-routes.md): point 5 holds for the routes lite, full and ultra

Supplements [0045](0045-railwerk.md), [0057](0057-risicogestuurde-werkstraat.md) and [0062](0062-spec-en-bouw-in-een-pr.md); those still apply.

## Context

The review of main on 2 November 2026 found three kinds of contradiction (C1–C3). When there is a contradiction, agents choose the lightest reading,
and a text that claims enforcement that does not exist makes an agent itself skip a check (R-PRIN-11).

- **C1, required checks.** R-CI-01 and `docs/dod.md` name 4, `requiredChecks` in `.claude/decisions.json` 10 (without
  `check-core`), `scripts/github-ruleset.sh` 11 (with `check-core`). `pnpm pr:verify` reads the registry and can therefore report
  green while the ruleset blocks. That goes against R-PRIN-03 (one source per fact).
- **C2, claimed enforcement.** R-CODE-02 names cognitive complexity 15 under "Enforced by: ESLint", but that rule
  is not in `eslint.config.js`. R-WORK-23, R-ROLE-10, `AGENTS.md` and the "Enforced by" lines of §8 and §9 call the
  diff guard a boundary or enforcement, while it is not a required check (0045: only with the GitHub App).
- **C3, roles.** R-ROLE-01 and `developer.md` forbid the developer to change existing tests, the role gate only reports it.
  R-WORK-07 gives spec content only to the architect, the role gate lets the developer write specs. `new-resource` reports
  in two places that the owner sets the spec to approved, while R-WORK-08 lets the architect set the status and the merge is the decision.
  R-ROLE-05 does not say whether a fresh reviewer subagent counts as independent review; that makes it unclear whether the
  owner must review personally for all full work.

## Decision

1. **`requiredChecks` in `.claude/decisions.json` is the only list of required checks.** `check-core` is added. The
   ruleset script sets exactly that list (with `--zonder-codeql` without the two CodeQL checks), a test checks that, and a test
   checks that every job from `.github/workflows/` is on the list or deliberately not required.
   R-CI-01 and `docs/dod.md` refer to the list instead of listing the required checks.
2. **R-CODE-02 is enforced with the ESLint core rule `complexity` at 15.** That is cyclomatic complexity, not
   cognitive complexity; the text says exactly that. No new dependency. The excesses on main go into the
   existing suppressions (`eslint-suppressions.json`, with `eslint --suppress-rule complexity`). Those count per file:
   in a file with a suppression a new excess only stands out when the count rises. That is the existing
   behaviour of the ratchet for every lint rule and stays so.
3. *(withdrawn, see 0089 point 5)*
4. **The role gate follows the role rules for the developer.** It refuses the developer to create, change, delete or
   rename a spec under `docs/specs/`, and to change an existing test. For a spec the refusal refers to the architect (R-WORK-07) and for a test to
   the main session, which changes it if the spec or task changes the behaviour, or to the tester if it seems wrong
   (R-TEST-02). Exception: restoring a spec to the text on main (the developer does not set `gebouwd`, 0095 point 7).
   Setting a status back to `voorstel` stays,
   as now, with the architect and main session (R-WORK-08). Adding a new test stays free. For the main session, the architect and the tester nothing changes;
   R-ROLE-01 now says so for the main session too (an existing test only according to R-TEST-02, with the reason in the PR).
   `new-resource` names R-WORK-08 in both messages.
5. **A fresh agent `reviewer` counts as independent review**, for light and for full work: clean context, no own
   work in that context, and the role gate lets it only read (R-ROLE-04). An ad-hoc subagent does not count: it is research,
   because it skips the SubagentStop gate of the reviewer (report and runner evidence). For critical work (0062 point 2) the owner also reviews the substance before the merge.
   Self-review never counts, a role name is no review evidence, and nobody claims enforced independence: the role gate is
   a safety net (R-ROLE-10).

## Alternatives

- **Ruleset as the source of the checks:** sits outside the repo and cannot be read locally. Rejected.
- **`eslint-plugin-sonarjs` for real cognitive complexity:** new dependency, parked earlier. Rejected.
- **Drop the claims:** makes the text honest, but leaves the norm unguarded. Rejected for complexity.
- **Make the rules wider for the developer:** the rules are deliberately so, and a message gets skipped. Rejected.
- **Owner review for all full work:** scales with the owner's time, not with the output. Rejected.

## Consequences

- `pnpm pr:verify` and the ruleset ask for the same checks; `check-core` from now on also counts in `pr:verify` (which reads
  `requiredChecks`; the `gebouwd` evidence of `docs:status` was withdrawn by 0095). `check-core` runs on every PR
  (`pull_request_target`).
- A developer who must change an existing test or spec stops and hands it back to the main session. Commands that change such paths indirectly (`prettier --write`, `vitest -u`, a rebase or pull), the developer also leaves to the main session.
- `docs/nieuwe-app.md` lists the checks for an app; those lists stay, because tests already guard them against the ruleset script.
- Out of scope: a check that tests every "Enforced by" line against an existing mechanism; that becomes a roadmap item.
