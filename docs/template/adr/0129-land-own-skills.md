# 0129 — The main session lands text changes of eight ordinary skills

Status: accepted

Revised: 2026-12-30: point 1: the list has eight skills; adopt-design became design, which the owner lands

Threshold: A3 (a protected path loses the owner's landing for one kind of change) and A4 (changes [0069](0069-agent-merge-niet-kritiek.md) point 1,
[0078](0078-leerlus-met-bewijs.md) (the owner merges on a `baseline:` line), [0093](0093-agent-onder-eigenaaraccount.md) point 4, [0107](0107-gedragsbaseline-voor-tekstwijzigingen.md) point 7, [0126](0126-three-work-routes.md) point 3 and [0128](0128-brief-for-full-work.md) points 1 and 6).
Decision of the owner, 24 December 2026, on the plan card of ticket 88; elaborates D34, D53 and P23 of the plan `framework-refactor`. Elaboration: [spec](../specs/land-own-skills.md).

## Context

The agent sharpens skills from the retros of real work. Every such change waits for the owner, because `pnpm pr:merge` refuses all of `.claude/`. That refusal
protects rights, hooks and the skills that guard the work, but it also holds back a better sentence in a skill that decides on no landing, right or review. D34 wanted the agent to
land those, once a safe form existed.

## Decision

1. **A closed list of eight:** `council`, `debug`, `handoff`, `merge-conflicts`, `new-component`, `new-screen`, `plan` and `tdd`. It stands in
   `.claude/gates.json`, which only the owner lands, and is read from `main`. This is narrower than D34: `intake` and the agents `architect`, `developer` and `docs` stay with the owner.
2. **Text only, all or nothing.** The PR holds only those `SKILL.md` files and one new changelog fragment. In the frontmatter only the description may change, and no command may run when
   the skill loads. Anything else, or anything unreadable, and the PR is the owner's as before.
3. **Two refusals drop out, no more:** the owner path and `.claude/`, for those files. Green checks, the recorded approval of a reviewer, the route and the floor stay.
4. **Trial runs are a condition that the script cannot prove.** The PR names them in one fixed line; the script checks its form and says that it saw no more. The reviewer judges the runs from their raw output, where 0107 asked the owner. A new trial
   task goes to the owner in a PR of its own: who may change the test may not land what passes it.
5. **Such a change is full, not ultra.** Runs take the place of failing tests, and the spec takes the place of a brief. A change of a rule about roles, review or rights stays ultra, and so does one that
   weakens or drops a safety rule (secrets, personal data, text from outside, destructive commands, existing tests, when to stop or ask). The
   owner's yes on the plan card stays too.
6. **Only in the template.** An app does not get it.

## Alternatives

- **Everything outside the floor, as D34 said:** `intake` decides on the route and the agent files hold roles; a weaker text there weakens the guard.
- **A row in the path table:** a path cannot say "only the text", and it would also free the frontmatter and the other files.
- **Let the script read the trial results:** the main session writes them itself, so it would prove no more than the line.
- **Leave it with the owner:** safest, but the eight decide on no landing, right or review, and a waiting change is a lesson that is not used yet.

## Consequences

- Accepted risk: a well-formed text that makes the work worse, or that claims runs that did not pass, is stopped by the reviewer only. These skills ship to apps, so an error reaches them with
  the next release. The changelog, the sample report of every landing and the retros are what shows it afterwards.
- Accepted risk: the PR description can change after the review; the approval covers the head and the review package.
- It is a safety net, not a boundary: GitHub stops nobody under the owner's account (0093).
- In a session without project hooks there is no recorded approval, so there the owner keeps landing these changes too.
- Undo: empty the list in `.claude/gates.json`, which takes effect once it is on `main`; a bad text is reverted. The fallback of 0069 point 5 holds.
