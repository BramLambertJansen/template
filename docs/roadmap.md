# Roadmap

Elaboration of [framework.md](framework.md) §12: what is open, in which order and what is done. The status lives in the
checkbox, the spec status and the PR number, never in a date or in prose. Only tick a box with evidence (PR number, test path or check name;
`pnpm check:roadmap` enforces it). One place per item: `ST-nn` is the label of an agent task from the starter assessment
(P0 necessary for a safe base, P1 for a reusable and proven starter, P2 optional on a trigger).
Structure and order follow ADR 0046 and the inventory.
Phases 0 and 1 belong in the template; phase 2 feeds improvements back to the template; phase 3 is per app.
The earlier reviews (2026-10-09 foundation and framework) are in git history.

**Way of working per item:** read AGENTS.md, the relevant ADRs and specs and begin with the facts (`node scripts/kit/feiten.mjs`);
follow [the DoD](dod.md) and the workflow from [the framework](framework.md) §8. First look for existing implementations and open PRs: extend,
do not build a second mechanism. New route, permission or migration: first a spec ([template](specs/_template.md)) with owner approval.
This roadmap is not an approved spec and gives no permission for dependencies or provider choices. Do not change checkboxes or
ADR statuses based on this list; report undecided values to the owner. Keep the core small: SaaS, PWA, storage and notifications
are optional. An existing script or ADR does not prove that the capability is complete or active.

## Now

At most three open items (`check:roadmap`); number 1 is evidence before extension (P1); until the framework refactor closes, it goes first (plan D15).

- [ ] **Framework refactor: cheaper and unattended, floor intact** (phase 1; [the plan](plans/backlog/framework-refactor.md),
  order of work in its §4; work list: [the tickets](plans/backlog/framework-refactor-tickets/README.md)). Instruments, starting measurements
  of the three-task measurement set (D21, briefs and pass rules in [the token baseline](operations/token-baseline.md)), the cheap levers,
  guards before removal and the first cleanup are done; now the way of working and the starter (F), then G and H. There are no
  measurement rounds and no token target any more (D52): the retro of each job steers, and efficiency work comes at the end. Floor work is never cut. The English conversion is
  paused (D4) and comes in stage H.
  **Done when:** stages F, G and H of the plan's §4 are done.
  trigger: owner decisions of 18 December 2026, recorded in `docs/plans/backlog/framework-refactor.md` §3
- [x] **ST-11 storage (P1) — file storage as a port** (spec `bestandsopslag`, approved; [ADR 0060](template/adr/0060-bestandsopslag-als-poort.md)).
  **Work:** the three parts of the spec, each its own PR: A (port, route kit with `prepare`, local adapter, `check:storage-adapters`),
  B (migration `public.files`, routes, `/bestanden`), C (cleanup via the runner). Risk work with a separate tester.
  **Dependencies:** B after A; C after B and after parts C and D of the spec achtergrondtaken (ST-03). Production only after part C (R-STOR-04).
  Three differences from the old "Done when" of ST-11: the template adds tables, routes and a screen that are inert without an adapter
  (`STORAGE_UNAVAILABLE`); provider ADR and dependency approval belong to the app; cleanup covers objects with a row, no reconciliation of objects without a row.
  **Done when:** the spec's ACs have a test.
  **State:** built in three PRs: part A (#1028), part B (#1036) and part C (cleanup via the runner, job `files.delete-blobs`).
  Evidence per AC in `test/api/files.int.test.ts`, `db/tests/files.sql`, `e2e/files.spec.ts`, `test/jobs/files-delete-blobs.int.test.ts`,
  `db/tests/file_deletions.sql` and `src/core/api/server/compose-jobs.test.ts`.
  trigger: `docs/template/specs/afbeeldingen.md` (owner request, 2026-11-23; ST-19 needs file storage parts A and B)

## Next

Open work that is not parked, roughly in order. Whatever still needs a spec or an owner decision, the item says so.

- [x] **File storage: timeout on `delete`** (spec `bestandsopslag`, files/AC-25). `createFileService` bounds both `stat` and
  `delete` with `STORAGE_CALL_TIMEOUT_MS` (`src/core/api/storage/service.ts:90`). A timed-out deletion reports
  `STORAGE_UNAVAILABLE` and the cleanup job continues with the next key. Tests in `src/core/api/storage/service.test.ts`
  and `test/jobs/files-delete-blobs.int.test.ts`.
  trigger: review of #1110 (file storage part C), owner decision 2026-12-02

- [x] **Focus to the h1 after a route change to a lazy route** (`/design-system`). The current `AppShell` (`routeKey` from
  `resolvedLocation`, waiting for a visible h1 with a MutationObserver, restoring it when the focus is lost) puts the focus on the h1;
  the e2e now checks it (evidence `e2e/shell.spec.ts`, phase 1, part 3f). The cause of the earlier `body` focus has not been found;
  if the check becomes flaky, this item reopens.
  trigger: `src/core/web/ui/app-shell.test.tsx` (known bug, no capability)
- [x] **ST-02 (P0) — finish account management and recovery** (phase 1, part 3e; existing account management specs). Spec
  `docs/template/specs/accountbeheer-uitbreiding.md` fully built ("wachtwoord vergeten" stays closed, ADR 0043). Blocking and
  unblocking (AC-11 to AC-14, AC-22 to AC-24; evidence `test/api/account-blocking.int.test.ts`, `db/tests/account_blocking.sql`,
  `e2e/account-blocking.spec.ts`). Backup codes ([ADR 0113](template/adr/0113-herstelcodes-voor-totp.md); AC-17, AC-18, AC-20, AC-21,
  AC-25, AC-26, AC-27; evidence `test/auth/backup-codes.int.test.ts`, `test/api/me-tweestap.int.test.ts`, `e2e/backup-codes.spec.ts`).
  Revoking an invitation (AC-15; evidence `test/api/account-revoke.int.test.ts`, `e2e/account-revoke.spec.ts`). Reset link by an admin
  (AC-16; evidence `test/api/account-reset-link.int.test.ts`, `e2e/account-reset-link.spec.ts`). Forbidden roles for all four routes
  (AC-19) in those integration tests.
  Done: one-time TOTP code and email link, no session token in JSON (spec `inloggat-dichten`, ADR 0075; evidence `test/auth/eenmalig.int.test.ts`, `db/tests/one_time_use.sql`).
  **Work:** specify reauthentication, session revocation, token expiry, old/new address confirmation and recovery without role promotion;
  write audit via the existing path (ST-04, archived), connect mail to ST-03 and do not copy a synchronous mail path once the outbox becomes the valid route.
  **Dependencies:** ADR 0043; audit for admin actions; relevant steps from ADR 0050.
  **Done when:** real-stack e2e per flow; forbidden role and admin without MFA refused; last-admin race test; backup code single-use, also under
  parallel use; revoked or expired links do not work. Each part gets separate evidence.
  trigger: the principles inventory of 2026-10-15, B-11 (#158; file removed)
- [x] **ST-03 (P0) — background jobs: runner, cleanup and mail outbox** (phase 1, part 7; [ADR 0050](template/adr/0050-achtergrondtaken-en-mail-outbox.md): runner in the API process,
  own role `app_jobs`, outbox without token; decisions confirmed by the owner). Cleanup of expired sessions, invitations and
  rate-limit rows, and mail via an outbox, each with an integration test.
  **Work:** follow the build order of the spec [achtergrondtaken](template/specs/achtergrondtaken.md) literally (audit, retention list, job role, runner, outbox). Connections stay in the
  existing db/auth layer and are injected into the runner. Batches, locks, leases, bounded retries, final error status and recovery after a
  process crash. No invitation token in the outbox; send status visible to the admin; recovery runbook. A host that scales to zero gets its own
  adapter later; choose no queue provider now.
  **Dependencies:** ST-04 and ST-05 per the ADR build order; approval for protected role or env changes.
  **Done when:** two runners do not claim the same row at the same time; crash, lease expiry and SMTP outage tested; permanently failed mail stays
  recoverable; only expired rows disappear; stopping waits for the running batch before closing pools. Document at-least-once delivery
  (no exactly-once claim).
  **State:** runner, role `app_jobs` and cleanup are built (spec [achtergrondtaken](template/specs/achtergrondtaken.md), parts A–D;
  evidence per AC in `test/jobs/*.int.test.ts`, `db/tests/app_jobs.sql`, `db/tests/purge_expired.sql`, `src/core/api/jobs/*.test.ts`);
  the requirements R-JOB-04 (was R-JOB-01), R-JOB-02 and the startup check (R-DEPLOY-01) are now in the rulebook. Mail outbox (spec
  [mail-outbox](template/specs/mail-outbox.md)): part A (table, `app.enqueue_mail`, claim/mark functions, column `invitation`) and
  part B (job `core.mail` with lease and bounded attempts, inviting via the outbox, recovery runbook `docs/operations/mail-outbox.md`)
  are built; the requirements are in the rulebook as R-JOB-05 (was R-JOB-03). Part C (status in the account list) and part D
  (reset link via the outbox; evidence `test/api/mail-outbox-reset.int.test.ts`) are built too.
  **Evidence "Done when":** two runners do not claim the same row: `test/jobs/mail-claim.int.test.ts`, `test/jobs/mail-lease-race.int.test.ts`,
  `test/jobs/with-job.int.test.ts`; crash, lease expiry and SMTP outage: `test/api/mail-outbox.int.test.ts`, `test/jobs/mail-lease-race.int.test.ts`,
  `db/tests/mail_outbox.sql`; permanently failed mail recoverable (invite again or send a reset link): `test/api/mail-outbox.int.test.ts`
  (outbox/AC-17), `test/jobs/mail-claim.int.test.ts`; only expired rows disappear: `db/tests/purge_expired.sql`,
  `test/jobs/purge-auth.int.test.ts`, `test/jobs/purge.int.test.ts`; stopping waits for the running batch: `test/jobs/shutdown.int.test.ts` and
  `src/core/api/server/compose-jobs.test.ts` (the order jobs before pools only with mocks, no integration test with real pools);
  at-least-once: `docs/operations/mail-outbox.md`, tested by `test/docs/mail-outbox-runbook.test.ts`.
  trigger: `docs/template/adr/0050-achtergrondtaken-en-mail-outbox.md`
- [x] **ST-05 (P0) — GDPR: privacy mechanism, export and deletion** ([ADR 0051](template/adr/0051-audit-log-en-avg.md); spec [privacy](template/specs/privacy.md), parts A–C). Mechanism in core, content per app.
  **Work:** retention list, FK invariants, own export, admin deletion and app registration of exporters and erasers, in the order of
  the spec [achtergrondtaken](template/specs/achtergrondtaken.md). Account deletion and audit stay in one transaction (no second connection on the same last-admin lock). Exporters filter
  explicitly on owner, even when RLS allows shared data. Validate retention periods and retention columns; registration in the retention list also in the
  generator; deliver the privacy register template (legal content and backup periods stay per app).
  **Dependencies:** audit, retention list and outbox (ADR 0050); approved export and deletion specs.
  **Done when:** shared data of others is missing from the export; account deletion also cleans up tokens and outbox; last-admin and
  own-admin deletion refused; rolling back restores action and audit together; negative pgTAP fixtures for cascades, nullable SET NULL and
  registration in the retention list; an app exporter and eraser works without a core change. Retention is technique, no claim of GDPR compliance.
  **Rulebook requirements** are in the rulebook (R-PRIV-02, R-PRIV-04, R-DB-14).
  **State:** spec [privacy](template/specs/privacy.md) parts A–C built (#1066, #1075, #1084). Evidence: FK invariant and negative
  fixtures `db/tests/invarianten.sql`; register template `test/rails/privacyregister.test.ts`; export `test/api/me-export.int.test.ts`,
  `db/tests/export_me.sql`, `src/core/api/privacy/privacy.test.ts`, `e2e/me-export.spec.ts`; deletion (tokens, outbox, last and
  own admin, rollback with audit, app eraser) `test/api/account-delete.int.test.ts`, `db/tests/delete_account.sql`,
  `e2e/account-delete.spec.ts`.
  trigger: `docs/template/adr/0051-audit-log-en-avg.md`
- [ ] **ST-15 (P1) — external integrations via one fixed pattern** ([ADR 0077](template/adr/0077-externe-koppelingen-via-poorten.md)). Every integration
  with an external service follows the same pattern: classify on six properties (authorization, direction, rhythm, sensitivity, cost and quota, source of
  truth), each value points to a building block in core. Vendor-neutral: template code and docs name no existing service.
  **Work, in this order (one topic per PR):** outgoing client on the built-in `fetch` (mandatory timeout, bounded retry, host allowlist,
  schema check, log without secrets, refuses a call inside a transaction) with a local fake partner as a test aid; error codes
  `UPSTREAM_UNAVAILABLE`, `UPSTREAM_TIMEOUT`, `UPSTREAM_INVALID` with texts; `secret()` schema for secrets in env; lint rules against network access
  outside the client; registry and switch per integration (migration: its own decision PR); a step for partner calls in the route kit; fixed shape per integration with
  contract test suite and check; skill `new-integration`, section "Koppeling" in the spec template, chapter in the golden path and a section in the
  facts. After ST-03, each with its own decision PR: outbox and sync, machine route and inbox, token vault per user, admin screens.
  Built: outgoing client, fake partner and error codes (#515), `secret()` (#519), lint rules `rails/netwerk-api` and `rails/geheim` (#522, #523), registry and switch (spec koppelingsregister), step for partner calls (spec partnerstap), fixed shape with contract test and check (spec koppelingsvorm), agent layer (spec koppeling-agentlaag).
  With that the first series is done; **open** is only the part after ST-03 (see above).
  **Dependencies:** ADR 0077; ST-03 for writing, sync, callbacks and tokens. Each app integration also gets one manual run against
  the partner's test environment (ADR 0077 point 6).
  **Done when:** an agent with only the skill classifies a fictional partner and writes a spec in which every property points to an existing building block;
  a user without permission or an admin without MFA does not reach the partner (fake partner counts 0 calls) and gets `FORBIDDEN` or
  `MFA_REQUIRED`, never an `UPSTREAM_*` code; timeout, 5xx and an invalid response give a fixed `UPSTREAM_*` code without text from the partner
  (the spec fixes the code per status); a partner timeout holds no database connection; `fetch`, `node:http(s)`, `undici` and `net`
  outside the client fail in lint, also via `globalThis.fetch` and a dynamic import; a switched-off integration makes no call.
  **Rulebook requirements** (R-DOC-10: until the build they are here; the build PR puts them back in the rulebook): the client also refuses inside a `withJob` transaction (addition to R-CODE-12); the machine route
  without login under one fixed prefix with verifier, time window, size limit, rate limit per IP and inbox, and a check that fails every route outside
  `defineRoute` and outside the list of §3 (exception next to R-EXC-02, §3).
  trigger: `docs/template/adr/0077-externe-koppelingen-via-poorten.md` (owner request, 3 and 4 November 2026)
- [x] **ST-17 (P1) — account management as a template module** (after ST-16). Now every app owns the routes, contracts and screens of account management and
  own account as starter code, so every template improvement to them conflicts on a template update.
  **Work:** one module in core with layers api, shared and web, maintained by the template; the app registers routes, services, permissions and screens in
  its composition roots and chooses path and navigation. Core gets its own generated schema from the core migrations and imports nothing from
  `src/api/db/schema.ts`. First the account list (contract, permission, query via `tx`, RLS, API client, screen), then the other flows.
  The admin overviews of ST-22 (also the audit screen, ADR 0115) go along as starter code in this module.
  **Dependencies:** ST-16; decision PR with ADR (A1: contract between zones) that revises R-LAYER-01, R-DB-12 with ADR 0042 and R-WEB-05, then spec and build.
  **Done when:** HTTP paths, contracts, error codes and texts unchanged; existing contract and integration tests green; core imports no app code;
  the browser bundle contains no API code; a template update in the trial app does not conflict in account files.
  **State:** spec [account-module](template/specs/account-module.md) built, the module is in core and its tests are `kit`.
  Evidence: `test/starter/account-classes.test.ts` (AC-29, AC-94, AC-95), `test/starter/account-own-app.test.ts` (AC-99). That
  an update does not conflict in account files follows from their class: an update replaces a `kit` file. The update command,
  `pnpm kit:update <tag> --apply`, is built (spec [kit-update-apply](template/specs/kit-update-apply.md)); its proof on a real
  app is open in ticket 59. The admin overviews of ST-22 stay under ST-22.
  trigger: the rebuild review §4.3, owner decision 2026-11-06 (file removed; added in commit 39e4148b, ST-16 and ST-17 in `docs/roadmap-archief.md`)
- [ ] **ST-01 (P0) — actually activate GitHub protection** (phase 1, part 6). GitHub only allows work on `main` via a PR
  with green required checks. Built: `scripts/github-ruleset.sh` with `test/scripts/github-ruleset.test.ts` (#104), `guard.yml` with only the job
  `check-core` (R-CI-07; the diff guard is gone, ADR 0089 point 5) and CODEOWNERS (generated from the path table) and PR template.
  The spec `templateregime` is at `gebouwd`; its trials with the App were withdrawn by ADR 0103 (evidence `test/rails/codeowners-templateregime.test.ts`).
  State per ADR 0093: the agent works under the owner's account; there will be no GitHub App, token or machine account and no
  `denyRead` on `~/.config/gh`; the ruleset requires no review by a code owner and has no bypass; who may merge a PR with a protected path
  is decided by `pnpm pr:merge` from the path table (a backstop, not a boundary; spec `docs/template/specs/agent-samenvoegen.md`).
  Open: organization, org ruleset via custom property and Actions settings (private repos need Pro/Team); `.github/settings/` with `scripts/check-github.mjs` (read-only, an unreadable setting is an error; reuses `scripts/kit/ruleset-controle.mjs` from new-app script build step 2, with its own texts;
  also `app_id` of required checks, `enforce_admins`, conversation resolution) and `check-spec-approval`; `docs/operations/rails-checklist.md` with
  evidence per item. A machine account with review by a code owner remains the way for an app with real users (own app ADR). The owner
  activates organization and settings.
  **Dependencies:** ADR 0039, 0040, 0045 and 0093; availability of the required CI checks.
  **Done when:** negative fixtures for missing or bypassable settings; evidence that a direct push to main is refused and a
  PR with a red required check cannot be merged. Do not claim active protection on the basis of JSON files alone. Precondition for ADR 0030 PR 2.
  **Rulebook requirements** (R-DOC-10: until the build they are here; the build PR puts them back in the rulebook): `.github/settings/main-protection.json` and `scripts/check-github.mjs` follow the ruleset of R-REPO-02 (was in R-REPO-02).
  trigger: `scripts/github-ruleset.sh`
- [x] **Version and build SHA at the bottom of the app** (phase 1, part 3f; public build metadata, no secrets). `GET /api/health` returns them
  (spec release-versie, #724, #729); the footer of every shell shows them (addendum release-versie, AC-11 to AC-14; evidence
  `src/core/web/ui/shell-build-info.test.tsx`, `src/core/web/lib/api-client-build-info.test.ts`, `src/web/features/layout/build-info-pad.test.ts`, `e2e/shell.spec.ts`). The
  version strategy itself belongs to ST-12 (Parked).
  trigger: the principles inventory of 2026-10-15, B-11 (#158; file removed)
- [ ] **`/.well-known/security.txt`**: waits for a value from the owner (contact address per app). The licence is settled: the template is
  MIT (`LICENSE`, D41), an app does not get that file (`app:init` removes it).
  trigger: the principles inventory of 2026-10-15, B-11 (#158; file removed)
- [ ] **`gate:fast` final** (phase 1, part 4): settle which checks the final `gate:fast` contains (now a growing list in `scripts/kit/gates.mjs`); `gate:slow` is built (#38), squawk is under Parked.
  trigger: `scripts/kit/gates.mjs`
- [ ] **A bug that slips through in an app first becomes a check or rule in the template** (with fixture), then gets fixed in the app (phase 2; ongoing, P5).
  trigger: `docs/template/adr/0046-werkstraat-en-beslisroute.md` (P5)
- [ ] **ST-10 (P1) — staging, release and demonstrable recovery** (phase 3, per app). After a provider ADR (app ADR: hosting and managed Postgres with own
  roles) an adapter in `deploy/<host>/`, separate environments, leak test via the pooler, roles per environment via runbook, `check-deployment-schema` (fails closed, refuses preview
  against production), `check-release-ci` before and after the build, protected production approval, release workflows and smoke test after deploy; headers/CSP on
  the host, CAPTCHA, PWA manifest. Runbooks in `docs/operations/` (platform; backup and recovery follow from ST-10a and do not wait for the provider decision); describe code rollback,
  forward migration and deleted data in backups. The owner chooses availability targets, RPO/RTO, region and retention periods. **Dependencies:**
  provider decision, ST-01, ST-08, privacy register. **Done when:** preview against production fails; required CI and staging belong to exactly the
  release commit; the smoke test proves login, reading and closed browser data access; a backup has been restored in a separate environment with measured
  data loss and recovery time. Production approval stays with the owner.
  **Rulebook requirements** (R-DOC-10: until the build they are here; the build PR puts them back in the rulebook): `check-release-ci` before and after the build: commit is the head of `main` with green CI, production also staging; `check-deployment-schema`: production schema covers code; both fail closed (was in R-REL-02). With CAPTCHA, `script-src` and `frame-src` get the CAPTCHA domain (was in R-SEC-04).
  trigger: the principles inventory of 2026-10-15, B-6: decided not to park (#158; file removed)
- [ ] **ST-10a (P1) — backup and recovery as a fixed building block** ([ADR 0108](template/adr/0108-back-up-en-herstel.md),
  spec `back-up-en-herstel`, both proposed). The "backup and recovery" part of ST-10, to be built separately before a provider ADR.
  **Work:** part A (role `app_backup`, follow-up SQL after recovery, `deploy/backup.env`, image and service in `deploy/backup/`
  without Node, cleanup job in a protected environment, nightly export, dead man's switch, weekly drill, recovery to
  a new database, runbook and recovery sheet),
  then part B (export before every release, gate on a recent drill and a confirmed recovery sheet).
  **Dependencies:** merge of ADR 0108; part B waits for the release workflow of ST-10; the switch for
  background jobs after recovery comes with ST-03.
  **Done when:** the spec's ACs have a test; one full recovery per the runbook by someone other than the
  builder, with the measured time in the PR.
  **Rulebook requirements** (R-DOC-10: until the build they are here; the build PR puts them back in the rulebook): R-DB-01 gets
  the role `app_backup` (`LOGIN`, `BYPASSRLS`, member of `pg_read_all_data`, no write access) and as the only role with `BYPASSRLS`;
  R-DB-13 an exception for the follow-up SQL after recovery (as `app_migrator`); R-ARCH-05 and R-ARCH-10 the folders
  `db/backup/`, `db/restore-checks/` and `deploy/backup/` and the file `deploy/backup.env`; R-PROV-06 the backup as a fixed
  template step; R-SEC-06: backup secrets in GitHub only in the environment `backup`.
  trigger: `docs/template/adr/0108-back-up-en-herstel.md` (owner request, 2026-11-23; first app with money)
- [ ] **ST-18 (P1) — idempotent mutations as a building block** (spec `idempotente-mutaties`, proposed; R-CODE-11, ADR 0045 point 28).
  **Work:** part A (receipt table `app.request_receipts`, contract option `idempotent` in the route kit, key in the API client,
  `useRequestKey`, coverage test, golden path), then part B (tombstone after the term). The route kit is core and a gate path: risk work
  with a separate tester. **Dependencies:** spec approved; part B waits for the runner of ST-03.
  **Done when:** the spec's ACs have a test; every money or stock route of an app uses the building block (coverage test).
  trigger: `docs/template/specs/idempotente-mutaties.md` (owner request, 2026-11-23; app with balances and sales)
- [ ] **ST-19 (P1) — showing images with a resource** (spec `afbeeldingen`, proposed; extension of spec `bestandsopslag`).
  **Work:** first a decision PR that revises ADR 0060 point 2 and R-STOR-02 (view URL for a fixed list of raster types); then
  part A (`createViewUrl` on the port, `img-src` in the CSP, field `view`) and part B (pattern for linking a file to a row, check, golden path).
  **Dependencies:** decision PR; file storage parts A and B built (ST-11 storage, under Now);
  production only after file storage part C (R-STOR-04).
  **Done when:** the spec's ACs have a test.
  trigger: `docs/template/specs/afbeeldingen.md` (owner request, 2026-11-23; image with an article)
- [ ] **ST-20 (P1) — forgot password, to be enabled per app** (spec `wachtwoordherstel`, proposed; off by default).
  **Work:** first a decision PR that revises ADR 0043 point 3, R-AUTH-04 and R-EXC-03; then the path, two screens and the mail.
  Auth in core: risk work with a separate tester. **Dependencies:** decision PR; mail outbox of ST-03 (OV-2); outside
  `local` and `test` only with the CAPTCHA of ST-10 (OV-3).
  **Done when:** the spec's ACs have a test; the existing auth integration tests stay green unchanged.
  trigger: `docs/template/specs/wachtwoordherstel.md` (owner request, 2026-11-23; app with many ordinary users)
- [ ] **ST-21 (P1) — app styling: theme, shells and style ladder** (specs `app-thema` and `schillen` built, `stijlladder` proposed;
  owner decisions 2026-11-15). Built: app-thema parts A–C and schillen parts A–B (evidence: AC coverage of both specs,
  `pnpm check:schillen`). **Open:** stijlladder (rungs, register and `check:stijl`).
  Protected paths with owner approval in all three: app-thema B (lint rule in `eslint.config.js`, `.claude/rules/web.md`, skill
  `adopt-design`), schillen B (new check in `scripts/kit/gates.mjs`, skill `new-screen`) and stijlladder
  (agent instructions, skill, gate). Parts with a rail or check are risk work with a separate tester, not R-WORK-18.
  Touches the parked ST-07 only in the title and focus behavior of `AppShell`, which will apply to `ShellFrame`.
  **Dependencies:** app-thema A before schillen A; stijlladder after both.
  **Done when:** the ACs of the three specs have a test; an app gets its own look without changing `src/core`.
  trigger: `docs/template/specs/app-thema.md` (owner request, 2026-11-23; app styling for a first real app)
- [ ] **ST-22 (P1) — admin overviews: audit log, mail outbox and background jobs** ([ADR 0115](template/adr/0115-beheeroverzichten-in-de-template.md)).
  Three overviews with a grid in the admin area, only for an admin with MFA; the admin can restart a stuck mail or job;
  application logs stay with the host.
  **Spec:** [beheeroverzichten](template/specs/beheeroverzichten.md) (`approved`, parts A–C, namespace `beheer`).
  **Work:** one spec with one part per overview: (A) audit log from `app.audit_log`; (B) job rounds: new table, written by
  `app_jobs`, row in the retention list; (C) mail outbox: kind, account, state, attempts, error code, never address, link or token.
  Per part permission, contract, route, view or function with policy `to app_definer`, screen with table and filter bar. In B and C
  an action "opnieuw starten" with its own permission, audit line and rate limit (mail: new row via `app.enqueue_mail`; job:
  a request that the runner picks up under the same lock). Risk work
  (roles and RLS): separate tester.
  **Dependencies:** spec with owner approval; part C after part B of spec mail-outbox (ST-03); names of deleted accounts
  as in ADR 0051 point 7 (until ST-05 "verwijderd account").
  **Done when:** per overview a test per forbidden role (`user`, admin without MFA); pgTAP per policy; no address, link, token or
  SMTP text in contract or screen; restarting gives no duplicate mail or concurrent job round and refuses a succeeded row
  (race test); e2e with axe on every overview; an app audit action and an app mail kind appear without a core change.
  trigger: `docs/template/adr/0115-beheeroverzichten-in-de-template.md` (owner request, 2026-11-30)
- [ ] **ST-23 — own account page with settings that an app can extend.** One page where a user manages their own account and
  personal settings. The page and its fixed sections belong to core; an app adds its own sections or settings without changing core.
  **Exists or moves with ticket 54, piece 5:** the page "Mijn account" in core with name, password, recovery codes, sessions, email address and export of
  own data; an app sets its path and texts. **Left:** a way for an app to add a section with its own permission, route and
  texts; where a setting is stored (one kit table with a row per user, or a table per app) with RLS, export and erasure; which settings the kit itself
  brings, if any; navigation once the page gets long.
  **Dependencies:** ticket 54 piece 5; an owner decision that revises ADR 0124 point 1 and "Out of scope" of spec `account-module`, which
  now call an extra part in a module screen a lesson; then a spec. Risk work when settings get a table (RLS): separate tester.
  **Done when:** an app adds a section and saves a setting without a change in `src/core`; a kit update of the page keeps that section; one user cannot
  read or change a setting of another; the export and the deletion of an account include the settings.
  trigger: `docs/template/specs/account-module.md` (owner request, 2026-12-26)
- [ ] **Xargs option values, `coreutils --coreutils-prog` and a `gh` flag between group and action in the role gate.** `xargsCall`
  (`rails/hooks/lib/rolhek.mjs`) reads, for a long option or a cluster with a value (`--arg-file F`, `-0a F`, `-rn 1`), the option
  value as the command word; `coreutils --coreutils-prog=env` belongs to the same class, as does a gh flag between `pr` and `review`
  (`gh pr -b x review 1 --comment`): `ghForbidden` reads group and action by position instead of via `ghCommandWords`. Read these
  forms, with tests per form.
  trigger: `rails/hooks/lib/rolhek.mjs` (delta review round 2 of fix/rolhek-gh-allowlist)
- [ ] **Role gate refuses an assignment `CLAUDE_CODE_REMOTE=`.** `worktree-install` and `pr:verify --zonder-werkmap` behave
  differently in the cloud and recognise it by this variable; an agent can set it locally itself. As with `CI=`, a
  refusal in the role gate (critical, own PR).
  trigger: `docs/template/specs/cloud-werkmap-herstel.md` (OV-4, #944)
- [ ] **Known gaps in the role gate (R-ROLE-10: a backstop, not a boundary).** The role gate does not see: scripts in the repo, `node -e` and other
  interpreters; for the main session `curl -K`, a request body from a file (`curl -d @file`), a GraphQL mutation right behind or with a JSON escape in a
  `curl` body (`\n`, `\t`, `\u000a`, `\u006d` for a letter; `test/hooks/refused-word-forms.test.ts`) or split by a line continuation (`\` and a newline, in double quotes or between two quoted parts), a copy of `gh` under another name and `node_modules/.bin`; `find -exec`/`-execdir`/`-ok`; `sed -n` with the `w` or
  `e` command for every role except the reviewer (spec rolhek-lezen, OV-5);
  `SHELL_TRICKS` reads no quotes and refuses, for every subagent, a quoted jq filter with ` . `
  (`select(. != null)` with `gh api`, spec rolhek-lezen/AC-21, false positive);
  globs in paths (`rm src/api/routes/*.test.ts`, `sed -i … docs/adr/archief/0*.md`); symlinks and hardlinks (`ln -s test t && rm -rf t/`, `cp -l`);
  `git checkout <ref> <pad>` without `--`; `git -c core.pager=<cmd>` and other `-c` settings that start a program; `git -C <map>` and `cd x && …` within one command (paths count from the cwd of the payload); awk with `-f`, a variable target, `system()` or
  `| "cmd"`, abbreviated long gawk options (`--sour=`, `--fi=`, `--incl=`; one helper for abbreviations of long options in `shell.mjs`) and
  awk output via options (`-o`/`--pretty-print=f`, `-d`/`--dump-variables=f`); `git restore <map>` and `git checkout -- <map>` for a
  locally missing folder (the folder rule looks at `isDir`, not at tracked files below it); a program outside the launcher
  table that starts another command hides that command from the main-session `gh` rules; interpreters
  that the per-segment test does not know (`eval 'b'`, `bash -c 'b'`, `bash <<<'b'`;
  the accepted list of spec rolhek-aanvalscorpus, AC-5). The write side of these gaps (interpreters,
  scripts, globs, links, `git checkout <ref> <pad>`, `git -C`, awk output) fell for subagents under the effect test; that has been withdrawn (ADR 0091:
  accepted risk, on a protected path the path test of the merge script, ADR 0093), so this item applies to every role again. Xargs option values are in the item above. Per gap choose between refusing and reporting, with tests.
  This list and the two items above on the role gate (xargs values, `CLAUDE_CODE_REMOTE=`) are input for P9 as worded in D23: one guard engine with a kit and an app profile
  (stage G of `docs/plans/backlog/framework-refactor.md`). That work weighs each gap for both profiles.
  trigger: `rails/hooks/lib/shell.mjs` (review of PR 6a `fix/rolhek-gaten`; owner decision 2026-11-01: the list of known gaps from R-ROLE-10 to the roadmap)
- [ ] **Follow-up compact knowledge base (V1–V5 and remaining points).** The rulebook, the instructions, the role gate, the abolition of task mandate and
  gate label and the ADR archive are built (#385–#404); what remains, each as its own small PR with owner review:
  (V1) Deliberately not done: pnpm `run`/`exec` work in the sandbox; only commands that open the store index (`install`, `list`, `why`) fail, and a writable global store is forbidden (ADR 0061 point 4, guarded by `test/rails/claude-sandbox-werkstraat.test.ts`: the store hardlinks to all projects). The owner runs a rare `pnpm install` outside the sandbox.
  (V2–V4) Built: key figures per PR with `pnpm meting --pr-tabel` and the bytes of the reading-path with `pnpm leespad` (#406, #414), SessionStart without a spec list (#413) and the
  checklists per risk class with the way of working one full review plus the difference in `docs/operations/review-checklists.md`. (V5) Not done (decision after research):
  the spec template is ~2 KB and tests pin it (line 2, the headings of the skeleton of `pnpm new:resource`), so a rewrite yields too little. The target for the
  reading-path of a new feature stays ≤ 25 KB; now it is 74 KB with the whole `docs/framework.md` (40 KB), effectively ~46 KB when an agent reads only §8 (~11 KB).
  It can go further down by loading `docs/gouden-pad.md` (11 KB) and `docs/dod.md` (7 KB) per section.
  Remaining points: a hint "update the branch" at `trusted`/`working` in `rails/hooks/lib/werkstraat.mjs`; the RegExp outside the loop in
  `scripts/kit/check-roadmap.mjs` (around line 105); shorten `docs/operations/agent-doorloop.md` (now ~60 KB, target ≤ 12 KB, transition and
  correction procedures to `docs/template/`); have `check-docs` test that the R-rules in `.claude/rules/*` are word for word equal to `docs/framework.md`;
  take the phase choice for Phase 0/1 out of `docs/dod.md` (build phases of the template). No longer needed: the links in `achtergrondtaken` and
  `mail-outbox` to the archive (there is no spec archive anymore, ADR 0089 point 7) and the lessons #393–#411 (all closed).
  For the owner personally (protected files): empty `.claude/decisions.json` (`decisions: []`), remove from `.claude/settings.json` the label rule
  (`--add-label*gate-wijziging*`), the edit refusal on `decisions.json` and the outdated allow for `chore/mandate-adr-statusregel`,
  `gateMarker` from `.claude/gates.json`, and the release reset at v1.0 (#384).
  **Rulebook requirements** (R-DOC-10: until the build they are here; the build PR puts them back in the rulebook): template-only docs go in `docs/template/` (was in R-CI-06).
  trigger: #404 (last PR of the track; plan and owner decisions are in #385, #394 and #400)
- [ ] **Claimed checks that do not exist** (R-DOC-02). The rulebook required them, but no check enforces them: the difference in the number of
  `unsafeCast` on the PR ("CI zet het verschil in aantal op de PR", was in R-CODE-04, until the build only here; now only a checkbox in `.github/pull_request_template.md`), and the lint rules on `.isLoading`/`.isError` in `features/` (R-WEB-04; the old framework named them as
  enforced, `eslint.config.js` does not have them). Build per check with failing fixtures, or leave the rule as prose with owner approval.
  trigger: loss check of the rulebook after #385–#404 (owner question 2026-11-02; repair PR of the norms)
- [ ] **Retention period of measured data** (ADR 0064 point 7). The metrics files in `<git common dir>/agent-meting/` grow without limit and
  `pnpm meting` reads them all (also `--trend`, for the review rounds); a retention period and a read action that reads only the requested
  sessions or branches, with a volume test like `test/rails/meting-volume.test.ts`.
  trigger: `docs/template/adr/0064-leesbudget-per-laag.md` point 7 and `docs/template/specs/leesbudget.md` AC-8 ("zonder de bewaartermijn van metingen: een roadmap-item")
- [ ] **Shrinking of binding documents in steps under 20 %** (R-DOC-02). `check-docs` catches shrinkage above 20 % and 1 KB per PR against
  `git merge-base origin/main HEAD` (`scripts/kit/leesbudget.mjs`); a series of PRs that each shrink less slips through. For example a
  cumulative measurement over the last twenty merged PRs next to `pnpm meting --trend`, or a norm count (R-ids) instead of bytes.
  trigger: `docs/template/specs/leesbudget.md`, edge case "Shrinkage in steps below 20 %" (known gap, ADR 0067 point 3)
- [ ] **Rulebook without unbuilt components as a check** (R-DOC-10). `check-docs` rule 9 allows, after a non-existing path,
  `(nog niet gebouwd)`; that lets a clause about an unbuilt component come back. Tightening: the marker only for a
  target folder that a built check already knows (now only `docs/template/specs/` in R-CI-06), red elsewhere; plus a report for a function or
  table in backticks that does not occur in `src/`, `db/` and `scripts/`. First a spec (the ACs of `compacte-kennisbasis-rails` pin rule 9).
  trigger: `scripts/kit/check-docs.mjs` (rule 9; review 2026-11-03, finding P5: 17 rules bound something that did not exist)
- [ ] **Reduce ESLint suppressions to zero** (R-CI-02, spec onderdrukkingen-ratchet). No pair (file, lint rule) may rise (`pnpm ratchet`,
  strict) and `pnpm ratchet` reports per PR the count and the suppressions in the files the PR touches. Count at the build and target per lint rule:
  `rails/afwezigheid` 89 in 46 files → 0 and `rails/negatieve-tabel` 51 in 29 files → 0, each in its own PR per test folder (`test/rails`,
  `test/scripts`, `test/hooks`, the rest), because the rewrite is mechanical; `complexity` 30 in 16 files → 0, per file in the PR that
  touches it, `rails/hooks/lib/rolhek.mjs` (10) together with shrinking the role gate; `max-params` 3 and
  `@typescript-eslint/no-unnecessary-type-parameters` 1 → 0 in one small PR. A suppression that really stays needed gets its own
  owner decision with a reason. **Done when:** `eslint-suppressions.json` is empty and `pnpm lint:prune` changes nothing.
  trigger: `eslint-suppressions.json` (review 2026-11-03, finding P5: 123 suppressions without a target, a day later 174)

- [ ] **Tokens per role in the metrics store.** The Agent payload of `PostToolUse` counts only the last request of a
  subagent (`totalTokens`) and a background start has no totals. A `SubagentStop` hook adds up the tokens from the
  subagent's transcript and writes them per role; that touches `.claude/settings.json` (`altijdVragen`), so first a
  decision PR. **Done when:** `pnpm meting` shows tokens per role, also for background runs, so that the target from §8 of the plan
  (< 120k tokens per review) is measurable.
  trigger: `docs/template/specs/agents-leveren.md` (OV-2, owner decision 2026-11-19: split)
- [ ] **Takeover plan wave 2: fixed shape for hand-off and review.** Takeover plan §4:
  a status contract for all four agents, enforced by the SubagentStop hook (also for the architect), the review report as a schema
  with AC table, `Niet getoetst:` and noise filter, and the security review in the same shape. **Done when:** the hook refuses a final message without
  status, and reviewerStop requires the AC table.
  trigger: the removed review `2026-11-18-overnameplan-agentic` (git history) (§4; lessons #683, #688; PR #596)
- [ ] **Takeover plan wave 3: green means something.** Takeover plan §5: an evidence line per AC
  with the exact test title in check-docs, trigger and outcome per new AC, BASE_ROOD/IN_BRANCH in `pr:verify`, and a report
  "0 tests touched" in the Stop hook. **Done when:** every point has a check with failing fixtures.
  trigger: the removed review `2026-11-18-overnameplan-agentic` (git history) (§5; lessons #793, #678, #758)
- [x] **Takeover plan wave 4: decision PRs that revise ADRs.** Takeover plan §6:
  deriving `gebouwd` from merge facts (ADR 0054, ADR 0080, ADR 0062, R-WORK-08), a bounded fix loop (stop rule in CLAUDE.md,
  framework §8), shadow mode with a threshold named in advance (ADR 0091, ADR 0071 point 6) and a behavior baseline for
  text changes to agents and skills (ADR 0059). Each point first as a decision PR; the build follows after the merge by the owner. **Done when:** each of 4a–4d has a merged or closed decision PR.
  Merged: #906 (ADR 0104, 4a), #907 (ADR 0105, 4b), #908 (ADR 0106, 4c) and #909 (ADR 0107, 4d); the build is in the items below.
  trigger: the takeover plan of 2026-11-18, §6 (review file removed, see git history; owner question 2026-11-18)
- [x] **Build ADR 0104: `gebouwd` follows from the AC coverage.** Per the "Consequences" of the ADR: one shared derivation for
  `check-docs`, `check-roadmap`, `feiten` and the role gate; rule 6 as a ratchet; `vergeten-gebouwd` gone; the conversion of
  existing `status: gebouwd`; R-WORK-07, R-WORK-08 and R-DOC-10. **Done when:** the "Done when" of ADR 0104 holds.
  Evidence: `test/rails/ac-dekking.test.ts`, `test/rails/ac-dekking-basis.test.ts`, `test/rails/check-roadmap-dekking.test.ts`,
  `test/hooks/rolhek-gebouwd-afgeleid.test.ts`.
  trigger: `docs/template/adr/0104-gebouwd-uit-ac-dekking.md` (Consequences)
- [x] **Build ADR 0106: shadow mode with a time limit.** Registry ~~`.kit/schaduw.json`~~ with schema check, `schaduw-termijn` in
  `strikt` and `meldingen` (prefix `schaduw:`), skip in an app, refusal in `template:release`, metrics record `Schaduw` with `pnpm meting --schaduw` and the norm in the
  rulebook. **Done when:** the failing fixtures from the "Consequences" of ADR 0106 are green.
  Shadow mode was removed later (framework-refactor stage D, ticket 26); ADR 0106 and its spec are deleted, git is the history.
  Evidence: `test/rails/gate-fast-waarschuwing.test.ts`, `test/scripts/template-release.test.ts` (what stays; the test that it is gone went with ADR 0100 point 4).
  trigger: `docs/template/specs/schaduwmodus-weg.md`
- [x] **Build ADR 0107: behavior baseline.** Spec `gedragsbaseline`; `scripts/kit/leerpunt.mjs` checks `baseline:`,
  `geen baseline:` and the scenario block; the PR template, the closing sentence in `opleveren`, a recipe and R-WORK-13.
  **Done when:** the "Done when" of ADR 0107 holds. Merged: #914.
  trigger: `docs/template/adr/0107-gedragsbaseline-voor-tekstwijzigingen.md` (Consequences)
- [ ] **Enforce the fix loop (ADR 0105, R-DOC-02).** (a) The SubagentStop hook (`reviewerStop` in `rails/hooks/lib/werkstraat.mjs`)
  requires per finding `blokkerend` or `klein`, and in fixdiff mode per finding `opgelost` or `niet opgelost`; (b)
  `pnpm meting` reports "let op" above three review rounds per branch. **Done when:** both
  have a test with a fixture that fails on the current code.
  trigger: `docs/template/adr/0105-begrensde-fixlus.md` (Consequences)
- [x] **New-app script build step 2: `repo-instellingen`.** Build step 1 is built (`scripts/kit/nieuwe-app.mjs`,
  `test/scripts/nieuwe-app.test.ts`); build step 2 is built in #1018 (evidence `test/scripts/nieuwe-app-repo-instellingen.test.ts`,
  `test/scripts/ruleset-controle.test.ts`, `test/docs/nieuwe-app-script-docs.test.ts`). The spec has been revised (OV-8, OV-9):
  `--controleer` checks ruleset and settings with the new read-only module `scripts/kit/ruleset-controle.mjs`, no longer with
  `scripts/kit/pr-merge.mjs`. Critical work (R-WORK-05): spec review of the revision, separate tester and owner approval
  on the PR. **Done when:** AC-9, AC-10, AC-19 and the build-step-2 parts of AC-1, AC-5 and AC-15 are green and `scripts/kit/nieuwe-app.mjs` no longer reports that
  `repo-instellingen` does not exist.
  trigger: `docs/template/specs/nieuwe-app-script.md` (build step 2, behavior 7)
- [x] **Cloud network shape: follow-up to the review of the build.** From #890, not followed up: (N-1) the main rule decodes only `%2F`,
  not every percent escape (the endpoint branches/main/rename and GraphQL `deleteRef` fell outside it; the ruleset stays the boundary); (N-3) the
  MCP rule recognises only the server name `github`; (N-5) the double report on `git push origin main` becomes one report; (B-3) a
  corpus test on code blocks from `docs/**` and `.claude/skills/**` that catches docs or skills prescribing a command form that the
  role gate refuses. Plus the open part of the measurement after the merge: whether `gh api -X DELETE …/git/refs/heads/<branch>` really
  deletes a branch (measurement (e) is incomplete, F12), while the skill `opleveren` already prescribes that route (that the hook process
  sees `CLAUDE_CODE_REMOTE` has been measured: F8). **Done when:** N-1, N-3, N-5 and B-3 each have a test or a decision "accepted", and the
  measurement is in the spec.
  Completed on 26 November 2026: N-1, N-3 and N-5 fixed with tests (cloud-netwerkvorm/AC-14 to AC-16,
  `test/hooks/rolhek-netwerkvorm.test.ts`), GraphQL `deleteRef` accepted (OV-9); B-3 as a corpus test (AC-17,
  `test/rails/docs-codeblok-rolhek.test.ts`); measurement (e) in F13 and F14 of the spec: in the cloud the DELETE returns HTTP 403.
  trigger: `docs/template/specs/cloud-netwerkvorm.md` (#890 "Vervolg, buiten deze PR"; #900, measurement (e) incomplete)
- [x] **Cloud: toolchain repairs itself after a pin bump** ([spec cloud-toolchain-zelfherstel](template/specs/cloud-toolchain-zelfherstel.md),
  [ADR 0112](template/adr/0112-cloud-toolchain-herstel-bij-startup.md)). A SessionStart hook repairs, in a new
  cloud session, Node, pnpm and `node_modules` when the environment cache is from before a pin bump, only if the installation input
  equals `main`. **Done when:** the spec's ACs are covered and step 3 of the Testplan is in the PR.
  Built in #1008 (evidence `test/hooks/toolchain-herstel.test.ts`, `test/hooks/laden-parallel.test.ts`); steps 3a and 3b
  measured on 26 November 2026, 3c not measured (owner decision), see the Testplan of the spec.
  trigger: `docs/template/specs/cloud-toolchain-zelfherstel.md` (incident of 25 November 2026: cloud sessions with Node 26.11.1 and pnpm 11.28.2 after the bumps to 26.13.0 and 12.21.0)
- [ ] **Run the sandbox probes `Read(/*secret*)` and the `.claude` rules per subfolder.** Since 2026-10-23 "nog niet geprobeerd":
  does the sandbox tie `/*secret*` to the project root or does it read it as absolute? If it reads it as absolute, the root is unprotected and a fix follows at once. Indication
  (not a measurement): the sandbox settings of a cloud session on 2026-11-22 show `/home/user/template/*secret*` as a read denial, so
  tied to the root. **Done when:** the probes from `docs/operations/sandbox-bewijs.md` have been run and the result is recorded there.
  trigger: `docs/operations/sandbox-bewijs.md` (`Read(/*secret*)`, open since 2026-10-23)
- [x] **Security suite tests the search escape.** For every owner list with `q` the suite tests that `%` and `_` each return exactly the
  row with the literal character. The admin list has its own search test (lijstpagina/AC-18).
  evidence: `test/security/search-literals.int.test.ts` (security/AC-16)
  trigger: `docs/template/specs/lijstpagina.md` (OV-6, lesson #662)
- [x] **Close pools on a failed start.** If the jobs database check or opening the listening port fails, the
  server tries to close the database pools and the auth pool and passes on the startup error.
  evidence: `src/core/api/server/compose-start-failure.test.ts`
  trigger: `docs/template/specs/create-server.md` (OV-2, owner decision 2026-11-15: "een eigen PR")
- [ ] **Small remaining points from reviews.** Each small and without its own spec, as a limited fix:
  the markers `(vervallen)`, `(nieuw)` and `(voorbeeld)` that `scripts/kit/ac-toets.mjs` knows are not in R-WORK-07 or R-DOC-10 (#742,
  protected: owner approval); `docs/operations/agent-doorloop.md` promises a lesson about the writable `.git` in a worktree and
  says that a merge in a worktree has not been measured yet. **Done when:** every point is done or dropped with a reason.
  Already fixed: fixture cleanup after failed setup (#825, 422eae99) and host-independent port expectations (#862, abcf636f).
  Review comment writes with dot segments are refused (#822, `rails/hooks/lib/rolhek.mjs:2905`, `test/hooks/rolhek-review-comment-path.test.ts`).
  Git fixture identity and config paths now come from `test/support/git-env.ts:2` (#785, covered by `test/support/git-env.test.ts`).
  trigger: #822, #825, #862, #785 and #742 (review comments "later" or "niet in deze PR")
- [x] **Migrations without dynamic SQL in a `do` block.** Built as rule 8 of spec `migration-safety` (AC-14, `test/rails/migration-safety.test.ts`):
  every `do`, `prepare` and `execute` in an added migration is red, and a written reason lifts it. `check:migrations` also catches disabling RLS in `execute '…'` and
  `format(…)`, but not a sentence assembled from pieces (`'disable row ' || 'level security'`, `chr()`, escapes).
  Close it fail-closed: refuse every `execute` in a `do` block of a migration, with its own spec (extension of spec
  `migratiepoorten`, "Bekende grenzen"). Until then the runtime invariant guards the end state (RLS on and forced).
  **Done when:** a migration with `do $$ begin execute …; end $$;` fails in `check:migrations` with file, line and allowed form.
  trigger: the removed review `2026-12-01-solidificeren` (git history) (WP5), review finding B1 in #1077 and owner decision 2026-12-01 ("nu niet, roadmap-item")
- [ ] **Owner command blocks: a check for numbers and prompt characters.** R-WORK-21 says the commands for the user go bare in
  the block (one per line, no numbers, no prompt characters), but nothing enforces it: `docs/operations/token-baseline.md` still
  had numbered lines in a block until #1504. **Work:** a docs check that walks the code blocks of the normative documents
  (`splitsBlokken` in `scripts/kit/recept-rolhek.mjs` already does that for the agent instructions) and reports a numbered line
  (`1.`, `2.`, …) or a prompt character (`$`, `>`).
  Needs its own spec and a clear scope for blocks that show output or code instead of commands. **Done when:** a block with a
  numbered or prompt-prefixed command line fails the check with file and line, and the repo is green (test).
  trigger: review of #1504 (docs finding 2) and owner decision 2026-12-18 ("maak er een roadmap-item voor aan")

## Parked

Deliberately not yet, until the named trigger is there (P1). Nothing disappears: every item is listed with its scope.

- [ ] **R-CODE-10 consequent: English conversion** (phase 1; conversion phases 0–9 in the plan; [ADR 0116](template/adr/0116-english-as-repository-language.md); was #407).
  Everything in git becomes English; the agent replies in the language the user writes in. Phases, acceptance criteria and
  evidence per phase: [the conversion plan](english-conversion.md); terms: [the glossary](glossary.md). Paused by the
  owner (framework refactor plan D4); the freeze of other work no longer applies, and the conversion tooling stays
  until stage H (ticket 25), where what remains is planned again. ST-14 stays parked until phase 9; ST-09 waits for F1, F2 and the trial build (ticket 42).
  trigger: owner decision on the English conversion, worked out in `docs/english-conversion.md` and ADR 0116
  back when: stage H of the framework refactor starts (`docs/plans/backlog/framework-refactor.md`, D15, D52)

- [ ] **Context7 MCP (library docs lookup).** The plugin `context7` stays on for the owner's own computer, unpinned (ticket 90, `docs/ENVIRONMENT.md`); this item is the pinned form.
  A read-only MCP server that fetches current documentation for the pinned versions
  (React 19, Vite 8, Tailwind 4, zod 4, Hono 5, Better Auth). It belongs with the dependency update process: Renovate is already in
  place, but there is no stable, proven way yet to roll dependency updates through, and the docs lookup is only worth it once the
  pinned versions move on a reliable rhythm. Free tier with a free API key (1,000 calls a month per the vendor's pricing page;
  anonymous use is rate-limited); paid plans exist, so the limit is a cost risk to check. **Work:** register it in `.mcp.json`,
  version pinned (R-SEC-09), keep the key out of git (R-SEC-05); owner approval for the dependency (R-SEC-06).
  **Done when:** an agent session answers a question about a pinned library from Context7 and the config passes the role gate.
  trigger: owner decision 2026-12-18 (automation recommendations)
  back when: the English conversion is done (ADR 0116, phase 9 of `docs/english-conversion.md`) and a stable dependency update process with Renovate exists
- [ ] **Playwright MCP (agent drives a browser while building a screen).** Lets the agent open the dev stack, click and read the page or
  take a screenshot during the `new-screen` flow, next to the existing Playwright e2e. **Work:** first settle whether R-TOOL-02,
  R-RUNNER-03 and the sandbox allow it; then register it in `.mcp.json`, version pinned (R-SEC-09), with owner approval for the
  dependency (R-SEC-06). **Done when:** an agent session checks a built screen in the browser through the MCP, within the sandbox rules.
  trigger: owner decision 2026-12-18 (automation recommendations)
  back when: the English conversion is done (ADR 0116, phase 9 of `docs/english-conversion.md`)
- [ ] **Docs-only feedback hook.** The Stop hook only checks changed `.ts`, `.tsx`, `.mjs` and `.js` files
  (`rails/hooks/lib/werkstraat.mjs`, `feedback`), so a change to only `docs/roadmap.md` or a `.sql` file gets no local check and a
  mistake shows up in CI. **Work:** a PostToolUse check that runs `pnpm check:roadmap` when `docs/roadmap.md` is edited, in `postEdit`
  next to the Prettier and ESLint step; decide whether other docs checks belong there too. The hooks run from `main` of the remote
  (ADR 0045 point 3), so the change only takes effect after it lands, and a hook change needs owner review. **Done when:** editing
  `docs/roadmap.md` with a broken item reports the `check:roadmap` error in the same session (test in `test/hooks/werkstraat.test.ts`).
  Worth building only if docs errors regularly first show up in CI (R-PRIN-08).
  trigger: owner decision 2026-12-18 (hooks research)
  back when: the English conversion is done (ADR 0116, phase 9 of `docs/english-conversion.md`)
- [ ] **Investigate a `nieuw-test` skill.** Hypothesis: a skill that encodes where each test kind lives (unit, `*.int.test.ts`, `e2e/`)
  and the test per forbidden role (R-TEST-03) makes agent output more consistent. **Work:** measure first: count review findings and Stop-hook
  failures caused by misplaced or missing tests over recent PRs; build the skill only if that count is meaningful (R-PRIN-08).
  **Done when:** the investigation reports the count and a build or drop recommendation to the owner.
  trigger: owner decision 2026-12-18 (automation recommendations)
  back when: the English conversion is done (ADR 0116, phase 9 of `docs/english-conversion.md`)

- [ ] **Toasts: other follow-up.** Reachable under an open modal `Dialog` (inert: not read aloud, close button unreachable); the messages on
  `CenteredCard` screens exist since the spec schillen (`ToastProvider` renders them); tone classes in a CVA recipe instead of copied from `Notice`, so that the
  contrast test covers them; convert existing `Notice` messages after a mutation (`name-section.tsx`, `sessions-section.tsx`, `row-actions.tsx`) with
  updated tests, after which `.claude/rules/web.md` and `docs/gouden-pad.md` name Toast (protected path: owner approval).
  back when: the trial app uses toasts
- [ ] **Screenshot baselines of the catalog** in the Playwright image (from phase 2).
  back when: a visual regression slips through
- [ ] **ST-06 (P1) — generator up to a complete CRUD flow.** The generator deliberately delivers 501 handlers; search and sort in the list are built
  (#111, #113). **Work:** after the trial app, design an extension for simple owner-scoped resources: migration and RLS tests, strict
  contracts, permissions, list/detail/create/edit/delete, query hooks, forms and ConfirmDialog, with the shared list pattern
  and the cursor contract. Document which relations and special mutations need manual work; keep spec-first, dry run, refusal to
  overwrite and rollback on failed generation. **Dependencies:** ST-09, list pattern, ADR 0047, retention from ST-05.
  **Done when:** a generated fixture resource works through all layers against the real stack; isolation, forbidden roles, validation, pagination
  and destructive actions tested; generation passes gates and build; dry run shows all write targets, including the route tree; a failure leaves no
  half-generated resource behind.
  back when: ST-09 is done
- [ ] **Takeover plan: follow-up on the measurement of ST-09.** From the takeover plan §6 (after the
  table): detection of weakened tests (first in shadow mode), a silent test reporter, a local friction report from the transcripts
  and possibly read roles without Bash (ADR 0087). The figures of ST-09 decide which of the four become an item of their own.
  An eval harness with paid runs belongs there too, as a successor to the behavior baseline in the session (ADR 0107 point 8,
  spec `gedragsbaseline`); that needs its own ADR.
  back when: ST-09 is done
- [ ] **Rebuild: reduce local safeguards where a hard equivalent exists** (rebuild §5, steps 2–4).
  Step 1 (a GitHub App of its own) lapses through ADR 0093 and the effect test through ADR 0091. With that the precondition of the
  reduction lapses too: the agent works permanently under the owner account and the role gate stays (ADR 0093 point 6), so role gate rules without a hard
  equivalent (merging or reviewing as owner, deleting tests) stay local. Open: an ADR that reduces only the local controls from
  §4.1 that do have a hard equivalent, per control that equivalent and a fixture that catches the circumvention, and the controls
  removed one by one (owner merge per gate path). Shrinking the rulebook and instructions (§4.2) runs via "Follow-up compact
  knowledge base" and "Shrinking of binding documents" above; here only reducing the ADR set remains. Order chosen by the
  main session on the owner's mandate ("doe wat goed is"): after ST-09, because that provides the measurement basis (`pnpm meting`, refusals per
  task); the review advised doing it before, so that ST-09 measures the template and not the safeguards, but that advice relied on step 1.
  back when: ST-09 is done
- [ ] **ST-07 (P1) — screen patterns and design system, rest.** List pattern (#92, #114) and toasts (#129) are built. **Work:** record reusable
  recipes for list/detail/form, empty/loading/error/forbidden, confirming and success/error feedback; inventory missing
  component variants from the trial app (candidates from the removed review `2026-10-14-ui-expansion-review` (git history), "Andere gaten": progress and
  skeleton next to `AsyncView`, tooltip only as a supplement and file input); keep document title and focus behavior on new AppShell mounts. **Dependencies:** ConfirmDialog;
  concrete needs from ST-09. **Done when:** patterns in catalog and examples; keyboard, focus and aria-live tested in substance; axe at 375
  and 1280 px without exceptions; no double mutation in busy state; ConfirmDialog documents retries after errors; app variants need no
  core change.
  back when: ST-09 has recorded missing patterns
- [ ] **ST-08 (P1) — monitoring and error diagnosis** (phase 2: client errors to a table of its own with allowlist fields, no PII, 5 min dedupe and
  build SHA, framework §6). **Work:** connect server errors, client errors, build SHA and request ID; define signals for readiness outage,
  error rate, job backlog and failed delivery, with per signal a threshold, a responsible person and a recovery action in the app runbook after an
  owner decision. Core provides contracts and extension points; the app chooses monitor and alerting at release. **Dependencies:** ST-03 and
  ST-05 for job status and retention, ST-12 for build identity; spec for client errors. **Done when:** a forced error is traceable without
  PII, tokens, body or query; dedupe and cleanup tested; an alert and recovery have been proven in staging. No telemetry provider mandatory in core.
  **Rulebook requirements** (R-DOC-10: until the build they are here; the build PR puts them back in the rulebook): error tracking by default in a table of its own via `reportClientError()`, external service optional (was in R-PROV-01). The client error route becomes a data route without login (next to the machine route of ST-15): maximum size per report, limit per IP per minute, no unnecessary free text; the build PR puts it back as an exception in R-EXC-02 (was in R-EXC-02). `assert()` reports to error tracking in production (was in R-CODE-04).
  back when: the first app goes to staging
- [ ] **ST-11 (P2) — notifications (optional).** Registration contract for message kinds, recipients and authorization,
  preferences and channels, reusing mail layout and outbox; in-app inbox and push need their own specs. The storage part is under Now
  (ST-11 storage). **Dependencies:** concrete app decision; ST-03, ST-05.
  **Done when:** receive rights and preferences tested; repeated jobs cause no duplicate inbox lines. Without activation it adds
  no service or runtime obligation.
  back when: a concrete app needs notifications
- [ ] **ST-12 (P2) — template versions and upgrade check** (phase 1, part 6 template version; ADR 0040). Now: `docs/template-changelog.md` with "When updating" notes, `TEMPLATE_VERSION` and the version in `GET /api/health` (spec release-versie) and
  `scripts/kit/app-init.mjs` that records the template SHA; the version scheme is semver `0.x` and an update follows a release tag `template-v<x.y.z>`, with the advisory `pnpm template:status` (spec `template-release`, ADR 0094). **Work:** distinguish release version, included
  template commit and app build SHA; record provenance at app-init and update; upgrade notes for breaking changes, migrations, settings and
  manual steps; an advisory check on the core/app boundary and missing steps that changes nothing automatically and does not replace the merge procedure.
  **Dependencies:** ST-09; owner decision on the version scheme. **Done when:** app-init records the right provenance;
  an update changes it verifiably; a fixture detects a missing upgrade precondition; build metadata matches the built
  commit; an app can review a template update without copying core code.
  back when: the first template update (ST-09) is done
- [ ] **ST-13 (P2) — SaaS and PWA packages (optional).** Document activation boundaries and a separate ADR or spec per package. SaaS: workspace or
  tenant, membership and roles; subscription or payment only on concrete need. PWA: manifest, installation, safe update flow and only
  agreed offline behavior; push separate from installation. Choose no billing, push or hosting provider. **Done when:** the package can be left out
  and adds no tables, dependencies or external service without activation; SaaS tests prove tenant isolation across API and database;
  PWA tests prove updates and logout without a lingering private cache.
  back when: the owner chooses a concrete app and package
- [ ] **Email connector and email templates.** Now every mail has its own file on the base template (`src/core/api/mail/layout.ts`) and
  core sends only via SMTP (`src/core/api/mail/smtp.ts`). **Work:** a provider-neutral port for outgoing mail with SMTP as default
  and an adapter for an HTTP mail service per app ADR (deliverability, bounces); a registration of mail kinds (subject, variables,
  Dutch text) on the base template, with a preview in Mailpit and a snapshot test per mail kind. **Dependencies:** ST-03
  (sending only via the outbox, ADR 0050); the general plan for external integrations (outgoing client with rail, machine route and inbox
  for bounce and complaint reports, app-wide key in env): the adapter builds no HTTP or secrets path of its own; provider ADR and dependency approval
  (R-PROV-01, R-SEC-06). Mail kinds with a login link touch auth (R-AUTH-05, R-AUTH-06) and go via a decision PR.
  back when: ST-03 is built and the integration plan is decided, or an app needs more than the basic mails
- [ ] **SSO module.** Logging in via an external identity provider (OIDC first, SAML only on a trigger), to be enabled per organization;
  linking to an existing account only on a verified email address; role, MFA and session rules stay the same (R-AUTH-02, R-AUTH-03,
  R-AUTH-08); revoking at the provider closes access. **Dependencies:** critical path, first a decision PR with ADR: R-AUTH-01 now
  only allows the plugins two-factor and magic link and ADR 0041 rejected an external OIDC provider as default; tenant model from ST-13 if SSO goes per
  organization; the provider's client secret in env via the integration plan, not in the database; dependency approval (R-SEC-06); integration tests against a
  local provider (R-TEST-01). If an app builds it earlier, it goes to the template as a `leerpunt` and is rebuilt here in general form
  (R-WORK-13).
  back when: a concrete app has business customers with their own identity provider
- [ ] **Feature flags, maintenance mode and a warning on unsaved forms.** Not in the base (owner decision 2026-10-10).
  back when: an app needs it
- [ ] **sonarjs, better-tailwindcss and squawk** (phase 1, part 4): the first two need a new dependency, squawk a new tool (for `gate:slow`).
  back when: a bug that this tool would have caught slips through, or the trial app shows that they are needed
- [ ] **Extensions on a trigger** (formerly R-PHASE-02; R-PHASE-01), each with its own trigger:
  - files (signed URLs) or realtime, with its own ADR;
    back when: the app needs them
  - screenshot regression and axe in CI;
    back when: a visual or accessibility bug slips through
  - jscpd, knip, ast-grep;
    back when: review repeatedly finds copies, dead code or a wrong pattern
  - a tool for mutation testing (by hand since 25 December 2026, skill `tdd`);
    back when: there is critical calculation or money logic
  - automatic merging by Renovate and OpenTelemetry;
    back when: the base runs stably
  - devcontainer or agent sandbox in Docker;
    back when: someone collaborates or agents run without permission prompts
  trigger: `docs/framework.md` §12 (R-PHASE-01; one place per norm, R-DOC-06)
- [ ] **ADR 0030 PR 2: general agent merge**. For non-critical work superseded by ADR 0069
  (`docs/template/specs/agent-samenvoegen.md`); this item now only covers agent merge of critical work. See `.claude/skills/deliver/landing.md`
  and `docs/operations/agent-doorloop.md`.
  back when: there are ≥ 10 feature PRs without a follow-up error, the AC→test check and the risk overview are active and ST-01 is decided
- [ ] **ST-09 (P1) — trial app with template update** (phase 1, part 6). Goal: prove that the template works as a base for an app, before further extension.
  **Assignment:** start with [the agent start instruction](../START-NIEUWE-APP.md) and continue with the generic [ST-09 protocol](operations/st-09-praktijkproef.md). App choice, scope, app data and results belong in the separate app repo, not in this template.
  **Work:** choose with the owner one small real app with an owner-scoped resource and an admin action. Start via `docs/nieuwe-app.md`, build a
  complete vertical flow and record every manual step, unclear instruction, missing component and core change; keep the
  app domain out of this template. Then take over one real template update (the merge of a `template-v<x.y.z>` tag) via a PR (ADR 0040, ADR 0094).
  What comes back becomes a rule or script in the template; a lesson (ADR 0127: it came back or is serious) goes to the template as a `leerpunt` issue through `pnpm issue:leerpunt` ([leerlus](template/specs/leerlus.md), ADR 0059, 0120).
  **Done:** the release is the unit of an update (tag `template-v<x.y.z>`, version scheme semver `0.x` decided), with the advisory
  `pnpm template:status` and changelog fragments (spec `template-release`, ADR 0094; first release `0.2.0`).
  **Dependencies:** existing runtime, auth and generator; the owner provides the local stack and the app choice.
  **Done when:** a new user and admin go through the flow against the real stack; forbidden access is tested; the update keeps app code
  and settings, with conflicts only in files recorded in advance as expected; a report with exact checks, manual work and improvement PRs
  back to the template. A demo in this repo alone does not count.
  Prepared: the security suite that will run along with the trial app (spec `security-suite`, `gebouwd`; evidence `test/rails/security-suite-echt.test.ts`).
  trigger: the removed review `2026-10-15-principes-inventaris` (git history) (P1, decision 1)
  trigger: #321 (reproducible initial measurement of lessons in the ST-09 protocol)
  trigger: #319 (playbook list of required checks equal to the ruleset payload)
  trigger: #338 (check before branch switches that can touch protected sandbox paths)
  trigger: #329 (diagnosis of pnpm start problems and blocking worktree files; dependency check before run/exec)
  trigger: #327 (path parameters, pre-steps and combined error cases explicit in specs and spec review)
  trigger: #320 (measurement definitions for permission requests, modes and provisional refusal counts)
  trigger: #534 ("opgepakt" in the final report is closed with closing evidence or as obsolete, ADR 0078 point 6)
  back when: stage F of the framework refactor (F1 and F2) and the trial build in the starter (ticket 42) are done
- [ ] **ST-14 (P1) — clean up documentation and build remnants** (assignment step 5). Goal: a repo with which people and agents build apps without
  reconstructing the framework's build process; clear Dutch about how things work now; building with agents stays the starting point.
  **Done:** README, changelog, reading guide and the first inventory (docs and roadmap, the removed review `2026-10-15-principes-inventaris` (git history)).
  **Open:** category C of that inventory (D-3 to D-16: framework line 4, §10 Meten, AGENTS.md status, DoD, `.claude/rules/web.md`,
  agent-doorloop, CHANGELOG, README), plus code comments, user and mail texts, scripts, agent instructions and GitHub templates.
  Every change on a protected path needs its own owner approval. GitHub: fill in a short description and topics and check the
  template setting; proposal: "Template om webapps met code-agents te bouwen. React, Hono en Postgres, met agentinstructies,
  UI-componenten en ontwikkelcontroles." (the check found no description or topics and a disabled template setting).
  **Keep:** remove nothing that helps agents (instructions, skills, hooks, examples, specs, design context, pitfalls, recovery steps,
  hand-off, evidence); when in doubt it stays. A build report only disappears when no human or agent needs it; move unique
  information to a findable place first and check the references. Git or an old PR does not replace agent information. Do not delete
  tests, fixtures, migrations, gates, safety rules or approval history and do not rewrite Git history; ADRs expire
  (`vervallen`, `vervangen door NNNN`) but do not disappear; a spec may only go with separate owner approval.
  **Editing:** away with conversational language, self-assessments, inflated phrasing, empty repetition and outdated status claims; keep repetition
  that separately loaded agent context needs. Decided open questions become decisions (date, origin, alternatives); open work is
  a roadmap task, choices are ADRs, app changes are in the changelog. Human reading route: README, reading guide, usage or development.
  **Done when:** every file in the inventory has a reasoned destination; references are updated and a search finds no
  reference to deleted files; docs match code and commands; `pnpm ratchet` and applicable gates green; `app:init` works;
  the agent procedure for a new app and a feature is still reachable from the entry points. The owner reads the entry pages and a
  sample; a word filter does not prove good editing. Also: superfluous build remnants are removed; the inventory shows where all useful
  agent information is kept; a human reader can start the app and find the build rules without reading review logs.
  **Guardrails:** record per removal proposal why no instruction, design context or lesson is lost; evidence for an open task stays
  reachable until that task is finished; if cleanup touches tests, fixtures, migrations, gates, safety rules or approval history, present the
  change separately to the owner. **Dependencies:** owner review of the cleanup inventory; valid decisions and evidence criteria;
  `app:init` that uses README and changelog.
  **Cleanup round 2026-11-09 (done):** withdrawn agent-merge specs to `archief/` (#640); README section Cloud shortened, login password doc
  included in `docs/ui-input-utilities.md` and a dead reference in `money.ts` removed (#641); `eigen-account-deel2.test.ts` merged into
  `eigen-account.test.ts` with the same test names (#643). Investigated and deliberately left: the heading "Decided, not yet built"
  (R-DOC-02 prescribes it), the git test kits (no copies of one helper), the "GEWIJZIGD" markers (traces of test changes with a reason).
  **Open from that round, for tidiness and before the first production release (owner, 2026-11-09; also as a tidiness point without measurable gain):** (1) organize the CHANGELOG properly: now one `[Unreleased]` of about 88 KB; keep
  everything an app must do on an update or where a conflict can arise, first cut a dated release or build the
  changelog fragments (design and owner choices 2026-10-23) and then reread per section (done in the build PR of spec
  `template-release`: `[Unreleased]` cut as release `0.2.0` and the fragments built; rereading per section stays open); (2) reorganise `docs/operations/agent-doorloop.md` (~60 KB):
  nine test files, the skills `opleveren` and `spec` and `meting.mjs` pin text or headings, so only with owner approval per test
  (R-TEST-02); likewise `docs/nieuwe-app.md` (980 lines) and `START-NIEUWE-APP.md`, with evidence that starting a new app keeps working; (3) `docs/reviews/` (12 files; removed 2026-12-18) a
  destination per ST-14 inventory; (4) duplicate blocks in `.github/workflows`: done for `ci.yml`, with YAML anchors instead of a composite action
  (spec `workflow-shared-steps`; taken out of the parking, OV-4); the triple SHA check block in `guard.yml` is already gone, and the mise steps of
  the other workflows stay as they are; (5) shorten long lines in `docs/framework.md` and `docs/dod.md` within the limit of the R-DOC-07 shrink check; (6) lessons from the round, see #642; (7) outdated references, each with owner approval: (a) test comments that point to
  `docs/specs/taakmandaat-vervolg.md` (now taakmandaat-vervolg (deleted with the archive); R-TEST-02): `test/hooks/follow-up-kit.ts:7`,
  `test/rails/check-roadmap-bewijsvorm.test.ts:6`, `test/rails/check-roadmap.test.ts:443` and
  `test/scripts/runner-host-files.test.ts:7` (the recorded fixture `test/rails/fixtures/padtabel/decisions-30cc352.json` stays unchanged);
  (b) three superfluous `.gitkeep` files in `.claude/agents`, `.claude/hooks` and `.claude/skills`, protected paths with other tracked files
  (those in `.github/workflows`, `scripts` and `src/core/web/ui` are removed with spec `workflow-shared-steps`; taken out of the parking, OV-4); the empty-folder markers in `.github/settings`, `deploy`, `designs` and
  `src/api/domain` stay.
  trigger: the removed review `2026-10-15-principes-inventaris` (git history) (category C, decision 1)
  back when: the English conversion is done (ADR 0116, phase 9 of `docs/english-conversion.md`)

## Decisions

An ADR with status `voorgesteld` is not a decision; it is ticked off only when the owner accepts it.
Valid ADR decisions are in `node scripts/kit/feiten.mjs adr`; ticked decision items, including owner decisions without an ADR, are in [the archive](roadmap-archief.md).

- [ ] ST-01 (GitHub protection) decisions: precondition for ADR 0030 PR 2; see Next.

## Built

Ticked items per phase and part, with their evidence and the **Done when** criteria: [roadmap-archief.md](roadmap-archief.md).
Still open from a part that has been built further (3c and 3e):

- [x] UI kit: table, tabs, gallery and filter bar (#156, spec `docs/template/specs/ui-data-display.md`); in `check:catalogus` and on `/design-system`.
      The carousel was taken out of the spec on 2026-10-15; AC-7 is withdrawn by ADR 0114. Evidence `e2e/ui-data-display.spec.ts`,
      `src/core/web/ui/data-table.test.tsx`, `src/core/web/ui/tabs.test.tsx`, `src/core/web/ui/gallery.test.tsx`,
      `src/core/web/ui/list-toolbar-filters.test.tsx` and `src/web/ui/data-display-barrel.test.tsx`
- [x] Last successful login and separate deactivation with recovery, next to blocking
      (spec `accountstatus-en-laatste-login`, ADR 0052); evidence `test/api/account-lifecycle.int.test.ts`,
      `test/auth/login-tracking.int.test.ts` and `e2e/account-lifecycle.spec.ts`
