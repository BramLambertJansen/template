---
status: approved # #722
namespace: create-server
---

# The server wiring in core (`runServer`)

## Goal

The wiring between core parts (environment, mail, auth, readiness, dev login, the SPA, starting and stopping) lives in core; `src/api/server.ts` in the app holds only configuration and registrations, so that a change to that wiring does not conflict in every app on a template update.

## Roles and who sees what

No change: no route, permission or screen changes. The behavior of the running server is the same as now.

## Design

- **Now.** `src/api/server.ts` (app zone, 63 lines) reads `env()`, guards `withUser` with `guardWithUser`, creates the SMTP mailer and `createAuth`, builds the app with readiness and (only locally) the dev login, puts the SPA in front of it with `WEB_DIR`, starts the server and on stopping closes the database and the auth pool.
- **Later.** Core provides `runServer(config)`. The app passes only what is its own (R-LAYER-02: as an argument, core imports nothing from the app):
  - `appName`;
  - `devLogin: { roles, seedAccounts }` as one field of the type `DevLoginConfig<Name>`, so that TypeScript keeps enforcing that every role has a seed account;
  - `account: { paths, mailTexts }`: the screen paths of the account module and the app's own texts for the invitation mail, which core makes (spec [account-module](account-module.md), PR 4; before that `invitationMail(invitation)`, the mail of the app). The login policy is made in core from `devLogin.roles` (spec account-module, PR 6);
  - Optional `mailLanguage: { texts, invitationTexts, locale }` (spec [ui-language](ui-language.md), part C). The app
    supplies the core mail set, the invitation set and a BCP 47 tag from `src/api/domain/mail-language.ts`. Core uses
    its defaults when the field is omitted. `account.mailTexts` still overrides the invitation wording.
  - `createServices(auth, deps)` (`deps.files` since the extension of 2026-12-01, see "The file service via `createServices`");
  - `buildApp(deps)`, with `deps: ServerAppDeps<Services>` = what `buildApp` now gets from `server.ts`: `appOrigin`, `auth` (gateway), `withUser`, `services`, `log`, `ready` and, only locally, `devLogin` (otherwise absent, not `undefined`).
- **Testable through injection.** `src/core/api/db/index.ts` calls `env()` on import and creates a pool; a module that imports it cannot be tested without a full environment. Hence two modules:
  - `src/core/api/server/compose.ts`: `composeServer(config, env, parts)` builds everything and returns `{ app, start }` without listening. `parts = { withUser, pingDatabase, closeDatabase, createAuth, createMailer, startServer }`. This module does not import `#core/api/db`.
  - `src/core/api/server.ts`: `runServer(config)` reads `env()`, fills `parts` with the real parts and calls `start()`. `src/api/server.ts` becomes: `await runServer({ … })`.
- **One auth instance.** `createServices`, the gateway, `devAuthSteps` (dev login) and the closing of the pool use the same `auth`.
- **The file service via `createServices`** (finding `files-service-splice-in-buildapp`, review 2026-12-01; spec bestandsopslag).
  `ServerConfig.createServices` becomes `(auth, deps: { readonly files?: FileService }) => Services`: `composeServer` composes the storage
  (`composeFiles`) before `createServices` and passes `files.service`, or `files` absent without `config.files`. The app puts it in
  `services.files` with `createServices(auth, deps: { readonly files?: FileService } = {})` (`src/api/services.ts`; without `deps`, as in
  the existing integration tests, the behavior stays the same); `buildApp` (`src/api/app.ts`) no longer replaces `services.files`. So the wiring
  between the composed storage and `ctx.services.files` is in core (R-LAYER-02) and not in the app. An app with its own `createServices`
  that ignores `deps` keeps `createFileService(undefined)` (`STORAGE_UNAVAILABLE`), just as now without the replacement in `buildApp`;
  the changelog fragment names that.
- **Account services** (spec account-module, PR 5). `composeServer` refuses what `createServices` returns when `invitations`, `profile` or `sessions` in it is not the service of the kit: account-module/AC-57 to AC-60 and AC-73.
- **One role registry** (spec account-module, PR 6). `composeServer` refuses an app made with another registry than `devLogin.roles`, or without one: account-module/AC-31.
- **Fixed values stay the same and in core:** readiness with a probe of 2 s and a cache of 1 s, the sender address `no-reply@<host van APP_ORIGIN>` (since ticket 35 only the default, see "Start-up checks for mail and environment"), `writeJsonLine` as the request log.
- **Unchanged:** `kit.ts` and the routes; `src/api/app.ts` and `services.ts` stayed unchanged until the extension of
  2026-12-01 (the file service via `createServices`). `env()` stays the only reader of `process.env` (R-LAYER-08).
- **R-LAYER-06.** The rule now says that `pingDatabase()` and `closeDatabase()` are used only from `src/api/server.ts`; no check enforces that (dependency-cruiser works per module, not per export name). The place becomes `src/core/api/server.ts`, and a lint rule enforces it from now on (AC-11).

### Start-up checks for mail and environment

Ticket 35, group A. The checks are in the env schema (`src/core/api/env.ts`), so the server does not start; every message names the
variable and the rule, never the value.

| Variable | Applies | Rule | Message |
|---|---|---|---|
| `SMTP_URL` | outside `local`/`test` | scheme `smtp:` or `smtps:`, and a host | `must be an smtp: or smtps: URL with a host` |
| `SMTP_URL` | outside `local`/`test` | the text holds no `?` and no `#` | `no query or fragment: a parameter can turn TLS off` |
| `APP_ENV` | `NODE_ENV` is `production` | not `local` and not `test` | `local and test are refused when NODE_ENV is production` |
| `MAIL_FROM` | everywhere, optional; empty counts as unset | one plain email address, at most `MAX_EMAIL_LENGTH` characters, no display name | `must be a plain email address, without a name` |

- **Why the whole query is refused.** nodemailer puts the query over our own options: `?requireTLS=false`,
  `?tls.rejectUnauthorized=false` and `?service=` each undo TLS, its check of the certificate or the host. A list of refused names would have
  to follow every nodemailer update. A `?` or `#` in a user name or password is percent-encoded (`%3F`, `%23`).
- **STARTTLS.** `createSmtpMailer(smtpUrl, from, { requireTls })`; `requireTls` is mandatory in the type, so that no caller sends plaintext by
  omission. `false` leaves the option out; `true` gives nodemailer `requireTLS: true`: without STARTTLS the sending fails before the login and the mail. `composeServer`
  passes `true` outside `local`/`test`. `admin:create` and `account:recover` have their own rule (spec [accountbeheer](accountbeheer.md), "Mail server check").
- **Production image.** The `Dockerfile` already sets `NODE_ENV=production`; nothing else that starts the server sets it, and `ui:check` runs
  `APP_ENV=test` outside the image.
- **Sender.** `senderAddress(appOrigin, mailFrom)` in `src/core/api/mail/sender.ts` returns `mailFrom`, or
  `no-reply@<host of APP_ORIGIN>` when it is not set, and `null` for an unusable value. The env schema, `composeServer`,
  `admin:create` and `account:recover` use it, so the rule and the default exist once.
- **`CLIENT_IP_HEADER`, text only.** The comment in `src/core/api/env.ts` and R-SEC-03 say that the host must set this header to exactly one address: with
  two or more, no address counts and all users share one login limit. Proxy chains belong to the first host adapter (ST-10).

## Data changes (with grants)

n/a — no migration, table or grant; the wiring changes only code.

## Routes and error codes

n/a — no new route, permission or error code; the existing routes behave the same, except in an app with its own
`createServices` that ignores `deps` (see Design).

## Integration

n/a — no new external service; SMTP, auth and storage keep their existing adapters.

## Copy the shape of

- `src/core/api/http/create-app.ts`: a core function that gets app input as an argument, with a test with simulated parts.
- `src/core/api/dev/login-as.ts`: `createDevLogin(steps, { roles, seedAccounts })` and the type `DevLoginConfig<Name>`.
- `src/core/api/env.ts`: `checkSecrets` for a rule that applies only outside `local`/`test`, `BUILD_SHA` for an optional variable.

## Reuse and UX

No screens. Existing core functions: `env`, `guardWithUser`, `createSmtpMailer`, `createAuth`, `authGateway`, `createReadiness`, `createDevLogin`, `devAuthSteps`, `createWebApp`, `startServer`, `closeDatabase`.

## Acceptance criteria

The core test (`src/core/api/server/compose.test.ts`) uses simulated `parts`, an `env` object and a `buildApp` that uses a core `createApp`; no database, no open port, no import from the app.

- **create-server/AC-1**: `src/api/server.ts` imports only `runServer` from core. A test in `test/rails/` reads the file and fails if it contains `createAuth`, `createSmtpMailer`, `createReadiness`, `createDevLogin`, `createWebApp`, `startServer`, `pingDatabase`, `closeDatabase` or `env(`. Test: `test/rails/create-server-entry.test.ts`
- **create-server/AC-2**: With `appEnv` `local`, `buildApp` gets a `devLogin` and `POST /api/dev/login-as` on the composed app gives no 404; with `test`, `staging` and `production` the key `devLogin` is missing from `deps` and the route gives 404 (one case per environment). Test: `src/core/api/server/compose.test.ts`
- **create-server/AC-3**: `buildApp` gets `appOrigin` = `APP_ORIGIN`, a `withUser` that refuses an outgoing call inside the transaction (the guard of `guardWithUser` around `parts.withUser`), `log` = `writeJsonLine`, and `ready`; `GET /api/ready` gives 200 if `parts.pingDatabase` succeeds and 503 if it fails. Test: `src/core/api/server/compose.test.ts`
- **create-server/AC-4**: The simulated `createAuth` gets exactly: `origin` = `AUTH_BASE_URL`, `secret` = `AUTH_SECRET`, `databaseUrl` = `AUTH_DATABASE_URL`, `clientIpHeader` = `CLIENT_IP_HEADER`, `appName` of the app, `paths` = `account.paths` of the app, `sessionIdleSeconds` of the app, `staySignedIn` of the app, `loginRequiresMfa` = the login policy of core on `devLogin.roles` and the guarded `withUser`, `sendMail` = the mailer, and a `sendInvitation` that sends the invitation mail of core, with the name of the app, to the same mailer. Test: `src/core/api/server/compose.test.ts`
- **create-server/AC-5**: `parts.createMailer` is called once with `SMTP_URL`, the sender address (`MAIL_FROM`, or `no-reply@<host van APP_ORIGIN>` when that is not set) and `{ requireTls }`: `false` with `appEnv` `local` and `test`, `true` with `staging` and `production`. Test: `src/core/api/server/compose.test.ts`
- **create-server/AC-6**: `createServices`, the gateway in `deps.auth`, the dev login and the closing on stop use the same `auth` instance that `createAuth` returned. Test: `src/core/api/server/compose.test.ts`
- **create-server/AC-7**: Without `WEB_DIR` the app that `start()` passes on is the API; with `WEB_DIR` (a temporary directory) it serves a file from that directory and `/api/health` stays the API (via `app.fetch`, without a port). Test: `src/core/api/server/compose.test.ts`
- **create-server/AC-8**: `start()` calls `parts.startServer` with `host` = `API_HOST`, `port` = `API_PORT` and `shutdownTimeoutMs` = `SHUTDOWN_TIMEOUT_MS`; `onStopped()` calls both `parts.closeDatabase` and `auth.closePool`. Test: `src/core/api/server/compose.test.ts`
- **create-server/AC-9**: Core imports nothing from the app (`pnpm ratchet`); `src/core/api/server/compose.ts` does not import `#core/api/db` (a test or dependency-cruiser rule fails if it does). Test: `test/rails/create-server-compose-imports.test.ts`
- **create-server/AC-10** — Withdrawn by ADR 0100 (process evidence is no acceptance criterion). Was: All existing tests stay unchanged and green. That the real parts are wired correctly in `runServer` is proven by `pnpm ui:check` (e2e against the real server, with logging in, inviting and the dev login) and the job `image`; a unit test cannot do that.
- **create-server/AC-11**: An ESLint rule (`no-restricted-imports` on the names `pingDatabase` and `closeDatabase`) refuses an import of those two outside `src/core/api/server.ts` and `src/core/api/db/**`; a fixture test shows that an import elsewhere fails and that the permitted places pass. Test: `test/rails/eslint-server-db.test.ts`

- **create-server/AC-12**: With `config.files`, `composeServer` calls `createServices` exactly once with the same `auth` and
  `{ files }`, in which `files` is the same instance as the `files.service` in the argument of `buildApp`; without `config.files`
  the key `files` is missing from the second argument. Test: `src/core/api/server/compose-files.test.ts`
- **create-server/AC-13**: In the app: `createServices(auth, { files })` gives `services.files` = that service; `createServices(auth)`
  gives a service without an adapter (`ensureAvailable()` throws `STORAGE_UNAVAILABLE`). `buildApp` with a stub service A in
  `services.files` and another service B in `files.service`: a file route (`GET /api/files`) uses A, not B.
  Test: `src/api/services-files.test.ts` (unit, fake `withUser`)
- **create-server/AC-14**: With `APP_ENV` `staging` and `production`, `parseEnv` refuses `SMTP_URL` with the message of the table for `http://mail.example.test`,
  `smtp://`, `smtp://mail.example.test?requireTLS=false`, `smtps://mail.example.test?tls.rejectUnauthorized=false`,
  `smtp://mail.example.test?service=gmail`, `smtp://mail.example.test?pool=true` and `smtp://mail.example.test#x`. It accepts
  `smtp://mail.example.test:587`, the same address with a user name and a password that holds `%3F`, and `smtps://mail.example.test`. With `local` and `test` the refused values with a query pass. No message holds the
  host, user, password or parameter of the value. Test: `src/core/api/env-mail.test.ts`
- **create-server/AC-15**: Given a local SMTP server that offers no STARTTLS and logs its commands, when a mailer with `requireTls: true` sends a mail, then
  sending fails and the server received no `AUTH`, `MAIL` or `DATA`; with `requireTls: false` the same server receives the mail.
  Test: `src/core/api/mail/smtp-tls.test.ts`
- **create-server/AC-16**: With `NODE_ENV=production`, `parseEnv` refuses `APP_ENV` `local` and `test` with the message of the table and accepts `staging` and
  `production`; without `NODE_ENV`, and with `NODE_ENV=test`, all four pass. Test: `src/core/api/env-mail.test.ts`
- **create-server/AC-17**: `MAIL_FROM` `noreply@example.test` passes and `senderAddress` returns it; unset or empty gives `no-reply@<host of APP_ORIGIN>`.
  `parseEnv` refuses `App <noreply@example.test>`, `a@example.test, b@example.test`, `noreply`, a value with a line break and one longer than `MAX_EMAIL_LENGTH`, in
  every `APP_ENV`, with the message of the table and without the value. Test: `src/core/api/env-mail.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Own `createServices` that ignores `deps` | see Design | `STORAGE_UNAVAILABLE` |
| Own `createServices` that replaces an account service of the kit | the server does not start; the message names the service (account-module/AC-57, AC-58) | — |
| Mail server without STARTTLS, or with a certificate that does not match, outside `local`/`test` | the server starts, no mail goes out; the outbox records the error and tries again | `SMTP_ERROR` (outbox) |
| `NODE_ENV=production` in the shell of a developer with `APP_ENV=local` | the server does not start; the message names both variables | — |

## Also affects

- Risk work: the wiring decides whether the dev login exists (only locally) and which secrets and addresses auth gets. Separate tester.
- Lint: the rule of AC-11 in `eslint.config.js` (protected path) with a fixture under `test/rails/`.
- New: `src/core/api/server.ts`, `src/core/api/server/compose.ts`, `src/core/api/server/compose.test.ts`, the test of AC-1. Changed: `src/api/server.ts`.
- Comments that name `src/api/server.ts` as the place of the wiring and become untrue: `src/core/api/auth/auth.ts`, `src/core/api/db/index.ts`, `src/core/api/dev/login-as.ts`, `src/core/api/http/serve.ts`, `src/core/api/env.ts`.
- Docs: `docs/framework.md` R-LAYER-06 and R-LAYER-02 with their mirrors in `.claude/rules/`, `AGENTS.md` (names `src/api/server.ts` as the entry point), ADR 0040 (a rule added: the app zone holds configuration and registrations, no wiring between core parts; the merge of this PR is that decision), `CHANGELOG.md` (release note: an app replaces its `server.ts`).
- AC-12 and AC-13 (review 2026-12-01): `src/core/api/server/compose.ts`, `src/api/services.ts`, `src/api/app.ts`, the comments there
  and in `docs/golden-path.md` ("Files", Wiring), and a changelog fragment with a note for an app with its own
  `createServices` or `buildApp`. Spec bestandsopslag does not change in behavior: `ctx.services.files` stays the composed service.
- **Start-up checks (AC-5, AC-14 to AC-17), risk work (trust boundary to the mail server):** `src/core/api/env.ts`, `src/core/api/server/compose.ts`, `src/core/api/mail/smtp.ts`, `src/core/api/mail/sender.ts`,
  `scripts/check-image.sh`. `compose.yaml` and `.env.example` stay as they are: the variable is optional and the runner uses the default.
  - Changed tests: the fake `docker` in `test/scripts/check-image-inputs.test.ts` and `test/scripts/check-image-version.test.ts` answers the two new starts of the image with the message of AC-16;
    the first file also shows that the script turns red when the image starts with `APP_ENV=local` or `test`, or stops with another message.
  - `docs/framework.md` R-SEC-05 (the three rules, and that `MAIL_FROM` is optional) and R-SEC-03 (one address in `CLIENT_IP_HEADER`), the latter also in its copy in `.claude/rules/api.md`.
  - Changelog fragment with "Bij een update": a deploy with a query in `SMTP_URL`, a mail server without STARTTLS or a wrong certificate, or an image
    with `APP_ENV=test`, must change first; and the effect on `admin:create` (spec [accountbeheer](accountbeheer.md)).
  - Existing tests that change (R-TEST-02), because the mailer has a third argument: the assertion of AC-5 in `src/core/api/server/compose.test.ts`, and only the
    call in `src/core/api/mail/smtp.test.ts`, `test/auth/harness.ts`, `test/auth/password-hashing.int.test.ts`, `test/auth/invitee-guard-pool.int.test.ts`,
    `test/api/mail-outbox.int.test.ts` and `test/api/mail-outbox-reset.int.test.ts`.
- `Dockerfile`, `package.json` (`pnpm start`) and `scripts/dev.mjs` keep starting `src/api/server.ts`. Tests that name the path as a protected path do not change: the file keeps existing, and the choice for the dev login moves to `src/core/**`, which is just as protected.

## Out of scope

Account management as a core module; the background jobs (`startJobs`); a startup check for `app_jobs`; closing the pools when the start itself fails.
For the start-up checks: the TLS mode in the database URLs (waits for the owner and the hosting ADR), support for proxy chains (ST-10), a display name for the
sender, and a connection to the mail server at startup.

## Test plan

n/a — the tests are listed per AC under Acceptance criteria (the core test `src/core/api/server/compose.test.ts`; AC-12 and AC-13
with their line `Toets:`).

CI only, for AC-16: `scripts/check-image.sh` starts the image with its staging environment but `APP_ENV=local`, and again with `APP_ENV=test`; both must stop with an
exit code other than 0 and the message of the table.

## Open questions

Decided by the owner on 2026-11-15:

- **OV-1**: the function is called `runServer` (no confusion with `createServer` from `node:http`, which `serve.ts` uses); the spec and the AC ids keep the name `create-server`.
- **OV-2**: the behavior on a failed start stays the same; closing the pools is its own PR.
- **OV-3**: an ESLint rule enforces R-LAYER-06 (see AC-11).

Start-up checks (ticket 35):

- **OV-4** — Refuse only the parameters that touch TLS, or the whole query? Recommendation: the whole query; nodemailer has no closed list, and no
  setting of the template needs one.
- **OV-5** — May `MAIL_FROM` hold a display name? Recommendation: no; one plain address is easy to check, and a name can be added later without breaking a value.
