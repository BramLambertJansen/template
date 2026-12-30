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

A release that apps have to take before a later one (spec `kit-update`, "The contract between releases") is named in the release notes of each later one.

A second run before landing changes nothing and prints the open PR. A release branch with another commit: the owner closes its PR and deletes the branch, then run the command again.

**A release that adds another required check.** GitHub does not ask for it on the release PR yet: before step 4 the owner looks that it is green there. After step 4 the owner adds it in the starter: Settings, Rules, Rulesets, `main`, "Require status checks to pass", with source GitHub Actions. Not earlier: `main` does not have the job yet, so every other PR would wait for it. Not with `github-ruleset.mjs` while `check:kit` is not required there: that writes the whole file, so also `check:kit`. Afterwards the second command under "The kit check in the starter" lists the new check with `15368`.

## Before the kit tag

Read `release.diff` of the trial, the whole of it. Step 3 pushes this content to the starter, which makes it public.
The trial tree is not trusted code: read it, run nothing from it.
The birth card `.kit/owned.json` of a trial has no tag: an app never starts from it. A release of the same commit differs from the trial only in that tag.

## The kit check in the starter

In the starter `check:kit` ([spec check-kit-starter](../template/specs/check-kit-starter.md)) assembles the kit tag that the birth card names and wants exactly that tree. So every PR that changes something else than a release is red: close it, and make the change in the kit.
It runs from `main` there: until the release that holds this check has landed, it is green with the warning `NOT CHECKED`.
It proves that the tree is what the tag gives, not that what the tag gives is right. For that there is only reading `release.diff`.

The owner lands only a branch `release/template-v…` of the repository itself, never of a fork, or a repair that they asked for: a PR from outside can bring an own job with the name `check:kit`.

A release PR that is red:

| The log says | What to do |
|---|---|
| `differences from kit release` | someone changed the branch, or the kit tag moved. The owner closes the PR and deletes the branch; then step 3 of "A release" again. Red again: stop, and find the cause in the kit |
| `cannot be combined with main` | another release landed first. The owner closes the PR and deletes the branch. Is its tag newer than `main`: step 3 of "A release" again |
| `is not the one on the card of main` | the kit tag of `main` moved: make a new release. Or the card on `main` was edited: `docs/landing-boundary.md` in the starter, "When check:kit is broken on main" |
| `has no release` | it names the kit: the tag is gone or was never pushed. Stop, find out why, and make a new release. It names the starter: that repository has another name now, and the owner lands the PR as in `docs/landing-boundary.md` in the starter, "When check:kit is broken on main" |
| `is not in the history of main` | the tag stands on a commit outside `main` of the kit: do not land it. The owner closes the PR and deletes the branch; then a new release from `main` |
| `cannot be fetched` or `could not finish` | run the job again. Still red: `docs/landing-boundary.md` in the starter, "When check:kit is broken on main" |

**First: it has to start.** On 26 December 2026 it did not, in the starter: each run of `kit` ended as `startup_failure`, without a job and so without a check on the PR.
The cause: since 2 December 2026 GitHub [blocks workflows on `pull_request_target` by default in public repositories](https://blog.github.com/changelog/2026-12-02-github-actions-will-block-pull-request-target-by-default-in-affected-public-repo/).
Owner, in the starter: open such a run and read what it says. Does it name `pull_request_target`: Settings, Actions, Policies, an active policy for only `.github/workflows/kit.yml` that allows the event `pull_request_target`. That worked in the trial repository of ticket 62 on 27 December 2026. Does it say something else: stop, and find that cause first.
The steps below wait until `check:kit` appears on a PR: a required check that never starts blocks every PR.

**Once: make it a required check.** After the first release that holds this check has landed and its tag stands:

| Step | Who and what | Check afterwards |
|---|---|---|
| 1. Close what is open | Main session: list the open PRs with the first command below. Owner: close each one. A PR from before this check keeps its old green `NOT CHECKED`, and could land on it | The same command prints nothing |
| 2. See it red | Owner: in the starter edit `README.md` in the GitHub UI, on a new branch with a PR | `check:kit` is red and names `README.md: edited` and no other file |
| 3. See it green | Owner: undo that edit on the same branch | `check:kit` is green with `every file is the same`. Then close the PR and delete the branch |
| 4. Make it required | Owner: Settings, Rules, Rulesets, `main`; under "Require status checks to pass" add `check:kit` with source GitHub Actions, and save. Do not import the file: that makes a new ruleset | Main session: the second command below lists `check:kit` with `15368` (GitHub Actions), and otherwise the same lines as before |

```sh
gh api --paginate "repos/BramLambertJansen/app-starter/pulls?state=open" --jq '.[] | {number, title, ref: .head.ref}'
gh api repos/BramLambertJansen/app-starter/rules/branches/main --jq '.[].parameters.required_status_checks[]? | {context, integration_id}'
```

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

For the role gate `<sha>` is `origin/main`. In the new worktree: `node scripts/kit/worktree-install.mjs`, and the owner trusts `mise.toml` there ([agent-doorloop](agent-walkthrough.md#starting-new-work)).

## Once, by the owner

After the first landing of this command, the settings of the starter repository: see the Test plan of the spec [starter-release](../template/specs/starter-release.md#test-plan).
