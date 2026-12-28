# 0134 — Open work lives in GitHub issues, the roadmap goes

Status: accepted

Thresholds: A3 (the gate `check:roadmap` and a set of binding steps go) and A4 (changes [0046](0046-werkstraat-en-beslisroute.md) point 27, [0065](0065-grenzen-als-meting.md) point 5, [0070](0070-meting-die-stuurt.md) point 5, [0095](0095-gebouwd-zonder-pr-nummer.md) point 2, [0104](0104-gebouwd-uit-ac-dekking.md) and [0116](0116-english-as-repository-language.md) point 7).
Decision of the owner, 28 December 2026: `docs/roadmap.md` and `docs/roadmap-archief.md` go, and work is planned in issues from now on. Elaboration: [spec](../specs/roadmap-removed.md).

## Context

The roadmap was one file with every open and finished point, and an archive with the proof of the finished ones. A gate of its own checked its ticks, headings and triggers, another rule tied a finished spec to a changed line, and closing a phase asked
for a line in the archive. A PR that finished a point had to edit a protected file next to the work, and the reviewer read a file of 675 lines to find the phase.

What is still to be built stands in issues #1873 to #1886 or in the tickets of the refactor plan; the rest lapses. Two lists would drift apart.

## Decision

1. **Both files go.** Git history is the archive; the issues link to the text at a fixed commit.
2. **Open work is an issue.** The PR that completes one says `Closes #<n>` and gives the evidence. This rests on the PR template, the DoD and the reviewer; no script replaces the gate.
3. **`check:roadmap` goes**, with its three modules, its tests and the hint about a roadmap id in `feiten.mjs specs`. That a spec is built still follows from the coverage of its criteria (0104), and a check that loses its test is still red.
4. **The phase follows from the work, not from a list.** The DoD says how to choose it; `feiten.mjs fase` names the phases of the DoD.
5. **Closing a phase no longer asks for a recalibration line** (0070 point 5). The notices of `pnpm leespad` and the trend stay.
6. **The known gaps of the role gate move to the page on its limits.** Only the description moves; ticket 94 weighs what to do about them.
7. **Rules that sent something to the roadmap now send it to an issue:** a rule that can be a check, and the requirements of a part that is decided but not built. An agent still opens no issue of its own, except a lesson (R-ROLE-12).
8. **These criteria are withdrawn:** all of the spec on roadmap ticks, which is deleted; compacte-kennisbasis-rails/AC-10; english-conversion-docs/AC-19; english-conversion-expand/AC-14, AC-15 and AC-39; gebouwd-zonder-nummer/AC-24; meting-stuurt/AC-7. The spec lists those that are rewritten.

ADRs, specs and the changelog keep their words about the roadmap: they are history.

## Alternatives

- **Keep the file as a short index of issues:** a second list to keep equal by hand, with the gate that goes with it.
- **A check on `Closes #<n>`:** whether a PR completes an issue is a judgement, and a check on the form alone proves nothing.
- **Keep the archive:** 371 lines that nothing reads, still named by five exception lists.

## Consequences

- A PR that completes work no longer edits a protected file for it. A forgotten `Closes #<n>` leaves an issue open; the reviewer looks for it.
- The owner no longer approves the ticking or reopening of a point: anyone who lands a PR can close an issue with it. The owner still lands ultra work and full work with changed behaviour, and a wrongly closed issue can be reopened. The conditions of the points that wait, in #1886, change without a review.
- Nothing limits the number of points in progress or demands a trigger by script. R-PRIN-08 stays as a rule.
- Without network the list of open work cannot be read. No gate reads it, so no gate depends on it.
