---
status: approved
namespace: kit-update
---

# `pnpm kit:update <tag>` shows the whole update

Piece 1 of ticket 59 of the plan `framework-refactor` (`docs/plans/backlog/app-updates.md` §3 and §8). Ultra: the command runs code that it fetches, and what it computes is written into an app in piece 2. The tester writes the tests of the ACs marked **risk** first, the skill `security-review` runs next to the reviewer, and the owner lands the PR.
No ADR: that an update runs the code of the new tag is decided (D26, D27, §8), and no provider, auth model, money or integration changes. Piece 2, the update itself, has a spec of its own: [kit-update-apply](kit-update-apply.md). Pieces 3 and 4 follow.

## Goal

In an app made from the starter, `pnpm kit:update <tag>` prints everything that an update to a newer kit release would do and every reason why it cannot, all at once, and writes nothing in the app.

So the owner knows beforehand whether an update fits. Piece 2 carries out exactly this plan, so there is one computation and not two.

Words: **kit**, **starter**, **birth card** (`.kit/owned.json`) and **birth hash** as in [app-knows-its-kit](app-knows-its-kit.md); **shared file**, **tied script**, **tied package** and **own config** as in [check-kit-shared](check-kit-shared.md). **Old release**: the one that the card on `origin/main` names. **New release**: the one asked for. **Launcher**: `scripts/kit/kit-update.mjs` in the app. **Update code**: what the launcher starts from the new release.

## Roles and who sees what

| Who | Notices |
|---|---|
| Owner or main session of an app | the plan and all blocks of an update, before anything is written |
| Agent in an app | the guard lets the plan be shown and asks for every other form |
| Owner of an app | still lands the update itself, which is piece 2 |
| The kit, the starter, an app made with `pnpm app:init` | no such script in `package.json` |

## Data changes (with grants)

n/a — no database. Migrations are only compared as files.

## Routes and error codes

n/a — a command without a route or permission. The messages are under "Reuse and UX".

## Integration

n/a — GitHub is no partner of the app here, but the place where the starter stands. The one network call is under "The launcher", step 4.

## Copy the shape of

- `scripts/kit/check-kit.mjs` — the order of trust: read the card, fetch into an empty repository, judge, only then start code of the release
- `scripts/kit/kit-compare.mjs` — the entry that a release brings: arguments, exit codes, one write of the whole text
- `scripts/kit/kit-merged.mjs` — the rules of the shared files, as pure functions that give lines
- `starter/scripts/kit/schema-from-ci.mjs` — a command of an app that ends every refusal with "Nothing was written."
- `test/scripts/check-kit-fixture.ts` — a starter with releases and an app on disk, behind their GitHub URL

## Reuse and UX

- Existing components: `treeEntries`, `blobs`, `fileValue`, `gitBytes`, `shown`, `oneLine` and `STARTER` of `kit-card.mjs`, `expectedCard` of `kit-compare.mjs`, `mergedLines` of `kit-merged.mjs`. No new package.
- States, focus order and keyboard: n/a, no screen.

### The modules

| Module in `scripts/kit/` | Runs from | Does |
|---|---|---|
| `kit-update.mjs` | the app | the launcher: finds, fetches and judges both releases, starts the update code |
| `kit-release.mjs` | the app | what the launcher and `check-kit.mjs` share: fetch and judge a release |
| `kit-plan-show.mjs` | the new release | the entry that shows the plan |
| `kit-plan-read.mjs` | the new release | what both entries share: the arguments, the three trees, N1 to N5, the plan and its text |
| `kit-plan-apply.mjs` | the new release | the entry that puts the update on a new branch: [kit-update-apply](kit-update-apply.md) |
| `kit-plan.mjs` | the new release | `planUpdate()`, pure: actions and blocks as data |
| `kit-plan-shared.mjs` | the new release | `mergeShared()`, pure: the three-way merge of a shared file |

They import only `node:` modules and each other, `kit-card.mjs`, `kit-compare.mjs` and `kit-merged.mjs`.

**Moved, not copied.** `check-kit.mjs` now holds the fetch and the judgment of a release for itself, and it runs as soon as it is imported. These parts go to `kit-release.mjs`; the check keeps its messages, its environment for the fetch and its order. It gets the two rules for a new release that it did not have, a full commit and ordinary paths, because it writes `scripts/kit/` of that release to disk too:

```text
programPath(PATH, root)                              the ordinary absolute folders outside root, or null when none is left
tagIsOlder(tag, than)                                boolean, compared as numbers
cardIn(text)                                         the card with every field in its form, or null
fetchReleases(gitDir, { repository, tags, env })     one fetch of main and the tags; throws Unreachable
releaseAt(gitDir, tag)                               { commit, files }, 'absent' or 'stray'
releaseProblem(gitDir, release, { starter, tag, known })   null, 'moved' or 'unfit'; `known` is a card or null
writeScripts(gitDir, release, folder)                scripts/kit/ of the release on disk
gitAnswer(args), isRepository(value)                 two helpers that the check and the update code also use
```

`programPath` follows the rule of `programEnv` in `starter/scripts/kit/pr-merge.mjs`, which ships by itself and keeps its own, and also leaves out every folder in the checkout that the script stands in, compared by real path.

`kit-compare.mjs` gets one export, taken out of its `compare()`, which goes on using it: `differencesOf({ release, found, read, mainCard })`, a map from path to its lines, for the card, the kit files, the shared files and own files. `release` brings its own files and texts, `found` and `read` are those of the result. So the plan asks the check itself, instead of knowing its rules. `readRelease()` gets an export too.

`kit-merged.mjs` keeps every rule of the shared files. For the merge it exports what it has, `SECTIONS`, `tiedScripts`, `keyedLines`, `entryIn`, `counting`, `idIn`, `requiredChecks` and `contextOf`, and two new functions on its own constants: `isFreeKey(key)`, and `higherVersion(one, other)`, which is null when the two cannot be compared.

### The launcher

It holds only what must happen before code of the new release may run. All the rest is update code, so that a mistake there does not stay in the apps. The first step that refuses ends the run.

1. Exactly one argument, of the form `template-v<x.y.z>` (`TAG` of `kit-card.mjs`).
2. Put `programPath()` for its own repository in its own environment as `PATH`, because `pnpm` puts `node_modules/.bin` first and `gitBytes()` hands its environment on. Then find the git directory, `HEAD` and `refs/remotes/origin/main` of the repository that the script stands in. It does not fetch `origin`.
3. Read the birth card from `origin/main`, never from `HEAD` or the worktree. It names a release and not a trial, its `starter` is `STARTER`, and the asked tag is newer than its tag.
4. Fetch `main` of the starter and both tags, in one fetch, into a new empty repository in a temporary folder outside the checkout; a `TMPDIR` inside it is R14. The address is `https://github.com/<STARTER>.git`, from the constant in the kit file; not from `origin`, the card, an argument or an environment variable.
5. Judge both releases, before a byte of either runs ("What this proves, and what not").
6. Write `scripts/kit/` of the new release to the temporary folder and start its `kit-plan-show.mjs`. The temporary folder goes at the end, also after a refusal. A run that is stopped (Ctrl-C) leaves it behind.

Anything unexpected, in any step, is R14, as `outcome()` in `check-kit.mjs` does it: no `PATH` left, no `git`, no temporary folder. R2 is only for an answer of git itself.

The fetch gets a fixed list of variables: `PATH`, `HOME`, `XDG_CONFIG_HOME`, `TMPDIR`; `http_proxy`, `https_proxy`, `all_proxy` and `no_proxy` in both cases; `GIT_SSL_CAINFO`, `GIT_SSL_CAPATH`, `SSL_CERT_FILE` and `SSL_CERT_DIR`. With it `GIT_TERMINAL_PROMPT=0`, and no hooks, credential helpers or prompt, as `NETWORK_CONFIG` does now. So no token from the environment and no `GIT_CONFIG_*`. What the user set for `https://github.com/` in the own `.gitconfig` or `.netrc` still counts, as for every `git fetch`. Tried in a cloud session that sets both: git listed the tags of the public starter without them.
It stops after 120 seconds.

**Tests without a switch in the code.** git still reads the `.gitconfig` of the user, for a proxy or a certificate. There the fixture says that `https://github.com/` is a folder on disk (`insteadOf`), as it does for `check:kit`. No option, variable or constant exists for tests.

### The contract between releases

An old launcher starts newer update code, for years. This never changes:

```text
node <temporary>/scripts/kit/kit-plan-show.mjs --app <git directory> --main <commit> --head <commit> --releases <git directory> --from <commit> --to <commit>
```

- **On disk:** the whole of `scripts/kit/` of the new release, and nothing else of it. `--releases` is a bare repository with both releases as commits. `--app` is the git directory of the app, to read.
- **Environment:** `PATH` as in step 2 and `TMPDIR` as a real path, each only when there is one. Nothing else: no `HOME`, no token, no `NODE_OPTIONS`. The working directory is the temporary folder.
- **Answer:** stdout starts with `kit:update: `; exit code 0 means that the update fits, 1 that it does not. Anything else is no plan: another code, a signal, no such first words. An uncaught error in Node also ends with 1, so the first words count. stderr is dropped.
- **What step 5 reads of a newer release** is the same as in [check-kit](check-kit.md), "Order of trust": the place of the card, its fields `starter`, `tag`, `commit` and `releaseHash`, and how that hash is computed.
- **Node:** the update code runs on the Node that the app has, which can be a major behind. The checklist for a major of Node (`.github/pull_request_template.md`) gets the line: the tests of `kit-plan-show.mjs` also ran once on the Node of the last release. No check enforces it; forgotten, the app sees R13 and nothing is written.
- **Of the starter:** the branch `main`, tags of the form `template-v<x.y.z>`, and releases that hold only plain files.

Newer update code may read more from the two repositories, but may ask nothing more of the launcher. When it needs more, or when the starter gets another name, a release in between brings a launcher that can do both, and the apps go through that one.
The release notes of each later release then name that one, and R11 and R13 point there. An app that jumps over it gets one of these two and nothing was written. The entry that writes stands beside this one: [kit-update-apply](kit-update-apply.md), "The contract between releases".

### What this proves, and what not

| Release | Judged | Proves | Does not prove |
|---|---|---|---|
| old | in the history of `main` of the starter; its files give the release hash of the card on `origin/main`, and its card has the same `starter`, `kit`, `tag` and `commit` | every file but the card is the one this app got: a tag that moved to other files is seen | the lists on its card. The plan does not use them: classes come from `.kit/classes.json`, which the hash covers, and birth hashes from `origin/main` |
| new | in the history of `main` of the starter; its files give the hash in its own card; that card names this tag, this starter and a full commit of the kit; it holds only plain files, on ordinary paths: no empty, `.`, `..` or `.git` part in any capitals, not absolute, no backslash or control character | its files belong with the hash on its card: no stray tag, no file changed by hand without the card. The update code then judges the whole card and the classes (N3) | that its tag never moved: this app has not seen it before. That the owner made it: whoever can write to the starter can make a release that fits. That the kit commit on its card is the source |

- The app never asks the kit, so it cannot compare the kit commit. The starter does, when a release lands there ([check-kit-starter](check-kit-starter.md)).
- "Only from the starter" is as strong as `https`, GitHub and the settings of the machine. The `.gitconfig` of the user may send the address elsewhere, as for every `git` command.
- The update code runs with the rights of whoever starts the command. The short environment keeps a token from being passed on by accident; it is no wall. The trust is in the starter, as with every update of a package.
- After the update `check:kit` on GitHub fetches the release again and compares every file.

### The plan

`planUpdate({ old, next, app, mainCard })`. `old`, `next` and `app` each give the entries of a commit (mode and object id by path), the text of a file and its value as on the card. `app` is `HEAD`: a block is solved in a commit on the branch, and then the command runs again. `mainCard` is the text of the card on `origin/main`. The types are in `kit-plan.mjs`.

```text
{ from, to,
  actions:   [{ path, why, do: 'write', mode, oid } | { path, why, do: 'text', text } | { path, why, do: 'delete' }],
  blocks:    [{ path, why, line }],
  notes:     [{ path, line }],
  seeds:     [path],
  generated: [{ files: [path], command }] }
```

`oid` is a file of the new release. Every list is in the order of `.sort()` on the path (`generated` in the order in which the files have to be made: [kit-update-apply](kit-update-apply.md), "What is made again"), but `actions` has all deletes first and then the writes: a folder can become a file, and a name can change only its capitals. A plan with a block still has all its actions, and piece 2 carries out none of them.

A file has the class that `.kit/classes.json` of each release gives it; `src/core/api/db/schema.ts` counts as kit, as on the card. **As given** means that nothing of the app is in it: a kit or shared file equal to that of the old release; a seed file that is equal to that of the old release, has its birth hash on `mainCard`, or is gone; a generated file always. Equal is the same content and the same executable bit.

The first row that matches counts. "Any" under Old is a file that the old release has:

| # | Old | New | In the app | Result |
|---|---|---|---|---|
| 1 | a file in `db/migrations/` | other, or gone | any | block `migration` |
| 2 | seed | seed, or gone | any | stays, or stays away; in `seeds` when the two releases differ |
| 3 | any | any | equal to the new release, also when neither has it | nothing to do |
| 4 | shared | shared | any | "The shared files" |
| 5 | generated | generated | any | never written; named with its command |
| 6 | generated | seed | there | stays |
| 7 | kit, shared or generated | gone | as given | deleted (`dropped`) |
| 8 | kit | kit | as given | written (`replaced`) |
| 9 | kit | seed | as given | the new version, once (`now yours`) |
| 10 | seed | kit | as given | written (`taken over`) |
| 11 | kit, seed or shared | generated | as given | not written; its command makes it |
| 12 | any | another class | as given | written (`replaced`) |
| 13 | kit | any, or gone | not as given | block `edited` |
| 14 | seed | kit | not as given | block `taken over` |
| 15 | any | another class, or gone | not as given | block `other class` |
| 16 | not there | generated | path is free | not written; its command makes it |
| 17 | not there | kit, seed or shared | path is free | written (`added`) |
| 18 | not there | any | path is taken | block `taken` |

- **Renamed** is deleted and added. Nothing looks for renames.
- **No write without a free path.** Rows 10, 11 and 12 also meet a file that the app no longer has. Then the path has to be free, as for a new file; otherwise block `taken`.
- **A path is taken** when, in the tree of the app without what this plan deletes: another entry stands there; an entry stands there that differs only in capitals, also in the name of a folder; the kit needs a folder where the app has a file, symlink or submodule; or the kit needs a file where the app has a folder. Compared after `normalize('NFC')` and `toLowerCase()`, because two such files are one on a Mac.
- **A seed file equal to the old release** counts as given too, although §8 names only the birth hash: an app that took over a later version of the kit by hand has nothing of its own in it.
- **The card** is always an action: `expectedCard(<card of the new release>, mainCard)`.
- **The last step asks the check.** `differencesOf()` of the new release judges the tree that the actions would give. Each line on a path without a block becomes a block `check:kit`; a shared file that was merged gets its lines beside a block `both`. This gives the own config that the new release refuses, an own file in a folder of the kit, and every rule of the shared files. So a plan without blocks is what `check:kit` of the new release accepts, because it is the same code; what the check refuses in the release itself is N3.

**Tried** with a throwaway script and the real rules: an app on release 0.5.0, with today's assembly as the new release. 100 files replaced, 56 added, 29 taken over, 3 deleted, 53 seed files named, no block, and `kit-compare.mjs` green on the result; also with own packages, a raised kit package, an own entry with a comment, an own ignored advisory and an own required check.

### The shared files

`mergeShared(file, { old, next, app })` gives the text, its notes and its blocks. It leaves `package.json` byte for byte as the app has it when the merge changes no value, and the other three when both releases have the same text there. So a kit that changed only a comment does give a new text in `pnpm-workspace.yaml` and `osv-scanner.toml`. A shared file that is gone, no plain file, no JSON object or not in its plain form is not merged; the last step above then names it.

**`package.json`**, per key; the first row that fits counts. "Takes the change of one side" means: the app has the old value, then the new one; the kit has not changed it, then that of the app; both have the same, then that.

| What | Rule |
|---|---|
| A closed key, a script that the new release ties | the app has the old value, then the new one. Otherwise that of the app stays, and the last step blocks it |
| A free key, a script that is not tied | takes the change of one side; both changed it to something else: block `both`. A script that both added with another command counts as both changed. At a block that of the app stays |
| A package of the new release that the app has in both sections | the version in `dependencies` counts, as for pnpm; the other one goes and is named. Then the first row below that fits |
| A tied package | always the version of the kit, also when the app raised it or took it out; a version that the app chose itself is named |
| A package that the app took out | stays out, and the last step blocks it |
| A package of the kit | takes the change of one side; both changed: the higher version, named with the other. It stands in the section of the kit and leaves the other one, also when it was the app's own until now; a move to `devDependencies` is named |
| A package that the new release no longer has | goes and is named with its version, also when the app had raised it (OV-2) |
| An own package or script | stays, in any form |

**Comparing versions.** Only `x.y.z` with `x.y.z`, and `~x.y.z` with `~x.y.z`, as three numbers: `higherVersion()`. Everything else is not compared: `^`, `>=`, `*`, `1.2`, a tag, a pre-release, build data after `+`, `npm:`, `file:`, `link:`, `workspace:`, `catalog:`, a URL, or `~` on one side only.
Then the version of the app stays, and the last step blocks it with the line of `check:kit` (tried for `^`, `link:`, `npm:` and a pre-release). So an app with `date-fns: ^4.1.0` blocks when the kit starts to bring that package; the line says which plain version to write. No package is added for this.

The result has the plain form: the keys and scripts of the kit in its order, then those of the app; both sections of packages sorted.

**`pnpm-workspace.yaml`, `osv-scanner.toml` and `ruleset.json`.** First `mergedLines()` judges the file of the app against the *old* release. Each line is a block, and the file is not merged: a line of the kit was edited, and a merge would quietly put it back. Otherwise the result is the text of the new release with the own entries of the app:

- in `pnpm-workspace.yaml` after the last entry of the kit in the same list; a list that the new release does not have comes at the end, always under its own header, also when the header was the kit's and the kit dropped the list;
- in `osv-scanner.toml` the own blocks after those of the kit;
- in `ruleset.json` the own checks after the last one of the kit, one line each in the same layout. Not with `JSON.stringify`: Prettier refuses that form, and `format:check` is required (tried).

An own entry that the kit now has goes and is named: the same `<package>@<versions>` in a list, the same package in `allowBuilds`, the same id of an advisory, the same name of a check. When its lines are not literally those of the kit, the note shows both, a comment behind the entry included.
An **own comment** is a comment line that the old release does not have in that file, so a comment of the kit is never taken for one. Directly above an own entry that stays, it stays with it. Every other one gets a note, also above an entry that goes.

### What has to be made again

The plan never writes a generated file, except `src/core/api/db/schema.ts`. It names:

| Files | Command | When |
|---|---|---|
| `pnpm-lock.yaml` | `pnpm install` | always |
| `src/web/routeTree.gen.ts` | `pnpm exec vite build` | always |
| `db/schema.snapshot.sql`, `src/api/db/schema.ts` | `pnpm db:generate`; without docker: commit, push, open the PR, and run `pnpm schema:from-ci` after a red `check:snapshot` | an action in `db/migrations/`, `db/init/`, `scripts/db/`, or on `scripts/db-introspect.mjs`; or one of the two is new or becomes generated |

A generated file of the new release without a row here ends the run as "could not finish"; AC-47 keeps that from shipping.

**Adopted additions.** For each entry of `.kit/adopted-extensions.json` that the new release has and the old one has not, when the app has `docs/app-skills/<name>.md`, a note names it. Whether the text is the same is for piece 4.

**Extensions without a reader** (spec [design-skill](design-skill.md)). For each skill (`.claude/skills/<name>/SKILL.md`) and agent (`.claude/agents/<name>.md`) that the old release has and the new one has not, when the app has `docs/app-skills/<name>.md`, a note says that nothing reads the file any more. A name that is a skill in one release and an agent in the other still has a reader. Nothing is blocked or written.

### The messages

A refusal of the launcher goes to stderr as `✗ kit:update: <text> Nothing was written.` with exit code 1.

| Id | When | `<text>` |
|---|---|---|
| R1 | no tag of the right form in front, or something else than `--apply` behind it | `give one kit release: pnpm kit:update template-v<x.y.z>. With --apply behind it, the update is put on a new branch.` |
| R2 | no `HEAD` or `origin/main` | `this is not a checkout of an app with a commit and origin/main. Run git fetch origin main, then this again. Still the same: is the folder yours? git refuses one of another user.` |
| R3 | no card there, or not in its form | `origin/main has no birth card that can be read (.kit/owned.json). See docs/landing-boundary.md, "When check:kit is broken on main".` |
| R4 | a trial | `this app was made from a trial: its birth card names no release. Start again from a release.` |
| R5 | another starter | `the birth card on origin/main names <starter>, and releases come only from <STARTER>.` |
| R6 | the same or an older tag | `<tag> is not newer than <old tag>, the release of this app. An app never goes to an older release.` |
| R7 | the fetch fails | `<STARTER> cannot be fetched from github.com. Check the connection, and whether your .gitconfig sends github.com elsewhere, and run this again.` |
| R8 | either tag is not there | `<STARTER> has no release <tag>.` |
| R9 | either is not in the history of `main` | `<tag> is not in the history of main of <STARTER>. Nothing of it was run.` |
| R10 | the old release is another one | `kit release <old tag> is no longer the one this app has: its content changed in <STARTER>. Nothing of it was run. The owner looks at that tag.` |
| R11 | the new release does not fit | `kit release <tag> does not fit its own birth card. Do not use it. Look in .kit/release-notes.md of <STARTER> whether another release has to come first; otherwise report it as a kit lesson.` |
| R12 | no `kit-plan-show.mjs` in it | `kit release <tag> does not hold the update code. Take a newer release.` |
| R13 | no answer as in the contract | `the update code of <tag> could not finish, so there is no plan. Run it again. Still the same: look in .kit/release-notes.md of <STARTER> whether another release has to come first; otherwise report it as a kit lesson.` |
| R14 | anything else | `the command could not finish: is git there, and can a temporary folder be made outside this checkout? Run it again. Still the same: report it as a kit lesson.` |

The update code stops, with exit 1 and on stdout, before it makes a plan. With N1 and N2 `HEAD` is not what landing would give, so the plan could be wrong; N3 is what `check:kit` refuses before it compares. Both commits are looked up first: one that is not there is no answer (exit 2, AC-55), and not N3:

| Id | When | Text |
|---|---|---|
| N1 | `origin/main` is not in the history of `HEAD` | `kit:update: this branch misses commits of origin/main. Start a new branch from it. Nothing was written.` |
| N5 | the same, in a shallow clone | `kit:update: this checkout holds only a part of the history. Run git fetch --unshallow origin, then this again. Nothing was written.` |
| N2 | the card on `HEAD` is not that of `origin/main`, in mode or in content | `kit:update: the birth card on this branch is not the one on origin/main. Start a new branch from origin/main. Nothing was written.` |
| N3 | `readRelease()` of the new release fails, but for a program that cannot start or that a signal stops, which is no answer (exit 2), or says that the card does not fit | `kit:update: kit release <new tag> is not whole or does not fit its own birth card. Do not use it; report it as a kit lesson. Nothing was written.` |
| N4 | a shared file on `HEAD` has bytes that are not UTF-8 | `kit:update: <path> is not in UTF-8, so it cannot be merged. Save it as UTF-8, commit, and run this again. Nothing was written.` |

The line of a block. There is no `--take-kit` yet, so each says what can be done now:

| `why` | `line` |
|---|---|
| `edited` | `<path>: a file of the kit, and not as <old tag> has it. Put it back, and your own change in a file of your own. Does the kit lack something: report it as a kit lesson and wait for a release that has it.` |
| `migration` | `<path>: <new tag> changes or drops a migration that may have run in this app. Wait for a newer kit release and report it as a kit lesson.` |
| `taken` | `<path>: the kit adds this file, and this app has <path of the app> there. Rename yours first.` |
| `taken over` | `<path>: was yours and becomes the kit's, and you changed it. Move your change to a file of your own and put this one back as <old tag> has it.` |
| `other class` | `<path>: goes from <class> to <class> in this update, and yours is not as <old tag> has it. Report it as a kit lesson and wait for a newer release.` The second <class> is `gone` when the new release drops it; class merged is called `shared`. <path of the app> is a file, symlink or submodule; for a folder it is the first one in it |
| `both` | `package.json: you and the kit both changed <key or script <name>>. Put back what <old tag> has there, or take it out when that has nothing. Make your change again after the update.` |
| `check:kit` | the line of `check:kit`, unchanged |

The notes:

| When | `line` |
|---|---|
| The higher version | `package.json: <package> becomes <version>, the higher one. You had <version>, the kit has <version>.` |
| A tied package | `package.json: <package> becomes <version> of the kit. You had <version>.` |
| A package in both sections | `package.json: <package> <version> in devDependencies goes: it stood in both sections.` |
| A dropped package | `package.json: <package> <version> goes: the kit no longer has it. Add it again when your own code uses it.` |
| A package that goes from `dependencies` to `devDependencies` | `package.json: <package> moves to devDependencies, as the kit has it. The production image does not install it.` |
| A script of the kit that goes, tied or not | `package.json: the script <name> goes: the kit no longer has it.` |
| An entry that is now the kit's | `<file>: your own <entry> goes: the kit has it now.` When the lines differ, with after it ` You had <own lines>, the kit has <lines of the kit>.`, joined with `, ` |
| A comment that does not come along | `<file>: your comment does not come along: <line>` |
| An adopted addition | `docs/app-skills/<name>.md: the kit took over an addition to <name>. Look whether yours can go.` |
| An extension without a reader | `docs/app-skills/<name>.md: the kit no longer has <name>, so nothing reads this file any more. "When updating" says what took its place; move what still counts to it.` |

What is printed, sections without lines left out, with one newline at the end:

```text
kit:update: <old tag> to <new tag> fits this app. Nothing was written.
Compared: commit <sha> of this app, with origin/main at <sha> as last fetched. Changes that are not committed do not count.

Replaced (<n>):
- <path>
Added (<n>):
Deleted (<n>):
Was yours, becomes the kit's (<n>):
Becomes yours (<n>):
Shared files that change (<n>):
To know (<n>):
- <line of a note>
Yours, and changed in the kit; they stay as they are (<n>):
Make again after the update:
- <path>, <path>: <command>

This only shows the update. To put it on a new branch: pnpm kit:update <new tag> --apply. The checks of the app run after it.
```

With blocks the first line is `kit:update: <old tag> to <new tag> does not fit this app yet (blocks: <n>). Nothing was written.`, `Blocks (<n>):` is the first section, and the last line is, in place of the one above, `What to do: solve the blocks on this branch, commit, and run this again.` The card is not listed: it changes at every update. `<sha>` is the first seven characters.

A path, key, name, version or line that comes from a file goes through `shown()`; a whole line of `differencesOf()` is safe already. A message that is printed for an error goes through `oneLine()`. No text of git or Node is printed.

### The sandbox and the guard

The guard lets the plan be shown without a question, in two exact forms, and asks for everything else; the settings ask before `--apply`. [kit-update-apply](kit-update-apply.md), "The sandbox and the guard", says how. The command needs only what the sandbox of an app already allows: `github.com` and a temporary folder (read in the settings, not tried in that sandbox).

## Acceptance criteria

"The check is green" means: the actions are carried out on a real tree, and `kit-compare.mjs` of the new release, started as `check:kit` starts it, ends with 0. "Each" means one named test per case. The tests do not ship. Those that need the real assembly start with `if (!inTemplate(ROOT)) return;` (starter-release/AC-25).

**Which files** (`planUpdate()`, on trees in memory)

- **kit-update/AC-1** (risk) — Given a kit file that the kit changed and the app did not, then it is written with the mode and object id of the new release. Test: `test/scripts/kit-plan.test.ts`
- **kit-update/AC-2** (risk) — Given a kit file that the app edited and the kit did not change, then a block `edited` and no action on it. Test: `test/scripts/kit-plan.test.ts`
- **kit-update/AC-3** (risk) — Given a kit file that the app edited, and that the kit changed, or dropped, then each is a block `edited`. Test: `test/scripts/kit-plan.test.ts`
- **kit-update/AC-4** (risk) — Given a kit file that the app removed, then a block `edited` when the new release still has it, and nothing when that has dropped it too. Test: `test/scripts/kit-plan.test.ts`
- **kit-update/AC-5** (risk) — Given an unchanged kit file that the new release drops, then it is deleted; each for one in `src/core/` and for `.github/workflows/old.yml` (example). Test: `test/scripts/kit-plan.test.ts`
- **kit-update/AC-6** (risk) — Given a kit file that the new release has under another name, then the old one is deleted and the new one added. Test: `test/scripts/kit-plan.test.ts`
- **kit-update/AC-7** (risk) — Given a kit file of which only the executable bit differs, then it is written with the new mode when the kit changed the bit, and a block `edited` when the app did. Test: `test/scripts/kit-plan.test.ts`
- **kit-update/AC-8** (risk) — Given a file of the app that is already as the new release has it, then no action and no block; each for a changed kit file, a new file and a seed file that becomes kit. Test: `test/scripts/kit-plan.test.ts`
- **kit-update/AC-9** (risk) — Given a seed file that the kit changed, deleted or renamed, and that the app left alone, edited or removed, then for each of the nine no action or block on the old path, and `seeds` names it. A seed file that the kit left alone is not named. Test: `test/scripts/kit-plan.test.ts`
- **kit-update/AC-10** (risk) — Given a new kit file, seed file or shared file on a free path, then each is added. Test: `test/scripts/kit-plan.test.ts`
- **kit-update/AC-11** (risk) — Given a new file on a path where the app has other content, then a block `taken`. Test: `test/scripts/kit-plan.test.ts`
- **kit-update/AC-12** (risk) — Given a new file `src/web/lib/Date.ts` (example), then a block `taken` that names the entry of the app; each for `src/web/lib/date.ts` (example), `src/web/Lib/other.ts` (example) as the only entry there, a file, a symlink and a submodule `src/web/lib`, a folder `src/web/lib/Date.ts/`, and a symlink on the path itself. Test: `test/scripts/kit-plan.test.ts`
- **kit-update/AC-13** (risk) — Given a kit file `rails/a` (example) that becomes `rails/a/b.mjs` (example), unchanged in the app, then deleted and added, without a block. Test: `test/scripts/kit-plan.test.ts`
- **kit-update/AC-14** (risk) — Given a kit migration that the new release changed, deleted or renamed, then a block `migration` on the old path; each with the migration unchanged, edited, and already as the new release has it. Test: `test/scripts/kit-plan.test.ts`
- **kit-update/AC-15** (risk) — Given a new kit migration that is older than one of the app, then it is added, without a block. Test: `test/scripts/kit-plan.test.ts`
- **kit-update/AC-16** (risk) — Given a seed file that becomes kit, then it is taken over; each when it has its birth hash of an earlier release, when it equals the old release with another birth hash, and when the app removed it. Test: `test/scripts/kit-plan.test.ts`
- **kit-update/AC-17** (risk) — Given a seed file that becomes kit and that the app edited, then a block `taken over`; also when only the executable bit differs. Test: `test/scripts/kit-plan.test.ts`
- **kit-update/AC-18** (risk) — Given an unchanged kit file that becomes seed, then the new version is written, and the text of the card has its hash of the new release as birth hash. Test: `test/scripts/kit-plan.test.ts`
- **kit-update/AC-19** (risk) — Given a kit file that becomes seed and that the app edited, then a block `edited`. Test: `test/scripts/kit-plan.test.ts`
- **kit-update/AC-20** (risk) — Given a file that goes from kit to shared, from shared to kit, from seed to shared or from shared to seed, then each is written when it is as given. Test: `test/scripts/kit-plan.test.ts`
- **kit-update/AC-21** (risk) — Given the four of AC-20 and a shared file that the new release drops, each with an own change, then each is a block: `edited` from kit, `other class` from the rest. Test: `test/scripts/kit-plan.test.ts`
- **kit-update/AC-22** (risk) — Given a generated file that differs in all three trees, then no action when it stays generated or becomes seed, written when it becomes kit, deleted when the new release drops it; each. Test: `test/scripts/kit-plan.test.ts`
- **kit-update/AC-23** (risk) — Given `src/core/api/db/schema.ts`, then it is replaced when unchanged and a block `edited` when the app edited it. Test: `test/scripts/kit-plan.test.ts`
- **kit-update/AC-24** (risk) — Given an own file that `check:kit` of the new release refuses, then a block with exactly its line; each for an own `eslint.config.js` in a folder, an own file in `src/core/`, and a seed file `src/web/tsconfig.json` (example) that the new release no longer has. Test: `test/scripts/kit-plan.test.ts`
- **kit-update/AC-25** (risk) — Given an app with one case of every `why`, then the plan has every block, each once and in order, and still every action on the other files. Test: `test/scripts/kit-plan.test.ts`
- **kit-update/AC-26** — Given trees that give an action, a block and a note, twice and deeply frozen, then two equal plans that each hold all three. Test: `test/scripts/kit-plan.test.ts`
- **kit-update/AC-27** — Given an adopted addition that only the new release has, then a note when the app has that extension file, and none when it has not or when the old release had the entry too. Test: `test/scripts/kit-plan.test.ts`
- **kit-update/AC-28** — Given an update without a change in the inputs of the schema, then `generated` names the lockfile and the route tree; given one changed file at each place in the table, then also the two schema files; each place. Test: `test/scripts/kit-plan.test.ts`
- **kit-update/AC-76** (risk) — Given a seed file `src/web/lib/Date.ts` (example) that the app no longer has and that becomes kit, and one that becomes shared, then a block `taken` with the entry of the app and no action on it; each with `src/web/lib/date.ts` (example), with a file `src/web/lib` and with a symlink `src/web/lib`; for shared with `.github/ruleset.json` (example) and the same three. Test: `test/scripts/kit-plan.test.ts`
- **kit-update/AC-77** (risk) — Given `src/web/routeTree.gen.ts` as a kit, a seed and a shared file that becomes generated, then no action, and `generated` names it with its command; each. The same for `src/api/db/schema.ts` that is new or was a seed file, in an update without a change in the inputs of the schema. With an own change it is a block: `edited` from kit, `other class` from the other two. Test: `test/scripts/kit-plan.test.ts`
- **kit-update/AC-78** (risk) — Given a kit file `rails/a/b.mjs` (example) that becomes `rails/a` (example), and one that changes only a capital in its name, both unchanged in the app, then no block, and in `actions` every delete stands before every write. Test: `test/scripts/kit-plan.test.ts`

**The shared files** (`mergeShared()` with the last step of `planUpdate()`)

- **kit-update/AC-29** (risk) — Given each shared file with own additions and an old and a new release that are equal there, then no action, also when the keys of `package.json` stand in another order. Test: `test/scripts/kit-plan-shared.test.ts`
- **kit-update/AC-30** (risk) — Given a closed key and a tied script that the kit changed, added or dropped and the app left alone, then each has the value of the new release. Test: `test/scripts/kit-plan-shared.test.ts`
- **kit-update/AC-31** (risk) — Given a closed key or a tied script that the app changed, then a block with the line of `check:kit`; each also when the kit changed it, and for an own change to a script that only the new release ties. Test: `test/scripts/kit-plan-shared.test.ts`
- **kit-update/AC-32** (risk) — Given a free key and an untied script, then the change of the only side that made one, also when it is a removal, and no block when both made the same; each. Test: `test/scripts/kit-plan-shared.test.ts`
- **kit-update/AC-33** (risk) — Given a free key or an untied script that both changed to something else, that one changed and the other removed, or a script that both added, then each is a block `both` with its name. Test: `test/scripts/kit-plan-shared.test.ts`
- **kit-update/AC-34** (risk) — Given own scripts and own packages, as an exact version, `^`, `npm:` and a git URL, then they stay as they are. Test: `test/scripts/kit-plan-shared.test.ts`
- **kit-update/AC-35** (risk) — Given a kit package that both raised, then the higher version and the note with both; each for a patch, a major, `0.9.0` against `0.10.0`, and `~` on both sides; once with that of the app higher and once with that of the kit. Test: `test/scripts/kit-plan-shared.test.ts`
- **kit-update/AC-36** (risk) — Given a package that both changed, with one side in a form of the list "not compared", then a block with the line of `check:kit`; each form, and `~` on one side. Test: `test/scripts/kit-plan-shared.test.ts`
- **kit-update/AC-37** (risk) — Given an own package that the new release brings too, then the higher version in the section of the kit and gone from the other one; with `^` it is a block. Test: `test/scripts/kit-plan-shared.test.ts`
- **kit-update/AC-38** (risk) — Given a tied package, then the version of the new release; with another version in the app also the note. Taken out by the app, it comes back. Test: `test/scripts/kit-plan-shared.test.ts`
- **kit-update/AC-39** (risk) — Given a kit package that moves to the other section, then it stands only there, with the version of the app when that is higher. Test: `test/scripts/kit-plan-shared.test.ts`
- **kit-update/AC-40** (risk) — Given a package that the new release dropped, then it is gone, with the note; each unchanged and raised in the app. Given an untied one that only the app took out, then a block. Test: `test/scripts/kit-plan-shared.test.ts`
- **kit-update/AC-41** (risk) — Given a shared file that is gone, a symlink, no JSON object, or a `package.json` with a key twice, then each is a block with the line of `check:kit` and no action on it. Test: `test/scripts/kit-plan-shared.test.ts`
- **kit-update/AC-42** (risk) — Given a `pnpm-workspace.yaml` with a changed setting and a new entry of the kit, and own entries with a comment above, then exactly the text of the new release with the own lines after the last entry of the kit; each per list, and for a list that the kit does not have. Test: `test/scripts/kit-plan-shared.test.ts`
- **kit-update/AC-43** (risk) — Given own ignored advisories with comments and a changed reason of the kit, then the lines of the new release and after them the own blocks unchanged. Test: `test/scripts/kit-plan-shared.test.ts`
- **kit-update/AC-44** (risk) — Given an own required check and a new one of the kit, then those of the kit in their order and then the own one, and Prettier with the settings of the kit accepts the text. Test: `test/scripts/kit-plan-shared.test.ts`
- **kit-update/AC-45** (risk) — Given an own entry that the new release has too, then it stands there once, with the value of the kit, and the note names it; each for `allowBuilds` with another value, a list with versions, an advisory and a required check. With another value, `ignoreUntil` or `reason`, or a comment behind the entry, the note shows both; with the same lines it does not. Each own comment line above such an entry, and one that stands above no own entry, gets its own note. Test: `test/scripts/kit-plan-shared.test.ts`
- **kit-update/AC-46** (risk) — Given a line, block or check of the old release that the app changed or removed in each of the three files, then a block with the line of `check:kit` and no action on it. Test: `test/scripts/kit-plan-shared.test.ts`
- **kit-update/AC-81** (risk) — Given an own entry between a comment of the kit and its entry, then that comment stands in the result once, where the kit has it, and gets no note; and given a kit that changed only a comment in `pnpm-workspace.yaml`, then the new text with the own entries. Test: `test/scripts/kit-plan-shared.test.ts`
- **kit-update/AC-84** (risk) — Given a list of the kit in `pnpm-workspace.yaml` with an own entry, and a new release that drops that list, then the header and the own entry at the end and no block; each with the other list as the last one in the file, with an own other list above it, and with a setting as the last line. Test: `test/scripts/kit-plan-shared.test.ts`
- **kit-update/AC-85** (risk) — Given a package that goes from `dependencies` to `devDependencies`, each of the kit and an own one that the kit starts to bring, and a script of the kit that the new release drops, then the note of each. Test: `test/scripts/kit-plan-shared.test.ts`
- **kit-update/AC-82** (risk) — Given an own package in both sections that the new release brings, then the version in `dependencies` is compared, the package stands once in the section of the kit, and the note names the other version; each for an ordinary and a tied package. Test: `test/scripts/kit-plan-shared.test.ts`

**Against the real check**

- **kit-update/AC-47** — Given the real assembly, then each of its generated files except the core schema has a row in the table of commands. Test: `test/scripts/kit-plan-real.test.ts`
- **kit-update/AC-48** (risk) — Given an app with own files, own additions to all four shared files and a raised kit package, and a new release with one case of every row that gives an action, then no block, and the check is green. Test: `test/scripts/kit-plan-real.test.ts`
- **kit-update/AC-49** (risk) — Given the real assembly as new release, an old release made from it with files changed, removed and added, and the app of AC-48 on that, then no block, and the check is green. Test: `test/scripts/kit-plan-real.test.ts`
- **kit-update/AC-50** (risk) — Given a block `edited`, `taken`, `taken over` or `check:kit`, and the other actions carried out, then the check is red on that path; each. So no block is made up. Test: `test/scripts/kit-plan-real.test.ts`
- **kit-update/AC-86** — Given the real assembly, then each list of `pnpm-workspace.yaml` that an app may add to stands there as a bare `<list>:` when it stands there, once, and every ignored advisory in the form that `kit-merged.mjs` reads. The merge relies on it. Test: `test/scripts/kit-plan-real.test.ts`
- **kit-update/AC-83** (risk) — Given `kit-plan.mjs` and `kit-plan-shared.mjs`, then the path table gives each the level `besluit-pr` by its own entry, and `.github/CODEOWNERS` names each. Test: `test/scripts/kit-plan-real.test.ts`

**What is printed** (`kit-plan-show.mjs`, with the call of the contract typed out in the test)

- **kit-update/AC-51** (risk) — Given an update that fits, with a line in every section, then exit 0 and exactly the text of "The messages". Test: `test/scripts/kit-plan-show.test.ts`
- **kit-update/AC-52** (risk) — Given an update with every kind of block, then exit 1 and exactly the text with all of them. Test: `test/scripts/kit-plan-show.test.ts`
- **kit-update/AC-53** (risk) — Given a newline with `::error::`, `##[error]`, an escape character and 300 characters, each in a path, a script name, a package name, a version, a comment line and the name of an adopted addition, then the output has one line for it, written as `shown()` gives it. A comment line has no newline of its own, and one with an escape character is refused before there is a note. Test: `test/scripts/kit-plan-show.test.ts`
- **kit-update/AC-54** (risk) — Given a branch without the last commit of `origin/main`, then exit 1 with N1; given another card on `HEAD`, or a symlink there, then N2. Test: `test/scripts/kit-plan-show.test.ts`
- **kit-update/AC-55** (risk) — Given a missing argument, or an old or new commit that is not in the repository, then exit 2 and an empty stdout; each. Test: `test/scripts/kit-plan-show.test.ts`
- **kit-update/AC-79** (risk) — Given a new release whose release hash is right, with a missing entry in `kitFiles`, a wrong value in `seedFiles`, or a file that `.kit/classes.json` does not name, then exit 1 with N3; each. Test: `test/scripts/kit-plan-show.test.ts`
- **kit-update/AC-87** (risk) — Given a byte `E9` in the `name` of `package.json` and in a comment of `pnpm-workspace.yaml`, then exit 1 with N4; each. Test: `test/scripts/kit-plan-show.test.ts`
- **kit-update/AC-88** (risk) — Given a shallow clone whose branch does hold the last commit of `origin/main`, but not the history up to it, then exit 1 with N5; given a branch without that commit in a whole clone, still N1. Test: `test/scripts/kit-plan-show.test.ts`

**The launcher** (`kit-update.mjs`, in an app on disk)

- **kit-update/AC-56** (risk) — Given an update that fits and one with a block, then stdout is that of the update code, with exit 0 and 1. Test: `test/scripts/kit-update-command.test.ts`
- **kit-update/AC-57** (risk) — Given an app and a new release that each have a `kit-plan-show.mjs` that leaves its own mark, then only that of the new release runs. Test: `test/scripts/kit-update-command.test.ts`
- **kit-update/AC-58** (risk) — Given `GH_TOKEN`, `NODE_OPTIONS`, `GIT_DIR`, `npm_config_x`, `HOME` and a proxy in the environment, and a release that writes down how it is started, then exactly the arguments of the contract, only `PATH` and `TMPDIR` (also a relative one as its real path) in the environment, the temporary folder as working directory, and there `scripts/kit/` of the new release and no other file of it. Test: `test/scripts/kit-update-command.test.ts`
- **kit-update/AC-59** (risk) — Given a run that fits, one with a block, one that is refused and one whose update code crashes, then for each every file of the worktree and of the git directory is the same before and after, and the temporary folder is gone. Test: `test/scripts/kit-update-command.test.ts`
- **kit-update/AC-60** (risk) — Given an `origin` elsewhere, and `GIT_CONFIG_COUNT` that sends `https://github.com/` to a starter with another release, then the only address that is fetched is that of `STARTER`, and the other starter is not used; and given `GH_TOKEN` and `GITHUB_TOKEN`, then no `git` that the launcher starts for the fetch has them. Test: `test/scripts/kit-update-command.test.ts`
- **kit-update/AC-61** (risk) — Given a `git` in `node_modules/.bin` of the app and in one outside it, one for an empty `PATH` entry, also when the working directory is elsewhere, and one in a folder `tools/` (example) of the app that stands on `PATH` by its full path, all before the ordinary one, then none of them is started, by the launcher or by the update code. Test: `test/scripts/kit-update-command.test.ts`
- **kit-update/AC-62** — Given staged, changed and untracked files, then the output is that of the commit; also on `main` and in a linked worktree. Test: `test/scripts/kit-update-command.test.ts`
- **kit-update/AC-63** (risk) — Given no argument, two, `--` before the tag, `v0.7.0`, `template-v0.7`, `template-v00.7.0` or a tag with a newline, then R1 and no `git` is started; each. Test: `test/scripts/kit-update-trust.test.ts`
- **kit-update/AC-64** (risk) — Given an app on `template-v0.9.0`, then `0.8.9` and `0.9.0` give R6 without a fetch, and `0.10.0` is accepted. Test: `test/scripts/kit-update-trust.test.ts`
- **kit-update/AC-65** (risk) — Given another card in the worktree, then the old release is that of `origin/main`. Test: `test/scripts/kit-update-trust.test.ts`
- **kit-update/AC-66** (risk) — Given no `origin/main`, no card, a card that is a symlink (also one whose target reads as a card) or lacks a field, a trial, or another starter on the card, then R2 to R5 without a fetch; each. Test: `test/scripts/kit-update-trust.test.ts`
- **kit-update/AC-67** (risk) — Given a starter that cannot be reached, no old tag, no new tag, and an old and a new tag beside `main`, then R7 to R9; each, and no code of a release runs. Test: `test/scripts/kit-update-trust.test.ts`
- **kit-update/AC-68** (risk) — Given an old tag that now has another file, or a card with another commit, then R10; each, and no code of a release runs. Test: `test/scripts/kit-update-trust.test.ts`
- **kit-update/AC-69** (risk) — Given a new release with a changed file and its old card, a card that names another tag, another starter or no full commit, no card, a symlink among its files, or a path that is not ordinary (`../x`, `.GIT/config`, one with a backslash, one with a newline), then R11; each, and none of its code runs. Test: `test/scripts/kit-update-trust.test.ts`
- **kit-update/AC-70** (risk) — Given a new release without `kit-plan-show.mjs`, then R12. Test: `test/scripts/kit-update-trust.test.ts`
- **kit-update/AC-71** (risk) — Given update code that ends with 2, by a signal, with 1 after an uncaught error, with 0 and no text, or with 0 and other first words, then R13 and nothing of its stdout or stderr; each. Test: `test/scripts/kit-update-trust.test.ts`
- **kit-update/AC-80** (risk) — Given a `PATH` with only `node_modules/.bin`, a `PATH` without a `git`, a `TMPDIR` that does not exist, or one inside the checkout, by its full path or relative, then R14 and nothing of the text of Node; each. Test: `test/scripts/kit-update-trust.test.ts`

**What ships**

- **kit-update/AC-72** — Given the real assembly, then the seven modules are in it with class `kit` and import only what "The modules" says, `package.json` has `"kit:update": "node scripts/kit/kit-update.mjs"`, and none of the seven holds the name of the kit repository or names a doc that is not in the assembly. Test: `test/scripts/kit-update-ships.test.ts`
- **kit-update/AC-73** (risk) — Given `kit-update.mjs`, `kit-release.mjs` and `kit-plan-show.mjs`, then the path table gives each the level `besluit-pr` by its own entry, and `.github/CODEOWNERS` names each. Test: `test/scripts/kit-update-ships.test.ts`
- **kit-update/AC-74** (risk) — Given `starter/.claude/settings.json`, then no entry of `allow` or `excludedCommands` names `kit:update`; and the guard of the starter lets `pnpm kit:update template-v9.9.9` pass and asks before the same with `--apply`. Test: `test/scripts/kit-update-ships.test.ts`
- **kit-update/AC-75** — Given `starter/docs/landing-boundary.md`, then it has the section of [kit-update-apply](kit-update-apply.md), "Also affects". Test: `test/scripts/kit-update-ships.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Packages not installed, or behind the lockfile | `pnpm` itself stops before the script and says to run `pnpm install`: the kit sets `verifyDepsBeforeRun: error` (tried; without that setting pnpm installs first and writes). `node scripts/kit/kit-update.mjs <tag>` needs no packages | exit 1 of pnpm |
| `origin/main` is behind GitHub | the plan is for the commit it names; `git fetch origin main` first | n/a |
| A clone with a cut-off history, on a branch with own commits | git may not see that `origin/main` is in it, so N5, with the command that brings the history | exit 1 |
| The new release was tagged again after the plan was shown | not seen when the plan is shown; `--apply` fetches again and judges what it gets | n/a |
| A seed file moves into the core | the new kit file is added, the old seed file stays and is named. Both exist until the app removes its own | n/a |
| A kit package goes and own code uses it | the note names it; `typecheck` is red after the update | n/a |
| The kit takes a script name that the app had | block `both`, or the line of `check:kit` when it is tied | exit 1 |
| A file in `db/init/` changed | shown as replaced. The steps for existing databases: [kit-update-text](kit-update-text.md) | n/a |
| A kit migration and one of the app with the same version | not judged here: `check:migrations` keeps them apart ([kit-names](kit-names.md)) | n/a |
| Run in the starter itself | nothing useful: it gets its content from the kit. R6 for the release on its `main` | exit 1 |

### Known limits

- Names are compared after `toLowerCase()`: `ß` and `ss` count as two names, although some disks take them as one. An app that already has two files that differ only in capitals does not work on a Mac, and the plan does not look for those.
- **It fits is not: it works.** The plan compares files. Whether the code of the app still runs with the new kit is for the checks after the update.
- **The launcher is a file in the app**, so an edited copy proves nothing. `check:kit` names it in the PR.
- An app from a release without this command has no launcher (OV-1).
- **In a linked worktree** the main checkout of the same repository counts as any other folder. Only its `node_modules/.bin` is left out of `PATH`.
- **An ordinary path** is not yet one that every disk can hold: capitals, `git~1`, a trailing space or `C:` pass. Nothing of a release but `scripts/kit/` is written, in a folder of its own. The update code refuses such a release before there is a plan (N6 in [kit-update-apply](kit-update-apply.md)).

## Also affects

1a and 1b are the two PRs of the test plan.

**Kit.** Each new module gets a `besluit-pr` entry in `.claude/gates.json` and a line in `.github/CODEOWNERS`, in the PR that brings it.

- 1a: `kit-plan.mjs` and `kit-plan-shared.mjs`; the exports of "The modules" in `scripts/kit/kit-compare.mjs` and `scripts/kit/kit-merged.mjs`.
- 1b: `kit-update.mjs`, `kit-release.mjs` and `kit-plan-show.mjs`; all five modules in `files` of `.kit/starter.json`; `scripts/kit/check-kit.mjs` (parts move out); the script in `starter/package.json`; the line for Node in `.github/pull_request_template.md`.

In piece 1 `kit-card.mjs` and the assembler do not change; piece 2 changes `gitBytes()` ([kit-update-apply](kit-update-apply.md)).

**Prohibitions that the new files meet:** the table in [check-kit](check-kit.md) holds for them too. In short: the name of the kit stands nowhere in `scripts/kit/` (template-repo/AC-10), that of the starter only in `kit-card.mjs` and `starter-release.mjs` (starter-release/AC-22), and a shipped script imports nothing that does not ship.

**Living specs**, all in 1b, changed by the main session:

| Where | New text |
|---|---|
| [check-kit-shared](check-kit-shared.md), "`package.json`", point 4 | the number of tied scripts goes up by one: `kit:update` starts a file in `scripts/kit/` |
| check-kit-shared/AC-40 | the list gets `kit:update` |
| [starter-hollow-scripts](starter-hollow-scripts.md), AC-5 | the same name in its list |
| [check-kit](check-kit.md), "Reuse and UX" | `check-kit.mjs` also imports `kit-release.mjs`, which holds the fetch and the judgment of a release |
| check-kit, "Broken on `main`" | `kit-release.mjs` joins the files that break the check |
| check-kit/AC-29 and AC-32 | `scripts/kit/kit-release.mjs` joins the modules they list |
| check-kit, "Order of trust" step 6, the row of Edge cases on a release that does not fit its card, and AC-51 (new) | a release under another tag than that of `main` also needs a full commit on its card and only ordinary paths |

**Existing tests that change**, all in 1b, because the behaviour or the list of files does: `test/scripts/check-kit-fixture.ts` and `test/scripts/check-kit-starter-fixture.ts` (`kit-release.mjs` in their releases, so one kit file more in the counts of `check-kit-fixture.ts`, `test/scripts/check-kit-card.test.ts` and `test/scripts/check-kit-starter.test.ts`), the lists of modules in `test/scripts/check-kit-release.test.ts` and `test/scripts/check-kit-starter-trust.test.ts`, `TIED_SCRIPTS` and the list of AC-32 in `test/scripts/check-kit-real.test.ts`, and both lists in `test/scripts/starter-started-scripts.test.ts`. check-kit/AC-51 is new, for the two rules that the check gets. Nothing else in the tests of `check:kit` changes, in 1a nothing at all: that is the proof that its other verdicts stay the same.

**Docs, 1b.** `starter/docs/landing-boundary.md`: `scripts/kit/kit-release.mjs` joins the list in "When check:kit is broken on main", and after "The kit check" comes a section "Updating the kit"; since piece 2 its text stands in [kit-update-apply](kit-update-apply.md), "Also affects". Not in the files that every session loads: their budget is full.

`docs/how-it-works.md` gets a row. `docs/operations/kit-release.md` gets a line: a release that apps have to take before a later one is named in the release notes of each later one. `docs/new-app.md` and `START-NEW-APP.md` keep "no update route yet" until piece 2.

**Docs, 1a.** `app-updates.md`: in the table of §8 "seed becomes kit, still as at birth" gets "or as the old release has it, or gone", and §3 says that a package that the kit drops goes and is named.

**Both.** Ticket 59 with its row in the README of the tickets, and a fragment in `docs/template-changelog.d/`, kind `added`.

**Checks.** `pnpm ratchet`; `check:budget` with a `Factory-growth:` line. Not touched: `check:migrations`, `check:secdef`, `test:db`, `test/security/app/resources.ts`, a permission, the role gate, any `allowed-tools`, the guard and the settings of the starter.

## Out of scope

- Writing anything, refusing a dirty worktree or `main`, making the generated files, and naming the command in the message of `check:kit`: [kit-update-apply](kit-update-apply.md).
- The PR text, release notes, lessons, the steps for the ruleset and `db/init`, and the difference inside a seed file: [kit-update-text](kit-update-text.md) (piece 3).
- `--take-kit`, and removing an adopted addition (piece 4).
- A replaced migration that a release lists (58, piece 4).
- Whether own code uses a package that goes.

## Test plan

**Two PRs (OV-3).** 1a is the plan as data: AC-1 to AC-50, AC-76 to AC-78 and AC-81 to AC-86 (59). Nothing runs it and the two modules do not ship yet. 1b is the command: AC-51 to AC-75, AC-79, AC-80, AC-87 and AC-88 (29).

**Permanent.** The criteria above, offline. `planUpdate()` and `mergeShared()` get trees in memory, because that costs a millisecond and a git repository a second. The launcher and `kit-plan-show.mjs` run as processes, on the harness of `test/scripts/check-kit-fixture.ts` with releases of their own. Before the tests the developer puts the modules there as stubs with the signatures above: an empty plan, and exit code 1.
AC-29 (on `mergeShared()`) and AC-74 pass before the build: they guard what must not happen. Only in the kit, with `inTemplate`: AC-47, AC-49, AC-72 to AC-75, AC-83 and AC-86.

Commands: `pnpm exec vitest run test/scripts/kit-plan.test.ts test/scripts/kit-plan-shared.test.ts test/scripts/kit-plan-real.test.ts test/scripts/kit-plan-show.test.ts test/scripts/kit-update-command.test.ts test/scripts/kit-update-trust.test.ts test/scripts/kit-update-ships.test.ts test/scripts/check-kit*.test.ts test/scripts/starter-started-scripts.test.ts test/scripts/starter-manifest.test.ts test/scripts/starter-release-boundary.test.ts`, then `pnpm typecheck`, `pnpm lint` and `pnpm ratchet`.

**Once, before 1b is ready:** an app made from release 0.5.0, with the launcher copied in and the branch as an assembled release in a local starter. The PR names the counts and the exit code.

**What it does not prove:** a fetch of two real releases from GitHub, because only one exists that an app can have; and a run in the sandbox of an app. Both come with the proof of piece 2.

## Open questions

No question is open. All three follow the recommendation of the architect; the owner has not decided them, the PR names them, and the owner can still change each one.

- **OV-1 ✅ decided** — No kit release between piece 1 and piece 2. An app made from such a release could look at an update but not carry it out: its launcher knows no writing. There is no real app yet, so waiting costs nothing. Chosen by the main session.
- **OV-2 ✅ decided** — A package that the kit stops using and that the app still has from it goes out of `package.json` and is named. Otherwise every app collects packages that nobody uses and that still get security reports; when own code does use it, `typecheck` says so at once. Chosen by the main session; the owner decides by landing.
- **OV-3 ✅ decided** — Two PRs (Test plan). The first is about whether the plan is right, the second about running fetched code; each is then small enough to review well. It costs the owner one extra landing. Chosen by the main session.
