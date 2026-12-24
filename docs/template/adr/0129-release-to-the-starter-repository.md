# 0129 — The agent may put a release in the starter repository, as a branch and a PR

Status: accepted

Threshold: A3 (the agent writes to a second repository) and A4 (an exception to [0120](0120-one-github-route.md) point 5; changes
[0094](0094-templaterelease-als-eenheid-van-een-update.md) points 1 and 4). Points 1 to 5: decision of the owner, 24 December 2026, on ticket 63 of the
plan `framework-refactor` (D46). Point 6: choice of the main session that day, which the owner accepts by landing. Worked out in spec [starter-release](../specs/starter-release.md). Supplements R-SEC-09, R-ROLE-10 and R-TOOL-02.

## Context

Apps start from `BramLambertJansen/app-starter` and later fetch their updates there. Every kit release has to stand in it, equal to what the assembly makes
from the tag. By hand that is about a thousand files per release, and a mistake reaches every app. The rules bind the agent to the repository of `origin`: 0120
point 5 takes it from the anchor, and point 10 lets a later script in with only a spec, but only a script of the same shape. A script with another target is not that.

## Decision

1. **One command, one extra repository.** `pnpm starter:release <tag>` may push one new branch `release/<tag>` to `BramLambertJansen/app-starter` and open one PR
   there. The name of the repository is a constant in the script; there is no argument for it. Everything else of 0120 applies: main session only, exact form, anchor check, one line.
2. **Nothing more there.** The agent does not land, tag, delete, force or push `main` in the starter. `pr:create`, `pr:reply` and `pr:merge` stay bound to `origin`.
   The starter's own landing script refuses a PR from a branch `release/template-v…`, so an agent in a checkout of the starter does not land it either. That stops a mistake; it is no hard boundary.
3. **Only a release.** The tag is read from GitHub, not locally, is a release under 0094 and lies in the history of the kit's `main`. A trial on an untagged commit writes nothing on GitHub.
4. **The content is data.** The code that runs is under the anchor check and executes nothing of the tag. The branch holds exactly the assembly.
5. **The owner makes it real.** The owner lands the PR and puts the same tag there. The command gives the tag step only when the landed tree equals the assembly, and afterwards
   checks that the tag stands on a commit of `main` there with that tree.
6. **A release tag may be lightweight.** The owner tags with a filled-in link of GitHub, in the kit and in the starter; that makes a lightweight tag. A ruleset in the starter
   refuses moving or deleting it.

## Alternatives

- **Only a `Revised:` line on 0120.** The right grows to a second repository; that deserves its own decision that can be found and withdrawn.
- **A workflow or a machine account.** Needs a token that can write to the starter; R-REPO-01 has none.
- **A free target, or `pr:create` with a repository.** Opens every repository of the owner to one wrong word.
- **The owner pushes by hand.** Terminal work at every release, and nothing compares the result.
- **No repository of its own, assembling in the app.** Nobody sees the result before an app has it (D46).

## Consequences

- The boundary is the script and the role gate, not GitHub: the agent works under the owner's account, whose rights reach the starter already. A raw push to that repository is as possible as before; the owner's
  landing and the tag are the control. The rulesets there stop a mistake, not an agent that changes them (0093).
- Per release the owner has four clicks: the kit tag, the landing, the starter tag, and the release PR in the kit.
- A mistake after the tag is repaired only by a new release.
- If it becomes too much work, the repository goes (D46), and with it this right.
