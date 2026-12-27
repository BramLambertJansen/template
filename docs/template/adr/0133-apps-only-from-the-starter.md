# 0133 — An app starts only from a release of the starter

Status: accepted

Threshold: A4 (the contract between template and app). Decision of the owner, 27 December 2026: the old way to make an app from a clone of the template goes, and what still protects something moves first. Changes
[0040](0040-template-app-en-grens-core-app.md) points 1 to 3, [0047](0047-generator-new-resource.md) point 9, [0059](0059-leerlus-van-app-naar-template.md) point 5, [0073](0073-een-proefkopie-per-pr.md) points 1 and 5,
[0076](0076-ci-in-delen.md) point 3, [0094](0094-templaterelease-als-eenheid-van-een-update.md) points 1, 2 and 7, and [0122](0122-docs-only-ci-lane.md) (its reason for the part `checks`).
Elaboration: [spec old-app-route-removed](../specs/old-app-route-removed.md).

## Context

There were two ways to make an app. The old one cloned the template, linked its history, renamed it with `app:init` and took updates by merging a release tag. The new one starts from the starter, a separate repository
with only what an app needs ([0130](0130-release-to-the-starter-repository.md)), and takes updates with `kit:update`. No app of the old way exists.

The old way still costs work: scripts, a page of instructions and tests that every change has to keep right. The required check `check:new-resource` also tries generated code in a renamed clone. That is no longer the form an app has,
so it proves something about an app that nobody makes.

## Decision

1. **One way in.** An app starts from a release of the starter. The template no longer links, renames or sets up an app, and there is no merge from the template into an app.
2. **A release stays the unit of an update.** Of 0094 this stays: the tag `template-v`, the version scheme, the owner who tags, the tag that never moves, and the fragments. What changes is how an app takes it over: with `kit:update` from the
   starter, not with a merge. An app no longer fetches tags of the template.
3. **The status command goes.** An app reads the notes of a release in the file that the starter brings along. The template needs no command for its own state: the release procedure has the steps.
4. **The trial copy is the assembled starter.** `check:new-resource` assembles the starter from the working tree, generates a resource in it and runs the fast checks that the starter's own CI runs. Its name, its parts and its place among the required
   checks stay.
5. **The check of the live ruleset stays**, as a read-only command of its own. It served the old way, but it is also the only comparison of the template's own ruleset with what we want.

## Alternatives

- **Keep the old way beside the new one.** No work now, but two forms of an app to keep right, one of them without a user.
- **Remove everything at once and drop the trial.** Then nothing shows that generated code works in an app, or that a test passes only in the template.
- **Make the trial copy a plain clone without `app:init`.** Cheaper, but it still tests a form that no app has.
- **Fetch the released starter for the trial.** That tests the last release, not the change in the PR, and needs the network.

## Consequences

- The trial no longer runs the checks that only the template has on generated code. An app does not have them either.
- A mistake in the assembly now turns a required check red on every PR, before a release.
- Going back to the old way means bringing the removed scripts back from git.
- `check-core` and the branches for an app in scripts and guards have no user any more. They stay until a decision of their own.
