# Landing in the template

## Merging

A PR that touches an owner path (`node scripts/kit/feiten.mjs pad <pad>` shows `merge eigenaar`), changes the status line of a
spec, is on route ultra, or is full with added or changed behavior (also after a yes on the plan card, ADR 0128) is merged by the owner with the button on GitHub: open the PR under their account, notify them and wait. Exception: only text of skills on `ownSkills`, see "Landing a skill yourself" in `docs/operations/gedragsbaseline.md`. Other work
(ADR 0069, ADR 0093) is merged by the main session, only like this:

1. The PR touches no owner path and no status line of a spec, and the mandatory checks are green on the head (the script
   checks all three), and its route is not ultra and not full with added or changed behavior. The script does not see the
   second. It refuses ultra, an ultra minimum in the review package (also when the way down was used), a description without exactly one
   `Route: <lite|full|ultra>: <reason>` line outside a comment, and a line lower than the reviewed route.
2. A fresh reviewer approved exactly the head, again after every push (the script reads the verdict that the reviewer's stop hook recorded, spec reviewer-verdict; it stops mistakes, not a forged record), also after
   bringing in `main` or a roadmap tick (step 9 of `pull-request.md`). If the reviewer approved "onder voorbehoud van runnerchecks", then
   the owner merges, not `pr:merge` (`docs/operations/agent-doorloop.md`, spec ci-bewijs).
3. Every bot thread is answered or outdated; an external review is no condition. Answer a processed bot finding in its thread,
   after the push with the fix, with `pnpm pr:reply <nr> <id> <body-file>` (`<id>`: the root id, read as on the card
   `docs/operations/recepten.md`), locally and in the cloud (ADR 0120). Nobody closes a thread. With a thread opened by a
   human, the owner merges.
4. `pnpm pr:merge <nr>` checks mode, paths, the `Route:` line and mandatory checks via GitHub and names what is missing. It always refuses a
   floor file, a deleted test file, a path under `.claude/` (but that exception), `.github/` or `rails/hooks/` or a lefthook file, and a head
   without a review package of that head (`node scripts/kit/reviewpakket.mjs --route "<route>: <reason>"`): package the last fix first (spec agent-samenvoegen AC-14 to AC-16). It also refuses
   an open thread (step 3) and names the first root id. Never `gh pr merge`, `gh api …/merge` or another route. If the script reports "CI op main
   loopt nog", `main` is not red: wait until the run is done and try again.
5. Report PR and SHA to the owner and follow the CI on `main`; red: revert PR. After a revert, a red `main` or a
   merge on a path of R-WORK-05, no more `pr:merge` (ADR 0069 point 5).
