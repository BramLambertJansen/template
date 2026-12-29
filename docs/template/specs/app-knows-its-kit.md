---
status: approved
namespace: app-knows-its-kit
---

# The app knows its kit

Ticket 55 of the plan `framework-refactor` (D26, D46; `docs/plans/backlog/app-updates.md` §3, §6, §13). Ultra: it decides what an app later trusts as "from the kit", and it changes `.kit/**`. The tester writes the
tests of the ACs marked **risk** first; the owner lands the PR. No new ADR: the decisions stand in D26, D46 and [ADR 0130](../adr/0130-release-to-the-starter-repository.md).

The ticket goes in four PRs. This spec works out **PR 1** only; PR 2 is in [check-kit](check-kit.md), and PR 3 and 4 get their ACs later (see "Later PRs").

| PR | Holds | Waits for |
|---|---|---|
| 1 | the birth card and the classes in the release; no assembly without a release tag, except for tests and trials | — |
| 2 | `check:kit` in an app: kit files, card and tag, on `pull_request_target` | 1 |
| 3 | merged files, scripts of required checks, tool configs that shadow the kit's: [check-kit-shared](check-kit-shared.md) | 2 |
| 4 | the same check in the starter repository: it assembles the kit tag and wants an equal tree ([check-kit-starter](check-kit-starter.md)) | 2 |

## Goal

Every app assembled from a kit release carries `.kit/owned.json`, its **birth card**: which release it is made from, and the hash of every file it got.

Words: **kit**, **starter** and **assembly** as in [starter-release](starter-release.md). A **trial** is an assembly without a release tag, for a test or a look beforehand.

## Roles and who sees what

| Who | May |
|---|---|
| `pnpm starter:release <tag>` | assemble a release: it hands over the tag and the kit commit that it verified on GitHub |
| `pnpm starter:release --trial <sha>`, tests, a person at the command line | assemble a trial; its card names no tag |
| Anyone in an app | read the card. Nobody edits it; until PR 2 nothing enforces that |

The assembler does not go to the network and does not judge the tag: a hand-made `--tag` on other content gives a card that says so wrongly. That is no hole: PR 2 compares the card with the release in the starter,
which only the owner lands and tags.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no API route or permission; refusals and exit codes are under Edge cases.

## Integration

n/a — no external service and no new network call; `starter:release` keeps the calls of its own spec.

## Copy the shape of

- `scripts/kit/starter-release-notes.mjs` — a small module next to the assembler that makes one file under `.kit/`, built-ins only
- `scripts/kit/starter-assemble.mjs` — `suppressions()`: an overlay entry whose text follows from the classes
- `test/scripts/starter-classes.test.ts` — a small fixture repository, and the tests on the real one behind `inTemplate`
- `test/scripts/starter-release-kit.ts` — the fixture of the release command

## Reuse and UX

n/a as UI — command line. New module `scripts/kit/kit-card.mjs`: the name of the starter, the name of the kit as `.claude/gates.json` of the code that runs gives it (`template.repository`; template-repo/AC-10 allows no literal), the forms of tag and commit, the hash of a file, the release hash and the text of the card. It imports only `node:` modules, so PR 2 can
ship it to the app. It joins `ASSEMBLER_FILES`.

### Who names the release

`assemble(target, options)` gets three more options, and the command line the same:

```text
node scripts/kit/starter-assemble.mjs <targetDir> [--force] --tag <template-v<x.y.z>> --commit <40-character SHA>
node scripts/kit/starter-assemble.mjs <targetDir> [--force] --trial [--commit <40-character SHA>]
```

- `tag` and `commit` together: a release. `trial: true`: a trial, with `commit` when the caller knows it. Everything else is refused before a file is written.
- The tag has the form that `starter:release` already takes: `template-v<x.y.z>` without leading zeros. The commit is 40 lowercase hexadecimal characters.
- The assembler never reads the commit from git itself: a worktree can hold changes that are not in `HEAD`.
- `starter:release <tag>` passes the tag and its peeled commit; `starter:release --trial <sha>` passes `trial` and the SHA.

### The card, `.kit/owned.json`

```json
{
  "$comment": "<text below>",
  "starter": "BramLambertJansen/app-starter",
  "kit": "BramLambertJansen/template",
  "tag": "template-v0.6.0",
  "commit": "<40-character SHA of the kit>",
  "releaseHash": "sha256:<64 hexadecimal characters>",
  "kitFiles": {
    "AGENTS.md": "sha256:<64 hexadecimal characters>",
    "scripts/runner.sh": "sha256:<64 hexadecimal characters>+x"
  },
  "seedFiles": {
    "src/shared/roles.ts": "sha256:<64 hexadecimal characters>"
  }
}
```

`$comment`, verbatim: `Birth card of this app: the kit release it is made from. The kit writes it, nobody edits it by hand. kitFiles are the files of the kit, seedFiles what the files of the app were at birth. A value is the SHA-256 of the bytes, with +x for an executable file.`

- **Value of a file:** `sha256:` and the SHA-256 of its bytes in lowercase hexadecimal, then `+x` when the owner may execute it. So `sha256sum` on the file checks it by hand, and one text comparison covers content and
  executable bit. Both can be read from git data alone (blob and mode `100755`), so a later check needs no checkout. They are taken from the file as it stands in the target after writing.
- **The prefix is not decoration.** The path is the key, and many paths hold `auth`, `token` or `key`. Measured on 25 December 2026 on the real assembly, with the patterns and the entropy limit of the default rules of betterleaks 1.10.1:
  a bare hash gives 48 lines that look like a secret (43 `generic-api-key`, 5 `wiz-client-secret.1`), the form with `sha256:` none. Without it the required check `secrets` of the starter could turn red. No exception in `betterleaks.toml` is needed.
- **`kitFiles`:** every file of class kit, and `src/core/api/db/schema.ts`. That file stays class generated, because the kit makes it with a command, but it is the same in every app. The path is a constant in
  the module; a repository without the file (a fixture) has no entry.
- **`seedFiles`:** every file of class seed, with its birth hash.
- **Merged and other generated files have no entry.** An app may change them, so a hash in the app proves nothing: PR 3 compares merged files with the release itself, and generated files are made again. The release hash does cover them.
- **`releaseHash`:** `sha256:` and the SHA-256 of one line per released file, `<path>` + NUL + `<value>` + newline, in UTF-8, over every file of the assembly except the card itself. It includes `.kit/classes.json`. It does not
  depend on tag or commit, so a trial of the release commit has the same one as the release.
- **Order:** paths sorted by `.sort()` without a comparator (never by locale), here, in the release hash and in `classes.json`. The keys stand in the order above. Text: two spaces of indent and a final newline. The same input gives the same bytes, which
  `starter:release` needs: it compares trees.
- **A trial** has `"tag": null`, and `"commit": null` when the caller gave none. This is how an app born from a trial is recognised, for good: it names no release, so no check can compare it.
- The card has no class: it is in neither map, not in `classes.json`, and no pattern of `.kit/starter.json` matches it.
- **Writing it.** Its path joins the check of the destinations (`checkDestinations` in `scripts/kit/starter-assemble.mjs`), which so far gets only `copy` and `overlay`. After all checks and before the first write, an older card in the target is
  removed; the new one is written last. So a card always belongs to a whole assembly, and a refused assembly leaves the target as it was.

### The classes, `.kit/classes.json`

```json
{
  "$comment": "<text below>",
  "classes": {
    ".claude/repo.md": "kit",
    "package.json": "merged"
  },
  "appMayAdd": {
    "package.json": {
      "scripts": true,
      "dependencies": true,
      "devDependencies": true
    }
  }
}
```

`$comment`, verbatim: `Whose each file of this release is, by its path in the app: kit (replaced by an update), seed (the app's from birth), merged (the kit's, except entries that the app adds to the lists in appMayAdd), generated (made again by its own command). The kit writes it, nobody edits it by hand. owned.json has no class.`

- `classes` holds every file of the release except the card, itself included. A list of paths and not the patterns of the manifest: a new migration of the app matches the pattern `db/migrations/**` of class kit, but is not from the kit.
- `appMayAdd` holds per merged file, sorted by path, the lists of the manifest, in the order that the manifest gives them for that file. Objects and not arrays, because Prettier rewrites a short array that `JSON.stringify` puts on more lines (tried on 25 December 2026).
- Its own class is kit, by a pattern in `.kit/starter.json`, as `.kit/release-notes.md` has. `plan()` adds it as an overlay entry with a text of its own, so every reader of `plan()` sees it.

### Shipped checks in an app

| Check | What happens |
|---|---|
| `format:check` | both files pass as written, so `.prettierignore` does not change (AC-15) |
| `secrets` | no hit, by the form of the value (AC-16, Test plan) |
| `lint`, `typecheck`, `test:unit`, the database checks, `image` | none reads JSON under `.kit/`; the `Dockerfile` copies none of it into the final image |

## Acceptance criteria

"The card" is `.kit/owned.json` in the target. Expected hashes in AC-1 to AC-5 are literals made with another tool, not with the module under test.
The kit's own job `secrets` scans every commit of the PR, so a test file holds a hash as a literal only in the form of the card, with `sha256:` directly before it; a bare hash, or any other sample that a secret rule could match, is built at run time from parts, and a commit SHA is one repeated character.

- **app-knows-its-kit/AC-1** (risk) — Given a fixture repository with a file of each class, a tag and a commit, then the card is byte for byte the text of "The card": keys, comment, repositories, tag, commit, release hash, sorted paths, indent and final newline. Test: `test/scripts/kit-card.test.ts`
- **app-knows-its-kit/AC-2** (risk) — Given two kit files with equal bytes of which one is executable, then only that one's value ends in `+x`; and when the bit of a file changes with the same bytes, its value and the release hash change. Test: `test/scripts/kit-card.test.ts`
- **app-knows-its-kit/AC-3** (risk) — Given `src/core/api/db/schema.ts` and `src/api/db/schema.ts`, both class generated, then the first is in `kitFiles` and still `generated` in `.kit/classes.json`, and the second is in neither map; a merged file is in neither map. Test: `test/scripts/kit-card.test.ts`
- **app-knows-its-kit/AC-4** (risk) — Given a seed file, then its value is in `seedFiles` and not in `kitFiles`; given a file that an overlay replaces or that gets a text of its own, then its value is that of the text in the target. Test: `test/scripts/kit-card.test.ts`
- **app-knows-its-kit/AC-5** (risk) — Given one changed byte in a file of class kit, seed, merged or generated, a renamed file or an added file, then the release hash differs; one named test per case. Given the same source as a trial and as a release, then it is equal. Test: `test/scripts/kit-card.test.ts`
- **app-knows-its-kit/AC-6** (risk) — Given two copies of one repository whose files were made in another order and at another time, and two targets, then both assemblies are byte-equal, card and classes included. Test: `test/scripts/kit-card.test.ts`
- **app-knows-its-kit/AC-7** (risk) — Given one of these calls of `assemble()`, then it throws the `AssembleError` of Edge cases and the target does not exist; one named test per case: no tag and no `trial`; only a commit; a tag without a commit; a tag with `trial`; a tag of another form
  (`0.6.0`, `template-v0.6`, `template-v00.6.0`, `template-v0.6.0-rc1`, an empty text); a tag with a commit of another form (short, capitals, `HEAD`); `trial` with a commit of another form (the same three). Test: `test/scripts/kit-card-refusals.test.ts`
- **app-knows-its-kit/AC-8** (risk) — Given the command line without `--tag` and `--trial`, then exit 1, the line of Edge cases on stderr and no target; given `--tag` with `--commit`, then exit 0 and a card with both. Test: `test/scripts/kit-card-refusals.test.ts`
- **app-knows-its-kit/AC-9** (risk) — Given a trial, then the card has `"tag": null` and `"commit": null`; given a trial with a commit, then `"tag": null` and that commit; the rest is as in AC-1. One named test per path for each of the two: by function and by command line. Test: `test/scripts/kit-card.test.ts`
- **app-knows-its-kit/AC-10** (risk) — Given a lightweight or annotated tag on GitHub and a local tag of that name on another commit, when `starter:release <tag>` runs, then the card in the pushed tree has that tag, the peeled commit from GitHub, and as `starter` the repository it was pushed to. Test: `test/scripts/starter-release.test.ts`
- **app-knows-its-kit/AC-11** (risk) — Given `starter:release --trial <sha>`, then the card in the kept tree has `"tag": null` and that SHA as commit. Test: `test/scripts/starter-release-trial.test.ts`
- **app-knows-its-kit/AC-12** — Given the fixture of AC-1, then `.kit/classes.json` is byte for byte the text of "The classes", with every file of the target except the card, itself as `kit`, and the lists of the merged files. Test: `test/scripts/kit-card.test.ts`
- **app-knows-its-kit/AC-13** (risk) — Given a manifest file or an overlay that lands on `.kit/owned.json` or `.kit/classes.json`, then the assembly stops with the line of Edge cases and writes nothing; one named test per path. Test: `test/scripts/kit-card-refusals.test.ts`
- **app-knows-its-kit/AC-14** (risk) — Given the assembly of the real repository, then the files found by reading the target directory, without the card, are exactly the keys of `classes`; `kitFiles` is exactly the files of class kit and `src/core/api/db/schema.ts`, and `seedFiles` exactly those of class seed. As evidence outside `plan()`, by name:
  `src/core/api/db/schema.ts` and `.kit/classes.json` are in `kitFiles`, `scripts/runner.sh` is there with `+x`, `src/shared/roles.ts` is in `seedFiles`, `package.json` and `pnpm-lock.yaml` are in neither, and `.kit/owned.json` is nowhere. Test: `test/scripts/kit-card-real.test.ts`
- **app-knows-its-kit/AC-15** — Given the card and the classes of the real assembly, then Prettier, with the `.prettierrc.json` and `.prettierignore` of the assembly, does not ignore them and finds nothing to change. Test: `test/scripts/kit-card-real.test.ts`
- **app-knows-its-kit/AC-16** (risk) — Given the pattern of the betterleaks rule `generic-api-key` as a frozen copy in the test, then it matches a sample line with the key `db/tests/auth.sql` (example) and a bare hash, and no line of the real card or classes. The test builds that sample at run time from parts, never as a literal. Test: `test/scripts/kit-card-real.test.ts`
- **app-knows-its-kit/AC-17** (risk) — Given the kit itself, then neither `.kit/owned.json` nor `.kit/classes.json` exists there, and no pattern of `.kit/starter.json` matches `.kit/owned.json`. Test: `test/scripts/kit-card-real.test.ts`
- **app-knows-its-kit/AC-18** — Given the name of the kit that `kit-card.mjs` puts in the card, then it equals `template.repository` in `.claude/gates.json`, and the module does not hold it as a literal (template-repo/AC-10). Test: `test/scripts/kit-card.test.ts`
- **app-knows-its-kit/AC-19** — Given the scan of starter-release/AC-25, then it also finds a call of `assemble` whose options name no `repo`, such as `assemble(root, { trial: true })`, and does not find `assemble(out, { repo, trial: true })` on a fixture. Test: `test/scripts/starter-tests-in-app.test.ts`
- **app-knows-its-kit/AC-20** — Given `docs/how-it-works.md` and `docs/operations/behavior-baseline.md`, then the command `node scripts/kit/starter-assemble.mjs` stands there with `--trial`; and `docs/operations/kit-release.md` says that the card of a trial has no tag and that an app never starts from it. Test: `test/docs/starter-release-docs.test.ts`
- **app-knows-its-kit/AC-21** (risk) — Given `--force` and a target in which `.kit/owned.json` is a symlink, then the assembly refuses with `.kit/owned.json is a symlink`; given one in which it is a directory, with `.kit/owned.json exists in the target as a directory`. Nothing is written, also not behind the link; one named test per case. Test: `test/scripts/kit-card-refusals.test.ts`
- **app-knows-its-kit/AC-22** (risk) — Given `--force` and a target with a file of its own and an older card, then that file keeps its bytes and is in neither `.kit/owned.json` nor `.kit/classes.json`, and the card is that of this assembly. Test: `test/scripts/kit-card.test.ts`
- **app-knows-its-kit/AC-23** (risk) — Given a fresh target and an assembly that breaks off after the first file, then it throws, the first file is there and `.kit/owned.json` is not. Test: `test/scripts/kit-card-refusals.test.ts`
- **app-knows-its-kit/AC-24** (risk) — Given `--force`, a target with an older card and an assembly that breaks off after the first file, then it throws, the first file is there and `.kit/owned.json` is not. Test: `test/scripts/kit-card-refusals.test.ts`
- **app-knows-its-kit/AC-25** (risk) — Given a release that is landed and tagged in the starter, when the kit tag moves to another commit on `main` with the same files, then `starter:release <tag>` writes nothing and refuses with the line of starter-release/AC-28, exit 1. Test: `test/scripts/starter-release-landed.test.ts`
- **app-knows-its-kit/AC-26** (risk) — Given the same move after landing but before the tag in the starter, then it writes nothing, gives no link for the tag, and refuses with the line of starter-release/AC-11 for the same version with another tree, `(1 files)`, exit 1. Test: `test/scripts/starter-release-landed.test.ts`
- **app-knows-its-kit/AC-27** (risk) — Given `--force`, a target with an older card and a refusal by a check, such as `docs` in the target as a symlink, then the older card keeps its bytes. Test: `test/scripts/kit-card-refusals.test.ts`

AC-23 and AC-24 need no mock of `node:fs`: the fixture has the manifest files `a.txt` and `b` and the overlay `starter/b/c.txt`. No check sees that `b` would have to be a file and a directory, so `a.txt` and `b` are written and then `mkdir` fails with
`EEXIST`, also as root (tried on 25 December 2026 with the present assembler).

AC-14 to AC-17 read the real repository, so each of those tests starts with `if (!inTemplate(ROOT)) return;` (starter-release/AC-25).

## Edge cases

The messages are those of `AssembleError`. The command line puts `starter-assemble: ` before them; `starter:release` puts `starter:release: the assembly refuses: ` before them. When more than one applies, the first in this order counts.

| Situation | Behaviour | Error code |
|---|---|---|
| Tag and `trial` both given | `a release and a trial exclude each other: give --tag with --commit, or --trial` | exit 1 |
| No tag and no `trial`, with or without a commit | `no release named: give --tag template-v<x.y.z> with --commit <40-character SHA>, or --trial for a test or a trial` | exit 1 |
| Tag of another form | `"<tag>" is not a release tag (template-v<x.y.z>)` | exit 1 |
| Tag without a commit | `--tag needs --commit: the kit commit of that tag` | exit 1 |
| Commit of another form, also in a trial | `"<commit>" is not a commit SHA of 40 characters` | exit 1 |
| A manifest file or overlay on `.kit/owned.json` or `.kit/classes.json` | `<path> is written by the assembly: take it out of .kit/starter.json or starter/`. Only these two: `.kit/release-notes.md` stays as it is today | exit 1 |
| `.kit/owned.json` in the target is a symlink or a directory, with `--force` | the existing messages: `.kit/owned.json is a symlink`, `.kit/owned.json exists in the target as a directory` (AC-21) | exit 1 |
| No target directory, or two | the usage line with the two forms, as today | exit 2 |
| `--force` into a directory with other files | those files stay and are in neither file; an older card there is replaced (AC-22) | — |
| The assembly breaks off halfway | the target has no card, also with `--force` over an older one: that one is removed before the first write (AC-23, AC-24). Only when the write of the card itself fails, such as on a full disk, a cut-off card can stay; the command fails then | the error as it comes, as today |
| A check refuses, with `--force` over an older card | that card stays as it was (AC-27) | exit 1 |
| Release `0.5.0` goes out before this PR | it has no card. Its tree is still reproduced by its own assembler, since `starter:release` refuses another one; the first release with a card is the next. An app from `0.5.0` has no birth hashes | — |
| The kit tag moves after its release, to a commit with the same files | the card names another commit, so the tree differs and `starter:release` refuses it as another tree (AC-25, AC-26). **Behaviour change:** today the same files give "is released", exit 0 | exit 1 |
| An app is made from a trial after all | `"tag": null` shows it; it starts again from a release. There is no command that turns it into a release | — |
| An app from `pnpm app:init` | no card; `check-core` stays for it | — |

## Also affects

**Code.** `scripts/kit/kit-card.mjs`; `scripts/kit/starter-assemble.mjs` (`plan()`, `assemble()`, the command line and its header); `scripts/kit/starter-release.mjs` (`ASSEMBLER_FILES`, `assembleCommit()`, one refusal line);
`.kit/starter.json` (the pattern `.kit/classes.json` under kit, and one sentence in `$comment`); `.claude/gates.json` with `.github/CODEOWNERS` (`kit-card.mjs` as owner path, like `starter-release-notes.mjs`).
`starter-release.mjs` keeps its own constant with the name of the starter: ADR 0130 point 1 puts the target of the push there, and AC-10 holds the two equal.

**Spec [starter-release](starter-release.md)**, changed in this PR:

| Place | New text |
|---|---|
| Intro, "the assembly" | adds: `for a release with its tag and commit, for a trial without a tag` |
| "What the command does", step 3, first sentence (line 82) | `with repo pointed there` becomes `with repo pointed there and with the tag and its commit, or as a trial with the SHA` |
| Step 3, second sentence (line 83) | `so that the tag alone reproduces the tree (ticket 55)` becomes `so that the tag and its commit reproduce the tree, card included (app-knows-its-kit)` |
| `.kit/` in the release, first sentence (lines 113-114) | `which a later ticket (55, 58) extends` becomes `which a later ticket (58) extends`, and after it: `plan() itself adds .kit/classes.json, and assemble() writes .kit/owned.json (app-knows-its-kit).` |
| `.kit/` in the release, the rest | `Now one entry` becomes `releaseFiles gives one entry`; the last sentence becomes: `Because the assembly itself writes it, and the card and the classes of app-knows-its-kit, assemble() with the tag and its commit reproduces the released tree.` |
| Trial run | adds: `The card in its tree has no tag, so that tree differs from the release in this one file.` |
| AC-22 | `except scripts/kit/starter-release.mjs` becomes `except scripts/kit/starter-release.mjs and scripts/kit/kit-card.mjs` |
| Edge cases, trial of a commit outside `main` (AC-30) | the command becomes `node scripts/kit/starter-assemble.mjs <dir> --trial in a checkout of it` |
| Edge cases, new row: `The kit tag moved after its release to another commit, also one with the same files` | `refused as another tree, because the card names the commit (app-knows-its-kit/AC-25 and AC-26)`, exit 1. Until this PR the same files gave "is released", exit 0 |
| Out of scope | the card and the classes go out of the first bullet; `check:kit` stays |

Unchanged in text: its AC-1, AC-9, AC-10 and AC-28 (the card is part of "the assembly"), AC-8 (the list grows by one file), AC-20 and AC-23. The spec `skill-trial` gets `--trial` in its line "App: `node scripts/kit/starter-assemble.mjs <copy>`".

**Existing tests that change**, because an assembly now needs a tag or `trial` and holds two more files:

| Test | Change |
|---|---|
| `test/scripts/starter-assemble.test.ts` | `trial: true` in every call and `--trial` on the command line. The fixture test: 6 overlaid files. "copies nothing outside": the two files, and no other under `.kit/`. The real repository: two more derived files. The tree test and kit-app-parts/AC-40: the two files in the lists, total 5 |
| `test/scripts/starter-classes.test.ts` | `trial: true` in its two calls of `assemble`; `.kit/classes.json` in the class kit of the fixture `GOOD`, in the kit list of "two patterns of the same class may match one path" (line 76), which replaces that of `GOOD`, in the expected classes and as a row of the real ones |
| `test/scripts/starter-extensions.test.ts`, `test/scripts/starter-generator.test.ts`, `test/scripts/starter-release-notes.test.ts`, `test/scripts/starter-versions.test.ts`, `test/rails/build-design-skill.test.ts`, `test/rails/starter-release-settings.test.ts`, `test/scripts/helpers/assembled-app.ts` | only `trial: true` |
| `test/scripts/starter-release-kit.ts` | `assembly()` calls the command line with the tag and commit, or with `--trial --commit` |
| `test/scripts/starter-release.test.ts`, `test/scripts/starter-release-landed.test.ts`, `test/scripts/starter-release-refusals.test.ts`, `test/scripts/starter-release-trial.test.ts` | their call of `assembly()`; the first also gets AC-10, `starter-release-landed` AC-25 and AC-26, and `starter-release-trial` AC-11 and the new line of starter-release/AC-30 |
| `test/scripts/starter-release-boundary.test.ts` | the list of files that name the starter has two entries |
| `test/scripts/starter-tests-in-app.test.ts` | the scan of AC-19: without it `starter-generator`, which today calls `assemble(root)`, drops out of the scan unseen |
| `test/docs/starter-release-docs.test.ts` | gets AC-20 |

`plan()` needs no tag, but it gives one path more. So a test that only calls `plan()` breaks when it compares the whole list or when its fixture gives `.kit/classes.json` no class; found by reading, both only in `starter-classes`. PR #1777 changes class entries and e2e files; who lands last runs these tests again.

**Docs.** `docs/operations/kit-release.md`, `docs/operations/behavior-baseline.md`, `docs/how-it-works.md`; `docs/plans/backlog/split-inventory.md` §6 (line 117, the form of the command); `app-updates.md` §6 and §13 (the names of the two files and of the options); ticket 55 (the cut in four, the first box and the first half of the sixth); a changelog fragment.

**Checks.** `pnpm ratchet` (AC coverage, mirroring of gates and CODEOWNERS), `check:budget` (a new script grows the factory: a `Factory-growth:` line in the PR body). Not touched: `check:migrations`, `check:secdef`, `test:db`, `test/security/app/resources.ts`, the role gate and any `allowed-tools`.
No allow rule for `node scripts/kit/starter-assemble.mjs` exists and none is added: the owner had it removed (D25), and `test/rails/claude-sandbox-workflow.test.ts:162-176` keeps it gone.

## Out of scope

- `check:kit` in any form (PR 2 to 4), and shipping `kit-card.mjs` to the app (PR 2). Until then a changed card is not noticed.
- The messages of `starter/scripts/check-snapshot.sh` and `starter/scripts/db-generate.sh` that say to commit the result (box 5 of the ticket): PR 2.
- `.kit/` in the CODEOWNERS and the landing floor of an app (56), migrations by card (58), `kit:update` (59), the notice of a release (60).
- A card for apps that exist already or come from `pnpm app:init`.
- Turning a trial into a release, and checking in the assembler that tag, commit and content belong together: `starter:release` does that against GitHub.

### Later PRs

Only what they need from the card and the classes, so that PR 1 does not have to change for them. The ACs of PR 2 are in [check-kit](check-kit.md).

- **PR 2** reads from the card on `main` which starter and tag to fetch, and compares the release hash of the fetched files with the one on `main` before it runs any code from the tag. So that hash is computed from git data alone. It compares `kitFiles` with the
  app, `src/core/api/db/schema.ts` included, and `seedFiles` with the card on `main` or in the tag. A card without a tag names no release.
  It proves once that the `+x` of the card equals the mode in the git tree of a release: the assembler reads it from the disk, and a temporary directory without mode bits would differ unseen.
  It also takes the message part of box 5: `starter/scripts/check-snapshot.sh:24` and `starter/scripts/db-generate.sh:22` tell an app to commit the generated files, which is wrong for `src/core/api/db/schema.ts` there.
- **PR 3** reads from `.kit/classes.json` of the tag which files are merged and which lists an app may add to; the content of the kit comes from the tag, not from the card.
- **PR 4** runs the command line of the assembler with the tag and the commit, and wants an equal tree, card included ([check-kit-starter](check-kit-starter.md)).

## Test plan

1. Commit this spec. Then a stub of `scripts/kit/kit-card.mjs` with its final signatures, the tester's ACs marked risk, and the build.
2. **Secret scan with the real program**, once before the review, because AC-16 holds only one rule: assemble a trial into a temporary directory, `git init` and commit there, and run the command of the job `secrets` in
   `starter/github/workflows/ci.yml` (the form without a pull request) with the pinned betterleaks. No finding; the output goes in the PR. A finding is a stop, not a reason for an exception in `betterleaks.toml`.
   Also run the pull request form of that job in the kit (`.github/workflows/ci.yml`) over the commits of the branch, before the first push: a sample in a test file stays in the history, also after a later commit removes it.
3. **Shipped checks:** `prettier --check .` in that same tree is green.
4. After landing, at the first release with a card: the trial of `docs/operations/kit-release.md` shows both new files in `release.diff`, and the checks in the starter are green, `secrets` and `format:check` included.

## Open questions

No question is open.

- **OV-1 ✅ decided** — The ticket goes in four PRs in this order, and PR 1 is the birth card with the classes; without a release tag the assembly refuses, except for tests and trials (owner, 25 December 2026, handed over by the main session).
- **OV-2 ✅ decided** — Technical choices, not decisions of the owner: SHA-256 with a prefix and `+x`, no entry for merged and generated files, a list of paths instead of patterns, `"tag": null` for a trial. The PR names them; they are easy to change until PR 2 reads them.
