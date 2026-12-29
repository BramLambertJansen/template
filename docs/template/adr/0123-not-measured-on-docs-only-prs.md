# 0123 — "Not measured" is an answer on a docs-only PR

Status: accepted

Revised: 2026-12-22: point 3, `Circumvention: none` without measurement data counts as "not measured" (owner decision); "still
open" names the detached HEAD and any metrics directory without data of the session.

Revised: 2026-12-29: point 4, the temporary exception of R-REPO-01 is gone (ticket 36, owner decision); while it held, a PR on which it had
lifted an owner path or a spec status line did not count as docs-only here.

Threshold: A3 (a check in `pnpm pr:merge` refuses less). Changes no accepted ADR. Decision of the owner, 22 December 2026 (option
"Alleen bij docs-PR's"). Trigger: lesson #1611. Worked out in [signal-answers](../specs/signal-answers.md), AC-15 to AC-18.

## Context

`pnpm pr:merge` refuses a PR whose description leaves a non-zero line of `## Signals` unanswered. The line "refused then
retried" comes from the metrics that the project hooks write. In a cloud thread of a Project those hooks never load (spec
[cloud-zelfinstallatie](../specs/cloud-zelfinstallatie.md), D4), so the line reads `unknown (no measurement data)`. That counts
as non-zero, and the only two answers are "no circumvention" and "a circumvention at this place". The reviewer has evidence for
neither, so either the answer is a guess or every PR from such a thread waits for the owner, also a typo in a plan.

## Decision

1. **A third answer.** For the line "refused then retried", and no other, whose value is exactly `unknown (no measurement data)`, the reviewer writes
   `<label>: not measured` and the main session copies it. `unknown (detached HEAD)`, `unreadable` and a measured count do not
   qualify.
2. **It counts only on a docs-only PR.** `pnpm pr:merge` accepts it when every path of the PR on GitHub, old names included, is a
   document by the predicate of the docs lane ([0122](0122-docs-only-ci-lane.md)): Markdown under `docs/`, outside
   `docs/operations/`. An empty list is not docs-only; a list that cannot be read refuses.
3. **On every other PR it stays refused**, with its own reason: the owner lands it. `Circumvention: none` for the unmeasured
   value has no evidence and counts as "not measured".
4. **No stacking.** An owner path or a changed spec status line refuses the PR by itself, also when it changes only documents and
   answers "not measured": the owner lands it.
5. **It stays visible.** The answer is in the PR description and the landing prints a line naming what was not measured.

The reviewer's SubagentStop gate does not change.

## What this gives up

- On a docs-only PR from an unmeasured session nobody knows whether a refused command was tried again in another form.
- The value does not prove that the hooks could not run. A session that points the metrics directory to a
  path that does not exist gets the same value. The review package is a local file that the session writes itself, so this check was never proof against bad intent.
- GitHub's file list has no file modes: a symlink, executable file or submodule named `docs/x.md` counts as a document here,
  while the CI lane calls it `full`.

Not caused by this decision, and still open, both also on a PR with code:

- Any existing metrics directory without data of this session, such as one an earlier session with hooks left in the same clone,
  reads `0` instead of `unknown`.
- `Circumvention: none` still counts as an answer to `unknown (detached HEAD)`: the package can then be made again on the branch.

What still stands: the other signal lines need an answer, a circumvention needs the owner's approving review, and the owner
paths, spec status lines, hard refusals, review package of the head, required checks and a green `main` are checked as before.

## Alternatives

- **The same for every PR without an owner path.** Rejected by the owner: with code, a refused command that was tried again can
  have left something behind in the result.
- **Run the guards in such a thread through a plugin.** Plugin hooks run outside the sandbox and a plugin is one switch to
  disable; the plan `docs/plans/backlog/skills-plugin.md` keeps guards in `.claude/`.
- **Count `unknown (no measurement data)` as zero.** Then the gap disappears from the report and the PR, also for code.
- **Leave it as it is.** Nothing is loosened, but every docs PR from a thread costs an owner click, or invites an answer
  without evidence.

## Consequences

- In the template this reaches documents without an owner path, such as `docs/plans/`, `docs/user/` and `docs/app.md`
  (which `CLAUDE.md` loads in every session). ADRs, specs, the
  framework and the roadmap stay with the owner.
- A PR with code from a Project thread still waits for the owner, whatever the reviewer answers (except the cases under "still open").
- Widening `isDocument` in `scripts/kit/docs-lane.mjs` now also widens this relief; that file is an owner path.
- When the hooks do run in such threads, the value no longer occurs there and the relief is unused.
