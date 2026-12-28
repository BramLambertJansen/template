# 44: Gate before the first production data

**What to build:** one list that must be done before an app holds real personal data. "Before the first real app" (F1
and F2) is an earlier and separate gate. Most rows are already open work (issue #1876); the gate that joins them was missing.

**Blocked by:** for the build only the owner decisions below, which can be taken now

**Lands:** the owner

**Status:** ready-for-human (owner decisions first)

**Source:** P22; issue #1876 (ST-08, ST-10, ST-10a); ADR 0108; R-REL-01 to R-REL-03; ticket 32; review of 22 December 2026

Owner decisions:

- [ ] ADR 0108 (backup and restore) is still a proposal: approve or change it
- [ ] Leaked passwords: R-AUTH-05 says they are refused and nothing checks it. Build the check (recommended, before
      production data) or move the clause to issue #1876 (R-DOC-10)
- [ ] The personal data export leaves out the IP address of sessions; a test pins that and no reason is recorded. Add the
      address, or record why not
- [x] A second factor, lost: `pnpm account:recover` gives an ordinary user access again (spec `accountbeheer`)
- [ ] A second factor, after a rotation: a command that re-encrypts it (recommended when the first is planned); proposal in
      `docs/plans/backlog/second-factor-reencryption.md`

Must exist:

- [ ] Backup with a restore that was actually tried, and a start-up switch that keeps background jobs off after a restore.
      That switch was booked under ST-03, which was ticked without it
- [ ] Monitoring: an alert when the app is not ready or a job fails, and crashes in the browser reach the operator
      (R-SEC-08 states the norm, nothing reports them)
- [ ] Staging, a release route and the check on the deployed schema (ST-10)
- [x] A runbook for incidents (`docs/operations/incidents.md`), and one for rotating `AUTH_SECRET`
      (`docs/operations/auth-key-rotation.md`), through the versioned secrets of Better Auth. `env()` checks
      them (spec `geheimen-in-env`)
- [ ] Production passwords never reach the machine of an agent, and the database takes no connection from it. The guard on
      the database scripts (#1623) is a safety net against accidents, not this boundary (spec `production-database-guard`,
      "Out of scope")
- [ ] The first deploy job has its own route for migrations: it has no terminal, and that guard refuses it
- [ ] Per app: a filled-in privacy register, `security.txt`, and the hosting choices (TLS to the database, the address
      header)
