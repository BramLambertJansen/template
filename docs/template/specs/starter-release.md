---
status: approved
namespace: starter-release
---

# Release to the starter repository

Decision: [ADR 0130](../adr/0130-release-to-the-starter-repository.md). Ticket 63 of the plan `framework-refactor` (D46, `app-updates.md` §13). Ultra: the agent
may write to a second repository. The tester writes the tests of the ACs marked **risk** first; the owner lands the PR.

## Goal

Every release of the kit stands in `BramLambertJansen/app-starter` as its production version, through one command, `pnpm starter:release <tag>`, and a PR that
the owner lands and tags.

Words here: the **kit** is `BramLambertJansen/template`, the **starter** is `BramLambertJansen/app-starter`, the **assembly** of a commit is what
`assemble()` of `scripts/kit/starter-assemble.mjs` makes from that commit: for a release with its tag and commit, for a trial without a tag.

## Roles and who sees what

| Who | May |
|---|---|
| Main session, in the kit | run the two forms of `pnpm starter:release` below. In the starter that is: push one new branch `release/<tag>` and open one PR on `main` |
| Main session, never | land, tag, push `main`, force a push, delete a branch there, or name another repository: the command has no argument for it |
| Subagent | nothing; the role gate refuses the command |
| Owner | tags the kit, lands the PR in the starter, puts the same tag there; and the one-time setup in the Test plan |

`pr:create`, `pr:reply` and `pr:merge` stay bound to the repository of `origin`. In a checkout of the starter itself the landing script is another one, `starter/scripts/kit/pr-merge.mjs`. Since
[app-landing-floor](app-landing-floor.md) its floor refuses a release too, because every release changes `.kit/`; the branch name gives the clearer reason. It refuses every PR whose head branch starts with `release/template-v`, with the reason
`a kit release (<branch>): the owner lands it in the GitHub UI`. The script ships, so an app has the rule too; no branch there has that name for another reason. It stops a mistake and is no
boundary: an agent can edit its copy or push the same commit under another name (`starter/docs/landing-boundary.md`).

The role gate does not see where a raw `git push <url>` goes; that stays as it
is (R-ROLE-10): no permission rule covers it, and only the owner tags, which is the step that makes a release real for an app.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no API route or permission; exit codes are under Edge cases.

## Integration

n/a as app integration (kit tooling, no `koppelingen` entry). REST through `call` of `scripts/kit/github-rest.mjs`: 30 s, no retry, repository = the starter.

| Method | Path template | Timeout | Retryable | Schema | Error |
|---|---|---|---|---|---|
| GET | `repos/{repo}/git/ref/heads/{branch}` | 30 s | no | `{sha}` | 404: the branch is not there; other: exit 2 |
| GET | `repos/{repo}/pulls` (`head`, `base=main`, `state=open`) | 30 s | no | `[number, html_url]` | exit 2 |
| POST | `repos/{repo}/pulls` | 30 s | no | `{number, html_url}` | exit 2 |

Git over the network, 120 s each: fetch `refs/heads/main` and the tag or commit from the kit; fetch `refs/heads/main` and `refs/tags/<tag>` from the starter;
one push `<commit>:refs/heads/release/<tag>` without force. The kit's URL is that of `origin`. The starter's follows from it, per form that `repositoryName`
(`rails/hooks/lib/authority-context.mjs`) accepts; any other form is refused, as `repository()` does today. `.git` is there only when `origin` has it:

| `origin` | Starter |
|---|---|
| `https://github.com/<owner>/<repo>[.git]`, also with a user in it | the same URL with the path `/BramLambertJansen/app-starter[.git]`, without query or fragment |
| `ssh://git@github.com/<owner>/<repo>[.git]` | the same |
| `git@github.com:<owner>/<repo>[.git]` | `git@github.com:BramLambertJansen/app-starter[.git]` |

## Copy the shape of

- `scripts/kit/pr-create.mjs` — `run`, `call`, the check of the pushed branch against its commit, the check for an open PR
- `scripts/kit/starter-assemble.mjs` — `plan()` and its `overlay` entries with a `text` of their own
- `test/scripts/pr-create.test.ts` — a local bare repository as `origin` and a fake `gh` on `PATH`

## Reuse and UX

- Components: n/a — command line. New: `scripts/kit/starter-release.mjs` (the command), `scripts/kit/starter-release-notes.mjs` (the file under `.kit/`),
  `scripts/kit/starter-tags-ruleset.json`. All imports are `node:` modules or files under `scripts/` and `rails/`, so the anchor check covers what runs.
- **Forms**, exactly these two: `pnpm starter:release <tag>` and `pnpm starter:release --trial <40-character SHA>`. `<tag>` is `template-v<x.y.z>`, without leading zeros.

### What the command does

1. **Read the kit from GitHub.** Only when the anchor's `.claude/gates.json` names the kit as its own repository and `origin` is that repository; an app is refused. In a new
   temporary repository it fetches `main` and the tag. A local tag, ref or object counts for nothing: it can be stale or moved.
2. **Judge the tag.** It exists on GitHub, its commit (an annotated tag is peeled) is in the history of `main`, the tree has `.kit/starter.json`,
   and `TEMPLATE_VERSION` and the newest release in `docs/template-changelog.md` both equal its version (ADR 0094 point 1).
3. **Assemble.** The commit is checked out into the temporary directory and assembled by the code that runs, with `repo` pointed there and with the tag and its commit, or as a trial with the SHA. Nothing of the tag is executed; it is data.
   The assembler files (the list `ASSEMBLER_FILES`: `starter-assemble.mjs` and everything it imports) must equal those of the commit, so that the tag and its commit reproduce the tree, card included (app-knows-its-kit). When
   they differ, the refusal says to run it from a worktree on that commit, by the SHA read from GitHub and after a fetch, never by a local tag. The files there equal their merge-base, so the anchor
   check passes. A trial of a commit that is not on `main` and changes the assembler is not possible: such code is not trusted yet.
4. **Make the commit.** Tree = exactly the assembly, added with `--force` so a `.gitignore` in it hides nothing; the executable bit is kept. Parent = `main` of the starter. So a
   file that is no longer in the assembly disappears by itself. Name `kit release`, address `kit-release@example.invalid`, both dates that of the kit commit: the same
   tag on the same parent always gives the same SHA.
5. **Look where the release stands** (first match counts):

   | State of the starter | Outcome |
   |---|---|
   | The tag is there, its peeled commit is in the history of `main` and its tree equals the assembly | released: exit 0, no write |
   | The tag is there, otherwise | refused: another tree, or a commit outside `main` |
   | The tree of `main` equals the assembly | the tag step (below); no write |
   | `TEMPLATE_VERSION` on `main` is equal, higher or unreadable | refused: landed with another tree, or an older release |
   | `release/<tag>` is there with another commit | refused; the owner deletes it, then again |
   | `release/<tag>` is there with this commit | no push; go on |
   | Otherwise | push |

6. **Open the PR**, or give the one already open. The branch on GitHub is read back first and must be the commit.

The second run with the same tag is therefore also the check after landing, and the third (after tagging) the check of the tag. No separate form is needed.
The ticket says that the command refuses a tag that already has a release: it makes no second one, and it reports the good state as a success.

**Isolation.** Git calls that make or read trees run without any `GIT_*` variable of the caller, without global and system configuration, and with hooks, fsmonitor, replace refs and
grafts off. Network calls keep the caller's credentials, URL rewriting and certificate settings (the cloud needs them) but no variable that points at a repository, index or object
directory, no hooks, and no terminal prompt. The temporary directory goes at the end, except after a trial.

**Trial run.** `--trial <sha>` takes any commit that is on GitHub in the kit, does steps 1, 3 and 4 without the rules on tag and version, compares with `main` of the starter and
keeps its temporary directory. It makes no push and no `gh` call. Use: after the release PR has landed and before the tag, because a tag cannot be taken back.
The card in its tree has no tag, so that tree differs from the release in this one file.

**`.kit/` in the release.** `plan()` adds the entries of `releaseFiles(repo)` in `starter-release-notes.mjs`: a list of `{ from, to, text }` for files that the
assembly derives, which a later ticket (58) extends. `plan()` itself adds `.kit/classes.json`, and `assemble()` writes `.kit/owned.json` (app-knows-its-kit). A file that stands in the kit as it is, such as the list of 57, goes through `files` in the manifest.
`releaseFiles` gives one entry, `.kit/release-notes.md`, class `kit`: the heading `# Release notes of the kit` and, verbatim and newest first, every section of `docs/template-changelog.md` with a
version above `0.4.0`. Older releases have no starter, and their steps describe the old merge route. Without a changelog (test fixtures) there is no entry. Because the assembly itself writes it, and the card and the classes of
app-knows-its-kit, `assemble()` with the tag and its commit reproduces the released tree.

### Output

One line of at most 512 bytes (`run` in `github-rest.mjs`), exit 0:

- PR opened or already open: `PR #<n> <url>`
- Landed: `<tag> landed as <sha>, equal to the assembly. The owner tags it: <link>`, with `<link>` = `https://github.com/BramLambertJansen/app-starter/releases/new?tag=<tag>&target=<sha>&title=<tag>`
- Tagged: `<tag> is released: the tag in the starter is on main (<sha>) and equal to the assembly`
- Trial: `trial of <sha>: <a> added, <c> changed, <d> deleted against the starter; tree <dir>/tree, diff <dir>/release.diff`

### Commit and PR

Commit message and PR title: `chore: release <tag>`. PR text, verbatim:

````text
Assembled from BramLambertJansen/template <tag> (commit <sha>). It replaces the whole content. Nobody edits this repository by hand: a repair goes into the kit.

## After landing

1. The owner squashes and merges when the checks are green.
2. The main session runs `pnpm starter:release <tag>` again in the kit. It compares the landed commit with the assembly and only when they are equal gives the link that puts the tag `<tag>` on it.

## Files

<a> added, <c> changed, <d> deleted.

Added:
<fenced list>

Deleted:
<fenced list>

## Release notes

<fenced section of this release>
````

- An empty list reads `none`. A list shows at most 100 paths and then `and <n> more`.
- Paths and notes stand in a fence that is longer than any run of backticks inside (`fenced()` and `list()` of `scripts/kit/kit-pr-text.mjs`, shared with [kit-update-text](kit-update-text.md)). Outside a fence GitHub would link `#123` to a PR of the starter, notify an `@name` and close
  an issue on `Closes #…`.
- The whole text is at most 60,000 characters (GitHub refuses above 65,536). Only the notes are cut, at the end of a line, followed below the fence by `Cut here; the whole text is in .kit/release-notes.md.`

### The tag step

The link opens GitHub's form for a new release with the tag and the commit filled in; "Publish release" makes a lightweight tag (so ADR 0094 no longer asks for an annotated one). GitHub documents
`target` for a branch; that it takes a full SHA is not proven here. So: the owner looks before clicking whether Target shows the first characters of the SHA, and the main session then
runs the command again, which reads the tag back. The first time this happens **before** the ruleset for tags is switched on, so a wrong tag can still be deleted. Fallback, owner only, in
`docs/operations/kit-release.md`:

<!-- terminal: eigenaar -->
```sh
git clone https://github.com/BramLambertJansen/app-starter.git app-starter-tag
git -C app-starter-tag tag <tag> <sha>
git -C app-starter-tag push origin refs/tags/<tag>
```

### Role gate

A row in `KIT_SCRIPTS` with `naam` `starter`, `woord` `starter:release`, `basisnaam` `starter-release`, `document: true` (this spec has that name) and `vertrouwd: 'kit'`; `starter` also joins `EIGEN_REPO`,
so the role gate refuses it when `origin` is not the repository that the anchor names. Messages, verbatim:

- subagent: `Only the main session releases to the starter via pnpm starter:release (ADR 0130)`
- form: ``The starter release runs only as exactly `pnpm starter:release template-v<x.y.z>` or `pnpm starter:release --trial <40-character SHA>` (ADR 0130)``
- branch fallback, for both forms: `Run it in a worktree on main: git fetch origin main, then git worktree add --detach <dir> origin/main; set it up as in docs/operations/kit-release.md.`

## Acceptance criteria

Every script test runs offline: local bare repositories under the names of the kit and the starter, reached through URL rewriting, and a fake `gh`.

- **starter-release/AC-1** (risk) — Given a released tag and a starter without it, then the command pushes exactly one ref, `refs/heads/release/<tag>`, without force, whose commit has the starter's
  `main` as only parent and as tree the assembly, executable bits included; it opens one PR on `main` and prints only `PR #<n> <url>`; `main` and the tags of the starter are unchanged.
  Test: `test/scripts/starter-release.test.ts`
- **starter-release/AC-2** — Given a file on the starter's `main` that is not in the assembly, then it is not in the pushed tree and the PR text lists it under Deleted. Test: `test/scripts/starter-release.test.ts`
- **starter-release/AC-3** — Given an assembled file that the assembled `.gitignore` ignores, then it is in the pushed tree. Test: `test/scripts/starter-release.test.ts`
- **starter-release/AC-4** (risk) — Given a tag of another form, no tag of that name on GitHub while there is one locally, a tag outside the history of `main`, a tag without `.kit/starter.json`
  (`template-v0.4.0`), a tag whose `TEMPLATE_VERSION` is another version, or one whose newest changelog release is, then no push and no `gh` write, the Edge-case line, exit 1; one named test per case. Test: `test/scripts/starter-release-refusals.test.ts`
- **starter-release/AC-5** (risk) — Given a local tag that points to another commit than the tag on GitHub, then the commit on GitHub is released. Test: `test/scripts/starter-release-refusals.test.ts`
- **starter-release/AC-6** (risk) — Given `origin` is another repository than the anchor names, or the anchor names none (an app), or a second repository as extra argument, then nothing is fetched from or pushed to the starter,
  the Edge-case line, exit 1; one named test per case. Test: `test/scripts/starter-release-refusals.test.ts`
- **starter-release/AC-7** — Given a tag whose assembler file differs from the code that runs, and a local tag of that name on another commit, then no push, exit 1 and the Edge-case line with the SHA from GitHub. Test: `test/scripts/starter-release-refusals.test.ts`
- **starter-release/AC-8** — Given `ASSEMBLER_FILES`, then it equals `starter-assemble.mjs` with every file that it reaches through relative imports, read with the TypeScript parser. Test: `test/scripts/starter-release-refusals.test.ts`
- **starter-release/AC-9** (risk) — Given the tag, annotated or lightweight, on a commit in the history of the starter's `main` with the tree of the assembly, also when `main` has moved on, then it writes nothing, prints the Tagged line and exits 0. Test: `test/scripts/starter-release-landed.test.ts`
- **starter-release/AC-10** (risk) — Given `main` of the starter with exactly the assembly, by squash or by merge commit, then it writes nothing and prints the Landed line with the SHA of `main`. Test: `test/scripts/starter-release-landed.test.ts`
- **starter-release/AC-11** (risk) — Given `main` of the starter with the version of the tag and one changed, added, deleted or no longer executable file, then no output holds the link or the word `tags it`, and it exits 1; the same
  for a higher and for an unreadable version on `main`; one named test per case. Test: `test/scripts/starter-release-landed.test.ts`
- **starter-release/AC-12** — Given a second run before landing, then it pushes nothing, opens no second PR and prints the PR that is open; given the branch without a PR, then it opens the PR. Test: `test/scripts/starter-release.test.ts`
- **starter-release/AC-13** (risk) — Given `release/<tag>` on the starter with another commit, then the branch keeps that commit, no PR is opened, the Edge-case line, exit 1. Test: `test/scripts/starter-release.test.ts`
- **starter-release/AC-14** (risk) — Given `--trial <sha>` of a commit without a tag, then no ref in either remote changes, `gh` is not called, nothing changes in the worktree or its `.git`, and the kept directory holds the
  tree and a diff that names an added, a changed and a deleted file. Test: `test/scripts/starter-release-trial.test.ts`
- **starter-release/AC-15** (risk) — Given in the caller's repository or global configuration a `core.hooksPath` with a `pre-push` and a `post-checkout` hook, a `core.fsmonitor`, `core.autocrlf=true`, `commit.gpgSign=true` and a replace ref on
  the tagged commit, and in the environment `GIT_DIR`, `GIT_INDEX_FILE` and `GIT_AUTHOR_NAME`, then no hook or program runs and the pushed SHA equals that of a run without them. Test: `test/scripts/starter-release-isolation.test.ts`
- **starter-release/AC-16** (risk) — Given a tag whose tree holds changed scripts outside `ASSEMBLER_FILES` and a `package.json` with other scripts, then none of its code runs. Test: `test/scripts/starter-release-isolation.test.ts`
- **starter-release/AC-17** — Given the commit and the PR text, then they hold only the texts of "Commit and PR" with the values filled in: no session link, no co-author line, and as author and committer only `kit release`. Test: `test/scripts/starter-release-text.test.ts`
- **starter-release/AC-18** — Given notes of 100,000 characters with a fence of four backticks in them, `#12`, `Closes #12` and `@name`, and 1,000 added files, then the text is at most 60,000 characters, every note and path is inside a closed fence, the
  lists end with `and <n> more` and the cut line is there. Test: `test/scripts/starter-release-text.test.ts`
- **starter-release/AC-19** — Given every outcome of the command, then it writes one line of at most 512 bytes without a response body, a token, a URL with credentials or a stack trace, also when `git` or `gh` prints one.
  Test: `test/scripts/starter-release.test.ts`
- **starter-release/AC-20** — Given a changelog with an Unreleased part and releases `0.6.0`, `0.5.0` and `0.4.0`, then the assembly holds `.kit/release-notes.md`, class `kit`, with the sections `0.6.0` and `0.5.0` verbatim and in that order and nothing of the
  other two; without a changelog it has no such file, and a changelog that is a link, also a dangling one, stops the assembly. Test: `test/scripts/starter-release-notes.test.ts`
- **starter-release/AC-21** (risk) — Given the main session under the anchor check of github-route/AC-2, then the role gate allows exactly the two forms; one named test per case for the rest: another form (extra word, other tag form, short SHA, pipe, `node scripts/kit/starter-release.mjs`)
  gets the form message, every subagent the subagent message, an `origin` that is not the anchor's repository the existing `EIGEN_REPO` refusal, and a branch that changes a checked file the branch fallback, whose `git worktree add` form the role gate does not refuse to the main session. Test: `test/hooks/role-gate-starter-release.test.ts`
- **starter-release/AC-22** (risk) — Given a checkout whose `origin` is the starter while the anchor names the kit, then `pr:create`, `pr:reply` and `pr:merge` make no write and refuse with `<script>: origin is not the repository that .claude/gates.json on main names`; and no file under `scripts/` or `rails/` except
  `scripts/kit/starter-release.mjs` and `scripts/kit/kit-card.mjs` names `BramLambertJansen/app-starter`. Test: `test/scripts/starter-release-boundary.test.ts`
- **starter-release/AC-23** (risk) — Given `.claude/settings.json`, then `excludedCommands` holds `pnpm starter:release *` and neither `allow` nor `ask` names it; the assembly holds no `starter-release` file and
  its `package.json` and settings do not name the command. Test: `test/rails/starter-release-settings.test.ts`
- **starter-release/AC-24** (risk) — Given `scripts/kit/starter-tags-ruleset.json`, then it is an active ruleset on tags, for `refs/tags/template-v*`, with the rules `update` and `deletion` and no bypass, and it is not in the assembly. The tests of AC-23 and this one that assemble use the shared condition of AC-25. Test: `test/rails/starter-release-settings.test.ts`
- **starter-release/AC-25** — Given a `.claude/gates.json` without its own repository (an app), then no test assembles the real repository: each returns at once and is not skipped, because CI refuses a skipped test ([ADR 0088](../adr/0088-tests-naar-vermogen.md)); given the kit, then it runs. Test: `test/scripts/starter-tests-in-app.test.ts`
- **starter-release/AC-26** — Given the eleven test files under "Tests in an app", a list measured by running them, then the scan of AC-25 for a call of `plan`, `assemble` or `manifestFiles` on the real root finds each of them, and each uses the shared condition. A file
  outside the list needs no entry: AC-25 holds it as soon as the scan finds it. Only `test/scripts/starter-manifest.test.ts` keeps passing without the condition. Test: `test/scripts/starter-tests-in-app.test.ts`
- **starter-release/AC-27** — Given the docs, then `docs/operations/kit-release.md` holds the steps of a release with the two owner tags by a filled-in GitHub link, reading `release.diff` before the first, the check after each, the git fallback and the set-up of a worktree for the fallback (`node scripts/kit/worktree-install.mjs`, and the owner's trust of `mise.toml`); the card `docs/operations/recepten.md` has a row per form; and
  `docs/how-it-works.md` and `docs/nieuwe-app.md` name the command and link to that page. Test: `test/docs/starter-release-docs.test.ts`
- **starter-release/AC-28** (risk) — Given the tag in the starter on a commit of `main` with another tree than the assembly, then it writes nothing, the Edge-case line, exit 1. Test: `test/scripts/starter-release-landed.test.ts`
- **starter-release/AC-29** (risk) — Given the tag in the starter on the commit of the release branch, whose tree equals the assembly, while `main` got the same tree by squash, then it writes nothing, the Edge-case line that the commit is not on `main`, exit 1. Test: `test/scripts/starter-release-landed.test.ts`
- **starter-release/AC-30** — Given a trial of a commit with another assembler, then exit 1 with the line for a commit in the history of `main`, and with the other line for a commit outside it; one named test per case. Test: `test/scripts/starter-release-trial.test.ts`
- **starter-release/AC-31** — Given a kit that cannot be reached, a starter that cannot be reached, or a git call that passes its time limit (the test gives a short one), then nothing is written, `cannot read <repository>` with the right name, exit 1; one named test per case. Test: `test/scripts/starter-release-refusals.test.ts`
- **starter-release/AC-32** — Given `--trial` with a SHA that is only local, then nothing is written, the Edge-case line, exit 1. Test: `test/scripts/starter-release-trial.test.ts`
- **starter-release/AC-33** — Given a tag whose manifest leaves a file without a class, then nothing is pushed, `the assembly refuses:` with the message of the assembler, exit 1. Test: `test/scripts/starter-release-refusals.test.ts`
- **starter-release/AC-34** — Given a starter that refuses the push, then no PR is opened, `the push of release/<tag> failed`, exit 1. Test: `test/scripts/starter-release-refusals.test.ts`
- **starter-release/AC-35** (risk) — Given `origin` in each form of the table under Integration, with and without `.git`, then the starter's URL is the one in that table; and a release with the form `git@github.com:<owner>/<repo>.git` pushes to the starter. Test: `test/scripts/starter-release-url.test.ts`
- **starter-release/AC-36** (risk) — Given a PR in the starter that meets every condition of `starter/scripts/kit/pr-merge.mjs` and touches no owner path, with head branch `release/template-v0.5.0`, then that script gives the reason under "Roles and who sees what" and does not land it; the same PR
  from `feat/release-notes` has no reason, and one without a readable head branch gives `the head branch of the PR cannot be read`. Test: `test/starter/landing-release.test.ts`

### Tests in an app

Measured on 24 December 2026 in a copy of the kit with one own `e2e/orders.spec.ts` (example) and one own `test/api/orders.int.test.ts` (example): 18 failures in 11 files, all `"classes" gives no class`. An app from `pnpm app:init` keeps these files:

- `test/rails/`: `build-design-skill`, `deliver-starter`, `shared-skills`, `sharper-reviewer`, `skill-credit`, `skill-trial`, `tdd-skill`
- `test/scripts/`: `starter-assemble`, `starter-classes`, `starter-started-scripts`, `starter-versions`

Only the tests that assemble the real repository start with `if (!inTemplate(…)) return;` (`scripts/kit/template-release.mjs`), as `gate-push.test.ts` already does; tests on a fixture keep running. A skip would be red in the CI of an app (ADR 0088),
and `check:new-resource` shows that on an app copy. Vitest runs the body of a `describe` while collecting, so `starter-classes` and `starter-started-scripts`, which assemble while collecting, move that call into the tests or behind the condition. In the kit a new file without a class stays red.

## Edge cases

Every line starts with `starter:release: ` and goes to stderr.

| Situation | Behaviour | Error code |
|---|---|---|
| Wrong arguments, or a tag of another form | `usage: pnpm starter:release template-v<x.y.z> \| --trial <40-character SHA>` | exit 1 |
| Run in an app, or `origin` is another repository | `only in the kit, with its own origin` | exit 1 |
| Kit or starter cannot be read, or the time is up | `cannot read <repository>` | exit 1 |
| Not a tag on GitHub | `<tag> is not a tag of BramLambertJansen/template on GitHub` | exit 1 |
| Tag outside `main` | `<tag> is not in the history of main` | exit 1 |
| Trial commit not on GitHub | `<sha> is not a commit of BramLambertJansen/template on GitHub` | exit 1 |
| No `.kit/starter.json` | `<tag> has no starter; the first release with one comes after template-v0.4.0` | exit 1 |
| Version differs | `<tag> is not a release: TEMPLATE_VERSION is <x>, the newest release in the changelog <y>` | exit 1 |
| Assembler differs, commit in the history of `main` (a tag, or a trial) | `<file> differs from <tag or SHA>; run it in a worktree there: git fetch origin main, then git worktree add --detach <dir> <sha>` | exit 1 |
| Assembler differs, trial of a commit outside `main` | `<file> differs from <sha>, which is not on main: a trial is possible after landing; its tree alone: node scripts/kit/starter-assemble.mjs <dir> --trial in a checkout of it` | exit 1 |
| The kit tag moved after its release to another commit, also one with the same files | refused as another tree, because the card names the commit (app-knows-its-kit/AC-25 and AC-26) | exit 1 |
| The assembly refuses | `the assembly refuses: <message of AssembleError>` | exit 1 |
| Tag there, another tree or on no commit | `<tag> in the starter holds another tree than the assembly; a release tag never moves: make a new release` | exit 1 |
| Tag there, equal tree, commit not on `main` | `<tag> in the starter is on <sha>, which is not in the history of its main; a release tag never moves: make a new release` | exit 1 |
| Same version on `main`, another tree | `main of the starter has <version> with another tree than the assembly (<n> files); do not tag it: make a new release` | exit 1 |
| Higher or unreadable version on `main` | `main of the starter has version <version or unreadable>; an older release does not go over it` | exit 1 |
| Branch with another commit | `release/<tag> in the starter is another commit; the owner closes its PR and deletes the branch, then run this again` | exit 1 |
| Branch cannot be read back after the push | `release/<tag> is pushed but cannot be read back yet; run this again` | exit 1 |
| Push refused | `the push of release/<tag> failed` | exit 1 |
| `main` of the starter moves while the PR is open | the squash can hold another tree; the run after landing refuses the tag step | exit 1 |
| Someone edited the starter by hand | the next release puts the assembly back; the PR shows it as a change. `check:kit` is red until then | — |
| A release landed there but was never tagged, and the next one landed | it gets no tag; an app takes the newest tag, which holds its notes too | — |
| The kit tag stands on a later commit of `main` with the same version | it is released as it stands; the notes lack the later changes, which come with the next release | — |

**Undo.** Before landing: the owner closes the PR and deletes the branch. After landing, before the tag: no app takes a commit without a tag, so a new kit release repairs it. After the tag: only a new release.

## Also affects

- Rules: `docs/framework.md` R-SEC-09, R-ROLE-10 and R-TOOL-02 name `pnpm starter:release` and ADR 0130. No rule changes about landing or tagging (R-REPO-01).
- ADR 0120 (`Revised:`, point 5) and ADR 0094 (`Revised:`, points 1 and 4); [template-release](template-release.md), "Release", no longer says annotated.
- Code: `scripts/kit/starter-assemble.mjs` (one line in `plan()`), `.kit/starter.json` (one class entry; PR #1729 and ticket 51 change it too), `rails/hooks/lib/role-gate.mjs`, `scripts/kit/pr-merge.mjs` (reads its repository as `pr:create` does, so it refuses a foreign `origin`), `package.json`, `.claude/settings.json` (Edit by the main session with the owner's
  approval), `.claude/gates.json` with `.github/CODEOWNERS` (the two new scripts and the ruleset file as owner paths, like `pr-create.mjs`).
- Starter: `starter/scripts/kit/pr-merge.mjs`, one condition in `prReasons`, and one line under "The merge script" in `starter/docs/landing-boundary.md`. PR #1729 changes both files too.
- Tests that change with the behaviour: `RUNNER` in `test/rails/claude-sandbox-workflow.test.ts` gets `pnpm starter:release *` directly after `pnpm issue:lesson *`, at the same place in `.claude/settings.json` and in the fixture; `CLOUDROUTE` and
  `RETRO_ROUTE` stay, because the last two entries of `excludedCommands` must remain the two `node` ones. Also the count of overlaid files and the class list in `starter-assemble` and `starter-classes`, the settings fixture `test/rails/fixtures/claude-sandbox-workflow/boundaries.json`, and the eleven files above; the fixtures of `pr-merge-verdict` (an anchor with `gates.json`) and `landing-boundary` (a `head.ref`).
- Docs: `docs/operations/kit-release.md` (new), `docs/plans/backlog/app-updates.md` §13 (OV-1), `docs/operations/recepten.md`, `docs/how-it-works.md`, `docs/nieuwe-app.md`, ticket 63, a changelog fragment.
- Checks touched: `pnpm ratchet` (`docs:recept-rolhek` for the card, the AC coverage). Not touched: `check:migrations`, `check:secdef`, `test:db`, `test/security/resources.ts`.

## Out of scope

- Adopted extensions (57), replaced migrations (58), `kit:update` (59), the notice of a release (60).
- Landing or tagging by the agent, in either repository; a workflow or token that releases by itself.
- A line in `renovate.json` that names the starter: the file ships to every app. Renovate goes off by not selecting the repository.

## Test plan

1. Stubs of the two new modules with their final signatures, then the tester's ACs marked risk, then the build.
2. The PR is opened through the branch fallback of `pr:create` (it changes `scripts/` and `rails/`).
3. **After landing, one time, owner, clicks.** The main session gives each step with its link and checks it with a read:

   | Step | Where | Check |
   |---|---|---|
   | Make it public | app-starter, Settings, General, Danger Zone | `private` is false in `repos/BramLambertJansen/app-starter` |
   | Template repository on | Settings, General | `is_template` is true |
   | Ruleset for `main` | Settings, Rules, Rulesets, Import a ruleset: `starter/github/ruleset.json` | `repos/…/rules/branches/main` lists `pull_request` and the required checks. If the import refuses the file: `node starter/scripts/github-ruleset.mjs BramLambertJansen/app-starter`. Done on 25 December 2026; never import it again, because it now holds `check:kit`: that one is added by hand (`docs/operations/kit-release.md`) |
   | Renovate off | the Renovate app on GitHub, Configure, Repository access: only selected repositories, without app-starter | the owner reads it there. An agent cannot read it; that no Renovate PR or issue appears is only a hint |
   | Ruleset for tags, **after** the first tag is checked | Import a ruleset: `scripts/kit/starter-tags-ruleset.json` | `repos/…/rulesets` lists it as active with target `tag` |

4. **First real release** (after this PR, with the next kit release): a trial on the landed release commit, the kit tag, the command, green checks in the starter, landing, the command, the tag, the command.
   Its three output lines go into the PR that ticks ticket 63. Until then the ticket stays open: only this run proves the push, the link and the import on GitHub.

## Open questions

- **OV-1 ✅ decided** — Only the release notes above `0.4.0` ship: no starter app can be older, and the old steps describe a merge route that such an app does not have. Choice of the main session on the architect's recommendation, 24 December 2026, not a decision of the
  owner; the PR names it and it is easy to change later.
- **OV-2 ✅ decided** — A lightweight tag is enough for a release: a GitHub release page makes no other kind, `template-v0.3.0` and `template-v0.4.0` are lightweight already, and the ruleset protects both kinds. Same standing as OV-1.
- **OV-3 ✅ decided** — One command that makes the PR; the agent only pushes a release branch and opens the PR; the owner lands and tags; owner steps are clicks where possible (owner, 24 December 2026).
