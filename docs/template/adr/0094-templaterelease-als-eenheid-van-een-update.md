# 0094 — Template release as the unit of an update

Status: accepted

Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision
Revised: 2026-12-24 (ticket 63, [0130](0130-release-to-the-starter-repository.md)): points 1 and 4, the tag may be annotated or lightweight; the owner
sets it with a filled-in link of GitHub, which makes a lightweight one
Revised: 2026-12-27: by [0133](0133-apps-only-from-the-starter.md) points 1 to 3: in point 1 an app takes over a release with `kit:update` from the starter instead of merging the tag; in point 2 an app no longer fetches tags of the template;
point 7 lapses. The rest of points 1 and 2, and points 3 to 6, stay

Changes [0040](0040-template-app-en-grens-core-app.md) point 1 (after the link an app merges a release tag, not
`template/main`) and [0059](0059-leerlus-van-app-naar-template.md) point 5 (spreading via the next release). Threshold: A1
(the contract between template and app changes) and A4. Decisions of the owner, 2026-11-18 (OV-1 to OV-8).
Elaboration: [spec template-release](../specs/template-release.md).

## Context

An app updates with `git merge template/main`. `TEMPLATE_VERSION` stays the same, while under `[Unreleased]` in
`docs/template-changelog.md` there are dozens of changes, some with a "When updating" note. After the merge an app does
not see which notes it has already carried out, and a script cannot find the notes per release. Besides that, every
template PR adds a line at the top of the same sections of the changelog, so open PRs almost always conflict there.

## Decision

1. **A release is the unit of an update.** A release is a commit on `main` of the template with a release heading in the
   changelog, `TEMPLATE_VERSION` equal to that version and a tag `template-vx.y.z`. After the link an app
   merges a release tag instead of `template/main`; an app that skips releases merges the newest tag and carries out the
   notes of every release in between, in ascending version order.
2. **Tag form `template-v`.** The prefix prevents a clash with an app's own `v*` tags. An app fetches the template with
   `--no-tags` and only the `template-v*` tags. `template-v0.1.0` goes on the commit of `v0.1.0`, which stays.
3. **Version scheme semver in the `0.x` series.** Minor for a release with at least one "Bij een update" note, otherwise
   patch. `1.0.0` only by a decision of its own.
4. **The owner tags**, on GitHub or by hand, after the merge of the release PR, on the squash commit on `main`. The agent does not tag
   and CI gets no write access to tags. The main session makes the release PR at the request of the owner.
5. **A release tag is immutable.** Moving or setting it again is not allowed; you repair a mistake with a new release.
6. **Changes wait as a fragment until the release.** A template PR that an app or user notices adds a fragment instead of
   a line in the changelog; the release merges the fragments. A missing fragment gives a warning, not a block.
7. **The state of an app is visible with one read-only command.** It reports open releases and their notes, as advice; it
   fetches nothing and writes nothing.

## Alternatives

- **Keep merging `template/main`:** no work, but an app does not know which notes are open and the version says nothing.
- **Tags in the form `v*`:** clashes with an app's production tags (R-REL-01 prescribes no form).
- **A CI workflow that tags or makes a GitHub Release:** gives CI write access to tags; a forgotten tag is visible in the
  status report without a CI workflow too.
- **CI requires a fragment with every PR:** too many false reds on internal changes; the reviewer judges whether an app
  notices it. Revisited if a release turns out to have a missed note.
- **Core as an npm package with versions** ([0040](0040-template-app-en-grens-core-app.md)): stays too heavy as long as
  core is not stable.

## Consequences

- An app waits for the owner's tag; until then the status check reports that the tag is missing.
- An app that merges `template/main` anyway stays accepted by `check-core` (a tag is on `template/main`), but gets a
  warning about template commits outside a release.
- An app from before this decision reads the notes of the first release with `git show` on the tag; after that it has the
  status command.
- Docs that name `git merge template/main` as the update route go along with the build; historical pieces stay.
