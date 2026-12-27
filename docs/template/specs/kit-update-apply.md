---
status: approved
namespace: kit-update-apply
---

# `pnpm kit:update <tag> --apply` puts the update on a branch of its own

Piece 2 of ticket 59 of the plan `framework-refactor` (`docs/plans/backlog/app-updates.md` §3, §8 and §9). Ultra: the command writes in an app, and the guard of the app changes. The tester writes the tests of the ACs marked **risk** first, the skill `security-review` runs next to the reviewer, and the owner lands the PR.
A spec of its own beside [kit-update](kit-update.md), which stays the source for the plan, the launcher, the judgment of a release and the blocks. Where this one says nothing, that one holds.
No ADR: no provider, auth model, money or integration changes, and nobody gets a right. [ADR 0131](../adr/0131-schema-from-ci-in-an-app.md) was needed for a command outside the sandbox without a question; this one runs inside it and asks every time.

## Goal

In an app made from the starter, `pnpm kit:update <tag> --apply` makes one commit on the new branch `kit-update/<tag>` that is exactly the plan of [kit-update](kit-update.md), judged by `check:kit` of the new release before the branch exists; or it changes nothing.

Without `--apply` the command shows the plan, as it does now. The own branch, the worktree and the index of the app are never touched, so work that is not committed cannot get lost.

## Roles and who sees what

| Who | Notices |
|---|---|
| Owner of an app | is asked before every `--apply` that an agent starts (decision of the owner, 27 December 2026); switches to the branch in a terminal of their own when the session has a sandbox; lands the PR |
| Main session, developer and architect in an app | may show a plan without a question of the guard; every other form asks |
| Tester and reviewer in an app | the guard refuses both forms, as every `pnpm` and `node` |
| The kit, the starter, an app made with `pnpm app:init` | nothing: no such script |

## Data changes (with grants)

n/a — no database. A migration of the kit is a file that comes along.

## Routes and error codes

n/a — a command without a route or permission. The messages are under "The messages".

## Integration

n/a — the one network call is the fetch of [kit-update](kit-update.md), "The launcher", step 4. `--apply` adds none, and never reaches the kit.

## Copy the shape of

- `scripts/kit/kit-plan-show.mjs` — the entry that an older release starts: arguments, one write of the whole text, exit codes
- `scripts/kit/kit-update.mjs` — the launcher, its short environment and its refusals
- `scripts/kit/check-kit.mjs` — how the comparison of a release is started as a process, and when its answer counts
- `test/scripts/kit-update-fixture.ts` — a starter with releases and an app on disk
- `test/starter/guard-schema-from-ci.test.ts` — one command by name in the guard of the starter

## Reuse and UX

- Existing components: `planUpdate`, `gitBytes`, `blobs`, `treeEntries`, `shown`, `tagIsOlder`, `writeScripts`. No new package.
- States, focus order and keyboard: n/a, no screen.

### The form

| Call | Does |
|---|---|
| `pnpm kit:update <tag>` | shows the plan. Writes nothing. Unchanged |
| `pnpm kit:update <tag> --apply` | makes the branch, or changes nothing |

Exactly these two, in this order. Anything else is R1, before `git` starts. The short form stays the safe one.

### The modules

| Module in `scripts/kit/` | Change |
|---|---|
| `kit-update.mjs` | knows `--apply`; reads the name and email for the commit; starts the entry that belongs to the form |
| `kit-plan-read.mjs` (new) | moved out of `kit-plan-show.mjs`, not copied: the arguments, the three trees, N1 to N5, the plan, the sections of the text and the one write at the end |
| `kit-plan-show.mjs` | the entry that shows: only its first and last lines are still its own |
| `kit-plan-apply.mjs` (new) | the entry that writes: "The commit" |
| `kit-plan.mjs` | the rule for names, the block on a delete, the order of `generated` |

```text
kit-plan-read.mjs
  calledWith(more)          the six arguments, and those in `more`; one that is missing throws
  Stop                      a line that ends the run before there is a plan
  planOf(call)              { plan, app, next }, or a Stop
  comparedWith(call)        the two short commits of the second line
  planLines(plan)           the sections, from "Blocks" to "Yours, and changed in the kit"
  answer(run)               runs, writes the whole text once, and sets the exit code; anything but a Stop is exit 2

kit-plan.mjs
  isPlain(file)             whether every disk can hold this path under this name
```

### The commit

`kit-plan-apply.mjs`, in this order. Everything up to step 5 happens in the temporary repository of the launcher; the app is only read.

1. N1 to N7, then the plan. With a block it ends as the plan is shown: the same text, exit 1.
2. Make one text for `git fast-import`: one commit on `refs/heads/kit-update/<tag>`, with `HEAD` as its only parent, a `D` per delete, then per write its mode and its bytes in full, and `done` as the last line. A `text` action keeps the mode of the file in the app. A path that is not plain throws.
3. Let the temporary repository read the objects of the app (`objects/info/alternates`, with the full path that git gives), and run the text there with `--done`.
4. Judge that commit, twice. The paths that `git diff-tree -r -z --no-renames` gives between `HEAD` and the commit are all paths of an action. And `kit-compare.mjs` of the new release, started as a process with the arguments of [check-kit](check-kit.md), "Order of trust", ends with 0.
5. Run the same text in the git directory of the app. It gives the same commit, because every date and name is in the text; another id throws. git writes the objects first and the branch last.

Why so:

- **Nothing in the worktree.** Files that are written one by one leave half an update after a crash. A branch is one file that git writes at once.
- **`done` with `--done`.** A text that is cut off, by Ctrl-C or a crash, makes no branch (tried: exit 128 and no branch).
- **First elsewhere, then in the app.** A plan that the check would refuse leaves not one object in the app.
- **The check on the paths.** In `git fast-import` a delete or a write on the name of a folder takes the whole folder away (tried). The plan already blocks that; this sees it when the plan is wrong.
- **An existing branch is never overwritten.** N7 looks first. When one appears in the moment after it, git refuses a commit that does not go on from it (tried).
- **HEAD as parent**, not `origin/main`: blocks are solved on the branch of the user, and that work comes along. N1 already demands that `HEAD` holds `origin/main`. `main` itself is a fine place to start: it does not move.

The commit has the message `chore(kit): update to <tag>`, and one name, email and time as author and committer. It is not signed. `gitBytes()` turns the hooks off and leaves out the configuration of the user (tried with hooks in the app: none ran); what the configuration of the app itself says does not change the bytes or start a program (AC-7). The checks of those hooks run at the next commit and push, and in CI.

### Names

`isPlain(file)`: every part of the path has only `A-Z`, `a-z`, `0-9`, `.`, `_` and `-`; does not end with a dot; is not `.`, `..` or `.git` in any capitals; and is not, up to its first dot and in any capitals, `con`, `prn`, `aux`, `nul`, `com` or `lpt` with one digit.

A list of what may, because git refuses nothing here: `git fast-import` takes `git~1/config`, `C:/x`, `.GIT/x`, `a./b` and `docs/../x` (tried). All paths of release 0.5.0 and of the assembly of this branch fit. The kit chooses these names, so a rule this strict costs nothing. When the kit needs another character, the rule changes in the same release: the update code comes with it.

It is asked of every path of the new release, in both forms of the command (N6), and again of every path of an action. The names of the app itself are not judged.

**A delete that a Mac reads as more.** When the plan deletes a file and the app keeps another file whose path is the same after `folded()`, it is a block `taken`. Two names of the kit itself, as in a rename that only changes a capital, are none (kit-update/AC-78).

### What is made again

The command makes none of these files; it names them, in the order in which they have to be made. The packages come first, because every other `pnpm` command stops until they are right (kit-update, Edge cases):

| Order | File | Command |
|---|---|---|
| 1 | `pnpm-lock.yaml` | `pnpm install` |
| 2 | `src/web/routeTree.gen.ts` | `pnpm exec vite build` |
| 3 | `db/schema.snapshot.sql`, `src/api/db/schema.ts`, when the plan names them | `pnpm db:generate`, or without docker by way of the PR and `pnpm schema:from-ci` |

They need the network, docker or code of the app, and a worktree with the new files. Each can fail for a reason that has nothing to do with the update, and "all or nothing" would then undo a good update. OV-1 puts this to the owner.

**The update is complete when** the PR of the branch, with these files in it, has all required checks green and the owner has landed it. Until then the branch is an update in progress, and `main` is as it was.

### The contract between releases

The entry of piece 1 stays as it is. Beside it, never changed either:

```text
node <temporary>/scripts/kit/kit-plan-apply.mjs --app <git directory> --main <commit> --head <commit> --releases <git directory> --from <commit> --to <commit> --as <identity>
```

- `<identity>` is `<name> <<email>> <seconds> <zone>` as `git var GIT_COMMITTER_IDENT` gives it.
- On disk, environment, working directory and first words: as in [kit-update](kit-update.md), "The contract between releases". It may write in `--releases`.
- Exit code 0: the branch `kit-update/<tag>` is there and whole. 1: nothing changed in the app. Anything else is no answer, and the launcher does not claim either.
- The name of the branch belongs to the contract, because the launcher names it in R16.

No release holds the launcher of piece 1 yet, so it can still learn this. After the first release that holds it, it cannot (OV-1 of kit-update).

### The launcher

Two things are new, both only with `--apply`:

- **Who makes the commit.** After step 3 and before the fetch: `git -C <root> var GIT_COMMITTER_IDENT`, with `PATH`, `HOME` and `XDG_CONFIG_HOME` and nothing else. This one call reads the configuration of the user and the app, as `git commit` does. No answer is R15.
- **Which entry.** `kit-plan-apply.mjs` in place of `kit-plan-show.mjs`, with `--as`. A release without it is R12.

### The messages

New or changed for the launcher, after `✗ kit:update: ` and with exit code 1. Behind R1 and R15 comes ` Nothing was written.`, behind R16 it does not:

| Id | When | `<text>` |
|---|---|---|
| R1 | not one of the two forms | `give one kit release: pnpm kit:update template-v<x.y.z>. With --apply behind it, the update is put on a new branch.` |
| R15 | no name or email | `git has no name and email for the commit. Set user.name and user.email, and run this again.` |
| R16 | in place of R13, with `--apply` | `the update code of <tag> could not finish. The branch kit-update/<tag> is there only when it is whole: look with git branch --list "kit-update/*". Not there: run this again. Still the same: look in .kit/release-notes.md of <STARTER> whether another release has to come first; otherwise report it as a kit lesson.` |

New for the update code, as N1 to N5. N7 only with `--apply`:

| Id | When | Text |
|---|---|---|
| N6 | a path of the new release is not plain | `kit:update: kit release <new tag> holds <path>, a name that not every disk can hold. Do not use it; report it as a kit lesson. Nothing was written.` |
| N7 | there is a branch `kit-update/<tag>`, `kit-update`, or one below `kit-update/<tag>/` | `kit:update: the branch <name> is there already. Look at it first; to make the update again, rename or delete it. Nothing was written.` |

New block, with `why` `taken`:

```text
<path>: the kit drops this file, and this app also has <path of the app>, which a Mac reads as the same file. Rename yours first.
```

What `--apply` prints when the branch is made. The sections are those of kit-update, with the same rules; the last two lines stand in place of "This only shows the update…":

```text
kit:update: <old tag> to <new tag> is on the new branch kit-update/<new tag>, commit <sha>. Your own branch and files are as they were.
Made from: commit <sha> of this app, with origin/main at <sha> as last fetched. Changes that are not committed did not come along.

<the sections>
Make again after the update:
- <path>, <path>: <command>

Not finished yet. In a terminal of your own: git switch kit-update/<new tag>. Then run the commands above, from top to bottom, and commit what they change.
Open a PR. What its checks still say is solved in a commit of your own on that branch; the owner lands it.
```

The last line of a plan that fits, without `--apply`, becomes: `This only shows the update. To put it on a new branch: pnpm kit:update <new tag> --apply. The checks of the app run after it.`

Paths and tags go through `shown()`, as in kit-update. No text of git or Node is printed.

### The sandbox and the guard

**The command** needs `github.com`, a temporary folder and the git directory. The settings of an app allow all three inside the sandbox (read there, not tried in that sandbox). So it stays inside: no entry in `excludedCommands`.

**The switch** to the branch is another matter: it writes `.claude/`, which the sandbox refuses, and a refused switch can stop halfway. So the text sends the user to a terminal of their own, and the landing document says to start a new session after it. In a session without a sandbox the agent can do it. OV-2.

**The guard**, `starter/hooks/guard.mjs`:

| Line | Verdict |
|---|---|
| `pnpm kit:update template-v<x.y.z>`, as the whole line and in the root of the app | passes, by the shape of `pnpm schema:from-ci` |
| `node scripts/kit/kit-update.mjs template-v<x.y.z>`, with exactly that one argument | passes |
| `pnpm kit:update` in any other form | asks |
| `node scripts/kit/kit-update.mjs` with any other arguments, in any order or spelling | asks: `kit-update.mjs can put an update on a new branch: confirm` |
| `scripts/kit/kit-plan-apply.mjs`, started directly | asks, the same line with its name |

What passes is written out, not what asks: a form that nobody thought of asks. The script is known by its real path, compared without capitals. The rule looks at the command behind a launcher too, as for every command.

**The settings**, `starter/.claude/settings.json`: `permissions.ask` gets `Bash(pnpm kit:update * --apply*)` and `Bash(node scripts/kit/kit-update.mjs * --apply*)`, a second lock beside the guard. `allow` and `excludedCommands` stay as they are, so outside a sandbox Claude Code itself may still ask before a plan is shown.

The question is there to stop a mistake. The control is that the owner lands the PR.

## Acceptance criteria

"Unchanged" means: every file is byte for byte the same before and after. "Each" means one named test per case. The tests do not ship. Those that need the real assembly start with `if (!inTemplate(ROOT)) return;`.

**The branch** (2a)

- **kit-update-apply/AC-1** (risk) — Given an update with a replaced, added, deleted, renamed, taken over, now yours and merged file, an executable one and own files, then with `--apply` exit 0, and the commit on `kit-update/<tag>` differs from `HEAD` in exactly the paths of the actions, each with the mode and bytes of the new release or the merge. Test: `test/scripts/kit-update-apply.test.ts` (new)
- **kit-update-apply/AC-2** (risk) — Given the same, then that commit has `HEAD` as its only parent, the name and email of `user.name` and `user.email` as author and committer, and the message `chore(kit): update to <tag>`, which `scripts/kit/commit-msg.mjs` accepts. Test: `test/scripts/kit-update-apply.test.ts` (new)
- **kit-update-apply/AC-3** (risk) — Given staged, changed and untracked files, on a branch of its own, on `main`, in a linked worktree and in a shallow clone, then after `--apply` the worktree, the index, `HEAD` and every other branch are unchanged, and new in the git directory are only objects, the branch and its log; each. Test: `test/scripts/kit-update-apply.test.ts` (new)
- **kit-update-apply/AC-4** (risk) — Given an update that fits, with a line in every section, then exactly the text of "The messages". Test: `test/scripts/kit-update-apply.test.ts` (new)
- **kit-update-apply/AC-5** (risk) — Given an update with a block, then `--apply` gives the same stdout and exit 1 as the call without it, and the worktree and git directory are unchanged. Test: `test/scripts/kit-update-apply.test.ts` (new)
- **kit-update-apply/AC-6** (risk) — Given a branch `kit-update/<tag>`, `kit-update` or `kit-update/<tag>/x`, then N7 with its name, and that branch is unchanged; each. Given only `kit-update/<older tag>`, then the update is made. Test: `test/scripts/kit-update-apply.test.ts` (new)
- **kit-update-apply/AC-7** (risk) — Given hooks for every event in `.git/hooks`, and `core.hooksPath`, `commit.gpgSign` with a program, `core.fsmonitor` and `core.autocrlf` in the configuration of the user and of the app, then none of those hooks and programs runs and the bytes are those of AC-1; each. Test: `test/scripts/kit-update-apply.test.ts` (new)

**When something goes wrong** (2a)

- **kit-update-apply/AC-8** (risk) — Given a new release whose `kit-compare.mjs` as a process ends with 1, with 2, by a signal, or with 0 without its first words, then R16 and the git directory of the app is unchanged; each. Test: `test/scripts/kit-update-apply-fails.test.ts` (new)
- **kit-update-apply/AC-9** (risk) — Given a new release whose plan also deletes a folder of the app by its name, or writes a file in its place, then R16 and the git directory of the app is unchanged; each. Test: `test/scripts/kit-update-apply-fails.test.ts` (new)
- **kit-update-apply/AC-10** (risk) — Given a `git` whose `fast-import` in the app gets only half of its text, and one that fails there, then R16, no branch `kit-update/<tag>`, and the worktree and every branch are unchanged; each. Test: `test/scripts/kit-update-apply-fails.test.ts` (new)
- **kit-update-apply/AC-11** (risk) — Given update code that ends with 2, by a signal, with 1 after an uncaught error, with 0 and no text, or with 0 and other first words, then with `--apply` R16 without `Nothing was written.`, and nothing of its stdout or stderr; each. Test: `test/scripts/kit-update-apply-fails.test.ts` (new)
- **kit-update-apply/AC-12** (risk) — Given each case of AC-8 to AC-11, then the temporary folder is gone. Test: `test/scripts/kit-update-apply-fails.test.ts` (new)

**The launcher** (2a)

- **kit-update-apply/AC-13** (risk) — Given a release that writes down how it is started, and `HOME`, a token, `GIT_DIR` and `NODE_OPTIONS` in the environment, then `--apply` starts only `kit-plan-apply.mjs`, with exactly the arguments of the contract and only `PATH` and `TMPDIR`; and without `--apply` only `kit-plan-show.mjs` runs. Test: `test/scripts/kit-update-apply.test.ts` (new)
- **kit-update-apply/AC-14** (risk) — Given `--apply` without a tag, before the tag, twice, as `--apply=1`, as `--Apply` and with a third argument, then R1 and no `git` is started; each. Test: `test/scripts/kit-update-apply.test.ts` (new)
- **kit-update-apply/AC-15** (risk) — Given no `user.email` anywhere, then with `--apply` R15 without a fetch, and without `--apply` the plan. Given one only in the configuration of the app, then that one is in the commit. Test: `test/scripts/kit-update-apply.test.ts` (new)
- **kit-update-apply/AC-16** (risk) — Given a new release with `kit-plan-show.mjs` and without `kit-plan-apply.mjs`, then R12 with `--apply` and the plan without it. Test: `test/scripts/kit-update-apply.test.ts` (new)

**The plan** (2a)

- **kit-update-apply/AC-17** (risk) — Given a new release with a path with a space inside, a space or a dot at the end of a folder or file, `git~1`, `C:`, a zero-width space, `é`, `aux.md` or `COM1`, then N6 in both forms of the command and the git directory is unchanged; each. Test: `test/scripts/kit-update-apply-names.test.ts` (new)
- **kit-update-apply/AC-18** (risk) — Given an action on a path that is not plain, then `kit-plan-apply.mjs` ends with 2 and the app is unchanged. Test: `test/scripts/kit-update-apply-names.test.ts` (new)
- **kit-update-apply/AC-19** — Given the real assembly, then every path in it is plain. Test: `test/scripts/kit-update-ships.test.ts`
- **kit-update-apply/AC-20** (risk) — Given a kit file that the new release drops, and a file of the app whose path differs from it only in capitals, in a folder or in the file name, then a block `taken` with both; each. Without that file the delete is an action. Test: `test/scripts/kit-plan.test.ts`
- **kit-update-apply/AC-21** — Given a plan with new schema files, then `generated` names the lock file, the route tree and the schema files, in this order. Test: `test/scripts/kit-plan.test.ts`

**The proof** (2a)

- **kit-update-apply/AC-22** (risk) — Given an app from the real assembly as `N`, with own files, own additions to the shared files, an edited seed file and an own migration, and a release `N+1` with a changed, a deleted and a renamed kit file, a changed seed file and a kit migration that is older than that of the app, then after `--apply` every file of the app outside the plan is unchanged on the branch, `check-kit.mjs` of `origin/main` is green for it as a PR, and `check-migrations.mjs` ends with 0. Test: `test/scripts/kit-update-proof.test.ts` (new)
- **kit-update-apply/AC-23** (risk) — Given an app on `N`, and a release `N+1` with a release note, an adopted addition that the app has and a changed file in `db/init/`, and `N+2` with another kit change, then `--apply` from `N` to `N+2` gives the same tree as `N+1` and then `N+2`, and the note on the addition. No seed file is new in `N+1`. Test: `test/scripts/kit-update-proof.test.ts` (new)
- **kit-update-apply/AC-24** (risk) — Given AC-23 with no repository behind the address of the kit, then exit 0, and every fetch goes to the starter. Test: `test/scripts/kit-update-proof.test.ts` (new)

**The guard and the settings** (2a)

- **kit-update-apply/AC-25** (risk) — Given `pnpm kit:update template-v9.9.9` in the root of the app, and `node scripts/kit/kit-update.mjs template-v9.9.9`, also with `./` before the path, then no question for the main session and the developer; each. Test: `test/starter/guard-kit-update.test.ts` (new)
- **kit-update-apply/AC-26** (risk) — Given those two with `--apply` behind or before the tag, with another second argument, with `$X`, without a tag and with a tag of another form; `pnpm run`, `npm run` and `yarn` with that script; and the `node` form behind `pnpm exec`, then each asks and none passes. Test: `test/starter/guard-kit-update.test.ts` (new)
- **kit-update-apply/AC-27** (risk) — Given `node scripts/kit/kit-plan-apply.mjs`, with and without arguments, and both scripts under a path with other capitals, then each asks. Test: `test/starter/guard-kit-update.test.ts` (new)
- **kit-update-apply/AC-28** (risk) — Given the `pnpm` form of AC-25 outside the root of the app, with a no-break space behind it, or as part of a longer line, then each asks. Test: `test/starter/guard-kit-update.test.ts` (new)
- **kit-update-apply/AC-29** (risk) — Given the tester and the reviewer, then both forms of AC-25, with and without `--apply`, are refused; each. Test: `test/starter/guard-kit-update.test.ts` (new)
- **kit-update-apply/AC-30** (risk) — Given `starter/.claude/settings.json`, then `ask` has the two entries of "The sandbox and the guard", and no entry of `allow` or `excludedCommands` names `kit:update` or `kit-update`. Test: `test/scripts/kit-update-ships.test.ts`

**What ships** (2a)

- **kit-update-apply/AC-31** (risk) — Given the real assembly, then `kit-plan-read.mjs` and `kit-plan-apply.mjs` are in it with class `kit`, import only `node:` modules and kit files, and hold no name of the kit repository; the path table gives each `besluit-pr` by its own entry, and `.github/CODEOWNERS` names each. Test: `test/scripts/kit-update-ships.test.ts`
- **kit-update-apply/AC-32** — Given `starter/docs/landing-boundary.md`, then it has the section of "Also affects". Test: `test/scripts/kit-update-ships.test.ts`

**Who points here** (2b)

- **kit-update-apply/AC-33** (risk) — Given a PR that changes only the tag on the card to a newer one, and an update that leaves one kit file as it was, then `check:kit` is red with the line of "Also affects", with that tag in the command; each. Test: `test/scripts/check-kit-card.test.ts`
- **kit-update-apply/AC-34** — Given `starter/renovate.json`, then the note of the kit release is that of "Also affects", and the file equals its derivation. Test: `test/scripts/starter-renovate.test.ts`
- **kit-update-apply/AC-35** — Given `START-NIEUWE-APP.md`, `docs/nieuwe-app.md` and `docs/operations/st-09-praktijkproef.md`, then each names `pnpm kit:update`, and none holds "no update route". Test: `test/docs/kit-update-route.test.ts` (new)

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Work that is not committed | stays where it is and does not come along; the text says so. A later `git switch` refuses when it would lose any of it (tried) | exit 0 |
| Started on `main` | allowed: `main` does not move | exit 0 |
| Ctrl-C, a crash or a full disk | the branch is there and whole, or it is not. Loose objects may stay behind, and `git gc` removes them. git may leave a file `fast_import_crash_<n>` in the git directory. A run that is stopped prints nothing and leaves the temporary folder | R16 or none |
| `origin/main` moved after the branch was made | as for every branch: merge it in, or delete the branch and run the command again | n/a |
| The branch exists from an earlier try | N7. The command never deletes a branch | exit 1 |
| The rules of a repository want signed commits on every branch | sign the commit by hand on that branch. The ruleset of the kit does not ask for it, and the squash on GitHub makes a new commit | n/a |
| A block | nothing is made; solve it on the own branch, commit, run it again | exit 1 |
| The new kit no longer fits code of the app | the branch is made and `check:kit` is green, and `typecheck`, `lint` or a test is red. The release notes say what the app has to change; that goes in a commit of its own in the same PR | n/a |
| The app has `git` with SHA-256 objects | the text cannot run in the temporary repository, so R16 and nothing changed | exit 1 |

### Known limits

- **Two names on one disk.** Only for a delete does the plan look for a file of the app that differs in capitals. An app that has two such files already does not work on a Mac.
- **An app from 0.5.0** has no launcher, so this command cannot start there. Tried with the launcher of today beside it: 205 files on the branch and `check:kit` green, but the app has to follow the breaking changes of the account move before its own checks are green. There is no such app.
- **It fits is not: it works**, as in kit-update.

## Also affects

2a and 2b are the two PRs of the test plan.

**Kit, 2a.** The modules of "The modules"; `kit-plan-read.mjs` and `kit-plan-apply.mjs` in `files` of `.kit/starter.json`, each with a `besluit-pr` entry in `.claude/gates.json` and a line in `.github/CODEOWNERS`; `starter/hooks/guard.mjs` and `starter/.claude/settings.json`; the line for Node in `.github/pull_request_template.md` also names the tests of `kit-plan-apply.mjs`.

**Kit, 2b.** `scripts/kit/kit-compare.mjs`, the line for a newer tag:

```text
What to do: this PR goes to a newer kit release, which is only right as a whole. On a new branch from main, run pnpm kit:update <tag> --apply: it writes every kit file, the kit's part of each shared file and the card, with the birth hashes of main. Not meant as an update: put the card back as it is on main.
```

`scripts/kit/starter-overlays.mjs` and the `starter/renovate.json` that it gives: after "because an update is only right as a whole." comes `` Do the update with `pnpm kit:update {{{newValue}}} --apply` on a new branch from `main`. `` Renovate fills that in for `commitMessageExtra` of the same rule, and by its documentation for a note too; not tried.

**Living specs**, changed by the main session:

| Where | New text | PR |
|---|---|---|
| [kit-update](kit-update.md), the head | piece 2 has a spec of its own, this one; "adds its own entry beside this one" gets the link | 2a |
| kit-update, "What is printed", R1, "Make again after the update" and the order there | the texts and the order of this spec | 2a |
| kit-update, "The modules" and AC-72 | seven modules in place of five; what moved to `kit-plan-read.mjs` | 2a |
| kit-update, "The sandbox and the guard" and AC-74 | the guard lets the plan be shown and asks for the rest; no ADR, see here | 2a |
| kit-update, AC-75, "Out of scope", "Known limits" on an ordinary path, and the row of Edge cases on piece 2 | point here | 2a |
| [check-kit](check-kit.md), "Output", the line for a newer tag | the line above | 2b |
| [check-kit-shared](check-kit-shared.md), "Renovate in the app" | the note names the command | 2b |

**Existing tests that change**, because this spec changes the behaviour: in 2a `test/scripts/kit-update-ships.test.ts` (AC-72, AC-74, AC-75), `test/scripts/kit-update-trust.test.ts` (the text of R1), `test/scripts/kit-plan-show.test.ts` and `test/scripts/kit-plan.test.ts` (the order of `generated` and the last line), and the fixtures `test/scripts/kit-update-fixture.ts` and `test/scripts/kit-plan-fixture.ts` (the modules and those texts). In 2b `test/scripts/check-kit-fixture.ts` and `test/scripts/starter-renovate.test.ts`. The other tests of kit-update stay as they are: that is the proof that showing the plan still writes nothing.

**Docs, 2a.** The section in `starter/docs/landing-boundary.md` becomes:

```text
## Updating the kit

`pnpm kit:update <tag>` shows what an update to a newer kit release would do, and everything that stands in its way. It writes nothing. With `--apply` behind it, the update becomes one commit on the new branch `kit-update/<tag>`, or nothing changes. Your own branch and files stay as they are.

1. `git fetch origin main`, and a new branch from it.
2. `pnpm kit:update template-v<x.y.z>`, with a tag of the starter repository.
3. Solve each block on that branch, commit, and run it again. A block that only the kit can solve says so: wait for a newer release.
4. `pnpm kit:update template-v<x.y.z> --apply`. An agent asks the owner first, every time.
5. `git switch kit-update/template-v<x.y.z>`. It changes `.claude/`, which a sandbox refuses: then the owner does it in a terminal of their own. Start a new session after it.
6. Run the commands under "Make again after the update", from top to bottom, and commit what they change.
7. Open a PR. When a check is red, the release notes of the starter say what the app has to change: a commit of its own on this branch.
8. The owner lands it. The update is complete when all required checks are green and it is on `main`.

The command fetches both releases from the starter repository and runs the script of the new one. It first checks that the release you have is still the same, and that the new one fits its own birth card. It cannot prove who made the new one.
```

`docs/how-it-works.md`: the row "Kit update" says what `--apply` does. `app-updates.md` §8: step 1 no longer refuses a dirty worktree or `main`, with the reason (OV-3); steps 4 and 5 say what the command writes and what it names. A fragment in `docs/template-changelog.d/`, kind `added`. Ticket 59: the boxes of piece 2.

**Docs, 2b.** `START-NIEUWE-APP.md` and `docs/nieuwe-app.md` (the paragraph at the start and "Een template-update binnenhalen"): a newer kit reaches the app with `pnpm kit:update <tag> --apply`, and the section "Updating the kit" of `docs/landing-boundary.md` in the app says how. `docs/operations/st-09-praktijkproef.md`, step 4: the same for an app from the starter, instead of waiting for ticket 59. `app-updates.md` §10: the message and the note name the command.

**Checks.** `pnpm ratchet`; `check:budget` with a `Factory-growth:` line. Not touched: `check:migrations`, `check:secdef`, `test:db`, `test/security/app/resources.ts`, a permission, the role gate of the kit, any `allowed-tools`, the five files that every session of an app loads.

## Out of scope

- The PR text, release notes between the tags, lessons, and the steps for the ruleset and for `db/init` on an existing database (piece 3).
- `--take-kit`, and removing an adopted addition (piece 4).
- Making the lock file, the route tree and the schema, and running the checks (OV-1).
- Switching to the branch, pushing it, opening the PR.
- Signing the commit.

## Test plan

**Two PRs.** 2a is the command with its guard and its proof: AC-1 to AC-32. 2b lets everything point to it: AC-33 to AC-35. Between the two `main` is sound: the command works and its own landing document describes it, while the other docs still say less than is true. No kit release goes out before 2b is on `main`, because the message of `check:kit` comes from the release.
The guard is in 2a and not later: from the first commit that can write, it asks.

**Permanent.** The criteria above, offline, on the harness of `test/scripts/kit-update-fixture.ts`. Before the tests the developer puts `kit-plan-read.mjs` and `kit-plan-apply.mjs` there as stubs with the signatures above, and exit code 2. AC-5, AC-29 and the last part of AC-16 can pass before the build: they guard what must not happen. Only in the kit, with `inTemplate`: AC-19, AC-22, AC-30 to AC-32, AC-34 and AC-35.

Commands: `pnpm exec vitest run test/scripts/kit-plan*.test.ts test/scripts/kit-update*.test.ts test/scripts/check-kit*.test.ts test/scripts/starter-renovate.test.ts test/starter/guard*.test.ts test/docs/kit-update-route.test.ts`, then `pnpm typecheck`, `pnpm lint` and `pnpm ratchet`.

**Once, by hand, before 2a is ready.** Two releases of the assembly of the branch in a local starter behind `insteadOf`, the second with the five changes of the ticket; an app from the first with own files and a newer own migration. Run `--apply`, switch, run the named commands, then `typecheck`, `lint`, `test:unit` and `check:migrations`. The PR names the results. A prototype of this spec gave: 7 paths changed and none outside the plan, `check:kit` 0, and those four checks green before and after.

**What it does not prove:** a fetch of two real releases from GitHub, a run in the sandbox of an app, the schema files on a real database, and a disk of a Mac or of Windows. The first three belong to the real update of ticket 62.

## Open questions

Decided by the owner on 27 December 2026: an agent in an app asks for every update that is carried out; showing the plan may stay free.

The three below follow the recommendation of the architect. The owner has not decided them: they are asked before the build, and the owner can still change each one.

- **OV-1 ✅ by recommendation** — After `--apply` two or three commands remain: install the packages, build the route tree and, for a new migration, make the schema. The command does not run them, it names them in the right order. They need the network, docker or code of the app, and when one fails a good update would be undone or left half done. It costs an agent a few commands per update. It can be added later without a new launcher.
- **OV-2 ✅ by recommendation** — In a session with a sandbox the owner types one line in a terminal of their own: `git switch kit-update/<tag>`. The branch replaces the rules and the guard of the agent itself, and the other way is a right for the agent to write those outside its sandbox.
- **OV-3 ✅ by recommendation** — The plan (`app-updates.md` §8) said: refuse when there is work that is not committed, and on `main`. Both go. They protected files in the worktree, and this command does not touch it.
