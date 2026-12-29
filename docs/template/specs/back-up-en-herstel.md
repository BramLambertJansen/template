---
status: proposed # voorstel | goedgekeurd | vervallen — architect of hoofdsessie zet de status in het voorstel, de merge door de eigenaar is het besluit (ADR 0046); gebouwd volgt uit de AC-dekking (ADR 0104)
namespace: backup
---

# Backup and restore

Elaboration of [ADR 0108](../adr/0108-back-up-en-herstel.md) (proposed); roadmap item ST-10a. Can only become
`goedgekeurd` after the merge of that ADR.

| Part | Content | Waits for | ACs |
|---|---|---|---|
| **A — backup, alarm, drill, restore** | role `app_backup`, `deploy/backup.env`, image and service in `deploy/backup/`, prune workflow, post-restore SQL, runbook, recovery sheet template | ADR 0108 | AC-1 to AC-16 |
| **B — release** | export before every release, gate on marker file and recovery sheet | A, and the release workflow of ST-10 | AC-17 to AC-19 |

## Goal

Every app from the template puts an encrypted export every night in a folder it chooses itself, notices within a day when
that stops, proves every week that the export can be restored, and can be restored after a disaster by someone other than
the builder.

## Roles and who sees what

| Who | May |
|---|---|
| `app_backup` (database role) | read everything, including `better_auth`; no write privilege at all |
| backup job on the host | export, encrypt with the public key, add to the folder and list; not delete |
| drill on the host | the private key and an identity that may read the folder (accepted risk, ADR 0108 point 6) |
| prune job (scheduled workflow in a protected environment) | list and delete old exports; knows no database secret and no private key |
| `app_migrator` | restore and run the post-restore SQL; owner of the tables |
| holders of the recovery sheet (two people, in the app ADR) | private key, access to the folder, `AUTH_SECRET` and the other production secrets |
| every role in the app | nothing; the app does not know about backups |

## Data changes (with grants)

No migration. One role in `db/init/01-roles.sql` and in the runbook for managed databases (R-DB-01):

```sql
create role app_backup login bypassrls;
grant pg_read_all_data to app_backup;
alter role app_backup set statement_timeout = '30min';
grant connect on database app to app_backup;
```

Owner of nothing, member of no role other than `pg_read_all_data`. `db/tests/role_attributes.sql` gains: of the five
roles of the template plus `app_backup`, only `app_backup` has `BYPASSRLS` and none of them `superuser`;
`pg_read_all_data` has exactly one member (`app_backup`) and `pg_write_all_data` none; `app_backup` has a
`statement_timeout` (R-DB-02; `pg_dump` sets it to 0 itself, so it does not limit the export); according to `has_table_privilege`, `has_schema_privilege` and `has_function_privilege`
`app_backup` has no `insert`, `update`, `delete`, `truncate`, `create` or `execute` on a function of class `client` or
`auth`; and even after `set transaction read write` an insert fails with 42501.

The post-restore step is not a database function but an SQL file in the image (`db/backup/after-restore.sql`) that runs
as `app_migrator`. `app_migrator` owns the tables in `better_auth` and is a member of `app_definer` (the insert policy
on `app.audit_log`). No privileges are added; R-DB-14 and the allowlist in `db/tests/invariants.sql` stay the same.

## Routes and error codes

No route. The scripts end with a fixed code on the error output and exit code 1:

| Code | When |
|---|---|
| `CONFIG_INVALID` | `deploy/backup.env` lacks a mandatory key or has an invalid value |
| `VERSION_MISMATCH` | `pg_dump` has a different major than the server |
| `ALREADY_RUNNING` | another run holds the lock (`flock`) for longer than 10 minutes |
| `UPLOAD_FAILED` | not in the folder after three attempts, or size or hash does not match |
| `RESTORE_FAILED` | `pg_restore` or the migration fails |
| `CHECK_FAILED:<code>` | a pgTAP file or restore check fails; `<code>` is that of the check |
| `TARGET_NOT_EMPTY` | the target of `herstel naar` already has a schema `app` or a table `public.schema_migrations` |
| `NO_RECENT_DRILL` | no marker file of a successful drill in the last eight days |
| `NO_RECOVERY_SHEET` | `BACKUP_RECOVERY_SHEET_CONFIRMED` is missing or older than twelve months |

## Setup: `deploy/backup.env`

One file per app, in git, no secrets. Plain `SLEUTEL=waarde` lines, so the shell scripts read it without an extra tool.
A zod schema in `scripts/` validates it in `gate:fast`; at start the scripts only check that the mandatory keys are
present. Mandatory: `BACKUP_FOLDER`, `BACKUP_PUBLIC_KEY`, `BACKUP_KEEP_DAYS`. Optional:
`BACKUP_RECOVERY_SHEET_CONFIRMED`; backups also run without it, only the production gate demands it.

```sh
BACKUP_FOLDER=verenigingsdrive:Back-ups/ABAS
BACKUP_PUBLIC_KEY=age1…
BACKUP_KEEP_DAYS=30
BACKUP_RECOVERY_SHEET_CONFIRMED=2026-12-01
```

- `BACKUP_FOLDER` is an rclone address: by default a shared Drive or SharePoint; also a Storage Box or S3-like storage.
  The app ADR records the choice, how the writer cannot delete, and whether the app covers the overwrite risk (ADR 0108
  point 6) with other storage.
- `BACKUP_KEEP_DAYS` is at least 7. At least seven exports always remain.
- The owner sets `BACKUP_RECOVERY_SHEET_CONFIRMED` via a PR, on the day the recovery sheet is complete with two people,
  and again after every change of a secret and at least once a year.

The schedule is not in this file but in the scheduler of the host (cron or a systemd timer; runbook "Planner instellen").

**Secrets per place**

| Place | Secrets |
|---|---|
| host, backup job | `BACKUP_DATABASE_URL` (as `app_backup`), rclone configuration of the writer, `SMTP_URL` with sender and recipient of the failure mail, `BACKUP_HEARTBEAT_URL` |
| host, drill | in addition the private key, the passwords of the roles for the throwaway database and `BACKUP_DRILL_HEARTBEAT_URL` |
| prune job | only the rclone configuration of the pruner, in a protected GitHub environment |
| release workflow (part B) | if the release runs on the host: the writer; otherwise an identity that may only read the folder, in a protected environment |

## Image and running

`db/backup/Dockerfile` builds on `db/docker/Dockerfile` (Postgres 17 with pgTAP and the client tools, same version) and adds
`age`, `rclone`, `curl` and `dbmate`, each pinned on version and checksum (`dbmate` on the same version as in `compose.yaml`).
The restore checks and `after-restore.sql` go into the image at build time; the migrations do not (R-DEPLOY-03): the service
mounts `db/migrations/` and `db/restore-checks/` read-only from the checkout of the current release. The scripts are bash
with `set -euo pipefail` in `db/backup/`. The production service is in `deploy/backup/compose.yaml`; the `compose.yaml` of the local stack only gets
a test variant under profile `test`. The prune job runs as `.github/workflows/backup-prune.yml` in the environment
`backup`, which only starts from `main`.

**`backup run [--release]`**

1. Read `deploy/backup.env`; if a mandatory key is missing, `CONFIG_INVALID`. Take the lock with `flock` on a file in
   a volume of the host (released as soon as the process stops; every container sees the same file), otherwise after 10
   minutes `ALREADY_RUNNING`.
2. Major of `pg_dump` equal to that of the server, otherwise `VERSION_MISMATCH`.
3. `pg_dump --format=custom --exclude-schema=tap --exclude-extension=pgtap --lock-wait-timeout=5min` as `app_backup`,
   straight through `age` with the public key, to a temporary file. An unencrypted export never lands on disk.
   With `pipefail`, a `pg_dump` that stops halfway makes the whole step fail, even if `age` ends cleanly.
4. Upload as `<app>-<UTC-tijd>[-release].dump.age`, at most three attempts; a name is never reused. Then `rclone`
   compares size and, where the storage knows a hash, the hash; if anything differs, `UPLOAD_FAILED`. Temporary file removed.
5. If the export is smaller than half the median of the previous seven regular exports (without `-release`), a warning
   mail. The run still succeeds.
6. Report to `BACKUP_HEARTBEAT_URL`.

On a failure in any step: temporary file removed, failure mail, no report.

**Pruning** (prune job, daily): deletes exports whose time in the name is more than `BACKUP_KEEP_DAYS` × 24 hours before
the pruning, except the newest seven regular exports, and deletes nothing if the newest is older than 26 hours. Release
exports follow the same term but do not count towards the seven. Marker files: the newest ten remain. A failure or a
skip makes the workflow fail, so GitHub mails the owner; the prune job has no SMTP.

**`herstel oefening`** (weekly, on the host)

1. Fetch the newest export and decrypt it to a temporary folder with permissions `0700`.
2. Start an empty Postgres in the same container (own data directory in the temporary folder, only on a unix socket),
   apply `db/init/`. That is allowed here: the database is throwaway and not reachable.
3. Restore as `app_migrator` with `db/backup/restore.sh`: `pg_restore -l` to a list, set the ACL entries of the schemas
   right after those schemas are created, and `pg_restore -L <lijst> --exit-on-error`. That way `app_definer` has its
   privileges on `app` before an object is handed over to it. Then `dbmate up` to the mounted migrations. After that
   the script checks that every `security definer` function and the view `app.accounts` have owner `app_definer`.
4. `db/tests/invariants.sql` and `security.sql`: policies, grants and invariants in the restored database are equal.
   Roles themselves are not in an export; the drill does not test them.
5. The restore checks of the app: SQL files in `db/restore-checks/*.sql`, each with one row `ok boolean` and a fixed
   `code`. The template ships one: every user with a role has a row in `user_roles`.
6. Stop Postgres, remove the temporary folder. Put a marker file `drill-ok-<UTC-datum>.txt` with only the name of the
   tested export in the folder, and report to `BACKUP_DRILL_HEARTBEAT_URL` (window at that service: eight days).

**`herstel naar <doel-url> [<bestand>]`** (only via the runbook)

1. Requirement: the target database is new and empty, the roles and the database-level privileges already exist (runbook
   "Nieuwe server": roles, `create database … owner app_migrator`, `revoke all on database … from public`, `grant connect`
   to `api_user`, `auth_service` and `app_backup`; also if the database is not called `app`). The script does not apply
   `db/init/` and installs no pgTAP. If the target already has a schema `app` or a table `public.schema_migrations`, then
   `TARGET_NOT_EMPTY`, before it writes anything. That way it can never overwrite the running database, whatever its name.
2. Shows which export, from when, and what is lost since then; confirm with the name of the app.
3. Fetch, decrypt, restore with `db/backup/restore.sh` as in the drill, `dbmate up`.
4. The restore checks from `db/restore-checks/` (read-only SQL).
5. `db/backup/after-restore.sql` as `app_migrator`, in one transaction: all rows from `better_auth.session` and
   `better_auth.verification` removed, `session_version` of every row in `better_auth."user"` plus one, and one entry in
   `app.audit_log` with action `core.restore`, `target_type` `backup` and as `target_id` the file name of the export (which
   contains the time); `details` stays empty (R-DB-15).
6. Shows the next steps from the runbook: start the app temporarily against the new database and log in as administrator
   with the second factor (that proves `AUTH_SECRET`); only switch over once the old app has not handed out links for at
   least an hour (signed links for an email change expire after `EMAIL_CHANGE_TTL_SECONDS`; they are not in the database
   and their single-use claim can be missing after a restore); keep background jobs off (once they exist); send
   invitations again; go through deletion requests since the export date.

Recovering one row is done by restoring next to production and copying it over via a reviewed migration or definer
function (R-DB-08).

## Setting up the folder, once

The runbook describes per kind of folder how the writer cannot delete. With a shared Google Drive: the writer is
Contributor (can upload, not delete), the pruner is Content manager. A Contributor can still overwrite and remove old
versions; that is the accepted risk from ADR 0108 point 6, and the runbook names it. For every other kind the app ADR
states how. During setup the administrator tries once to delete a test file with the credentials of the writer; that
must fail. He also checks that the host does not have the credentials of the pruner.

## Integration

n/a — the app calls no external service ("Roles and who sees what": the app does not know about backups). The backup job on the host writes with rclone to the folder from the app ADR and reports to a heartbeat URL; that is host tooling outside the integration pattern of ADR 0077 and is in "Setup: `deploy/backup.env`".

## Copy the shape of

- `db/init/01-roles.sql` — roles with their settings, outside the migrations.
- `db/tests/role_attributes.sql` — the test on role attributes that gets one named exception.
- `db/migrations/20261021120000_account_lifecycle.sql` — SQL that raises `session_version` and writes an audit entry.
- `db/docker/Dockerfile` — an image pinned on version and digest; the image `backup` builds on it.
- `compose.yaml` — a service under its own profile, for the test variant.
- `docs/operations/eerste-admin.md` — a runbook that someone other than the builder can follow.

## Reuse and UX

No screen. Texts for people are in the mails and the runbook.

- "Back-up van {app} mislukt": "De back-up van {tijd} is mislukt ({code}). De laatste geslaagde is van {laatste}. Volg
  docs/operations/back-up-en-herstel.md, sectie 'Back-up mislukt'."
- "Back-up van {app} veel kleiner dan normaal": "De export van {tijd} is {grootte}, normaal rond {mediaan}. Controleer of er
  data is verdwenen."
- "Hersteltest van {app} mislukt": code and the section "Hersteltest mislukt".
- "Back-ups van {app} niet opgeruimd": "De nieuwste back-up is van {laatste}; er is niets gewist."

## Acceptance criteria

**Part A**

- **backup/AC-1** — Given the five roles of the template and `app_backup`, then only `app_backup` has `BYPASSRLS` and
  none of them `superuser`; `pg_read_all_data` has only `app_backup` as member and `pg_write_all_data` none; `app_backup`
  has a `statement_timeout`, according to the privilege functions no write, create or execute privilege from the spec, and
  even after `set transaction read write` an insert into every table of `public`, `app` and `better_auth` fails with 42501. Test: `db/tests/role_attributes.sql`
- **backup/AC-2** — Given rows in every table of `public`, `app` and `better_auth` on the local stack (with pgTAP), then an
  export as `app_backup` contains every row and no `pgtap`; as `app_migrator` it fails with an error about row security and
  no file is produced. Test: `test/backup/export.int.test.ts` (new)
- **backup/AC-3** — Given a `pg_dump` with a different major than the server, then `backup run` stops before exporting with
  `VERSION_MISMATCH`. Test: `test/backup/run.int.test.ts` (new)
- **backup/AC-4** — Given a successful run, then there is one new file in the folder, it can only be read with the private
  key, there is no unencrypted file on disk and `BACKUP_HEARTBEAT_URL` gets one request. Test: `test/backup/run.int.test.ts` (new)
- **backup/AC-5** — Given a folder that refuses three times, or an uploaded file with a different size or hash, then the
  run ends with `UPLOAD_FAILED`; given a `pg_dump` that stops after part of the data, then the run ends with an error and
  no upload happens. In both cases the temporary file is gone, a failure mail goes out and no report. Test: `test/backup/run.int.test.ts` (new)
- **backup/AC-6** — Given an export smaller than half the median of the previous seven, then the run succeeds and one
  warning mail goes out. Test: `test/backup/run.int.test.ts` (new)
- **backup/AC-7** — Given `deploy/backup.env` with a missing mandatory key, an unknown key, `BACKUP_KEEP_DAYS` below 7
  or a value that looks like a private key (`AGE-SECRET-KEY-`), then the validation in `gate:fast` fails with the name of
  the key and `backup run` ends with `CONFIG_INVALID`; without `BACKUP_RECOVERY_SHEET_CONFIRMED` the validation succeeds
  and `backup run` runs. Test: `test/backup/config.test.ts` (new)
- **backup/AC-8** — Given a run that holds the lock, then a second run in another container waits and ends after
  10 minutes with `ALREADY_RUNNING`; if the first is killed, the next one gets the lock immediately. Test: `test/backup/run.int.test.ts` (new)
- **backup/AC-9** — Given 40 daily exports, one per 24 hours with the newest 1 hour old, and `BACKUP_KEEP_DAYS` 30, then
  pruning deletes exactly the ten that are more than 720 hours old; given that the
  newest is older than 26 hours, or fewer than seven exports, then it deletes nothing. Test: `test/backup/opruimen.int.test.ts` (new)
- **backup/AC-10** — Given the credentials of the writer on a folder without delete permission, then a delete attempt fails
  and `backup run` still succeeds (it does not need to delete anything). Test: `test/backup/opruimen.int.test.ts` (new)
- **backup/AC-11** — Given `.github/workflows/backup-prune.yml` and every other workflow that reads a `BACKUP_` secret, then
  every job in it has `environment: backup`; a fixture without environment makes the check fail. Test: `test/rails/backup-workflows.test.ts` (new)
- **backup/AC-12** — Given a successful export, then `herstel oefening` succeeds with restoring as `app_migrator`, without
  `AUTH_SECRET` in its environment: migrating, the two pgTAP files and the restore checks green, a marker file in the
  folder and one request to `BACKUP_DRILL_HEARTBEAT_URL`. This runs on an export of a real template database with all
  migrations, and afterwards every `security definer` function and the view `app.accounts` have owner `app_definer`. Test: `test/backup/oefening.int.test.ts` (new)
- **backup/AC-13** — Given an export of an older migration state, then the drill restores it and migrates it without
  error. Test: `test/backup/oefening.int.test.ts` (new)
- **backup/AC-14** — Given a restore check with `ok = false` or a damaged file, then the drill fails with
  `CHECK_FAILED:<code>` or `RESTORE_FAILED`, without a marker file and without a report. Test: `test/backup/oefening.int.test.ts` (new)
- **backup/AC-15** — Given a target with a schema `app` or a table `public.schema_migrations`, then `herstel naar` ends
  with `TARGET_NOT_EMPTY` before it writes anything; given an empty target with existing roles, then it does not apply
  `db/init/`, installs no pgTAP, afterwards the session and verification rows from the export no longer exist, the
  `session_version` of every user is raised by one and there is one audit entry `core.restore` with the file name as
  `target_id` and empty `details`. Test: `test/backup/herstel.int.test.ts` (new)
- **backup/AC-16** — Given the runbook and the recovery sheet template, then they have the sections "Map instellen", "Planner
  instellen", "Back-up mislukt", "Hersteltest mislukt", "Nieuwe server", "Volledig herstel", "Eén rij terughalen" and
  "Sleutel of geheim kwijt", and the recovery sheet asks for the comparison of `age-keygen -y` with `BACKUP_PUBLIC_KEY`
  (structure test). Test: `test/docs/back-up-runbook.test.ts` (new)

**Part B**

- **backup/AC-17** — Given a release, then `backup run --release` runs as the first step, before `dbmate up` and before the
  new code goes live; if it fails, nothing goes live. Test: `test/backup/release.int.test.ts` (new)
- **backup/AC-18** — Given no marker file `drill-ok-*` from the last eight days in the folder, then the gate refuses with
  `NO_RECENT_DRILL`. Test: `test/backup/poort.int.test.ts` (new)
- **backup/AC-19** — Given `deploy/backup.env` without `BACKUP_RECOVERY_SHEET_CONFIRMED`, or with a date older than twelve
  months, then the gate refuses with `NO_RECOVERY_SHEET`. Test: `test/backup/poort.int.test.ts` (new)

## Edge cases

| Situation | Behaviour |
|---|---|
| Prune job stops working (also: GitHub disables the workflow after 60 days) | the folder grows; safe |
| Compromised host overwrites exports in a Drive | the drill fails within a week and raises an alarm; accepted risk (ADR 0108 point 6) |
| Compromised host creates a fake marker file | the gate lets the release through; accepted risk, the gate stops mistakes |
| Private key lost | old exports are unusable; new key pair, `BACKUP_PUBLIC_KEY` via PR, confirm the recovery sheet again |
| `AUTH_SECRET` on the recovery sheet is wrong | the administrator notices when logging in before the switchover; set up the second factor again via the administrator runbook |
| Restore on a managed database without `pg_read_all_data` or `BYPASSRLS` | the app ADR names the role that makes the export; the drill proves that it works |
| Pending invitations after a restore | invalid; runbook: invite again |
| A member asked for deletion after the export | runbook: go through deletion requests since the export date, as far as still known; in a disaster accepted risk (ADR 0108) |

## Also affects

- `db/init/01-roles.sql` and `db/tests/role_attributes.sql` (existing test, new behavior: the tester adapts it, the PR names
  it, R-TEST-02).
- `docs/framework.md`: R-DB-01 (the role, and the only one with `BYPASSRLS`), R-DB-13 (exception for the post-restore SQL), R-ARCH-05 and
  R-ARCH-10 (new folders), R-PROV-06, R-SEC-06. R-DEPLOY-03 and R-DB-15 remain true. ADR 0039 and 0043 change on the
  points of ADR 0108.
- `compose.yaml` (test variant), `deploy/backup/`, `.github/workflows/backup-prune.yml` and the GitHub environment `backup`:
  gate paths and a setting the owner sets.
- `test:db`; `gate:fast` gets the validation of `deploy/backup.env` and the check on workflows (AC-11).
- `docs/nieuwe-app.md` names the production gate; `docs/operations/back-up-en-herstel.md` is new.
- Spec [achtergrondtaken](achtergrondtaken.md): a switch that keeps jobs off at start, for after a restore.

## Out of scope

- restic or another backup program; a second destination (possible per app ADR); continuous archiving.
- Backup on hosting without a scheduler (per app ADR).
- A status page and a readable export for the board: separate specs, after this one.
- A button in the app that starts, changes or restores anything.

## Test plan

- Integration tests against the real stack with a local folder as destination (one with and one without delete
  permission), a fake dead man's switch and Mailpit for the mails.
- On delivery of part A: one full restore following the runbook by someone other than the builder, with the measured time
  in the PR. After that yearly as advice in the runbook.
- `pnpm gate:fast`, `pnpm gate:slow` and `pnpm ratchet` green; result in the PR.

## Open questions

A question without a recommendation (the owner chooses) blocks `goedgekeurd`; a question with a recommendation may remain. `check-docs` counts every line in this section with the warning sign and "open" (also with U+FE0F or a capital letter, also without a bullet).

- **OV-1** — Encrypt with `age` (public key) or with `gpg` and a password. Recommendation: `age`; the backup job then
  never has a secret to read, and an app that runs the drill elsewhere keeps the host completely blind.
- **OV-2** — Default retention period. Recommendation: 30 days, always at least seven exports.
- **OV-3 ✅ decided** — The drill runs on the host by default; a compromised host can then read old exports (owner, 2026-11-23).
- **OV-4 ✅ decided** — A shared Drive or SharePoint may be the default folder, with the overwrite risk named (owner, 2026-11-23).
- **OV-5 ✅ decided** — The post-restore step is an SQL step as `app_migrator`, not a definer function (owner, 2026-11-23).
- **OV-6 ✅ decided** — Production requires a server with a scheduler; hosting without a scheduler handles it per app ADR (owner, 2026-11-23).
- **OV-7** — Which dead man's switch. Recommendation: the template names no service; any URL that alarms on a missed report works.
- **OV-8** — Deletion requests after a disaster. Recommendation: accept the risk in the template; an app with sensitive
  member data chooses in its ADR a small log outside the database.
- **OV-9 ✅ decided** — At run time the migrations come from the checkout of the release, not from the image (owner, 2026-11-23).
- **OV-10 ✅ decided** — After this fix round no new review round on paper; the build PR proves the restore as
  `app_migrator` on a real template database (AC-12) (owner, 2026-11-23).
