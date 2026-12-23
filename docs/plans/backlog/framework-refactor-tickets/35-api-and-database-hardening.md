# 35: Hardening of the API and the database

**What to build:** the code makes the checks that today depend on a careful operator or app developer. Independent of the
refactor; one PR per group.

**Blocked by:** None (can start immediately); the row on database TLS waits for the owner

**Lands:** the owner (`src/core/api/**`, `db/migrations/**`). Auth and migration parts are risk work (R-WORK-04)

**Status:** part done: login endpoints (#1658) and start-up checks (#1664) on `main`; the database part is open as #1662, which also ticks the boxes

**Source:** review of 22 December 2026, read in the code and not reproduced

Start-up checks (`src/core/api/env.ts`):

- [ ] Outside local and test, mail goes out only over TLS: `SMTP_URL` is `smtp:` or `smtps:`, and `smtp:` requires
      STARTTLS
- [ ] **Owner decides**, with the hosting ADR: must the three database URLs name their TLS mode?
- [ ] The production image refuses `APP_ENV=local` and `APP_ENV=test`
- [ ] The mail sender is an optional variable with today's value as default (`src/core/api/server/compose.ts:216`): an app
      on a subdomain may have only its main domain verified
- [ ] `CLIENT_IP_HEADER`: the text says that the header holds exactly one address; with two, all users share one login
      limit. Support for proxy chains belongs to the first host adapter (ST-10)

Auth endpoints:

- [ ] A test compares the registered Better Auth endpoints with an allowlist, so an update cannot open one unseen;
      endpoints the template does not use are closed (`src/core/api/auth/options.ts:63-85`)

Database:

- [ ] Block, deactivate and assign role check the admin again after waiting for the lock, and these three and
      `delete_account` refuse a blocked or deactivated actor. One migration. Weigh that taking the lock first in
      `assign_role` makes every invitation wait for it
- [ ] `withUser` and `withJob` treat a commit that Postgres turned into a rollback as an error
      (`src/core/api/db/with-user.ts:114-118`, `src/core/api/db/with-job.ts:66-68`)
- [ ] An unexpected database error in a request is logged with its SQLSTATE, without message or query, as the job runner
      does
