---
status: approved
namespace: kit-migrations
---

# Kit migrations in an app

Ticket 58 of the plan `framework-refactor` (`docs/plans/backlog/app-updates.md` §9). Ultra: a gate, a rule about migrations (R-DB-07) and what an app trusts as "from the kit". The tester writes the tests first; the owner
lands the PR. No new ADR: the decisions stand in D26, D46 and the cut of the ticket (owner, 26 December 2026).

The ticket has four pieces. This spec works out **piece 1**; the others add their criteria here, each in its own PR.

A spec of its own and not a part of [template-update](template-update.md): that one describes an app made with `pnpm app:init`, which merges a tag of the template and recognizes a migration by the template ref.
An app from the starter has neither. The order rule itself and the second build stay there (AC-1, AC-7, AC-8).

## Goal

An app made from the starter can take a kit release with database migrations, also when the app already has newer migrations of its own, without an older migration of the app slipping through.

Words: **kit**, **starter** and **birth card** (`.kit/owned.json`) as in [app-knows-its-kit](app-knows-its-kit.md). **Init app**: made with `pnpm app:init`; it has `.claude/gates.json` and no card.

## Roles and who sees what

| Who | Notices |
|---|---|
| Agent or owner who takes a kit release in an app | an older kit migration passes `check:migrations`; when it clashes, `check:snapshot` says that the update waits for the kit |
| Agent who makes a migration of the app | nothing new: it must be the newest, and the message says so |
| Init app, the template itself | no change |

No permission, route or screen. An agent has no new right: the owner still lands every PR with a migration.

## Data changes (with grants)

n/a — no migration, table, grant or policy; only how two checks judge migrations.

## Routes and error codes

n/a — no API route or permission; the messages are under "Reuse and UX".

## Integration

n/a — no external service and no new network call. An app with a card fetches nothing for `check:migrations`.

## Copy the shape of

- `scripts/kit/check-migrations.mjs` — `volgorde` and `veiligheid`, where the exemption is applied, and `isTemplate`
- `scripts/kit/kit-card.mjs` — `CARD`, `objectIn`, `entriesOf` and `fileValue`: the card is read and a file is valued with these, not again
- `scripts/kit/starter-overlays.mjs` — `deriveCheckSnapshotOverlay`: a cut that must match exactly once
- `test/rails/migration-safety-added.test.ts` — a fixture repository with main, a branch and the CLI
- `test/scripts/check-snapshot-volgorde.test.ts` — the real script with a simulated runner

## Reuse and UX

- Existing components: no new module and no new export for others, so `.kit/starter.json` does not change: `kit-card.mjs` and `gates-lezen.mjs` ship already.
- States, focus order and keyboard: n/a, no screen.

### Which source recognizes a migration

One source per repository, decided by `.claude/gates.json` in the worktree:

| `.claude/gates.json` | This is | Exemption |
|---|---|---|
| names `onderhoud.repository` or `maintenance.repository`, cannot be read, or is invalid | the template, or it counts as it | none; the card is not read |
| there, without that key | an init app | the template ref, as now; the card is not read |
| nothing at that path, also no broken symlink | an app from the starter | the card |

So a card that someone adds in the template or in an init app changes nothing.

### When the card exempts a migration

An added migration is **from the kit** when all of this holds; otherwise there is no exemption:

1. `.kit/owned.json` in the worktree is a JSON object, and its `kitFiles` is an object.
2. `kitFiles` has an entry for exactly this path (`db/migrations/<name>`). The same hash under another path does not count, and `seedFiles` is not read.
3. The file is a regular file, no symlink, and its `fileValue` (bytes, and `+x` when the owner may execute it) is the same text as the entry.

The entry is compared as text with a value made here. An odd entry therefore never matches and needs no check of its own. The form of the rest of the card is for `check:kit`. The tag is not read either: a trial has none.

The exemption covers two rules only: the order (template-update/AC-1 and AC-8) and the safety rules ([migration-safety](migration-safety.md)). A changed or deleted migration, a wrong name, a version that occurs twice and the
form rules stay red for a migration of the kit too, also when the card has the new hash.

### Which card is read, and why

The card in the **worktree**, as the migrations themselves are. In an update PR the new hashes are only in that PR; the card of `main` is of the old release and knows none of the new migrations. On `main` afterwards the worktree is
the commit itself, so one rule serves both. Reading the release instead would need the fetch and the trust steps of `check:kit` a second time.

So `check:migrations` proves "this file is as the card says", and `check:kit` proves "the card is as the release says", with the code of `main`. The first counts only together with the second, which is a required check in an app.

### `check:migrations`: the messages in an app from the starter

`<fix>` is the existing text: in a PR `give your own migration, not merged yet, a new timestamp (rename the file)`, on main `renaming is no longer possible on main, fix it with a new migration`. All three are one line in the list of errors.

- **M1**, no entry on the card, one line per migration:
  `<path>: the version is not later than the newest existing version <version>, and the birth card (.kit/owned.json) does not have it as a migration of the kit; <fix>`
- **M2**, an entry that does not match, one line per migration:
  `<path>: the version is not later than the newest existing version <version>, and this migration of the kit is not as the birth card (.kit/owned.json) has it; put the file and the card back as the kit release has them, nobody edits a migration of the kit or gives it a new timestamp`
- **M3**, no readable card (rule 1), one line with all paths, because there is one cause:
  `the birth card (.kit/owned.json) cannot be read, so it cannot be seen whether <path>, <path> (not later than the newest existing version <version>) comes from the kit; put the card back as the kit release has it, or: <fix>`

A safety rule keeps its own line and gets none of these: `check:kit` names an edited kit file. The messages in the template and in an init app do not change.

### `check:snapshot`: the messages

`scripts/check-snapshot.sh` gets one variable `kit_case`, used in the first two messages below. `starter-overlays.mjs` replaces that assignment and that of `herstel` with the text for the starter, each as a cut that matches once.

- `kit_case` in the template: `if it comes from a template release, hold the update back (leave the PR open) until that cause has a fix that can be carried out (docs/nieuwe-app.md, error table)` (the text of now).
- `kit_case` in the starter: `if this PR brings a migration of the kit, also when the one that fails is your own, the update waits for the kit: leave the PR open and report it as a kit lesson. Nobody edits a migration of the kit or gives it a new timestamp`.
- `herstel` in the template: as now. In the starter: `give an older migration of your own, not on main yet, a newer timestamp; ` followed by the starter text of `kit_case`.

1. **The build in version order fails** (new; now `set -e` ends the script without a word). The first `runner.sh gen` gets the same form as the second: it fails, or there is no dump. Exit code 1, no comparison, no second build:
   `✗ check:snapshot: the build in version order fails, so nothing is compared. The first error in the runner output above is the starting point; dbmate does not reach a later migration. If a migration fails that is your own and not on main yet, repair it; <kit_case>.`
   It says "if", because the runner also fails without a migration being the cause, such as an image that cannot be pulled.
2. **The build in order of arrival fails**: the message of now, with `<kit_case>` as its last part. One change, in the template too: `If the failing migration is not on main yet` becomes `If the failing migration is your own and not on main yet`,
   because a migration of the kit in an update is not on main either.
3. **The two schemas differ**: the message of now, with `<herstel>` as its last part. In the template it stays the same.

A clash with a kit migration is red in the build where it shows. In version order the one that fails can be a migration of the app that is already on `main`, because the older one of the kit now runs before it: message 1 names that case.

`scripts/kit/migratie-volgorde.mjs` and `scripts/runner.sh` do not change: the second build already takes every older added migration, exempt or not.

## Acceptance criteria

All in a fixture repository without `.claude/gates.json` unless the criterion says otherwise. "Older" is not later than the newest migration in the comparison point.

- **kit-migrations/AC-1** — Given an app whose newest migration on main is its own and not on the card, when a branch adds one or two older migrations that the card has with the same path and value, then `migratieOordeel` gives no error. Test: `test/rails/kit-migrations.test.ts` (new)
- **kit-migrations/AC-2** — Given the same app, when a branch adds an older migration without an entry on the card, then it is red with M1; with an older kit migration beside it, only the own one is named. Test: `test/rails/kit-migrations.test.ts` (new)
- **kit-migrations/AC-3** — Given an older added migration with an entry on the card, when its content differs by one byte, then it is red with M2. Test: `test/rails/kit-migrations.test.ts` (new)
- **kit-migrations/AC-4** — Given an older added migration with an entry on the card, when the file is executable while the entry has no `+x`, or is a symlink to a file with the right bytes, then it is red with M2. Test: `test/rails/kit-migrations.test.ts` (new)
- **kit-migrations/AC-5** — Given an older added migration whose value is on the card only under another path, or only in `seedFiles`, then it is red with M1. Test: `test/rails/kit-migrations.test.ts` (new)
- **kit-migrations/AC-6** — Given two older added migrations, when the card is missing, is not JSON, is JSON but no object, or has no object `kitFiles`, then there is one line, M3, with both paths. Test: `test/rails/kit-migrations.test.ts` (new)
- **kit-migrations/AC-7** — Given an older added migration, when its entry on the card is no text, has no `sha256:`, or has the hash in capitals, then it is red with M2. Test: `test/rails/kit-migrations.test.ts` (new)
- **kit-migrations/AC-8** — Given a card that has the older added migration, when `.claude/gates.json` names the maintenance repository, is invalid JSON, or is a broken symlink, then the migration is red with the message of the template, without M1, M2 or M3. Test: `test/rails/kit-migrations.test.ts` (new)
- **kit-migrations/AC-9** — Given an init app (`.claude/gates.json` without the maintenance key), when a card has the older added migration, then the verdict is the same as without that card: green when the template ref has it, red when it has not, `templateOntbreekt` when that ref cannot be read. Test: `test/rails/kit-migrations.test.ts` (new)
- **kit-migrations/AC-10** — Given an added migration, older or newer, that breaks a safety rule without a reason, when the card has it with the same value, then there is no error. Test: `test/rails/kit-migrations.test.ts` (new)
- **kit-migrations/AC-11** — Given an added, newer migration that breaks a safety rule without a reason, when it is not on the card, does not match its entry, or the card cannot be read, then its safety lines stay, and no other line comes with them. Test: `test/rails/kit-migrations.test.ts` (new)
- **kit-migrations/AC-12** — Given `HEAD` on `origin/main` with a clean worktree, when the last merge added an older migration, then it is green when the card has it, red with M1 and the fix for main when it has not, and red with M3 and that fix when the card cannot be read. Test: `test/rails/kit-migrations.test.ts` (new)
- **kit-migrations/AC-13** — Given an app without a template ref and without a reachable network, when the CLI judges an older migration that is on the card, then it exits 0 and fetches nothing; when the migration is not on the card, it exits 1 with M1, without a word about `template.repository` or a fetch. Test: `test/rails/kit-migrations.test.ts` (new)
- **kit-migrations/AC-14** — Given a migration that is on main, when a branch changes it and gives the card its new value, then it is red with the existing "changed" line. Test: `test/rails/kit-migrations.test.ts` (new)
- **kit-migrations/AC-15** — Given an older kit migration that is on the card, when its version is also that of a migration of the app, then the existing line about a version that occurs more than once stays. Test: `test/rails/kit-migrations.test.ts` (new)
- **kit-migrations/AC-16** — Given an older added migration that the card exempts, when `volgordeHernoemingen` runs, then it is in the list, so the second build runs. Test: `test/rails/kit-migrations.test.ts` (new)
- **kit-migrations/AC-17** — Given the script of the template, when the runner fails on `gen`, or ends well without a dump, then `check:snapshot` exits 1 with message 1, does not start `gen-volgorde` and prints no `✓ check:snapshot`. Test: `test/scripts/check-snapshot-volgorde.test.ts`
- **kit-migrations/AC-18** — Given the script of the starter (`starter/scripts/check-snapshot.sh`), when the build in version order fails, then the message says that the update waits for the kit, that nobody edits a migration of the kit or gives it a new timestamp, and that this also holds when the failing one is the app's own. Test: `test/scripts/check-snapshot-volgorde.test.ts`
- **kit-migrations/AC-19** — Given the script of the starter with an older added migration, when the build in order of arrival fails, then the message has the same starter text and the names of the added migrations, and advises a newer timestamp only for a migration that is the reader's own. Test: `test/scripts/check-snapshot-volgorde.test.ts`
- **kit-migrations/AC-20** — Given the script of the starter with an older added migration, when the two schemas differ, then the message has the same starter text, and does not advise a new migration. Test: `test/scripts/check-snapshot-volgorde.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Kit migration newer than every existing one | the order rule does not select it; no second build is needed, because both orders are the same | n/a |
| Older kit migration and a new one of the app in one PR | the second build runs both after the existing ones, in version order (template-update/AC-7) | n/a |
| First commit of an app, without a parent | nothing is compared, as now (template-update/AC-8) | n/a |
| `.claude/gates.json` deleted in the template and a card added | counts as an app; deleting that file is an owner path and breaks most checks of the template | n/a |
| Kit migration already on main, and a later release changes it | red as "changed" (AC-14), until piece 4 is built | n/a |

### Known limits

- **An agent can put its own migration on the card.** Then `check:migrations` lets an older one through, and one that breaks a safety rule. Only `check:kit` stops that: the card must be equal to that of the release. Accepted by the owner on
  the plan card of 26 December 2026. It holds as long as `check:kit` is a required check, and the owner lands every PR with a migration.
- The second build compares the schema, not the rows, and it cannot tell whose migration is at fault: the message describes the case, the reader looks at the first error.
- In an app that lands two PRs in quick succession, the check on main can miss a commit (template-update, "Out of scope").

## Also affects

- `scripts/kit/check-migrations.mjs`: the exemption, the three messages and the comment at the top. `isTemplate` no longer answers for a missing file.
- `scripts/check-snapshot.sh`, `scripts/kit/starter-overlays.mjs`, and `starter/scripts/check-snapshot.sh` through `node scripts/kit/starter-overlays.mjs --write`. `test/scripts/starter-overlays.test.ts` keeps them equal.
- R-DB-07 in `docs/framework.md` and, letter for letter, in `.claude/rules/database.md`: `in an app an unchanged template migration is exempt` becomes `in an app an unchanged migration of the template or the kit is exempt`. One
  phrase, because PR #1812 touches the same file.
- `.claude/skills/migration/SKILL.md`, step 1 (ships; the main session edits it): after "when `main` got a later migration meanwhile." comes `A migration that a kit release brings keeps its name and content, also when it is older than yours.`
- `starter/docs/landing-boundary.md`, "The kit check", after the list "Compared": `check:migrations` takes a migration of the kit that is older than yours because the birth card has it. That counts only together with a green `check:kit`, which proves the card.
- Not changed: the always-loaded files of the starter ("never change a committed migration; add a new one" stays true), `docs/operations/template-app.md` (init apps), `.claude/skills/merge-conflicts/SKILL.md`, `.kit/starter.json`,
  `.kit/floor.json` (the order of migrations is no fixed outcome there) and `docs/roadmap.md`.
- Living specs, changed with this spec: `template-update` (Design: where an app from the starter gets its exemption) and `migration-safety` (Scope, and the known limit about the starter, which is now gone).
- A fragment in `docs/template-changelog.d/`, and the boxes of piece 1 in the ticket.
- Checks: `check:migrations`, `check:snapshot`. Unchanged: `check:kit`, `check:secdef`, `test:db`, `test/security/resources.ts`, permissions.
- Shipped text and code name the template repository nowhere and point to no file that stays behind.

## Out of scope

- Reserved names and a version pattern, so that kit and app cannot clash (piece 2). Until then a version that occurs twice is only reported.
- The generated schema from the CI log in an app (piece 3).
- A listed replacement of a broken kit migration (piece 4). Until then an app that is stuck waits.
- `kit:update` (ticket 59), which writes the new files and the card.
- A standing CI job with a real build of an update.

## Test plan

**Permanent.** The criteria above: the exemption, its refusals and the messages with fixture repositories, and the shell script with a simulated runner. The tester writes them first. AC-8, AC-9, AC-14, AC-15 and AC-16 can pass before the
build: they guard what must not change. Existing tests of the order rule keep their text: their fixtures with an older migration all have a
`.claude/gates.json`. `test/scripts/english-strings-v.test.ts` has a fixture that holds the messages of `check-snapshot.sh`: run it, and change it only if it turns red. `scripts/kit/ci-cause.mjs` finds message 1 by its first words, `✗ check:snapshot:`.

Commands: `pnpm exec vitest run test/rails test/scripts/check-snapshot-volgorde.test.ts test/scripts/starter-overlays.test.ts`, then `pnpm check:migrations`, `pnpm typecheck`, `pnpm lint`, `pnpm ratchet`.

**Once, with the real build** (OV-1): a draft PR in the starter repository that is never landed. A cloud session cannot run the database image; the CI there can.

1. In a throwaway worktree of the kit branch, never committed there: a trial migration `db/migrations/20261222000000_kit_trial.sql`, older than the newest on main of the starter (`20261223120000_admin_recheck.sql`), with one new
   function `app.kit_trial()` (security invoker, `revoke all … from public`), and its line with class `intern` in `db/tests/functies.sql`.
2. `node scripts/kit/starter-assemble.mjs <folder> --trial --commit <SHA>` from that worktree. The assembler itself puts the migration on the card, so the card is not written by hand. The result goes on the branch of the draft PR.
3. **First run:** `check:migrations` is green, and `check:snapshot` is red only because the function is missing in `db/schema.snapshot.sql`. The full difference is in the log. That shows that the real build ran the migration.
4. Take that difference over in `db/schema.snapshot.sql` and push. **Second run, the evidence:** `check:migrations`, `check:snapshot` and `test:db` are green on one SHA, and the log of `check:snapshot` ends with
   `also in order of arrival (20261222000000_kit_trial.sql)`.
5. `check:kit` is red there, as it should be: the card names no release. Close the PR and delete the branch. The PR of this spec names the two runs and the SHA.

**What it proves, and what not.** It proves the real chain: assembler, card, exemption, dbmate in both orders, `pg_dump` and the tests. The newer migration on main there is one of the kit, not of an app. That makes no difference to what
runs: the order rule and the renaming read only the versions on main (`nieuwsteVersie`, `ouderToegevoegd`), never whose they are, and the card is asked only about added migrations. AC-1 holds the case with one of the app. A clash needs no
real build: that dbmate stops at a failing migration is known (lesson #810), and AC-17 to AC-20 hold what the script then says.

## Open questions

- **OV-1** — May the one-time proof run as a draft PR in the starter repository, closed and never landed, in which the newer migration on main is one of the kit instead of an app? Options: (a) this; (b) the same, with an extra step in the
  workflow of that PR that puts `origin/main` on a commit with a migration of an app: the literal case of the ticket, but with a workflow that no app has; (c) a throwaway repository made by the owner. Recommendation: (a), because no step of the
  check reads whose the newer migration is, and AC-1 holds that case for good.
