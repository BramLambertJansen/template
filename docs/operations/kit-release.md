# Kit release to the starter repository

Every release of the kit stands in `BramLambertJansen/app-starter` as its production version ([ADR 0130](../template/adr/0130-release-to-the-starter-repository.md), spec
[starter-release](../template/specs/starter-release.md)). The main session makes one branch and one PR there. The owner tags, lands and tags again; the agent does none of the three.
Nobody edits the starter by hand: a repair goes into the kit and comes with the next release.

## A release

The main session runs the commands in the kit, on `main` (`scripts/kit/starter-release.mjs`).

| Step | Who and what | Check afterwards |
|---|---|---|
| 1. Trial | The release PR of the kit has landed. Main session: `pnpm starter:release --trial <40-character SHA>` of that commit. It writes nothing on GitHub | It prints the counts and two paths |
| 2. Tag the kit | Main session and owner: first **Read `release.diff`** (below), always. Then the owner tags the commit ([Tagging the kit](#tagging-the-kit)) | `gh api repos/BramLambertJansen/template/git/ref/tags/template-v<x.y.z>` names the commit |
| 3. Open the PR | Main session: `pnpm starter:release template-v<x.y.z>` | It prints `PR #<n> <url>`; the checks in the starter turn green |
| 4. Land | Owner: squash and merge in the GitHub UI | The PR is closed as merged |
| 5. Get the link | Main session: the same command again | It prints `landed as <sha>, equal to the assembly` with a `releases/new` link. A refusal means: do not tag |
| 6. Tag the starter | Owner: open the link, check that Target shows the first characters of the SHA, then "Publish release" | See step 7 |
| 7. Check the tag | Main session: the same command once more | It prints `template-v<x.y.z> is released: the tag in the starter is on main (<sha>) and equal to the assembly` |

A second run before landing changes nothing and prints the open PR. A release branch with another commit: the owner closes its PR and deletes the branch, then run the command again.

## Before the kit tag

Read `release.diff` of the trial, the whole of it. Step 3 pushes this content to the starter, which makes it public.
The trial tree is not trusted code: read it, run nothing from it.
The birth card `.kit/owned.json` of a trial has no tag: an app never starts from it. A release of the same commit differs from the trial only in that tag.

## The kit check in the starter

`check:kit` ([spec check-kit](../template/specs/check-kit.md)) comes along with the release for the apps. In the starter itself it checks nothing yet and is green with a warning: read `release.diff`, nothing else compares that tree.
The live ruleset of the starter does not get `check:kit` yet: that comes with ticket 55, piece 4, and only when the workflow is on `main` there. So do not import `starter/github/ruleset.json` in the starter repository again before that.

## Tagging the kit

The owner opens a filled-in link of GitHub, checks Target and publishes the release
(`https://github.com/BramLambertJansen/template/releases/new?tag=<tag>&target=<sha>&title=<tag>`, [ADR 0130](../template/adr/0130-release-to-the-starter-repository.md) point 6).
If the link does not put the tag on the SHA: in a checkout of the kit on that commit, `git tag template-v<x.y.z>`, then `git push origin template-v<x.y.z>`.

## A starter tag without the link

If the link does not put the tag on the SHA, the owner tags with git:

<!-- terminal: eigenaar -->
```sh
git clone https://github.com/BramLambertJansen/app-starter.git app-starter-tag
git -C app-starter-tag tag <tag> <sha>
git -C app-starter-tag push origin refs/tags/<tag>
```

Then step 7.

## A wrong tag

The ruleset for tags of the starter (`scripts/kit/starter-tags-ruleset.json`) is switched on **after** the first tag is checked. Until then, at the first release, the owner may delete a tag that stands on the wrong commit and put it again.
Afterwards a release tag never moves and is never deleted: make a new release.
The tag of the kit stays where it is too: the card names its commit, so a moved kit tag is refused, also with the same files.

## When the command is refused

The role gate refuses it when the branch changes `scripts/`, `rails/` or a host file, and the script refuses a tag whose assembler differs from the code that runs. Both times: run it in a worktree on the commit the refusal names.

```sh
git fetch origin main
git worktree add --detach <dir> <sha>
```

For the role gate `<sha>` is `origin/main`. In the new worktree: `node scripts/kit/worktree-install.mjs`, and the owner trusts `mise.toml` there ([agent-doorloop](agent-doorloop.md#starting-new-work)).

## Once, by the owner

After the first landing of this command, the settings of the starter repository: see the Test plan of the spec [starter-release](../template/specs/starter-release.md#test-plan).
