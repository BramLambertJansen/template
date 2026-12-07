# 0108 — Backup and restore: simple, with three safety nets

Status: proposed

Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Threshold: A2 (a new database role and four small tools in a separate image: `age`, `rclone`, `curl` and `dbmate`, of
which the template already uses `dbmate`), A3 (one role gets `BYPASSRLS`; `db/tests/rolattributen.sql` now forbids that
for the five roles of the template and gets one named exception) and A4 (changes
[0039](0039-stack-provider-neutraal-en-toolchain.md) on one point: the template from now on delivers a backup step and a
runbook for restore, where 0039 left all runbooks per app; and [0043](0043-accounts-uitnodigen-mfa-en-beheer.md) via
R-DB-13: after a restore one SQL step as `app_migrator` writes directly into `better_auth`).
Trigger: request of the owner (2026-11-23), app need: the first app with money (ABAS) goes to production on cheap hosting
without backups from a provider. Works out roadmap item ST-10 for the part "backup and restore" (ST-10a). Elaboration:
spec [back-up-en-herstel](../specs/back-up-en-herstel.md). Choices of the owner after the spec review (2026-11-23):
drill on the server, Drive or SharePoint as the default folder with a named risk, aftercare as an SQL step, a server with
a scheduler mandatory for production, and the migrations come at run time from the code of the release, not from the
image.

## Context

The template chooses no hosting and no managed database (0039). An app on its own server or a free plan therefore has no
backup, unless it devises one itself. The apps are small: a database of a few megabytes. Thirty full copies cost almost
nothing, and putting back a single file is the simplest restore there is.

Three properties of the template make a plain `pg_dump` impossible or dangerous:

- **RLS is forced on every table in `public` and `app`, and no role of the template has `BYPASSRLS`** (R-DB-05,
  `db/tests/rolattributen.sql`). `pg_dump` turns `row_security` off and then stops with an error. With no role of the
  template does a full export succeed.
- **TOTP secrets are encrypted with `AUTH_SECRET`** (Better Auth, two-factor plugin). Without that secret admins can no
  longer log in after a restore.
- **Sessions, links and one-time claims are in the database** (R-AUTH-02, R-AUTH-06). Putting back an old export makes
  sessions and links that were revoked or used after the backup valid again.

In practice backups almost always go wrong in three ways: they stopped silently, they turn out not to restore, or the key
is lost. This decision aims at those; rarer risks it deliberately leaves aside and names.

## Decision

1. **Every night an export, encrypted, to a folder the app chooses.** `pg_dump` to one file, encrypted with `age`, with
   `rclone` to a folder (by default a shared Drive or SharePoint; also a Storage Box or S3-like storage). In addition an
   export just before every release. Loss in a disaster: at most one day, or everything since the last release.
2. **Configured in git, run outside the app.** Folder, key and retention period are in `deploy/backup.env` and change via
   a PR; CI validates the file. The schedule is in the host's scheduler (runbook). Secrets are with the executor. The task
   runs separately from the API process. The app cannot turn off, redirect or restore backups.
3. **Production needs a server with a scheduler.** The backup and the drill run there. An app on hosting without a
   scheduler chooses in its own ADR how it solves this; the template delivers no variant for that.
4. **A small image without Node.** Bash scripts with the Postgres tools of `db/docker/Dockerfile`, plus `age`, `rclone`,
   `curl` (for the dead man's switch and the failure mail via SMTP) and `dbmate` (to migrate to the current code), each a
   separate program. The migrations are not in the image (R-DEPLOY-03): the task reads them at run time, read-only, from
   the checkout of the current release. Every step of a pipe counts for the outcome (`set -o pipefail`): an export that
   breaks off halfway is a failed export. The production service is in `deploy/backup/`, not in the `compose.yaml` of the
   local stack.
5. **An own role `app_backup`.** `LOGIN`, member of `pg_read_all_data`, `BYPASSRLS`, owner or member of nothing. It has no
   write right at all; that rests on the rights, not on a setting the role itself can turn off. Only this role may have
   `BYPASSRLS` besides the five roles of the template, and it is the only member of `pg_read_all_data`. In `db/init/`
   and the runbook, never in a migration (R-DB-01).
6. **What the host can and cannot do.** The backup task encrypts with a public key and so cannot read its own exports. In
   the folder it only has a writer that cannot delete (with a shared Drive: Contributor). Cleanup runs elsewhere with its
   own identity. This decision deliberately accepts two risks:
   - the drill runs on the same host and has the private key there. Whoever hijacks the host can therefore also read the
     exports of the retention period. That host already has the current data; an app with sensitive data can have the
     drill run elsewhere per ADR;
   - a Contributor on a Drive can overwrite existing exports and remove old versions. Whoever hijacks the host can make
     backups unusable that way. The weekly drill and the shrink alarm notice that; an app with money chooses per ADR
     storage that refuses overwriting (snapshots or object lock).
7. **Secrets in GitHub only in a protected environment.** The cleanup task, and every other workflow with a backup
   secret, runs in a GitHub environment that only starts from `main` (R-SEC-06).
8. **Restore as `app_migrator`, never over the top.** On a real target database the roles already exist (runbook,
   R-DB-01); `pg_restore` runs as `app_migrator`, into a new, empty database. The aftercare is an SQL step that also runs
   as `app_migrator` (owner of the tables): all sessions and open links gone, `session_version` of every user up, and an
   audit row with only IDs (R-DB-15). No new rights and no change of R-DB-14; but an exception to R-DB-13 for only this
   step. Signed links for an email change are not in the database; they expire after `EMAIL_CHANGE_TTL_SECONDS`, and
   that is why the switch-over only happens once the old app has issued no links for at least that long. A non-superuser
   can only restore a dump with objects of `app_definer` if the rights on the schemas come before the owner changes; the
   restore script fixes that order, and the build proves it with a real template database. The drill also restores as
   `app_migrator`.
9. **Safety net 1, alarm.** After every successful backup the script checks in with a "dead man's switch" URL; if that
   check-in stays away for more than 26 hours, that service raises the alarm. A failed run mails by itself. An export that
   is much smaller than the previous seven also mails: an emptied database would otherwise be faithfully backed up.
10. **Safety net 2, a real restore every week.** The newest export into an empty Postgres of the same version, as
    `app_migrator`, migrated to the current code, with the policy and invariant tests of the template and the restore
    checks of the app (with money: balance equal to the sum of the postings). A successful drill checks in with its own
    dead man's switch (window eight days) and puts a small marker file without personal data in the folder. Whether
    `AUTH_SECRET` is right, no automaton tests: that needs the cryptography of Better Auth and thus Node. In a real
    restore an admin logs in with his second factor before the switch-over.
11. **Safety net 3, a restore sheet with two people**, outside git and outside the host: where the backups are and how to
    get to them, the private key, `AUTH_SECRET` and the other production secrets. When drawing it up the holders check
    that their private key belongs to the public key in git, and confirm the sheet at least once a year and after every
    change of a secret.
12. **Careful cleanup.** Exports older than the retention period go, but at least seven always remain, and nothing is
    deleted as long as the newest is older than 26 hours.
13. **Production gate.** No release without a successful export just before it. No production without a marker file of a
    successful drill at most eight days old and a confirmation of the restore sheet at most twelve months old in
    `deploy/backup.env`, set by the owner. A hijacked host can forge a marker file; this decision accepts that risk,
    because the gate must stop a mistake, not an attack (R-PRIN-02).

## Alternatives

- **restic or a comparable backup program.** Strong with large data that changes a little every day. With a few
  megabytes it adds a storage format and extra checks without gain; a single file is read entirely in the drill anyway.
- **Two destinations mandatory.** Protects against the loss of one storage service. Possible per app ADR, but not a
  requirement.
- **The drill elsewhere by default.** Keeps the private key away from the host, but needs a second machine or service
  with its own secrets. Per app ADR.
- **Default storage that refuses overwriting.** Stronger against a hijacked host, but the owner wants to be able to use
  the association's folder. Per app ADR.
- **A definer function for the aftercare.** Shielded to one function, but needs delete rights for `app_definer` on
  `better_auth` and thus a change of R-DB-14 and ADR 0043. The SQL step as `app_migrator` already has those rights.
- **Cleanup on the host itself.** Simpler, but then whoever hijacks the host can delete all backups.
- **A runtime (Node) in the image.** Can test `AUTH_SECRET` automatically, but puts a full runtime next to the database
  secrets. Logging in during a real restore proves the same.
- **Managed database with rewind to any moment.** Less risk, costs money, and the template chooses no provider.
- **Configuring via an admin page in the app.** Whoever has the admin account then has the backups.

## Consequences

- A role with `BYPASSRLS` that also reads columns the allowlist for `better_auth` (R-DB-14) otherwise shields, such as
  password hashes and TOTP secrets. Compensation: no write rights, password only with the executor, and where the
  database allows it only reachable from the executor (runbook; with a managed database often not configurable per
  role).
- Every app that goes to production chooses in its ADR: the folder, where the cleanup runs, the retention period, the
  dead man's switch and two key holders, and whether it covers one of the accepted risks of point 6 differently.
- After a restore pending invitations are invalid; the runbook says invite again.
- Background jobs (spec achtergrondtaken, not yet built) may not start by themselves after a restore. Until they exist
  there is nothing to turn off; that spec gets a switch at start-up, and the runbook names it.
- Data deleted after a backup comes back on restore. In a real disaster the audit log with those requests is gone too.
  This decision accepts that risk; an app ADR can choose its own log outside the database. The retention period belongs
  in the privacy register.
- Deliberately not covered: the simultaneous loss of the host and the storage service. An app that does need that adds a
  second destination per ADR.
- If a database grows to gigabytes, we revise this decision.
- Revised at the build: R-DB-01 (one more role, and the only one with `BYPASSRLS`; with the spec achtergrondtaken
  `app_jobs` is added there too), R-DB-13 (the aftercare SQL as an exception), R-ARCH-05 and R-ARCH-10 (the folders
  `db/backup/`, `db/restore-checks/` and `deploy/backup/`, and `deploy/backup.env`), R-PROV-06 and R-SEC-06.
