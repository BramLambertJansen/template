---
status: approved # #801
namespace: template-release
---

# Template release as the unit of an update, changelog fragments and `pnpm template:status`

## Goal

An app updates to a tagged template release instead of to `template/main`, sees with one read-only command which releases and "When updating" notes are still open, and PRs in the template no longer collide on `docs/template-changelog.md`.

## Roles and who sees what

No route, permission or screen. It affects whoever releases the template (owner and main session), whoever updates an app (owner or agent) and every template PR (a fragment instead of a line in the changelog).

## The problem

- **Updates follow no release (F3).** `TEMPLATE_VERSION` (`src/core/shared/template-version.ts`) is at `0.1.0`, while under `## [Unreleased]` in `docs/template-changelog.md` there are dozens of changes, some with "When updating". The procedure in `docs/nieuwe-app.md` merges `template/main`; after the merge the app names the same version as before, so at the next update it does not see which notes it has already carried out.
- **Conflict hotspot (F8).** Every template PR adds a line at the top of the same sections of `docs/template-changelog.md`; two open PRs almost always conflict there (twice on 2026-11-18).
- **Notes without a fixed place.** "Bij een update" now mostly sits in the middle of a list item, sometimes in its own section; a script cannot reliably find them per release.

## Design

Follows the owner's decisions on OV-1 through OV-8 (2026-11-18).

- **Release.** A release is a commit on `main` of the template with a release heading `## [x.y.z] - JJJJ-MM-DD` in `docs/template-changelog.md`, `TEMPLATE_VERSION` equal to `x.y.z` (the test of release-versie/AC-1 still applies) and a tag (annotated or lightweight, ADR 0130) `template-vx.y.z` on that commit. Version scheme: semver in the `0.x` series, minor for a release with at least one "When updating" note, otherwise patch; `1.0.0` only on a separate decision (OV-1). The owner tags, on GitHub or by hand, after the merge of the release PR, on the squash commit of that PR on `main` (OV-2); the agent does not tag, as with `v0.1.0` (spec release-versie, "The tag"). A release tag is immutable: moving it or setting it again is not allowed; you fix a mistake with a new release. `v0.1.0` stays; the owner sets `template-v0.1.0` on the same commit, so that every release has one name form (OV-3).
- **Why `template-v`.** An app can tag its own production releases as `v*` (R-REL-01 demands a release tag for production, but prescribes no form). With the same form a fetched template tag could collide with an app tag; with the prefix it cannot.
- **Changelog fragments.** A template PR with a change that a user or app notices adds a fragment in `docs/template-changelog.d/` (OV-4). The name is the branch name in lower case, with every character outside `[a-z0-9-]` replaced by `-` (`docs/spec-template-release` becomes `docs-spec-template-release.md`, `chore/template-release-0.3.0` becomes `chore-template-release-0-3-0.md`, `dependabot/npm_and_yarn/vite-7.1.2` becomes `dependabot-npm-and-yarn-vite-7-1-2.md`). A fragment has one `soort`; if a PR has items of more than one kind, it adds a fragment per kind with suffix `-2`, `-3` (`docs-spec-template-release-2.md`). Form:

  ```markdown
  ---
  soort: toegevoegd
  ---

  - <wat verandert, met spec en pad>

  ### Bij een update

  - <wat een app moet doen, zelfstandig leesbaar>
  ```

  `soort` is one of `toegevoegd`, `gewijzigd`, `opgelost`, `verwijderd`, `documentatie`. Then at least one list item; the only heading allowed is `### Bij een update`, with at least one list item under it. `docs/template-changelog.d/README.md` explains the form and is not a fragment.
- **`[Unreleased]` stays, but empty.** The heading `## [Unreleased]` stays the first heading (release-versie/AC-1) with only the sentence "Nog niet uitgebrachte wijzigingen staan als fragment in `docs/template-changelog.d/`." A list item or `###` heading under it is red (AC-5); that way a PR that follows the old pattern sees right away where the line has to go.
- **Recognizing the template.** `template:release`, `template:status` and `driftVanRepo` recognize the template with `onderhoudVan` from `rails/hooks/lib/padtabel.mjs` (without imports, meant as a shared parser) on the value of `onderhoud` in the parsed `.claude/gates.json`: if it returns `undefined`, it is not the template. On an invalid form `onderhoudVan` throws; `template:release` and `template:status` then stop with exit 1 and that message, as check-docs (`docs:gates:onderhoud`) already checks the form strictly. `driftVanRepo` stays advisory and counts a missing, unreadable or invalid file as `template: false`. No new parser is added. The existing parsings (`isTemplateRepo` in `scripts/kit/check-core.mjs`, `isTemplate` in `scripts/kit/check-migrations.mjs`, `onderhoudRepo` in `scripts/kit/leerpunt-check.mjs`) stay unchanged; merging them is out of scope for this spec.
- **Release headings, one parsing.** `scripts/kit/template-release.mjs` exports `releasesUit(changelog)`: the releases under `## [Unreleased]` in the order of the list, each `{ versie, datum, notities }` (`notities`: the list items under `### Bij een update` of that release, as text). The function throws with the same messages as `latestRelease` in `test/scripts/template-version.test.ts` does now ("the first heading is not …", "no release heading …", "release heading without the form …"). `template:release`, `template:status` and the test of release-versie/AC-1 all three use this function; `latestRelease` in the test becomes `releasesUit(changelog)[0].versie`, with the same expectations. The script runs its CLI only when it is called itself (like `scripts/kit/check-docs-drift.mjs`), so that importing it does nothing.
- **`pnpm template:release <x.y.z>`** (`scripts/kit/template-release.mjs`), only in the template. The script merges all fragments into a release section directly under the `[Unreleased]` block, with the subheadings `### Added`, `### Changed`, `### Fixed`, `### Removed`, `### Documentation`, `### When updating` in that order (empty ones left out, items in file-name order), sets `TEMPLATE_VERSION` to `x.y.z` and removes the processed fragments. Option `--datum JJJJ-MM-DD`, otherwise today's date. The script does not commit, push or tag. Use: the main session, at the owner's request, makes a release PR (branch `chore/template-release-x.y.z`) with only this change; after the merge the owner tags the squash commit of that PR on `main`.
- **The first release.** The build PR cuts the current `[Unreleased]` off as `## [0.2.0] - <datum>` and sets `TEMPLATE_VERSION` to `0.2.0` (OV-6); that way AC-5 is green from that PR on. The existing items go along unchanged, plus an item for this change itself; every "Bij een update" sentence from a list item under `[Unreleased]` also appears as a self-contained list item under `### Bij een update` of `0.2.0`. The section `[0.1.0]` stays unchanged, including its sentence "De template heeft nog geen releaseversies …": a released release does not change. That is one-off manual work in the diff, checked by the reviewer, not a lasting test. After the merge the owner tags the squash commit of the build PR on `main` as `template-v0.2.0`. Fragments that reach `main` before that merge go into the next release.
- **`pnpm template:status`** (`scripts/kit/template-status.mjs` (withdrawn); the command left with ADR 0133), read-only: no fetch, no network, no write in the worktree or `.git`; it reads the worktree and local refs. Exit code 0 if it can report something (also when the app is behind: the check is advisory, ST-12); 1 only if the template ref or `.claude/gates.json` is unreadable, or `onderhoud` has an invalid form.
  - **In an app** it reads `TEMPLATE_VERSION` from the worktree, the releases with `releasesUit` from `refs/remotes/template/main:docs/template-changelog.md` and the local tags `refs/tags/template-v*`. It reports the app's version, the newest release, every newer release in ascending version with its notes, a release without a tag, and an app that has template commits after its release that are in no release. If `template-v<TEMPLATE_VERSION van de app>` is missing locally, that last check cannot be computed: it then reports only the missing tag for that version and skips the warning about template commits. It does not read tags `v*`.
  - **In the template** it reports `TEMPLATE_VERSION`, whether `template-v<TEMPLATE_VERSION>` exists locally, and the number of fragments waiting for a release, and how many of them with "Bij een update".
- **Update procedure.** "Een template-update binnenhalen" in `docs/operations/template-app.md` merges a tag; `template/main` no longer appears in the steps as the source of the merge or the names:
  1. `git fetch --no-tags template main` and `git fetch --no-tags template 'refs/tags/template-v*:refs/tags/template-v*'`. The explicit `--no-tags` does not bring along `v*` tags of the template, which can collide with app tags; without `+` in the refspec the fetch fails if the template had moved a tag, instead of silently bringing in other content under the same version. No `git config`: the procedure does not write the git configuration.
  2. Read the open releases and notes. If the app has `pnpm template:status` (its `TEMPLATE_VERSION` is `0.2.0` or higher), with that. If it does not have it yet (its `TEMPLATE_VERSION` is lower than `0.2.0`), read the notes per release above its version with `git show template-v<x.y.z>:docs/template-changelog.md`; after the merge of `template-v0.2.0` or later the command exists.
  3. branch `chore/template-v<x.y.z>` from `origin/main`, `git merge --no-edit template-v<x.y.z>` (the newest release; you skip intermediate releases in the merge, not in the notes);
  4. resolve conflicts as now, with core and `docs/template` from the tag: `git checkout template-v<x.y.z> -- src/core docs/template`;
  5. carry out the notes of every open release, in ascending version.

  The steps after that (install, migrations, gates, push, merge commit, ruleset) stay, with the PR title `chore: template-update template-v<x.y.z>`. In the error table the fix for `check-core` becomes `git checkout template-v<x.y.z> -- src/core docs/template`, and the cause "no real merge of a `template-v` tag". If the conflict step took core from `template/main` while that already holds commits after the tag, core in the merge is not equal to the second parent and `check-core` turns red (ADR 0040 point 16); that is why the procedure names the tag everywhere. `check-core` itself keeps working without a code change: a tag of the template is on `main` of the template, so the second parent is an ancestor of `template/main`. `check:migrations` reads the template ref as now; the rows for `check:migrations` in the error table stay (`git fetch --no-tags template main` instead of `git fetch template main`).
- **Missing fragment** (OV-5). `check:docs-drift` warns in the template (not in an app) when a PR changes a path outside `docs/` and `test/` that is not a test file (the same `TEST` regex as now) and is not generated (the same `GEGENEREERD` set), without a file in `docs/template-changelog.d/`. Never a block, like the existing warning; the reviewer judges whether an app notices it. Form: `driftWaarschuwing(paden, { template = false } = {})`; the default is app behavior, so that existing calls and tests stay unchanged. `driftVanRepo` determines `template` as under "Recognizing the template". If both warnings apply, the function joins them with `; ` (the one about `src/` first) and the exit code stays 0.

## Data changes (with grants)

n/a — no table or migration; the spec touches only scripts, `docs/template-changelog.md`, the fragments in
`docs/template-changelog.d/` and git tags.

## Routes and error codes

n/a — no API route, permission or error code; `template:release` and `template:status` are scripts with exit codes
(see Reuse and UX).

## Integration

n/a — no external service; `template:status` reads only the worktree and local refs, the update procedure fetches the
template with git (see Design).

## Copy the shape of

- `scripts/kit/check-migrations.mjs` with `test/rails/check-migrations.test.ts`: a pure function plus fixture repos. You do not copy the recognition of the template: that comes from `onderhoudVan` (see Design, "Recognizing the template").
- `scripts/kit/check-core.mjs`: reading the template ref and failing closed with the fix command in the message.
- `test/scripts/template-version.test.ts`: the messages for an invalid release heading, which `releasesUit` takes over.
- `scripts/kit/check-docs-drift.mjs` with `test/rails/check-docs-drift-template-changelog.test.ts`: a warning that never blocks, and a CLI that runs only when the script is called itself.
- `scripts/kit/check-docs.mjs`: a rule with its own message code per file.

## Reuse and UX

No screens. Output of `pnpm template:status`, verbatim (`<…>` is filled in; lines without content drop out):

In an app:

```
Template version of this app: <versie>
Latest release: <versie> (template-v<versie>, <datum>)
Up to date: no pending releases.
```

or, when behind, instead of the line "Up to date: …":

```
Pending releases: <versie>, <versie>

When updating to <versie>:
- <notitie>
When updating to <versie>: no notes.
```

Warnings, each on its own line after the rest:

- `Note: release <versie> is in the changelog of template/main, but the tag template-v<versie> is missing locally; fetch the tags (step 1 of "Een template-update binnenhalen") or wait for the owner's tag.`
- `Note: this app holds template commits after template-v<versie> that are in no release; their notes are not in a release yet.`

Errors (exit 1):

- `✗ template:status: refs/remotes/template/main cannot be read; fetch the template with git fetch --no-tags template main`
- `✗ template:status: <melding van onderhoudVan of de JSON-fout>` for an unreadable `.claude/gates.json` or an invalid form of `onderhoud`; `template:release` uses the same form with `✗ template:release:`.

In the template:

```
Template version: <versie>
Tag: template-v<versie> (present locally)
Waiting for a release: <n> fragments, of which <m> with "When updating".
```

with `Tag: template-v<versie> is missing locally; the owner tags the squash commit of the release PR on main.` when the tag is missing.

Warning of `check:docs-drift`: `no changelog fragment in docs/template-changelog.d/; add one if an app or a user would notice this change`. Together with the existing warning: `<existing warning about src/>; no changelog fragment in docs/template-changelog.d/; …`.

## Acceptance criteria

Existing tests stay green (a precondition, not a criterion of its own); release-versie/AC-1 through AC-3 keep applying unchanged, also now that AC-1 parses through `releasesUit`.

- **template-release/AC-1** — `check-docs` accepts a valid fragment. Red with `docs:changelog-fragment:<bestand>` and the reason for: a missing or unknown `soort`; no list item; a heading other than `### Bij een update`; `### Bij een update` without a list item; a file name that does not match `^[a-z0-9][a-z0-9-]*\.md$`. `README.md` in the directory is not checked as a fragment. Test: `test/rails/check-docs-changelog-fragment.test.ts`
- **template-release/AC-2** — `template:release 0.3.0 --datum 2026-12-01` in a fixture template with `TEMPLATE_VERSION` `0.2.0` and three fragments (`b.md` added, `a.md` fixed with a note, `c.md` added): the changelog gets, directly under the `[Unreleased]` block, `## [0.3.0] - 2026-12-01` with `### Added` (items of `b`, then `c`), `### Fixed` (`a`) and `### When updating` (the note of `a`), without empty subheadings; the `[Unreleased]` block and older releases are byte-equal; `TEMPLATE_VERSION` is `'0.3.0'`; the three fragments are gone and `README.md` is still there; `releasesUit` on the new list returns as first `{ versie: '0.3.0', datum: '2026-12-01' }` with exactly the note of `a`. Test: `test/scripts/template-release.test.ts`
- **template-release/AC-3** — `template:release` stops with exit 1 and changes no file for: a version that is not semver; a version not higher than `TEMPLATE_VERSION`; only the patch number raised while a fragment has a `### Bij een update` (OV-1); no fragments; an invalid fragment (message as in AC-1); running in an app (no `onderhoud` in `.claude/gates.json`); an `onderhoud` with an invalid form (the message of `onderhoudVan`). Test: `test/scripts/template-release.test.ts`
- **template-release/AC-4** — Withdrawn by ADR 0133 (`template:status` is gone; an app has `kit:update`). Was: `template:status` in a fixture app at `0.3.0`, with `template/main` whose newest release is `0.3.0` and tag `template-v0.3.0` local: exactly "Template version of this app: 0.3.0", "Latest release: 0.3.0 (template-v0.3.0, <datum>)" and "Up to date: no pending releases.", no warning, exit 0. Test: `test/scripts/template-status.test.ts` (withdrawn)
- **template-release/AC-5** — Under `## [Unreleased]` in `docs/template-changelog.md` there is no list item and no `###` heading; a test fails on either, with a message that names `docs/template-changelog.d/`. Test: `test/scripts/template-changelog-unreleased.test.ts`
- **template-release/AC-6** — Withdrawn by ADR 0133 (as AC-4). Was: `template:status` in a fixture app at `0.2.0`, with releases `0.3.0` (one note) and `0.4.0` (no notes) on `template/main` and both tags local: "Pending releases: 0.3.0, 0.4.0", then the note under "When updating to 0.3.0:" and "When updating to 0.4.0: no notes.", exit 0. A note from an older release (`0.2.0` or lower) is not in the output. Test: `test/scripts/template-status.test.ts` (withdrawn)
- **template-release/AC-7** — Withdrawn by ADR 0133 (as AC-4). Was: Same app, tag `template-v0.4.0` missing locally: the output of AC-6 plus the warning about the missing tag for `0.4.0`, exit 0. An app at `0.3.0` whose `HEAD` contains a template commit that comes after `template-v0.3.0` and is in no tag: the warning "templatecommits na template-v0.3.0", exit 0; without such a commit that line is absent. An app at `0.3.0` with release `0.3.0` on `template/main` but without a local tag `template-v0.3.0`: only the warning about the missing tag for `0.3.0`, no warning about template commits, exit 0. A local tag `v0.1.0` that points to a template commit changes the output of none of these cases. Test: `test/scripts/template-status.test.ts` (withdrawn)
- **template-release/AC-8** — Withdrawn by ADR 0133 (as AC-4). Was: Without `refs/remotes/template/main`: the error line about the template ref, exit 1. With `"onderhoud": "kapot"` in `.claude/gates.json`: the error line with the message of `onderhoudVan`, exit 1. In every case of AC-4, AC-6, AC-7 and AC-8, `git for-each-ref` and `git status --porcelain` afterwards are equal to before, also when the remote `template` points to an unreachable URL. Test: `test/scripts/template-status.test.ts` (withdrawn)
- **template-release/AC-9** — Withdrawn by ADR 0133 (`docs/operations/kit-release.md` has the tag step; the waiting notes are the fragments). Was: `template:status` in a fixture template at `0.3.0` with two fragments, one of them with a note: "Template version: 0.3.0", the tag line (present and, in a second case, missing) and "Waiting for a release: 2 fragments, of which 1 with "When updating".", exit 0. Test: `test/scripts/template-status.test.ts` (withdrawn)
- **template-release/AC-10** — `driftWaarschuwing(paden, { template: true })` returns the fragment warning for a changed path outside `docs/` and `test/` without a path under `docs/template-changelog.d/` (e.g. `['package.json']`); no fragment warning if such a path changes along, if only `docs/` or `test/` changes, if only a test file outside `test/` changes (`['src/core/shared/cursor.test.ts']`), or without the option (`driftWaarschuwing(['package.json'])` is `null`, `driftWaarschuwing(['src/api/routes/notes.ts', 'docs/template-changelog.md'])` is `null`). With `{ template: true }` and `['src/api/routes/notes.ts']` it returns both warnings in one string, the one about `src/` first, separated by `; `. `driftVanRepo` on a fixture repo with `onderhoud.repository` in `.claude/gates.json` returns the fragment warning; on the same repo without that key, and with `"onderhoud": "broken"`, it does not. The existing warning about `src/` without docs stays as in release-versie/AC-10; the script still always ends with exit 0. Test: `test/rails/check-docs-drift-fragment.test.ts`

Documentation, checked by the reviewer and not by a test: "Een template-update binnenhalen" in `docs/operations/template-app.md` follows the design (tag instead of `template/main` in the merge, conflict step, branch name, PR title and error table for `check-core`; fetch with `--no-tags` and a refspec without `+`; no `git config`; `git merge --no-edit`) and has no second procedure next to it; step 2 names both sources for the notes: `pnpm template:status` from `0.2.0` on, and `git show template-v<x.y.z>:docs/template-changelog.md` for an app with a lower `TEMPLATE_VERSION`, so that no step uses a command that only arrives with a later step. The head of `docs/template-changelog.md` names fragments, `template:release`, the tag form and that a release tag does not move; `docs/template-changelog.d/README.md` describes the fragment form and the naming rule. After the build `git grep -n -F -e 'git merge template/main'` still gives hits only in historical documents (`docs/reviews/`, built specs and their fixtures, the connection with `-s ours`) and in ADR text with a `Herzien:` line that names 0093; every other hit is a doc the build PR forgot (see "Also affects").

## Edge cases

| Situation | Behavior | Error code |
|---|---|---|
| Release PR merged, owner has not tagged yet | `template:status` in the template reports that the tag is missing; in an app the warning of AC-7. An app waits for the tag | n/a |
| The template moves an already fetched tag (mistake) | The fetch of step 1 fails because the refspec has no `+`; the app merges nothing and reports it to the owner. A release tag is immutable (ADR 0094) | n/a |
| A fragment is merged after `template:release` ran but before the merge of the release PR | After the squash it is in the tagged commit but not in the release; the next release takes it along. Harmless in an app: `template:status` reads no fragments in an app, and `check-docs` accepts it as a valid fragment | n/a |
| Two PRs with the same branch name one after the other | The second fragment gives an add/add conflict on the same file; the PR merges the text | n/a |
| An app skips releases | It merges the newest tag and carries out the notes of every intermediate release, in ascending version (AC-6) | n/a |
| An app merges `template/main` anyway (e.g. an urgent fix before a release) | `check-core` accepts it (ancestor of `template/main`); `template:status` warns that the app has template commits outside a release (AC-7). The notes follow with the next release | n/a |
| App with its own tag `v0.1.0` | The fetch with `--no-tags` does not fetch `v0.1.0` of the template; no collision | n/a |
| App that fetched earlier without `--no-tags` and has `v0.1.0` of the template locally | `template:status` reads no `v*` tags and reports nothing (AC-7). The procedure names the check at step 1: a local `v*` tag that is not in `git ls-remote --tags origin` comes from the template; delete it locally with `git tag -d <tag>` before the app tags itself or uses `git push --tags` | n/a |
| `template-v<TEMPLATE_VERSION van de app>` missing locally (the app merges `template/main` before the tag, or did not fetch the tags) | Only the warning about the missing tag for that version; the check for template commits outside a release lapses until the tag is there (AC-7) | n/a |
| New app, connected to `template/main` while it holds commits after the last release | The connection (`-s ours`) stays on `template/main`; `template:status` warns about template commits outside a release until the app merges the next tag | n/a |
| Fragment name for a branch with capitals, dots or underscores | The naming rule turns them into lower case and `-`, so that the name satisfies AC-1 | n/a |
| App from before this spec (`TEMPLATE_VERSION` `0.1.0`, only `template/main` merged) | It does not have `pnpm template:status` yet; step 2 reads the notes per release above `0.1.0` with `git show template-v<x.y.z>:docs/template-changelog.md`. After the merge of `template-v0.2.0` or later the command exists and shows no open release until the next one | n/a |
| Template PR with only a fragment under `docs/` and a change in `src/` | The fragment counts as a docs change and silences the existing warning "src/ zonder docs", just as a line in the changelog does now (release-versie/AC-10). Deliberate choice: the reviewer judges the docs in every PR | n/a |
| PR that changes only test files, also `src/**/*.test.ts` | No fragment warning (AC-10) | n/a |

## Also affects

- **Critical work** through `package.json` (write `altijdVragen`, decision `besluit-pr` according to `node scripts/kit/feiten.mjs pad package.json`) and through the new ADR: the owner approves the PR. `scripts/**` (`voorReview`, decision owner) and `docs/nieuwe-app.md` (gate) are not critical on their own. In the template the spec, ADR, code and tests of critical work are in one PR (R-WORK-05, ADR 0090): this spec is not merged separately. The main session writes the change in `package.json` with the owner's approval.
- **No risk work** (R-WORK-04): the safeguards of the boundary between core and app (`scripts/kit/check-core.mjs`, `scripts/kit/check-migrations.mjs`) keep their code; only the header line of check-core starts naming the tag. The new scripts only read, or write only worktree files in the template; `check-docs` gets an extra rule that only makes it stricter; `check:docs-drift` stays advisory. No auth, data or trust boundary; the developer writes the tests first. If the build changes code in check-core or check-migrations after all, it becomes risk work with a separate tester before the developer.
- **ADR needed: yes, 0093** (threshold A1: the contract between template and app changes from "merge `template/main`" to "merge a release tag"; A4: revises ADR 0040 point 1, which after the connection names "regular merges" of `template/main`, and ADR 0059 point 5). Content: release as the unit of an update, tag form `template-v`, version scheme semver `0.x`, the owner tags by hand, a release tag is immutable. The ADR comes in the same PR as the build (template: no decision PR, ADR 0090); ADR 0040 and ADR 0059 get a `Herzien:` line that names 0093 (R-CI-05). 0093 is now the next free number; the build checks again with `node scripts/kit/feiten.mjs adr` whether a parallel PR already took it.
- New: `scripts/kit/template-release.mjs` (with `releasesUit`), `scripts/kit/template-status.mjs` (withdrawn), `docs/template-changelog.d/README.md`, tests (see Test plan). Changed: `package.json` (`template:release`, `template:status`), `scripts/kit/check-docs.mjs` (fragment rule), `scripts/kit/check-docs-drift.mjs` (option `template` and fragment warning), the header line of `scripts/kit/check-core.mjs` ("updates komen alleen via `git merge template/main`" starts naming the tag; no code change), `docs/template-changelog.md` (head, `[Unreleased]` sentence and the cut to `0.2.0`), `src/core/shared/template-version.ts` (`0.2.0`), `docs/nieuwe-app.md` (see below).
- Existing test with a changed import (R-TEST-02, reason: this spec moves the parsing to one exported function): `test/scripts/template-version.test.ts` imports `releasesUit` instead of its local `latestRelease`; the expectations and messages stay the same. Otherwise no change expected: `test/rails/check-docs-drift.test.ts` and `test/rails/check-docs-drift-template-changelog.test.ts` call `driftWaarschuwing` without an option and keep testing app behavior; `test/rails/check-core.test.ts`, `test/scripts/template-repo-check-core.test.ts`, `test/rails/check-migrations.test.ts` and `test/scripts/lesson-check.test.ts` stay unchanged, because their scripts stay unchanged.
- Docs that become untrue with the build and go along in the same PR (R-WORK-15; found with `git grep -n -F -e 'template/main'` in the rulebook, `docs/`, `.claude/rules/` and `README.md`):
  - `docs/framework.md` §10 "Template updates to an app" (protected rulebook, owner approval): "Merge a `template-v<x.y.z>` tag on a branch through a PR (R-REPO-04); state and notes with `pnpm template:status`", followed by the existing sentence about the learning loop (label `leerpunt`, ADR 0059; leerlus/AC-9 in `test/rails/deliver-skill-text.test.ts` reads that section). No mirror of this sentence found; mirrors follow according to `check-docs`.
  - `docs/nieuwe-app.md`: the procedure and error table according to Design, plus the sentences at the connection ("de volgende `git merge template/main`" and "Daarna haalt `git merge template/main` alleen nieuwe template-commits binnen"), which start naming the tag; the connection itself (`-s ours template/main`) stays.
  - `docs/operations/st-09-praktijkproef.md` step 4: the app takes over the change through the next `template-v` tag (`git merge --no-edit template-v<x.y.z>`), not through `template/main`; an app at `0.1.0` reads the notes with `git show` (step 2).
  - `.claude/rules/core.md` ("Core-updates in een app via `git merge template/main`"): becomes "through the merge of a `template-v` tag". Path `.claude/**` is `voorReview`: the main session or the owner writes it, not the developer.
  - `README.md` ("Latere updates gaan met `git merge template/main`"): becomes the tag, with a reference to "Een template-update binnenhalen".
  - `docs/roadmap.md`: ST-09 "Work" ("Neem daarna één echte template-update over (`git merge template/main`)") and ST-17 ("bij `git merge template/main` conflicteert") name the tag or a template update.
  - ADR 0040 and ADR 0059 point 5 ("Verspreiden via de bestaande `git merge template/main`"): `Herzien:` line that names 0093 (see ADR above).
  - Spec `template-update` (built): the sentence "`git merge template/main`" under "Procedure" goes along in the build PR (main session), so that two living specs do not contradict each other. Spec `release-versie` (built): unchanged; "The tag" there (`v0.1.0`) stays historically correct.
  - Stay unchanged, because they stay historically or mechanically correct: `docs/reviews/`, `docs/operations/agent-doorloop.md` (check-core uses `template/main` as reference), `.claude/skills/opleveren/SKILL.md` (withdrawn) (`git merge-base HEAD template/main` as template base in a lesson: stays correct, because a tag is on `template/main`), and the built specs `app-agentregels` and `app-padtabel` with their fixtures (`test/scripts/app-agentregels-merge.test.ts` (withdrawn), `test/scripts/app-path-table-merge.test.ts`), which test the merging itself; a tag merges the same tree.
- `.claude/settings.json` (OV-8): the owner adds an allow rule for `pnpm template:status`; not the developer or the main session through the Bash sandbox. Not in this PR: `.github/workflows/` (no tag workflow, OV-2).
- Roadmap (OV-7): ST-09 gets a progress line at the build (release as the update unit, version scheme semver `0.x` decided, advisory `template:status`); ST-12 stays under Parked with its "Done when" (provenance at `app:init`, fixture for a missing upgrade precondition, build metadata), and the sentence "er is nog geen afgesproken versieschema en een update volgt nog `template/main`" in ST-12 is updated to the new state. The open point (1) "organise the CHANGELOG properly" under "Open from that round" gets the PR number of the build PR (the cut to `0.2.0`); the review per section that is also there stays open. `pnpm check:roadmap` stays green.
- Changelog: the item of the build PR goes directly into `0.2.0`, with under "Bij een update": from now on fetch with `--no-tags` and merge a `template-v` tag; run `pnpm template:status` (from `0.2.0` on).

## Out of scope

A workflow that tags or creates a GitHub Release; a release branch or backports to older releases; `app:init` naming the release tag in the app's `CHANGELOG.md` (ST-12); a check that enforces that an app is on a tag; version and build in the web app; merging the existing parsings of `onderhoud` in check-core, check-migrations and leerpunt-check.

## Test plan

- `test/scripts/template-release.test.ts`: AC-2 and AC-3 with fixture templates in a temporary directory (shape of `test/rails/check-migrations.test.ts`), plus `releasesUit` on the messages of release-versie/AC-1.
- `test/scripts/template-status.test.ts` (withdrawn): AC-4, AC-6, AC-7, AC-8 (fixture app with a local `template` remote and tags) and AC-9 (fixture template); per case the comparison of `git for-each-ref` and `git status --porcelain` before and after.
- `test/scripts/template-changelog-unreleased.test.ts`: AC-5 on the real `docs/template-changelog.md`.
- `test/rails/check-docs-changelog-fragment.test.ts`: AC-1, a fixture fragment per reason.
- `test/rails/check-docs-drift-fragment.test.ts`: AC-10, the pure function and `driftVanRepo` on fixture repos.
- `test/scripts/template-version.test.ts`: unchanged expectations, now through `releasesUit`.

## Open questions

- **OV-1** — Version scheme. ✅ decided 2026-11-18 (owner): semver `0.x`; minor for a release with at least one "Bij een update" note, patch otherwise, `1.0.0` on a separate decision. AC-3 enforces it.
- **OV-2** — Who tags and when. ✅ decided 2026-11-18 (owner): the owner tags by hand after the merge of a release PR, on the squash commit on `main`; the main session makes the release PR on request. No new write permissions in CI; a forgotten tag is visible in `template:status` (AC-7, AC-9).
- **OV-3** — Tag form. ✅ decided 2026-11-18 (owner): `template-vx.y.z`, plus `template-v0.1.0` on the commit of `v0.1.0`.
- **OV-4** — Form and name of fragments. ✅ decided 2026-11-18 (owner): `docs/template-changelog.d/<branchnaam>.md` with the naming rule from Design, front matter `soort`, an optional `### Bij een update` and a fragment per kind with suffix `-2`, `-3`.
- **OV-5** — Does CI demand a fragment? ✅ decided 2026-11-18 (owner): no, only a warning of `check:docs-drift` in the template; the form strictly through `check-docs`. Revisit if a release turns out to have a missed note.
- **OV-6** — The existing `[Unreleased]`. ✅ decided 2026-11-18 (owner): cut it in the build PR as release `0.2.0`, with the inline notes collected under `### Bij een update`.
- **OV-7** — Roadmap. ✅ decided 2026-11-18 (owner): the work falls under ST-09 (Now) with a progress line; ST-12 stays Parked for the rest of its "Done when".
- **OV-8** — `pnpm template:status` without a prompt. ✅ decided 2026-11-18 (owner): yes, as an allow rule in `.claude/settings.json`, by the owner; the command only reads (AC-8).
