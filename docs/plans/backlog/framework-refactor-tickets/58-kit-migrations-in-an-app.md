# 58: Kit migrations in an app

**What to build:** an app can take a kit migration that is older than its own newest one.

**Blocked by:** nothing any more: what it needs from 55 is on `main`

**Lands:** the owner (a gate). Risk work: a separate tester

**Status:** cut in four pieces (agreed by the owner on 26 December 2026), each its own PR, all ultra, each with its own plan card and yes:

1. An app takes an older kit migration, recognized by the card. Spec: `../../../template/specs/kit-migrations.md`. On `main` (#1818)
2. Reserved names and a version pattern, so that kit and app cannot clash. Done before the first real app. Spec: `../../../template/specs/kit-names.md`. On `main` (#1822)
3. The generated schema from the CI log, so that an update can be finished without docker. Spec: `../../../template/specs/kit-schema-from-ci.md`. Built, the owner lands it
4. A listed replacement of a broken kit migration. Blocked by 1, and built only when a released kit migration first needs it (owner, 26 December 2026): it loosens
   R-DB-07, and the checks come with every release, so it can come later without a break. Until then an app that gets stuck waits for it. 59 does not wait for piece 4

**Source:** spec `template-update`; `../app-updates.md` §9

How the real build of piece 1 is proven in CI: spec `kit-migrations`, Test plan.

**Piece 1**

- [x] `check:migrations` lets an older added migration through only when its path and hash are in `.kit/owned.json`; an older one of the app stays refused.
      The exemption of spec `migration-safety` (its Known limits) follows the same file, so it also holds in an app made from the starter
- [x] Proof with the real build in the runner, once, in a draft PR in the starter repository that never lands: a kit migration older than the newest one on `main`
      there, with a new core function, gives a green `check:migrations`, `check:snapshot` and `test:db`. A unit test holds the case where that newer one is of the app
- [x] A kit migration that still clashes is red in `check:snapshot`, in the build in version order as well as in the second one, and the message says that the
      update waits for the kit
- [x] The spec `template-update` and its rule in the rulebook follow

**Piece 2**

- [x] The kit has reserved names for new objects and a pattern for migration versions, with a fixed list of the names it already has. `check:migrations` refuses an app
      migration that uses them and a new kit migration that does not
- [x] The spec and the rule in the rulebook name what is refused

**Piece 3**

- [x] The starter ships the route that takes the generated schema from the CI log, so an update can be finished without docker. It writes only the generated
      files that belong to the app, and refuses an incomplete or changed result

**Piece 4** (only when first needed)

- [ ] A listed replacement of a kit migration works: an app without the old one takes the new one, an app with the old one keeps it, and a replacement that is
      not listed is refused. The release PR in the starter repository is green with a listed one
- [ ] The kit's own `check:migrations` accepts only a listed replacement, with a red test for one that is not listed. A test builds both routes and finds the same
      schema. R-DB-07 gets this exception in the rulebook and `AGENTS.md`; the PR asks the owner for it by name
- [ ] The release carries the list of replaced migrations (§13)
- [ ] `kit:update` lets a listed replacement through instead of blocking, with a test (row "migration changed, deleted or renamed" of §8)
