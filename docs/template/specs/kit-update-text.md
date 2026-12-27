---
status: approved
namespace: kit-update-text
---

# The PR text of a kit update

Piece 3 of ticket 59 of the plan `framework-refactor` (`docs/plans/backlog/app-updates.md` §8 step 6, §9 and §11). Ultra: text from outside goes into a PR, a script changes what `main` demands, and the guard of the app changes. The tester writes the tests of the ACs marked **risk** first, the skill `security-review` runs next to the reviewer, and the owner lands each PR.
It builds on [kit-update-apply](kit-update-apply.md); where this spec says nothing, that one holds.
No ADR: no provider, auth model, money or integration changes, and nobody gets a right. The guard only refuses one thing more.

**It asks nothing of the contract between releases.** All of this is update code, which comes with the new release. So an app with the launcher of piece 2 gets it with a later release, and nothing here has to be ready before the first one. What changes is what `kit-plan-apply.mjs` stores beside the branch and its last lines.

## Goal

After `pnpm kit:update <tag> --apply` the PR of the update says, in a text that is ready to paste, what the owner has to do and when, what the app may have to change, and what was chosen for it.

## Roles and who sees what

| Who | Notices |
|---|---|
| Owner of an app | the steps before and after landing with their moment and command, first in the PR; carries them out in a terminal of their own |
| Main session in an app | puts the text in the PR; reads the difference in the files that are the app's |
| Every agent in an app | the guard refuses `starter/scripts/github-ruleset.mjs`, as it refuses `gh api` on rulesets |
| Administrator of a database | what to run before the deploy, when `db/init` changed |
| Agent in the kit | a red test when `db/init` changes without steps |

## Data changes (with grants)

n/a — no migration. The steps for `db/init` are text that a person carries out.

## Routes and error codes

n/a — commands without a route or permission. The messages are under "Reuse and UX".

## Integration

n/a — GitHub is no partner of the app here. The calls to its API are under "The ruleset".

## Copy the shape of

- `scripts/kit/starter-release.mjs` — `prText()`: a PR text of at most 60,000 characters with all text from elsewhere in a fence
- `scripts/kit/kit-plan-apply.mjs` — the objects that go to the app and the branch that comes last
- `starter/scripts/github-ruleset.mjs` — `applyRuleset()` with a `run` that the tests give, and `rulesetProblems()` before every write
- `test/starter/guard-schema-from-ci.test.ts` — one script by name in the guard of the starter

## Reuse and UX

- Existing components: `planOf`, `gitBytes`, `shown`, `releaseHash`, `releasedValues`, `requiredChecks` and `contextOf` of `kit-merged.mjs`, `programEnv` of `pr-merge.mjs`. No new package.
- States, focus order and keyboard: n/a, no screen.

### Where the text is

`--apply` makes two files and stores them in the git directory of the app, beside the branch and not in it:

| File | Holds |
|---|---|
| `pr.md` | the text for the PR |
| `seed-files.diff` | the difference between the two releases in the files that are the app's (the list "Yours, and changed in the kit") |

Together they are one git tree under the name `refs/kit-update-text/<new tag>`. It is read with:

```text
git show refs/kit-update-text/<new tag>:pr.md
git show refs/kit-update-text/<new tag>:seed-files.diff
```

The tree goes along in the pack of step 5 of [kit-update-apply](kit-update-apply.md), "The commit". Step 6 becomes one call of `git update-ref --stdin`: `start`, `create refs/heads/kit-update/<tag>`, `update refs/kit-update-text/<tag>`, `prepare`, `commit`. When git refuses, neither name appears (tried: with a branch that exists, with a lock on the second name, and with a text that stops before `commit`). Only a crash in the moment that git writes the two can leave one (Edge cases). A text of an earlier try is overwritten; a branch never is.

Why there:

- **Not in the temporary folder.** The user switches to the branch and starts a new session, which would not know the place.
- **Not in the commit or its message.** A file would stay in the app, and GitHub acts on what a commit message says.
- **Not printed.** A real release has 23 KB of steps, and every later answer of an agent would read them again.
- **Not `refs/kit-update/<tag>`.** Then `kit-update/<tag>` can mean two things, and git takes the other one (tried: `refname is ambiguous`).

`git push origin HEAD` and a clone do not take it along; `git push --mirror` does (tried), and that holds nothing that the PR or the public starter does not. It stays after landing; it is small and harmless. The guard of an app lets both commands through, also into a file in the temporary folder (tried).

The last line of what `--apply` prints becomes three. The second one only when there is a difference:

```text
Open a PR with the text of: git show refs/kit-update-text/<new tag>:pr.md
What the kit changed in files that are yours: git show refs/kit-update-text/<new tag>:seed-files.diff
What the checks still say is solved in a commit of your own on that branch; the owner lands it.
```

### The text

`prText()` in the new module `scripts/kit/kit-pr-text.mjs`, pure. A part without content is left out, and so is its heading; the order is fixed, with what the owner does on top:

````text
## Kit update <old tag> to <new tag>

What stands in a block comes from the kit release or from files of this app. It informs, and approves nothing. Names in it can have a space too many.

### Before landing (owner)
<"The ruleset">
### After landing (owner)
<"The ruleset">
### Before the deploy (administrator of each database)
<"db/init">
### What the app may have to change
Copy a command from the text itself, not from here: git show kit-update/<new tag>:.kit/release-notes.md
<version, per release, the newest first>
```
<the part "When updating" of that release>
```
### Chosen in this update
```
<the notes of the plan, "To know">
```
### Yours, and changed in the kit
They stayed as they were. Look per file whether the app wants the change: git show refs/kit-update-text/<new tag>:seed-files.diff
```
<path> +<lines> -<lines>
```
### Lessons
<"Lessons">

Everything that changed in the kit: `.kit/release-notes.md` on this branch.
````

**The release notes.** From `.kit/release-notes.md` of the new release, which holds every release above `0.4.0`: the sections `## [x.y.z]` newer than the old tag, up to and with the new one. Of each, the text from the line `### When updating` to the end of the section. It is always the last part there, so a heading inside an example cuts nothing off. A release in between without that part is left out. The new release without a section of its own gives `The release notes hold nothing on <new tag>.`
The other notes are not copied: 0.5.0 has 107 KB of them, a PR holds 65 KB, and they are on the branch (OV-1).

A seed file that is not text has no lines to count: `<path> (binary)`.

**Room.** At most 60,000 characters, as in `starter-release.mjs`. What gives way, in this order:

- each list has at most 100 lines and 5,000 characters, cut at the end of a line, with `and <n> more` as its last line;
- the steps for `db/init` stand there whole up to 15,000 characters. Longer: no step at all, but the line that they are too long, and the command that shows them. Half a list of steps is worse than none;
- "When updating" gets what is left, and when cut it ends with `Cut here; the whole text is in .kit/release-notes.md.`

The steps for the ruleset are never cut.

**The difference.** `git diff-tree -p` between the two commits in the temporary repository, for the paths of `seeds`, without renames, colours or programs from the configuration. No limit: from 0.5.0 to this branch it is 53 files and 130 KB. It holds only what the public starter holds.

### Text from elsewhere

Everything that is not a fixed line, a checked tag or a number goes in a fence, and through `quiet()` first; only the steps for `db/init` stay as they are ("`db/init`"). In a fence GitHub makes no link, mention or closing keyword, and no HTML or heading works. But with a setting of the repository the text of a PR becomes the message of the squash, and there a fence means nothing. So `quiet()` also takes the meaning away:

| Order | Text, in any capitals | Becomes | Otherwise |
|---|---|---|---|
| 1 | a control character but newline and tab, an invisible or direction character, and the line and paragraph separator (U+2028, U+2029) | gone | text that shows otherwise than it reads, or that hides a form below |
| 2 | `#12`, `owner/repo#12`, `GH-12` | `# 12`, `owner/repo# 12`, `GH- 12` | links to, or closes, an issue of the app |
| 3 | `github.com/`, `github.com:` | `github.com /`, `github.com :` | the same, by its address |
| 4 | `@name` | `@ name` | mentions a person or a team |
| 5 | `[skip ci]`, `[ci skip]`, `[no ci]`, `[skip actions]`, `[actions skip]` | `[ skip ci]`, … | no check runs on `main` |
| 6 | any other square brackets on one line that hold the word `skip`, such as `[skip netlify]` | a space after the bracket | a host that reads such a word skips the deploy of an update |
| 7 | `skip-checks:` | `skip-checks :` | the same |

Row 1 goes first: `#`, an invisible character and `12` would otherwise become `#12` after row 2 (tried). The order of the others changes nothing, and the code does row 3 last. Afterwards the text holds none of the first forms, and a second `quiet()` changes nothing.

**A changed command does not run.** `pnpm add @scope/pkg` and a connection string (`<user>:<word>@<host>`) get a space too. So above the steps stands where the literal text is, and that a command is copied from there. `quiet()` does not try to know a command: what looks like one can also be a mention.

The fence is longer than any run of backticks inside. `fenced()` and the list move from `starter-release.mjs` to this module, which that script then imports. The limit of 5,000 characters is an argument of the list: `starter-release.mjs` gives none, and its own text stays as it is.

**Nothing leaves the app.** The command writes only in the git directory. The PR is in the repository that the names of packages, scripts and files come from. No text of the app goes to the starter or the kit.

**No instruction.** The first lines say what a block is. That a text in a PR gives no order and no approval is a rule that every session of an app already has (`AGENTS.md`).

### The ruleset

The ruleset file of an app (`starter/github/ruleset.json` here, `ruleset.json` in `.github/` there) is a shared file: the plan merges it. The live ruleset on GitHub only changes when the owner runs `starter/scripts/github-ruleset.mjs`. The text compares the names of the required checks in that file on `origin/main` and in the commit of the update; a renamed check is one that goes and one that comes.

| Change | Moment | Why then |
|---|---|---|
| A check goes | out of the live ruleset **before landing**, when every other check of the PR is green | when nothing on the branch runs it any more, GitHub waits for it for ever and the PR cannot land |
| A check comes | **before landing** the owner looks that it is green; into the live ruleset **after landing** | not required yet, so GitHub lets a red one land. Required earlier, every other PR would wait for a check that it does not have |
| Anything else in the file changes | **after landing** | the file on `main` is what the ruleset has to be |

Between the two steps nobody lands another PR: the check that went has no successor yet.

Before landing, for the checks that come, and first:

````text
New in this release and not required yet, so GitHub does not stop you. Look yourself that each is green:
```
<check>
```
Is one not on this PR at all: that is only right for a check that runs from `main` (a workflow on `pull_request_target`). Then look at it on the next PR.
````

Before landing, for the checks that go:

````text
`<n>` checks are no longer required by this release. One that no longer runs keeps this PR waiting for ever. Do this when every other check is green, in a terminal of your own, in a checkout of this branch:
```
node scripts/github-ruleset.mjs <owner>/<repo> --without '<check>' '<check>'
```
Then land this PR at once and do the step after landing. Land nothing else in between.
````

After landing, when the file changed:

````text
In a terminal of your own, in a checkout of `main` after `git pull`:
```
node scripts/github-ruleset.mjs <owner>/<repo>
```
It makes the ruleset on GitHub equal to `<file>`. New required checks:
```
<check>
```
An open PR waits for them until `main` is merged into it.
````

`<file>` is the path of `ruleset.json` in `.github/`, written out; `<owner>/<repo>` stays as it is: the update code does not know the repository, and the main session fills it in when it opens the PR. A name of a check goes in the command in single quotes when it starts with a letter or digit and has only letters, digits, spaces and `: . _ / -`, and `quiet()` leaves it as it is: a command with a changed name would name another check. An app may give an own check any name, also with brackets. For one check the line says `check is`. Another name stands in a block below the command, with an invisible or control character written out (`shown()`), so it cannot pass for the name of another check, after `Take these out in GitHub yourself: Settings, Rules, Rulesets, main:`; without any other name there is no command. When the file on `origin/main` is not a whole ruleset, the text would call every check new: then the update stops with R16.

**The script**, `starter/scripts/github-ruleset.mjs`, gets one form more. Without `--without` nothing changes: it writes the whole file.

```text
node scripts/github-ruleset.mjs <owner>/<repo> --without <check> [<check> …]
```

1. `rulesetProblems()` judges `ruleset.json` in `.github/` of this checkout first: a file without a list would let every name through. Then each name is not in it. So it can only take away what the update takes away, and it stops when the owner is on the wrong branch.
2. It finds the live ruleset `main` as now, and reads it whole. None: it stops.
3. It takes the named checks out of the live ruleset and leaves all the rest: also a check that only the live one has.
4. `rulesetProblems()` judges the result before anything is written. So it stops when no check is left, when the live ruleset has a bypass actor, and when a check in it is not from GitHub Actions. A live ruleset with more than one rule for required checks is refused too, because the judgment looks at one.
5. It writes `name`, `target`, `enforcement`, `bypass_actors`, `conditions` and `rules`, and nothing else that GitHub gave.

| Case | Line | Exit |
|---|---|---|
| Written | `ruleset main updated on <repo>: no longer required: <checks>` | 0 |
| Written, and a name was not required | the line above, and `not required, so nothing to take out: <checks>` | 0 |
| None of them is required any more | `ruleset main on <repo> does not require <checks>: nothing to do` | 0 |
| A name is in the file | `<check> is still in .github/ruleset.json of this checkout. Are you on the branch of the update? Nothing was written.` | 1 |
| The file is no whole ruleset | `Ruleset refused:` with its lines, before any call | 1 |
| More than one rule for required checks in the live ruleset | `The live ruleset main has more than one rule for required checks. Nothing was written.` | 1 |
| No ruleset `main` | `<repo> has no ruleset main. Nothing was written.` | 1 |
| GitHub answers with something that is no JSON | `The answer of GitHub is no JSON. Nothing was written.` | 1 |
| `rulesetProblems()` finds something | `Ruleset refused:` with its lines, as now | 1 |
| No name, or one of another form | the usage line, with both forms | 1 |

**Who.** Only the owner, as the setup already says (`docs/nieuwe-app.md`, 6.3). The guard of the app refuses to start the script, for every role: by its path behind any program that runs a script, also behind `exec` or `dlx` of a package manager, by its name in `package.json` (`github:ruleset`) with `pnpm`, `npm`, `yarn` or `node --run`, and by a pattern of `pnpm` in the place of the script (`/^github:/`). A pattern that is more than plain text is not run, because it could keep the guard busy too long: it counts as fitting. A form that it does not know, such as a glob or a variable in the path, gets the question of the general rules. That is as it refuses `gh api` on rulesets: `the owner runs github-ruleset.mjs in a terminal of their own: it changes what main demands`. Reading the file with a program that only reads stays allowed. The refusal is a function of its own in the guard, beside any general rule on scripts, so a change of that rule does not lift it. An agent reads the active rules, as the skill `deliver` tells it, and says when only a check that goes is still waiting. This stops a mistake; the control stays the owner reviewing and landing the PR in the GitHub UI.

### `db/init`

These files run only on a new, empty database. A role or a right that a release adds there does not reach a database that exists, and CI stays green without it.

**What a release holds.** The new file `docs/operations/db-init-changes.md`, class `kit`: a heading per state of `db/init`, the oldest first, with the steps from the state before it to this one:

```text
# Changes in db/init for databases that exist

## sha256:860d204c5498b3c19ac099e4c38b20a8214119c77dcf90d0825fc2d10483bb39

The state of release 0.5.0. Nothing to do.
```

The value is `releaseHash()` of the files in `db/init/`, with the same rules as on the birth card. A change without an effect on an existing database, such as a comment, also gets a heading, with `Nothing to do.` No versions: a release can hold several changes or none, and an app can skip one.

**No state twice.** When `db/init` goes back to what it was before (A, B, A), the last state would have the heading of the first, and an app on it would seem to be ready. So a heading stands there once, and the kit makes the state a new one: a comment in the file in `db/init/` that says why it went back. The test says so when the heading to write is there already.

**The steps stay literal.** Someone runs them on a database, so nothing may be changed in them. They go in a fence and not through `quiet()`. In exchange the kit test refuses in this file every form of the table in "Text from elsewhere". One difference: `@` directly behind a letter or digit is allowed, because `user:pass@host` is no mention. A closing word such as `Closes` only works with a number or address behind it, and those are refused. The secrets check refuses a whole connection string, so a step writes a placeholder such as `<user>:<password>@<host>`.

**In the kit** a test is red when the last heading is not the state of `db/init`, and prints the heading to write (AC-28). So a release without steps cannot be made by mistake.

**In an update** the state of the old release and that of the new one are computed from their files. The same: nothing. Otherwise the file of the new release has the old state and after it, as the last one, the new state; the text gets the steps under every heading after the old state, in their order:

````text
`db/init` changed. A database that exists does not get this by itself, and the checks stay green without it. Run this on every database of the app, before the migrations of this version:
```
<steps>
```
The same steps: git show kit-update/<new tag>:docs/operations/db-init-changes.md, after landing git show origin/main:docs/operations/db-init-changes.md
Fill in secrets from the secret manager, never here. The roles as they should be: `docs/operations/rollen.md`.
````

**The refusal.** When that does not hold, or the file is not there, the release is refused in both forms of the command, as **N9**, between N6 and N4: `kit:update: kit release <new tag> changes db/init and does not say what to do for databases that exist. Do not use it; report it as a kit lesson. Nothing was written.`

`docs/operations/rollen.md` already ships (`.kit/starter.json`), and gets a line that points to the new file.

### Lessons

The marker, its form and where it stands are those of [kit-lesson-marker](kit-lesson-marker.md). `markersIn()` of `scripts/kit/lesson-marker.mjs` reads them; this part has no reader of its own.

**What a release solves** stands in its notes, in a fixed phrase in an item: `solves lesson #<nr>`. No new key in a fragment and no new heading: the readers of the changelog stay as they are. A mention without that phrase means nothing: the changelog names dozens of lessons, mostly as a source. The skill `deliver` of the kit asks for the phrase in the fragment of a PR that closes a lesson.

**What the app has.** Every right marker in the files of the app on `HEAD`. Which files are read is said in kit-lesson-marker, "What is read", with the classes of the new release: own, seed and shared files, so also the marker in `keywords` of `package.json`; not kit and generated files, Markdown, a binary file, a link or a submodule. A marker in a wrong form is not listed: `lint` of the app is red on it.

````text
Solved in this release; look whether the workaround can go:
```
<path>:<line> <kit>#<nr>
```
Never sent to the kit; send it, or say why not:
```
<path>:<line>
```
````

`<kit>` is the name on the birth card, with `# <nr>` after `quiet()`. A marker of a lesson that these releases do not name is left out. The command takes nothing away.

## Acceptance criteria

"Each" means one named test per case. "Unchanged" means byte for byte the same. The tests do not ship. Those that need the real repository or assembly start with `if (!inTemplate(ROOT)) return;`.

**3a: the text and where it is**

- **kit-update-text/AC-1** (risk) — Given an update that fits, then after `--apply` `refs/kit-update-text/<tag>` is a tree with exactly `pr.md` and `seed-files.diff`, `git show` gives both from the main checkout and a linked worktree, and the commit of the branch and its message are those of kit-update-apply/AC-1 and AC-2. Test: `test/scripts/kit-update-text.test.ts`
- **kit-update-text/AC-2** (risk) — Given a branch that appears after the plan, a lock on `refs/kit-update-text/<tag>`, a name in the way at `refs/kit-update-text` or below `<tag>/`, or a `git` that gives `update-ref` half of its input, then neither name is made or moved, with N7 for the first and R16 for the others; and given a `git` that ends with 0 and made only the branch, then R16; each. Test: `test/scripts/kit-update-text.test.ts`
- **kit-update-text/AC-3** (risk) — Given a text of an earlier try whose branch is gone, then a new `--apply` puts the new text there; and `git switch kit-update/<tag>` and `git rev-parse kit-update/<tag>` give the branch, without a word on an ambiguous name. Test: `test/scripts/kit-update-text.test.ts`
- **kit-update-text/AC-4** — Given an update with and without a changed seed file, then the last lines of the output are those of "Where the text is", with and without the line on the difference. Test: `test/scripts/kit-update-text.test.ts`
- **kit-update-text/AC-5** (risk) — Given a plan with a note, a seed file and steps in the release notes, then exactly the text of "The text"; and given a plan with only one of those, only that heading; each. Test: `test/scripts/kit-pr-text.test.ts`
- **kit-update-text/AC-6** (risk) — Given `N`, `N+1` and `N+2` with steps in each and an example with `### x` and `## x` in one, then from `N` to `N+2` the text has the whole steps of `N+2` and then `N+1`, and nothing of `N`; the versions `0.9.0` and `0.10.0` in the right order. Test: `test/scripts/kit-pr-text.test.ts`
- **kit-update-text/AC-7** — Given notes without a section on the new release, or no notes, then the line that says so. Test: `test/scripts/kit-pr-text.test.ts`
- **kit-update-text/AC-8** (risk) — Given each form of the table in "Text from elsewhere", also with other capitals (`GitHub.com/`, `gh-12`, `[Skip CI]`) and with an invisible character inside (`#`, U+200B, `12`; `@`, U+2060, `name`; `[`, U+200B, `skip ci]`), a run of five backticks, `</details>`, a heading and a line `Closes #12`, in the release notes and, where the form of a name allows it, in a note of the plan and a path, then the text outside the fences has only fixed lines, tags and numbers, the whole text holds none of the first forms (but for the steps for `db/init`, AC-26), and `quiet()` on it changes nothing; each. Test: `test/scripts/kit-pr-text.test.ts`
- **kit-update-text/AC-9** (risk) — Given steps of 100,000 characters in the notes, 1,000 seed files and 1,000 notes, then the text is at most 60,000 characters, every fence is closed, each list ends with `and <n> more` with the right number, and the steps of the notes end with the line on the cut. Test: `test/scripts/kit-pr-text.test.ts`
- **kit-update-text/AC-37** (risk) — Given steps with `pnpm add @scope/pkg` and a connection string (`<user>:<word>@<host>`, put together in the test), then both have a space in the block, the line above it names the command, and that command gives both as they were. Test: `test/scripts/kit-update-text.test.ts`
- **kit-update-text/AC-38** (risk) — Given only the branch, as after a crash, then `--apply` gives N7, and after the branch is renamed both names; given only the text, then `--apply` gives both. Test: `test/scripts/kit-update-text.test.ts`
- **kit-update-text/AC-10** (risk) — Given a changed, a deleted, a binary and an unchanged seed file, and one that the app edited, then `seed-files.diff` is the difference between the two releases for the first three, holds nothing of the app, and the counts in the list are those of the difference. Test: `test/scripts/kit-update-text.test.ts`
- **kit-update-text/AC-11** (risk) — Given `diff.external`, `diff.noprefix` and `color.ui=always` in the configuration of the app and the user, then the same `seed-files.diff` and no program runs. Test: `test/scripts/kit-update-text.test.ts`
- **kit-update-text/AC-12** — Given the real assembly, then `kit-pr-text.mjs` is in it with class `kit`, imports only `node:` modules and kit files and holds no name of the kit repository; the path table and `.github/CODEOWNERS` name it; and the PR text of the starter is unchanged. Test: `test/scripts/kit-update-ships.test.ts`
- **kit-update-text/AC-13** — Given the real changelog, then in each released section above `0.4.0` the part `### When updating` is the last one. Test: `test/scripts/kit-pr-text.test.ts`
- **kit-update-text/AC-14** — Given `starter/docs/landing-boundary.md`, then "Updating the kit" has the steps of "Also affects". Test: `test/scripts/kit-update-ships.test.ts`
- **kit-update-text/AC-35** (risk) — Given the real repository before 3c is built, then the state of `db/init/` is the one written out in the test, and the message says to build 3c first. Test: `test/scripts/kit-db-init-pin.test.ts`

**3b: the ruleset**

- **kit-update-text/AC-15** (risk) — Given an update that adds, removes or renames a required check, then for the first the look at the new one before landing and the step after it, for the second `--without` with that name before landing and the step after it, and for the third all of these, with the look first; each. Test: `test/scripts/kit-pr-text-ruleset.test.ts`
- **kit-update-text/AC-16** (risk) — Given an own check of the app beside them, or an own check that becomes the kit's, then it is named in neither step; given another change in the ruleset, then only the step after landing, without a list; given only another order or layout, then none; given a file on `origin/main` that is no whole ruleset (`{}`, broken JSON, none), then R16 and neither name; given a commit on the branch of the app that already drops the check, then the step before landing still names it; each. Test: `test/scripts/kit-pr-text-ruleset.test.ts`
- **kit-update-text/AC-17** (risk) — Given a live ruleset with the named check, another check and a parameter that the file does not have, then `--without` writes that ruleset without the check and with all the rest, only the six fields, by one call to that id. Test: `test/starter/github-ruleset-without.test.ts`
- **kit-update-text/AC-18** (risk) — Given a name that is in the file, no ruleset `main`, a live bypass actor, a live check of another `integration_id`, no `bypass_actors` in the answer, `enforcement` off, the last required check, more than one rule for required checks, an answer that is no ruleset or no JSON, or a file that is no whole ruleset (`{}`, `null`, `[]`, a rule without a list), then exit 1 with its line and no writing call; each. Test: `test/starter/github-ruleset-without.test.ts`
- **kit-update-text/AC-19** (risk) — Given a check that is no longer required, then exit 0 and no writing call; and given two of which one is, then only that one goes and the other is named as not required. `--without` without a name, twice, before the repository, or with a name with a quote gives the usage line without a call; each. Test: `test/starter/github-ruleset-without.test.ts`
- **kit-update-text/AC-20** (risk) — Given `starter/github/ruleset.json`, then every required check has a name that fits the command. Given a check that goes with `(`, `'`, a newline or `-` in front, an invisible character, or a form that `quiet()` changes (`GH-12 e2e`), alone and beside an ordinary one, then it stands in the block for GitHub, the invisible character written out, and not in a command; each. Test: `test/scripts/kit-pr-text-ruleset.test.ts`
- **kit-update-text/AC-21** (risk) — Given `node scripts/github-ruleset.mjs` with a repository, with `--without`, without arguments, with `./` before it, under other capitals, and behind `pnpm exec`, `npm exec node`, `yarn exec node`, `pnpm dlx tsx`, `env` and in a longer line; and `pnpm github:ruleset`, `pnpm run`, `npm run`, `yarn` and `node --run` with that name, and `pnpm run "/^github:/"`, and a pattern that is more than plain text, then the guard refuses it for the main session, the developer and every other role; each. `cat`, `git diff --` and `git show` on the file, another script under `scripts/`, and `pnpm` with an absolute path, stay as they were. Test: `test/starter/guard-github-ruleset.test.ts`
- **kit-update-text/AC-22** (risk) — Given the command of the text of AC-15 with a removed check, run by the script on the ruleset of the old release, and then the whole file of the new one, then after the first the checks are those that both have, and after the second those of the new file. Test: `test/scripts/kit-pr-text-ruleset.test.ts`

**3c: `db/init`**

- **kit-update-text/AC-23** (risk) — Given an update with the same `db/init`, then no part on it, also when the new release has no file with the changes. Test: `test/scripts/kit-db-init.test.ts` (new)
- **kit-update-text/AC-24** (risk) — Given three states and an app on the first, on the second and one that skips a release, then the text has the steps after its own state, all and in order; each. Test: `test/scripts/kit-db-init.test.ts` (new)
- **kit-update-text/AC-25** (risk) — Given a changed, added or deleted file in `db/init/`, or only another mode, and no file with the changes, one without the old state, one without the new state, one with the new state before the old one or not last, or a state that stands there twice, then N9 in both forms of the command, and the git directory is unchanged; each. Test: `test/scripts/kit-db-init.test.ts` (new)
- **kit-update-text/AC-26** (risk) — Given steps with a line `## sha256:` of another form in an example, a connection string (`<user>:<word>@<host>`, put together in the test) and a run of backticks, then they stand in the text byte for byte, in a closed fence. Test: `test/scripts/kit-db-init.test.ts` (new)
- **kit-update-text/AC-36** (risk) — Given a file with the changes that holds a form of the table in "Text from elsewhere", also with other capitals or an invisible character inside, then the check of the kit test refuses it and names the line; each. `user:pass@host` is allowed, and the real file passes. Given a state that stands there already, then its message says to add a comment. Test: `test/scripts/kit-db-init.test.ts` (new)
- **kit-update-text/AC-39** (risk) — Given the notes, seed files and notes of the plan of AC-9 and steps for `db/init` of 15,000 characters, then the text is at most 60,000 characters and those steps are whole. Given 15,001, then none of them, and the line with the command that shows them. Test: `test/scripts/kit-db-init.test.ts` (new)
- **kit-update-text/AC-27** — Given a release that is N6 and N9, and one that is N9 and N4, then N6 and N9. Test: `test/scripts/kit-db-init.test.ts` (new)
- **kit-update-text/AC-28** (risk) — Given the real repository, then the last heading of `docs/operations/db-init-changes.md` is the state of `db/init/`, no heading stands there twice, and each has text under it; the message of the test gives the heading to write. Test: `test/scripts/kit-db-init.test.ts` (new)
- **kit-update-text/AC-29** — Given the real assembly, then `db-init-changes.md` and `rollen.md` are in it with class `kit`, and `rollen.md` names the other. Test: `test/scripts/kit-update-ships.test.ts`

**3d: lessons**

- **kit-update-text/AC-30** (risk) — Given `solves lesson #12` in `N+1` and `lesson #13` in `N+2`, and markers of both, then from `N` to `N+2` only that of 12 is named as solved, with its path, line and the kit of the card; from `N+1` neither. Test: `test/scripts/kit-lesson-markers.test.ts` (new)
- **kit-update-text/AC-31** (risk) — Given `kit-lesson: to-file` in an own file, a seed file and `keywords` of `package.json`, then each is listed as never sent; in a kit, generated, Markdown or binary file and behind a link, none; each. Test: `test/scripts/kit-lesson-markers.test.ts` (new)
- **kit-update-text/AC-32** — Given `kit-lesson: #12a`, `kit-lesson:#12` and a second marker on one line, then none is listed, and a number of ten digits is; each. Test: `test/scripts/kit-lesson-markers.test.ts` (new)
- **kit-update-text/AC-33** (risk) — Given a marker on a line with other text of the app, then the list has only the path, the line number and the lesson. Test: `test/scripts/kit-lesson-markers.test.ts` (new)
- **kit-update-text/AC-34** — Given the skill `deliver` of the kit, then it asks for `solves lesson #<nr>` in the fragment of a PR that closes a lesson. Test: `test/rails/deliver-solves-lesson.test.ts` (new)

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| The text is needed in a new session | `git show` with the tag; the landing document and the output of `--apply` name it | n/a |
| A crash while git writes the two names | the branch without the text: rename or delete the branch, and run it again. The text without the branch: run it again, it is overwritten (both tried). A `.lock` file that stays behind: R16, and the owner removes it when no `git` runs | N7 or R16 |
| A `git` that ends with 0 and made only the branch | not seen from a real git. R16, which says that a new branch is whole and not that its text is missing; the way out is that of the row above. Accepted | R16 |
| Something has the name `refs/kit-update-text`, or one below `refs/kit-update-text/<tag>/` | git refuses both names (tried). The owner takes it away with `git update-ref -d <name>`; the guard refuses that to an agent | R16 |
| Another clone or a cloud session of the same app | the text is not there: it was never pushed. The PR has it, or `--apply` runs again there after the branch is renamed | n/a |
| `db/init` goes back to an earlier state | the kit adds a comment there, so that it is a new state with steps of its own | n/a |
| The kit changes the ruleset file and the owner never ran the script | `--without` finds nothing or no ruleset and says so; the step after landing makes it right | exit 0 or 1 |
| The live ruleset has a check of another app than GitHub Actions, or a bypass actor | `--without` refuses, as the whole form does. The owner takes the named check out in GitHub: Settings, Rules, Rulesets, `main`; the step after landing makes the rest right | exit 1 |
| The live ruleset has a check that is not in the file | `--without` leaves it; the step after landing takes it away, as that form always did | n/a |
| The owner did the step before landing, and the PR is not landed after all | the check is no longer required. `node scripts/github-ruleset.mjs <owner>/<repo>` in a checkout of `main` puts it back | n/a |
| A new check runs on `pull_request_target` | it runs only from `main`, so not on the PR of the update: one more reason to require it after landing | n/a |
| The update is made again after `main` moved | the text is made again with it | n/a |
| An old release without `db-init-changes.md`, such as 0.5.0 | only the file of the new release is read | n/a |

### Known limits

- **A forgotten phrase.** A lesson that is solved without `solves lesson #<nr>` in the notes is not named. The workaround then stays, which is safe.
- **A step that is wrong** is not seen by any check: the test wants steps, not right ones. The reviewer of a change in `db/init` reads them, and `docs/operations/rollen.md` says how the roles have to be.
- **What the API of GitHub gives and takes** for a ruleset is not tried. The first run on a real repository is that of ticket 62.

## Also affects

**3a.** New `scripts/kit/kit-pr-text.mjs`: in `files` of `.kit/starter.json`, with a `besluit-pr` entry in `.claude/gates.json` and a line in `.github/CODEOWNERS`. `kit-plan-apply.mjs` (step 5, 6 and the last lines), `scripts/kit/starter-release.mjs` (imports what moved). A small test pins the state of `db/init` until 3c is there (AC-35).
`starter/docs/landing-boundary.md`, "Updating the kit", steps 7 and 8 become:

```text
7. Open a PR. Its body has your own words first, then the text of `git show refs/kit-update-text/template-v<x.y.z>:pr.md`, with `<owner>/<repo>` filled in. When a check is red, that text and `git show refs/kit-update-text/template-v<x.y.z>:seed-files.diff` say what the kit changed: solve it in a commit of its own on this branch.
8. The owner does the steps under "Before landing", lands it, and does those under "After landing". The update is complete when all required checks are green and it is on `main`.
```

**3b.** `starter/scripts/github-ruleset.mjs`, `starter/hooks/guard.mjs`. `starter/docs/landing-boundary.md`: under the third step of "When check:kit is broken on main", and in "Agent identity", that the guard refuses the script. `docs/nieuwe-app.md` 6.3 stays: the owner runs it there already. `docs/template-changelog.d/README.md`: a line that a fragment leaves the steps for the ruleset to the PR text, which gives them with their moment.

**3c.** New `scripts/kit/kit-db-init.mjs` (new) (the state and the steps between two states, pure; the same three lists as in 3a) and `docs/operations/db-init-changes.md` (in `files` and with its class in `.kit/starter.json`); `kit-plan-read.mjs` (N9); a line in `docs/operations/rollen.md`. AC-35 is withdrawn, with its id and its text behind `Was:`, and its test goes: AC-28 takes its place.

**3d.** New `scripts/kit/kit-lesson-markers.mjs` (new) (the two lists, from `markersIn()` of `scripts/kit/lesson-marker.mjs`; pure; the same three lists of the kit as in 3a), a line in `.claude/skills/deliver/lessons.md` of the kit and in `docs/template-changelog.d/README.md`.

**Living specs**, changed by the main session:

| Where | New text | PR |
|---|---|---|
| [kit-update-apply](kit-update-apply.md), "The commit" steps 5 and 6, the last lines of its output, AC-3, AC-4 and AC-10 | the text beside the branch: new in the git directory are objects, the branch, its log and `refs/kit-update-text/<tag>` | 3a |
| kit-update-apply, "Out of scope", and [kit-update](kit-update.md), "Out of scope" and the row of Edge cases on `db/init` | point here | 3a |
| [starter-release](starter-release.md), "Release notes" | the fence and the list stand in `kit-pr-text.mjs` | 3a |
| kit-update-apply, the order of N1 to N8 | N9 between N6 and N4 | 3c |

**Existing tests that change**, because this spec changes the behaviour: in 3a those of kit-update-apply/AC-3, AC-4 and AC-10 and the section in `test/scripts/kit-update-ships.test.ts`, and the match on git's arguments in those of AC-37, AC-44 and AC-46, because step 6 is one `update-ref --stdin` call; in 3c the test of AC-35 goes; in 3b one row of starter-guard-commands/AC-28, because `node scripts/github-ruleset.mjs o/r` is now refused and not only asked. The tests of `starter-release.mjs` and `github-ruleset.mjs` stay as they are: that proves that their old forms do.

**Docs.** `app-updates.md` §8 step 6 and §9; `docs/how-it-works.md`, the row "Kit update"; the boxes of ticket 59; a fragment per PR, kind `added`.

**Checks.** `pnpm ratchet`; `check:budget` with a `Factory-growth:` line; the secrets check, for the hash in `db-init-changes.md`. Not touched: `check:migrations`, `check:secdef`, `test:db`, `test/security/app/resources.ts`, a permission, any `allowed-tools`, the five files that every session of an app loads.

## Out of scope

- Opening the PR, filling it in, and landing it.
- Reading or changing the live ruleset from the update.
- Running anything on a database.
- `--take-kit`, and an adopted addition whose skill is gone (piece 4).
- The form of the marker and the check on it (ticket 61, piece 2).

## Test plan

**Four PRs**, each on its own, each with a sound `main` after it. Without a part, the text simply lacks its heading.

| PR | What | ACs | Needed before |
|---|---|---|---|
| 3a | the text and where it is | AC-1 to AC-14, AC-35, AC-37 and AC-38 (17) | the first update of a real repository (ticket 62) |
| 3b | the ruleset | AC-15 to AC-22 (8) | the same: its second release adds a required check |
| 3c | `db/init` | AC-23 to AC-29, AC-36 and AC-39 (9) | the first change in `db/init`. Last change with an effect: before 0.5.0. The pin in 3a is red at the next one |
| 3d | lessons | AC-30 to AC-34 (5) | the first marker in an app |

None of them has to wait for, or be in, the first release that holds the launcher: the text of an update is made by the release it goes to.

**Permanent.** The criteria above, offline. `prText()`, the states of `db/init` and the markers are pure and get text in memory; what is stored in git runs on the harness of `test/scripts/kit-update-fixture.ts`; the ruleset script gets a `run` that records. Before the tests the developer puts the new modules there as stubs with their signatures.

These can pass before the build, because they guard what must not happen or what is right already: AC-13, AC-35, the first half of AC-20, AC-23, reading and another script in AC-21, and the cases of AC-16, AC-31 and AC-32 where nothing is named. Each of those stands in one test with a case that does give the line, so an empty answer cannot pass.

Only in the kit, with `inTemplate`: AC-12, AC-13, AC-14, AC-20, AC-28, AC-29, AC-34, AC-35 and the real file in AC-36.

Commands: `pnpm exec vitest run test/scripts/kit-pr-text*.test.ts test/scripts/kit-update*.test.ts test/scripts/kit-db-init.test.ts test/scripts/kit-lesson-markers.test.ts test/starter/g*.test.ts test/scripts/starter-release*.test.ts`, then `pnpm typecheck`, `pnpm lint` and `pnpm ratchet`.

**Once, by hand, in 3a.** The update of the test plan of kit-update-apply, and then the text read by a person who did not write it: is it clear what to do, and when?

**What it does not prove:** how GitHub shows the text, what its API does with a ruleset, and that a step on a database works. The first two come with ticket 62.

## Open questions

The owner has not decided the three below. They follow the recommendation of the architect, the PRs name them, and the owner can still change each one.

- **OV-1 ✅ by recommendation** — The ticket says that the PR text has the release notes between the tags. The text has only the part that says what an app must do, whole, and points to the rest in `.kit/release-notes.md` on the same branch. The notes of 0.5.0 alone are 107 KB, more than a PR can hold, and a long text hides the steps of the owner.
- **OV-2 ✅ by recommendation** — The guard of an app refuses `starter/scripts/github-ruleset.mjs` to agents, also after a question. The setup already gives this step to the owner. It costs the owner one command in a terminal, only at a release that changes the ruleset.
- **OV-3 ✅ by recommendation** — 3a and 3b come before the first real update, 3c and 3d when there is a reason: a change in `db/init`, and the first marker of a lesson in an app.
