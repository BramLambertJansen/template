---
status: approved
namespace: kit-update-apply
---

# `pnpm kit:update <tag> --apply` puts the update on a branch of its own

Piece 2 of ticket 59 of the plan `framework-refactor` (`docs/plans/backlog/app-updates.md` §3, §8 and §9). Ultra: the command writes in an app, and the guard of the app changes. The tester writes the tests of the ACs marked **risk** first, the skill `security-review` runs next to the reviewer, and the owner lands the PR.
A spec of its own beside [kit-update](kit-update.md), which stays the source for the plan, the launcher, the judgment of a release and the blocks. Where this one says nothing, that one holds.
No ADR: no provider, auth model, money or integration changes, and nobody gets a right. [ADR 0131](../adr/0131-schema-from-ci-in-an-app.md) was needed for a command outside the sandbox without a question; this one runs inside it and asks every time.

## Goal

In an app made from the starter, `pnpm kit:update <tag> --apply` makes one commit on the new branch `kit-update/<tag>` that is exactly the plan of [kit-update](kit-update.md), judged by `check:kit` of the new release before the branch exists; or no branch, no file and no commit of the app changes.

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

In this order; anything else is R1, before `git` starts. The short form stays the safe one.

**Words behind `--apply`** go on to the new release as they are, and its entry refuses each one that it does not know (N8). Today it knows none. So piece 4 can bring `--take-kit <path>` in a later release, also to apps that already have this launcher. The launcher only bounds them, before `git` starts: at most 40 words of 1 to 200 characters, none with a control character. Otherwise R17. It judges no other character, because it stays the same for good while the names of the kit may grow ("Names"), and no shell reads the words.

### The modules

| Module in `scripts/kit/` | Change |
|---|---|
| `kit-update.mjs` | knows `--apply` and bounds the words behind it; reads the name and email for the commit; starts the entry that belongs to the form |
| `kit-plan-read.mjs` (new) | moved out of `kit-plan-show.mjs`, not copied: the arguments, the three trees, N1 to N5, the plan, the sections of the text and the one write at the end |
| `kit-plan-show.mjs` | the entry that shows: only its first and last lines are still its own |
| `kit-plan-apply.mjs` (new) | the entry that writes: "The commit" |
| `kit-plan.mjs` | the rule for names, the block on a delete, the order of `generated` |
| `kit-card.mjs` | `gitBytes()` takes bytes as input too, not only text: the kit ships images. It gets no transport (`GIT_ALLOW_PROTOCOL` empty): a file that a partial clone does not have is an answer that is missing (R13, R14, R16, and "could not finish" in `check:kit`), and git does not fetch it. The launcher's own fetch has its own environment |

```text
kit-plan-read.mjs
  calledWith(more)          the six arguments and those in `more`, with `words`: what stands behind `--`; one that is missing throws
  Stop                      a line that ends the run before there is a plan
  planOf(call)              { plan, app, next }, or a Stop
  comparedWith(call)        the two short commits of the second line
  planLines(plan)           the sections, from "Blocks" to "Yours, and changed in the kit"
  answer(run)               runs, writes the whole text once, and sets the exit code; anything but a Stop is exit 2

kit-plan.mjs
  isPlain(file)             whether every disk can hold this path under this name
```

### The commit

`kit-plan-apply.mjs`, in this order. Up to step 5 the app is only read; all the rest happens in the temporary repository of the launcher.

1. The refusals in their order ("The messages"), then the plan. For N8 only the tag of the new release is read before. With a block it ends as the plan is shown: the same text, exit 1.
2. Make one input for `git fast-import`: one commit with `HEAD` as its only parent, a `D` per delete, then per write its mode and its bytes in full, and `done` as the last line. A `text` action keeps the mode of the file in the app. A path that is not plain throws.
3. Let the temporary repository read the objects of the app: `objects/info/alternates` gets the answer of `git --git-dir <app> rev-parse --path-format=absolute --git-path objects`, which in a linked worktree is the folder of the main checkout (tried). Build the commit there, once, with `--done` and `core.ignorecase=false`.
4. Judge that commit, twice.
   - Its whole tree is that of `HEAD` with the actions on it: the same paths, each with the same mode and object id. For a `text` action the id is that of its bytes.
   - `kit-compare.mjs` of the new release, started as a process with the arguments of [check-kit](check-kit.md), "Order of trust", ends with 0.
5. Bring its objects to the app: `git pack-objects --revs --stdout` in the temporary repository, for the commit and the tree of the text without what `HEAD` already has, and that into `git unpack-objects` in the app. When either fails or is cut off, the run ends here. Git writes them through to the disk first (`core.fsync=all`), and the whole tree of the commit and every file that the update writes are then read back from the app and compared: `unpack-objects` skips an object that is there already, also a damaged one of an earlier crash.
6. Make the branch, and beside it the text of the PR under `refs/kit-update-text/<tag>` ([kit-update-text](kit-update-text.md), "Where the text is"): one `git update-ref --stdin` with `create` for the branch, which may only be created, and `update` for the text. After it both names are looked up, also when the call succeeded: an input that is cut off makes nothing, and git still exits 0. Both stand at what was made: the update is made. Another branch is in the way: N7.

Why so:

- **Nothing in the worktree.** Files that are written one by one leave half an update after a crash. A branch is one file that git writes at once, as the very last step.
- **Built once, judged, then named.** What gets the name is the commit that was judged, not a second one made in the app.
- **`core.ignorecase=false`.** git sets it to true on a Mac. Then `git fast-import` takes `README.MD` of the app for `README.md` of the kit: it writes the text of the kit into the file of the app and leaves its own as it was (tried).
- **`done` with `--done`.** An input that is cut off makes no commit (tried: exit 128).
- **The whole tree.** `check:kit` does not look at seed files, and not at a file that the new release dropped outside the folders of the kit. A wrong mode, a wrong byte or a delete that did not happen would pass there. A delete or a write on the name of a folder, which takes the whole folder away (tried), shows here too.
- **Only create.** N7 looks first, but a branch can appear after that, also one at `HEAD` that git would move forward without a word. With the zeros git refuses it and leaves it where it is (tried).
- **Pack and unpack, not `git fetch`.** A fetch from the temporary folder follows the settings of the app; with `protocol.file.allow=never` it is refused (tried). Unpacking ran no hook and works in a shallow clone and a linked worktree (tried).
- **HEAD as parent**, not `origin/main`: blocks are solved on the branch of the user, and that work comes along. N1 already demands that `HEAD` holds `origin/main`. `main` itself is a fine place to start: it does not move.

**Step 6 only after a whole step 5.** `git update-ref` looks for the commit and not for what is in it: after half a pack it made a branch that misses files (tried). So the exit code of step 5 decides, and nothing goes on after a failure (AC-10).

A crash in step 5, or between 5 and 6, leaves objects without a name. They are harmless: no branch shows them, no push sends them, and `git gc` removes them in time.

The commit has the message `chore(kit): update to <tag>`, and one name, email and time as author and committer. It is not signed. `gitBytes()` turns the hooks off and leaves out the configuration of the user (tried with hooks in the app: none ran); what the configuration of the app itself says does not change the bytes or start a program (AC-7). From git 2.54 a configuration can also name a hook (`hook.<name>.command`), which `core.hooksPath` does not turn off. So the two calls that move a ref, `update-ref` here and the fetch of the launcher, first ask git for the names that they would read and turn each off for that call (`hook.<name>.enabled=false`, by way of `GIT_CONFIG_COUNT`). The checks of those hooks run at the next commit and push, and in CI.

### Names

`isPlain(file)`: every part of the path has only `A-Z`, `a-z`, `0-9`, `.`, `_` and `-`; does not end with a dot; is not `.`, `..` or `.git` in any capitals; and is not, up to its first dot and in any capitals, `con`, `prn`, `aux`, `nul`, `com` or `lpt` with one digit. A part has at most 255 characters.

Two paths of one release, folders included, that are the same after `folded()` are not plain either: a Mac keeps only one of them.

A list of what may, because git refuses nothing here: `git fast-import` takes `git~1/config`, `C:/x`, `.GIT/x`, `a./b` and `docs/../x` (tried). All paths of release 0.5.0 and of the assembly of this branch fit. The kit chooses these names, so a rule this strict costs nothing. When the kit needs another character, the rule changes in the same release: the update code comes with it.

Later releases may only make this rule wider. An app can have any older release, and its files under an older name still have to be deleted. A release that wants it narrower first gives such an old path a message of its own.

It is asked of every path of the new release, in both forms of the command (N6), and again of every path of an action (exit 2). The names of the app itself are not judged.

**A delete that a Mac reads as more.** When the plan deletes a file and the app keeps another file whose path is the same after `folded()`, it is a block `taken`. Two names of the kit itself, as in a rename that only changes a capital, are none (kit-update/AC-78).

### What is made again

The command makes none of these files; it names them, in the order in which they have to be made. The packages come first, because every other `pnpm` command stops until they are right (kit-update, Edge cases):

| Order | File | Command |
|---|---|---|
| 1 | `pnpm-lock.yaml` | `pnpm install` |
| 2 | `src/web/routeTree.gen.ts` | `pnpm exec vite build` |
| 3 | `db/schema.snapshot.sql`, `src/api/db/schema.ts`, when the plan names them | `pnpm db:generate`, or without docker by way of the PR and `pnpm schema:from-ci` |

They need the network, docker or code of the app, and a worktree with the new files. Each can fail for a reason that has nothing to do with the update, and "all or nothing" would then undo a good update. See OV-1.

**The update is complete when** the PR of the branch, with these files in it, has all required checks green and the owner has landed it. Until then the branch is an update in progress, and `main` is as it was.

### The contract between releases

The entry of piece 1 stays as it is. Beside it, never changed either:

```text
node <temporary>/scripts/kit/kit-plan-apply.mjs --app <git directory> --main <commit> --head <commit> --releases <git directory> --from <commit> --to <commit> --as=<identity> -- <words>
```

- `<words>` are those behind `--apply`, each an argument of its own, within the bounds of R17. `--` stands there also without any. The entry refuses a word that it does not know before it does anything else but read the tag for that line.
- `<identity>` is `<name> <<email>> <seconds> <zone>` as `git var GIT_COMMITTER_IDENT` gives it. With `=`, because a name can start with `-`.
- On disk, environment, working directory and first words: as in [kit-update](kit-update.md), "The contract between releases". It may write in `--releases`.
- Exit code 0: the branch `kit-update/<tag>` is there and whole. 1: no branch was made and nothing else in the app changed, but for objects without a name. Anything else is no answer, and the launcher does not claim either.
- The name of the branch belongs to the contract, because the launcher names it in R16.

The launcher learned this before 0.6.0, the first release that holds it. From then on this contract is fixed (OV-1 of kit-update).

### The launcher

Three things are new, all only with `--apply`:

- **The words behind it** are bounded and passed on ("The form"). What they mean is for the new release.
- **Who makes the commit.** After step 3 and before the fetch: `git -c user.useConfigOnly=true -C <root> var GIT_COMMITTER_IDENT`, with `PATH`, `HOME` and `XDG_CONFIG_HOME` and nothing else. This one call reads the configuration of the user and the app, as `git commit` does. With that setting a missing name or email is a refusal; without it git takes the name of the account on the machine (tried: `root`). No answer, or one in another form, is R15.
- **Which entry.** `kit-plan-apply.mjs` in place of `kit-plan-show.mjs`. A release without it is R12.

### The messages

New or changed for the launcher, after `✗ kit:update: ` and with exit code 1. Behind R1, R15 and R17 comes ` Nothing was written.`, behind R16 it does not:

| Id | When | `<text>` |
|---|---|---|
| R1 | no tag of the right form in front, or something else than `--apply` behind it | `give one kit release: pnpm kit:update template-v<x.y.z>. With --apply behind it, the update is put on a new branch.` |
| R15 | no name, or no email | `git has no name and email for the commit. Set user.name and user.email, and run this again.` |
| R17 | words behind `--apply` outside the bounds | `behind --apply go at most 40 words of at most 200 characters, none of them empty and none with a control character.` |
| R16 | in place of R13, with `--apply` | `the update code of <tag> could not finish. A branch kit-update/<tag> that was not there before is whole: look with git branch --list "kit-update/*". Not there: see that git can write in this repository and that git fsck finds no error, and run this again. Still the same: look in .kit/release-notes.md of <STARTER> whether another release has to come first; otherwise report it as a kit lesson.` |

New for the update code, as N1 to N5. N7 and N8 only with `--apply`. Of all these the first that holds is given, in this order: **N8, N1 or N5, N2, N3, N6, N4, N7**. So a release that does not fit its card is that (N3), whatever its names are (N6). Then the plan:

| Id | When | Text |
|---|---|---|
| N6 | a path of the new release is not plain | `kit:update: kit release <new tag> holds <path>, a name that not every disk can hold. Do not use it; report it as a kit lesson. Nothing was written.` |
| N8 | a word behind `--apply` that this release does not know | `kit:update: kit release <new tag> does not know <word> behind --apply. Nothing was written.` |
| N7 | there is a branch `kit-update/<tag>`, `kit-update`, or one below `kit-update/<tag>/`, before the plan or at step 6 | `kit:update: the branch <name> is there already. Look at it first; to make the update again, rename or delete it. No branch was made.` |

New block, with `why` `taken`:

```text
<path>: the kit drops this file, and this app also has <path of the app>, which a Mac reads as the same file. Rename yours first.
```

What `--apply` prints when the branch is made. The sections are those of kit-update, with the same rules; the lines from `git switch` on stand in place of "This only shows the update…", and the one on `seed-files.diff` only when there is a difference ([kit-update-text](kit-update-text.md), "Where the text is"):

```text
kit:update: <old tag> to <new tag> is on the new branch kit-update/<new tag>, commit <sha>. Your own branch and files are as they were.
Made from: commit <sha> of this app, with origin/main at <sha> as last fetched. Changes that are not committed did not come along.

<the sections>
Make again after the update:
- <path>, <path>: <command>

Not finished yet. In a terminal of your own: git switch kit-update/<new tag>. Then run the commands above, from top to bottom, and commit what they change.
Open a PR with the text of: git show refs/kit-update-text/<new tag>:pr.md
What the kit changed in files that are yours: git show refs/kit-update-text/<new tag>:seed-files.diff
What the checks still say is solved in a commit of your own on that branch; the owner lands it.
```

The last line of a plan that fits, without `--apply`, becomes: `This only shows the update. To put it on a new branch: pnpm kit:update <new tag> --apply. The checks of the app run after it.`

Paths and tags go through `shown()`, as in kit-update. No text of git or Node is printed.

### The sandbox and the guard

**The command** needs `github.com`, a temporary folder and the git directory. The settings of an app allow all three inside the sandbox (read there, not tried in that sandbox). So it stays inside: no entry in `excludedCommands`.

**The switch** to the branch is another matter: it writes `.claude/`, which the sandbox refuses, and a refused switch can stop halfway. So the text sends the user to a terminal of their own, and the landing document says to start a new session after it. In a session without a sandbox the agent can do it. OV-2.

**The guard**, `starter/hooks/guard.mjs`:

| Line | Verdict |
|---|---|
| `pnpm kit:update template-v<x.y.z>` or `node scripts/kit/kit-update.mjs template-v<x.y.z>`, as the whole line and in the root of the checkout | passes, by the shape of `pnpm schema:from-ci` |
| `pnpm kit:update` or `scripts/kit/kit-update.mjs` in any other form: with something in front, behind or beside it, in another folder, or spelled otherwise | asks; for the script with `kit-update.mjs can put an update on a new branch: confirm` |
| `scripts/kit/kit-plan-apply.mjs`, started directly | asks, the same line with its name |

What passes is written out, not what asks: a form that nobody thought of asks. The script is known by its real path, compared without capitals, also behind a launcher, and by its file name in any other folder. A copy under another name is not known.

**The settings**, `starter/.claude/settings.json`: `permissions.ask` gets `Bash(pnpm kit:update * --apply*)` and `Bash(node scripts/kit/kit-update.mjs * --apply*)`, a second lock beside the guard. `allow` and `excludedCommands` stay as they are, so outside a sandbox Claude Code itself may still ask before a plan is shown.

This question stops a mistake, not a deliberate detour. The owner reviewing and landing the PR in the GitHub UI is the real control.

## Acceptance criteria

"Unchanged" means: every file is byte for byte the same before and after. "Each" means one named test per case. The tests do not ship. Those that need the real assembly start with `if (!inTemplate(ROOT)) return;`.

**The branch** (2a)

- **kit-update-apply/AC-1** (risk) — Given an update with a replaced, added, deleted, renamed, taken over, now yours and merged file, an executable one, an image with bytes that are not UTF-8 and own files, then with `--apply` exit 0, and the commit on `kit-update/<tag>` differs from `HEAD` in exactly the paths of the actions, each with the mode and bytes of the new release or the merge. Test: `test/scripts/kit-update-apply.test.ts`
- **kit-update-apply/AC-2** (risk) — Given the same, then that commit has `HEAD` as its only parent, the name and email of `user.name` and `user.email` as author and committer, and the message `chore(kit): update to <tag>`, which `scripts/kit/commit-msg.mjs` accepts. Test: `test/scripts/kit-update-apply.test.ts`
- **kit-update-apply/AC-3** (risk) — Given staged, changed and untracked files, on a branch of its own, on `main`, in a linked worktree and in a shallow clone, then after `--apply` the worktree, the index, `HEAD` and every other branch are unchanged, and new in the git directory are only objects, the branch, its log and `refs/kit-update-text/<tag>`; each. Test: `test/scripts/kit-update-apply.test.ts`
- **kit-update-apply/AC-4** (risk) — Given an update that fits, with a line in every section, then exactly the text of "The messages". Test: `test/scripts/kit-update-apply.test.ts`
- **kit-update-apply/AC-5** (risk) — Given an update with a block, then `--apply` gives the same stdout and exit 1 as the call without it, and the worktree and git directory are unchanged. Test: `test/scripts/kit-update-apply.test.ts`
- **kit-update-apply/AC-6** (risk) — Given a branch `kit-update/<tag>`, `kit-update` or `kit-update/<tag>/x`, then N7 with its name, and that branch is unchanged; each. Given only `kit-update/<older tag>`, then the update is made. Test: `test/scripts/kit-update-apply.test.ts`
- **kit-update-apply/AC-36** (risk) — Given `README.MD` of the app beside `README.md` of the kit, which the new release changes, with `core.ignorecase=true` in the app and written by `git init` as on a Mac, then on the branch each has its own content; each. Test: `test/scripts/kit-update-apply.test.ts`
- **kit-update-apply/AC-37** (risk) — Given a branch `kit-update/<tag>` at `HEAD`, or `kit-update`, that appears after the plan was made, then N7 with its name, and that branch is where it was; each. Test: `test/scripts/kit-update-apply.test.ts`
- **kit-update-apply/AC-7** (risk) — Given hooks for every event in `.git/hooks`, and `core.hooksPath`, `commit.gpgSign` with a program, `core.fsmonitor` and `core.autocrlf` in the configuration of the user and of the app, then none of those hooks and programs runs and the bytes are those of AC-1; each. Test: `test/scripts/kit-update-apply.test.ts`

**When something goes wrong** (2a)

- **kit-update-apply/AC-8** (risk) — Given a new release that fits this app, whose `kit-compare.mjs` leaves a mark and ends with 1, with 2, by a signal, or with 0 without its first words, only when it is started as a process, then the mark is there, R16, and the git directory of the app is unchanged; each. The same release with only the mark makes the branch. Test: `test/scripts/kit-update-apply-fails.test.ts`
- **kit-update-apply/AC-9** (risk) — Given a new release whose plan also deletes a folder of the app by its name, or writes a file in its place, then R16 and the git directory of the app is unchanged; each. Test: `test/scripts/kit-update-apply-fails.test.ts`
- **kit-update-apply/AC-38** (risk) — Given a `git` that changes the input of `fast-import`: another mode for an added seed file, one byte in a file that becomes the app's, no delete of a dropped file outside the folders of the kit, or one more delete of an own file, then R16 and the git directory of the app is unchanged, and `kit-compare.mjs` alone says 0 for that commit; each. Test: `test/scripts/kit-update-apply-fails.test.ts`
- **kit-update-apply/AC-10** (risk) — Given a `git` that notes its calls and gives `fast-import` or `unpack-objects` half of its input, or fails at `unpack-objects` or at `update-ref`, then that call was reached, R16, no branch `kit-update/<tag>`, the worktree, the index and every branch are unchanged, and new in the git directory are at most objects; each. Test: `test/scripts/kit-update-apply-fails.test.ts`
- **kit-update-apply/AC-11** (risk) — Given update code that ends with 2, by a signal, with 1 after an uncaught error, with 0 and no text, or with 0 and other first words, then with `--apply` R16 without `Nothing was written.`, and nothing of its stdout or stderr; each. Test: `test/scripts/kit-update-apply-fails.test.ts`
- **kit-update-apply/AC-12** (risk) — Given each case of AC-8 to AC-11 and AC-38, then the temporary folder is gone. Test: `test/scripts/kit-update-apply-fails.test.ts`

**The launcher** (2a)

- **kit-update-apply/AC-13** (risk) — Given a release that writes down how it is started, and `HOME`, a token, `GIT_DIR` and `NODE_OPTIONS` in the environment, then `--apply` starts only `kit-plan-apply.mjs`, with exactly the arguments of the contract and only `PATH` and `TMPDIR`; the same with `--take-kit docs/x.md` behind it, as two words after `--`; and without `--apply` only `kit-plan-show.mjs` runs. Test: `test/scripts/kit-update-apply.test.ts`
- **kit-update-apply/AC-14** (risk) — Given `--apply` without a tag, before the tag, as `--apply=1`, as `--Apply`, and another word between the tag and `--apply`, then R1 and no `git` is started; each. Test: `test/scripts/kit-update-apply.test.ts`
- **kit-update-apply/AC-39** (risk) — Given `--apply` with `--take-kit docs/x.md`, a second `--apply` or `x` behind it, then N8 with the first of those words, and the git directory is unchanged; each. Test: `test/scripts/kit-update-apply.test.ts`
- **kit-update-apply/AC-40** (risk) — Given 41 words behind `--apply`, one of 201 characters, an empty one, or one with a newline or an escape character, then R17 and no `git` is started; each. Given 40 of 200 characters, or one with a space, `$` or `é`, then N8 with the first word as `shown()` gives it; each. Test: `test/scripts/kit-update-apply.test.ts`
- **kit-update-apply/AC-15** (risk) — Given only a name, only an email, or neither in the configuration, then with `--apply` R15 without a fetch, and without `--apply` the plan; each. Given both only in the configuration of the app, then those are in the commit. Test: `test/scripts/kit-update-apply.test.ts`
- **kit-update-apply/AC-16** (risk) — Given a new release with `kit-plan-show.mjs` and without `kit-plan-apply.mjs`, then R12 with `--apply` and the plan without it. Test: `test/scripts/kit-update-apply.test.ts`
- **kit-update-apply/AC-44** (risk) — Given an `update-ref` that makes the branch and then ends with 1 or by a signal, then exit 0 and the text of AC-1; each. Test: `test/scripts/kit-update-apply-fails.test.ts`
- **kit-update-apply/AC-45** (risk) — Given a stdout that nobody reads or that is full, then exit 1, R16 on stderr, no text of Node, and the branch is whole; each. Test: `test/scripts/kit-update-apply-fails.test.ts`
- **kit-update-apply/AC-46** (risk) — Given `hook.<name>.command` for `reference-transaction` in the configuration of the app, of the user or of both, also with a dot, a space or `=` in the name, then the call that makes the branch (which reads the app's) and the fetch (which reads the user's) each get `hook.<name>.enabled=false` for every such name that they read; each. With a git that knows such hooks none of them runs. A name that is not UTF-8 cannot be passed on, so then the call is not made and the run ends as could not finish. Test: `test/scripts/kit-update-apply-names.test.ts`
- **kit-update-apply/AC-47** (risk) — Given an app that already holds an object of the update, a file, the root folder or a folder below it, empty or with other content under that name, then R16 and no branch; each, the folders in an update of more than 100 objects, because from there git keeps them packed in the temporary repository. Test: `test/scripts/kit-update-apply-fails.test.ts`
- **kit-update-apply/AC-48** — Given a name and email only in `~/.gitconfig`, or only in `$XDG_CONFIG_HOME/git/config`, then the commit has them; each. Test: `test/scripts/kit-update-apply.test.ts`
- **kit-update-apply/AC-49** (risk) — Given a new release with two files, or a file and a folder, whose paths are the same after `folded()`, or with a part of 256 characters, then N6 with the first such path (of a folder: the first file in it); with 255 characters the update is made; each. Test: `test/scripts/kit-update-apply-names.test.ts`
- **kit-update-apply/AC-51** (risk) — Given a git that is stopped by a signal while the new release is read, then exit code 2 of the entry and R16, not N3. Test: `test/scripts/kit-update-apply-fails.test.ts`

**The plan** (2a)

- **kit-update-apply/AC-17** (risk) — Given a new release with a path with a space inside, a space or a dot at the end of a folder or file, `git~1`, `C:`, a zero-width space, `é`, `aux.md` or `COM1`, then N6 in both forms of the command and the git directory is unchanged; each. Test: `test/scripts/kit-update-apply-names.test.ts`
- **kit-update-apply/AC-18** (risk) — Given an action on a path that is not plain, then `kit-plan-apply.mjs` ends with 2 and the app is unchanged. Test: `test/scripts/kit-update-apply-names.test.ts`
- **kit-update-apply/AC-43** (risk) — Given a partial clone of the app without one kit file that the plan needs, and a `core.sshCommand` in it that leaves a mark, then the plan, `--apply` and `check:kit` each refuse as could not finish, and there is no mark; each. Test: `test/scripts/kit-update-apply-names.test.ts`
- **kit-update-apply/AC-41** — Given a list in the test with a name for every character and form that the rule allows today, then each is plain. Test: `test/scripts/kit-update-apply-names.test.ts`
- **kit-update-apply/AC-42** (risk) — Given two reasons at once, then the first in the order of "The messages": N8 before N1, N1 before N3, N3 before N6, N6 before N4, N4 before N7, N7 before a block; each. Test: `test/scripts/kit-update-apply-names.test.ts`
- **kit-update-apply/AC-19** — Given the real assembly, then every path in it is plain. Test: `test/scripts/kit-update-ships.test.ts`
- **kit-update-apply/AC-20** (risk) — Given a kit file that the new release drops, and a file of the app whose path differs from it only in capitals, in a folder or in the file name, then a block `taken` with both; each. Without that file the delete is an action. Test: `test/scripts/kit-plan.test.ts`
- **kit-update-apply/AC-21** — Given a plan with new schema files, then `generated` names the lock file, the route tree and the schema files, in this order. Test: `test/scripts/kit-plan.test.ts`

**The proof** (2a)

- **kit-update-apply/AC-22** (risk) — Given an app from the real assembly as `N`, with own files, own additions to the shared files, an edited seed file and an own migration, and a release `N+1` with a changed, a deleted and a renamed kit file, a changed seed file and a kit migration that is older than that of the app, then after `--apply` every file of the app outside the plan is unchanged on the branch, `check-kit.mjs` of `origin/main` is green for it as a PR, and `check-migrations.mjs` ends with 0. Test: `test/scripts/kit-update-proof.test.ts`
- **kit-update-apply/AC-23** (risk) — Given an app on `N`, and a release `N+1` with a release note, an adopted addition that the app has and a changed file in `db/init/`, and `N+2` with another kit change, then `--apply` from `N` to `N+2` gives the same tree as `N+1` and then `N+2`, and the note on the addition. No seed file is new in `N+1`. Test: `test/scripts/kit-update-proof.test.ts`
- **kit-update-apply/AC-24** (risk) — Given AC-23 with no repository behind the address of the kit, then exit 0, and every fetch goes to the starter. Test: `test/scripts/kit-update-proof.test.ts`

**The guard and the settings** (2a)

- **kit-update-apply/AC-25** (risk) — Given `pnpm kit:update template-v9.9.9` and `node scripts/kit/kit-update.mjs template-v9.9.9`, each as the whole line in the root of the checkout, then no question for the main session and the developer; each. Test: `test/starter/guard-kit-update.test.ts`
- **kit-update-apply/AC-26** (risk) — Given those two with `--apply` behind or before the tag, with words behind `--apply`, with another second argument, with `$X`, without a tag and with a tag of another form; `pnpm run`, `npm run` and `yarn` with that script; and the `node` form with `./` before the path, then each asks and none passes. Test: `test/starter/guard-kit-update.test.ts`
- **kit-update-apply/AC-27** (risk) — Given `node scripts/kit/kit-plan-apply.mjs`, with and without arguments, and both scripts under a path with other capitals, then each asks. Test: `test/starter/guard-kit-update.test.ts`
- **kit-update-apply/AC-28** (risk) — Given both forms of AC-25 in another folder than the root, with a no-break space behind them, as part of a longer line, and with `env`, `command`, `timeout 60`, `nice`, `pnpm exec` or a variable in front, then each asks. Test: `test/starter/guard-kit-update.test.ts`
- **kit-update-apply/AC-29** (risk) — Given the tester and the reviewer, then both forms of AC-25, with and without `--apply`, are refused; each. Test: `test/starter/guard-kit-update.test.ts`
- **kit-update-apply/AC-50** (risk) — Given either script by its own name in another folder below `scripts/`, with and without `--apply`, then it asks; each. Test: `test/starter/guard-kit-update.test.ts`
- **kit-update-apply/AC-30** (risk) — Given `starter/.claude/settings.json`, then `ask` has the two entries of "The sandbox and the guard", and no entry of `allow` or `excludedCommands` names `kit:update` or `kit-update`. Test: `test/scripts/kit-update-ships.test.ts`

**What ships** (2a)

- **kit-update-apply/AC-31** (risk) — Given the real assembly, then `kit-plan-read.mjs` and `kit-plan-apply.mjs` are in it with class `kit`, import only `node:` modules and kit files, and hold no name of the kit repository; the path table gives each `besluit-pr` by its own entry, and `.github/CODEOWNERS` names each. Test: `test/scripts/kit-update-ships.test.ts`
- **kit-update-apply/AC-32** — Given `starter/docs/landing-boundary.md`, then it has the section of "Also affects". Test: `test/scripts/kit-update-ships.test.ts`

**Who points here** (2b)

- **kit-update-apply/AC-33** (risk) — Given a PR that changes only the tag on the card to a newer one, and an update that leaves one kit file as it was, then `check:kit` is red with the line of "Also affects", with that tag in the command; each. Test: `test/scripts/check-kit-card.test.ts`
- **kit-update-apply/AC-34** — Given `starter/renovate.json`, then the note of the kit release is that of "Also affects", and the file equals its derivation. Test: `test/scripts/starter-renovate.test.ts`
- **kit-update-apply/AC-35** — Given `START-NIEUWE-APP.md`, `docs/nieuwe-app.md` and `docs/operations/st-09-praktijkproef.md`, then each names `pnpm kit:update`. Test: `test/docs/kit-update-route.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Work that is not committed | stays where it is and does not come along; the text says so. A later `git switch` refuses when it would lose any of it (tried) | exit 0 |
| Started on `main` | allowed: `main` does not move | exit 0 |
| Ctrl-C, a crash or a full disk | the branch is there and whole, or it is not there. Objects without a name may stay behind, and are harmless. A run that is stopped prints nothing and leaves the temporary folder. When only the launcher is stopped, its update code can still finish and make the branch | R16 or none |
| Nobody reads the output any more, or the disk behind it is full | the branch is there and whole; R16 on stderr when that can still be written | exit 1 |
| `origin/main` moved after the branch was made | as for every branch: merge it in, or delete the branch and run the command again | n/a |
| The branch exists from an earlier try | N7. The command never deletes a branch | exit 1 |
| Only GitHub has a branch of this name | not looked at: the branch is made here, and git refuses the push when that one has other commits. Look at that one first | exit 0 |
| The rules of a repository want signed commits on every branch | sign the commit by hand on that branch. The ruleset of the kit does not ask for it, and the squash on GitHub makes a new commit | n/a |
| A block | nothing is made; solve it on the own branch, commit, run it again | exit 1 |
| The new kit no longer fits code of the app | the branch is made and `check:kit` is green, and `typecheck`, `lint` or a test is red. The release notes say what the app has to change; that goes in a commit of its own in the same PR | n/a |
| The app has `git` with SHA-256 objects | the commit cannot be made in the temporary repository (tried), so R16 and nothing changed | exit 1 |

### Known limits

- **Two names on one disk.** On the branch each file keeps its own content (AC-36). Only for a delete does the plan look for a file of the app that differs in capitals. An app that has two such files already does not work on a Mac.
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
| kit-update, "Also affects": "`kit-card.mjs` and the assembler do not change" | that is about piece 1; here `gitBytes()` changes | 2a |
| [check-kit](check-kit.md), "Output", the line for a newer tag | the line above | 2b |
| [check-kit-shared](check-kit-shared.md), "Renovate in the app" | the note names the command | 2b |

**Existing tests that change**, because this spec changes the behaviour: in 2a `test/scripts/kit-update-ships.test.ts` (AC-72, AC-74, AC-75), `test/scripts/kit-update-trust.test.ts` (the text of R1), `test/scripts/kit-plan-show.test.ts` (also AC-53: a new release with a hostile name is N6 now, so its names stand in the old release and show under "Deleted") and `test/scripts/kit-plan.test.ts` (the order of `generated` and the last line), and the fixtures `test/scripts/kit-update-fixture.ts` and `test/scripts/kit-plan-fixture.ts` (the modules and those texts). In 2b `test/scripts/check-kit-fixture.ts`, `test/scripts/starter-renovate.test.ts`, and `test/docs/new-app-from-starter.test.ts`, which asked both guides to say that there is no update route. The other tests of kit-update stay as they are: that is the proof that showing the plan still writes nothing.

**Docs, 2a.** The section in `starter/docs/landing-boundary.md` becomes:

```text
## Updating the kit

`pnpm kit:update <tag>` shows what an update to a newer kit release would do, and everything that stands in its way. It writes nothing. With `--apply` behind it, the update becomes one commit on the new branch `kit-update/<tag>`, or nothing changes. Your own branch and files stay as they are.

1. `git fetch origin main`, and a new branch from it.
2. `pnpm kit:update template-v<x.y.z>`, with a tag of the starter repository.
3. Solve each block on that branch, commit, and run it again. A block that only the kit can solve says so: wait for a newer release.
4. `pnpm kit:update template-v<x.y.z> --apply`. An agent asks the owner first, every time.
5. `git switch kit-update/template-v<x.y.z>`. It changes `.claude/`, which a sandbox refuses: then the owner does it in a terminal of their own. Start a new session after it. When the switch stopped halfway, the guard can refuse every command because its reader is missing: the owner runs `git restore --staged --worktree .claude/hooks` in that terminal.
6. Run the commands under "Make again after the update", from top to bottom, and commit what they change.

The command fetches both releases from the starter repository and runs the script of the new one. It first checks that the release you have is still the same, and that the new one fits its own birth card. It cannot prove who made the new one.

When the update changes a file that the git hooks start, such as `lefthook.yml`, the guard asks at each commit and push of an agent on that branch. That is meant so, and it ends once the update is on `main` and fetched.
```

Steps 7 and 8, on the PR and on landing it, stand in [kit-update-text](kit-update-text.md), "Also affects".

`docs/how-it-works.md`: the row "Kit update" says what `--apply` does. `app-updates.md` §8: step 1 no longer refuses a dirty worktree or `main`, with the reason (OV-3); steps 4 and 5 say what the command writes and what it names. A fragment in `docs/template-changelog.d/`, kind `added`. Ticket 59: the boxes of piece 2.

**Docs, 2b.** `START-NIEUWE-APP.md` and `docs/nieuwe-app.md` (the paragraph at the start and "Een template-update binnenhalen"): a newer kit reaches the app with `pnpm kit:update <tag> --apply`, and the section "Updating the kit" of `docs/landing-boundary.md` in the app says how. `docs/operations/st-09-praktijkproef.md`, step 4: the same for an app from the starter, instead of waiting for ticket 59. `app-updates.md` §10: the message and the note name the command.

**Checks.** `pnpm ratchet`; `check:budget` with a `Factory-growth:` line. Not touched: `check:migrations`, `check:secdef`, `test:db`, `test/security/app/resources.ts`, a permission, the role gate of the kit, any `allowed-tools`, the five files that every session of an app loads.

## Out of scope

- The PR text, release notes between the tags, lessons, and the steps for the ruleset and for `db/init` on an existing database: [kit-update-text](kit-update-text.md) (piece 3).
- `--take-kit`, and removing an adopted addition (piece 4).
- Making the lock file, the route tree and the schema, and running the checks (OV-1).
- Switching to the branch, pushing it, opening the PR.
- Signing the commit.

## Test plan

**Two PRs.** 2a is the command with its guard and its proof: AC-1 to AC-32 and AC-36 to AC-51 (48). 2b lets everything point to it: AC-33 to AC-35 (3). Between the two `main` is sound: the command works and its own landing document describes it, while the other docs still say less than is true. No kit release goes out before 2b is on `main`, because the message of `check:kit` comes from the release. Ticket 59 says so too.
The guard is in 2a and not later: from the first commit that can write, it asks.

**Permanent.** The criteria above, offline, on the harness of `test/scripts/kit-update-fixture.ts`. Before the tests the developer puts `kit-plan-read.mjs` and `kit-plan-apply.mjs` there as stubs with the signatures above, and exit code 2. AC-5, AC-29, the last part of AC-16, and the cases with `pnpm` of AC-26 and AC-28 can pass before the build: they guard what must not happen. Only in the kit, with `inTemplate`: AC-19, AC-22, AC-30 to AC-32, AC-34 and AC-35.

Commands: `pnpm exec vitest run test/scripts/kit-plan*.test.ts test/scripts/kit-update*.test.ts test/scripts/check-kit*.test.ts test/scripts/starter-renovate.test.ts test/starter/guard*.test.ts test/docs/kit-update-route.test.ts`, then `pnpm typecheck`, `pnpm lint` and `pnpm ratchet`.

**Once, by hand, before 2a is ready.** Two releases of the assembly of the branch in a local starter behind `insteadOf`, the second with the five changes of the ticket; an app from the first with own files and a newer own migration. Run `--apply`, switch, run the named commands, then `typecheck`, `lint`, `test:unit` and `check:migrations`. The PR names the results. A prototype of the plan and the commit, before steps 5 and 6 had this form, gave: 7 paths changed and none outside the plan, `check:kit` 0, and those four checks green before and after.

**What it does not prove:** a fetch of two real releases from GitHub, a run in the sandbox of an app, the schema files on a real database, and a disk of a Mac or of Windows. Also not a linked worktree in that sandbox: its git directory lies in the main checkout, outside the folder of the session, so the sandbox may refuse to write there. The first three belong to the real update of ticket 62.

## Open questions

Decided by the owner on 27 December 2026: an agent in an app asks for every update that is carried out; showing the plan may stay free.

The owner has not decided the three below, and can still change each one. The PR names them. OV-1 was chosen by the main session on the recommendation of the architect; OV-2 and OV-3 follow that recommendation; the owner was told of OV-2 on 27 December 2026.

- **OV-1 ✅ decided by the main session** — After `--apply` two or three commands remain: install the packages, build the route tree and, for a new migration, make the schema. The command does not run them, it names them in the right order. They need the network, docker or code of the app, and when one fails a good update would be undone or left half done. It costs an agent a few commands per update. Running them inside the command later needs a new launcher: the contract passes only `PATH`, `TMPDIR` and the git directory, so no home folder, no proxy and no worktree.
- **OV-2 ✅ by recommendation** — In a session with a sandbox the owner types one line in a terminal of their own: `git switch kit-update/<tag>`. The branch replaces the rules and the guard of the agent itself, and the other way is a right for the agent to write those outside its sandbox.
- **OV-3 ✅ by recommendation** — The plan (`app-updates.md` §8) said: refuse when there is work that is not committed, and on `main`. Both go. They protected files in the worktree, and this command does not touch it.
