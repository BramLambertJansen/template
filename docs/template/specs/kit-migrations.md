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
| Init app, the template itself | nothing new in `check:migrations`, unless an init app has a birth card on main (Known limits); in `check:snapshot` a message when the build in version order fails, and clearer advice when the build in order of arrival fails |

No permission, route or screen. An agent has no new right: the owner still lands every PR with a migration.

## Data changes (with grants)

n/a — no migration, table, grant or policy; only how two checks judge migrations.

## Routes and error codes

n/a — no API route or permission; the messages are under "Reuse and UX".

## Integration

n/a — no external service and no new network call. An app with a card fetches nothing for `check:migrations`.

## Copy the shape of

- `scripts/kit/check-migrations.mjs` — `volgorde` and `veiligheid`, where the exemption is applied, and `exemptionSource`, which says where it is read
- `scripts/kit/kit-card.mjs` — `CARD`, `objectIn`, `entriesOf` and `fileValue`: the card is read and a file is valued with these, not again
- `scripts/kit/starter-overlays.mjs` — `deriveCheckSnapshotOverlay`: a cut that must match exactly once
- `test/rails/migration-safety-added.test.ts` — a fixture repository with main, a branch and the CLI
- `test/scripts/check-snapshot-volgorde.test.ts` — the real script with a simulated runner

## Reuse and UX

- Existing components: no new module and no new export for others, so `.kit/starter.json` does not change: `kit-card.mjs` and `gates-lezen.mjs` ship already.
- States, focus order and keyboard: n/a, no screen.

### Which source recognizes a migration

One source per repository, decided by `.claude/gates.json`, in the worktree and in the comparison commit (`bestaand` in `vergelijkingspunt`):

| `.claude/gates.json` | This is | Exemption |
|---|---|---|
| names `onderhoud.repository` or `maintenance.repository`, cannot be read, or is invalid | the template, or it counts as it | none; the card is not read |
| there, without that key | an init app | the template ref, as now; the card is not read |
| there, without that key, while the comparison commit has a birth card | an app from the starter that added the file | none; neither source is read |
| absent in the worktree **and** in the comparison commit | an app from the starter | the card |
| absent in the worktree only, or its absence cannot be read | it counts as the template | none; the card is not read |

- **Absent in the worktree:** `.claude` is a real folder and nothing stands at `.claude/gates.json`, also no broken symlink. When `.claude` itself is a symlink or is missing, the file does not count as absent.
- **Absent in the comparison commit:** that commit has a folder `.claude` with files in it, and `gates.json` is not one of them. One local git read (`git ls-tree` of `.claude/`). When it fails or gives nothing, the file does not count as absent.

The comparison commit is what makes the difference: `check:kit` does not exist in the template and in an init app, so nothing there backs a card. Without that second look one PR could delete `.claude/gates.json`, add a card with its own
older migration, and be exempt. Now a card that a PR adds in the template or in an init app changes nothing, also not together with that deletion. In all rows without an exemption the message is that of the template, as now.

An app from the starter stays one: `.claude/gates.json` that it adds itself does not give it another source, because the template that file names would be of its own choice and `check:kit` does not look at it. The card in the
comparison commit is the mark (`git ls-tree` finds `.kit/owned.json`); an app cannot take it away, because `check:kit` is red without it. A read that fails counts as a card: no exemption.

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

`<fix>` is the existing text: in a PR `give your own migration, not merged yet, a new timestamp (rename the file)`, on main `renaming is no longer possible on main, fix it with a new migration`. Each is one line in the list of errors.

- **M1**, no entry on the card, one line per migration:
  `<path>: the version is not later than the newest existing version <version>, and the birth card (.kit/owned.json) does not have it as a migration of the kit; <fix>`
- **M2**, an entry that does not match, one line per migration, in a PR:
  `<path>: the version is not later than the newest existing version <version>, and this migration of the kit is not as the birth card (.kit/owned.json) has it; put the file and the card back as the kit release has them, nobody edits a migration of the kit or gives it a new timestamp`
- **M2 on main**: there, putting the file back would be a changed migration, which is refused too.
  `<path>: the version is not later than the newest existing version <version>, and this migration of the kit is not as the birth card (.kit/owned.json) has it; it is on main already, so do not change it or put it back: the owner decides`
- **M3**, no readable card (rule 1), one line with all paths, because there is one cause:
  `the birth card (.kit/owned.json) cannot be read, so it cannot be seen whether <path>, <path> (not later than the newest existing version <version>) comes from the kit; put the card back as the kit release has it, or: <fix>`

A safety rule keeps its own line and gets none of these: `check:kit` names an edited kit file. The messages of `check:migrations` in the template and in an init app do not change.

### `check:snapshot`: the messages

`scripts/check-snapshot.sh` gets one variable `kit_case`, used in the first two messages below. `starter-overlays.mjs` replaces that assignment and that of `herstel` with the text for the starter, each as a cut that matches once.

- `kit_case` in the template: `if it comes from a template release, hold the update back (leave the PR open) until that cause has a fix that can be carried out (docs/nieuwe-app.md, error table)` (the text of now).
- `kit_case` in the starter: `if this PR brings a migration of the kit, also when the one that fails is your own and already on main, the update waits for the kit: leave the PR open and report it as a kit lesson. Nobody edits a migration of the kit or gives it a new timestamp`.
- `herstel` in the template: as now. In the starter: `give an older migration of your own, not on main yet, a newer timestamp; ` followed by the starter text of `kit_case`.

1. **The build in version order fails** (new; now `set -e` ends the script without a word). The first `runner.sh gen` gets the same form as the second: it fails, or there is no dump. Exit code 1, no comparison, no second build:
   `✗ check:snapshot: the build in version order fails, so nothing is compared. The first error in the runner output above is the starting point; dbmate does not reach a later migration. If a migration fails that is your own and not on main yet, repair it; <kit_case>.`
   It says "if", because the runner also fails without a migration being the cause, such as an image that cannot be pulled.
   If this build leaves a non-empty `schema-error.txt`, the message says that every migration applied and the schema files could not be generated, repeats the generator error with a prefix on every line, and asks the author to fix its cause and commit.
2. **The build in order of arrival fails**: the message of now, with `<kit_case>` as its last part. One change, in the template too: `If the failing migration is not on main yet` becomes `If the failing migration is your own and not on main yet`,
   because a migration of the kit in an update is not on main either.
3. **The two schemas differ**: the message of now, with `<herstel>` as its last part. In the template it stays the same.

A clash with a kit migration is red in the build where it shows. In version order the one that fails can be a migration of the app that is already on `main`, because the older one of the kit now runs before it: message 1 names that case.

`scripts/kit/migratie-volgorde.mjs` and `scripts/runner.sh` do not change: the second build already takes every older added migration, exempt or not.

## Acceptance criteria

All in a fixture repository whose `.claude` holds a file but no `gates.json`, on main and on the branch, unless the criterion says otherwise. "Older" is not later than the newest migration in the comparison point.

- **kit-migrations/AC-1** — Given an app whose newest migration on main is its own and not on the card, when a branch adds one or two older migrations that the card has with the same path and value, then `migratieOordeel` gives no error. Test: `test/rails/kit-migrations.test.ts`
- **kit-migrations/AC-2** — Given the same app, when a branch adds an older migration without an entry on the card, then it is red with M1; with an older kit migration beside it, only the own one is named. Test: `test/rails/kit-migrations.test.ts`
- **kit-migrations/AC-3** — Given an older added migration with an entry on the card, when its content differs by one byte, then it is red with M2. Test: `test/rails/kit-migrations.test.ts`
- **kit-migrations/AC-4** — Given an older added migration with an entry without `+x`, when the file has the right bytes but is executable, then it is red with M2. Test: `test/rails/kit-migrations.test.ts`
- **kit-migrations/AC-5** — Given an older added migration with an entry on the card, when it is a symlink to a file with the right bytes, then it is red with M2. Test: `test/rails/kit-migrations.test.ts`
- **kit-migrations/AC-6** — Given an older added migration whose value is in `kitFiles` only under another path, then it is red with M1. Test: `test/rails/kit-migrations.test.ts`
- **kit-migrations/AC-7** — Given an older added migration whose path and value are only in `seedFiles`, then it is red with M1. Test: `test/rails/kit-migrations.test.ts`
- **kit-migrations/AC-8** — Given two older added migrations, when the card cannot be read, then there is one line, M3, with both paths. A named test case for each form: missing, a folder, not JSON, JSON but no object, no `kitFiles`, `kitFiles` that is no object. Test: `test/rails/kit-migrations.test.ts`
- **kit-migrations/AC-9** — Given an older added migration, when its entry on the card is odd, then it is red with M2. A named test case for each form: no text, without `sha256:`, the hash in capitals. Test: `test/rails/kit-migrations.test.ts`
- **kit-migrations/AC-10** — Given a card that has the older added migration, when `.claude/gates.json` does not count as absent in the worktree, then the migration is red with the message of the template, without M1, M2 or M3. A named test case for each form: the maintenance key, invalid JSON, a broken symlink at that path, `.claude` itself a broken symlink. Test: `test/rails/kit-migrations.test.ts`
- **kit-migrations/AC-11** — Given the template (`.claude/gates.json` with the maintenance key on main), when one branch deletes that file and adds an older migration that breaks a safety rule, with a card that has it, then the migration is red with the message of the template and with its safety line. Test: `test/rails/kit-migrations.test.ts`
- **kit-migrations/AC-12** — Given an init app (`.claude/gates.json` without that key on main), when one branch does the same as in AC-11, then the outcome is the same, and `templateOntbreekt` is false. Test: `test/rails/kit-migrations.test.ts`
- **kit-migrations/AC-13** — Given a comparison commit without a folder `.claude`, and a worktree with that folder but without `gates.json`, when a branch adds an older migration that the card has, then it is red with the message of the template. Test: `test/rails/kit-migrations.test.ts`
- **kit-migrations/AC-14** — Given an init app that keeps its `.claude/gates.json`, when the branch adds a card that has the older added migration and the comparison commit has no card, then the verdict is the same as without that card. A named test case for each: green when the template ref has it, red when it has not, `templateOntbreekt` when that ref cannot be read. A fourth case has a migration that breaks a safety rule and is on the card but not in the template ref: its safety line stays. Test: `test/rails/kit-migrations.test.ts`
- **kit-migrations/AC-15** — Given an added migration, older or newer, that breaks a safety rule without a reason, when the card has it with the same value, then there is no error. Test: `test/rails/kit-migrations.test.ts`
- **kit-migrations/AC-16** — Given an added, newer migration that breaks a safety rule without a reason, when the card does not exempt it, then its safety lines stay, and no other line comes with them. A named test case for each: no entry, another value, no readable card. Test: `test/rails/kit-migrations.test.ts`
- **kit-migrations/AC-17** — Given `HEAD` on `origin/main` with a clean worktree, when the last merge added an older migration that the card has, then it is green. Test: `test/rails/kit-migrations.test.ts`
- **kit-migrations/AC-18** — Given the same, when the card has no entry for it, then it is red with M1 and the fix for main. Test: `test/rails/kit-migrations.test.ts`
- **kit-migrations/AC-19** — Given the same, when its content differs from its entry, then it is red with M2 on main, and not with the text for a PR. Test: `test/rails/kit-migrations.test.ts`
- **kit-migrations/AC-20** — Given the same, when the card cannot be read, then it is red with M3 and the fix for main. Test: `test/rails/kit-migrations.test.ts`
- **kit-migrations/AC-21** — Given an app without a template ref and without a reachable network, when the CLI judges an older migration that is on the card, then it exits 0 and fetches nothing. Test: `test/rails/kit-migrations.test.ts`
- **kit-migrations/AC-22** — Given the same, when the migration is not on the card, then the CLI exits 1 with M1, without a word about `template.repository` or a fetch. Test: `test/rails/kit-migrations.test.ts`
- **kit-migrations/AC-23** — Given a migration that is on main, when a branch changes it and gives the card its new value, then it is red with the existing "changed" line. Test: `test/rails/kit-migrations.test.ts`
- **kit-migrations/AC-24** — Given an older kit migration that is on the card, when its version is also that of a migration of the app, then the existing line about a version that occurs more than once stays. Test: `test/rails/kit-migrations.test.ts`
- **kit-migrations/AC-25** — Given an older added migration that the card exempts, when `volgordeHernoemingen` runs, then it is in the list, so the second build runs. Test: `test/rails/kit-migrations.test.ts`
- **kit-migrations/AC-26** — Given the script of the template, when the runner fails on `gen`, then `check:snapshot` exits 1 with message 1, does not start `gen-volgorde` and prints no `✓ check:snapshot`. Test: `test/scripts/check-snapshot-volgorde.test.ts`
- **kit-migrations/AC-27** — Given the script of the template, when the runner ends well on `gen` but leaves no dump, or an empty one, then the outcome is that of AC-26. Test: `test/scripts/check-snapshot-volgorde.test.ts`
- **kit-migrations/AC-28** — Given the script of the template with an older added migration, when the build in order of arrival fails, then the message advises a newer timestamp only for a failing migration that is `your own and not on main yet`. Test: `test/scripts/check-snapshot-volgorde.test.ts`
- **kit-migrations/AC-29** — Given the script of the starter (`starter/scripts/check-snapshot.sh`), when the build in version order fails, then the message says that the update waits for the kit, that nobody edits a migration of the kit or gives it a new timestamp, and that this also holds when the one that fails is the app's own and already on main. Test: `test/scripts/check-snapshot-volgorde.test.ts`
- **kit-migrations/AC-30** — Given the script of the starter with an older added migration, when the build in order of arrival fails, then the message has the same starter text and the names of the added migrations, and the advice of AC-28. Test: `test/scripts/check-snapshot-volgorde.test.ts`
- **kit-migrations/AC-31** — Given the script of the starter with an older added migration, when the two schemas differ, then the message has the same starter text, and does not advise a new migration. Test: `test/scripts/check-snapshot-volgorde.test.ts`
- **kit-migrations/AC-32** — Given an app from the starter whose main has a card, when `.claude/gates.json` without the maintenance key is there and the template ref has the older added migration, which also breaks a safety rule, then it is red with the message of the template and its safety line; also when that file is already on main. Test: `test/rails/kit-migrations.test.ts`
- **kit-migrations/AC-33** — Given a merge to main that deleted `.claude/gates.json` and added a card with its own older migration, in the template or an init app, when `check:migrations` runs on main afterwards, then it is red with the message of the template and the fix for main. Test: `test/rails/kit-migrations.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Kit migration newer than every existing one | the order rule does not select it; no second build is needed, because both orders are the same | n/a |
| Older kit migration and a new one of the app in one PR | the second build runs both after the existing ones, in version order (template-update/AC-7) | n/a |
| First commit of an app, without a parent | nothing is compared, as now (template-update/AC-8) | n/a |
| `.claude/gates.json` deleted and a card added in one PR, in the template or an init app | counts as the template, no exemption (AC-11, AC-12) | n/a |
| `.claude/gates.json` deleted in a PR that landed before | from then on the repository counts as an app from the starter; the owner lands a PR that touches that file | n/a |
| Kit migration already on main, and a later release changes it | red as "changed" (AC-23), until piece 4 is built | n/a |

### Known limits

- **An agent can put its own migration on the card.** Then `check:migrations` lets an older one through, and one that breaks a safety rule. Only `check:kit` stops that: the card must be equal to that of the release. Accepted by the owner on
  the plan card of 26 December 2026. It holds as long as `check:kit` is a required check, and the owner lands every PR with a migration.
- An init app that has a birth card on main counts as an app from the starter with a file of its own (AC-32), so it loses the exemption by the template ref until a PR takes the card away. No kit script puts a card there.
- In the case of AC-32 the message is that of the template: it advises a new timestamp and does not name `.claude/gates.json`, which is the cause. Remove that file, and when it is on `main` already, in a PR that lands before the kit release; a migration of the kit never gets a new timestamp.
- A local branch that forked before `.claude/gates.json` existed counts as an app from the starter. In CI the comparison commit of a PR is the tip of main, so it holds there.
- The second build compares the schema, not the rows, and it cannot tell whose migration is at fault: the message describes the case, the reader looks at the first error.
- In an app that lands two PRs in quick succession, the check on main can miss a commit (template-update, "Out of scope").

## Also affects

- `scripts/kit/check-migrations.mjs`: the exemption, the messages M1 to M3 and the comment at the top. A missing `.claude/gates.json` is judged with the comparison commit too.
- `scripts/check-snapshot.sh`, `scripts/kit/starter-overlays.mjs`, and `starter/scripts/check-snapshot.sh` through `node scripts/kit/starter-overlays.mjs --write`. `test/scripts/starter-overlays.test.ts` keeps them equal.
- R-DB-07 in `docs/framework.md` and, letter for letter, in `.claude/rules/database.md`: `in an app an unchanged template migration is exempt` becomes `in an app an unchanged migration of the template or the kit is exempt`. One
  phrase, because PR #1812 touches the same file.
- `.claude/skills/migration/SKILL.md`, step 1 (ships; the main session edits it): after "when `main` got a later migration meanwhile." comes `A migration that a kit release brings keeps its name and content, also when it is older than yours.`
- `starter/docs/landing-boundary.md`, "The kit check", after the list "Compared": `check:migrations` takes a migration of the kit that is older than yours because the birth card has it. That counts only together with a green `check:kit`, which proves the card.
- `docs/operations/template-app.md`, the table of red checks during a template update (init apps):
  - a new row above "in order of arrival … the schema differs". Check: `check:snapshot`: "the build in version order fails". Cause: a migration fails on a fresh database, for example one of the app that is already on `main`, because an
    older template migration now runs before it; or the runner itself failed, for example on an image. Do: take the first error in the runner output as the starting point. If the failing migration is your own and not on `main` yet, repair
    it. If a template migration is the cause, leave the PR unmerged until a template release fixes it, and report it as a lesson to the template;
  - the row "the build in order of arrival fails": "If the failing migration is not on `main` yet" becomes "If the failing migration is your own and not on `main` yet".
- Not changed: the always-loaded files of the starter ("never change a committed migration; add a new one" stays true), `.claude/skills/merge-conflicts/SKILL.md`, `.kit/starter.json`,
  `.kit/floor.json` (the order of migrations is no fixed outcome there) and `docs/roadmap.md`.
- Living specs, changed with this spec: `template-update` (Design: where an app from the starter gets its exemption) and `migration-safety` (Scope, and the known limit about the starter, which is now gone).
- A fragment in `docs/template-changelog.d/`, and the boxes of piece 1 in the ticket.
- Checks: `check:migrations`, `check:snapshot`. Unchanged: `check:kit`, `check:secdef`, `test:db`, `test/security/resources.ts`, permissions.
- Shipped text and code name the template repository nowhere and point to no file that stays behind.

## Out of scope

- Reserved names and a version pattern, so that kit and app cannot clash (piece 2): spec [kit-names](kit-names.md).
- The generated schema from the CI log in an app (piece 3).
- A listed replacement of a broken kit migration (piece 4). Until then an app that is stuck waits.
- `kit:update` (ticket 59), which writes the new files and the card.
- A standing CI job with a real build of an update.

## Test plan

**Permanent.** The criteria above: the exemption, its refusals and the messages with fixture repositories, and the shell script with a simulated runner. The tester writes them first. AC-10 to AC-14, AC-16 and AC-23 to AC-25 can
pass before the build: they guard what must not change. A criterion with named test cases has one test title per case. Existing tests of the order rule keep their text: their fixtures with an older migration all have a
`.claude/gates.json`. `test/scripts/english-strings-v.test.ts` (withdrawn) has a fixture that holds the messages of `check-snapshot.sh`: run it, and change it only if it turns red. `scripts/kit/ci-cause.mjs` finds message 1 by its first words, `✗ check:snapshot:`.

Commands: `pnpm exec vitest run test/rails test/scripts/check-snapshot-volgorde.test.ts test/scripts/starter-overlays.test.ts`, then `pnpm check:migrations`, `pnpm typecheck`, `pnpm lint`, `pnpm ratchet`.

**Once, with the real build** (OV-1, decided): a draft PR in the starter repository that is never landed. A cloud session cannot run the database image; the CI there can.

1. Check that `20261223120000_admin_recheck.sql` is still the newest migration on main of the starter. If not, the trial migration gets a version just before the newest one, and the names below follow.
2. In a throwaway worktree of the kit branch, never committed there: a trial migration `db/migrations/20261222000000_kit_trial.sql` (example), older than that one, with one new
   function `app.kit_trial()` (security invoker, `revoke all … from public`) and the line `-- migrate:down` that dbmate demands, and its line with class `intern` in `db/tests/functies.sql`.
3. `node scripts/kit/starter-assemble.mjs <folder> --trial --commit <SHA>` from that worktree. The assembler itself puts the migration on the card, so the card is not written by hand. The result goes on the branch of the draft PR.
4. **First run:** `check:migrations` is green, and `check:snapshot` is red only because the function is missing in `db/schema.snapshot.sql`. The full difference is in the log. That shows that the real build ran the migration.
5. Take that difference over in `db/schema.snapshot.sql` and push. **Second run, the evidence:** `check:migrations`, `check:snapshot` and `test:db` are green on one SHA, and the log of `check:snapshot` ends with
   `also in order of arrival (20261222000000_kit_trial.sql)`.
6. `check:kit` is red there, as it should be: the card names no release. Close the PR and delete the branch. The PR of this spec names the two runs and the SHA.

**What it proves, and what not.** It proves the real chain: assembler, card, exemption, dbmate in both orders, `pg_dump` and the tests. The newer migration on main there is one of the kit, not of an app. That makes no difference to what
runs: the order rule and the renaming read only the versions on main (`nieuwsteVersie`, `ouderToegevoegd`), never whose they are, and the card is asked only about added migrations. AC-1 holds the case with one of the app. A clash needs no
real build: that dbmate stops at a failing migration is known (lesson #810), and AC-26 to AC-31 hold what the script then says.

## Open questions

- **OV-1 ✅ decided** — The one-time proof runs as a draft PR in the starter repository that is closed and never landed. The newer migration on main there is one of the kit, not of an app: no step of the check reads whose it is, and AC-1
  holds the case with one of the app for good. Chosen by the main session on 26 December 2026, because it can be undone; the PR names it to the owner. Not chosen: a step in the workflow of that PR that puts `origin/main` on a commit with
  a migration of an app (no app has such a workflow), and a throwaway repository.
