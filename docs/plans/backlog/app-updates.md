# How an app is built on the kit and gets its updates (design of F2)

> **Design record (22 December 2026, ticket 47).** It works out D26, D27, D30, D35 and D46 in `framework-refactor.md` §3; act on
> that file. The work is in tickets 49 to 63. "Kit" is this repository after the split (D17).

## 1. In short

An app starts as a copy of the **starter repository**, the production version of the starter (section 13). Every file in that copy is either **from the kit** (replaced by an update, never edited
in the app) or **from the app** (never touched by an update). Four merged files, where the app may add entries, and four generated files are the only exceptions.
An update is one command, `pnpm kit:update <tag>`, and one PR that the owner lands.

There is one source for all of it: a release in the starter repository, made by `starter-assemble.mjs` from a tag of the kit. The list
in the app, the check and the update all compare with that release, so no second list has to be kept by hand. An app never fetches from the kit itself.

## 2. What was measured

On `3326954` a starter was assembled and its 976 files were sorted with a throwaway script; imports were read from the source.

- **Most of the starter can be kit-owned.** 773 files if account code goes to the app, 875 if it comes from the kit.
- **The seam is small.** Kit-owned code then imports only about 21 app files, such as `src/web/ui/index.ts`,
  `src/web/copy/ui.ts`, `src/api/app.ts` and `src/shared/roles.ts`. Section 4 deals with those.
- **The rule for older kit migrations already exists**, but is off in a starter app. `check:migrations` lets an older
  migration through when the template has the same file. A starter has no `.claude/gates.json`, so the check takes the app
  for the template and refuses. Tried in the assembled app: refused without that file, green with it. The second build of
  `check:snapshot` then gets its list as it should; the build itself was not run. Since ticket 58, piece 1, the birth card decides there (spec `kit-migrations`).
- **`check:catalogus` turns red** when the kit adds a component and `src/web/ui/index.ts` belongs to the app: a component
  must be in that file and on `/design-system`.

Tried on 27 December 2026 in a trial repository: an update between two real releases (ticket 62) and a lesson from a cloud session (ticket 61, #1865). On 29 December Renovate reported a release there. Not tried: a lesson from a local session.

## 3. Classes

`.kit/starter.json` gets a list of classes with path patterns. Every shipped path, overlays included by their place in the app,
matches exactly one class. None or two is an error and stops the assembly.

| Class | At birth | At an update | Holds |
|---|---|---|---|
| **kit** | copied, hash in `.kit/owned.json` | replaced | `src/core/`, kit migrations and `db/init` with its runbook `docs/operations/rollen.md`, `db/docker`, `db/tests`, `scripts/`, `rails/`, `.claude/`, workflows except `codeql.yml`, `AGENTS.md`, `CLAUDE.md`, `CLAUDE.kit.md`, golden path, landing boundary, the empty ADR and spec templates, the form of an extension (`docs/app-skills/_template.md`), the list of adopted additions (`.kit/adopted-extensions.json`), the release files under `.kit/` (section 13; the assembly itself writes `owned.json`, which has no class), other config files in the root (also `eslint-suppressions.json`), `/design-system`, tests of all of these; the account code in core with its tests (section 5) |
| **seed** | copied once | left alone; the PR text shows what the kit changed in it | composition roots (`src/api/app.ts`, `services.ts`), `permissions.ts`, `roles.ts`, `limits.ts`, copy, theme, layout, the home page, the whole files feature (pages, API routes, job, contracts, limits, own rows) with its tests, `codeql.yml`, `deploy/`, `designs/`, the privacy register, `CLAUDE.app.md`, `docs/app.md`, `.env.example`, `.gitignore`, `CODEOWNERS` |
| **merged** | copied | merged per key or per entry | `package.json`, `pnpm-workspace.yaml`, `osv-scanner.toml`, `.github/ruleset.json` |
| **generated** | copied | made again by its own command | `pnpm-lock.yaml`, `db/schema.snapshot.sql`, `src/core/api/db/schema.ts`, `src/api/db/schema.ts`, `src/web/routeTree.gen.ts` |

A test has the class of what it tests. The tables and database functions of the files feature stay kit, like every kit migration.

**Merging `package.json`.** Three versions are compared: the kit at the old tag, the kit at the new tag, the app. A key outside the free ones (name, version, description, author
and the like) always has the kit's value, and `check:kit` refuses another one. A free key that only one side changed takes that
change. A dependency that both changed takes the higher version, and the PR names it. A free key that both changed blocks the update. A script or dependency that the app added stays. A dependency that the kit drops goes, also when the app had raised it, and the PR names it. A script that a required check runs always equals the
kit's; an app-side change to it blocks the update.

**Merging the other three.** An app may only add entries to named lists: `allowBuilds`, `trustPolicyExclude` and the release-age
exceptions in `pnpm-workspace.yaml`, `IgnoredVulns` in `osv-scanner.toml`, the required checks in the ruleset. Every kit entry and setting
stays as the kit has it. Without this an app could not take a dependency that needs an exception. The owner lands such a change.

**Versions in kit files.** Renovate in an app skips kit-owned files, because a bump there would be an edit of a kit file.
Action, image and tool versions arrive with a kit release. Dependencies in `package.json` stay with Renovate in the app, except the keys that must match a version in a kit file:
`@playwright/test`, `better-auth`, `packageManager` and `engines.node`. Those always have the kit's value, and Renovate in the app skips them. A package of the kit also keeps its section (`dependencies` or `devDependencies`).

## 4. Shared files get a kit part and an app part

Some files are filled by both sides. Left as they are, either the app edits a kit file or the kit misses its place in an
app file. Each such file is split: the kit part is kit-owned, the app part is seed, and one of them reads the other. For
product code the kit part is in core. The rows of the account code come with its move (53, 54), all others with 51.

| Shared today | Kit part holds | App part holds |
|---|---|---|
| `/design-system` | examples of kit components | an examples file that the page reads, so an own component has its reachable example |
| `src/web/ui/index.ts`, `src/web/copy/ui.ts` and `errors.ts` | exports and texts that kit screens use; an app may override a text | own components and texts |
| `permissions.ts`, `roles.ts`, `errors.ts`, `limits.ts`, `audit.ts`, `ids.ts` in `src/shared`, `db/ids.json`, `contracts/index.ts` | entries of kit routes and tables | own entries |
| route, job and service lists in `src/api`, menu in `src/web/lib/nav.ts` | kit routes, jobs and services | own ones |
| pgTAP lists in `db/tests/functies.sql`, `security.sql`, `schrijfbaarheid.sql`, `purge_expired.sql` | core functions, tables and grants | own rows in `db/tests/app/`, read with `\ir` |
| `test/security/resources.ts` and `fixtures.ts` | the suite and kit routes | own routes and resources |

An app row never overrides a kit row: a duplicate key is an error, except for texts. `pnpm new:resource` and the skills
write to the app part only. A rule in the kit keeps it so: a kit file imports an app file only from a short, fixed list.

Four things make the split work in practice:

- **Exact lists.** Several pgTAP files compare with an exact list, so extra app rows alone would turn them red. They check instead that
  the kit entries are present and that every other entry is registered in the app part. The fixed blocks in `schrijfbaarheid.sql` run over
  the registered tables, and the app part supplies its own sample rows.
- **Exception lists.** In the three lists of `security.sql`, and for a client or auth function in the function list, an added row
  weakens a protection. An app row there may not name a kit table or kit function.
- **Own roles.** The app part may give the app's own roles a kit permission, listed per role. It never removes or changes a kit role, and a role without
  `beheer` cannot get a permission that only `beheer` roles have (ADR 0124). The
  permission table, the oracle, `MFA_ROLLEN` and the expected table in `permissions.test.ts` read both parts.
- **Own texts.** A kit test does not depend on a text that an app may override: it reads the text in force, or renders with the
  kit texts. A test of the exact wording checks the kit part only.

## 5. Account code moves into core (ST-17)

Login, invitation, own account and account management are about 100 files with their tests. Every app needs them and they
carry security fixes. The owner chose on 22 December 2026 to do ST-17 as it stands on the roadmap (D45): the code moves into core as one
module, and the app registers it.

- An app changes theme, texts and menu, and which path the screens have. It does not change the screens themselves.
- Core gets its own generated schema and still imports no app code. At least four rules change (R-LAYER-01, R-LAYER-05, R-DB-12,
  R-WEB-05), so an ADR and a spec come first (52). Lint rules that look at a path must cover the code in its new place too.
- The account list goes first through every layer (53) and proves the shape; the other flows follow (54).
- It must be done before the first real app: afterwards it is a breaking change. The rest of F2 does not wait for the move, because the check and
  the update work with classes, wherever a file stands; 51 only waits for the decision (52). Only the last ticket (62) needs both.

Not chosen: making the same files kit-owned at their present path (less work, a less clean border), and leaving them to the app
(every fix by hand in every app).

## 6. Knowing the kit, and the check

At birth the assembly writes `.kit/owned.json`: the starter repository, the kit repository, the tag, the commit of the kit it was made from, one release hash over all released files
except this one, a hash per kit-owned file, and per seed
file the hash it had when the app got it, its birth hash. That last hash stays, so an update can still tell an untouched seed file from an edited one. It refuses to assemble without `--tag` and `--commit`, except with `--trial`, for tests and the trial build (42). Built in ticket 55, piece 1 (spec app-knows-its-kit).

`check:kit` is a required check in an app. It runs like `check-core` today: on `pull_request_target`, with the workflow of `main`,
and the PR only as git data. It reads the starter repository from `main`, fetches the tag that the PR names from there and
compares it with the PR combined with `main`, not with the head of the PR: a PR opened before an update would otherwise look like an older tag. It is red when

- a kit-owned file differs or is missing;
- `.kit/owned.json` is wrong. Repositories, tag, commit, release hash and kit hashes must be what the tag gives. A file that is seed at this tag and already
  listed as seed on `main` keeps the birth hash it has there; any other seed file has the hash that the tag gives;
- a merged file differs from the kit in more than section 3 allows;
- an unknown file stands in `src/core/`, `scripts/kit/`, `rails/` or `.claude/hooks/`, or an `eslint.config.*` stands anywhere but in the
  kit's own place. ESLint uses the nearest one, so a nested file switches the rails off for its folder (tried). The folders are built in ticket 55, piece 2; this and the other own configs that hide one of the kit in piece 3 ([spec check-kit-shared](../../template/specs/check-kit-shared.md), "Own configs that hide one of the kit");
- the tag is older than the one on `main`, or its release hash changed. When the PR names the same tag as `main`, the workflow compares the fetched files with the hash on
  `main` **before** it runs any code from that tag, so a moved tag cannot bring its own check;
- the tag is not of the form `template-v<x.y.z>`, or it is not in the history of `main` of the starter repository. Otherwise a stray tag on a branch there could
  bring its own check.

Piece 2 (spec check-kit) builds this for the kit files, the card and the tag; piece 3 ([spec check-kit-shared](../../template/specs/check-kit-shared.md)) is built too: the merged files, the tied scripts and the own configs.

In the starter repository itself the check does none of the above: it assembles the kit tag and wants an equal tree ([spec check-kit-starter](../../template/specs/check-kit-starter.md)).

An edited local copy of the check proves nothing, because the code comes from the tag. The limit is the known one
(`starter/docs/landing-boundary.md`): the agent works under the owner's account and could change the ruleset, here or in the
starter repository.

**Landing floor of an app (P3).** The check covers most of it: core, check scripts, lint, test and hook configuration and
the kit's security tests are kit-owned. For the app's own tests there is only the landing script, not CI: a red check would also stop the owner. The landing script of the app refuses a PR that

- touches a kit-owned path, a merged file or `.kit/`;
- deletes or renames a test;
- changes anything in the app part of the security lists (section 4): whole files, also an ordinary added row (owner, 26 December 2026), so it reads no rows;
- touches `roles.ts` or the app part of the permissions: an own role can get a kit permission there, and its role decides on MFA;
- touches `docs/app-skills/` or `CLAUDE.app.md`. Until F3 has its linter, nothing else checks that an extension only adds or narrows.

The owner lands those.

## 7. Extending instead of editing

- `CLAUDE.md` imports `AGENTS.md`, `CLAUDE.kit.md`, `CLAUDE.app.md` and `docs/app.md`. The first three are kit-owned, the last two are the app's:
  `CLAUDE.app.md` holds rules, `docs/app.md` describes the app.
- **Skills before F3.** Each kit skill and agent reads `docs/app-skills/<name>.md` when it exists, for the shared skills through one line in the repo file (spec app-extensions); it may add or
  narrow a step, on a floor step only add, and never lifts a rule. The assembly fails when a kit skill lacks that line. Own skills are
  `.claude/skills/app-<name>/`. F3 replaces the line with the composed skill (D35); the extension file keeps its place and form.
- **Proposing an extension to the kit** (D35) goes by the lesson route (section 11). The
  proposal says what it changed in practice (D53). When the kit adopts it, the skill and the hash of the adopted text go on a list in the
  release that only grows, so an app that skips a release still gets it. `kit:update` removes the extension (section 8).
- **Something is missing** (D27): no patch on a kit file. The agent stops and files a lesson.

## 8. `pnpm kit:update <tag>`

The app holds a small starter script. It fetches the new tag and runs the update code of **that** tag, so a mistake in
an old updater does not stay in the way. Order:

1. Refuse on an older tag, and on a tag whose release hash changed. The old tag, its hashes and the birth hashes
   come from `.kit/owned.json` on `origin/main`, not from the worktree. A dirty worktree and `main` are no reason to refuse:
   the command touches neither the worktree nor the branch (spec kit-update-apply, OV-3).
2. Fetch the old and the new tag from the starter repository and make the whole plan. Nothing is written yet.
3. Any block stops the update with the full list and leaves the worktree as it was.
4. With `--apply`: write the kit files, the merged files and `.kit/owned.json` as one commit on the new branch `kit-update/<tag>`.
5. Name the commands that make the lockfile, route tree and schema again. The user runs them, and the checks of the PR follow.
6. `--apply` stores the PR text beside the branch, as `refs/kit-update-text/<tag>`: what the app may have to change (the part
   "When updating" of the release notes between the tags, not the whole notes), the versions that were chosen, and what the
   kit changed in seed files, with that difference as a file of its own (spec `kit-update-text`, piece 3a, built). Two changes
   do not take effect by landing alone, so the text gives the owner the exact steps:
   - **Ruleset changed:** a removed or renamed check leaves the live ruleset before landing, otherwise the PR can never be landed; a new
     check is added after it. `scripts/github-ruleset.mjs` writes the whole file after landing, and with `--without <check>` it only takes the checks that go out, before landing (built, piece 3b).
   - **`db/init` changed:** what to run on each existing database before the deploy. CI builds a new database and stays green without it. A
     release without those steps is refused.

The first five rows are about kit files.

| In the kit | In the app | Result |
|---|---|---|
| changed | unchanged | replaced |
| unchanged | edited | **block**, as below: the check was red already |
| changed or deleted | edited | **block** (D27); `--take-kit <path>`, owner only, takes the kit version and files a lesson |
| deleted | unchanged | deleted |
| renamed | unchanged | deleted and added |
| seed file changed, deleted or renamed | any | stays; the PR text names it |
| new file, kit or seed | path is free | added |
| new file, kit or seed | path already used by the app | **block**; the app renames its file |
| migration changed, deleted or renamed | any | **block**, except a replacement that the release lists (section 9; from 58 piece 4 on) |
| seed becomes kit | still as at birth, or as the old release has it, or gone | taken over |
| seed becomes kit | edited | **block**; the app moves its change to the app part, or the owner uses `--take-kit` |
| kit becomes seed | unchanged | the seed version of the new tag is written once, its hash is the birth hash, and from then on it is the app's |
| kit becomes seed | edited | **block**, as for any edited kit file |

The updater changes no app file, with one named exception from D35: an addition in an extension that the kit has adopted and whose text still
has the adopted hash is removed, in a commit of its own; an extension without additions left goes too. A changed addition stays and is named in the PR text. When the app has to adapt, that is a separate commit in the same PR, with the release note as reason.

## 9. Kit migrations in an app

- `check:migrations` lets an older migration through when its path and hash are in `.kit/owned.json`. `check:kit` proves that list, so
  no second fetch of the template is needed. A migration of the app itself must still be the newest.
- **No clash by name.** The kit reserves the name prefix `kit_` for its new tables, functions and policies, and a pattern for its
  migration versions. `check:migrations` refuses an app migration that uses them and a new kit migration that does not. Names
  that the kit already has are on a fixed list.
- `check:snapshot` builds in version order and then in order of arrival. If either is red on a kit migration, the update waits for the
  kit; an app never edits a kit migration.
- **Repair by the kit.** A released migration stays in every later tag, so a new one behind it does not help an app where it fails. The
  kit then replaces it, in a release that lists the old and new path and hash. An app without the old one takes
  the replacement; an app that has it keeps the old one. `check:kit` accepts either, but only for a listed pair.
  Both routes must end in the same schema, if needed through a later migration that brings the old one in line; the kit proves that by building both. This is an exception
  to R-DB-07 (never change a committed migration), so that rule changes with it, on the owner's approval (58, piece 4: built only when first needed).
- Kit migrations touch only kit objects and never break seed code that uses them, such as the files feature. A fix in that code
  reaches an app through the PR text. They sit in the same directory as those of the app, because dbmate reads one.
- **Without docker** an app takes its schema from the CI log: the starter ships `pnpm schema:from-ci` (spec `kit-schema-from-ci`), so a
  cloud session can finish an update with a migration.

## 10. Noticing a release

`renovate.json` in the app reads the tag in `.kit/owned.json` and looks at the `template-v<x.y.z>` tags of the starter repository. A new release gives a
PR in the app, and GitHub reports it like any other. That PR only changes the tag, so `check:kit` is red. Its text says not to land it, and it closes itself when the real update
lands. No waiting time and no weekly schedule for this one, since the owner makes the release. Built in ticket 60
([spec check-kit-shared](../../template/specs/check-kit-shared.md), "Renovate in the app"). The message of `check:kit` and the note on that PR name the command: `pnpm kit:update <tag> --apply` on a new branch from `main` (ticket 59).

The kit release is found by a regex manager with the datasource `github-tags`; the versioning reads the whole tag, so a tag of another form is no release.
Renovate must be switched on per app, and out of silent mode; that is a step in the setup.

## 11. Lessons from an app

One command, `pnpm issue:leerpunt`, that the app guard lets through without a prompt, in exactly the forms it has. The
target is the kit repository from `.kit/owned.json` on `main`. Before sending, a linter refuses the app's name,
foreign URLs, email addresses, secrets, paths that are not in the kit (D30 says "paths"; a lesson has to be able to name a kit file) and stack traces, and names the rule without repeating the text. The kit is
public, so this linter is a hard condition. When the token cannot write to the kit, the lesson goes under
`## Lesson (to file)` in the PR of the app. A cloud session reaches only the repositories that are attached to it: the agent asks the owner per lesson whether
the kit may be added, and never adds it beforehand (owner, 26 December 2026). Tried from a cloud session that had the kit already, so that question was not seen. Built in ticket 61, piece 1 (spec [app-lessons](../../template/specs/app-lessons.md)).

What an app sends, and when, is in ADR 0127 (D50): it keeps its own problems, and sends a kit problem at the second occurrence, or at once in the cases
of point 2 there. A workaround carries `kit-lesson: #<nr>`, or `kit-lesson: to-file` while there is no issue, and `pnpm lint` of the app refuses any other form (spec [kit-lesson-marker](../../template/specs/kit-lesson-marker.md)); the release notes name the lessons a release solves and the update lists the markers that can go.

## 12. Order

40, 41, 49 to 54, 56, 57, 60, 62 and 63 are done, 55 except its last proof, 58 and 59 except the pieces that wait for a first need, and 61 except a try from a local session. No ticket waits for the trial build in the starter
(42): F2 is done, so it can start (D52).

| # | Ticket | Blocked by |
|---|---|---|
| 49 | A class for every shipped file | none |
| 50 | Workflow versions from the template (#1609) | none |
| 51 | Kit part and app part in shared files | 40, 49, 52 |
| 52 | Account module in core: decision and spec | none |
| 53 | Account list to core | 51, 52 |
| 54 | The other account flows to core | 49, 53 |
| 55 | The app knows its kit: `.kit/owned.json` and `check:kit` | 40, 51, 63 |
| 56 | Landing floor of an app | 40, 55 |
| 57 | App rules and skill extensions | 40, 49 |
| 58 | Kit migrations in an app | 55 |
| 59 | `pnpm kit:update` with the proof from N to N+1 | 55, 57, 58 pieces 1 to 3 |
| 60 | Notice of a new kit release | 55 |
| 61 | Lessons from an app | 17, 55, 69 |
| 62 | One real update in a real repository | 54, 56, 59, 60, 61 |
| 63 | Release to the starter repository | 41, 50 |

F2 is done when 62 is done. The first real app then still waits for F1 (P19). The trial build in the starter (42) comes between the two (D52).

## 13. The starter repository

The owner chose on 22 December 2026 for a repository of its own (D46): `BramLambertJansen/app-starter`, which exists since 17 December. It holds
only what an app gets, so a mistake that takes a factory file along is visible there before any app has it. The list in
`.kit/starter.json` still decides what ships; the repository shows the result.

- **Release.** The owner tags the kit. `pnpm starter:release <tag>` assembles that tag, replaces the whole content of a branch in the starter repository and opens a PR
  there. The diff is exactly what the apps will get. The owner lands it and puts the same tag on it. The kit tag has the form `template-v<x.y.z>` and lies in the
  history of the kit's `main`. A trial run without a tag and without a PR shows beforehand whether the assembly is right. There is no token or machine account (R-REPO-01), so
  no workflow does this by itself.
- **It carries all that an update needs**, because an app does not fetch from the kit: under `.kit/` the class of every path with the lists an app may add to (`.kit/classes.json`), the release notes
  of all releases that have a starter (above `0.4.0`) with the steps for a changed `db/init`, the adopted extensions and the replaced migrations; and the code of the check and the update.
- **Nobody edits it by hand.** In the starter repository `check:kit` does not look at a release there, but assembles the kit tag and wants an equal tree ([spec check-kit-starter](../../template/specs/check-kit-starter.md)). A replaced
  migration (section 9) passes there too. A repair
  goes into the kit and comes along with the next release. It is a required check there from the release after the one that brings it.
- **A new app** starts from the newest tag, with "Use this template" right after a release or by copying the tag.
- **It is public.** The CI of a private app cannot read another private repository without a token. The kit is public already, so the content is
  no secret; its history is looked through first. The owner changes the setting.

Upkeep per release: a tag in the kit, one command, one PR to land and a tag there. If that turns out to be too much, the repository goes and an app assembles from the kit
again. Not chosen: a branch in the kit (the app would still fetch from the repository with the factory in it), and assembling
in the app at every update (the design before D46; it works, but nobody sees the result beforehand).
