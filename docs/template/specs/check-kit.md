---
status: approved
namespace: check-kit
---

# No kit file changes unseen in an app

Ticket 55 of the plan `framework-refactor`, piece 2 (D26, D46; `docs/plans/backlog/app-updates.md` §3, §6, §13). Ultra: it is a safeguard, and it runs code on `pull_request_target`. The tester writes the tests of the ACs marked
**risk** first; the owner lands the PR. No new ADR: the decisions stand in D26, D46 and [ADR 0130](../adr/0130-release-to-the-starter-repository.md).
Piece 1, the birth card, is [app-knows-its-kit](app-knows-its-kit.md). This is a file of its own: together they would be over 60 KB, and piece 1 is built and does not change.

## Goal

Every PR in an app is compared with the kit release that its birth card names, so no kit file changes without a red check that names the file and the way out: on that PR, or, when two landings cross, on the first PR after them (Edge cases).

Words: **kit**, **starter**, **card** and **trial** as in [app-knows-its-kit](app-knows-its-kit.md). The **release** is the tree of a tag `template-v<x.y.z>` in the starter. The **result** is what landing the PR would give: `main` with the PR merged in.

## Roles and who sees what

| Who | What |
|---|---|
| Anyone with a PR in an app | sees the required check `check:kit`; red names each file and what to do |
| Owner of the app | lands an update to a newer release; the check proves that it is complete |
| Owner of the kit | lands every change to the check and to the scripts that make a release, on route ultra |

The limit is the known one (`starter/docs/landing-boundary.md`, "Remaining risk"): the agent works under the owner's account and could change the ruleset, or post a green check of the same name from a workflow on a branch. This check stops mistakes and
quiet edits, not a determined owner account.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no API route or permission; the messages are under Edge cases.

## Integration

n/a as app integration. The job reads two repositories with git: the app, with the job's own read-only token, and the starter, which is public, without credentials. The fetch of the starter has 120 s, that of the PR the limit of the job; neither has a retry. In the starter it fetches the kit instead (check-kit-starter).

## Copy the shape of

- `.github/workflows/guard.yml` — `pull_request_target`, one checkout of trusted code, the PR fetched as git objects with the token in one command
- `scripts/kit/check-core.mjs` — a pure function that gives the problems, `main()` that prints them, fails closed on a fetch
- `scripts/kit/starter-release.mjs` — `inHistory()`: only exit 1 of `git merge-base` means no, anything else throws
- `test/scripts/starter-release-kit.ts` — bare repositories on disk behind GitHub URLs, everything else refused

## Reuse and UX

Command line and CI, no screen. Two new modules in `scripts/kit/`, both only with `node:` modules and `kit-card.mjs`; `kit-compare.mjs` also imports `kit-merged.mjs`, and `check-kit.mjs` also imports `kit-release.mjs`, which holds the fetch and the judgment of a release ([kit-update](kit-update.md)):

| Module | Runs from | Does |
|---|---|---|
| `check-kit.mjs` | `main` of the app | finds the release, proves that it may be trusted, starts its comparison |
| `kit-compare.mjs` | the release | compares the card, the files, the shared files and own configs |

### The workflow, `starter/github/workflows/kit.yml`

- One job, `name: check:kit`, `timeout-minutes: 5`, on `pull_request_target` with the default types. `permissions: contents: read` and nothing else. No secrets.
- Steps: check out the default branch **by name**, with `persist-credentials: false` and `fetch-depth: 0`; fetch `refs/pull/<n>/head` to `refs/check-kit/pr` and refuse when it is not the head SHA of the event; Node through mise with `install_args: node`;
  `node scripts/kit/check-kit.mjs`. No other checkout, no install.
- Every value of the event reaches the shell through `env`; the script gets only `REPO`, and reads `HEAD` and `refs/check-kit/pr` of the checkout. One run at a time per PR, as in `guard.yml`. The actions carry the placeholder that the assembly fills in (`scripts/kit/starter-versions.mjs`).
- By name and not `base.sha`: that SHA stays behind when `main` moves on (`.github/workflows/guard.yml`, step "Fetch the PR only as git objects"). With it, a branch that takes in a landed update and then undoes it would pass as "same tag" (tried). The base branch of the PR
  does not matter for the same reason: the comparison is always with the default branch, so a retargeted PR keeps a right verdict.

### Order of trust

`check-kit.mjs`; the first step that refuses ends the run.

1. Read the card on `main`: a regular file with every field in the form of piece 1. `starter` is `<owner>/<repo>` with only letters, digits, `.`, `_` and `-`, and no part that is `.` or `..`, because it goes into a URL. In the starter itself the run goes on as in [check-kit-starter](check-kit-starter.md).
2. Make the result: `git -c merge.directoryRenames=false merge-tree --write-tree <main> <pr>`. It writes only git objects. Not the head of the PR: a PR opened before an update landed would then be red as "older tag" (tried: the result has the new card).
3. Read the card in the result: a regular file with a JSON object. Only its tag is used here, step 7 judges the rest. The tag has the form `template-v<x.y.z>` and is not older than the one on `main`, compared as numbers.
4. Fetch into a **new, empty repository** in a temporary directory: `main` of the starter and the tag, in one fetch so that they belong together, with `+refs/tags/<tag>*` as `fetchStarter()` in `scripts/kit/starter-release.mjs` does: a tag that is not there is then an absent ref and not a failed fetch (tried). The starter is the one that the card on `main` names, never the one in the PR. Apart from the app's repository, so no object or ref of the PR can stand in for one of the release.
5. The commit of the tag (peeled) is in the history of the starter's `main`: `git merge-base --is-ancestor`. That stops a stray tag. It does not prove that the owner landed it: the landing script there refuses only the owner paths, the files of the kit, a removed or renamed test and a branch `release/template-v…` (`starter/scripts/kit/pr-merge.mjs`), and the ruleset for tags only blocks moving and deleting one. So steps 5 and 6 stop mistakes, not intent.
6. Compute the release hash from the git objects of the tag, then judge in this order. **Same tag as on `main`:** it, and `starter`, `kit`, `tag` and `commit` of the release's card, equal the card on `main`. **Always:** it equals `releaseHash` in the release's own card, whose `tag` is the fetched tag and whose `starter` is that of `main`. **Another tag than on `main`:** its card also names a full commit of the kit, and it holds only ordinary paths ([kit-update](kit-update.md), "What this proves, and what not").
   Any difference stops the run before a byte of the release is executed.
7. Write `scripts/kit/` of the release to the temporary directory and run its `kit-compare.mjs`. Its stdout is that of the check; 0 is green, 1 is red, and both only count when stdout starts with `check:kit: `. Anything else is the last refusal of Edge cases with exit 1: a signal, another exit code, and a crash, because an uncaught error in Node also ends with 1. Its stderr is never printed: a stack can hold a path of the PR. The temporary directory goes at the end.

So which code judges: always that of the release that the PR names. An edited copy in the app proves nothing, and a new release is judged by its own rules, so it may change the form of its files, except for the contract below. `check-kit.mjs` itself comes from `main`, like the workflow.

The call in step 7, its two exit codes and the first words of its stdout are a contract between releases, because an old `check-kit.mjs` starts a newer `kit-compare.mjs`. It never changes; a later release may only read more from the two repositories. The same holds for what step 6 reads of a newer release: the place of the card, its fields `tag`, `starter` and `releaseHash`, and how that hash is computed. A change of one of them, a new name of the starter included,
needs a release in between that accepts both forms; otherwise every existing app refuses every update:

```text
node <temporary>/scripts/kit/kit-compare.mjs --app <git directory> --main <commit> --result <tree> --release <git directory> --commit <commit>
```

### What is compared

- **The release with its own card.** `kit-compare.mjs` makes the card again from the files and `.kit/classes.json` of the release, with `cardText()`, and wants the same bytes. After that the lists in it can be trusted. The release hash does not cover the card, so without this a moved tag could drop a file from the list.
- **The card in the result.** Byte for byte the card of the release, with one difference: a path in its `seedFiles` that is also in `seedFiles` on `main` keeps the value of `main`, its birth hash. `kit-compare.mjs` exports this as `expectedCard(releaseCard, mainCard)`, so `kit:update` (59) writes what the check wants.
- **Kit files.** Each path in `kitFiles` has in the result the same git mode and object id as in the release. `src/core/api/db/schema.ts` is one of them.
- **Extra files.** Any entry below `src/core/`, `scripts/kit/`, `rails/` or `.claude/hooks/` that `.kit/classes.json` of the release does not name. Every file that ships there today is the kit's (counted on the real assembly: 490, 30, 1 and 1, and the core schema), and no skill, generator or doc of an app writes there.
- **Files that mise reads.** The job gets its Node through mise, and mise reads more than `mise.toml`: a `mise.local.toml` in the root gave the check another Node and its own environment variables, and an environment variable that limits mise to one file is passed by with `.miserc.toml` (both tried, mise 2026.9.18). So an entry that the release does not name is red at these places in the root, wider than `MISE_FILES` in `rails/hooks/lib/runner-authority.mjs`, because mise also reads lock files:
  `mise*`, `.mise*`, `.tool-versions`, `.config/mise*`, everything below `mise/`, `.mise/` and `.config/mise/`, and an entry that is itself `.config` (a symlink to a folder elsewhere).
- **Own files.** Elsewhere an own file is fine, also in a folder of class kit such as `db/migrations/`, `db/tests/`, `scripts/`, `test/scripts/` or `.claude/skills/`, except at the places of [check-kit-shared](check-kit-shared.md), "Own configs that hide one of the kit".
- **The whole result**, not only what the PR changes. So an edit that reached `main` some other way turns every PR red until one restores the file.
- **Not compared:** the other generated files. Merged files and own configs: [check-kit-shared](check-kit-shared.md).

### Output

Paths come from the PR, so they are never printed raw: each character outside space to `~` becomes `\u{<hex>}`, `##[` becomes `#\u{23}[`, and a path is cut at 200 characters with `…`. The runner reads `::` only at the start of a line but `##[` anywhere in it
(`ActionCommand.cs` of actions/runner). Every line starts with fixed text. The output of git is never printed.

Each run gives its text once in the log and once as an annotation: `notice` when green, `error` when red, with title `check%3Akit` and `%`, CR and LF escaped. An annotation names at most 20 files and then `and <n> more, see the log`. No step summary: it would need a second way of escaping.

Green:

```text
check:kit: every kit file is the same as in kit release <tag> (<n> files).
Not compared: <the generated files without the core schema, from .kit/classes.json>. Their own commands make them.
```

Red, from the comparison:

```text
check:kit: <n> differences from kit release <tag>
- <one line per difference, see Edge cases>
What to do: put back what is the kit's: a file, or a key, line or entry in a shared file. Your own change goes beside it, in a file of the app, under a name of its own, or in an extension (docs/app-skills/). Does the kit itself lack something: stop and report it as a kit lesson, do not patch it here.
Not compared: <as above>
```

When the PR goes to a newer tag, another line stands there:

```text
What to do: this PR goes to a newer kit release, which is only right as a whole. On a new branch from main, run pnpm kit:update <tag> --apply: it writes every kit file, the kit's part of each shared file and the card, with the birth hashes of main. Not meant as an update: put the card back as it is on main.
```

Every other refusal is `check:kit: <message>`, exit 1.

### In the starter and in the kit

- **In the starter** the check assembles the kit tag and wants an equal tree: [check-kit-starter](check-kit-starter.md).
- **In the kit** the workflow does not run: it stands in `starter/github/`.
- **Required** from the first release that holds it: `check:kit` joins `starter/github/ruleset.json` in this PR, so a new app has it from the start. The live ruleset of the starter gets it once, after the release that holds check-kit-starter has landed there (docs/operations/kit-release.md).

### Left from piece 1

- `cardText()` gets the names of the starter and the kit from its caller, together with tag and commit, so it runs in an app, where `.claude/gates.json` is not there. `assemble()` reads the name of the kit before its first write and refuses with an `AssembleError`.
- The `+x` of the card equals the git mode: measured on the real assembly (1125 files, the same release hash from disk and from git), and held by AC-32.

## Acceptance criteria

Every script test runs `check-kit.mjs` as the workflow does, offline: a bare starter with tagged releases and an app on disk behind their GitHub URLs. "Red" is exit 1 with the line of Edge cases; "green" is exit 0 with the two green lines.
The tests do not ship: an app cannot change this code, and the check runs that of the release anyway.

**Files**

- **check-kit/AC-1** (risk) — Given an app with a changed and a deleted seed file, changed generated files, and own files in `src/api/routes/`, `db/migrations/`, `db/tests/`, `scripts/`, `test/scripts/`, `.claude/skills/app-x/` and `.github/workflows/`, then green, with the number of kit files. Test: `test/scripts/check-kit-files.test.ts`
- **check-kit/AC-2** (risk) — Given a kit file with one changed byte, then red with its path; one named test each for a product file, the workflow `kit.yml` of the app, `scripts/kit/check-kit.mjs` and `.kit/classes.json`. Test: `test/scripts/check-kit-files.test.ts`
- **check-kit/AC-3** (risk) — Given a kit file that is deleted, renamed, or replaced by a directory of that name, then red as missing; one named test per case. Test: `test/scripts/check-kit-files.test.ts`
- **check-kit/AC-4** (risk) — Given a kit file that loses or gets the executable bit with the same bytes, then red; one named test per direction. Test: `test/scripts/check-kit-files.test.ts`
- **check-kit/AC-5** (risk) — Given a symlink or a submodule in the place of a kit file, then red with that word; one named test per case. Test: `test/scripts/check-kit-files.test.ts`
- **check-kit/AC-6** (risk) — Given an extra file in `src/core/`, `scripts/kit/`, `rails/` or `.claude/hooks/`, then red with the path and the folder; one named test per folder, and one each for a symlink and a submodule as the extra entry. Test: `test/scripts/check-kit-files.test.ts`
- **check-kit/AC-7** (risk) — Given a changed `src/core/api/db/schema.ts`, then red with its own line; given a changed `src/api/db/schema.ts`, then green; one named test per case. Test: `test/scripts/check-kit-files.test.ts`
- **check-kit/AC-8** (risk) — Given a `main` on which a kit file was edited already, then a PR that does not touch it is red with that file, and a PR that restores it is green; one named test per case. Test: `test/scripts/check-kit-files.test.ts`
- **check-kit/AC-48** (risk) — Given an extra file at a place where mise reads its configuration, then red with its path and the line of Edge cases; one named test each for `mise.local.toml`, `.mise.toml`, `.miserc.toml`, `mise.lock`, `mise.local.lock`, `.mise.lock`, `.config/mise.lock`, `.tool-versions`, `.config/mise.toml`, `.config/mise/conf.d/x.toml`, `mise/config.toml`, `.mise/config.toml` and a symlink `.config`. The `mise.toml` of the kit and an own `docs/mise.toml` are no difference. Test: `test/scripts/check-kit-files.test.ts`
- **check-kit/AC-45** (risk) — Given a PR that edits a seed file and is green, and an update that lands before it and makes that file kit, then after both the first other PR is red and names the file; one named test each for a file that stays in its place and one that moves into `src/core/`. Test: `test/scripts/check-kit-files.test.ts`

**Card and update**

- **check-kit/AC-9** (risk) — Given a card in the PR with one change, then red with the name of the field, or for the two maps the path; one named test each for `$comment`, `starter`, `kit`, `commit`, `releaseHash`, a removed field other than `tag` (that one is AC-17), a changed, a removed and an added entry of `kitFiles`, the same three of `seedFiles` (the changed one is the birth hash), an extra key, a key that stands there twice, and another indent. Test: `test/scripts/check-kit-card.test.ts`
- **check-kit/AC-10** (risk) — Given a complete update to a newer tag in which the kit changed a seed file, then it is green with the birth hash of `main`, and red with the hash of the new release. Test: `test/scripts/check-kit-card.test.ts`
- **check-kit/AC-11** (risk) — Given an update in which a seed file is new, or a kit file became seed, then the card holds the hash of the new release and is green; given a seed file that became kit, then an edited one is red. One named test per case. Test: `test/scripts/check-kit-card.test.ts`
- **check-kit/AC-12** (risk) — Given a PR that changes only the tag to a newer one, or an update that leaves one kit file as it was, then red with the fields, or with that file, and in both the line for a newer tag; one named test per case. Test: `test/scripts/check-kit-card.test.ts`
- **check-kit/AC-13** (risk) — Given a PR whose card and files are those of an older release, then red as older; one named test each for `0.9.0` against `0.10.0` and for a branch that took in the landed update and then undid it. Test: `test/scripts/check-kit-card.test.ts`
- **check-kit/AC-14** (risk) — Given a PR that was opened before an update landed and does not touch the kit, then green against the new tag. Test: `test/scripts/check-kit-card.test.ts`
- **check-kit/AC-15** (risk) — Given a card in the PR that is missing, no JSON, or a symlink, then red as missing or unreadable; one named test per case. Test: `test/scripts/check-kit-card.test.ts`
- **check-kit/AC-16** (risk) — Given a card on `main` that is missing, is no JSON, lacks a field, or has a `starter` of another form (`a/b/../c`, `../x`, `--upload-pack=x`), then red, also when the PR brings a good one; one named test per case. Test: `test/scripts/check-kit-card.test.ts`
- **check-kit/AC-17** (risk) — Given `"tag": null` on `main`, then red as a trial; given it only in the PR, or a card there without `tag`, then red with the line for the PR; one named test per case. Test: `test/scripts/check-kit-card.test.ts`

**Release and trust**

- **check-kit/AC-18** (risk) — Given a tag in the PR of another form (`0.6.0`, `template-v0.6`, `template-v00.6.0`, `main`, `template-v0.6.0:refs/heads/x`, a text with a newline), then red and nothing is fetched from the starter; one named test per case. Test: `test/scripts/check-kit-release.test.ts`
- **check-kit/AC-19** (risk) — Given a starter that cannot be fetched, then red with its name. Test: `test/scripts/check-kit-release.test.ts`
- **check-kit/AC-20** (risk) — Given a newer tag that is not in the starter, then red with the tag. Test: `test/scripts/check-kit-release.test.ts`
- **check-kit/AC-21** (risk) — Given a newer tag on a commit outside the history of the starter's `main`, whose `kit-compare.mjs` writes a marker and says green, then red and there is no marker. Test: `test/scripts/check-kit-release.test.ts`
- **check-kit/AC-22** (risk) — Given the tag of `main`, moved within the history of the starter's `main` to a commit whose `kit-compare.mjs` writes a marker and says green, with the same `commit` and `releaseHash` in its card, then red and there is no marker. Test: `test/scripts/check-kit-release.test.ts`
- **check-kit/AC-23** (risk) — Given the tag of `main`, moved to a commit with the same files and another `commit` in its card, then red as a changed release. Test: `test/scripts/check-kit-release.test.ts`
- **check-kit/AC-43** (risk) — Given a newer tag on the commit of an older release, whose `kit-compare.mjs` writes a marker, then red as a release that does not fit its card, and there is no marker. Test: `test/scripts/check-kit-release.test.ts`
- **check-kit/AC-44** (risk) — Given a newer tag on a commit of the starter's `main` in which `kit-compare.mjs` changed (it writes a marker and says green) and the card did not, then the same. Test: `test/scripts/check-kit-release.test.ts`
- **check-kit/AC-24** (risk) — Given the tag of `main`, moved to a commit of which only the card differs, with one path less in `kitFiles`, and a PR that edits that file, then red as a release that does not fit its card. Test: `test/scripts/check-kit-release.test.ts`
- **check-kit/AC-51** (risk) — Given a newer tag with a right release hash, whose card names no full commit of the kit, or which holds a path that is not ordinary (`../x`, `.GIT/config`), then red as a release that does not fit its card, and none of its code runs; each. Given the release that `main` has, with such a path, then the check judges it as before. Test: `test/scripts/check-kit-release.test.ts`
- **check-kit/AC-25** (risk) — Given a `kit-compare.mjs` on `main` and in the PR that always says green, then a PR with an edited kit file is red. Test: `test/scripts/check-kit-release.test.ts`
- **check-kit/AC-26** (risk) — Given an update to a newer tag, then the `kit-compare.mjs` of that tag runs, with exactly the arguments of "Order of trust", and its exit code 0 or 1 is that of the check. Test: `test/scripts/check-kit-release.test.ts`
- **check-kit/AC-42** (risk) — Given a `kit-compare.mjs` of the release that writes a first line `check:kit: ` and then ends with exit 2 or by a signal, then exit 1 with the last line of the first table; one named test per case. Test: `test/scripts/check-kit-release.test.ts`
- **check-kit/AC-46** (risk) — Given a `kit-compare.mjs` of the release that ends with exit 1 by an uncaught error, or with exit 0 and no output, then exit 1 with only the last line of the first table, and nothing of the error in the log; one named test per case. And `check-kit.mjs` itself runs without a condition around it, so a Node that does not know `import.meta.main` never leaves it green. Test: `test/scripts/check-kit-release.test.ts`
- **check-kit/AC-47** (risk) — Given a newer tag whose release has no card, or one that is no JSON, and whose `kit-compare.mjs` writes a marker, then red as a release that does not fit its card, and there is no marker; one named test per case. Test: `test/scripts/check-kit-release.test.ts`
- **check-kit/AC-49** (risk) — Given a newer release whose own card names another `starter`, then red as a release that does not fit its card, and its `kit-compare.mjs` does not run. Test: `test/scripts/check-kit-release.test.ts`
- **check-kit/AC-50** (risk) — Given a release whose `.kit/classes.json` gives a file an unknown class, or does not name a file of the release, with a card made from the same list, then exit 1 with the last line of the first table; one named test per case. Test: `test/scripts/check-kit-release.test.ts`
- **check-kit/AC-27** (risk) — Given a newer tag without `scripts/kit/kit-compare.mjs`, then red. Test: `test/scripts/check-kit-release.test.ts`
- **check-kit/AC-28** (risk) — Given a PR that conflicts with `main`, or shares no history with it, then red; one named test per case. A new file in a folder that `main` moved as a whole is no conflict. Test: `test/scripts/check-kit-release.test.ts`
- **check-kit/AC-29** (risk) — Given a PR that changes `scripts/kit/check-kit.mjs`, `scripts/kit/kit-compare.mjs`, `scripts/kit/kit-merged.mjs`, `scripts/kit/kit-release.mjs` and `scripts/kit/kit-card.mjs` so that each would write a marker when it runs, then there is no marker, and the files and `HEAD` of the checkout are unchanged. Test: `test/scripts/check-kit-release.test.ts`
- **check-kit/AC-30** (risk) — Given the starter itself, also with other capitals, and a kit that cannot be fetched, then red with the name of the kit, and nothing is fetched from the starter. Test: `test/scripts/check-kit-release.test.ts`, one named test per spelling
- **check-kit/AC-39** (risk) — Given an app whose PR names the app itself as `starter` in the card, then red with that field, and nothing is fetched from another repository than the starter on `main`. Test: `test/scripts/check-kit-release.test.ts`
- **check-kit/AC-40** (risk) — Given a git call that fails for a reason that no other line names, then red with the last line of the first table and without the text of git. Test: `test/scripts/check-kit-release.test.ts`

**Output, workflow and release**

- **check-kit/AC-31** (risk) — Given extra files with a newline and `::error::`, with `##[error]`, with an escape character, with `%0A`, and with 300 characters in their names, and given the same kinds of text as a key and as a path in `kitFiles` of the card in the PR, then the output has one line per difference, each as "Output" writes it, and no line starts with `::` except the one annotation. Test: `test/scripts/check-kit-output.test.ts`
- **check-kit/AC-41** — Given 25 edited files, then the log names 25 and the annotation 20 and `and 5 more, see the log`. Test: `test/scripts/check-kit-output.test.ts`
- **check-kit/AC-32** (risk) — Given the real assembly as a tagged release, and an app that is a copy of it, then the check is green, the release hash from git equals the one in the card, `scripts/kit/check-kit.mjs`, `kit-compare.mjs`, `kit-merged.mjs`, `kit-card.mjs`, `scripts/kit/kit-release.mjs` and the workflow `kit.yml` of the app are in `kitFiles`, and the "Not compared" line names exactly
  `db/schema.snapshot.sql`, `pnpm-lock.yaml`, `src/api/db/schema.ts` and `src/web/routeTree.gen.ts`. Test: `test/scripts/check-kit-real.test.ts`
- **check-kit/AC-33** (risk) — Given `starter/github/workflows/kit.yml`, then it runs only on `pull_request_target`, its only permission is `contents: read`, it has one checkout, of the default branch by name and without kept credentials, one `node` call, as last step, no install but Node through mise, no `secrets.`, no `if:` and no `continue-on-error`, no `${{` inside a `run`, the whole history, a refusal when the fetched head is not that of the event, a time limit of 5 minutes and one run at a time per PR. Test: `test/scripts/check-kit-workflow.test.ts`
- **check-kit/AC-34** — Given `starter/github/ruleset.json`, then `check:kit` is a required check of GitHub Actions, and the required checks are exactly the job names of the workflows that run on `pull_request` or `pull_request_target`. Test: `test/scripts/starter-assemble.test.ts`
- **check-kit/AC-35** (risk) — Given a `.claude/gates.json` beside the assembler without `template.repository`, or none, then `assemble()` and the command line refuse with the line of Edge cases and the target does not exist; one named test per case. Test: `test/scripts/kit-card-refusals.test.ts`
- **check-kit/AC-36** — Given `starter/scripts/check-snapshot.sh` and `starter/scripts/db-generate.sh`, then they hold the texts of "Also affects" and no longer say to commit all three files. Test: `test/scripts/starter-overlays.test.ts`
- **check-kit/AC-37** (risk) — Given every file of `ASSEMBLER_FILES`, `scripts/kit/check-kit.mjs`, `scripts/kit/kit-compare.mjs`, `starter/github/workflows/kit.yml` and `starter/github/ruleset.json`, then the path table gives it the level `besluit-pr` by its own entry, and `.github/CODEOWNERS` names it. Test: `test/scripts/starter-release-boundary.test.ts`
- **check-kit/AC-38** — Given `starter/docs/landing-boundary.md`, then it says what `check:kit` compares, what it does not compare, and the way out for a red one, and it has the heading `When check:kit is broken on main` with the three steps of Edge cases, the command in the form that `parseArgs()` of `starter/scripts/github-ruleset.mjs` takes; one named test per case. Test: `test/docs/starter-release-docs.test.ts`

## Edge cases

In the order in which they are judged. `check:kit: ` stands before each message of the first table; everything is exit 1.

| Situation | Message | AC |
|---|---|---|
| No card on `main` | `main has no birth card (.kit/owned.json), so there is no release to compare with. The owner repairs it: docs/landing-boundary.md, "When check:kit is broken on main".` | 16 |
| Card on `main` unreadable | `the birth card on main (.kit/owned.json) cannot be read. The owner repairs it: docs/landing-boundary.md, "When check:kit is broken on main".` | 16 |
| Trial on `main` | `this app was made from a trial: its birth card names no release. Start again from a release.` | 17 |
| Conflict with `main`, or no shared history | `this PR cannot be combined with main. Solve the conflict and push; the check then runs again.` | 28 |
| No card in the PR | `this PR removes the birth card (.kit/owned.json). Put it back as it is on main.` | 15 |
| Card in the PR unreadable, or not a regular file | `the birth card in this PR (.kit/owned.json) cannot be read. Put it back as it is on main.` | 15 |
| No tag, or another form, in the PR | `the birth card in this PR names no kit release (template-v<x.y.z>). Put it back as it is on main.` | 17, 18 |
| Older tag | `this PR goes back from kit release <main> to <tag>. An app never goes to an older release.` | 13 |
| Starter cannot be fetched | `<starter> cannot be fetched, so nothing was compared. Run the check again later.` | 19 |
| Tag is not there | `<starter> has no release <tag>.` | 20 |
| Tag outside the history of `main` | `<tag> is not in the history of main of <starter>. Nothing of it was run.` | 21 |
| Same tag, other content | `kit release <tag> is no longer the one this app has: its content changed in <starter>. Nothing of it was run. The owner looks at that tag.` | 22, 23 |
| Release that does not fit its card, has no card or an unreadable one, or since [kit-update](kit-update.md) names no full commit or has a path that is not ordinary | `kit release <tag> does not fit its own birth card. Do not use it; report it as a kit lesson.` | 24, 43, 44, 51 |
| Release without the comparison | `kit release <tag> does not hold this check. Take a newer release.` | 27 |
| Anything unexpected | `the check could not finish, so nothing is proven. Run it again. Still red: see docs/landing-boundary.md, "When check:kit is broken on main".` | 40, 42 |

The lines of the comparison, one per difference, first those of the card and then those of the files in the order of `.sort()`, each after `- `. `<n>` counts lines and is followed by `differences`, also for one:

| Difference | Line | AC |
|---|---|---|
| Other bytes, also when the bit differs too | `<path>: edited` | 2 |
| `src/core/api/db/schema.ts` edited | `src/core/api/db/schema.ts: edited. It is generated, but the same in every app: a migration of this app changed a table of the kit. Undo that with a new migration and put this file back.` | 7 |
| Not there | `<path>: missing` | 3 |
| Same bytes, other bit | `<path>: the executable bit changed` | 4 |
| Symlink or submodule | `<path>: is a symlink`, `<path>: is a submodule` | 5 |
| Extra | `<path>: is not from the kit, and <folder> holds only kit files` | 6 |
| Extra, and read by mise | `<path>: is not from the kit, and mise reads it: it can change the tools that this check runs with` | 48 |
| Field of the card | `.kit/owned.json: <field> is not what the release gives`; for an extra key `.kit/owned.json: <key> does not belong there` | 9 |
| Entry of a map | `.kit/owned.json: <kitFiles or seedFiles> is wrong for <path>` | 9 |
| Same data, other text | `.kit/owned.json: the text differs, only the kit writes this file` | 9 |

- **The assembler without the name of the kit** (AC-35): `.claude/gates.json: "template.repository" must be a non-empty text, so the card cannot name the kit`, an `AssembleError`, exit 1.
- **Limit: two landings that cross.** The ruleset does not ask for an up-to-date branch, so a green check can be older than `main`. When an update lands in between and turns a seed file that the PR edits into kit, the edit lands without red, also when the file moved into `src/core/`: git follows the rename (tried). The next PR is red and names the file (AC-45).
  Asking for up-to-date branches would close this, but every open PR of an app would then have to update after each landing. Two updates cannot cross: they change the same line of the card and conflict (tried).
- **Limit: a file that a newer release drops.** Outside the four folders it stays in the app without red, also an old workflow: a path that the release does not name is an own file. Taking it out is the work of `kit:update` (ticket 59), which knows the old card.
- **Limit: the birth hashes on `main`.** `main` is their only record, so one that changed there by another route than a PR stays unseen. So does another `starter`: when the card there names the app itself, every run judges the app as the starter, and is red with its own files. Everything else in the card is compared with the release at every PR.
- **Broken on `main`** (AC-16): with a broken card, `check-kit.mjs`, `kit-card.mjs`, `kit-release.mjs`, `mise.toml` or `kit.yml` there, the PR that repairs it is red too, or gets no check at all, and nobody can bypass the ruleset. The way out is the owner's, in `starter/docs/landing-boundary.md` under `When check:kit is broken on main`:
  1. GitHub, Settings, Rules, Rulesets, `main`: take `check:kit` out of the required checks.
  2. Land the PR that puts the file back as the kit release has it.
  3. In a checkout of that `main`: `node scripts/github-ruleset.mjs <owner>/<repo>`. It writes the whole ruleset file of the app to GitHub, so `check:kit` is required again.
- **A PR of Renovate on a kit file** (an action, an image, `mise.toml`) is red, as the design wants (§3): those versions come with a release. The `renovate.json` of an app skips these files ([check-kit-shared](check-kit-shared.md), "Renovate in the app"), except for a known vulnerability in an action: that PR can still come and stays red, the sign that the kit needs a release. Do not count on such a sign for an image or a tool in `mise.toml`: nobody has shown that Renovate gives one.
- **The PR of Renovate for a new kit release** changes only the tag, so it is red (AC-12). It is a notice, not the update.
- **A branch whose name looks like a SHA** may not start `pull_request_target` (GitHub docs). The required check then stays missing and the PR cannot land: closed, not open.
- **GitHub does not start the workflow**: in the starter each run ended as `startup_failure` on 26 December 2026. GitHub blocks `pull_request_target` by default in public repositories since 2 December 2026; a policy that allows it for `kit.yml` made the check run (27 December 2026). `docs/landing-boundary.md` has the way out, "When check:kit does not start".
- **Commits inside the PR** are not judged one by one: the ruleset allows only squash.

## Also affects

**Kit.** `scripts/kit/kit-card.mjs` (`cardText()`), `scripts/kit/starter-assemble.mjs`; `.kit/starter.json` (three scripts under `files`, the workflow `kit.yml` in `.github/workflows/` under class kit); `.claude/gates.json` with `.github/CODEOWNERS` (AC-37); `scripts/kit/starter-overlays.mjs` with the two scripts it derives.

The two texts of box 5 of the ticket, in the overlay only; the kit's own scripts keep theirs:

- `check-snapshot.sh`: `✗ check:snapshot: generated files differ from the migrations → run pnpm db:generate and commit the result, except src/core/api/db/schema.ts: that file is the kit's. When it differs, a migration of this app changed a table of the kit: undo that with a new migration.`
- `db-generate.sh`: `✓ db/schema.snapshot.sql, src/api/db/schema.ts and src/core/api/db/schema.ts updated; commit the first two with the migration. The third is the kit's: when it changed, a migration of this app changed a table of the kit: undo that with a new migration.`

**ESLint suppressions of seed files.** `eslint-suppressions.json` is a kit file, but it has entries for three seed files. An app that repairs one gets a red `lint` (exit 2, "suppressions left that do not occur anymore"), and `check:kit` forbids the removal of the entry (tried on the assembly; a deleted file gives no error). So the three go at the source, in this PR, each a small change
that asks the same of the code (tried: no violation left; the first two files run green, the third needs the database and was only linted):

| File | Change |
|---|---|
| `src/core/shared/account/account-length-messages.test.ts` (in `src/shared/schemas/` until account-module, PR 6) | drop `expect(result.success).toBe(false)`: the next assertion, on the exact issues, already fails when the parse succeeds |
| `src/web/account-deel2.test.tsx` | in the mock `show()`, the default answers of `changeEmail` and `confirm` become defaults of the parameters instead of four `??`; no assertion changes |
| `test/api/eigen-account-deel2.int.test.ts` | twice `expectAbsent` with the same pattern and the forms `"ipAddress":`, `"userAgent":`, `"token":` and `"token":`, `"sessionToken":`; it also proves that the pattern finds them |

Then `pnpm lint:prune` in the kit. In [kit-and-app-parts](kit-and-app-parts.md), AC-87 becomes: `No entry in the assembled starter names a file of class seed or a file outside the starter.` Its test in `test/scripts/starter-assemble.test.ts` changes with it. Its section "Seed files (OV-2)" and OV-2 there say that none remain, and [account-module](account-module.md) ("Part lists of the English conversion") plans no `kept` row for the new path of `account-deel2.test.tsx` in `eslint-suppressions.json` any more. The conversion fixtures in
`test/scripts/fixtures/english-conversion/` name all three files: `strings/v.json` holds two of the entries that go, so it changes too; run their tests.

**Prohibitions that the new files meet**, searched in the specs and tests:

| Rule | What it means here |
|---|---|
| template-repo/AC-10 | no name of the kit in `rails/` or `scripts/kit/`: it comes from the card |
| starter-release/AC-22 | only `starter-release.mjs` and `kit-card.mjs` name the starter: `check-kit.mjs` reads it from the card, and no message or comment has it as a literal |
| starter-release/AC-8 | `ASSEMBLER_FILES` is what the assembler imports: `kit-card.mjs` imports neither new module |
| starter-release/AC-23 | no file `starter-release*` in the assembly; the texts for an app do not name that command |
| starter-release/AC-25 | a test that assembles the real repository starts with `if (!inTemplate(ROOT)) return;` (AC-32) |
| `test/scripts/starter-manifest.test.ts` | a shipped script imports nothing that does not ship |
| `test/scripts/starter-classes.test.ts` | every pattern matches a file, so the pattern and the workflow come together |
| floor-list/AC-7, `scripts/kit/starter-versions.mjs` | an action has a full SHA and a counterpart in the kit's own workflows; `actions/checkout` and `jdx/mise-action` have one |
| app-knows-its-kit, "Acceptance criteria" | a hash in a test stands there only with `sha256:` before it |

**Existing tests that change.** `test/scripts/starter-assemble.test.ts`: "the job names of all workflows that run on a PR" reads only `pull_request:` and must also read `pull_request_target:` (AC-34). `test/scripts/starter-classes.test.ts`: a row for the workflow. `test/scripts/starter-overlays.test.ts`, `test/scripts/starter-release-boundary.test.ts`,
`test/scripts/kit-card-refusals.test.ts` and `test/docs/starter-release-docs.test.ts` get an AC. `test/scripts/kit-card.test.ts` keeps its expected card: only the caller of `cardText()` changes.

**Docs.** `starter/docs/landing-boundary.md`, `docs/operations/kit-release.md`, the header of `starter/github/workflows/ci.yml` (it lists where the required checks are), `docs/how-it-works.md` (a row), `app-updates.md` §6 (the result and not the head, and `eslint.config.*` in piece 3), ticket 55 (piece 1 done, piece 2 built), a changelog fragment.

**Checks.** `pnpm ratchet`, `check:budget` (a `Factory-growth:` line). Not touched: `check:migrations`, `check:secdef`, `test:db`, `test/security/app/resources.ts`, the role gate and any `allowed-tools`. The kit's own `requiredChecks` in `.claude/decisions.json` stay: `check:kit` is not a check of the kit.

## Out of scope

- A workflow of the app that takes the name of a check.
- `kit:update` and its command in the message (59, 60), replaced migrations (58), `.kit/` in the landing floor of an app (56).
- A package script `check:kit`: the job needs the PR as git data and the network, and a local run would prove nothing. Comparing names without regard to capitals: no app builds on such a file system in CI.
- Apps from `pnpm app:init`: `check-core` stays for them.

## Test plan

1. Commit this spec. Then stubs of both modules with their final signatures, the tester's ACs marked risk, and the build.
2. **On GitHub, after the first release that holds the check**, because no test here proves the trigger, the token or the annotation. In the first app, before it holds real work: a PR with one edited kit file is red and the annotation names it; the same PR with the file restored is green; the PR cannot land while red. The output goes in ticket 55.
3. See the Test plan of [check-kit-starter](check-kit-starter.md).

Tried on 25 December 2026 with git 2.43 on the real assembly in a temporary directory: the release hash from git data (0.2 s), `merge-tree` with a PR behind `main`, an undone update, two updates, a symlink, a submodule and a folder renamed on `main`, a seed file that an update moves into `src/core/` under an open PR, and the fetch into a separate repository with a stray, a missing and a good tag.
Read, not tried: that `pull_request_target` runs on the last commit of the default branch (GitHub docs), and how the runner reads commands in a log line (its source).

## Open questions

No question is open.

- **OV-1 ✅ decided** — Technical choice, in line with `kit-card.mjs` in piece 1: the files of AC-37 get the level `besluit-pr`, so any change to them takes route ultra. The owner lands them already, by default (`node scripts/kit/feiten.mjs pad <path>`: `merge eigenaar`).
- **OV-2 ✅ decided** — Piece 2 compares kit files, card and tag; merged files wait for piece 3 and the starter for piece 4 (owner, plan card of 25 December 2026, handed over by the main session).
- **OV-3 ✅ decided** — Technical choices, not decisions of the owner: judging the result of the merge instead of the head, a separate repository for the release, code always from the release, a green warning in the starter until piece 4, nested `eslint.config.*` in piece 3. The PR names them.
