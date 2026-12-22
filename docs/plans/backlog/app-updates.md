# How an app is built on the kit and gets its updates (design of F2)

> **Design record (22 December 2026, ticket 47).** It works out D26, D27, D30 and D35 in `framework-refactor.md` §3; act on
> that file. The work is in tickets 49 to 62. "Kit" is this repository after the split (D17).

## 1. In short

An app starts as an assembled copy. Every file in that copy is either **from the kit** (replaced by an update, never edited
in the app) or **from the app** (never touched by an update). `package.json` and four generated files are the only exceptions.
An update is one command, `pnpm kit:update <tag>`, and one PR that the owner lands.

There is one source for all of it: assembling a release tag. The list in the app, the check and the update all compare
with what `starter-assemble.mjs` makes of that tag, so no second list has to be kept by hand.

## 2. What was measured

On `3326954` a starter was assembled and its 976 files were sorted with a throwaway script; imports were read from the source.

- **Most of the starter can be kit-owned.** 773 files if account code goes to the app, 875 if it comes from the kit.
- **The seam is small.** Kit-owned code then imports only about 21 app files, such as `src/web/ui/index.ts`,
  `src/web/copy/ui.ts`, `src/api/app.ts` and `src/shared/roles.ts`. Section 4 deals with those.
- **The rule for older kit migrations already exists**, but is off in a starter app. `check:migrations` lets an older
  migration through when the template has the same file. A starter has no `.claude/gates.json`, so the check takes the app
  for the template and refuses. Tried in the assembled app: refused without that file, green with it. The second build of
  `check:snapshot` then gets its list as it should; the build itself was not run.
- **`check:catalogus` turns red** when the kit adds a component and `src/web/ui/index.ts` belongs to the app: a component
  must be in that file and on `/design-system`.

Not tried: an update from tag to tag (ticket 59 builds that test), reading a second pgTAP file with `\ir` through
`pg_prove` (ticket 51), and writing a lesson from an app session (ticket 61).

## 3. Classes

`.kit/starter.json` gets a list of classes with path patterns. Every shipped path, overlays included by their place in the app,
matches exactly one class. None or two is an error and stops the assembly.

| Class | At birth | At an update | Holds |
|---|---|---|---|
| **kit** | copied, hash in `.kit/owned.json` | replaced | `src/core/`, kit migrations and `db/init`, `db/docker`, `db/tests`, `scripts/`, `rails/`, `.claude/`, workflows and ruleset, `AGENTS.md`, `CLAUDE.md`, `CLAUDE.kit.md`, golden path, landing boundary, the empty ADR and spec templates, config files in the root (also `eslint-suppressions.json`), `/design-system`, tests of all of these; the account code once it is in core (section 5) |
| **seed** | copied once | left alone; the PR text shows what the kit changed in it | composition roots (`src/api/app.ts`, `services.ts`), `permissions.ts`, `roles.ts`, `limits.ts`, copy, theme, layout, home and files pages with their tests, `deploy/`, `designs/`, the privacy register, `CLAUDE.app.md`, `docs/app.md`, `.env.example`, `.gitignore`, `CODEOWNERS` |
| **merged** | copied | merged per key | `package.json` |
| **generated** | copied | made again by its own command | `pnpm-lock.yaml`, `db/schema.snapshot.sql`, `src/api/db/schema.ts`, `src/web/routeTree.gen.ts` |

A test has the class of what it tests.

**Merging `package.json`.** Three versions are compared: the kit at the old tag, the kit at the new tag, the app. A key that only one side
changed takes that change. A dependency that both changed takes the higher version, and the PR names it. Any other key that both
changed blocks the update. A script or dependency that the app added stays.

**Versions in kit files.** Renovate in an app skips kit-owned files, because a bump there would be an edit of a kit file.
Action, image and tool versions arrive with a kit release. Dependencies in `package.json` stay with Renovate in the app.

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
| pgTAP lists in `db/tests/functies.sql`, `security.sql`, `schrijfbaarheid.sql` | core functions, tables and grants | own rows in `db/tests/app/`, read with `\ir` |
| `test/security/resources.ts` and `fixtures.ts` | the suite and kit routes | own routes and resources |

An app row never overrides a kit row: a duplicate key is an error, except for texts. `pnpm new:resource` and the skills
write to the app part only. A rule in the kit keeps it so: a kit file imports an app file only from a short, fixed list.

## 5. Account code moves into core (ST-17)

Login, invitation, own account and account management are about 100 files with their tests. Every app needs them and they
carry security fixes. The owner chose on 22 December 2026 to do ST-17 as it stands on the roadmap (D45): the code moves into core as one
module, and the app registers it.

- An app changes theme, texts and menu, and which path the screens have. It does not change the screens themselves.
- Core gets its own generated schema and still imports no app code. Three rules change, so an ADR and a spec come first (52).
- The account list goes first through every layer (53) and proves the shape; the other flows follow (54).
- It must be done before the first real app: afterwards it is a breaking change. The rest of F2 does not wait for it, because the check and
  the update work with classes, wherever a file stands. Only the last ticket (62) needs both.

Not chosen: making the same files kit-owned at their present path (less work, a less clean border), and leaving them to the app
(every fix by hand in every app).

## 6. Knowing the kit, and the check

At birth the assembly writes `.kit/owned.json`: the kit repository, the tag, its commit, a hash per kit-owned file, and per seed
file the hash it was given at birth. That last hash stays, so an update can still tell an untouched seed file from an edited one. It
refuses to assemble from a commit without a release tag, except with a flag for tests and the canary.

`check:kit` is a required check in an app. It runs like `check-core` today: on `pull_request_target`, with the workflow of `main`,
and the PR only as git data. It reads the kit repository from `main`, fetches the tag that the PR names, assembles it and
compares. It is red when

- a kit-owned file differs, is missing, or `.kit/owned.json` is not what that tag gives;
- an unknown file stands in `src/core/`, `scripts/kit/`, `rails/` or `.claude/hooks/`;
- the tag is older than the one on `main`, or its commit changed;
- the tag is not of the form `template-v<x.y.z>`, or its commit is not in the history of the kit's `main`. Otherwise a stray tag on a branch of the kit could
  bring its own check.

An edited local copy of the check proves nothing, because the code comes from the tag. The limit is the known one
(`starter/docs/landing-boundary.md`): the agent works under the owner's account and could change the ruleset.

**Landing floor of an app (P3).** The check covers most of it: core, check scripts, lint, test and hook configuration, `osv-scanner.toml` and
the kit's security tests are kit-owned. For the app's own tests there is only the landing script, not CI: a red check would also stop the owner. The landing script of the app adds three refusals: a PR that touches a kit-owned path or
`.kit/`, a PR that deletes a test, and a PR that removes rows from the app part of the security lists. The owner lands those.

## 7. Extending instead of editing

- `CLAUDE.md` imports `AGENTS.md`, `CLAUDE.kit.md`, `CLAUDE.app.md` and `docs/app.md`. The first three are kit-owned, the last two are the app's:
  `CLAUDE.app.md` holds rules, `docs/app.md` describes the app.
- **Skills before F3.** Each kit skill and agent starts with one line: read `docs/app-skills/<name>.md` when it exists; it may add or
  narrow a step, on a floor step only add, and never lifts a rule. The assembly fails when a kit skill lacks that line. Own skills are
  `.claude/skills/app-<name>/`. F3 replaces the line with the composed skill (D35); the extension file keeps its place and form.
- **Proposing an extension to the kit** (D35) goes by the lesson route (section 11). The eval result is added once F3 has the harness; until then the
  proposal says what it changed in practice. When the kit adopts it, the release lists the skill and the hash of the adopted text, and
  `kit:update` removes the extension (section 8).
- **Something is missing** (D27): no patch on a kit file. The agent stops and files a lesson.

## 8. `pnpm kit:update <tag>`

The app holds a small starter script. It fetches the new tag and runs the update code of **that** tag, so a mistake in
an old updater does not stay in the way. Order:

1. Refuse on a dirty worktree, on `main`, on an older tag, and on a tag whose commit changed.
2. Assemble the old and the new tag in a temporary directory and make the whole plan. Nothing is written yet.
3. Any block stops the update with the full list and leaves the worktree as it was.
4. Write the kit files, merge `package.json`, write `.kit/owned.json`.
5. Make the lockfile, route tree and schema again; run the checks.
6. Prepare the PR text: release notes between the tags, versions that were chosen, and what the kit changed in seed files.

| In the kit | In the app | Result |
|---|---|---|
| changed | unchanged | replaced |
| unchanged | edited | **block**, as below: the check was red already |
| changed or deleted | edited | **block** (D27); `--take-kit <path>`, owner only, takes the kit version and files a lesson |
| deleted | unchanged | deleted |
| renamed | unchanged | deleted and added |
| new file, kit or seed | path is free | added |
| new file, kit or seed | path already used by the app | **block**; the app renames its file |
| migration changed, deleted or renamed | any | cannot happen: the kit refuses to release it; the updater blocks if it does |
| seed becomes kit | still as at birth | taken over |
| seed becomes kit | edited | **block**; the app moves its change to the app part, or the owner uses `--take-kit` |
| kit becomes seed | any | stays, now the app's |

The updater changes no app file, with one named exception from D35: an extension that the kit has adopted and whose text still
has the adopted hash is removed, in a commit of its own. A changed extension stays and is named in the PR text. When the app has to adapt, that is a separate commit in the same PR, with the release note as reason.

## 9. Kit migrations in an app

- `check:migrations` lets an older migration through when its path and hash are in `.kit/owned.json`. `check:kit` proves that list, so
  no second fetch of the template is needed. A migration of the app itself must still be the newest.
- `check:snapshot` keeps its second build in order of arrival. If that is red, the update waits and the kit repairs it with a new
  release; an app never edits a kit migration.
- Kit migrations touch only kit objects. They sit in the same directory as those of the app, because dbmate reads one.
- **Without docker** an app cannot make its schema again: the starter leaves out the route that takes it from the CI log. That route
  ships, otherwise a cloud session cannot finish an update with a migration.

## 10. Noticing a release

`renovate.json` in the app reads the tag in `.kit/owned.json` and looks at the `template-v*` tags of the kit. A new release gives a
PR in the app, and GitHub reports it like any other. That PR only changes the tag, so `check:kit` is red and
its message names the command: `pnpm kit:update <tag>`. When the real update lands, Renovate closes its own PR. No waiting time and
no weekly schedule for this one, since the owner makes the release.

The Renovate documentation confirms the parts: a regex manager can use any datasource and takes an `extractVersion`, and
`github-tags` supplies a release time. That it works for this prefix is shown in ticket 60. Renovate must be switched on per app; that is a step in the setup.

## 11. Lessons from an app

One command, `pnpm issue:leerpunt`, that the app guard lets through without a prompt, in exactly the forms it has. The
target is the kit repository from `.kit/owned.json` on `main`. Before sending, a linter refuses the app's name,
foreign URLs, email addresses, secrets, paths that are not in the kit (D30 says "paths"; a lesson has to be able to name a kit file) and stack traces, and names the rule without repeating the text. The kit is
public, so this linter is a hard condition. When the token cannot write to the kit, the lesson goes under
`## Lesson (to file)` in the PR of the app. First step of the ticket: try it from a real app session.

## 12. Order

49, 50 and 52 change nothing in what an app does and can start now. The rest changes the starter, so it waits for the first canary (42),
and that waits for the starter proof (41). Ticket 40 comes before every ticket from 51 on, except 52.

| # | Ticket | Blocked by |
|---|---|---|
| 49 | A class for every shipped file | none |
| 50 | Workflow versions from the template (#1609) | none |
| 51 | Kit part and app part in shared files | 40, 42, 49 |
| 52 | Account module in core: decision and spec | none |
| 53 | Account list to core | 40, 42, 52 |
| 54 | The other account flows to core | 53 |
| 55 | The app knows its kit: `.kit/owned.json` and `check:kit` | 40, 51 |
| 56 | Landing floor of an app | 40, 55 |
| 57 | App rules and skill extensions | 40, 42, 49 |
| 58 | Kit migrations in an app | 55 |
| 59 | `pnpm kit:update` with the proof from N to N+1 | 55, 57, 58 |
| 60 | Notice of a new kit release | 55 |
| 61 | Lessons from an app | 17, 55 |
| 62 | One real update in a real repository | 54, 56, 59, 60, 61 |

F2 is done when 62 is done. The first real app then still waits for F1 and the second canary (P19, P20).
