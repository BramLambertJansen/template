# 0095 — `gebouwd` without a PR number in the build PR; `docs:status` is withdrawn

Status: accepted

Revised: 2026-11-19: punt 6: het AC-id blijft staan zolang de spec leeft; vervalt een hele template-spec, dan verhuizen haar levende AC's naar een levende spec en verdwijnt het document (R-CI-06)
Revised: 2026-11-22: gewijzigd door [0104](0104-gebouwd-uit-ac-dekking.md) punt 1 tot en met 7, punt 1, 3 en 7: geen `status: gebouwd` meer, door niemand; punt 2: de checks gaan af op de afgeleide stand tegenover de merge-base; punt 4: bestaande regels gelden als `goedgekeurd` en worden in de template omgezet; punt 5: het merkteken vervalt; geldt vanaf de bouw-PR
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision
Revised: 2026-12-28: by [0134](0134-issues-instead-of-the-roadmap.md): point 2: the rule on a roadmap id goes with `check:roadmap`

Changes [0054](0054-gebouwd-in-de-bouw-pr.md) points 1 and 5, [0080](0080-specarchief-en-bouwvorm.md) points 4, 5, 6 and
8, [0062](0062-spec-en-bouw-in-een-pr.md) point 4, [0046](0046-werkstraat-en-beslisroute.md) points 6 and 10,
[0063](0063-compacte-kennisbasis-en-lichtere-werkstraat.md) point 5 (only: "the developer `gebouwd` via `docs:status`")
and [0068](0068-samenhang-checks-en-rollen.md) point 4 (only the exception "a status line with valid evidence") and the
first Consequences point (the `gebouwd` evidence of `docs:status`). Threshold: A3 (a check is withdrawn: the evidence
check of `pnpm docs:status` and the requirement of a PR number in `check-roadmap`) and A4. Elaboration:
[spec](../specs/gebouwd-zonder-nummer.md). Decisions of the owner, 2026-11-18.

## Context

A spec goes to `gebouwd` with the line `status: gebouwd # #<PR>`. The number exists only once the PR is open, so every
built spec costs an extra commit after opening ("set PR number"), or a separate status PR after the merge via
`pnpm docs:status`. Since 25 October 2026, 34 of the 799 commits on `main` (without merge commits) are a
`docs(spec): mark … built`; the adoption plan (PR #794, point 4a) counts about 10% with the PR numbers in revision lines.

The status PR #800 cost three detours. `docs:status` refuses in a sandbox worktree (it requires a clean worktree and reads PR
and check runs at GitHub), so it had to run in a clean clone. `check:roadmap` went red because the spec named a roadmap id
(lesson #791). `check-docs` went red on a dead path because the marker "(vervallen)" was on the next line. Those two
checks only fire at `gebouwd`; if `gebouwd` is not in the build PR, the builder never sees them.

The number adds little: the ruleset allows a merge only with green mandatory checks, the AC coverage of `check-docs`
requires a test per AC as soon as the spec is `gebouwd`, and the build PR can be found in git. Since ADR 0089 point 8,
`gebouwd` in the build PR is already a convention, not a guard check.

## Decision

1. **One form: `status: gebouwd`, without a PR number.** The main session or the architect sets that line in an ordinary
   commit of the build PR, also before opening the PR; there is no commit after opening for the number. A roadmap tick
   of the same PR refers to a test path or check name (that was already allowed), so no number is needed there either.
2. **The checks on a built spec run in the build PR:** the AC coverage, the dead-path check and the roadmap-id rule of
   `check-roadmap` stay as they are. `check-roadmap` no longer requires a PR number in the status line.
3. **`pnpm docs:status` is withdrawn entirely**, with the route after the merge, the status PR and spec
   `gebouwd-na-merge`. If a build PR forgets the status, a later PR sets the line by hand; the AC coverage checks that PR
   like any other.
4. **Existing lines `gebouwd # #<n>` stay.** The number is a comment; no one converts them. The old form with
   `; gevalideerd: <sha>` stays refused in `check-docs`.
5. **Follow-up build** (0080 point 4): the build PR removes the marker `(nog niet gebouwd)` and leaves the status line.
   A built spec stays built: the comment behind the status no longer counts; new content is a decision, a removed marker
   is build, and a new `; gevalideerd: <sha>` stays refused.
6. **A withdrawn AC** gets the form `**<ns>/AC-n** — Vervallen door ADR <nummer> … Was: …`. The AC coverage skips it only
   if that ADR exists in the ADR folder next to the spec folder and is `geaccepteerd`; the reviewer holds every new
   withdrawn AC against that ADR. The AC id stays (0080 point 3) as long as the spec lives; if a whole template spec is
   withdrawn, its living ACs move to a living spec and the document disappears (R-CI-06).
7. **Only the main session and the architect set `gebouwd`.** The developer had only the route via `docs:status`; it
   disappears and does not come back as an Edit (R-WORK-08).

## Alternatives

- **Derive from git** (the spec stays `goedgekeurd`; facts and checks compute "built" from merge commits or a trailer): in
  the build PR the spec is not yet on `main`, so the AC coverage and the dead-path check only fire on `main`. "Code
  touched" is not "done" for a partial build or follow-up build, and every reader gets a git walk to maintain (see also
  0054, Alternatives).
- **Let the checks on a built spec apply from `goedgekeurd` already:** before the build the named paths and tests do not
  exist yet; every new spec goes red or full of markers. With point 2 it is not needed.
- **Keep the route after the merge** (`docs:status` only for afterwards): keeps a script with GitHub access, a clean
  worktree and two test files alive for a case that rarely happens with point 1 and that the AC coverage also covers.

## Consequences

- Accepted risk: a later PR that only sets the status line no longer checks at GitHub whether the build PR was merged
  with green checks. What stays: the AC coverage in that PR, the ruleset (only via a PR with green mandatory checks) and
  the review. On a branch `gebouwd` stays a claim; if the owner closes the PR, the claim does not reach `main` (0054,
  Consequences).
- Accepted risk, second case: in a follow-up build a PR without code removes the marker `(nog niet gebouwd)`. If there is
  already a test that names the AC id, no check sees it; only the review.
- Accepted risk: an AC in the withdrawn form with an existing, accepted ADR that does not really withdraw it is seen by no
  check; the reviewer holds it against that ADR.
- One commit fewer per built spec, and no status PR; measure as in 0046 point 36.
- No GitHub call and no clean worktree needed any more to set a status, so not in a sandbox or the cloud either.
- You find the build PR in which a spec became `gebouwd` with `git log --first-parent -S 'status: gebouwd' -- <spec>`.
- Outside this decision: the PR numbers in `Herzien:` lines of ADRs, a separate proposal.
