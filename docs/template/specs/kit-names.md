---
status: approved
namespace: kit-names
---

# Reserved names of the kit

Piece 2 of ticket 58 of the plan `framework-refactor` (`docs/plans/backlog/app-updates.md` §9). Ultra: a gate and a rule about migrations (R-DB-07). The tester writes the tests first, `security-review` runs next to the reviewer, the owner lands the PR.
No new ADR: the owner chose the prefix `kit_` over a separate schema on the plan card of 26 December 2026.

## Goal

An app and a kit release can never pick the same database name or migration version by accident: new names of the kit start with `kit_`, new kit versions end in 60 to 99, and `check:migrations` keeps an app away from both.

Words: **kit**, **starter**, **birth card** and **init app** as in [kit-migrations](kit-migrations.md). **App**: an init app or an app from the starter. **Name**: what a migration gives to a database object.

This stops accidents. It is no defence against someone who wants to get round it: "Known limits" says what is not seen.

## Roles and who sees what

| Who | Notices |
|---|---|
| Agent who writes a migration of an app | `check:migrations` is red on a name that starts with `kit_`, on a name the kit already has, and on a version that ends in 60 to 99 |
| Agent who writes a migration of the kit | red on a new name without `kit_`, and on a version that ends in 00 to 59; the message gives the file name to use |
| Agent or owner who takes a kit release in an app | nothing: a migration as on the birth card or in the template ref is the kit's and is not judged as one of the app |

No permission, route or screen. The owner still lands every PR with a migration.

## Data changes (with grants)

n/a — no migration, table, grant or policy; only how a check judges migrations. No existing name or version changes.

## Routes and error codes

n/a — no API route or permission; the messages are under "Reuse and UX".

## Integration

n/a — no external service. An init app may fetch the template as it does now (AC-24), only when an added migration has an error.

## Copy the shape of

- `scripts/kit/check-migrations.mjs` — `veiligheid`: judge the added migrations first, ask for the exemption only when one is red; and `exemptionSource`, `asOnCard`, `cardKitFiles` and `inTemplate`, reused as they are
- `scripts/kit/migration-safety.mjs` — a pure module over the text of a migration, without an import from `scripts/kit/check-migrations.mjs`
- `scripts/kit/migration-statements.mjs` — `readStatements`, `nameAt`, `tableAt`, `skipAny`: names are read with these, not with a new pattern
- `test/rails/kit-migrations.test.ts` — fixture repositories with a card, an init app and the template
- `test/rails/migration-safety-added.test.ts` — the CLI with a redirected fetch

## Reuse and UX

- Existing components: the readers above and `shown` of `scripts/kit/kit-card.mjs`, through which every printed name goes.
- New: `scripts/kit/kit-names.mjs` (`definedNames(sql)` and the rules, pure) and `scripts/kit/kit-names.json` (the fixed list). In `check-migrations.mjs` one new exported verdict, `reservedVerdict(root, base, templateRef)`, with the same
  result type as `migratieOordeel`. The CLI joins the two, as it already does with `vormFouten`, so `migratieOordeel` and what existing tests expect of it stay the same.
- States, focus order and keyboard: n/a, no screen.

### Which names count

Only **added** migrations (`ouderToegevoegd`), only the up section, only what the statement itself makes:

| Statement | Name | Stands in |
|---|---|---|
| `create` of a table, foreign table, view (also materialized or recursive), sequence, type, domain, function, procedure, aggregate or statistics | the last part | its schema |
| `create schema` | the name | nothing |
| `create [unique] index` with a name | the name | the schema of its table |
| `create` of a trigger, constraint trigger, policy or rule | the name | its table |
| `constraint <name>` in `create table`, `create domain`, `alter table` or `alter domain`, not directly after `drop`, `validate`, `alter` or `rename` | the name | that table or domain |
| `alter … rename to <name>` | the new name | where the old one stood |
| `alter table` or `alter domain … rename constraint … to <name>` | the new name | that table or domain |

- `or replace`, `if not exists`, `concurrently`, `unique` and `unlogged` make no difference. A temporary table, view or sequence, and a name in `pg_temp`, do not count: they are gone after the session.
- **The prefix is on the last part only.** `app.kit_x` starts with `kit_`; `kit_x.a` does not. That is enough: when every new kit name has it and no app name has it, the two are never equal, whatever the schema.
- Names compare as Postgres folds them: `KIT_X` and `"kit_x"` are `kit_x`; `"KIT_X"`, `kit`, `kitchen` and `my_kit_x` do not start with `kit_`.
- A name without a schema stands in `public`, until a `set [local | session] search_path` with `=` or `to`. After that it stands in the first schema of that statement, written as `app`, `"app"` or `'app'`. `set search_path … default`, `reset search_path` and `reset all`
  bring `public` back.
- A search path with more than one schema gives a **new** object the first one, as in Postgres. A table that a policy, trigger, rule, index, constraint or rename names without its schema can stand in any of them, so there the schema is unknown.
- With any other value (`''`, `"$user"`, `U&"…"`, `set schema …`) the schema is **unknown** until the next one that can be read. An unknown schema never makes a name free: an app is refused a name that is on the list in any schema, and for the kit it counts
  neither as listed nor as in `better_auth`, so only `kit_` or a name with its schema is green.
- The escapes of a name written as `U&"…"` are not decoded, so nobody knows which name it is. For the kit it does not start with `kit_`; for an app it is not judged (Known limits). A line shows it as written, such as `public.U&"kit_x"`; an unknown schema is shown as `?`.
- Everything else is free: calling, reading, granting on, commenting on, dropping or pointing a foreign key, trigger or policy at an object of the kit; a column, a role; text in a comment, a string or the body of a function.
- A policy, trigger or index of an app on a table of the kit is judged by its own name, as on any table. With a name of its own it is free and cannot clash.

### The fixed list

`scripts/kit/kit-names.json`: `{ "$comment": …, "names": [...] }`, sorted: the 129 names in the schema of commit `61bd5668f`, without a kind. A schema is `app`, a name in a schema
`app.audit`, a name on a table `public.files.files_select_own`.

It holds every schema, table, view, function, sequence, index, trigger, policy and constraint, also those that Postgres named itself. Not in it: what is in `better_auth`, and `public.schema_migrations` with its key, which dbmate makes. No kind is
needed: a listed name is the kit's as a whole, so an app cannot use `app.audit` for a table either. The list never grows: a new name has the prefix. A list that is empty, or holds something that is not text, stops the check with an error.

It does two things:

- **For the kit** a listed name is allowed without `kit_`, so a later migration can replace `app.audit` or drop and remake `files_select_own`.
- **For an app** a listed name is refused. Most would fail in the build ("already exists"), but `create or replace` of a function, view or trigger, and `create` after `drop`, win without a word:
  `db/migrations/20261223120000_admin_recheck.sql` of the kit replaces four functions in just that way. The next kit release then replaces the version of the app, or builds on something that is no longer there.

`better_auth` is exempt from the prefix for the kit: Better Auth makes those names (`scripts/auth-schema.mjs`) and expects them. An app may not use `kit_` there either; other names there are not judged (Known limits).

### The version

A version of the kit ends in **60 to 99**; one of an app ends in 00 to 59. `dbmate new` and `pnpm new:resource` write the clock in UTC, and the seconds of a clock stop at 59.

- It stays 14 digits, so `NAAM`, the order rule, `migratie-volgorde.mjs` and dbmate work as they are. dbmate 2.39.0 sorts it as text and reads no time in it: it ran `…103059`, `…103075`, `…103100` in that order.
- The kit takes the timestamp of `dbmate new` and makes the last two digits 60, or one more than the highest that `db/migrations` already has from 60 up in that minute. That is later than the clock it came from, so "later than the newest" holds as before.
  The message works that number out. Advice given earlier in the same run counts as taken, in version order; after 99 comes 60 in the next minute of the clock (after `…105999` comes `…110060`), and there the same rule holds again.
- The 24 existing versions all end below 60. The check judges only added migrations, so it needs no list of them; the test that reads the repository of the kit has the exact 24 (AC-34).
- `migratieVersie` in `scripts/kit/new-resource.mjs` counts on from the newest version when that is later than the clock. It would then make a version of the kit. When the last two digits of the result are 60 or more, it takes the next round hundred.

Not chosen: a year far ahead or a fixed first digit (breaks "later than the newest" for every app after it), and a mark in the file name (dbmate knows a migration by its version only, so two could still be equal).

### Which side a repository is on

Decided by the **comparison commit** alone (`bestaand` in `vergelijkingspunt`), so no PR can change the side it is judged on in CI:

| In the comparison commit | Side |
|---|---|
| a birth card, or its absence cannot be read | app |
| no card, and `.claude/gates.json` for which `isTemplateGates` is true | kit |
| anything else | app |

An app from the starter always has its card on main (`check:kit` is red without it), so it can never become the kit. A migration in an app that `exemptionSource` recognizes, by the card or by the template ref, is the kit's: neither its names
nor its version are judged. Its findings are used as they are, also where it gives no exemption. On the side of the kit it is not asked: there nothing is exempt.

### The messages

`<file>` is `db/migrations/<name>.sql`; `<name>` is the full name as on the list. One line per name, one per version. `<rename>` is in a PR `give yours another name`, on main `it is on main already, so do not change it: the owner decides`.

- **App, prefix:** `<file>:<line>: <name> starts with kit_, and such names are kept for the kit; <rename> (R-DB-07)`
- **App, list:** `<file>:<line>: <name> is a name of the kit (scripts/kit/kit-names.json), and a later kit release may replace or drop it; <rename> (R-DB-07)`
- **App, version:** `<file>: the version ends in <nn>, and 60 to 99 is kept for the kit; <new version> (R-DB-07)`, where `<new version>` is in a PR `give your own migration a new timestamp (rename the file)`, on main the text of `<rename>` for main
- **App, closing line**, once per file after its lines, in a PR: `<file>: did a kit release bring this migration? Then put the file and the card back as the kit release has them`
- **App, closing line on main**, where putting the file back would be a changed migration, which is refused too: `<file>: did a kit release bring this migration? Then do not change it or put it back: the owner decides`
- **Kit, prefix:** `<file>:<line>: <name> is a new name of the kit and does not start with kit_; put kit_ before the last part (R-DB-07)`; on main the part after `;` is that of `<rename>` for main
- **Kit, version:** `<file>: a migration of the kit has a version that ends in 60 to 99, so that no clock gives an app the same one; rename it to <new file name> (R-DB-07)`, with the number of "The version"; on main the part after `;` is that of `<rename>` for main

The success line of the CLI does not change. A name that starts with `kit_` gives only the prefix line. A migration that the lexer cannot read has no name lines, but its version is judged: that stands in the file name.

Without a comparison commit (`origin/main` cannot be read, or a first commit without a parent) `reservedVerdict` returns no errors and `templateOntbreekt` false. `migratieOordeel` already gives the line about an unreadable `origin/main`, so it appears once.

## Acceptance criteria

Every fixture has one migration on main and adds a newer one, unless the criterion says otherwise. "Red" is exactly the lines above for that case, "green" an empty list. Criteria in `test/rails/kit-names.test.ts` are on the pure rules, for the side they name.

- **kit-names/AC-1** — Given an app, when a migration makes an object with a name that starts with `kit_`, then it is red with the prefix line on the line of the statement. A named test case for each kind of the first four rows under "Which names count", and one each with `or replace`, `if not exists`, `unique`, `concurrently` and `unlogged`. Test: `test/rails/kit-names.test.ts`
- **kit-names/AC-2** — Given an unknown schema after `set search_path = ''`, then for an app `create table files` is red with the list line and `create table invoices` is green, and for the kit `create table files` and `create table passkey` are red and `create table kit_x` is green. A second test case has the same after `set schema 'better_auth'`. Test: `test/rails/kit-names.test.ts`
- **kit-names/AC-3** — Given an app, when a constraint gets a name that starts with `kit_`, then it is red with the prefix line. A named test case for each: `create table`, `create domain`, `alter table … add`, `alter domain … add`. Test: `test/rails/kit-names.test.ts`
- **kit-names/AC-4** — Given an app, when `alter … rename to`, `alter table … rename constraint … to` or `alter domain … rename constraint … to` gives a name that starts with `kit_`, then it is red; when it renames such a name to one of its own, it is green. Test: `test/rails/kit-names.test.ts`
- **kit-names/AC-5** — Given an app, then `KIT_X`, `"kit_x"` and `app.kit_x` are red, and `"KIT_X"`, `kit`, `kitchen`, `my_kit_x`, `kit_x.a` and `U&"kit_x"` are green. Test: `test/rails/kit-names.test.ts`
- **kit-names/AC-6** — Given an app, when a migration makes a listed name, then it is red with the list line. A named test case for each: `create or replace function app.is_mfa_admin()`, `create or replace view app.accounts`, a policy `files_select_own` on `public.files`, an index `audit_log_actor_idx` on `app.audit_log`, a table `app.audit`. Test: `test/rails/kit-names.test.ts`
- **kit-names/AC-7** — Given an app, when it uses the last part of a listed name elsewhere, such as a table `public.audit_log` or a policy `files_select_own` on `public.invoices`, then it is green. Test: `test/rails/kit-names.test.ts`
- **kit-names/AC-8** — Given an app, then `create table files` is red with the list line and `create table roles` is green; `create table roles` is red after `set local search_path = app`, and green again after `reset search_path`. A named test case for each other form: `to app`, `= "app"`, `= 'app'`, `= app, public`, and back with `to default` and `reset all`. Test: `test/rails/kit-names.test.ts`
- **kit-names/AC-9** — Given an app, then every free use under "Which names count" is green with a kit name in it. A named test case for each: foreign key, grant, comment, drop, `execute function`, a policy with a name of its own on `public.files`, a column, a temporary table, a function body, a string, a comment. Test: `test/rails/kit-names.test.ts`
- **kit-names/AC-10** — Given an app, then a version that ends in 60 or 99 is red with the version line, and one that ends in 00 or 59 is green. Test: `test/rails/kit-names.test.ts`
- **kit-names/AC-11** — Given the kit, when a migration makes two new names without `kit_` and one with it, then it is red with one line for each of the two; a new name `"KIT_X"` is red too, and `U&"kit_x"` is red and shown as `public.U&"kit_x"`. Test: `test/rails/kit-names.test.ts`
- **kit-names/AC-12** — Given the kit, when a migration replaces a listed function, drops and remakes a listed policy, or makes a temporary table, then it is green. Test: `test/rails/kit-names.test.ts`
- **kit-names/AC-13** — Given the kit, then a version that ends in 00 or 59 is red with the version line, and one that ends in 60 or 99 is green. Test: `test/rails/kit-names.test.ts`
- **kit-names/AC-14** — Given the kit, when a migration makes `better_auth.passkey`, or `passkey` with an index and a constraint after `set local search_path = better_auth`, then it is green; a table made after `reset search_path` is red. Test: `test/rails/kit-names.test.ts`
- **kit-names/AC-15** — Given an app and an added migration that the lexer cannot read, with a version that ends in 60, then the verdict has only the version line and the closing line, and the line of `migration-safety` stays in that of `migratieOordeel`. Test: `test/rails/kit-names-check.test.ts`
- **kit-names/AC-16** — Given an app from the starter, when its own added migration has two `kit_` names, then it is red with two prefix lines and the closing line for a PR once; a migration that is on main and has such a name gives nothing. Test: `test/rails/kit-names-check.test.ts`
- **kit-names/AC-17** — Given an app from the starter, when an added migration with `kit_` names, a listed name and a version that ends in 60 is as on the card, then it is green. Test: `test/rails/kit-names-check.test.ts`
- **kit-names/AC-18** — Given the same, when its content differs from the card, or the card cannot be read, then it is red with its lines and the closing line for a PR. Test: `test/rails/kit-names-check.test.ts`
- **kit-names/AC-19** — Given the template, when a branch adds a migration with a plain name and a plain version, then it is red with both lines of the kit. Test: `test/rails/kit-names-check.test.ts`
- **kit-names/AC-20** — Given the template, when the branch also deletes `.claude/gates.json` or takes the maintenance key out of it, then the outcome is that of AC-19. Test: `test/rails/kit-names-check.test.ts`
- **kit-names/AC-21** — Given an init app, when a branch adds the maintenance key together with a migration that has `kit_` names and a version that ends in 60, then it is red as an app. Test: `test/rails/kit-names-check.test.ts`
- **kit-names/AC-22** — Given an app from the starter, when `.claude/gates.json` with the maintenance key is added in the branch, or is on main beside the card, then such a migration is red as an app. The card has the migration as it is, so only the missing exemption makes it red. Test: `test/rails/kit-names-check.test.ts`
- **kit-names/AC-23** — Given an init app, when such a migration is in the template ref with the same content, then it is green; without a template ref it is red and `templateOntbreekt` is true. Test: `test/rails/kit-names-check.test.ts`
- **kit-names/AC-24** — Given an init app without a template ref, when the CLI judges such a migration that the template has, then it fetches the template and exits 0. Test: `test/rails/kit-names-check.test.ts`
- **kit-names/AC-25** — Given `HEAD` on `origin/main` with a clean worktree, when the last merge added a migration of the app with a `kit_` name and a version that ends in 60, then its lines and the closing line have the text for main. Test: `test/rails/kit-names-check.test.ts`
- **kit-names/AC-26** — Given the same in the template, with a plain name and a plain version, then its lines have the text for main. Test: `test/rails/kit-names-check.test.ts`
- **kit-names/AC-27** — Given an app with an older migration of its own that has a `kit_` name, when the CLI runs, then it exits 1 with the line of the order rule, then the prefix line and the closing line. Test: `test/rails/kit-names-check.test.ts`
- **kit-names/AC-28** — Given no comparison commit, when a migration has a `kit_` name and a version that ends in 60, then `reservedVerdict` gives no errors and `templateOntbreekt` false. A named test case for each: `origin/main` cannot be read, a first commit without a parent. Test: `test/rails/kit-names-check.test.ts`
- **kit-names/AC-29** — Given the kit and a version that ends in 15, then the version line advises 60; with 60 and 62 of that minute in `db/migrations` it advises 63; with two such versions in one run 60 and 61, in version order; with 99 taken, 60 in the next minute. Test: `test/rails/kit-names.test.ts`
- **kit-names/AC-30** — The fixed list equals the names in the lines of `pg_dump` in the snapshot of commit `61bd5668fe6976e3712201151b7556ab2d01178b`, kept as a fixture and read by a parser of the test itself, without `better_auth.*` and `public.schema_migrations` with its key. A line that makes something and that the test cannot read fails it. Test: `test/rails/kit-names-list.test.ts`
- **kit-names/AC-31** — In the template, every such name in `db/schema.snapshot.sql` of now is on the list or starts with `kit_`. Test: `test/rails/kit-names-list.test.ts`
- **kit-names/AC-32** — `definedNames` finds in the 24 migrations every name of the fixed list, except the 33 that Postgres made itself (31 constraints, 2 sequences), which the test names one by one. Test: `test/rails/kit-names-list.test.ts`
- **kit-names/AC-33** — `definedNames` finds in the 24 migrations no name outside the list, except those in `better_auth` and the trigger `app.audit_log.audit_log_no_delete`, which a later migration dropped. Test: `test/rails/kit-names-list.test.ts`
- **kit-names/AC-34** — In the template, every migration in `db/migrations` has a version that ends in 60 to 99, except the 24 whose exact versions the test names. Test: `test/rails/kit-names-list.test.ts`
- **kit-names/AC-35** — Given a newest version later than the clock, when `pnpm new:resource` counts on and the result ends in 60 or more (after one that ends in 59, or in 60), then it takes the next round hundred; after one that ends in 00 it is one higher, as now. Test: `test/rails/new-resource.test.ts`
- **kit-names/AC-36** — Given an app, then the migration that `pnpm new:resource probe-invoices` writes is green, and that of `kit-notes` is red with the prefix line for its table, index and policies. Test: `test/rails/kit-names-check.test.ts`
- **kit-names/AC-37** — `scripts/kit/kit-names.mjs` and `scripts/kit/kit-names.json` are in the assembled starter with class `kit`. Test: `test/scripts/starter-manifest.test.ts`
- **kit-names/AC-38** — Given an app after `set local search_path = app, public`, when it drops and remakes the policy `files_select_own` on `files`, then it is red with the list line and the schema shown as `?`; with its own policy name it is green. Test: `test/rails/kit-names.test.ts`
- **kit-names/AC-39** — A fixed list without names, or with an entry that is not text, is refused with an error that names the file. Test: `test/rails/kit-names.test.ts`
- **kit-names/AC-40** — Given a comparison commit with neither a card nor `.claude/gates.json`, or with a card that is no JSON, when a branch adds a migration with a `kit_` name, then it is red as an app. A named test case for each. Test: `test/rails/kit-names-check.test.ts`
- **kit-names/AC-41** — Given an app, when a migration makes the same `kit_` name twice in the up section and another one after `-- migrate:down`, then there is one line, on the first statement. Test: `test/rails/kit-names.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| First commit of an app (AC-28), or a comparison commit without migrations | nothing is judged, as in the order rule | n/a |
| A migration of the app in the same PR as `pnpm app:init` | judged as the kit's, because main still is the template; land the init first | n/a |
| A changed migration | not judged here: "changed" is red already | n/a |
| A file name that is not `<14 digits>_<name>.sql` | the existing name line; its names are judged, its version is not | n/a |
| A resource called `kit-…` in an app | the generator makes it, the check is red (AC-36); start again with another name | n/a |
| A kit migration that renames a table on the list, such as `public.files` to `public.kit_files` | green, but its policies, triggers and constraints then stand on a table that is not on the list: AC-31 is red until they have `kit_` too. The old name stays on the list | n/a |
| A migration of an app that renames an object of the kit to a name of its own | not judged: it makes no reserved name ("Out of scope") | n/a |
| A kit migration that adds a constraint without a name to an existing table | the reader does not see it; AC-31 is red as soon as the snapshot has it, so give it a name with `kit_` | n/a |

### Known limits

What the reader does not see, and what still catches it:

- **SQL in a string**: `do`, `execute format(…)`, and a call of a function made in the same file that runs `create`. `migration-safety` (rule `dynamic-sql`) makes each of these red without a written reason, so a reviewer looks. In the kit AC-31 finds the
  name in the snapshot. In an app the name shows when a kit release brings the same one: the build of `check:snapshot` fails with "already exists".
- **Names that Postgres makes** for a constraint, index or sequence without one. They follow the name of the table, so on a `kit_` table they have the prefix. On an existing table AC-31 finds them.
- **Other statements**: every kind that the table above does not name, such as `select … into`, objects inside `create schema`, `set schema`, the sequence name of an identity column, event triggers, text search objects, extensions, casts, operators, collations, publications, servers. In the kit AC-30 and AC-31 fail on a line of the snapshot they cannot read.
- `U&"…"` in an app is not refused (AC-5). Nobody writes that by accident. `select set_config('search_path', …)` is not read either; the rules do not allow it there (R-CODE-08).
- **`better_auth`**: an app that adds a plugin of Better Auth gets the names of that plugin. If the kit adds the same one later, the build of the update fails. A prefix cannot help there.
- **The search path** is read per file and per statement: a schema that does not exist, a `set local` that ended at a `commit`, and a `set` without `local` in an earlier file are not seen.
- **A file that git does not know yet** is not judged, as in the order and safety rules: after `dbmate new` or a rename, `git add` it first. CI sees every committed file.
- **The side on a branch from before `pnpm app:init`** is that of the commit it was cut from, so a local run there judges as the kit. CI builds the merge with main and judges as an app.
- **An index or an added constraint on a temporary table** of the kit is judged as on any table, so it needs `kit_` too. It is gone after the session, but the message says what to do.
- **Columns** are no names here. A migration of the kit that adds a column which an app put on the same kit table fails in the build.
- An init app that lands the maintenance key, or a `.claude/gates.json` that is no valid JSON, on main counts as the kit from then on, as in `kit-migrations`. The owner lands a PR that touches that file.
- Where `exemptionSource` gives no exemption in an app (an app from the starter with its own `.claude/gates.json`, kit-migrations/AC-32), a migration of the kit is red here too. The way out is the same: take that file away first.
- An app made before this rule keeps the names it has: only added migrations are judged. No real app exists yet.

## Also affects

- `scripts/kit/check-migrations.mjs`: `reservedVerdict`, the CLI that joins it, and the comment at the top. `scripts/kit/new-resource.mjs`: `migratieVersie`. `.kit/starter.json`: the two new files in `files`; class `kit` through the existing pattern, or a new line if none matches.
- R-DB-07 in `docs/framework.md` and, letter for letter, in `.claude/rules/database.md`: after "on main the check compares afterwards with the previous commit)" comes `; names that start with kit_, the names in scripts/kit/kit-names.json and versions that end in 60 to 99 are the kit's: an app makes none, and a new migration of the kit makes only kit_ names (or listed ones) with such a version (check:migrations, spec kit-names)`, with the code words in backticks. The line "Enforced by" gets `reserved names, spec kit-names` at `check-migrations`.
- `.claude/skills/migration/SKILL.md`, step 1 (ships; the main session edits it), at the end: `Names that start with kit_ and versions that end in 60 to 99 are the kit's. In an app use neither, and make no object under a name the kit has (scripts/kit/kit-names.json). In the kit every new name starts with kit_, and the last two digits of the timestamp become 60, or the next free number up to 99.`
- `docs/gouden-pad.md` and `starter/docs/gouden-pad.md`, step 2 (Migration): `Names that start with kit_ are the kit's (skill migration, step 1).`
- `docs/operations/template-app.md`, the table of red checks (init apps), a row under "changed or deleted". Check: `check:migrations`: "kept for the kit" or "is a name of the kit". On a migration of the app: give it another name or a new timestamp. On one of the template: the advice of the row about "the same message on a migration of the template"; an init app has no card to put back.
- `docs/plans/backlog/app-updates.md` §9 ("a name prefix or a schema" becomes "the name prefix `kit_`") and the two boxes of piece 2 in ticket 58.
- Living spec `kit-migrations`, "Out of scope": the line about reserved names points here. `resource-generator` and `template-update` state nothing that becomes untrue.
- Existing tests: `test/rails/new-resource.test.ts`, "phase 2 follows the file plan", expects the newest version plus one. That fails as soon as the newest migration ends in 60, so its expected version follows the rule of AC-35 (reason in the PR).
- A fragment in `docs/template-changelog.d/`, kind `added`: what is refused in an app, and that a migration already on `main` is not judged.
- Not changed: the five always-loaded files of the starter (4 bytes left; the message and the skill carry the rule), `AGENTS.md`, `starter-overlays.mjs` and its overlays (they touch neither names nor versions), `.kit/floor.json`, `scripts/runner.sh`,
  `scripts/kit/migratie-volgorde.mjs`, `scripts/kit/templates/migratie.sql.tmpl`, `docs/roadmap.md`, and `docs/plans/backlog/split-inventory.md`, which is a frozen record; the list that counts is `.kit/starter.json`.
- Shipped text and code name the template repository nowhere and point to no file that stays behind.
- Checks: `check:migrations`, `check:new-resource` (its base is an app: `scripts/kit/draai-proef.mjs:67` puts `origin/main` on the commit after `app:init`, before the generator runs, so it needs no change; were that to change, the job itself is red), `check:budget` (a `Factory-growth:` line in the PR body). Unchanged: `check:secdef`, `check:snapshot`, `check:kit`, `test:db`, `test/security/app/resources.ts`, permissions.

## Out of scope

- A new name for anything that exists.
- An app that changes or drops an object of the kit without making one under its name. The owner lands every migration.
- Names outside the database: files, routes, permissions, error codes.
- Pieces 3 and 4 of the ticket.

## Test plan

**Permanent.** The criteria above. The tester writes them first. The risk is in the side and the exemption (AC-16 to AC-26) and in the list (AC-2, AC-6, AC-8, AC-30 to AC-34): there a mistake lets an app through or blocks a kit release. AC-7, AC-9, AC-12, AC-17 and AC-28 can
pass on a stub: they guard what must stay free. A criterion with named test cases has one title per case. AC-31 and AC-34 hold in the template only: their tests also run in an init app and in the copy of `check:new-resource`, so there they check nothing
(`isTemplateGates` on `.claude/gates.json`). The fixture of AC-30 is made with `git show 61bd5668f:db/schema.snapshot.sql`, not by hand and not from the list.

Commands: `pnpm exec vitest run test/rails test/scripts/starter-manifest.test.ts`, then `pnpm check:migrations`, `pnpm typecheck`, `pnpm lint`, `pnpm ratchet`.

**Once, before the PR is ready.** In a throwaway worktree of the branch: a migration with one plain name is red in `pnpm check:migrations` with both lines of the kit, and after the advice of the messages it is green. The PR names the output.

**What it does not prove:** a kit release with a `kit_` object in a real app. That comes with the first such migration and with ticket 59.

## Open questions

- **OV-1 ✅ decided** — An app may not make an object under a name that the kit already has. That follows from the box of the ticket ("refuses an app migration that uses them"); otherwise the next kit release silently undoes what the app made. An app that needs
  its own version asks for a change in the kit. Decided by the main session on 26 December 2026; the PR names it to the owner.
- **OV-2 ✅ decided** — That follows from the plan card the owner agreed to ("new database objects of the framework start with `kit_`"). A new feature that the kit gives as an example, as `files` now, gets `kit_` names too: its migration is the kit's (`.kit/starter.json`, class `kit`) and also reaches apps that exist, which may have a table of that name. Only `files` and what
  is on the list keep their plain names; what an app makes itself, also with `pnpm new:resource`, never has the prefix. Decided by the main session on 26 December 2026; the PR names it to the owner.
