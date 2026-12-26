---
status: approved
namespace: check-kit-starter
---

# No PR in the starter differs from the kit release it names

Ticket 55 of the plan `framework-refactor`, piece 4 (D26, D46; `docs/plans/backlog/app-updates.md` §13). Ultra: it is a safeguard, and it runs code on `pull_request_target`. The tester writes the tests of the ACs marked **risk** first; the owner lands the PR.
No new ADR: the decisions stand in D46 and [ADR 0130](../adr/0130-release-to-the-starter-repository.md). The check itself, its workflow, its words and its output rules are those of [check-kit](check-kit.md); this file holds only what differs in the starter.

## Goal

In the starter repository a PR is green only when the result of landing it is, at the time of the check and by path, bytes and mode, exactly what the assembly makes from the kit tag that its birth card names. One edited, missing or extra file is red and named.

Words, besides those of [check-kit](check-kit.md): the **starter** is the repository that the card on `main` names as `starter`, when the check runs in it. The **kit** is the repository in `kit` of that card. The **assembly** is the tree that `scripts/kit/starter-assemble.mjs` of the tag makes.

## Roles and who sees what

| Who | What |
|---|---|
| Anyone with a PR in the starter (it is public) | sees in `check:kit` which file differs, and that the change belongs in the kit |
| Owner | lands a release PR that is proven before it lands; adds `check:kit` once to the live ruleset |
| Main session | makes the release PR and reads the outcome, as today ([starter-release](starter-release.md)) |

It proves that the starter is what the tag gives, not that what the tag gives is right: for that the main session still reads `release.diff`. The limit on a determined owner account is that of [check-kit](check-kit.md), "Roles and who sees what".

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no API route or permission; the messages are under Edge cases.

## Integration

n/a as app integration. In the starter the job fetches the kit instead of the starter: public, over https, without credentials, 120 s, no retry. The workflow file does not change.

## Copy the shape of

- `scripts/kit/check-kit.mjs` — `fetchRelease()`: main and tag in one fetch into a new bare repository, the peeled commit, the history; it takes the kit as its repository, and its three lines fit as they are
- `scripts/kit/starter-release.mjs` — `createBox()` and `releaseCommit()`: attributes that do nothing, `git add -A -f` and `write-tree`, so both commands make the same tree from the same folder
- `scripts/kit/kit-compare.mjs` — `kitFileProblem()` and `redText()`: the words per difference and the cut at 20
- `test/scripts/check-kit-fixture.ts` — repositories on disk behind their GitHub URLs, the logged `git`

## Reuse and UX

CI only, no screen. No new file, no package script and no new dependency; so `.kit/starter.json`, `ASSEMBLER_FILES`, `.claude/gates.json`, `.github/CODEOWNERS` and the list of check-kit-shared/AC-40 stay as they are.

| File | Change |
|---|---|
| `scripts/kit/check-kit.mjs` | the branch for the starter gives a verdict instead of the warning; `NOT_CHECKED` goes; `fetchStarter()` and `fetchRelease()` take any repository |
| `scripts/kit/kit-card.mjs` | from `checkText()` the level `warning` goes, because nothing uses it any more; it gets from `kit-compare.mjs` the words per difference (`entryProblem(wanted, found)`) and the red text (`redText(differences, tag, after)`, `after` are the lines below the list); new is `treeLines(wanted, found)`, two maps of `treeEntries()` in and the lines out |
| `scripts/kit/kit-compare.mjs` | imports those two; its own line for `src/core/api/db/schema.ts` stays there. No text changes in an app |

`check-kit.mjs` runs when it is loaded, so a test cannot import it; what is judged per file is therefore in `kit-card.mjs`, where a test calls it in process.

### Order of trust in the starter

Where the warning was, right after the card on `main` is read. The first step that refuses ends the run.

1. `kit` on `main` has the form `<owner>/<repo>` that `starter` must have already, because it goes into a URL; `tag` on `main` is not `null`.
2. The result and the tag in its card, exactly as in an app: `merge-tree`, the form of the tag, not older than on `main`. **The tag is the only value of the PR that is used**, and only after its form is checked.
3. Fetch `main` and the tag of the kit into a new, empty repository. The kit is the one on `main`, never the one in the PR. The commit of the tag lies in the history of the kit's `main`.
4. **Same tag as on `main`:** its commit equals `commit` of the card on `main`. So a moved tag is refused before a byte of it runs. For a newer tag the assembly writes the commit of the tag in the card, so a PR with another one is red on `.kit/owned.json`.
5. Write the files of that commit into a new folder: `read-tree` and `checkout-index` with `* -text -filter -ident -working-tree-encoding` in `info/attributes` of the new repository, above every `.gitattributes`. No `.git`, no install.
6. Run its assembler into a second, empty folder (the call below). Its output is dropped.
7. Add that folder to the emptied index with `git add -A -f`, and `write-tree`. **Green is one comparison: this tree id equals that of the result.** Otherwise `treeLines()` gives the lines; when it gives none, the run is red as "could not finish".

The verdict is on tree ids because `ls-tree -r` and a list of names do not show everything: an empty folder entry gives no line (tried), and would pass as equal.

What decides which code runs, and with what:

| Part | Comes from |
|---|---|
| workflow, `check-kit.mjs`, `kit-card.mjs` | `main` of the starter |
| Node, and what mise reads | `mise.toml` of `main` of the starter; a PR that adds another file that mise reads is red, because the whole tree is compared |
| the assembler and all it reads | the commit of a tag that exists in the kit, in the history of its `main`; it runs only its own files (`ASSEMBLER_FILES`), the rest it reads is data |
| the PR | git objects; nothing of it is written to disk or run |

**What the history proves.** Less than "the owner landed it". The kit lands with merge commits, and the main session lands a PR without an owner path, so every commit that was ever part of a landed branch is in that history. The files of the assembler are owner paths, but that is judged on the whole PR: a commit halfway a branch can have changed one and a later one undone it.
What holds is the tag: only an account with write access to the kit places one, and a PR in the starter can only choose among the tags that exist. **Limit:** nothing here checks that such a tag is a real release. `requireRelease()` in `scripts/kit/starter-release.mjs` does, before it makes the release PR.

**The token** of the job is read-only on a public repository. It stands only in the environment of the step that fetches the PR; the checkout does not keep it, and `jdx/mise-action` keeps its own copy inside the action (`persist_github_token` is off by default). The assembler gets an **empty environment**, so also no `GITHUB_ENV`, `NODE_OPTIONS` or `PATH`; it needs none (tried).

### The contract between releases

The check on `main` belongs to the previous release and starts the assembler of the new one. So this call never changes:

```text
node <kit>/scripts/kit/starter-assemble.mjs <empty folder> --tag <template-v…> --commit <40-character SHA>
```

- `<kit>` holds the plain files of the commit, without git and `node_modules`. The assembler gets no environment and needs no network. That is what it can count on, not a cage: nothing stops it from using the network, and its code is trusted.
- Exit 0 means that the folder holds the whole assembly and nothing else. Any other end is "could not finish". Nothing it prints is read.
- The assembler also runs on the Node of the release before it, because `mise.toml` comes from `main`.

`template-v0.5.0` has this call already, and no older tag can come up: an older one than on `main` is refused, and `main` stands on 0.5.0. A change of the call needs a release in between whose check accepts both forms.

### No code shared with `starter-release.mjs`

Both make a tree from an assembled folder, in about five lines of git. They stay apart: that script writes with the owner's credentials and is not in the assembly (starter-release/AC-23), this one reads without any. AC-18 holds them to the same outcome.

### Output

Rules, escaping and annotation as in [check-kit](check-kit.md), "Output"; the lines have the order of `.sort()`. Green, a `notice`:

```text
check:kit: every file is the same as in kit release <tag> (<n> files).
```

Red, an `error`:

```text
check:kit: <n> differences from kit release <tag>
- <one line per difference, see Edge cases>
What to do: nobody edits this repository by hand. Close this PR and make the change in <kit>: it comes with the next kit release. Is this the release PR itself: see docs/operations/kit-release.md there, "The kit check in the starter".
```

`<n>` in the green line counts every file of the assembly, the card included.

## Acceptance criteria

The script tests run `check-kit.mjs` as the workflow does, offline: a bare kit with a few files, the real assembler and tags, and a starter with an assembly of it on `main`, all in one new fixture. One repository per file; a case is a ref, not a new repository.

**What is judged**

- **check-kit-starter/AC-1** (risk) — Given two maps of entries, then `treeLines()` gives the line of Edge cases for each difference: other bytes, other bytes with another bit, a lost and a new executable bit, a missing entry, an extra file, an extra symlink, an extra submodule, a symlink and a submodule in the place of a file, and a folder in the place of a file (two lines); and no line for equal maps. One named test per case, in process. Test: `test/scripts/kit-card-tree.test.ts`
- **check-kit-starter/AC-2** (risk) — Given one PR with an edited seed file, an edited generated file, an edited merged file, a deleted file, a changed bit, a symlink in the place of a file, a submodule, an own `docs/own.md`, a `.gitattributes` in a folder that says `-diff merge=ours` for an edited file there, and an extra file that `.gitignore` names, then red with exactly one line for each and the lines of "Output". Test: `test/scripts/check-kit-starter.test.ts`
- **check-kit-starter/AC-3** (risk) — Given a PR that changes nothing, then green with the number of files; also when `TMPDIR` is a symlink to a folder, because the assembler does nothing when it is started through one. One named test per case. Test: `test/scripts/check-kit-starter.test.ts`
- **check-kit-starter/AC-4** (risk) — Given a release PR to a newer tag that adds, changes and deletes a file and changes an executable bit, then green with that tag; the same PR with one hand-edited file is red with only that file. One named test per case. Test: `test/scripts/check-kit-starter.test.ts`
- **check-kit-starter/AC-5** (risk) — Given a PR that changes only the tag in the card to a newer one, then red with `.kit/owned.json: edited` and every file that the newer release changes. Test: `test/scripts/check-kit-starter.test.ts`
- **check-kit-starter/AC-6** (risk) — Given a `main` with a hand-edited file other than the card, then a PR that does not touch it is red with that file; a PR that puts it back is green, and so is the next release PR. One named test per case. Test: `test/scripts/check-kit-starter.test.ts`
- **check-kit-starter/AC-7** (risk) — Given a kit whose `.gitattributes` says `* text eol=crlf ident filter=nope`, with a file with CRLF, one with `$Id$`, one in UTF-8 that gets `working-tree-encoding=UTF-16LE` and one that `.gitignore` names, all in the assembly, then the release PR is green and those files have the object ids of the kit. Test: `test/scripts/check-kit-starter.test.ts`
- **check-kit-starter/AC-8** (risk) — Given a PR whose tree has an extra empty folder entry and no other difference, then exit 1 as "could not finish", and never green. Test: `test/scripts/check-kit-starter.test.ts`

**Trust**

- **check-kit-starter/AC-9** (risk) — Given the tag of `main`, moved to another commit in the history of the kit's `main` whose assembler writes a marker, then red with the line for another commit and there is no marker; given a `main` whose card has another `commit`, then a PR that puts the card back gets the same line. One named test per case. Test: `test/scripts/check-kit-starter-trust.test.ts`
- **check-kit-starter/AC-10** (risk) — Given a newer tag on a commit outside the history of the kit's `main` whose assembler writes a marker, then red with that line and there is no marker. Test: `test/scripts/check-kit-starter-trust.test.ts`
- **check-kit-starter/AC-11** (risk) — Given a newer tag that the kit does not have, or a kit that cannot be fetched, then red with the name of the kit; one named test per case. Test: `test/scripts/check-kit-starter-trust.test.ts`
- **check-kit-starter/AC-12** (risk) — Given a card on `main` with a `kit` of another form (`a/b/../c`, `--upload-pack=x`), or of a trial, then red with the line of Edge cases and nothing is fetched; one named test per case. Test: `test/scripts/check-kit-starter-trust.test.ts`
- **check-kit-starter/AC-13** (risk) — Given a PR whose card names another `kit`, then red on `.kit/owned.json`, and the only repository fetched is the kit on `main`: not that other one and not the starter. Test: `test/scripts/check-kit-starter-trust.test.ts`
- **check-kit-starter/AC-14** (risk) — Given an older tag, a tag of another form, no card in the PR, an unreadable card, or a second release PR after the first landed, then the line of [check-kit](check-kit.md), and nothing is fetched; one named test per case. Test: `test/scripts/check-kit-starter-trust.test.ts`
- **check-kit-starter/AC-15** (risk) — Given a newer tag whose assembler writes down its call, while the check runs with `GITHUB_TOKEN` and `NODE_OPTIONS` set, then the arguments are exactly those of "The contract between releases", its environment is empty, its target is an empty folder and there is no `.git` beside its files. Test: `test/scripts/check-kit-starter-trust.test.ts`
- **check-kit-starter/AC-16** (risk) — Given an assembler that prints a text and ends with exit 1, exit 2 or a signal, or a tag without that file, then exit 1 with only the last line of the first table, and nothing of its text; one named test per case. Test: `test/scripts/check-kit-starter-trust.test.ts`
- **check-kit-starter/AC-17** (risk) — Given a PR that changes `scripts/kit/check-kit.mjs` and `scripts/kit/kit-card.mjs` and adds a `scripts/kit/starter-assemble.mjs`, each writing a marker when it runs, then red with those paths, there is no marker, and the files and `HEAD` of the checkout are unchanged. Test: `test/scripts/check-kit-starter-trust.test.ts`

**With the real files**

- **check-kit-starter/AC-18** (risk) — Given the branch that `starter:release` pushes in its own fixture, for a second release over a landed first one, then the check on it is green. Test: `test/scripts/check-kit-starter-real.test.ts`
- **check-kit-starter/AC-19** (risk) — Given the files of this repository as the commit of a tag, and a starter with `assemble()` of them, then green; with one changed byte in `README.md` red with only that path. So the assembler that ships in a release works with the call of the contract. Test: `test/scripts/check-kit-starter-real.test.ts`

**Output and docs**

- **check-kit-starter/AC-20** (risk) — Given extra files with a newline and `::error::`, with `##[error]`, with an escape character, with `%0A` and with 300 characters in their names, then one line per file as [check-kit](check-kit.md), "Output", writes it, and only the annotation starts with `::`. The cut at 20 is check-kit/AC-41, on the same `redText()`. Test: `test/scripts/check-kit-starter.test.ts`
- **check-kit-starter/AC-21** — Given `docs/operations/kit-release.md`, then "The kit check in the starter" has the texts of "Also affects", with closing the open PRs as the first of the four steps, and no longer says that nothing else compares the tree or that the ruleset waits for piece 4. Test: `test/docs/starter-release-docs.test.ts`
- **check-kit-starter/AC-22** — Given `starter/docs/landing-boundary.md`, then "The kit check" and "When check:kit is broken on main" have the two sentences of "Also affects". Test: `test/docs/starter-release-docs.test.ts`

## Edge cases

The messages, in the order in which they are judged. `check:kit: ` stands before each; all are exit 1.

| Situation | Message | AC |
|---|---|---|
| `kit` on `main` of another form | the line of [check-kit](check-kit.md) for a card on `main` that cannot be read | 12 |
| Trial on `main` | `main has the birth card of a trial, which names no kit release. The owner repairs it: docs/landing-boundary.md, "When check:kit is broken on main".` | 12 |
| Conflict, no card, an unreadable card, no tag, an older tag | the lines of [check-kit](check-kit.md) | 14 |
| Kit cannot be fetched | `<kit> cannot be fetched, so nothing was compared. Run the check again later.` | 11 |
| Tag is not there | `<kit> has no release <tag>.` | 11 |
| Tag outside the history of `main` | `<tag> is not in the history of main of <kit>. Nothing of it was run.` | 10 |
| Same tag, other commit | `kit release <tag> is not the one on the card of main: its tag moved in <kit>, or that card was edited. Nothing of it was run. The owner looks at both.` | 9 |
| The assembler refuses or crashes, or the trees differ without a line | `the check could not finish, so nothing is proven. Run it again. Still red: see docs/landing-boundary.md, "When check:kit is broken on main".` | 8, 16 |

The lines per difference, each after `- `, for the whole tree and so also for own, generated and shared files and the card:

| Difference | Line |
|---|---|
| Other bytes, also when the bit differs too | `<path>: edited` |
| Not there, also when a folder has that name | `<path>: missing` |
| Same bytes, other bit | `<path>: the executable bit changed` |
| Symlink or submodule in the place of a file | `<path>: is a symlink`, `<path>: is a submodule` |
| Any other entry | `<path>: is not from the kit` |

What each PR in the starter gets:

| PR | Outcome |
|---|---|
| Release PR | green; the release PR that brings a change of the check is still judged by the one on `main` |
| Hand-made edit, or one of Renovate or Dependabot | red with its files. Close it: the change goes into the kit. Renovate should be off there (a step of the owner in starter-release, Test plan; an agent cannot read it) |
| No change, or one that puts a deviating `main` back to what its tag gives, except the card (its `releaseHash` can be put back, the other fields that the check reads cannot) | green |
| One that puts an edited card on `main` back | red when `starter`, `kit` or `commit` was edited or `tag` raised, because the check goes by the card on `main` (tried). The way out is "When check:kit is broken on main" |
| Two release PRs open, one lands | the other conflicts on the tag line of the card and is red (tried): close it, and run the command again for a newer tag |
| A tag older than on `main`, or the tag of `main` moved | red; the way out is a new release |

- **The only normal way to change the starter is a kit release.** A PR that puts back an edited file on `main` is the one exception, and it brings nothing new. A check that is broken itself has the way out of `starter/docs/landing-boundary.md`.
- **Limit: a green check can be older than `main`.** The ruleset does not ask for an up-to-date branch. A branch from before 0.5.0 that sets a file to its 0.5.0 text is green on 0.5.0; when 0.6.0 lands and gives that file its older text again, the branch still lands without a conflict and changes it (tried).
  The next PR that is no release is red and names the file; a release PR replaces the whole tree and so repairs it (AC-6); `starter:release` refuses the link for the tag while that tag still has to come. After the tag only such a next PR shows it.
- **Limit: a PR from a fork.** It can bring an own workflow with a job named `check:kit`, and GitHub does not say which of the two counts. The real check is red and names that workflow as extra. So the owner lands only a branch `release/template-v…` of the repository itself, or a repair that they asked for.
- **Limit: another name for the starter.** After a rename the card names the old one, so the check takes the road of an app and refuses the next release PR as `has no release`. Until then a PR that edits a seed file or adds an own file is green there, as in an app. The owner lands that release PR as with a broken check.
- **Limit: an app whose `main` names itself as `starter`** is judged as the starter: red with every own file. Before, it was green with a warning.
- **Limit: a newer Node.** An assembler that the Node of the release before cannot run gives "could not finish" on the release PR. The way out is the same as for a broken check; the second run of `starter:release` then still proves the landed tree before the tag.

## Also affects

**Existing tests that change**, because the behaviour does: in `test/scripts/check-kit-release.test.ts` the test of check-kit/AC-30, and in `test/scripts/check-kit-fixture.ts` the helper `warned()`, which nothing else uses; in `test/docs/starter-release-docs.test.ts` the last test of check-kit/AC-38 (the ruleset line). In `test/scripts/starter-started-scripts.test.ts` the list of exceptions gets one line: `check-kit.mjs` names `starter-assemble.mjs`, which does not ship, because it runs the one of the fetched kit tag. The other tests of `check:kit` stay as they are: they prove that nothing changes in an app.

**[check-kit](check-kit.md), text that becomes untrue**; the main session changes it in this PR:

| Where | New text |
|---|---|
| "Integration" | gets `In the starter it fetches the kit instead (check-kit-starter).` |
| "Order of trust", step 1, last sentence | `In the starter itself the run goes on as in [check-kit-starter](check-kit-starter.md).` |
| "Output" | `warning in the starter` goes |
| "In the starter and in the kit", first point | `In the starter the check assembles the kit tag and wants an equal tree: [check-kit-starter](check-kit-starter.md).` |
| the same, "Required", last sentence | `The live ruleset of the starter gets it once, after the release that holds check-kit-starter has landed there (docs/operations/kit-release.md).` |
| AC-30 | `Given the starter itself, also with other capitals, and a kit that cannot be fetched, then red with the name of the kit, and nothing is fetched from the starter.` Same test file, one named test per spelling |
| AC-38 | the part on `kit-release.md` goes; check-kit-starter/AC-21 has it |
| "Edge cases", first line and row "In the starter" | `except the starter` and the row go |
| "Edge cases", limit on birth hashes | `every run is green as if in the starter, with the warning` becomes `every run judges the app as the starter, and is red with its own files` |
| "Out of scope", the check in the starter | goes |
| "Test plan", step 3 | `See the Test plan of [check-kit-starter](check-kit-starter.md).` |

[check-kit-shared](check-kit-shared.md): in "Out of scope", `the check in the starter (piece 4)` becomes `the check in the starter ([check-kit-starter](check-kit-starter.md))`. Nothing else there changes. [app-knows-its-kit](app-knows-its-kit.md), the rows of PR 4: point here. [starter-release](starter-release.md), Edge case "Someone edited the starter by hand": gets `check:kit is red until then`; its Out of scope loses `check:kit (55)`.

**`docs/operations/kit-release.md`, "The kit check in the starter"**, the whole new section; the build makes a link of `spec check-kit-starter`, as the section has for check-kit today:

````markdown
In the starter `check:kit` (spec check-kit-starter) assembles the kit tag that the birth card names and wants exactly that tree. So every PR that changes something else than a release is red: close it, and make the change in the kit.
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
````

Later, between the table of red PRs and "Once: make it a required check", the page got "First: it has to start": GitHub may not start the workflow in a public repository. That text stands only on the page.

**`starter/docs/landing-boundary.md`**, which apps and the starter share. "The kit check", after "Compared" and its list: `In the starter repository itself the check builds that release from the kit and compares every file: nothing there is the app's own.` "When check:kit is broken on main", after the three steps: `In the starter repository itself step 2 is the next release PR, because a repair is made in the kit; only an edited birth card is put back with a PR of its own.` The steps and the list of files that can be broken fit both and stay.

**Other docs.** The header of `scripts/kit/check-kit.mjs`; `docs/how-it-works.md`, row "Kit check" (`in the starter it assembles the kit tag and wants an equal tree`); `app-updates.md` §6 (a sentence that points here) and §13; ticket 55 (piece 4 with this spec, and its box) and its row in the README of the tickets; a changelog fragment.

**Rules that the change meets:** template-repo/AC-10 and starter-release/AC-22 (the kit and the starter come from the card, no literal); starter-release/AC-23 (a text for an app does not name `starter:release`; the red text names only the page in the kit); starter-release/AC-25 (AC-19 starts with `if (!inTemplate(ROOT)) return;`); a hash in a test only with `sha256:` before it; check-kit/AC-37 already covers the three scripts and the assembler.

**Checks.** `pnpm ratchet`, `check:budget`. Not touched: the workflow and check-kit/AC-33, `starter/github/ruleset.json`, `check:migrations`, `check:secdef`, `test:db`, `test/security/app/resources.ts`, the role gate and any `allowed-tools`.

## Out of scope

- What `check:kit` does in an app, and updating an app (ticket 59).
- Comparing what already landed: `starter:release` does that before the tag.
- Replaced migrations (ticket 58): the assembly makes them, so they pass here without a rule.
- Proving that the content of a release is right.

## Test plan

1. Commit this spec. Then `kit-card.mjs` with the final signatures of `entryProblem()`, `redText()` and `treeLines()` as stubs, the tester's ACs marked risk, and the build. First move the two functions out of `kit-compare.mjs`, with every existing test of `check:kit` green and unchanged.
2. Before the review, once on the real repositories: a clone of the starter on `template-v0.5.0`, a PR ref without a change and one with an edit, with `REPO` of the starter. The two outputs go in the PR.
3. **On GitHub**, because no test proves the trigger, the token or the annotation: the four steps of "Once: make it a required check", once the check starts at all ("First: it has to start"). The first release PR with this check on `main` there is the one after that. The outputs go in ticket 55, and its box is ticked then.

Tried on 26 December 2026 with git 2.43 and Node 26.15, with a prototype of these steps:

- **Equal.** The kit commit of `template-v0.5.0`, assembled in plain files without an install and with an empty environment, has the tree id of the starter commit 7c6ad819: 1159 files, no difference.
- **Time.** The whole check over the real repositories took 3.6 s: 2.6 s for the fetch of the kit (28 MB), 0.3 s writing its files, 0.2 s assembling, 0.1 s for the tree. The job limit of 5 minutes stays.
- **Red, each with its one line:** an edited, missing and extra file, a changed bit, a symlink in place and extra, a submodule, an edit under a `.gitattributes`, two files under `.gitignore`, only CRLF, a folder in the place of a file (two lines), a newline in a name. An empty folder entry: "could not finish".
- **Releases.** A simulated `template-v0.6.0` on the kit's `main` over 0.5.0: green with 1162 files, also with other capitals in `REPO`; with one hand edit red. An older tag, an absent tag, the moved tag of `main`, a tag outside `main` and a crossing release PR: each refused.
- **A hand edit already on `main`.** A PR that does not touch it is red with that file; one that puts it back, and the next release PR, are green.
- **Attributes.** A small kit with `eol=crlf ident filter working-tree-encoding` on every file: the object ids stay those of the kit.
- **The live ruleset** (read on GitHub): the 14 checks of the shipped file without `check:kit`.

Read, not tried: that `jdx/mise-action` keeps its token to itself (its `action.yml` at the pinned commit). Not tried: the run on GitHub.

## Open questions

No question is open.

- **OV-1 ✅ decided** — The starter assembles the named kit version itself and compares everything; apps and their updates stay out; it works from the release after landing, and the owner then adds `check:kit` once to the live ruleset (plan card, handed over by the main session).
- **OV-2 ✅ decided** — Technical choices, not decisions of the owner: the verdict on tree ids, the existing command line of the assembler as the contract, the kit without credentials and the assembler without environment, no code shared with `starter-release.mjs`, no new file. The PR names them.
