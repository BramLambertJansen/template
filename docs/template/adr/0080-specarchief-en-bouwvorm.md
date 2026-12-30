# 0080 — One living spec per mechanism and one form for `gebouwd`

Status: accepted

Revised: 2026-11-05 (#542): points 4 and 7 tightened after the spec review: the marker only on a new AC id, the digest without marker, a rename only to `docs/specs/archief/`; the route through `voorstel` is an existing gap
Revised: 2026-11-12 (#692): by ADR 0089 point 2, in the template partly: point 1, lapses: the archive does not change, an archive name does not come back; stays: moving under the same name; points 3 and 4, lapses: AC ids stay, a spec does not disappear; stays: one living spec per mechanism, changing the content of an approved spec is a decision
Revised: 2026-11-12 (#696): by ADR 0089 points 1, 5, 7 and 8, the previous line lapses: point 1, the spec archive disappears with the move and `docs/template/specs/` has no archive; points 3 and 4, AC ids that stay and a spec that does not disappear are conventions, no longer a guard check; point 5, `gebouwd # #<PR>` stays the form (`check:roadmap`), the build proof is the merge
Revised: 2026-11-16 (#744): shortened to what still applies; the point numbers are unchanged, the old text is in git
Revised: 2026-11-18 (#805): changed by [0095](0095-gebouwd-zonder-pr-nummer.md) points 1, 3, 4 and 5, point 4: the build PR
leaves the status line in place; point 5: the form is `status: gebouwd`, `docs:status` lapses; point 6: nobody converts lines; point
7: the proof check of `docs:status` lapses; point 8: the fallback through `docs:status` lapses
Revised: 2026-11-19: point 3: the AC id stays as long as the spec lives; if a whole template spec is withdrawn, its live ACs move to a living spec and the document disappears (R-WORK-07, R-CI-06, spec vervallen-documenten-weg)
Revised: 2026-11-22: changed by [0104](0104-gebouwd-uit-ac-dekking.md) points 2, 4, 5 and 7, point 4: a new AC in a built spec gets no marker, the test is the build; point 5: `gebouwd` no longer has a form, it is derived; point 6: existing lines count as `goedgekeurd` and are converted in the template; applies from the build PR
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Changes [0046](0046-werkstraat-en-beslisroute.md) points 5 and 10 (a built spec gets new ACs in a decision PR
with the marker `(nog niet gebouwd)`; `gebouwd` names only the PR), [0054](0054-gebouwd-in-de-bouw-pr.md) points 1 and 5
(`docs:status` also writes only `# #<PR>` after the merge; the existing SHA lines are converted),
[0062](0062-spec-en-bouw-in-een-pr.md) point 4 (the form with SHA lapses also for a merged PR) and
[0063](0063-compacte-kennisbasis-en-lichtere-werkstraat.md) point 4 (a withdrawn spec goes to `docs/specs/archief/`;
`docs/template/` stays for documents that concern only the template). Threshold: A3 (the guard allows a content change that it
now refuses) and A4. Worked out in: [spec](../specs/specarchief-en-bouwvorm.md). Trigger: overview "Framework versimpelen" of
the owner (5 November 2026), finding C and D.

## Context

One mechanism sits in several specs: agent-merge in five (of which `agent-merge.md`, 61 KB, withdrawn) plus ADR 0069, the
role gate in four. Three withdrawn specs (108 KB) sit among the living ones in `docs/specs/`, because the archive folder from R-CI-06
(`docs/template/specs/`) does not exist. Every `grep` and every agent that looks for "the spec of X" hits old text first.

`gebouwd` has two forms: `# #<PR>` and `# #<PR>; gevalideerd: <sha>`. The SHA form in an open PR turns red as soon as code
still changes after that SHA. After the merge the SHA is already at GitHub (the head of PR N); the text repeats it. The build evidence is the
merge with all mandatory checks green on the head (R-CI-08). Spec `padtabel` is at `goedgekeurd` while build PR #537
is merged. A later status PR can already put that right now, but only with the SHA form (`mergedRefusal` demands it); without
SHA the guard refuses every number other than that of its own PR.

## Decision

1. **Spec archive `docs/specs/archief/`** in an app (the template has no archive, 0089 point 1), as a mirror of the
   ADR archive (0053 points 1, 2, 4 and 5). A spec that is `vervallen` on main may move there under the same name,
   byte-equal; the archive does not change otherwise. Links resolve as in 0053 point 4.
2. *(withdrawn, see 0089 points 1 and 7)*
3. **One living spec per mechanism.** A change to an existing mechanism updates the spec of that mechanism with
   new ACs under the same name and namespace; a new spec only for a new mechanism. If a spec supersedes another one,
   the old one goes to `vervallen`; in the template it is deleted (R-CI-06). An AC id of a spec with
   owner status never disappears as long as the spec lives; if a whole template spec is withdrawn, its ACs with
   living code or tests first move to a living spec and then the document disappears (R-WORK-07).
4. **Built spec.** Changing the content of an approved spec stays a decision. A built spec stays `gebouwd`: new
   content is a decision, and every new AC gets `(nog niet gebouwd)` (pattern of R-DOC-10), only on an id that is not yet
   on main; the AC coverage skips only marked ACs. The build PR removes the marker (does not count as a
   content change) and leaves the status line in place (0095 point 5).
5. **One form: `status: gebouwd`**, without a PR number, in the build PR or by hand in a later PR (0095 points 1 and 3);
   an existing `# #<PR>` is a comment.
6. **Existing lines** stay in place; nobody converts them (0095 point 4). `check-docs` refuses the old form with
   `; gevalideerd: <sha>` in a status line. A built spec stays built: the comment behind the status does not count;
   new content is a decision, a removed marker is building (0095 point 5).
7. **Nothing gets looser.** Spec-before-code and AC coverage stay. The evidence test of `docs:status` (merged PR, green
   checks) was withdrawn by 0095; that accepted risk is stated there.
8. **Fallback.** If a spec loses an AC without a report, the build PR goes back. The owner decides. (The fallback through
   `docs:status` was withdrawn by 0095.)

## Alternatives

- **Both forms stay valid without converting.** Two forms forever; every reader and agent must know both.
- **Keeping the SHA in the text.** Double with GitHub, and red after every later commit in an open PR.
- **Every change its own spec.** Five specs for one mechanism.

## Consequences

- In an app `check-docs` turns red after a template update on its own SHA line; converting is one line per spec.
- Follow-up, each with its own decision: closing the route through `voorstel` (R-WORK-08); merging the specs of agent-merge and of the role gate
  (after the role gate shrink of 0071); and
  removing the check of the SHA form in an open PR as soon as no reader needs it any more.
