# Template changes

This file lists the changes that matter when you use or update the template. The newest release heading is equal to
`TEMPLATE_VERSION` in `src/core/shared/template-version.ts` (`test/scripts/template-version.test.ts`). `CHANGELOG.md` in
the root folder belongs to the app. Older build steps and reviews can be found in Git and in the pull requests.

A release is the unit of an update (ADR 0094, spec `template-release`). A PR does not write its change here but as a
fragment in `docs/template-changelog.d/` (shape and name: `docs/template-changelog.d/README.md`);
`pnpm template:release <x.y.z>` merges the fragments into a release section under `## [Unreleased]` and sets
`TEMPLATE_VERSION`. After the merge of the release PR, the owner tags the squash commit on `main` as
`template-v<x.y.z>`. A release tag does not move: you fix a mistake with a new release. What an app must do when
updating is listed per release under `### When updating`; `pnpm template:status` shows in an app which releases and
notes are still open.

## [Unreleased]

Changes not yet released are kept as fragments in `docs/template-changelog.d/`.

## [0.4.0] - 2026-12-03

### Fixed

- File storage part C (spec `docs/template/specs/bestandsopslag.md`, AC-32 and AC-33): `files.delete-blobs` now waits
  `uploadUrlTtlSeconds + FILE_DELETION_MARGIN_SECONDS` (300 s, `src/shared/limits.ts`) before it deletes a key, so that
  an upload that started just before expiry and is still running, or clock skew, leaves no object without a row. The sum
  comes from `deletionMinAgeSeconds` (`src/api/jobs/files.ts`). The local adapter refuses a PUT with `FORBIDDEN` if the
  token expired while the body was coming in, and then stores nothing (`src/core/api/storage/local.ts`).

### When updating

- Copy `FILE_DELETION_MARGIN_SECONDS` into your `src/shared/limits.ts` and the new `src/api/jobs/`.
- An app with `uploadUrlTtlSeconds` above 600 no longer starts: at startup `appJobs` refuses a sum above
  `MAX_FILE_URL_TTL_SECONDS` (900). Lower `uploadUrlTtlSeconds` in `src/shared/limits.ts`.

## [0.3.0] - 2026-12-03

### Added

- Lint rule `rails/bestandskiezer` and helper `armFileChooser` (`e2e/support/file-chooser.ts`, lesson from PR #1054): a
  test waits for the file chooser only through `const chooser = await armFileChooser(page)` before the action, then
  `await chooser.opened`. A bare `waitForEvent('filechooser')` or `on('filechooser')` does not guarantee that the
  interception in the page is active before the action; if the action opens the chooser earlier, headless Chromium
  cancels it and the event never arrives (flaky e2e files/AC-22). `armFileChooser` waits with a round trip to the page.
- Toolchain safeguards (spec `toolchain-bewaking`, R-PROV-04): `pnpm check:toolchain`
  (`scripts/kit/check-toolchain.mjs`) reports when Node, pnpm or TypeScript lags behind "hoogste binnen de vertrouwde
  major", or when the next major is ready. The CI workflow `.github/workflows/toolchain.yml` runs it weekly and keeps
  one issue up to date; `pnpm template:status` points to it. `dependency-achterstand` now also reports an update PR with
  red CI on its head (`CI rood (<check>)`), regardless of its age.
- `pnpm pr:log <nr>` shows, for each red CI job of a PR, only the lines around each `##[error]`, locally and in the
  cloud. The script only reads and runs outside the sandbox under the anchor test of the role gate (only the main
  session, only exactly that form, scripts, rails and host files equal to the anchor); the permission is in `ask` (spec
  `ci-log`, ADR 0102).
- Recipe card `docs/operations/recepten.md` with, for each git, gh and CI action, the command that works locally and in
  the cloud, read with `node scripts/kit/feiten.mjs recepten` (`--alle` for both columns). `pnpm ratchet` now tests
  every command that an agent instruction (`.claude/skills`, `.claude/agents`, `.claude/rules`, `AGENTS.md`,
  `CLAUDE.md`) or the card prescribes against the role gate and `permissions.deny` (`docs:recept-rolhek`). The skill
  `opleveren` fetches CI logs and the merge status through `gh api` and files a lesson at `template.repository` (spec
  `agent-recepten`).
- Revoke an invitation (spec `accountbeheer-uitbreiding`, accounts/AC-15): `DELETE /api/accounts/:id/invitation`
  (`accounts:invite`, rate limit `duur`, audit entry `core.account.revoke`). An invited row in `/admin/accounts` now has
  the menu "Acties voor {naam}" with "Opnieuw uitnodigen" and "Uitnodiging intrekken" (confirmation in a
  `ConfirmDialog`); the separate button "Opnieuw uitnodigen" is gone. Revoking runs in one transaction on the pool of
  `auth_service` (`src/core/api/auth/revoke-invitation.ts`); a new `databaseHooks.account.create.before` returns
  `INVALID_TOKEN` instead of a 500 for a revoked invitation.
- `Table` (`src/core/web/ui/table.tsx`) has the optional prop `regionRef` for the focusable region wrapper (name and
  focus ring); to move the focus to a table, set it there. The account list does that after revoking, once the row is
  gone.
- Send a reset link (spec `accountbeheer-uitbreiding`, accounts/AC-16): `POST /api/accounts/:id/reset-link`
  (`accounts:manage`, rate limit `duur`, audit entry `core.account.reset_link`); only for an active account, otherwise
  `ACCOUNT_INVITED`, `ACCOUNT_BLOCKED` or `ACCOUNT_DEACTIVATED`. In `/admin/accounts`, "Resetlink sturen" is first in
  the menu of an active row (not on your own row), with a non-red `ConfirmDialog`. `sendResetPassword`
  (`src/core/api/auth/reset-password.ts`) sends an account with a password the reset mail
  (`src/core/api/mail/password-reset.ts`, link 1 hour: `RESET_LINK_TTL_SECONDS`) to `/uitnodiging?token=…&soort=reset`;
  an invited account keeps its invitation of 7 days. After the reset, `session_version` goes up (after hook on
  `/reset-password`). New error code `RESET_LINK_INVALID`; `/login?gewijzigd=true` shows "Je wachtwoord is gewijzigd.".
  `pnpm admin:create --reset-password` now also sends the reset mail.
- The lint rule `rails/korte-ref` refuses, in `rails/` and `scripts/kit/`, the short name `origin/main` as a git
  argument (also `origin/main^{commit}`, `origin/main:pad`, `HEAD..origin/main`) and requires
  `refs/remotes/origin/main`: this way a local branch `origin/main` cannot shadow the trusted ref. Text in messages is
  still allowed; the scripts of `pnpm pr:verify`, `pr:merge`, `pr:resolve`, `pr:log` and the check-* scripts now read
  the full name (lesson #934, `eslint.config.js`).
- `check-docs` (in `pnpm ratchet`, strict) fails when a PR changes or removes a released section `## [x.y.z]` of
  `docs/template-changelog.md` compared with the merge base with `origin/main`
  (`docs:changelog-behoud:<versie>`, rule 19 in `scripts/kit/check-docs.mjs`, lesson #837). Such a line never made it
  into a release; put the change as a fragment in `docs/template-changelog.d/`.
- `check-docs` (in `pnpm ratchet`) fails when the rulebook, a valid ADR, an operational document or an agent instruction
  calls a command outside the sandbox (`sandbox.excludedCommands`) "zonder prompt" that is not in `permissions.allow`,
  or a command that is in `ask` or `deny` (spec `zonder-prompt`, `scripts/kit/zonder-prompt.mjs`, lesson #873).
- `pnpm ratchet` refuses a new line `GEWIJZIGD (… <ns>/AC-n …)` in a test file if that AC was already built on `main`
  and its list item in the spec is equal to the one at the merge base with `origin/main` (lesson #940, key
  `docs:ac-tekst:<spec>:<AC-n>`, `scripts/kit/check-docs.mjs` rule 20, `scripts/kit/ac-tekst.mjs`): a test that changes
  for an AC would otherwise leave the AC text untrue. If the text is still correct (for example only a new test name),
  put `AC-tekst klopt` in the comment.
- App themes (spec `docs/template/specs/app-thema.md`, part C): a registry `src/web/styles/themes.ts` with
  `defineThemes`, theme blocks `[data-app-theme='<naam>']` in `src/web/styles/theme.css`, `setAppTheme` and
  `applyStoredTheme(themes)` (stored under `app-thema`, separate from `thema`) in `src/core/web/lib/theme.ts`, the
  component `ThemeScope` for a theme on one part of the app, a contrast test per theme (light and dark) and a theme
  picker on `/design-system`. The template ships two example themes: `strak` and `zacht`.
- `pnpm ratchet` refuses a changed changelog fragment that is already present at the merge base with `origin/main`
  (lesson #877, key `docs:fragment-behoud:<bestand>`, `scripts/kit/check-docs.mjs` rule 17): a PR on a reused branch
  name silently overwrote the item of an earlier PR this way. Deleting and adding are still allowed.
- Version and build SHA at the bottom of every shell: `ShellFrame` gets the prop `buildInfo` and shows a small footer
  `Versie x.y.z · build abc1234` (without `BUILD_SHA` only the version, without a response nothing). New: `buildInfo()`
  in the API client (`src/core/web/lib/api-client.ts`), `buildInfo` in `ShellProps`, a contract case in `shellContract`
  (`src/core/web/ui/testing.tsx`). Spec `release-versie` (addendum, AC-11 to AC-14).
- File storage, part A (spec `docs/template/specs/bestandsopslag.md`, ADR 0060): the port `FileStorage` with
  `defineFileStorage` and `createFileService` (the only source of `STORAGE_UNAVAILABLE`) in `src/core/api/storage/`, the
  local adapter behind `/api/dev/files/:token` (only `APP_ENV=local` or `test`), the contract test suite
  `fileStorageContract` and `pnpm check:storage-adapters` in `gate:fast`. The route kit gets an optional `prepare` step
  (`ctx.prepared()`), `createApp` an option `files` with startup checks on `FileLimits`, the CSP an optional upload
  origin, `format.bytes` and `uploadFile` in the API client. No table, routes or screen yet (part B); files not in
  production until part C (R-STOR-04).
- Component tokens for the first set (spec `app-thema`, part A): Button, the input fields, Card, Dialog, Table,
  StatusBadge, Tabs, Notice and Toast take their shape and color from `--<component>-<eigenschap>` in
  `src/core/web/styles/components.css` (at most six per component), with classes such as `rounded-button`, `shadow-card`
  and `border-control`. The defaults give the same look as before (`e2e/app-thema.spec.ts` against a baseline). New
  semantic input token `--density-focus-ring` (default `2px`); `--focus-ring-width` becomes
  `max(var(--density-focus-ring), 2px)`. The section "Componenttokens" on `/design-system` shows each token with its
  default and computed value.
- Setup script build step 2 (spec `nieuwe-app-script`): `node scripts/kit/nieuwe-app.mjs repo-instellingen --repo
  <owner>/<slug> [--beschrijving <tekst>] [--controleer] [--dry-run]` sets the repo settings of playbook 6.2 (merge
  methods, workflow permissions, Actions) after a check of `origin` and the shape of `main`. `--controleer` writes
  nothing and tests the ruleset `main` against the payload of `scripts/github-ruleset.sh` and the settings against 6.2,
  with the new read-only module `scripts/kit/ruleset-controle.mjs` (start of `check-github`, roadmap ST-01).
  `docs/nieuwe-app.md` 6.2 names the subcommand instead of the `gh` blocks.
- The role gate refuses, for every role, a network- or signing-sensitive command that matches a pattern from
  `sandbox.excludedCommands` but does not fit it as a whole (`git commit -F m 2>&1 | tail`,
  `git push -u origin <branch>`, `pnpm run test:db`), with the correct form in the reason. The MCP write tools
  `push_files`, `create_or_update_file` and `delete_file` give a question (main session) or a refusal (subagent);
  `gh api` that deletes or moves `main` is forbidden for every role. A cloud session shows the route at the start in one
  line (spec `cloud-netwerkvorm`, `rails/hooks/lib/rolhek.mjs`).
- Rail on the kit (spec `app-thema`, part B): the lint rule `rails/klassen-kit` (`rails/eslint/klassen-kit.mjs`) applies
  to `src/core/web/ui` and `src/web/ui` and refuses arbitrary values (also with `var()`), `x-(--y)`, hex and oklch
  colors, `!`, `dark:` and `style` with a fixed value in `className`, `cn(…)`, `cva(…)` and constants that are read
  there. Dialog and QrCode use new `@utility` classes in `src/core/web/styles/index.css` for this (same computed style).
  R-UI-04 names the kit; `rails/klassen` for `features/` and `routes/` stays unchanged.
- `pnpm lint` now catches a React hook after an early `return` or inside a condition: `react-hooks/rules-of-hooks` from
  `eslint-plugin-react-hooks` (7.1.1) is in `eslint.config.js` for `src/web` and `src/core/web` (lesson #1031; evidence
  `test/rails/eslint-react-hooks.test.ts`). Only that rule, not the React Compiler rules of the recommended set.
- Own shells and several shells per app (spec `docs/template/specs/schillen.md`, part B): `pnpm check:schillen` in
  `gate:fast` requires a `shellContract` suite for every shell on `ShellFrame`, a registered shell under every
  layout route (`/_<naam>`) and `ShellFrame` only in a shell in `src/core/web/ui/` or `src/web/ui/`. New recipe
  "Een tweede schil" in `docs/gouden-pad.md`; `shellContractCases` in `src/core/web/ui/testing.tsx` exposes the cases of
  the contract test separately.
- Background jobs (spec `achtergrondtaken`, parts B–D; ADR 0050): a runner in the API process (`startJobs`,
  `runJobsOnce` in `src/core/api/jobs/`) with batches under an advisory lock, the role `app_jobs` (`JOBS_DATABASE_URL`,
  mandatory) with `withJob()`, and cleanup of expired sessions, verifications and rate limit rows (`purgeExpired()`, as
  `auth_service`) and of app tables with a retention period from `app.retention` (`app.purge_expired`). An app registers
  its own jobs with `jobs` in the `runServer` call of `src/api/server.ts` (numbers from 100). At startup the server
  checks one connection as `app_jobs` (ADR 0049 point 3) and does not start if it fails; readiness stays one ping as
  `api_user`. Runbooks: `docs/operations/rollen.md` and `docs/operations/achtergrondtaken.md`.
- Kit component `TextLink` (spec `text-link`, `src/core/web/ui/text-link.tsx`): a standalone link within the app,
  underlined, with focus ring and a 44 px touch target, through the router. Example on `/design-system` (Actions panel);
  the confirmation page of a new email address uses it. NavLink and TextLink share the click handling
  (`src/core/web/ui/internal-link.ts`), without a change in the behavior of NavLink.
- Stricter database checks without a way around them (spec `migratiepoorten`). `pnpm check:migrations` refuses SQL after
  `-- migrate:down`, `disable row level security` and `no force row level security` outside the form of R-DB-17.
  `pnpm check:secdef` reads only the up section and the whole search_path list, refuses search_path through `alter` and
  also tests names after a comma and after `using`. `check-policies` counts a policy name only in a real assert. New
  pgTAP file `db/tests/migratiepoorten.sql`: only the schemas `public`, `app`, `better_auth` and `tap`, every FK to
  `better_auth."user"` with `on delete cascade` or `set null`, and unique policy names.
- Cloud: the toolchain repairs itself after a pin bump (spec `cloud-toolchain-zelfherstel`, ADR 0112). A new
  SessionStart hook `werkstraat toolchain-herstel` (matcher `startup`, timeout 600 s,
  `rails/hooks/lib/toolchain-herstel.mjs`) runs only with `CLAUDE_CODE_REMOTE=true`: if Node, pnpm or `node_modules`
  differ from the pins and the input of the installation is equal to `main`, it runs `scripts/cloud-setup.sh` with a
  deadline of 540 s for the whole process group, with the output in `~/.cache/werkstraat/toolchain-herstel.log` and one
  line in the context. For this the loader refreshes the anchor and no longer wipes an intact folder during parallel
  unpacking. In the cloud, `feiten.mjs` names the environment cache as the cause of a deviating version, with one repair
  route (`scripts/kit/toolchain.mjs`, option `cloud`). See `docs/ENVIRONMENT.md`, "Problemen".
- CSV export (spec `csv-export`): the kit component `ExportCsvButton` and `toCsv` with `CsvColumn` in
  `src/core/web/ui/`, through `src/web/ui/index.ts`. The button downloads the given rows in the browser as CSV for Dutch
  Excel (UTF-8 with BOM, semicolon, CRLF) and puts an apostrophe before cells that start with `=`, `+`, `-`, `@`, tab or
  CR. Example in the DataTable section on `/design-system`, usage doc in `docs/ui-data-display.md`. No dependency, route
  or permission; existing lists only get an export when an app adds the button itself.
- `pnpm ratchet` strictly tests that an acceptance criterion that is new or changed compared with the merge base with
  `origin/main` names a test file after `Toets:` (spec `ac-toets`, `scripts/kit/ac-toets.mjs`). Unchanged ACs, withdrawn
  ACs and renamed specs do not count; only different whitespace or a marker `(vervallen)`, `(nieuw)` or `(voorbeeld)` is
  not a change.
- `pnpm meting` counts refusals and subagent runs per role: `weigeringenPerRol` and `subagentsPerRol` (runs, tool calls,
  without a count) per session and per branch, two new rows in `--pr-tabel` and fields under `prTabel` in `--json`. For
  a finished `Agent` run the metrics hook stores only `tc`, the number of tool calls from `totalToolUseCount`; never
  tokens or text (spec `agents-leveren`, `rails/hooks/lib/meting.mjs`, `scripts/kit/meting.mjs`).
- `node scripts/kit/reviewpakket.mjs [--basis <ref>] [--sinds <sha>] [--spec <pad>]` writes a review package (spec, log,
  stat and diff against the merge base, or with `--sinds` only the fix commits) to `.reviewpakket/` and puts the path on
  stdout. Generated files appear only in Stat. The main session runs it before every review (spec `agents-leveren`,
  `docs/operations/agent-doorloop.md`).
- Shadow mode with a time limit (ADR 0106, spec `schaduwmodus`, R-PRIN-13): a new check may only log for at most 14
  days and is then listed in `.kit/schaduw.json`. `pnpm ratchet` has two strict modules, `schaduw-register` (schema,
  `ALTIJD_HARD`, no extension compared with the merge base) and `schaduw-termijn` (red after the end date according to
  the commit date of HEAD, or with a runner that skips), plus the messages `schaduw-termijn` and `schaduw`
  (`scripts/kit/schaduw.mjs`, map `schaduw` in `scripts/kit/ratchet.mjs`). The green line of `pnpm ratchet` also names
  the strict modules. `pnpm meting --schaduw` counts the metrics lines `Schaduw` per check
  (`scripts/kit/meting-schaduw.mjs`). `pnpm template:release` refuses a filled registry. In an app the checks do
  nothing.
- `scripts/cloud-omgeving.sh` (spec `cloud-zelfinstallatie`): the text for the field "Setup script" of a cloud
  environment. It starts in the folder above the clone, runs `scripts/cloud-setup.sh` of every repo below it (`→ <pad>`
  per script) and ends with the exit code of the first script that fails; without a match
  `✗ scripts/cloud-setup.sh niet gevonden onder
  <map>`. One environment this way serves every repo made from the template.
- Error reference (spec `foutreferentie`): on a server error (≥ 500), `RouteError`, `AsyncView` and `Form` show below
  the error sentence "Referentie: <id>" with the button "Referentie kopiëren"; the id is the `requestId` from the error
  body. For this, `ApiError` has `requestId` (only a safe short id, `safeRequestId`, otherwise `null`),
  `supportReference()` is the decision rule and `ErrorReference` is in `src/web/ui/index.ts` for your own error views.
  See `docs/ui-error-reference.md`.
- File storage part B (spec `docs/template/specs/bestandsopslag.md`, AC-7 to AC-23): migration
  `db/migrations/20261127120000_files.sql` with `public.files`, the queue `app.file_deletions` and the trigger
  `files_enqueue_deletion`; permissions `files:read` and `files:write`; error codes `FILE_TYPE_NOT_ALLOWED`,
  `FILE_TOO_LARGE`, `FILE_UPLOAD_INCOMPLETE` and `FILE_LIMIT_REACHED`; five routes under `/api/files`
  (`src/api/routes/files.ts`) and the screen `/bestanden` with menu item "Bestanden"; `Input` has a variant for
  `type="file"`. Without a storage adapter the routes return `STORAGE_UNAVAILABLE`; locally and in tests the API uses
  the local adapter. Cleanup of objects follows in part C.
- File storage part C (spec `docs/template/specs/bestandsopslag.md`, AC-24 to AC-29 and AC-32): the job
  `files.delete-blobs` (number 100, `src/api/jobs/files.ts`) deletes the objects from the queue `app.file_deletions`
  through the functions of class `job` `app.claim_file_deletions` and `app.finish_file_deletion`
  (`db/migrations/20261202120000_file_deletion_jobs.sql`). A key first waits `uploadUrlTtlSeconds`, so that a still
  valid upload URL leaves no object without a row. Expired uploads are cleaned up by `core.purge` through
  `app.purge_expired`. `ServerConfig.jobs` may be a function that gets `{ files }`.
- Kit component `Wizard` (step form) with `wizardStep`: progress, validation per step through the existing `Form`, going
  back (Vorige) without losing data and one submit action on the last step; a second submit during "Bezig…" does not
  call `onSubmit` again. Example on `/design-system?vak=patronen`, usage in `docs/ui-stappenformulier.md` (spec
  `stappenformulier`). An app does not need to do anything; import `Wizard` from `src/web/ui/index.ts` when you need
  multi-step input.
- `pnpm ratchet` (check-docs rule 22) tests, in every spec that is not `vervallen`, the tables with the columns `Code`
  and `HTTP`: every error code has the status that `statusFor` (`src/core/api/errors.ts`) gives, so 409 for an app code.
  A new core code in a template spec is exempt (`scripts/kit/foutcode-status.mjs`, lesson #1037). The spec template
  names the table shape (`docs/specs/_template.md`).
- The main session may close a lesson as resolved (`gh issue close --repo <repo> <nr> --reason completed`, also `-r`)
  after a comment `opgelost: <verwijzing>` (`#<pr>`, commit SHA or `ADR <nnnn>`); the job `leerpunt` counts that closing
  as evidence if every PR it names is merged into the default branch (spec `leerlus-bewijs` AC-16..AC-20, ADR 0109,
  `rails/hooks/lib/rolhek.mjs`, `scripts/kit/leerpunt-check.mjs`).
- Offline notice and print styles in the AppShell (spec `offline-en-print`, `docs/offline-en-print.md`): if the network
  drops, the shell shows "Je bent offline. …" (`role="status"`) below the top bar, and on recovery "Weer online." for 5
  s; new public component `OfflineNotice` for screens without an AppShell. When printing, the skip link, sidebar, top
  bar, notice and toasts disappear, the content gets the full width and the app prints in the light theme. An app does
  not need to do anything; do not place `OfflineNotice` inside the AppShell yourself, because it is already there.
- Delete an account (spec `privacy`, part C; R-PRIV-02): `DELETE /api/accounts/:id` (`src/api/routes/accounts.ts`)
  through `ctx.privacy.deleteAccount(id)`, which runs the database function `app.delete_account`
  (`db/migrations/20261201130000_delete_account.sql`) and then the erasers of the app (`createApp({ privacy })`,
  `defineEraser` in `src/core/api/privacy/index.ts`) in the same transaction. Only an admin with MFA, not your own
  account, not the last countable administrator; audit entry `core.account.delete`. `app_definer` gets delete on
  `better_auth."user"` and `verification` and select on `verification."value"` (R-DB-14). In `/admin/accounts` there is
  the row action "Verwijderen" (last, not for your own account); `Notice` got an optional `focusRef` to put the focus on
  the status line after the action.
- Export of your own data (spec `privacy`, part B; R-PRIV-04): `GET /api/me/export` (`src/api/routes/me.ts`) with the
  database function `app.export_me()` (`db/migrations/20261201120000_export_me.sql`) and the exporters of the app
  through `createApp({ privacy })` (`src/core/api/privacy/index.ts`, `defineExporter`). The template registers the
  exporter `bestanden` (`src/api/privacy.ts`). On `/account` there is the card "Mijn gegevens" with the new kit
  component `DownloadJsonButton`; the download helper now lives in `src/core/web/ui/download.ts`, shared with
  `ExportCsvButton`.
- Three lint rules make R-WEB-01 enforceable: `rails/route-guard` (every screen route sets `beforeLoad: guard('…')` from
  `#web/lib/session.ts`), `rails/router` (only file routes, `defaultErrorComponent` mandatory) and `rails/web-globaal`
  (no `matchMedia`, `userAgent`, `isMobile` or store library); the strict ratchet check `pgtap-vorm` tests the shape of
  pgTAP tests from R-TEST-05 (spec `proza-checks`).
- Relative time (spec `relatieve-tijd`): `format.relative(iso, now)` in `src/core/web/lib/format.ts` ("3 minuten
  geleden", "gisteren", "over 2 weken", through `Intl.RelativeTimeFormat`, fixed thresholds, truncating toward zero) and
  the kit component `RelativeTime` (`<time>` with the full date as a tooltip and for screen readers, static at render),
  with an example on `/design-system?vak=gegevens` and usage doc `docs/ui-relative-time.md`. No dependency; existing
  screens keep using `format.dateTime` until an app converts them itself.
- Two shells on a shared frame (spec `docs/template/specs/schillen.md`, part A): `SidebarShell` (the existing shell;
  `AppShell` remains as a name for it) and `TopbarShell` (navigation in the top bar, the rest in "Meer"), both on
  `ShellFrame` with skip link, one `main`, focus to the `h1`, offline notice and print style. Shell tokens
  `--shell-sidebar-width`, `--shell-topbar-height`, `--shell-content-max`, `--shell-content-padding`, `--shell-nav-gap`
  and `--shell-border-width`; the contract test `shellContract` in `src/core/web/ui/testing.tsx`; `NavLink` is also
  active for an `href` with search parameters; examples on `/design-system` (panel "Schillen",
  `?schil=topbalk&items=9`).
- After signing in, or on a switch to another shell, the focus is on the `h1` of the first screen.
- Avatar, Image and StatTile in the UI kit (spec `ui-weergave-basis`): a photo or initials in three sizes, a standalone
  image with a fixed aspect ratio and an error fallback, and a KPI tile with trend, explanation and link; examples on
  `/design-system?vak=gegevens`, usage in `docs/ui-weergave-basis.md`. `initials()` now lives in
  `src/core/web/ui/avatar.tsx`; `topbar.tsx` re-exports it. An app does not need to do anything; import the components
  from `src/web/ui/index.ts` when you need them.
- `pnpm ratchet` reports as "let op", never red, when a PR adds a test line with an AC id of a spec that is still
  `goedgekeurd`, or of an AC that still carries `(nog niet gebouwd)` in a built spec: the build PR then probably
  forgot `status: gebouwd` or to remove the marker (spec `gebouwd-zonder-nummer` AC-15,
  `scripts/kit/vergeten-gebouwd.mjs`).

### Changed

- A major of Node, pnpm or TypeScript no longer needs an ADR, but the major checklist from
  `.github/pull_request_template.md` (R-PROV-04, ADR 0111), also when code or configuration changes along with it.
  Policy: the highest version within the trusted major. `AGENTS.md` and ADR 0039 (via 0111) no longer name fixed
  versions; those are only in `mise.toml` and `package.json`.
- Renovate now groups non-majors into three PRs per week instead of one (`renovate.json`): `runtime` (dependencies),
  `dev-tools` (devDependencies, `engines`, `packageManager` and the tools in `mise.toml`) and `ci-images` (GitHub
  Actions,
  Dockerfile, `compose.yaml`). This way a red dev tool no longer holds back the runtime updates. The Node from
  `mise.toml`
  and the Node image come together in a fourth group `node`, because they must be equal. lefthook 2.2.2 is
  skipped, because it lacks the provenance of 2.2.1 (`trustPolicy`); `test/scripts/renovate-config.test.ts` guards
  this.
- Node 26.13.0 (LTS) in `mise.toml`, the Dockerfile and `compose.yaml`. The image of 26.13.1 was not yet 7 days old.
- pnpm 12 (12.21.0) instead of 11.28.2: `packageManager` in `package.json`, the Dockerfile and `pnpm-lock.yaml`, which
  now also holds a document with its own pnpm version (`packageManagerDependencies`). `mise.toml` still reads the
  version
  from `packageManager`. `scripts/kit/worktree-install.mjs` also puts `XDG_RUNTIME_DIR` under its own temporary
  folder, because pnpm 12 otherwise hard-codes its store lock in `/tmp`, and the Claude Code sandbox may not
  write there (pnpm#16390).
- Pulling in `main` on a PR branch goes with `git merge --no-commit origin/main` and then `git commit -F <bestand>`: a
  bare merge creates the commit inside the sandbox, where signing fails in the cloud. If `main` changes anything under
  `.claude/skills`, `.claude/agents`, `.claude/hooks` or the settings, the agent does not merge but reports it (skill
  `opleveren` step 1, `docs/operations/recepten.md`, lesson #789).
- With low memory (`scripts/kit/geheugen.mjs`), Vitest runs with at most two workers instead of four
  (`vitestWorkers`, `vitest.config.ts`), just as Playwright already runs with one worker there. That halves the memory
  pressure that made web tests in `gate:fast` hit their limit of 5 s (lesson #866; the effect was not measured
  separately). With enough memory nothing changes.
- Node 26.13.1 (LTS) in `mise.toml`, the Dockerfile and `compose.yaml`. This replaces Renovate PR #1041, in which the
  Node image did not come along because it was not yet 7 days old at the time.
- Renovate now also updates the pnpm version in the `Dockerfile` (`npm install --global pnpm@x`), via a custom manager
  in
  `renovate.json`. A non-major goes into the group `dev-tools`, together with `packageManager` in `package.json`; a
  major
  of pnpm goes into its own group `pnpm`. Before, Renovate did not see that line and every pnpm update turned red on
  `test/scripts/dockerfile.test.ts` (PR #1043). `test/scripts/renovate-config.test.ts` guards this.
- The security suite tests that the search term finds the fixture (spec `suite-volgt-contract`, AC-18,
  `test/security/controles.ts`). A list with `q` and a `sample.create` without a non-empty text value is now a problem
  instead of a silently skipped search variant. A must find its own row from `sample.create` with the search term.
- The comment of the lesson check names, for an unknown choice value (Soort, Voorstel voor de plek), the allowed options
  and where an explanation belongs (lesson #759, spec `leerlus-bewijs`, `commentOnvolledig` in
  `scripts/kit/leerpunt.mjs`); the test itself stays just as strict.
- Role gate, follow-up to the review of the cloud network form (spec `cloud-netwerkvorm`, AC-14 to AC-17): the main rule
  for `gh api` decodes every percent escape and also refuses `…/branches/main/rename`; the MCP file write tools
  (`push_files`, `create_or_update_file`, `delete_file`) fall under the lefthook rule under every server name;
  `git push`
  to `main` gives one message; a corpus test (`test/rails/docs-codeblok-rolhek.test.ts`) tests the code blocks in
  `docs/**` and `.claude/skills/**` against the role gate, with `<!-- terminal: eigenaar -->` above a block for the
  owner.
- `.github/pull_request_template.md` opens with `## In gewone taal`: three to six sentences without jargon about what
  was done, why and what it delivers (spec `gebouwd-zonder-nummer`, AC-14). The skill `opleveren` also asks for that
  introduction in the delivery message.
- Skill `opleveren`, cleanup step 6: in a cloud session (`CLAUDE_CODE_REMOTE=true`) no more `gh api -X DELETE` on the
  remote branch, because the GitHub proxy refuses it with 403. The repo setting `delete_branch_on_merge` cleans up the
  branch; `git ls-remote --heads origin <branch>` checks it, and a leftover branch is listed in the final message. An
  app
  that works in the cloud therefore turns that setting on (spec cloud-netwerkvorm OV-13, `docs/operations/recepten.md`,
  `docs/ENVIRONMENT.md`).
- Inviting via the mail outbox (spec `mail-outbox`, part B; ADR 0050 point 4): `POST /api/accounts/invite` and
  `POST /api/accounts/:id/reinvite` only put a row in `app.mail_outbox` in the admin's transaction
  (`app.enqueue_mail`); the new core job `core.mail` (number 3, every 5 s) creates the link only when sending and sends
  with `sendCoreMail` (`src/core/api/auth/core-mail.ts`), at-least-once with a lease, 5 attempts with backoff and a
  final
  error code. An SMTP error no longer leaks into the Better Auth log (`src/core/api/auth/mail-outcome.ts`). `inviteUser`
  and `reinviteUser` no longer send mail themselves; `reinviteUser` clears the old links before the commit. Runbook:
  `docs/operations/mail-outbox.md`.
- `.env.example` now has `JOBS_DATABASE_URL` (role `app_jobs`, spec `achtergrondtaken`), and
  `node scripts/kit/nieuwe-app.mjs poorten --env` and `scripts/doctor.sh` also carry the PG port into that URL. A new
  local checkout therefore starts without manual work.
- The reviewer reads PR and CI data with `gh api` (GET) on a fixed list of endpoints of its own repository, the endpoint
  in quotes, with only `--paginate` and `--jq <filter>`, also in the cloud (spec rolhek-lezen/AC-21,
  `rails/hooks/lib/rolhek.mjs`, `docs/operations/recepten.md`).
- The role gate's hint for a delete push names the endpoint in quotes:
  `gh api -X DELETE "repos/{owner}/{repo}/git/refs/heads/<branch>"` (spec cloud-netwerkvorm/AC-3).
- The reviewer SubagentStop (`rails/hooks/lib/werkstraat.mjs`), for a diff in `db/`, `test/security/` or `e2e/`,
  demands per check a line `Runnerbewijs: <check> groen op <sha van HEAD>`, or "goedgekeurd onder voorbehoud van
  runnerchecks" with the checks in a code block (spec ci-bewijs, lesson #683).
- `pnpm pr:log <nr>` puts error markers of failing tests (vitest, Playwright, TAP) at the front of the excerpt, at most
  20 (spec ci-bewijs, lesson #961).
- The CI job `secrets` outside a PR only scans the history of HEAD, no longer all fetched refs: a leftover
  branch no longer turns `main` red (spec ci-bewijs/AC-4, lesson #758).
- `pnpm pr:verify` points to `pnpm pr:log <nr>` on red CI (spec ci-bewijs/AC-7).
- The account list shows the status of the invitation mail (spec mail-outbox, part C): `accountItem`
  (`src/shared/contracts/accounts.ts`) gets `uitnodiging` (`wachtrij`, `verstuurd`, `mislukt` or `null`), the status
  column shows "Uitgenodigd · mail in de wachtrij" or "Uitgenodigd · mail mislukt", and the message after inviting
  (again)
  is "Uitnodiging voor {email} staat klaar om te versturen." (`copy.inviteDialog.sent`).
- `pnpm check:snapshot`: the second build in order of arrival (`scripts/runner.sh gen-volgorde`) now only starts
  `gen-snapshot`, no longer also `gen-schema`; the check then only compares the SQL dump. The first build checks
  `db/schema.snapshot.sql` and `src/api/db/schema.ts` as before (lesson #812).
- On a red gate, `gate:fast` also puts the line `✗ gate:fast rood: …` and the block `Falende tests:` at the top of the
  output, before the full output of the red gates; the end stays the same (lesson #1000, `scripts/kit/gate-fast.mjs`). A
  pre-push whose output is cut off, as in a cloud session, thus still shows which gates and tests are red.
- Spec headings (decision B2, spec `spec-koppen`): a new or changed spec (new or changed AC item, or a different
  set of `## ` headings) has every heading of its template with content; a heading that does not apply stays with
  "n.v.t. — reden". Otherwise `pnpm ratchet` is strictly red (`docs:<spec>:kop-ontbreekt:<kop>`,
  `docs:<spec>:kop-leeg:<kop>`). `docs/specs/_template.md`, `docs/specs/_mini.md`, the `new:resource` skeleton and the
  skill `spec` now say the same.
- Test path (spec `ac-toets`, AC-7 and AC-8): an AC that is built or changed in the PR has an existing
  `Toets:` path without `(nieuw)` that names the id; otherwise strictly red
  (`docs:ac-toets:<spec>:<AC-n>:nieuw|bestaat-niet|noemt-niet:<pad>`).
- R-WORK-07: "spec <x>" refers to `namespace: <x>`; R-WORK-18 names `docs/specs/_mini.md`; the architect distinguishes,
  for the ADR status `vervallen`, between app and template.
- The password fields on invitation and reset (`src/web/features/invitation/invitation-page.tsx`) and on changing the
  password (`src/web/features/account/password-section.tsx`) use `PasswordInput` with the button "Wachtwoord tonen",
  just like signing in. New test `src/web/lib/nav-guard.test.tsx`: per role, every visible menu item from `navItems`
  leads to an existing route that the guards let through. `docs/ui-kit-basics.md` says when to use `busy` and when
  `disabled`; outdated sentences in the UI docs about DataTable, Gallery, Wizard and files are corrected (review
  2026-12-01, WP15).
- `runServer` passes the file service from `files` to `createServices(auth, { files })`; `buildApp({ files })` no longer
  replaces `services.files` and only passes limits and the dev route (`src/core/api/server/compose.ts`,
  `src/api/services.ts`, `src/api/app.ts`, spec `create-server`, AC-12, AC-13).
- The route kit refuses three route pitfalls early (spec `route-valkuilen`): `createApp` throws at startup on a
  duplicate route (same method and normalised path) or a route whose first segment is `health`, `ready`, `auth`,
  `dev`, a parameter or `*` (`src/core/api/http/create-app.ts`); `defineContract` throws on load on a GET or
  DELETE field that cannot go in a query string (`src/core/shared/contract.ts`); a GET handler no longer gets
  `ctx.audit`, in the type and at run time (`HandlerContext` in `src/core/api/route/context.ts`).
- Every refusal by the role gate for a bare glob or a kit script name as a path (vitest, eslint, prettier or tsc) now
  names the route; the rules themselves stay the same. The reviewer may use
  `node <werkmaproot>/scripts/kit/feiten.mjs …`
  next to the relative form. The tester stop now only blocks on tsc and eslint errors in files under `testpaden`; errors
  outside it reports non-blocking as "buiten je rol" (spec `rolhek-weigerroute`, `rails/hooks/lib/rolhek.mjs`,
  `rails/hooks/lib/werkstraat.mjs`).
- The review fix loop is bounded (ADR 0105): every review finding is `blokkerend` or `klein`; small findings go as a
  list in the PR and not into the loop; after a fix the reviewer only tests the fix diff; then a fresh developer gets
  the open findings, and what is still open after that, the owner decides in one question. See `CLAUDE.md` ("Stop and
  ask"), `docs/framework.md` (R-WORK-11, R-WORK-20), `.claude/agents/reviewer.md`, `.claude/agents/developer.md`,
  `.claude/skills/opleveren/SKILL.md` and `docs/operations/review-checklists.md`.
- Process evidence is not an acceptance criterion (ADR 0100): a CI or CodeQL result, docs in the build PR, an order of
  build steps or output in a thread belongs in the test plan or the PR description. Eight ACs of built specs are
  therefore withdrawn; the six that were in `.kit/baseline.json` are removed from it (lesson #828).
- The spec template asks for the test file per acceptance criterion (#834, lesson #793): every criterion ends with
  `Toets:` and the file that names `<namespace>/AC-n`, with `(nieuw)` as long as it does not exist
  (`docs/specs/_template.md`, `docs/specs/_mini.md`, `scripts/kit/templates/spec.md.tmpl`, skill `spec` steps 2 and 6).
  Evidence that is only a CI result goes to the test plan. Existing specs do not have to follow. This rule was at first
  wrongly in the released section 0.2.0.
- One install path for pnpm (spec `pnpm-sandbox-installatie`): `scripts/kit/pnpm-installeer.mjs` is the only place that
  starts `pnpm install`; `worktree-install.mjs` (mode `werkmap`), `cloud-setup.sh` and `bootstrap.sh` (mode `setup`)
  call
  it. The module sets `XDG_RUNTIME_DIR` itself (ADR 0110) and reports a failed install as a network error only when
  there is a network code in the output; a lock error is no longer called "waarschijnlijk geen netwerk". `inKooi` has an
  option `streng` (CLI `--streng`): `/tmp`, `/run`, the home folder and `XDG_RUNTIME_DIR` are then read-only and
  `TMPDIR`
  is `<werkmap>/tmp`. A new pnpm that writes outside the worktree thus turns `gate:fast` red.
- The light route follows ADR 0090: outside risk work no separate tester, not even for a light fix with a behaviour
  change; the developer then first writes the failing test themselves (R-WORK-03, ADR 0058 and 0090 point 3,
  `AGENTS.md`, `tester.md`, `developer.md`). R-TEST-02 follows the role gate: the tester adjusts assertions of a wrong
  test after the owner's approval; deleting, skipping or removing cases is done by the main session. R-WORK-11, the
  skill `opleveren` and `reviewer.md` name the review package (`node scripts/kit/reviewpakket.mjs [--sinds <sha>]`); an
  approval subject to runner checks means that the owner merges, and after pulling in `main` or a roadmap tick a
  fix diff review follows (`docs/operations/agent-doorloop.md`). R-TEST-04 names the tester as owner of the security
  suite declaration and samples.
- Only the agent `reviewer` counts as independent review; an ad-hoc subagent is research, not review (R-ROLE-05,
  `CLAUDE.md`). `CLAUDE.md` and the recipe card (`docs/operations/recepten.md`, row "Nieuwe branch") name the only
  exception to one command per call (`git fetch origin main && git switch --no-track -c <naam> origin/main`), the
  exact glob rule of the role gate and that only the main session and the developer run their own `node` script in
  `$TMPDIR`. `reviewer.md` says that `feiten.mjs` is only allowed with the relative path; `docs/ENVIRONMENT.md` that a
  hook reads `.claude/gates.json` from the anchor, not from the branch.
- Developer, tester and docs have `disallowedTools: Agent, mcp__*`: only the main session starts subagents. The reviewer
  reports after at most 25 tool calls and the architect writes the spec or ADR file after at most 15, both first as a
  skeleton. `test/hooks/agent-budget.test.ts` tests this (takeover plan wave 1c, spec `agents-leveren`).
- `.claude/agents/developer.md` has a skill router (`## Welke skill je laadt`): per build step the skill that the
  developer loads (migratie, nieuw-route, nieuw-scherm, nieuw-component, nieuwe-koppeling, ontwerp-overnemen). Point 5
  is no longer a copy of AGENTS.md. `test/hooks/developer-skillrouter.test.ts` turns red if a new skill gets no row
  (takeover plan wave 1b, spec `agents-leveren`).
- `gebouwd` follows from the AC coverage on `main`: an AC is built when a test file names its full id, a
  `goedgekeurde` spec is built when every living own AC is, otherwise `deels <n>/<m>`
  (`node scripts/kit/feiten.mjs specs`;
  spec `gebouwd-zonder-nummer`, ADR 0104, `rails/hooks/lib/ac-dekking.mjs`). Nobody writes `status: gebouwd` or the
  marker `(nog niet gebouwd)` any more: the role gate refuses a new built line for every role, and `pnpm ratchet`
  refuses
  a new built line, a new marker and a built AC that loses its test. An existing `status: gebouwd` (also
  `gebouwd # #<n>`) and an existing marker stay valid: they read as `goedgekeurd` and turn nothing red after the update;
  changing them to `goedgekeurd` is allowed. The "let op" notice of `scripts/kit/vergeten-gebouwd.mjs` (withdrawn) is
  gone.
- A lesson with rung Skill, Padregel or `AGENTS.md` closes with a behaviour baseline (ADR 0107, spec `gedragsbaseline`):
  `bewijs baseline: zonder <a>/3, met 3/3 (<model>)` with a block `### Scenario #<nr>`, or
  `bewijs geen baseline: <reden>`.
  The job `leerpunt-bewijs` (`scripts/kit/leerpunt.mjs`) tests the form and refuses a test path or
  `geen test:` for those rungs. Recipe: `docs/operations/gedragsbaseline.md`.
- A cloud session can commit, push, open a PR and read CI evidence (spec `cloud-pr-route`): `git commit *`,
  `git push origin HEAD`, `gh api *` and `pnpm pr:verify *` run outside the Bash sandbox (`.claude/settings.json`,
  ADR 0061 revised); in the cloud the main session opens a PR with `mcp__github__create_pull_request` (ADR 0078
  revised).
  The route and the error messages are in `docs/ENVIRONMENT.md`, "Cloud: commit, push, PR en bewijs".
- `scripts/cloud-setup.sh` puts Node and pnpm on `PATH` via three routes (spec `cloud-zelfinstallatie`): links in
  `~/.local/bin` to `mise which`, a line in `CLAUDE_ENV_FILE` and the same line in `~/.bashrc`. A route that cannot be
  written gives a `!` line; the script therefore no longer stops on a read-only `~/.bashrc`, and carries on when
  `apt-get` fails for `bubblewrap` and `socat`. Hooks and git hooks in the cloud therefore run on the pinned Node
  instead
  of Node 22. `docs/ENVIRONMENT.md` describes the setup, the routes and the messages.
- An admin's reset link ("Link sturen") goes via the mail outbox (spec mail-outbox, part D): the route clears the old
  reset tokens and puts a `core.password_reset` row in the outbox; the worker (`sendCoreMail`) creates the link and
  sends
  the mail, only for an active account. The message now reads "Resetlink voor {e-mail} staat klaar om te versturen."
- Note for an app: `AppServices.invitations.sendResetLink` no longer has a `lifecycle` parameter (was
  `(userId, lifecycle?)`, now `(userId)`); your own stub or call with `afterCommit` must follow.
- `pnpm new:resource` (spec `resource-generator`):
  - The generated contract validates `:id` with `z.uuid().pipe(<Naam>Id)`. An invalid id now gives `VALIDATION`
    instead of a 500 from Postgres.
  - The menu item and the texts always land in `navItems` and `copy`, even if `nav.ts` or `ui.ts` still has a list
    after them.
  - The list page uses `DataTable` with `loadMore` inside `AsyncView` with `refresh`, so that a failed "Meer laden"
    leaves the loaded rows in place.
  - The spec and the route refer to `src/api/routes/files.ts` for deleting your own row (and, by analogy, editing).
- `ToastProvider` renders the messages itself, once for the whole app; they survive a shell switch and now also appear
  on `/login` and `/uitnodiging` (spec `docs/template/specs/schillen.md`). `Toaster` is no longer an export of
  `src/core/web/ui/toast.tsx` and `src/web/ui/index.ts`.
- The generic security suite derives its actor kinds from `roles.names` of the role registry, with for each admin role a
  kind with and without MFA; the MFA requirement is set by hand in `MFA_ROLLEN` in `test/security/fixtures.ts` (spec
  `suite-volgt-contract`, design 7, lesson #719).
- The descriptions of `.claude/agents/architect.md` and `docs.md` are in quotes: the unquoted `: ` was refused by strict
  YAML. `test/hooks/agents.test.ts` tests the front matter of all agents and skills (takeover plan wave 1a).
- Architect step 6 refers to the closing check of the skill `spec` (step 6), which now also brings the checks on path
  parameters, prior steps and `Toets:` per AC; the docs agent refers to `schrijfrecht.docs` in `.claude/gates.json`.
- `.claude/agents/tester.md` step 4 says what the SubagentStop hook runs: typecheck, lint and Vitest over changed
  unit tests; not whether a test fails, and no integration, pgTAP or e2e tests.
- The gates that compare with `origin/main` (`pnpm ratchet`, `check:roadmap`, `check:migrations`) determine their base
  with one function, `scripts/kit/basis.mjs`: the merge base, or on main with a clean worktree the first parent of HEAD.
  Without a base they are red locally and in CI with the hint `git fetch origin main`; the "let op" lines without a
  merge
  base are dropped. `check-docs` reads the index with `git ls-files -z` and reports a file deleted with `rm` readably
  (`docs:index-zonder-bestand:<pad>`) instead of with a stack trace (spec gate-basis).
- The limited scheduling of `gate:fast`, Vitest and Playwright (lint and tests one after the other, fewer workers) now
  also switches on at a high CPU load: a 1-minute loadavg of at least the number of cores. With tight memory and such a
  load, Vitest runs with one worker (`scripts/kit/geheugen.mjs`, lesson #1000). No check is dropped and no timeout
  becomes looser. It reduces timeouts when a second session loads the machine, but guarantees nothing: the measurement
  happens once at the start and lags behind, so load that arises later does not change the scheduling.
- `pnpm ratchet` and `node scripts/kit/feiten.mjs specs` report untracked specs, ADRs and test files that would count
  for the AC coverage (`ongetracktMelding` in `scripts/kit/ac-dekking.mjs`, ratchet message `ongetrackt`, lesson
  #966). The outcome does not change; a report never turns red.
- The path rule `.claude/rules/web.md` also applies to `test/ui/**` and says that a template test does not demand app
  content that an app may replace (copy, navigation, example themes) (lesson #983).
- The security suite searches separately for `%` and `_` in owner lists with `q`. Both search terms must return exactly
  the second row. See security/AC-16 in `docs/template/specs/security-suite.md`.
- `node scripts/kit/feiten.mjs gates` names, after the gates, for each required check whether it runs locally or only
  in CI, with the evidence via `pnpm pr:verify <nr>` on the head SHA; `pnpm build` and the cage trial run only in CI
  (spec vereiste-checks, `scripts/kit/gates.mjs`). `docs/dod.md` says the same.
- `pnpm ratchet` now also tests `pnpm <script>` in `docs/framework.md`, `docs/dod.md`, `docs/gouden-pad.md` and
  `docs/operations/`; R-CI-01 names runner `ubuntu-26.04`.
- On a red e2e test, `pnpm ui:check` keeps a Playwright trace and a screenshot in `.runner-output/test-results/`
  (`playwright.config.ts`, only in the runner); CI uploads them with the existing artefact `runner-output-<n>`. An
  unstable test can thus be explained after one red run (explanation in `docs/operations/recepten.md`, "Waarom deze
  vormen").
- Two fixed terms for the path table (framework R-REPO-03): a **gate path** (write `gate` or higher: the role gate
  reports or refuses the write) and an **owner path** (the owner merges, `pnpm pr:merge` refuses). "Beschermd pad"
  (protected path) is no longer a term in the rulebook, AGENTS.md, the skills, the golden path and the agent
  walkthrough.
- `pnpm pr:merge` refuses a PR that touches the status line of a spec (`docs/specs/**`, `docs/template/specs/**`), also
  in an app: the spec status stays an owner decision (spec agent-samenvoegen/AC-12).
- `node scripts/kit/feiten.mjs pad <pad>` also says who merges: `merge eigenaar` or `merge hoofdsessie`
  (agent-samenvoegen/AC-13).

### Fixed

- The hint after editing a migration (PostToolUse, `rails/hooks/lib/werkstraat.mjs`) names, next to `pnpm db:generate`,
  also the route without docker: `pnpm db:generate --van-pr <nr>` (`docs/operations/agent-doorloop.md`, "Migratie in de
  cloud"; lessons #1079 and #1047).
- Lesson bundle for the workflow. The pre-push starts `gate:fast` via `mise exec --` (`lefthook.yml`), so that a
  Node or pnpm pin bump also gets through the pre-push in a cloud session (#1087). The suite `db` of `scripts/runner.sh`
  runs all services through and fails at the end with an overview, so that one CI round shows all pgTAP and integration
  errors (#1080). On a difference in CI, `check:snapshot` prints the generated files between sha256 markers, and
  `pnpm db:generate --van-pr <nr>` puts them back without docker (`scripts/kit/snapshot-van-ci.mjs`, #1079, #1047).
  `feiten.mjs specs` names the roadmap id for an open spec, so that the approval for `docs/roadmap.md` is asked for in
  advance (#1076). `pnpm template:status` puts notes with "eerst in een eigen PR" apart under "Vóór de merge (eigen PR)"
  (#808). The spec skill, tester and reviewer test ACs that apply together against each other (#1081); `opleveren`
  reports a lesson only by its number and ends with the session line (#560).
- `check:migrations` and the second build of `check:snapshot` now treat a repeated CI run of an older push on main
  as main (lesson #809, spec `template-update` AC-8 widened): `vergelijkingspunt` in `scripts/kit/check-migrations.mjs`
  checks whether HEAD is already in the base (also a branch without its own commits that lags behind), not whether HEAD
  equals the base. An older added migration is therefore no longer skipped on a rerun; for branches with their own
  commits nothing changes (`test/rails/migratie-volgorde-main-rerun.test.ts`).
- If the role gate refuses `pnpm pr:merge`, `pr:resolve` or `pr:log` only because the anchor lags behind origin/main
  (main got a merge after the session start that changes scripts or rails), the refusal says so and names the way out: a
  new session, `/clear` or `/compact`. The check itself is unchanged (lesson #888, `docs/ENVIRONMENT.md`).
- `leerpunt-bewijs` no longer accepts a type test as red evidence when `tsc` did not start on the base, gave no
  `error TS` diagnostic or only a configuration error (TS5058, TS5083, TS18003); that now counts as a load error (lesson
  #814). The load error message adds that an evidence test only imports what is already on the base and that a new
  helper belongs in the test file itself (lesson #892). `scripts/kit/leerpunt.mjs`, spec `leerlus-bewijs` (edge cases).
- `leerpunt-bewijs` is red for a line in `## Leerpunt` for an issue that the PR does not close (no closing keyword or
  link), with the way out `Closes #<nr>`. Without that error the job stayed green without a trial and the issue did not
  close at the merge (lesson #717, `scripts/kit/leerpunt.mjs`, edge case in spec `leerlus-bewijs`).
- `pnpm meting *` is in `sandbox.excludedCommands` of `.claude/settings.json`, so that `pnpm meting --trend` in a
  cloud session can fetch the PR list and the CI runs via `gh` instead of always reporting "trend onbekend". As with
  every
  network form, the role gate refuses `pnpm meting` in a pipe or chain (lesson #899, `docs/ENVIRONMENT.md`).
- The role gate counts a migration as committed when it is on the tip of origin/main or the anchor, regardless of HEAD.
  With `git checkout --orphan` or `git reset --soft`, a developer could otherwise still change a committed migration. If
  origin/main and the anchor are both unreadable, every existing migration counts as committed (lesson #927,
  `rails/hooks/lib/rolhek-context.mjs`).
- On a failed build in order of arrival, `check:snapshot` no longer gives the advice of a new migration at the end,
  because dbmate does not reach it. It names the first error in the runner output as the starting point: your own
  migration that is not yet on `main` gets a newer timestamp, an update from a template release stays unmerged until a
  release fixes it. For two complete, different schemas the advice of a new
  migration stays. `scripts/check-snapshot.sh`, error table in `docs/nieuwe-app.md` (lesson #810).
- The role gate only treats a test file as an existing test when it is on the tip of origin/main or the anchor,
  regardless of HEAD. A developer may therefore edit and delete their own new test file, even when it is already
  committed on the branch. If origin/main and the anchor are both unreadable, every test file counts as existing. The
  same applies to new fixtures and setup: only what is on main is locked (lesson #887,
  `rails/hooks/lib/rolhek-context.mjs`).
- The hooks read origin/main with the full name `refs/remotes/origin/main`: the trusted base without an anchor, the
  message for an outdated anchor, the changed files of the Stop hook and the lag message. A local branch named
  `origin/main` can thus no longer shadow the trusted ref (lesson #932, `rails/hooks/lib/authority-context.mjs`).
- The race tests of AC-10a from spec `rollenregister` (`test/auth/roles-races.int.test.ts`) depended on timing.
  `app.assign_role` and `app.set_account_blocked` check the actor before the lock of the last-admin rule. If one side
  committed before the other reached that check, the loser got `FORBIDDEN` instead of `LAST_ADMIN`.
  The tests now hold that lock until both calls wait on it, so that the rule itself decides. The asserts are
  unchanged and so is the database code.
- An evidence test with `expectAbsent` or `expectNegativeTable` counts as red in `leerpunt-bewijs` instead of as a load
  error (lesson #875): a found match or a row error is now an `AssertionError` (`test/support/absence.ts`,
  `test/support/negative-table.ts`); an error in the setup (pattern too narrow or too broad, no examples, empty table,
  untrue base) stays a plain `Error`.
- The menu button "Acties voor {naam}" in the account list is busy while the list refreshes or an action runs
  (`Button busy`, aria-disabled) instead of `disabled`, and so keeps the focus. A disabled button lost the focus in the
  browser; if a refetch (search term after the debounce) coincided with closing a dialog, the focus landed on body
  instead of on the menu button (spec `accountbeheer-uitbreiding`, focus order;
  `src/web/features/accounts/row-actions.tsx`).
- Inside a shell, RouteError, NotFound and CenteredCard render a div instead of a second `<main>`
  (`useInsideFrame()`, spec web-kit-correctheid, `docs/ui-kit-correctheid.md`).
- ConfirmDialog shows an error itself via the prop `error` (with error reference, optionally `errorMessage`) and drops
  it after closing. Deleting files and ending sessions showed an old error or an error behind the modal.
- When the next page of an infinite list fails, AsyncView keeps the loaded rows, with "Opnieuw proberen" for only that
  page.
- The default texts "Geen resultaten.", "Sluiten" and "Filters wissen" of DataTable, Gallery, Dialog and ListToolbar
  come from `uiTexts`.
- `pnpm app:init` now writes, under `## Rollen` in `docs/app.md`, the registry `src/shared/roles.ts` next to the
  permissions in `src/shared/permissions.ts` (R-ARCH-03), and the commit hint follows the runbook: `git add -A`, then
  `git commit -m` (finding app-init-kleine-afwijkingen).
- `readEnv` (`src/core/api/env.ts`) treats an empty app variable (`KEY=` in a .env file) as not set, just like the
  core schema. An optional variable is then `undefined` instead of an error on `min(1)`; a required one fails as
  missing, and `z.coerce.number()` no longer silently turns an empty value into `0` (finding
  readenv-empty-string-inconsistent).
- Stopping takes at most one `SHUTDOWN_TIMEOUT_MS` instead of two: the drain, the background job runner and closing
  the pools share one deadline, and the runner stops at the same time as the drain instead of after it (spec
  `achtergrondtaken`, part C "Stoppen"; `src/core/api/http/serve.ts`, `src/core/api/server/compose.ts`). `ServeOptions`
  gets the optional field `onStopping`.
- In a cloud session, `pnpm pr:resolve` stops right away with the real cause (GitHub GraphQL is blocked there; the owner
  resolves the conversation), instead of the generic reason "niet te lezen" (`scripts/kit/pr-resolve.mjs`).
  `pnpm pr:merge` reports a running CI on `main` as "loopt nog" and not as a red `main` (`scripts/kit/pr-merge.mjs`).
  The
  skill `opleveren`, the recipe card and the walkthrough describe the cloud route: bot conversations, searching and
  viewing lessons via `gh api`, and the branch in the cloud (start and cleanup).
- `node scripts/kit/bijhalen.mjs main | volg <ref> | terug` pulls `main` into a PR branch or moves the branch forward,
  also when that step changes paths that the sandbox cannot write (`.claude/skills`, `.claude/agents` and more). The
  script writes only the writable files, puts the merge in the index and names the protected paths, which the agent
  updates with Edit before `git commit -F`; on an error it rolls everything back. The skill `opleveren` step 1, the
  recipe card and `docs/operations/agent-doorloop.md` use it instead of "report it to the owner" (lesson #789, spec
  `docs/template/specs/bijhalen.md`).
- `runServer` tries to close the database pools and the auth pool when the check for `app_jobs` or opening the
  listening port fails. Errors while closing are logged separately. The original startup message stays visible
  (`src/core/api/server/compose.ts`, spec `create-server`, OV-2).
- `scripts/cloud-setup.sh` sets its own `XDG_RUNTIME_DIR` (`mktemp -d`) before `pnpm install`. With pnpm 12 the
  script failed inside the sandbox of a cloud session with `ERR_PNPM_STORE_DIR_OPEN_OPERATION_LOCK`, because pnpm
  otherwise puts its store lock in `/tmp` (ADR 0110).
- In a cloud session, `node scripts/kit/worktree-install.mjs` now also repairs a lagging `node_modules` in the
  main checkout, with `--config.confirm-modules-purge=false`; locally the main checkout stays with the owner (lesson
  #944, ADR 0085 revised). `pnpm pr:verify <nr> --zonder-werkmap` tests CI on the PR head in the cloud without a local
  worktree, for when it cannot follow after "Update branch". The recipe card says how the fixed cloud branch updates
  after
  a merge (partly lesson #789). Spec: `docs/template/specs/cloud-werkmap-herstel.md`.
- `cross-spawn` (via ESLint) from 7.0.6 to 7.1.2 for GHSA-ghv9-86vm-4v8m (critical, fixed from 7.1.0 on). Because
  7.1.2 is younger than 7 days, the exact version is in `minimumReleaseAgeExclude` in `pnpm-workspace.yaml` with a
  reason
  (R-SEC-06); that exception goes away as soon as the version is older than 7 days.
- `node scripts/kit/feiten.mjs hoofdstuk <n>` and `feiten.mjs pad <pad>` also work when the toolchain precheck fails
  (for example after a new pnpm pin that is not yet installed locally). They load no dependencies; only the
  other sections still stop with `✗ toolchain ontbreekt`. An agent can thus read the rulebook and the path table while
  the owner repairs the toolchain (test in `test/scripts/feiten-zonder-toolchain.test.ts`).
- On a red `test:unit`, `gate:fast` ends with a block `Falende tests:` that names only the failing tests,
  so that they stay visible even when a tool cuts the long output off in the middle (lesson #957). The formatter hook
  now reports a failed Prettier instead of nothing, and the tester SubagentStop, for a missing or unreadable
  vitest report, also names the cause from the process output (lesson #817). Consequence: without the toolchain (no
  `node_modules`) an edit of Markdown, JSON or YAML now also gives the message `Prettier in …: … kon niet starten`, not
  only of lintable files.
- The hook loader cleans up its cache: after `werkstraat session-start`, `.claude/hooks/laden.mjs` deletes every
  unpacked version in `.claude/hooks/.cache/` that does not belong to the anchor and has not been used for more than a
  day, plus leftover temporary folders. Every reuse sets the version's mtime to now. Before, the cache grew with every
  change of `rails/hooks` on main (in the template 41 versions, 12 MB in five weeks). Cleanup happens only after the
  hook and every error is swallowed, so the output and exit code of a hook do not change; the anchor and symlinks stay
  (tests in `test/hooks/hooks-van-main.test.ts`).
- All API responses and error responses of the production SPA get `Cache-Control: no-store`. Browsers and
  intermediate caches therefore keep no session data, outdated probe responses or temporary 404s of assets.
  Successful SPA files keep the cache policy from ADR 0049 (`src/core/api/http/create-app.ts:263` and
  `src/core/api/http/web.ts:58`).
- The cage (`scripts/kit/kooi.mjs`) binds `~/.local/share/mise-terugval` back read-only, just like
  `~/.local/share/mise`. In a cloud session `mise link` points there (`scripts/cloud-setup.sh`); without this bind
  the cage tests of `test/scripts/pnpm-installeer.test.ts` failed in the pre-push, so an agent could not push there.
- `pnpm lint` and `pnpm lint:prune` give ESLint a heap of 4096 MB (`package.json`, test `test/rails/lint-heap.test.ts`).
  ESLint peaked at 2379 MB against the default limit of 2144 MB and broke off in a cloud session with "JavaScript heap
  out of memory"; because of that `pnpm gate:fast` and the pre-push hook failed too.
- The port test of `nieuwe-app` no longer fails when your own local stack is running (lesson #856): the test variable
  `NIEUWE_APP_BEZETTE_POORTEN` replaces the real bind in `scripts/kit/nieuwe-app.mjs`, and the CLI test "zonder bezette
  poorten" uses it (`test/scripts/nieuwe-app-poorten.test.ts`).
- `scripts/kit/pnpm-installeer.mjs` again lets pnpm in a terminal inherit stdin, stdout and stderr (progress bar and
  colour), and passes SIGINT, SIGTERM and SIGHUP on to pnpm: the module then cleans up the setup base folder and stops
  with `✗ pnpm install gestopt door <SIGNAAL>` and exit 128 plus the signal number (spec `pnpm-sandbox-installatie`,
  AC-8
  and AC-9).
- The other port tests no longer depend on what runs on the host (follow-up to lesson #856): `scripts/dev.mjs`
  also uses the test variable `NIEUWE_APP_BEZETTE_POORTEN` in its port check, so that the dev tests no longer race
  with other tests that briefly occupy a default port; the AC-5 and AC-7 tests of `poorten` expect +10 without a
  real listener (`test/scripts/dev.test.ts`, `test/scripts/nieuwe-app-poorten.test.ts`).
- With `prefers-reduced-motion`, the global rule in `src/core/web/styles/index.css` no longer starts a CSS transition
  (`transition-duration: 0s`, was 0,01 ms). Because of the default value `transition-property: all`, 0,01 ms switched on
  a transition on every element, also where a component declares none; until the next frame `getComputedStyle` then
  gave the old value (unstable e2e app-thema/AC-18, PR #1054). Animations keep 0,01 ms (Radix Presence waits for
  `animationend`).
- An error in the log writer no longer affects the response to a request or the course of a background job
  (`src/core/api/obs/request-log.ts:58`, `src/core/api/jobs/runner.ts:100`).
- Warnings about a lost auth connection or a failed notice to the old email address contain a fixed label, the error
  class and possibly a safe error code (`src/core/api/auth/auth.ts:34`, `src/core/api/auth/profile.ts:156`).
  An email change that is already confirmed stays successful when the notice fails. See the spec
  `veilige-runtime-logging`.
- The role gate reads `#` like bash (spec `rolhek-vangnet-herstel`, `rails/hooks/lib/shell.mjs`): a comment also starts
  right after an operator (`cat;#<<EOF`), and `#` inside `${…}`, `$[…]`, backticks and `(( … ))` is no longer a comment.
  This way a command such as `rm -rf .claude/hooks` no longer disappeared from the view of the role gate (lessons #603,
  #617). Where the new and the old reading can differ, `parseCommands` takes the union of both, so that the reader never
  sees less than before.
  A differential test against real bash in the cage guards this (`test/hooks/shell-woorden-bash.test.ts`).
- A search of the reviewer (`gh pr list --search`, `gh issue list --search`, `gh api "search/issues?q=…"`) refuses
  a bare `OR`, `AND` or `NOT` and `repo:`, `org:` or `user:`, via one shared check `zoekScopeFout` (lesson #947).
- A subagent that wants to delete, skip or shorten an existing test gets the route in the refusal: the
  main session does it when a merged spec names the approval (lesson #688, `.claude/agents/tester.md`).
- Shadow mode, follow-up (spec `schaduwmodus` B-7 to B-11, #918): `schaduw-register` reports a different threshold while
  `aangepast` stayed at 0 (an adjustment raises `aangepast`) and accepts as `spec` only an existing, already normalised
  `.md` file under `docs/template/specs/` (`..` no longer gets around the folder check). With a duplicate name only the
  first line counts for the term, the messages and the executors (`scripts/kit/schaduw.mjs`). `pnpm template:release`
  also refuses a registry that is not a JSON list (`scripts/kit/template-release.mjs`). The reviewer may run
  `pnpm meting --schaduw` (`rails/hooks/lib/rolhek.mjs`, spec `rolhek-lezen`).
- The closing check of the skill `spec` (step 6 in `.claude/skills/spec/SKILL.md`) has two new points. The first:
  a new module gets, before the tests, a stub with the final signatures, by the developer, so that a test fails on an
  assertion and not on an import or type error (lesson #677). The second: a widening of the role gate is tested against
  R-ROLE-10 and R-ROLE-11, and a fallback in such a widening must name a mechanism that really changes the behaviour
  (lesson #956).
- The toolchain precheck waits 20 s instead of 5 s for `pnpm --version` (`PNPM_TIMEOUT_MS` in
  `scripts/kit/toolchain.mjs`, tests in `test/scripts/toolchain-pnpm-runtime.test.ts`). Under a full test suite with
  many
  parallel `feiten.mjs` processes the old limit ran out and the precheck wrongly reported "pnpm ontbreekt of start
  niet"; because of that varying tests failed in the Stop hook and pre-push. A timeout now has its own message
  (`pnpm reageert niet binnen 20 s`) with its own repair instead of the bootstrap. `docs/ENVIRONMENT.md` describes
  the likely cause: a global mise pin for pnpm that differs from `packageManager`.
- A crash of `rails/hooks/werkstraat.mjs` in `post-edit`, `stop` or `subagent-stop` (for example a load error before the
  script's own error handling, exit 1) no longer lets the gate through: `.claude/hooks/laden.mjs` turns every
  exit code other than 0 or 2 into a 2, as already applied to the role gate. `session-start` deliberately lets an error
  through and stays unchanged (lesson #995; tests in `test/hooks/hooks-van-main.test.ts`).

### Removed

- Nine withdrawn template specs and ADR 0066 are removed (spec `vervallen-documenten-weg`, R-CI-06). Their ACs with
  living code or tests are now in the specs `rolhek-vooraf`, `sandbox-plaatshouders`, `agent-samenvoegen` and
  `gebouwd-zonder-nummer`. A reference to a removed document names the successor or is gone. Only history (`Herzien:`
  lines and this changelog) keeps the old name.

### Documentation

- In the cloud `.claude/agents/**` is also read-only for the Bash sandbox (`docs/ENVIRONMENT.md`, "Grens van de
  sandbox"). The check before a branch switch in `docs/operations/agent-doorloop.md` ("Branchwissels in een sandbox")
  now includes `.claude/agents` and names the symptom of a half-finished switch (lesson #895).
- `docs/nieuwe-app.md` (4.1, the `gh` login, and step 8 of the update procedure) no longer blames the push of a workflow
  change on a missing agent right (lesson #816): the agent pushes under the `gh` login of the owner (ADR 0093); the
  owner merges such a PR because `.github/**` is protected.
- Spec `ui-data-display` is built according to the AC coverage. The tests of DataTable, Tabs, Gallery and ListToolbar
  name their criterion (`ui-data-display/AC-n`). New are a barrel test (`src/web/ui/data-display-barrel.test.tsx`) and
  an e2e test for reduced motion and the table scroll region. AC-7 (Carousel) is withdrawn by ADR 0114.
- Spec `app-init-proef` removed (R-CI-06): ADR 0073 had already overtaken it, `check:app-init` no longer exists. Its
  criteria that still apply are now in spec `een-proefkopie` (AC-2, AC-8, AC-11 to AC-13), and the tests in
  `test/scripts/check-app-init.test.ts` and `test/scripts/proef-kopie.test.ts` name those ids.
- AGENTS.md, R-WORK-09 (`docs/framework.md`, `.claude/rules/api.md`) and the golden path describe the real route API:
  `defineRoute(contract, handler[, { prepare }])` with a contract from `defineContract`, instead of an object form that
  does not exist. The golden path explains `prepare` (no transaction, before role and permission, read only), says that
  a `GET` route runs read-only (no `ctx.audit`) and that an error in `afterCommit` after the commit gives a 500.
- The build skills `nieuw-route`, `migratie`, `nieuw-scherm` and `nieuwe-koppeling` follow the division of roles from
  framework §8: build only after spec review, tests before the handler (the tester for a new or widened permission), the
  tester sets the security suite declaration and fills the samples, one new migration per PR (fields in the generated
  migration), every new function in the catalogue and a row in `app.retention`, and targeted checks as evidence during
  the build; the full `gate:fast` runs pre-push and in CI. The golden path says the same, and the comment in the
  migration that `pnpm new:resource` generates (`scripts/kit/templates/migratie.sql.tmpl`) now says that fields and
  grants go into that migration, not into a new one.

### When updating

- An e2e test of the app with `waitForEvent('filechooser')` or `on('filechooser')` now fails on `rails/bestandskiezer`:
  replace it with `const chooser = await armFileChooser(page)` from `e2e/support/file-chooser.ts` before the action that
  opens the chooser, and `await chooser.opened` after it.
- After the update the toolchain preflight asks for Node 26.13.0: run `scripts/bootstrap.sh`, in the cloud
  `bash scripts/cloud-setup.sh`.
- The new workflow `toolchain` runs weekly (Tuesday 06:41 UTC) and may create, update and close one issue in the app
  (`issues: write`, title `Toolchain: achterstand of volgende major`). If the app does not want that safeguard, delete
  `.github/workflows/toolchain.yml`; `pnpm check:toolchain` keeps working locally.
- After the update the toolchain preflight asks for pnpm 12: run `scripts/bootstrap.sh`, in the cloud
  `bash scripts/cloud-setup.sh`. If you run `pnpm install` yourself inside a sandbox that does not allow writing `/tmp`,
  set `XDG_RUNTIME_DIR` to an existing, writable directory, or use `node scripts/kit/worktree-install.mjs`.
- None.
- Locally `mise.toml` must be trusted for the pre-push, as it already was for the pre-commit (`mise trust`).
- `.claude/settings.json` gets `Bash(pnpm pr:log *)` in `ask` and `pnpm pr:log *` in `sandbox.excludedCommands`; take
  them over if the app has its own settings. The role gate releases the script only when the anchor of the session has
  this version.
- Run `pnpm ratchet`: a command in your own skill, agent file or path rule that the role gate refuses, or a `gh api`
  endpoint with `{owner}` without quotes, now turns red (`docs:recept-rolhek`). Change the instruction to the form from
  the recipe card.
- `AppServices.invitations` (`src/api/services.ts`) has the mandatory field `revoke(userId)`. Your own stub of
  `AppServices` in tests of the app gets `revoke` added (for example `revoke: notUsed`).
- `AppServices.invitations` also has the mandatory field `sendResetLink(userId, lifecycle?)` (for example
  `sendResetLink: notUsed` in your own stub).
- Your own `createAuth` call without `sendMail` can no longer send a reset link to an account with a password (error, no
  fallback to the invitation); pass `sendMail` (and `appName`), as `scripts/admin-create.mjs` does.
- An app that manages `.claude/settings.json` itself adds `"pnpm meting *"` to `sandbox.excludedCommands`; otherwise
  `pnpm meting --trend` stays "onbekend" in the cloud.
- After the update the toolchain preflight asks for Node 26.13.1 (this replaces the step to 26.13.0 from the same
  release): run `scripts/bootstrap.sh`, in the cloud `bash scripts/cloud-setup.sh`.
- In `test/security/resources.ts`, for every resource whose list knows `q`, put the searched field as the first
  non-empty text value in `sample.create`; otherwise `pnpm test:db` is red with a problem that names `sample.create`.
- `src/web/styles/theme.css` and `src/web/styles/themes.ts` are app zone: if you had already changed `theme.css`, you
  get a conflict with the two example themes. Keep them, or remove the blocks `[data-app-theme='strak']` and
  `[data-app-theme='zacht']` together with their registration in `themes.ts` (`test/ui/themas.test.ts` requires that the
  registry and the blocks match, not which names). If you remove them, also change the e2e tests AC-14 and AC-16 at the
  bottom of `e2e/app-thema.spec.ts`: they show the picker and `ThemeScope` with `strak` and `zacht`.
- Pass the registry at startup: `applyStoredTheme(themes)` in `src/web/main.tsx`, with
  `import { themes } from './styles/themes.ts'`, as in the template.
- Component overrides only on `:root` work for the whole document, but inside a `ThemeScope` only when they are on
  `:root, [data-app-theme]`.
- Nothing to do.
- `src/web/features/layout/app-layout.tsx` and `queries.ts` belong to the app, so the footer does not appear by itself.
  Take over `useBuildInfo` from `src/web/features/layout/queries.ts` of the template, call it in `AppLayout` before
  every early `return` (for example `if (me.data === undefined) return null;`; otherwise the number of hooks changes per
  render and React throws), and pass `buildInfo={buildInfo}` to your shell, with
  `const buildInfo = useBuildInfo(toontBuildInfo(location.pathname)).data ?? undefined;` (`toontBuildInfo` from
  `schil-voorbeeld.ts` of the template: no call on `/design-system`, design-system/AC-10).
- If the app has its own shell on `ShellFrame`, pass `buildInfo` from `ShellProps` on to `ShellFrame`; otherwise the new
  case of its `shellContract` suite fails.
- Run `pnpm check:storage-adapters`. Your own storage adapter via `defineFileStorage` fails without a test file that
  runs `fileStorageContract` (from `src/core/api/storage/testing.ts`) on that adapter; the runbook is in
  `docs/operations/opslag-adapter.md`.
- `src/shared/limits.ts` has `FILE_LIMITS`; `createApp` refuses at startup a value above the hard limits from core.
- New optional env `FILES_LOCAL_DIR` (in `src/api/env.ts`), only read with `APP_ENV=local` or `test`.
- If the docs of the app contain a code block with commands for the owner's terminal that the role gate refuses, put the
  line `<!-- terminal: eigenaar -->` directly above that block; otherwise `test/rails/docs-codeblok-rolhek.test.ts`
  fails.
- Code or tests of the app that call `inviteUser` or `reinviteUser` directly (without a route) no longer get mail: call
  `sendCoreMail(auth, { kind: 'core.invitation', userId })` after it. Your own service around `invitations.invite` or
  `invitations.reinvite` follows the new form in `src/api/services.ts` (no more `afterCommit`), and your own invite
  route calls `select app.enqueue_mail('core.invitation', id)` in the same transaction, as `src/api/routes/accounts.ts`
  does.
- `JobDeps` has a mandatory field `log` (the `JobLog` of the runner). An app job uses `deps.log` instead of `console`;
  code or tests that build `JobDeps` themselves pass `log`.
- If you want a component to look different, override its component token in `src/web/styles/theme.css` on the selector
  `:root, [data-app-theme]` (not only `:root`). An override only on `:root` works for the whole document, but inside a
  `ThemeScope` (part C of the spec) it then does not follow the theme of that subtree.
- If your own code uses `cn()` with your own class that starts with `border-`, `rounded-`, `shadow-`, `bg-` or `text-`,
  check that it does not clash with the new component classes (`src/core/web/ui/cn.ts`).
- Nothing to do.
- Nothing to do.
- Nothing to do.
- `GET /api/accounts` returns the field `uitnodiging` in every item; an app that builds `accountItem` itself or mocks
  the list adds the field (`null` for an account that was not invited). Your own test or e2e that expects the text
  "Uitnodiging verstuurd naar" follows the new message text.
- The role gate reads `sandbox.excludedCommands` from `.claude/settings.json` in the anchor. If that file is missing
  there, the rule affects nothing; if it is not valid JSON, the role gate refuses every tool use. From now on push with
  `git push origin HEAD` (not `git push -u`) and delete a remote branch with
  `gh api -X DELETE repos/{owner}/{repo}/git/refs/heads/<branch>`.
- Nothing to do.
- Run `pnpm lint`. If `rails/klassen-kit` reports something in `src/web/ui`, turn that size or colour into a token with
  a class via `@utility` in the app layer (`src/web/styles/`) or choose an existing token class; arbitrary variants such
  as `data-[state=open]:` may stay.
- `pnpm lint` can now fail on app code in `src/web` that calls a hook after an early `return` or inside a condition. Put
  the hook above the first `return` (form: `src/web/features/layout/app-layout.tsx`); do not suppress the rule.
- Run `pnpm check:schillen`. If your own layout route renders no `SidebarShell`, `TopbarShell` or own shell with a
  `shellContract` suite, or if a feature renders `ShellFrame` itself, it fails with the file and a pointer to the
  recipe.
- `src/web/features/layout/twee-schillen.test.tsx` uses `navItems` from `src/web/lib/nav.ts` and `guard` from
  `src/web/lib/session.ts`, no fixed item names or themes; change it if you rename those exports.
- In every environment create the role `app_jobs` before the migrations (`docs/operations/rollen.md`, "Een rol toevoegen
  aan een bestaande omgeving") and set `JOBS_DATABASE_URL` in the secrets of the host; without the role the migration
  `20261126120000_app_jobs.sql` fails, without the variable or with a wrong URL the server does not start. Locally: add
  `JOBS_DATABASE_URL=postgres://app_jobs:app_jobs@127.0.0.1:54322/app` (with your own PG port) to `.env.local` and
  recreate the database volume (`docker compose down -v`) or create the role by hand.
- If you change an existing spec of the app (an AC or a heading), fill in the missing headings with content or "n/a —
  reason"; unchanged specs stay as they are.
- In the build PR remove `(nieuw)` after the `Toets:` path of every AC that is built, and let the path point to the test
  file that names the id.
- If your own ConfirmDialog passes an error as `<Notice>` in children, replace it with `error={mutation.error}`;
  otherwise the error shows twice. A `reset()` on close may stay, but is no longer needed.
- A bare router `<Link>` in a feature of the app can be replaced by `TextLink` from `src/web/ui/index.ts` with `href`
  instead of `to`; a main action stays `Button asChild`.
- A menu item in `src/web/lib/nav.ts` with a different permission than the guard of its route, or with an `href` without
  a route, now makes `src/web/lib/nav-guard.test.tsx` fail: set the permission of the item equal to that of the guard.
- An app with its own `createServices` takes over the second argument `deps: { readonly files?: FileService }` and puts
  `deps.files` in `services.files`. If it ignores `deps`, every file route returns `STORAGE_UNAVAILABLE`, because
  `buildApp` no longer replaces `services.files`. An app with the old parameter `files: FileService` fails the
  typecheck.
- If the app reads a variable with `readEnv` whose empty value means something (e.g. an empty string as a valid value),
  it now arrives as `undefined`; give such a variable a real value or a `.default(…)` in `src/api/env.ts`.
- Run `pnpm check:migrations` and `pnpm check:secdef` on your own migrations, and `pnpm test:db`. Your own schema, a FK
  to the account without `on delete`, a duplicate policy name or a policy assert only in a comment or `pass()` now turns
  red; fix it with a new migration or test (R-DB-07); your own schema needs an app ADR and a template change.
- An app contract with GET or DELETE input outside `z.string()`, `z.enum()`, string `z.literal()`, `z.coerce.number()`
  or `z.stringbool()` now throws on load: convert the field, for example `z.number()` to `z.coerce.number()`,
  `z.boolean()` or `z.coerce.boolean()` to `z.stringbool()`, and drop `.nullable()`. A duplicate route, or one that
  clashes with core, now throws at startup: move the route to its own path. `ctx.audit` in a GET handler no longer
  compiles: make an audited read a POST route. Such routes did not work before either.
- If your own script of the app calls `pnpm install`, let it call `node scripts/kit/pnpm-installeer.mjs --modus setup`
  instead (with `--cloud` in a cloud container); the test of AC-5 in `test/scripts/pnpm-installeer.test.ts` allows only
  that module in `scripts/`.
- A light behaviour fix outside risk work no longer gets a separate tester: let the developer write the failing test
  first.
- Let only the agent `reviewer` do review; a review by an ad-hoc subagent no longer counts as review evidence.
- A PR that adds an AC or changes its content ends that item with ``Toets: `<testbestand>` ``; without it `pnpm ratchet`
  is red. Existing specs do not need to follow.
- An open PR that closes a lesson with step Skill, path rule or `AGENTS.md` with `bewijs geen test: <reden>` turns red:
  replace it with `bewijs baseline: …` with a scenario block or `bewijs geen baseline: <reden>`.
- Take over `.claude/settings.json` with the four new rules in `sandbox.excludedCommands`. Lefthook and `pnpm pr:verify`
  then run code from the worktree outside the sandbox, without asking first, also locally; the residual risk is in
  ADR 0061.
- If you use cloud sessions: in the field "Setup script" of the environment on claude.ai/code put the contents of
  `scripts/cloud-omgeving.sh` instead of `bash scripts/cloud-setup.sh`, and choose that one environment for every repo
  from the template (`docs/ENVIRONMENT.md`, "Opzetten"). Without cloud sessions nothing needs to happen.
- Your own test that counts the exact number of buttons or alerts on a 5xx response with `requestId` sees in
  `RouteError`, `AsyncView` and `Form` one more button ("Referentie kopiëren") and one more `role="status"` region (from
  `CopyButton`); change the expected number. Otherwise an app has nothing to do.
- The update brings a new migration (`20261127120000_files.sql`): run your migrations as with every update and
  regenerate with `pnpm db:generate`. If your app does not use files, remove the feature in a migration of its own
  (`public.files`, `app.file_deletions`, the trigger and their rows in `app.retention`) together with
  `src/api/routes/files.ts`, `src/shared/contracts/files.ts`, `src/web/features/files/`,
  `src/web/routes/_app/bestanden.tsx`, the menu item, the permissions and the error codes. Until part C is built, an app
  does not use files in production (ADR 0060).
- The update brings a new migration (`20261202120000_file_deletion_jobs.sql`): run your migrations and regenerate with
  `pnpm db:generate`.
- `jobs` in your `runServer` call may now also be a function: `jobs: ({ files }) => appJobs({ files })` (see
  `src/api/server.ts`). A list keeps working. Take over `src/api/jobs/`, or add `filesDeleteBlobsJob` to your own list;
  without that job deleted objects stay in the storage.
- Put an app error code in a spec on HTTP 409. Another status needs a core change, and core is closed in an app. If a
  spec with a different status already exists, `pnpm ratchet` is red: set the status to 409 or put the deviation to the
  owner.
- A resource that was made earlier with `pnpm new:resource` still validates `:id` only on length. Switch the input of
  PATCH and DELETE in the contract to `z.uuid().pipe(<Naam>Id)`, as `scripts/kit/templates/contract.ts.tmpl` now does.
- If the app has data with personal data without a foreign key to `better_auth."user"`, register an eraser with
  `defineEraser` in `privacy.erasers` (`src/api/privacy.ts`; `docs/gouden-pad.md`, "Own data in the export and on
  deletion"). Data with a foreign key disappears through the cascade and needs no eraser.
- If the app has its own tables with personal data, register per table an exporter with `defineExporter` that filters
  explicitly on the user ID, and put it in the list `privacy.exporters` (example `src/api/privacy.ts`,
  `docs/gouden-pad.md`, "Own data in the export and on deletion"). Without your own exporter the export contains only
  the core and the files.
- If the app passes its own `privacy` to `buildApp` or `createApp`, include the exporter `bestanden` if the app uses
  `public.files`.
- Run `pnpm lint` and `pnpm ratchet`: a screen route without `beforeLoad: guard('<permissie>')`, your own `createRoute`,
  device detection or a store library in the web zone, and a pgTAP test without `set search_path = tap, public` or with
  `select plan(n)` after the first `set local role` now turn red. Change the code; there is no suppression for it.
- `Toaster` is no longer an export; remove your own `<Toaster />` (the typecheck points it out).
- Put `<ShellSessionProvider>` (from `#core/web/ui/shell-frame.tsx`) around the `RouterProvider` in `src/web/main.tsx`,
  as in the template; without the provider the focus goes to the `h1` only on a route change within one shell.
- If the app has its own role, put it in `PERMISSIE_ORACLE['app.use']` and with every permission the role gets, and an
  admin role also in `MFA_ROLLEN` (`test/security/fixtures.ts`). Until then the tests on `appUseVerschil` and
  `beheerVerschil` are red, and `A(rol)`/`B(rol)` throw for a role outside the registry.
- Take over `pnpm-lock.yaml` and `pnpm-workspace.yaml` and run `pnpm install --frozen-lockfile`.
- If the app runs the gates in a clone without `origin/main` or with a shallow history, they are red after the update:
  fetch `origin/main` (`git fetch origin main`) or use `fetch-depth: 0` in CI.
- Nothing to do. `GATE_WEINIG_GEHEUGEN=0` turns the parallel scheduling back on under load as well.
- Nothing to do.
- In `package.json` take over the scripts `lint` and `lint:prune` as
  `node --max-old-space-size=4096 node_modules/eslint/bin/eslint.js . …`. The flag is on `node` and not in
  `NODE_OPTIONS`, so that it applies only to ESLint and the `NODE_OPTIONS` of the user stay in place.
- For existing owner lists with `q`, change the samples in `test/security/resources.ts`. Put the searched field as the
  first non-empty text value in `sample.create` and `sample.createTweede`. Do not use `%` or `_` in `create` and include
  both characters in `createTweede`. The rest of each sample must stay valid for the create route.
- If `docs/operations/` or another binding document in the app names a `pnpm` script that is not in `package.json`,
  `pnpm ratchet` is red after the update: fix the name or remove `pnpm` before a withdrawn script.
- An app PR with a new or changed spec status is from now on merged by the owner, even without another owner path.

## [0.2.0] - 2026-11-18

### Added

- Template release as the unit of an update (spec `template-release`, ADR 0094; revises ADR 0040 point 1 and ADR 0059
  point 5): an app merges a tagged release `template-v<x.y.z>` instead of `template/main` ("Een template-update
  binnenhalen" in `docs/nieuwe-app.md`). `pnpm template:status` (`scripts/kit/template-status.mjs`) reads the local refs
  without network and without writing anything, and in an app reports its version, the newest release, every pending
  release with its notes, a release without a local tag and template commits outside a release; in the template the
  version, whether the tag exists and how many fragments are waiting. A template PR puts its change as a fragment in
  `docs/template-changelog.d/`; `check-docs` rule 15 checks the form (`docs:changelog-fragment:<bestand>`),
  `check:docs-drift` warns in the template when a change outside `docs/` and `test/` has no fragment, and
  `pnpm template:release <x.y.z> [--datum JJJJ-MM-DD]` (`scripts/kit/template-release.mjs`) merges the fragments into a
  release (minor with a "Bij een update" note, otherwise patch) without committing or tagging. The section
  `[Unreleased]` stays empty (`test/scripts/template-changelog-unreleased.test.ts`). What changes for an app: see "When
  updating" of this release.
- Setup script `scripts/kit/nieuwe-app.mjs` (spec `nieuwe-app-script`, build step 1; lessons #561 and #571): the
  subcommands `preflight`, `koppel`, `poorten [--env]` and `db-bewijs` carry out the deterministic steps of
  `docs/nieuwe-app.md` (4.2, 5.1, 7.1, 8), report per step ✓, · or ✗ with a fix and write
  `.template/nieuwe-app-<deelcommando>.json`. `scripts/doctor.sh` also checks the consistency of the ports in
  `.env.local` and writes `.template/doctor-<full|machine>.json`; `scripts/bootstrap.sh` writes
  `.template/bootstrap.json`; `pnpm dev` stops before compose when `API_PORT` or `WEB_PORT` is taken. `.env.example` now
  names `API_PORT=8787` and `WEB_PORT=5173`. The reference sections "Naslag: dagelijks werken", "Eigen agentinstructies
  van de app" and "Een eigen beschermd pad" are in `docs/app-naslag.md`; the playbook keeps a pointer line per heading.
  `pnpm leespad` measures the playbook as kind `playbook` (target 35 KB, a measurement). `repo-instellingen` follows in
  build step 2. What changes for an app: `.template/` is ignored by git; a `.env.local` in which the port of a URL does
  not match its port key makes `scripts/doctor.sh` red. When updating: nothing mandatory; `API_PORT` and `WEB_PORT` may
  be missing from an existing `.env.local` (then 8787 and 5173 apply). On a conflict on `.env.example` or `.gitignore`:
  take over the lines of the template.
- Own agent instructions of an app (spec `app-agentregels`, R-DOC-11): what every session must know about the app is
  written as facts in `docs/app.md`, which `CLAUDE.md` imports (`@docs/app.md`). In the template it is a fixed stub
  (`APP_STUB` in `scripts/kit/app-init.mjs`); `pnpm app:init` rewrites it with a skeleton (`appAgentregels()`).
  `check-docs` rule 13 (`docs:app-md:<…>`) keeps the stub in the template unchanged and requires the file where
  `CLAUDE.md` imports it; `pnpm leespad` counts it in the scenarios with `CLAUDE.md` and measures it as kind `app`. What
  changes for an app: `CLAUDE.md`, `AGENTS.md` and `.claude/` stay with the template, and the main session can merge a
  change of `docs/app.md` itself (`docs/**`: writing free, decision agent). When updating: an existing app gets the
  stub; write the skeleton from `appAgentregels()` to `docs/app.md` and fill it (see "Eigen agentinstructies van de app"
  in `docs/nieuwe-app.md`). On a later conflict on `docs/app.md`: keep the version of the app.
- `pnpm pr:resolve <nummer>` (ADR 0098, spec `botgesprekken-sluiten`): before `pnpm pr:merge` the main session closes a
  review thread that a bot opened, that a human with write access answered after the last bot comment and that GitHub
  reports as outdated (`gesprekRedenen` and `sluitGesprekken` in `scripts/kit/pr-resolve.mjs`). The same mode, path
  check and anchor check as the merge script: on a PR with a protected path it closes nothing. The role gate lets only
  exactly that form through, only for the main session, and for every role refuses editing or deleting a review comment
  via `gh api` and the mutation `minimizeComment` (`rails/hooks/lib/rolhek.mjs`). What changes for an app: a free PR
  with a handled and answered bot finding reaches `main` without a click by the owner; the owner closes every other
  thread. What the owner must do: nothing; `.claude/settings.json` gets `Bash(pnpm pr:resolve *)` in `ask` and
  `pnpm pr:resolve *` in `excludedCommands`, and the role gate knows the command only in a session whose anchor contains
  the merge. On a conflict in `.claude/settings.json` or `.github/CODEOWNERS`: take the version of the template and
  regenerate `CODEOWNERS` (`node scripts/kit/codeowners.mjs
  --schrijf`).

### Changed

- The AC coverage of `check-docs` (rule 6) is strict: an AC of a built spec is covered only by a test file with
  `<specnaam>/AC-n` or `<namespace>/AC-n` (`dekt` in `scripts/kit/check-docs.mjs`). A bare `AC-n` with the spec name
  somewhere in the same file no longer counts; that gave false coverage through tests of another spec. Owner decision,
  2026-11-19. What changes for an app: when updating, put the prefix in every test that checks an AC (`accounts/AC-3`
  instead of `AC-3`); `pnpm check:docs` names every AC without such a test (`docs:ac:<spec>:<AC-n>`).
- The revision line of a rewritten ADR is `Herzien: JJJJ-MM-DD: wat`, without a PR number (ADR 0097, R-CI-05); a number
  `(#NNN)` after the date is still allowed, so existing lines stay valid. The role gate counts both forms as a valid
  revision line (`HERZIEN` in `rails/hooks/lib/document-state.mjs`,
  `test/rails/document-state-herzien-zonder-nummer.test.ts`). When updating: nothing to convert.
- The agent works under the owner's account and `pnpm pr:merge` decides on the path table who merges (ADR 0093, spec
  `agent-samenvoegen`). The merge script reads the files of the PR and the path table at the head of `main` (with
  `.claude/gates.app.json` if it exists) and refuses with `raakt een beschermd pad (…): de eigenaar voegt samen` or,
  with an unreadable list or path table, `… niet te lezen: de eigenaar voegt samen` (`beschermdPad` and `beoordeelMerge`
  in `scripts/kit/pr-merge.mjs`, `test/scripts/pr-merge-samenvoegen.test.ts`); the boundary check on the ruleset and
  `CODEOWNERS` (template regime AC-14, never released) is gone. `scripts/github-ruleset.sh` sets
  `require_code_owner_review` to `false` and an empty `bypass_actors`, no longer knows `--bypass-beheerder` and no
  longer asks for errors in `CODEOWNERS`. The token script for the GitHub App (`scripts/kit/agent-token.mjs`, spec
  `agent-token`, never released) is removed. What changes for an app: no GitHub App or token needed; run
  `scripts/github-ruleset.sh <owner>/<repo>` again, so that the review of a code owner and any bypass leave the ruleset.
  In an app these are protected: decision `besluit-pr`, writing `voorReview` or higher, a migration, `src/core/**` and
  `docs/template/**`; tests, specs, the roadmap and ordinary app code are merged by the main session on green checks.
  Without a ruleset the script checks the checks itself: a safety net, not a boundary.
- "Een template-update binnenhalen" in `docs/nieuwe-app.md` (step 4 and the row `check-core`) restores `src/core/` and
  `docs/template/` before the merge commit with `git checkout --no-overlay template-v<x.y.z> -- src/core docs/template`,
  or afterwards with `git commit --amend` on the merge commit; the old repair step, a separate commit after the merge,
  is refused by `check-core` itself (`test/scripts/update-herstel-check-core.test.ts`). What changes for an app: not
  `check-core`; whoever gets `check-core` red on an update repairs in the merge commit, or makes the branch again from
  step 3.
- `check-docs` rule 14 (lesson #738): a built spec in `docs/specs/` or `docs/template/specs/` names, between backticks,
  no repo path under `src/`, `scripts/`, `rails/`, `test/`, `e2e/`, `db/`, `deploy/`, `.claude/` or `.github/` (with
  extension) that does not exist, unless `(vervallen)`, `(nieuw)` or `(voorbeeld)` follows directly; a new AC with
  `(nog niet gebouwd)` after the id (R-WORK-07) may name a new path, and the optional app file `.claude/gates.app.json`
  (spec `app-padtabel`) does not count as a dead path (`scripts/kit/check-docs.mjs`). Existing hits are in
  `.kit/baseline.json`; a new one is red in the ratchet. What changes for an app: whoever deletes or renames a file that
  a built spec names puts `(vervallen)` after it in the same PR.
- `bewijsPlan` from `scripts/kit/leerpunt.mjs` no longer returns a field `zonderTest` (lesson #737): nothing outside the
  tests read it.
- Unit tests with git fixtures no longer depend on the git config of the machine (lesson #755): `test/setup/git-env.ts`
  sets `GIT_CONFIG_GLOBAL=/dev/null` and `GIT_CONFIG_NOSYSTEM=1` and a fixed test identity
  (`GIT_AUTHOR_*`/`GIT_COMMITTER_*`, only if they are not set yet), so that e.g. `commit.gpgsign=true` no longer breaks
  a fixture commit (`test/setup/git-global-config.test.ts`). A test that needs its own global config sets
  `GIT_CONFIG_GLOBAL` itself. What changes for an app: nothing, unless your own test relied on the global git config or
  the machine identity.
- The metrics no longer count findings of an external review service (spec `agent-merge-niet-kritiek`, OV-1):
  `pnpm meting --pr-tabel` no longer has a row or JSON field `codexBevindingen`, `pnpm meting --trend` lacks the measure
  `codex` (text and `trend.maten`) and the trend no longer calls `gh api …/comments` (`scripts/kit/meting.mjs`,
  `scripts/kit/meting-trend.mjs`, `test/rails/meting-zonder-externe-review.test.ts`). What changes for an app: nothing,
  unless your own script reads those fields.
- The production server now also sets the security headers of the SPA (CSP, HSTS, nosniff, Referrer-Policy) on the 404
  of a refused path (hidden file, symlink to outside the build); before, it did not get them
  (`src/core/api/http/web.ts`, `src/core/api/http/web-weigering-headers.test.ts`). What changes for an app: nothing,
  except more headers on that 404.
- `node scripts/kit/check-docs.mjs` run on its own no longer gives a silent green (lesson #693): the script does not
  compare with `.kit/baseline.json` and now ends with exit 1 and a pointer to `pnpm ratchet`, the only gate for
  check-docs (`scripts/kit/check-docs.mjs`, `test/scripts/check-docs-los.test.ts`). What changes for an app: nothing,
  unless your own script calls `check-docs.mjs` directly; then use `pnpm ratchet`.
- `node scripts/kit/conflictmarkers.mjs`, `depcruise.mjs` and `onderdrukkingen.mjs` run on their own no longer give a
  silent green either (lesson #752): they end with exit 1 and a message with their name and a pointer to `pnpm ratchet`;
  imported by the ratchet they stay silent with the same exports (`test/scripts/ratchet-modules-los.test.ts`). What
  changes for an app: nothing, unless your own script calls one of these files directly; then use `pnpm ratchet`.
- Own protected paths of an app (spec `app-padtabel`): an app puts its own rows in the optional file
  `.claude/gates.app.json` (`{ "$comment"?, "paden": { … } }`), not in `.claude/gates.json`. The role gate,
  `check-docs`, `scripts/kit/codeowners.mjs` and `feiten.mjs pad` merge it with the path table of the template
  (`samengevoegd` in `rails/hooks/lib/padtabel.mjs`): only adding or tightening, per column the strictest, an unreadable
  row counts as the strictest. The file is an eighth floor path (altijdVragen, besluit-pr); the header of
  `.github/CODEOWNERS` names it. What changes for an app: without an app file nothing, except that `.github/CODEOWNERS`
  has a different header and a line for `.claude/gates.app.json` after the update. When updating: on a conflict in
  `.github/CODEOWNERS` or `docs:spiegel:codeowners` you regenerate the file with
  `node scripts/kit/codeowners.mjs --schrijf`; you move your own row in `.claude/gates.json` to `.claude/gates.app.json`
  (see "Een eigen beschermd pad" in `docs/nieuwe-app.md`).

- The template repo from the configuration (spec `template-repo`): which repository is the template is stated in one
  place, `"template": { "repository": "<owner>/<repo>" }` in `.claude/gates.json`, in the template and in an app
  (`pnpm app:init` keeps that line and only removes the maintenance line with the same repo). These read it: the role
  gate (the target of a lesson; the parser `templateVan` is in `rails/hooks/lib/padtabel.mjs`), `check-core` (the fetch
  URL, `scripts/kit/check-core.mjs` `templateUrl`), `check:migrations` (from `origin/main:.claude/gates.json`), the UI
  approval test in `rails/hooks/lib/built-evidence.mjs` (from the trusted source) and `app:init` (origin line in the
  README). The constants `TEMPLATE_REPOSITORY` and `TEMPLATE_URL` and the unused `functionalUiReason` are dropped.
  `check-docs` requires the key and that `onderhoud.repository`, if present, is equal (`docs:gates:template`,
  `docs:gates:template-onderhoud`). A fork adjusts `template.repository` and the lesson allow rule in
  `.claude/settings.json`. When updating: an app from before this version does not have the key yet; first in its own
  PR add `"template": { "repository": "BramLambertJansen/template" }` to `.claude/gates.json` (on its own line, not
  next to the maintenance line), otherwise the lesson (ask), `check-core` and, with an older template migration,
  `check:migrations` are red.

- Security suite and generator follow the same contract (spec `suite-volgt-contract`, lessons #656, #657, #681):
  `defineListSearch` has an optional `pageSize` (the API input then gets `limit` from 1 up to and including `pageSize`),
  and a list from `pnpm new:resource` passes it. The suite sends `limit: 1` only if the list contract knows it and is
  otherwise red with a message that names `pageSize`; `q` only if the contract has `q`. On the database the suite
  derives the update probe from the update grant of the app role: without an update grant no `sample.update` is needed
  (the update must then give `42501`); a different column name goes in `sample.updateRij`. AC-5 with MFA accepts only
  `200` or `404 NOT_FOUND`. `new:resource` also prints the lines for `PERMISSIE_ORACLE` (`test/security/fixtures.ts`).
  When updating: an own list without `limit` with owner routes gets a `pageSize` in `defineListSearch` (or its own
  `limit`) and a handler that uses `input.limit`; a hand-added `limit` in an app contract may stay; a `sample.update`
  that only existed to make the suite pass can go, together with the unused update grant.

- Order of migrations and the procedure for a template update (spec `template-update`): `check:migrations` refuses an
  added migration whose version is not later than the newest migration at the fork point with `origin/main`; give your
  own migration that is not merged yet a new timestamp. On `main` itself the check compares each commit afterwards with
  its first parent; the fix there is a new migration. In an app an older migration that is in the template with the same
  name and content is exempt (locally `refs/remotes/template/main`; if that is missing, the check fetches the template
  itself); in the template the exemption does not exist (`scripts/kit/check-migrations.mjs`). When updating: follow the
  section "Een template-update binnenhalen" in `docs/nieuwe-app.md`, the only procedure, with what to do per red check
  (`check:migrations`, `check:snapshot`, `check-core`); an open branch with its own migration that is older than a
  migration on `main` gets a new timestamp.
- The order of an older template migration is now proven (spec `template-update`, AC-7): if an added migration is not
  later than the newest existing one, `check:snapshot` builds the schema a second time in order of arrival
  (`scripts/runner.sh gen-volgorde` then puts all added migrations in the temporary input folder, never in the worktree,
  in their version order after the existing ones, the way production applies them; `scripts/kit/migratie-volgorde.mjs`
  gives the names) and that dump must equal the build in version order (`scripts/check-snapshot.sh`). If the schema
  differs or the second build fails, the check is red with the names of the migrations. Without such a migration the
  second build does not run. What changes for an app: `check:snapshot` reads `origin/main` (like `check:migrations`) and
  can turn red after a template update on "volgorde van binnenkomst"; what to do then is in the table under "Een
  template-update binnenhalen" in `docs/nieuwe-app.md`.
- Template version and own changelog (spec `release-versie`): the template has a version in code, `TEMPLATE_VERSION` in
  `src/core/shared/template-version.ts`, equal to the newest release heading in this file. The template changes are from
  now on here, in `docs/template-changelog.md`; `CHANGELOG.md` in the root folder belongs to the app and in the template
  holds only a heading and a reference. `pnpm app:init` rewrites the app's `CHANGELOG.md` with `## [Unreleased]` and the
  line `- Gestart vanaf template v<versie> (<sha>).` and leaves this file alone; if the version file is missing, the
  script stops on load with an error that names the file. When updating: the first update after this change gives a
  conflict on `CHANGELOG.md` once (the template replaces the file, the app has changed it); keep the app's version.
  After that it no longer clashes; `docs/template-changelog.md` comes in without a conflict.
- `GET /api/health` returns `{ ok: true, version }` with the template version and, if the image was built with
  `--build-arg BUILD_SHA=<sha>`, also `build` (spec `release-versie`); `GET /api/ready` stays `{ ok }`. The response is
  public: an outsider sees which template version and commit a host runs. New optional environment variable `BUILD_SHA`
  (7 to 40 lowercase hexadecimal characters; empty counts as not set, the server refuses any other form at startup); the
  `Dockerfile` sets it in the runtime stage from the build arg. `scripts/check-image.sh` compares `version` with
  `TEMPLATE_VERSION` and, with `EXPECT_BUILD_SHA=<sha>`, requires the same `build`; without that variable it requires
  that `build` is missing. When updating: an own check that compares the response of `/api/health` literally with
  `{"ok":true}` now reads `ok`; an app that unpacks its config in `buildApp` (`src/api/app.ts`) instead of passing it on
  (`...config`) passes `build` to `createApp` itself.

### Fixed

- `pnpm pr:merge` still read the Leerpunt section of the description and refused on `geen test:` or `meting:`, while
  ADR 0078 point 1 and 2 (revised in #696) and ADR 0089 point 5 dropped that test. The script no longer reads the
  description; `leerpuntMergeRedenen` and `REDEN_ZONDER_TEST` in `scripts/kit/leerpunt.mjs` are gone. That the owner
  merges for a lesson without a test stays a convention.
- The next ADR number from `node scripts/kit/feiten.mjs adr` only looked at the history of `HEAD` and `origin/main`, so
  two sessions or an open PR chose the same number. Per folder it now also counts the ADR file names at the tip of every
  `refs/remotes/origin/*` and in the ADR folders of every worktree from `git worktree list`, including uncommitted files
  and the archive; it skips a worktree that no longer exists (`gereserveerdeAdrNummers` in
  `scripts/kit/feiten-secties.mjs`, `test/scripts/feiten-per-map.test.ts`). Local and without network: the number is
  only right after `git fetch --prune origin` (`--prune` frees the number of a closed PR), and an unpushed session on
  another machine stays invisible. What changes for an app: nothing to set; fetch all branches before a new ADR.

### Removed

- The block `agentMerge` (`maxRegels`, `maxBytes`) from `.claude/gates.json`: since 0.1.0 no code reads it (ADR 0089
  point 5). What changes for an app: remove the block from your own `.claude/gates.json` too; leaving it does no harm.
- `statusregelOvertreding` in `rails/hooks/lib/document-state.mjs` with the test `test/hooks/adr-statusregel.test.ts`:
  no hook or check called the function any more since the strict status line became a convention the reviewer checks
  (ADR 0045 point 22, ADR
  0089 point 8). The rule itself stays.
- `pnpm docs:status` and the status PR (ADR 0095, spec `gebouwd-zonder-nummer`). A spec goes to `gebouwd` with the line
  `status: gebouwd`, without a PR number, in an ordinary commit of the build PR; the main session or architect sets it,
  the developer does not (messages in `rails/hooks/lib/rolhek.mjs`). Gone are `scripts/kit/document-status.mjs`,
  `scripts/kit/roadmap-item.mjs`, `changeStatus` in `rails/hooks/lib/document-state.mjs`, the build evidence in
  `rails/hooks/lib/built-evidence.mjs` (`canRecordBuilt`, `builtRefusal`, `openRefusal`) and the status helpers in
  `scripts/kit/status-git.mjs`; `checkedCommit` and `unchangedHead` stay for `pnpm pr:verify`. `check:roadmap` no longer
  requires a PR number in the status line (the message `spec:bewijs` is gone); the rule for a spec that names a roadmap
  id stays. `check-docs` also reads the marker `(vervallen)`, `(nieuw)` or `(voorbeeld)` on the next line, and the AC
  coverage skips an AC that starts with `Vervallen door ADR <nummer>` if that ADR is in the ADR folder next to the spec
  folder and is `geaccepteerd`. What changes for an app: nothing to do. Existing lines `gebouwd # #<n>` stay valid (the
  number is a comment); an own script or way of working that calls `pnpm docs:status` from now on writes the status
  line by hand.

### When updating

- Template release (spec `template-release`): from now on fetch the template with `git fetch --no-tags template main`
  and `git fetch --no-tags template 'refs/tags/template-v*:refs/tags/template-v*'` and merge a `template-v<x.y.z>` tag
  instead of `template/main`; follow "Een template-update binnenhalen" in `docs/nieuwe-app.md`. Run
  `pnpm template:status` (from `0.2.0`) to see the open releases and their notes.
- Own agent instructions (spec `app-agentregels`): an existing app gets the template's stub in `docs/app.md`. Write the
  skeleton from `appAgentregels()` (`scripts/kit/app-init.mjs`) to `docs/app.md` and fill it in (see "Eigen
  agentinstructies van de app" in `docs/nieuwe-app.md`). On a later conflict on `docs/app.md`: keep the app's version.
- Own protected paths (spec `app-padtabel`): on a conflict in `.github/CODEOWNERS` or a red
  `docs:spiegel:codeowners`, regenerate the file with `node scripts/kit/codeowners.mjs --schrijf`. Move an own row in
  `.claude/gates.json` to `.claude/gates.app.json` (see "Een eigen beschermd pad" in `docs/nieuwe-app.md`).
- Template repo from the configuration (spec `template-repo`): an app from before this release does not have the key
  `template` yet. First in its own PR add `"template": { "repository": "BramLambertJansen/template" }` to
  `.claude/gates.json` (on its own line, not next to the maintenance line), otherwise the lesson (ask), `check-core`
  and, with an older template migration, `check:migrations` are red.
- Security suite and generator (spec `suite-volgt-contract`): an own list without `limit` with owner routes gets a
  `pageSize` in `defineListSearch` (or its own `limit`) and a handler that uses `input.limit`. A `limit` added by hand
  in an app contract may stay; a `sample.update` in `test/security/resources.ts` that only existed to make the suite
  pass can go, together with the unused update grant.
- Order of migrations (spec `template-update`): follow "Een template-update binnenhalen" in `docs/nieuwe-app.md`, the
  only procedure, with what to do per red check (`check:migrations`, `check:snapshot`, `check-core`). An open branch
  with its own migration that is older than a migration on `main` gets a new timestamp.
- Own changelog (spec `release-versie`): the first update after `0.1.0` gives a conflict on `CHANGELOG.md` in the root
  folder once (the template replaces the file, the app has changed it); keep the app's version. After that it no longer
  clashes; `docs/template-changelog.md` comes in without a conflict.
- `GET /api/health` now also returns `version` and sometimes `build` (spec `release-versie`): an own check that compares
  the response literally with `{"ok":true}` now reads the field `ok`. An app that unpacks its config in `buildApp`
  (`src/api/app.ts`) instead of passing it on (`...config`) passes `build` to `createApp` itself.

## [0.1.0] - 2026-11-15

### Changed

- The server wiring is in core (spec `create-server`, ADR 0040): `runServer(config)` in `src/core/api/server.ts` reads
  the environment and wires mail, auth, readiness, the dev login (only `APP_ENV=local`), the SPA (`WEB_DIR`), start and
  stop (`composeServer` in `src/core/api/server/compose.ts`). `src/api/server.ts` now holds only what belongs to the
  app; the behaviour of the running server is the same. A lint rule refuses `pingDatabase` and `closeDatabase` outside
  `src/core/api/server.ts` and `src/core/api/db/**` (R-LAYER-06). What changes for an app: after the template update the
  app replaces its `src/api/server.ts` with one call,
  `await runServer({ appName, devLogin: { roles, seedAccounts }, invitationMail, loginRequiresMfa, createServices, buildApp })`
  (example: `src/api/server.ts` of the template), with `runServer` as the only import from core; own wiring code in that
  file is dropped. `src/api/app.ts`, `kit.ts`, `services.ts` and `login-policy.ts` stay unchanged.
- Roles are a registry of the app (spec `rollenregister`, ST-16): `src/shared/roles.ts` (`defineRoles`) and the table
  `app.roles` with the flag `beheer`. The MFA requirement (`can()`, `app.is_mfa_admin()`, login policy) and the
  last-admin rule depend on `beheer`, no longer on the name `admin`; `user` and `admin` stay fixed. `ROLES` is gone from
  `src/core/shared/can.ts`, `definePermissions(roles, tabel)` and `createDevLogin(steps, { roles, seedAccounts })` get
  the registry as an argument, `withUser` returns `role: string | null`, and `homeFor` takes the actor (`/admin` for
  whoever has `accounts:read`). Adding or removing a role: `docs/gouden-pad.md`. What changes for an app: after the
  template update run `pnpm db:migrate` and update these app files: `src/shared/roles.ts` (new),
  `src/shared/permissions.ts`, `src/shared/contracts/accounts.ts` and `me.ts`, `src/api/kit.ts`, `src/api/app.ts`,
  `src/api/server.ts`, `src/api/login-policy.ts`, `src/api/routes/accounts.ts`, `src/api/dev/seed-accounts.ts` (new:
  the seed accounts move out of core), `src/web/copy/ui.ts`, `src/web/lib/session.ts`, `src/web/dev/role-switcher.tsx`,
  `src/web/dev/switch-role.ts` and `src/web/features/accounts/invite-dialog.tsx`; own tests with
  `definePermissions(tabel)`, `ROLES` or `Role` from core follow the same shape. If the app has its own CHECK on
  `public.user_roles.role` and rows with a role other than `user` or `admin`, the migration stops with "registreer eerst
  rol <naam>" and nothing changes (existing rows in `public.user_roles` stay unchanged). No app follows this template
  with its own roles yet; a path to register such a role before this migration does not exist yet.

### Fixed

- `hono` from 4.13.12 to 4.13.16: five security advisories (four medium, one low) made `osv-scanner` red. The template
  uses the standard router with middleware on `*`, which GHSA-h7mg-cq63-vhpq is about; the template does not use
  `csrf()`, `validator('form')`, `mount()` or the `css` helper of hono. What changes for an app: after the template
  update `pnpm install`.
- `@hono/node-server` from 2.1.3 to 2.1.6: two security advisories of level medium (GHSA-jpvv-r467-5p4w,
  GHSA-qv5m-9pm6-hqp3) made `osv-scanner` red. What changes for an app: after the template update `pnpm install`.
- `pnpm check:snapshot` no longer compares the two comment lines with the version of Postgres and pg_dump; a patch
  release of the Postgres image made CI red while the schema was the same. What changes for an app: nothing; the check
  still compares the full schema.

### Removed

- The effect test of the role gate (ADR 0091): the test afterwards on what a Bash command of a subagent changed, the
  open list, the shadow mode for the main session, `pnpm rolhek:overnemen` and the check on that list in the Stop hook,
  `pnpm pr:verify` and `pnpm pr:merge`; also the effect counters in `pnpm meting`. The test beforehand, the write access
  per role and the review by code owners stay; `rails/hooks/effect.mjs` stays as an empty shell until the call from
  `.claude/settings.json` is gone. What changes for an app: `generatoren` and `rolhekEffectHoofdsessie` in
  `.claude/gates.json` are no longer read and may go; the folder `rolhek-effect` in the git folder no longer has a
  purpose and may go; a write action by a subagent outside its role via an interpreter or its own script is no longer
  noticed locally, only in the review of the PR.
- The CI job `document-status` and the required check with that name (ADR 0089 point 5): the review by code owners on
  GitHub guards decisions on ADRs, specs and protected paths. What changes for an app: after the template update run
  `scripts/github-ruleset.sh <owner>/<repo>`; otherwise every PR waits for a check that no longer runs.
- The document guarding (ADR 0089 point 5, spec templateregime AC-7): the scripts `check-document-status`, `lane`,
  `diff-guard`, `agent-merge`, `document-status-lokaal`, `functional-ui-status` and `adr-herzien` in `scripts/kit/`, the
  jobs `diff-guard` and `agent-merge` in `guard.yml`, the pre-push step `document-status`, and in `check-docs` the
  revision check and the archive name rule. `pnpm pr:merge` no longer does a content test (size, bytes, binary files,
  job `agent-merge`, review comments, head of main in the PR, lesson reason) and keeps the mode `merge`, the head SHA,
  the required checks and a green `main`. What changes for an app: after the template update run
  `pnpm exec lefthook install`; the block `agentMerge` in `.claude/gates.json` is no longer read.

### Added

- Shared list query helpers (lesson #662, spec lijstpagina): `containsPattern()` (escapes `%`, `_` and `\` for `ilike`)
  and `decodeListCursor()` (decodes the cursor; a tampered cursor becomes `VALIDATION`, a bug in a key schema does not)
  in `src/core/api/route/list-query.ts`; `src/api/routes/accounts.ts` uses them. The ESLint rail `lijstquery` refuses in
  `src/api` an own copy or a direct import of `decodeCursor`/`encodeCursor`; `new:resource` refers to it. What changes
  for an app: a list route that had copied these helpers itself replaces them with the import from
  `#core/api/route/list-query.ts` (otherwise `pnpm lint` fails).

- Agent layer for integrations (ST-15, spec koppeling-agentlaag): skill `nieuwe-koppeling` (classifying on six traits,
  stopping at a value without a building block), section `koppelingen` in `node scripts/kit/feiten.mjs` (the app's
  registry and per trait which values are built), heading "Koppeling" in the spec template and a chapter in the golden
  path. Core: `integrationTraitCatalog()` and `integrations.defs`; the registry now freezes traits deeply. What changes
  for an app: a new spec gets the heading "Koppeling" (without an external service "n.v.t. — reden"); nothing else
  to do.

- Conditionally registered tests count as a skip (lesson #410, spec voorwaardelijke-tests): if an existing test file
  gets more tests inside `if`/`else`/`switch`/`catch`, after an early `return`/`throw`, after `&&`/`||`/`??` or a
  ternary, or `test` as a value (`ok ? test : test.skip`), then `testChangeRisk` returns `skip` (role gate and
  `check-document-status`: owner approval). Loops, new test files and existing conditional tests stay free. What
  changes for an app: nothing to do; a suite you put behind a condition now asks for approval like a skip.

- Safeguards visible (lesson #462, spec bewaking-zichtbaar): in a Claude Code session `node scripts/kit/feiten.mjs`
  reports `⚠ bewaking niet actief in deze sessie:` on stderr if the project hooks do not run (no recent measurement
  from the metrics hook) or the Bash sandbox does not shield (the folder above the repository is writable), also before
  a toolchain error (`scripts/kit/bewaking.mjs`). Stdout and exit code stay the same. What changes for an app: nothing
  to do; a cloud session without hooks now sees that the role gate and the sandbox are missing.

- `document-status` locally on `git push` (lesson #520, spec document-status-lokaal): the pre-push hook runs the same
  `scripts/kit/check-document-status.mjs` as the required CI check (`scripts/kit/document-status-lokaal.mjs`). A spec
  that is not in a commit before the first code or test blocks the push with the repair route; other rejections and a
  spec with `voorstel` in the wrong order give a warning. Only a push of the current branch at HEAD is checked; missing
  input (no `origin/main`, detached HEAD) fails open. What changes for an app: nothing to do; `git push` shows the same
  error that CI would otherwise only give later.

- Check for conflict markers (lesson #495): `pnpm ratchet` (so `gate:fast`, pre-push and CI) fails strictly on a line
  in a tracked text file that starts in column 1 with `<<<<<<<` or `>>>>>>>`, or on `=======`/`|||||||` between such
  markers (`scripts/kit/conflictmarkers.mjs`). A lone `=======` (setext heading) and indented markers do not count.
  What changes for an app: a forgotten marker in Markdown, YAML or JSON turns red; if a document needs to show markers,
  indent them.

- Key budget per sort order (spec lijstpagina, lesson #444): `defineListSearch` requires `cursorKeys`, per sort order
  the maximum length of each key part after the sort value (`MAX_TIMESTAMP_LENGTH`, `MAX_ID_LENGTH` or a limit from
  `limits.ts`), and throws on load if the cursor can become longer than `MAX_CURSOR_LENGTH`. Routes create the cursor
  with `search.encodeCursor(sort, parts)`. What changes for an app: every own `defineListSearch` gets `cursorKeys`
  (type error until then) and an own list route uses `search.encodeCursor` instead of the standalone `encodeCursor`.

- Lint rule `rails/negatieve-tabel` and helper `expectNegativeTable` (`test/support/negative-table.ts`, lesson #401):
  a table test that requires false per row (`test.each`/`it.each`/`describe.each`/`test.for`, also as a tagged
  template, with `toBe(false)`, `toBeFalsy()`, `not.toBe(true)` or `not.toBeTruthy()`) runs via
  `expectNegativeTable({ base, check, cases })`. That first proves that the base is true and requires per row that the
  change alters something, makes the outcome false and does not change the base itself. Existing tables are in
  `eslint-suppressions.json`. What changes for an app: a new negative table turns red; give a valid base and per row
  one changed condition.

- Lint rule `rails/afwezigheid` and helper `expectAbsent` (`test/support/absence.ts`, lesson #402): a negative regex
  assertion in a test (`.not.toMatch`, `expect.not.stringMatching`, `assert.doesNotMatch`) runs via
  `expectAbsent(tekst, patroon, { recognizes, allows })`, which first proves that the pattern recognizes every example
  and hits no allowed example. Existing cases are in `eslint-suppressions.json`. What changes for an app: a new
  `.not.toMatch` in a test turns red; name in `recognizes` every form and language variant that can be in the source.

- Metrics that steer (ADR 0070, spec `meting-stuurt`): "let op" from `pnpm leespad` only comes from the difference with
  the base (`git merge-base origin/main HEAD`; scenario at 1 KB growth, unit new above or grown 1 KB beyond it), the
  reading path counts the prescribed `feiten.mjs` calls and for `nieuwe-feature` the path rules, `pnpm meting --trend`
  reports only a real step (0.5 and 25 %), `ratchet` and `leespad` write to the summary of the CI job, and
  `check:roadmap` requires a recalibration line in `docs/roadmap-archief.md` if a PR closes a phase. When updating:
  `feiten.mjs specs --json` is by default `{ lijst, overig }` with only open specs (`--alle` gives the full list, as
  before), `adr` shows the ten newest accepted ones, `fase` five items under "Volgende" plus `overig`; "uit fase N" and
  `doorlopend` no longer give a phase.

- `check-docs` rule 12 (lesson #393): under "Hoe (geen norm)" in `.claude/rules/*.md` there is no norm word (`nooit`,
  `alleen`, `moet`, `altijd`, `verboden`, `verplicht`, `mag niet` and English counterparts; code spans and code blocks
  do not count). What changes for an app: an own rule with such a word under "Hoe" turns red; put the norm with an
  R-id in the rulebook, or describe without a norm word.

- `gebouwd` after the merge (spec `docs/specs/gebouwd-na-merge.md`, ADR 0062 point 4, lesson #314):
  `pnpm docs:status <spec>
  gebouwd --pr <n>` also works if PR n is already merged, also after a squash merge. Evidence: PR n went to `main` and
  the merge commit is in main, the spec in it unchanged at `goedgekeurd`, the required checks from main just before the
  merge green on the head of PR n, and a path outside `docs/` from the spec that PR n changed. A merged PR no longer
  goes through the route for an open PR.

- Catalogue checks for database operations (`db/tests/schrijfbaarheid.sql`, spec `database-schrijfbaarheid`, lesson
  #328): `pnpm test:db` detects mandatory insert fields without an available value and missing read policies on
  deletes by `app_definer`. Executed insert and delete probes prove trigger sources, row visibility and the
  preservation of protected rows; the checks do not change production grants or migrations.

- Spec and build in one PR (ADR 0062, spec `docs/specs/spec-en-bouw-in-een-pr.md`): the feature lane is the default
  for full work, with one or more specs, code, tests and docs. Only critical work (ADRs, auth and data isolation, the
  safeguards themselves, also `rails/hooks/**`; `kritiekPad` in `scripts/kit/lane.mjs`) goes first in a decision PR.
  Every spec gets a spec review and sits in a commit before the first code. `status: gebouwd # #<deze PR>` may go in
  the PR itself, without a status commit afterwards (lesson #314). `document-status` becomes a mandatory check in
  `scripts/github-ruleset.sh`: the owner applies the ruleset after the merge.

- `pnpm check:app-init` (spec `docs/specs/app-init-proef.md`, lesson #334; since ADR 0073 folded into
  `check:new-resource`, see "Changed"): runs `app:init` on a temporary copy and then the
  fast suite; mandatory CI check (`requiredChecks`, `scripts/github-ruleset.sh`: the owner applies the ruleset after
  the merge). The copy, cleanup and git env logic of `check:new-resource` now lives in `scripts/kit/proef-kopie.mjs`.
  
- Ubuntu 26.04 is supported next to 24.04 (#318). `scripts/doctor.sh` checks the version from `/etc/os-release`
  and fails on any other; the playbook (`docs/nieuwe-app.md`) then says: stop and ask the owner.

- Reviewer in UX mode (spec `docs/specs/ontwerp-overnemen.md`, part 5b): on a diff in the UI or `docs/ontwerp/`
  the reviewer, still read-only, looks at the UX screenshots at 375 and 1280 px and checks hierarchy, rhythm,
  consistency, states, 44 px, focus, text and the reference from `docs/ontwerp/<bron>.md`. Screenshots are made by an
  e2e with `uxScreenshot(page, testInfo, naam)` from `e2e/support/ux.ts` (skill `nieuw-scherm`, step 5).

- Adopting a design (spec `docs/specs/ontwerp-overnemen.md`, part 5a): skill `ontwerp-overnemen` translates a
  reference (HTML file, URL, image or nothing) into semantic tokens in `theme.css`, a mapping document
  `docs/ontwerp/<bron>.md` (template `docs/ontwerp/_template.md`) and variant proposals. The measuring script
  `node scripts/kit/ontwerp-meten.mjs <bron> --naam <naam> [--js] [--uit <map>]` makes screenshots at 375 and 1280 px
  and `stijlen.json` (colors in `oklch`, sizes in `rem`) in a folder ignored by git; JavaScript is off by default and
  external requests are blocked. Fonts are self-hosted as woff2 with a license (`docs/ui-kit-basics.md`).

- Tokens findable (part 3c): `node scripts/kit/feiten.mjs tokens` (also `--json`) shows per group (color, typography,
  density, layers, motion) the class, the default, the app value from `theme.css` and `bestand:regel`; unknown names in
  `theme.css` are listed under `onbekend`. On `/design-system` the section "Tokens" holds the new catalogue components
  `TokenSwatch` and `TypeSample` (`src/web/ui`, only for the catalogue).

- Semantic tokens for typography and density (spec `docs/specs/semantische-tokens.md`, part 3a): font family,
  text scale, weight, `--density-space` and `--density-control` in `semantic.css`, to be overridden in `theme.css`
  (`docs/ui-kit-basics.md`, "Thema en tokens"). `--control-h` stays at least 44 px. When updating: `text-xs`,
  `text-3xl` and larger, `font-bold`, `font-light`, `font-thin` and `font-serif` no longer exist; replace your own use.

- Semantic tokens for status, layers and motion (part 3b): `--success`/`--warning` with foreground, `--layer-*`
  (`z-sticky` … `z-toast`) and `--motion-*` (`duration-fast`/`-normal`, `ease-standard`/`-out`); `StatusBadge` and
  `Notice` get the tones `success` and `warning` (`docs/ui-kit-basics.md`, "Thema en tokens"). When updating:
  `ease-in` and `ease-in-out` no longer exist; replace bare `z-<getal>`/`duration-<getal>` with the tokens.

- Rail `rails/klassen` (spec `docs/specs/klassenrail.md`): in `src/web/features` and `src/web/routes`, `className` is
  a plain string with only layout utilities; color, typography, arbitrary values, `!`, `dark:` and `style` give a
  lint error that points to `Text`/`Heading`/`Stack`/`Inline`. When updating: move your own style classes out of
  screens into a component or variant in `src/web/ui`.

- Typography and layout components `Text`, `Heading`, `Stack` and `Inline` in the kit (spec
  `docs/specs/typografie-en-layout.md`, usage in `docs/ui-kit-basics.md`). `Section` uses `Heading`; the session table
  and the account list now take their typography from `Text` instead of utility classes.

- Developer conveniences in the workflow: on a feature branch SessionStart shows the open PR with checks and review
  status; the Stop hook reminds once about docs drift; after an edited migration the hint `pnpm db:generate` follows;
  pre-push warns when behind `origin/main`; a commit-msg hook enforces conventional commits; Claude Code gives a
  notification when it waits (Notification hook; WSL2 via `powershell.exe`, otherwise `notify-send`; off with
  `KIT_MELDING=uit`) and gets a status line (framework §8, `rails/hooks/lib/{werkstraat,melding,statusregel}.mjs`).
  When updating: run `pnpm exec lefthook install` for the commit-msg hook.
- Learning loop from app to template (ADR 0059, spec `docs/specs/leerlus.md`): a generic lesson from an app goes as an
  issue with label `leerpunt` to the template repo, via the form `.github/ISSUE_TEMPLATE/leerpunt.yml` and the lesson
  step in the skill `opleveren` (cleanup, step 8). Per blocking finding the reviewer marks `Leerpunt: ja (<soort>)` or
  `nee`. The role gate lets the main session run `gh issue create` without a prompt only towards
  `onderhoud.repository` with exactly one `--label leerpunt` (otherwise ask); subagents get deny on writing `gh issue`
  commands. The owner creates the label and triages. The role gate reads the gh subcommand the way gh itself does
  (option values skipped): `gh issue new` counts as `create`, and read commands such as `gh issue list --search create`
  no longer get a deny.

- Browser smoke of the production SPA: the CI job `image` opens `/` and `/admin/accounts` from the built image in
  Chromium, without a database. That proves that the bundle loads and that the router and the error screen render; the
  smoke fails on a CSP violation, an uncaught JS error, a failed asset or a `console.error` outside failed `/api/`
  requests and the server error caught by the ErrorBoundary (`ApiError` with status ≥ 500).
  A crash in one specific screen (for example login) falls outside it (`e2e/prod-spa.smoke.spec.ts`,
  `playwright.smoke.config.ts`). Locally with `SMOKE_BROWSER=1 scripts/check-image.sh <image>` after `pnpm install`;
  without that variable the script does the same as before. The regular e2e (`playwright.config.ts`) skips
  `*.smoke.spec.ts`. The smoke container reads only a temporary projection of smoke sources and configuration, with
  dependencies separately read-only. Private files and Git metadata stay outside it; symlink sources are refused and
  the projection is cleaned up on errors too (`docs/operations/runner-invoer.md`).

- DateInput keeps the native calendar when `showPicker` is missing or refused. The extra calendar button appears
  when a showPicker function is available; a refused call restores the native indicator and keeps value and focus.

- The fast gate runs lint and tests one after the other when memory is low. All existing checks and
  failure conditions still apply; with enough memory the three parallel lanes remain available.
  Low means less than 6 GiB available, on macOS a host with at most 8 GiB;
  `GATE_WEINIG_GEHEUGEN=1|0` decides for the host (`scripts/kit/geheugen.mjs`).
- The same memory limit caps browser workers to one when space is low; otherwise half of the CPUs, at most four.
  A runner with 4 vCPU therefore runs two instead of four workers.
  The full e2e suite, accessibility checks and timeouts still apply.

- The developer's Stop feedback also checks code the branch has already committed (clean worktree), respects
  `stop_hook_active` and shows its own part of the output per red check (`rails/hooks/lib/werkstraat.mjs`).
- `check-docs` also catches an open question with `⚠️`, in capitals and without a bullet, and refuses a
  `.md` file in `docs/adr/` that is not named `NNNN-slug.md` (README.md and `_` templates excepted). When updating:
  rename a deviating ADR file.

- The facts command loads the UI catalogue only when component information is asked for. Targeted questions about
  gates, ADRs, specs, migrations, routes, permissions, error codes and phase start without loading the TypeScript
  compiler.

- The SQL feature lane allows only one migration with one owner table following the generator pattern. Owner
  policies, ENABLE/FORCE RLS and grants are checked explicitly; quoted object names, broad write grants, multiple
  tables and invalid retention orders go to the framework lane. Deviating SQL stays possible via the existing heavier
  review route (`scripts/kit/lane.mjs`, `docs/operations/agent-doorloop.md`).

- `check-core` refuses an older core via a trusted template or app main merge, also with reversed parents.
  Git history determines which template versions have already been imported; no extra version registry is added.
  A valid newer update and a merge without a core change stay allowed (`scripts/kit/check-core.mjs`).

- The role gate refuses PR creation and writing GitHub API commands by subagents. Broad formatting asks for
  explicit owner approval via the main session; the automatic permission for `pnpm format` is removed.
  The Git path check recognises `--target-directory` and refuses opaque ref mutations via `git update-ref --stdin`.
  For every role, `env -S`, git aliases with `!` or via `--config-env`, xargs/find `-exec` with `gh` and
  `pr merge` without a recognisable `gh` are also closed (`rails/hooks/lib/rolhek.mjs:516`, `:589`, `:779`, `:985`).
  Use `git commit -F <bestand>` and `gh pr create --body-file <bestand>` instead of `$(…)`/heredoc in the message.
  Also closed: `env -S` after option values (`-u NAAM`, `-C MAP`) or in a cluster (`-vS`), `pr review … --approve`
  without a recognisable `gh`, and xargs/find `-exec` with a wrapper (`env`, `nice`, `timeout` …), a shell or `git`.
  The role gate now also refuses an argument with `pr merge` (also `grep 'pr merge'`) for the main session; use
  `-F`/`--body-file`. With a bare `gh` in the text, `pr review` is closed for every role, also without `--approve` and
  behind a wrapper (`env -i gh pr review …`, `setsid`, `timeout`); `-a` also counts at the front of a cluster (`-ab`,
  `-aF`). Still open for the main session: wrappers with options before gh (label, `@file`, `gh alias`) and xargs
  option values (`docs/roadmap.md`).
  An empty word before the gh group (`gh "" api …`) no longer hides the subcommand (`rails/hooks/lib/rolhek.mjs:1269`).

- The roadmap archive falls under the protected gate paths and CODEOWNERS, also on deletion or renaming away.

- Document checks guard ADR numbers in active files, the archive and the deletion history, also when main has moved
  on since branching off. The historical duplicate 0039 gives no exemption for new duplicates. Supersession chains may
  not contain cycles; the decision lane validates the full decision registry. Numbered open questions and incorrect
  source examples now also block an approved spec.

- The initialisation tests also check the real README, CHANGELOG, app names, CODEOWNERS and gate configuration. The
  trial keeps working after initialisation of the checkout and detects incompatible changes to the template input.

- The resource generator also asks for a second create sample for real cursor pagination. The security suite refuses
  a missing sample and equal create IDs. Resource metadata picks the allowed role for A and B, including admin with
  MFA. When updating: give every line in `test/security/resources.ts` a `sample.createTweede` (otherwise `pnpm test:db`
  is red) and a `rol` if the resource is not for `user` (default `user`).

- The component skill points to the mandatory catalogue coverage for all components and finite variants. The old
  instruction to make an exception in the check script has been removed; that option does not exist.

- The test runner sees a temporary selection of source files instead of the whole worktree. Private files and
  Git metadata stay outside it; symlink detours are refused. Worktrees each get their own test project name.

- `withUser()` distinguishes a confirmed commit, a confirmed rollback and an unknown outcome via the optional
  `onTransactionOutcome`. On a lost COMMIT confirmation the connection is destroyed and route cleanup does not roll
  back committed data. Only a confirmed rollback allows compensation, also for actions registered late. Recovery and
  the consequences for your own `WithUser` implementations are in `docs/operations/transactie-uitkomsten.md`.

- Idle database and readiness pool errors also use the safe log metadata. SQL, personal data, detail and cause
  are no longer taken over from the error message; SQLSTATE and the fixed warning stay usable. A logging error
  does not end the process.

- Optional MFA enrolment within an existing session does not refresh the last-login history. The first mandatory
  MFA enrolment of an admin still completes their login.

- The spec skeleton of `pnpm new:resource` follows `docs/specs/_template.md`: the section "Kopieer de vorm van"
  (reference to `src/api/routes/accounts.ts`) and an `OV-1 ⚠ open` line under "Open vragen", so that a generated
  proposal cannot pass as a decision unnoticed (`scripts/kit/templates/spec.md.tmpl`). The status stays `voorstel`.

- The role gate now computes runner trust (`trustedRunner`, a few git calls) only when a Bash command is an
  automatic runner, and at most once per hook call; the decision stays fail-closed (`rails/hooks/rolhek.mjs`,
  `rails/hooks/lib/rolhek.mjs`).

- The skill `security-review` runs as a separate, read-only `reviewer` subagent (`context: fork`, `agent: reviewer`;
  read-only via the agent's tool list and the role gate) and has extra checkpoints for MFA and session strength,
  IDOR, audit lines, rate limits and token flows (`.claude/skills/security-review/SKILL.md`,
  `test/rails/security-review-skill.test.ts`).

- Unexpected errors in `createApp` and the route cleanup are logged via `logUnexpectedError()`
  (`src/core/api/http/safe-error-log.ts`) with only requestId, route, errorClass, code and label.
  The error object itself (message, SQL, parameters, detail, stack, cause) no longer goes to the log; see framework §6.
  For an app: the log line on stderr has a new shape; whoever searched on the error message no longer finds it; search
  on requestId. Not covered: Better Auth's own error log under `/api/auth/*`.

- For CodeQL, CI evidence also checks the separate result check of GitHub Advanced Security on the same commit.
  A passing analysis job with a finding, or a result that is still missing, is no longer accepted as green delivery
  or build evidence.

- Functional UI changes to existing components in the template can go with `scope: functionele-ui` in their
  mini spec, code, tests and user docs in one PR (ADR 0056). No prior source code mandate; green checks and
  owner review stay required. Other core, auth, dependencies, agent instructions and safeguards keep their existing
  route.

- Spec discipline: `check-docs` refuses a list item with `⚠ open` in "Open vragen" (also a heading such as "Open vragen
  voor de eigenaar") of an approved or built spec (`docs:<spec>:open-vraag`) and a non-existing path (a `:regel` or
  `:van-tot` after it does not count) in "Kopieer de vorm van" when proposed or approved (`docs:<spec>:vorm`;
  `scripts/kit/check-docs.mjs`). Both sections are in `_template.md` and `_mini.md` (no mandatory mini heading); the
  architect and the spec skill have a closing check, the reviewer a spec review mode before the decision PR, or for a
  mini spec before building (framework §8 step 1); the closing check runs `pnpm ratchet`, and `opleveren` ends with the
  question of what the template, the golden path or a check must learn. When updating: in your own specs replace
  `⚠ open` with a decision or recommendation before `goedgekeurd`.

- Last fully successful login in the account list, and separate deactivate/activate next to block/unblock
  (ADR 0052). Both measures keep the data, revoke access immediately and are independently reversible.
  Restoring does not make old sessions and MFA challenges valid again; the last usable admin stays protected.

- Generic security suite (spec `docs/specs/security-suite.md`): `test/security/` checks every route from the registry
  (permissions per role, error shape) and every owner table from `test/security/resources.ts` (A against B, spoof),
  and `db/tests/security.sql` pins C1–C3 for every table and policy; runs in `pnpm test:db`. `pnpm new:resource` now
  prints the declaration for `test/security/resources.ts`, with the samples as `INVULLEN`
  (`scripts/kit/new-resource.mjs`). When updating: declare every route and owner table of your own in
  `test/security/resources.ts`, otherwise `pnpm test:db` is red.
- On the login screen the user can show the password and hide it again with an accessible toggle. The entered value
  is kept; after a reload the field is hidden again (`src/web/features/login/login-page.tsx`,
  `docs/ui-input-utilities.md`).
- Retention catalogue `app.retention` with `app.retention_cutoff()` (migration `20261019120000_retention.sql`): every
  table in `public` and `app` gets a term, and an invariant guards that. Expired rows in `app.audit_log` (older than
  1 year) and `app.rate_limits` may be deleted by `app_definer`; update and truncate on the audit log stay refused.
  When updating: a new table of your own needs a row in `app.retention`.
- `pnpm new:resource` now registers the new table in the retention catalogue `app.retention` (migration template);
  the feature lane allows that row and the temporary FORCE toggle (the last toggle must be `force`). When updating:
  existing migrations of your own for new tables need a row in `app.retention` (see
  `scripts/kit/templates/migratie.sql.tmpl`).
- The schema generator (`pnpm db:generate`) now also supports the column types `regclass` (as `text`) and `interval`;
  other unknown types still fail (`scripts/db/schema-source.mjs`).
- **Own job `document-status` in `guard.yml` (ADR 0031 PR 2, decision 1).** `check-document-status` no longer runs as
  a step of `diff-guard` but as a separate job with its own name in the check list and an
  `::error title=document-status::` annotation; `NIET_VERPLICHT` in `test/scripts/github-ruleset.test.ts` contains the
  new job and `test/scripts/guard-workflow.test.ts` guards the safety steps of both jobs. `document-status` is in
  `requiredChecks` (`.claude/decisions.json`), so that `pnpm pr:verify` sees a red document status; the owner showed
  with `gh api` that the check run of `pull_request_target` sits on the head SHA of the PR with app id 15368
  (PR #202: `2f4388b`). The build evidence therefore also demands `document-status` on the source SHA (ADR 0031,
  "Gevolg voor gebouwd").
- **Feature lane and mini spec (ADR 0029 points 1–3, 5 and 7).** `docs/specs/_mini.md` is the short template for a
  route, permission or new table (`sjabloon: mini`); `check-docs` demands the fixed headings
  (`docs:<spec>:sjabloon`). `check-document-status` accepts a status transition in the PR itself only in a recognised
  lane (`scripts/kit/lane.mjs`: mini spec without `src/core`, `voorReview` paths, ADR or a changed existing
  test/migration (scope wider than the letter of point 6: docs, CHANGELOG and the schema snapshot may change along),
  or a decision with at most its record) and when the status commit changes only status lines, no content comes after
  the status and the committer is GitHub web-flow. A new migration must be a new table (`migratieOvertreding`), a
  renamed spec with an owner status on main does not count as new, and the record in the framework lane may only be
  its own record. Every other case stays on the strict route (record on main). Explanation in
  `docs/operations/agent-doorloop.md`.
- **Maintenance mode for template work (ADR 0033 points 2–4).** `.claude/gates.json` gets
  `onderhoud: { "repository": "BramLambertJansen/template" }` and `altijdVragen`. If `origin` is that repository (case
  insensitive) and the configuration comes from the trusted base, then a `voorReview` path is only a notice for the
  main session and the developer ("noem het in de PR"), except `altijdVragen` (`.github/**`, `.claude/hooks/**`,
  `.claude/settings.json`, `.claude/gates.json`, `.claude/decisions.json`, `package.json`, `pnpm-lock.yaml`). The Edit
  rules in `ask` of `.claude/settings.json` are now exactly `altijdVragen` (`check-docs` guards that, and the shape of
  `onderhoud`); outside the mode the role gate itself asks on `voorReview`. **Trusted base from the anchor:** within a
  hook the role gate, the registry and the runner check read their configuration from the anchor of the stub loader
  (`RAILS_ANKER`), with hash checks of commit, trees and blob (`rails/hooks/lib/objecten.mjs`); a redirected local
  `origin/main` no longer counts, and without a checked `.claude/gates.json` the role gate fails closed. What changes
  for an app: nothing about the strictness (another `origin`, so no maintenance mode); without prompt rules on most
  `voorReview` paths the role gate asks there itself. **New for every role:** writing in a `.git` folder (remote URL,
  refs, objects) with Edit/Write or with Bash (`sed -i`, redirect, `cp`, `tee`, `dd`, `mv`, `rm`, `ln`) is always a
  deny, also in maintenance mode (`test/hooks/rolhek-git-map.test.ts`). `pnpm app:init` removes `onderhoud` from
  `.claude/gates.json` of a new app and refuses if that line can no longer be found. The shape check of `onderhoud`
  lives in one place (`onderhoudVan` in `rails/hooks/lib/rolhek.mjs`, also used by `check-docs`). What the owner must
  do: nothing.

- Shared Claude Code settings: `acceptEdits` as the default mode and pre-allowed fast checks, feature branch pushes
  and GitHub commands (`.claude/settings.json:4`, ADR 0034). Taken over from owner commit `4d6c0ab` on the current
  `main`.

- **Hooks run from `main` (ADR 0033 point 1).** The hook source code moves from `.claude/hooks/` to `rails/hooks/`
  (entries and `lib/`); `.claude/hooks/{rolhek,werkstraat,meting}.mjs` are stubs that run the version of `main` on the
  remote via `.claude/hooks/laden.mjs`. The anchor (`git ls-remote origin refs/heads/main`, refreshed at the start of
  a session) and the cache per tree oid live in `.claude/hooks/.cache/` (ignored by git, not writable for the
  sandbox); the cache is checked against the blob hashes before every run and git runs without replace objects. A
  hook change on a branch only works after the merge; a redirected local `origin/main` does not count. The role gate
  and the workflow fail closed, the metrics hook fails open. `rails/**` is a gate path and a `voorReview` path
  (CODEOWNERS, `ask`, `*secret*` read refusal); scripts and tests import from `rails/hooks/lib/`. What changes for an
  app: after the template merge the app runs the hooks of its own remote `main`; your own changes in
  `.claude/hooks/lib/` move along to `rails/hooks/lib/`. What the owner must do: nothing; the first session after the
  merge records the anchor (network needed).

- Fewer prompts on gate paths (ADR 0029 points 8, 9 and 18): `.claude/gates.json` knows `voorReview`, the gates with
  effect before review (scripts, CI, hooks, instructions, dependencies, environment, check configs). Only there does
  the role gate ask the main session and refuse the developer; on another gate path (`docs/adr/`, `docs/roadmap.md`,
  `src/core/` in the template, `src/api/{kit,server,env}.ts`, `deploy/`, …) it reports "noem het in de PR". The Edit
  rules in `ask` equal `voorReview` (`check-docs`); CODEOWNERS stays `gates` + `jsonGates`. `src/api/app.ts` and
  `src/shared/permissions.ts` are no longer a gate; `pnpm new:resource` writes them itself. The role gate reads the
  list from origin/main, so the relaxation only works after the merge. What changes for an app: fewer prompts; the
  owner sees a new permission or route in the risk overview of the diff guard.
- Readable preflight for a session without a toolchain: `node scripts/kit/feiten.mjs` (and with it the SessionStart
  hook) reports one line `✗ toolchain ontbreekt: …` when Node falls outside the version from `mise.toml` or the
  install is incomplete (`node_modules/.modules.yaml` or `typescript` missing), instead of a stack trace
  (`scripts/kit/toolchain.mjs`). `scripts/cloud-setup.sh` gives a diagnosis on a failed network step (curl of mise,
  `mise install`, `pnpm install`) (network access Trusted, proxy). `docs/ENVIRONMENT.md` describes the requirements at
  the start of a session, the write boundary of the Bash sandbox on `.claude/` and the imposed branch name. What
  changes for an app: nothing.
- Environment pinned in code: `scripts/cloud-setup.sh` now also installs `bubblewrap` and `socat` (idempotent, needed
  for the Bash sandbox) and `docs/ENVIRONMENT.md` describes the setup. The environment script only needs to be
  `bash scripts/cloud-setup.sh`. What changes for an app: nothing. What the owner must do: replace the setup script
  of the environment with that one line.
- Faster decision route (ADR 0029, accepted; supersedes ADR 0023): principles P1–P7 (ADR 0029; P1, P3, P4 and P6 in
  short in `docs/framework.md` §1), ADR threshold A1–A4, mini spec and feature lane as a decision; the roadmap has the
  structure Now/Next/Parked, enforced by `check:roadmap` (#162, #164). Inventory against the principles:
  `docs/reviews/2026-10-15-principes-inventaris.md` (#158–#161).
- `check:roadmap` blocks checkmarks and built specs without evidence (#127).
- Audit log of admin actions (ADR 0021, spec `audit-log`): table `app.audit_log` with a guard trigger, writers
  `app.audit` and `app.audit_account_action`, `ctx.audit` and the server's `requestId` in `withUser()`; inviting,
  re-inviting, role change and blocking write a line (#128).
- UI kit: Checkbox, RadioGroup, Textarea, StatusBadge, EmptyState, `busy` on Button and DropdownMenu and the matching
  form fields (#145); catalogue examples that are findable and inspectable, with state examples (#146); searchable
  Combobox, Accordion, List and DescriptionList (#150).

- Risk overview in `diff-guard` (new, changed or renamed migrations, permission keys, new dependencies, new routes by
  method and path or contract, and every text change in a contract file under `src/shared/contracts/**` (any file type,
  also only comments, formatting or whitespace; only a byte-identical file yields nothing) with the `permission:` lines
  from the raw text, old → new where unambiguous, otherwise "controleer permissie met de hand"; limits: deleted files, a
  rename out of `contracts/` (a rename into `contracts/` counts as new), `*.spec.*` files and permission values from a
  file outside `src/shared/contracts/**`; purely textual); `check-docs` checks the AC traceability of built specs; the
  metrics hook stores the mode and `pnpm meting` shows prompts per mode; `check:roadmap` R1 also counts indented open
  items.

- Metrics per session and branch (ADR 0029 point 12): metrics hook `.claude/hooks/meting.mjs` (observe-only, fail-open,
  only counts and keys in `<git common dir>/agent-meting/` or `METING_DIR`; outside a repo nothing) on the permission,
  tool, prompt and stop events in `.claude/settings.json` (row in `docs/framework.md` §8), and `pnpm meting`
  (`scripts/kit/meting.mjs`, `--json`, `--sessie`, `--branch`) with prompts per path or command prefix, refusals, turns,
  owner messages, pushes and CI rounds (`gh run list` per branch, `METING_GH`/`METING_GH_TIMEOUT_MS`; on an error
  `onbekend`).

- Strict ADR status line (ADR 0031 decision 4): `document-status` fails when a new or changed ADR status line carries
  anything after the status value other than `(JJJJ-MM-DD)`, `#<nr>` or a link `[NNNN]` with target `NNNN-<slug>.md` to
  an existing ADR (`statusregelOvertreding` in `.claude/hooks/lib/document-state.mjs`). Unchanged lines on main stay
  valid; specs are outside its scope. What changes for an app: an own ADR with free text on a new status line turns red;
  put that text in the body.
- Transition text in `diff-guard` (ADR 0031, PR 1): the summary for the outcome `overgang` explains that a label and a
  review are not asked for and that the owner merges themselves; new section "Gate-PR in de overgang" in
  `docs/operations/agent-doorloop.md`.

- Skill `opleveren` (ADR 0030, PR 1): CI loop until green with `pnpm pr:verify <nr> --watch` and fixed reasons to stop,
  and cleanup after the merge (`main` fast-forward, local and remote branch removed). The role gate refuses
  `git branch -d/-D` of `main`. The merge stays with the owner; an agent mode follows in PR 2.

- Task mandate follow-up (spec `taakmandaat-vervolg`): within a task mandate only the checkbox of the roadmap item of
  the own spec may change along, `pnpm docs:status <spec> gebouwd --pr <nummer> --roadmap` sets status and checkbox
  together, a spec moving to `gebouwd` has one form of evidence (`status: gebouwd # #<PR>; gevalideerd: <sha>`) and
  `scripts/runner.sh` refuses ignored and unsafe host paths.

- Task-bound framework development and evidence-bound ADR/spec status administration (ADR 0027), with checks from main.
  The agent takes care of safe runner checks, collects CI evidence and can mark documentation PRs administratively;
  decisions on content and the merge stay with the owner.

- `check-docs` refuses two ADRs with the same number. The ADR about the full UI catalogue is renumbered to 0028
  (ADR 0027 is the task mandate). `PageHeader` has its own `preview` prop next to `documentTitle`.

- A React web app and a Hono API with a separate core and app layer.
- Sign-in, invitations and two-factor authentication with Better Auth. Admins can view accounts, change roles and resend
  invitations.
- Postgres migrations, row-level security and tests for data access.
- A UI kit with a component catalogue, forms, confirmation dialogs and accessible navigation.
- A local environment with Postgres and Mailpit, install and diagnostic commands and demo accounts.
- A resource generator that first creates a feature spec and, after approval, an implementation skeleton. The handlers
  still have to be filled in. The generated list has search and sorting in the URL.
- A setup playbook and rename script for new apps. Template updates use merge commits to keep the history.
- Request logging, health and readiness routes, graceful shutdown and a container image for the web app and API.
- Checks for code quality, architecture, migrations, database and screen behaviour, vulnerabilities and secrets, locally
  and in GitHub Actions.
- Blocking and unblocking accounts (ADR 0026): a blocked account is signed out everywhere at once and cannot sign in;
  the last countable admin cannot be blocked.
- Toasts in the base kit: `useToast().success/error` with a `Toaster` in the AppShell, announced politely on success and
  immediately on an error. `ToastProvider` is in `src/web/main.tsx`; without a provider `useToast` throws. A toast only
  appears where a `Toaster` is (the AppShell), so not on screens in `CenteredCard`.
- Worked-out roadmap tasks for the further development of the starter.

### Changed

- GitHub guards who decides, step 2a (ADR 0089, spec templateregime AC-2, AC-3, AC-8, AC-10):
  `scripts/github-ruleset.sh` requires review by a code owner with 0 approvals and reads the required checks from
  `requiredChecks` in `.claude/decisions.json`; the option `--bypass-beheerder` gives the admin role a bypass only
  through pull requests. `.github/CODEOWNERS` is generated from the path table
  (`node scripts/kit/codeowners.mjs --schrijf`): everything belongs to the owner, except the paths with decision
  `agent`; `check-docs` requires the file to equal the derivation for the first handle from `goedkeurders` (key
  `docs:spiegel:codeowners`). `check-core` guards `docs/template/` besides `src/core/` and names the zone in every
  message. `pnpm app:init --owner <handle>` sets the handle in `goedkeurders` and generates `CODEOWNERS` from it (no
  more text replacement). What changes for an app: a PR that touches a path with a code owner asks for the approval of
  the owner, and an app PR that changes `docs/template/` outside a template merge is red. What the owner must do: for a
  new app nothing extra (`app:init` handles the handle); an existing app, after the template update, sets `goedkeurders`
  in `.claude/gates.json` to its own handle and runs `node scripts/kit/codeowners.mjs --schrijf`; then runs
  `scripts/github-ruleset.sh <owner>/<repo>` again, with `--bypass-beheerder` only once the token of the owner is out of
  the agent environment. The script then itself asks GitHub for the errors in `CODEOWNERS`; if it refuses, put an
  account with write access in `goedkeurders`, generate `CODEOWNERS` again, merge that and run the script once more.

- Tests by capability (lesson #607, ADR 0088, spec tests-naar-vermogen): a test that starts the cage skips where the
  cage cannot start (for example in the Claude Code sandbox) and nowhere else. The global setup `test/setup/vermogen.ts`
  runs the trial once per run; locally `test/setup/skip-reporter.ts` prints one line `⚠ overgeslagen: <n> tests, …`,
  which `gate:fast` also shows under a green gate. In CI every skipped or todo test in `unit` and `web` is red, and the
  setup fails when the cage is missing. Measured in the sandbox: `pnpm test:unit` exit 0 with 381 of 10,688 tests
  skipped, where before 382 tests failed and the pre-push hook refused every push by an agent. What changes for an app:
  locally green with the `⚠` line is no evidence for the cage, role gate and effect tests (only CI is); a new test that
  needs the cage gets the skip rule from `docs/operations/testuitvoering.md`, and an own `test.skip`/`test.todo` makes
  CI red.

- Spec archive and one form for `gebouwd` (ADR 0080, spec specarchief-en-bouwvorm): a withdrawn spec moves byte-equal to
  `docs/specs/archief/` (unchangeable, like the ADR archive; role gate, effect test and `check-document-status`); links
  resolve as for ADRs and a name from the archive does not come back (`check-docs`). A built spec stays alive: a
  decision PR adds an AC as `- **<ns>/AC-n** (nog niet gebouwd)` and the build PR removes the marker; an AC id of a spec
  with an owner status does not disappear, and such a spec only leaves `docs/specs/` through `vervallen` to the archive.
  `gebouwd` has one form, `gebouwd # #<PR>`: `pnpm docs:status` writes it also after the merge (the guard fetches the
  head from GitHub) and for an open PR without check runs. What changes for an app: `check-docs` refuses a status line
  with `; gevalideerd: <sha>` in `docs/specs/`; remove that part (one line per spec, green without a GitHub call).

- One path table (ADR 0079, spec padtabel): `.claude/gates.json` describes per glob in `paden` the write level (`gate`,
  `voorReview`, `altijdVragen`) and the decision (`agent`, `eigenaar`, `besluit-pr`); per column the strictest matching
  row wins. The role gate, diff-guard, lane, agent merge, `pnpm pr:merge` and check-docs derive the old lists from it
  (`rails/hooks/lib/padtabel.mjs`); `KRITIEK` in `scripts/kit/lane.mjs` is dropped.
  `node scripts/kit/feiten.mjs pad <pad>` shows the level with the globs that supply it. check-docs requires consistency
  (altijdVragen ⇒ besluit-pr, write ≥ gate ⇒ not agent), no duplicate, `!` or empty row, and a floor (`.github/**`,
  `.claude/hooks/**`, `.claude/settings.json`, `.claude/gates.json`, `.claude/decisions.json`, `package.json`,
  `pnpm-lock.yaml`: altijdVragen and besluit-pr). `.claude/decisions.json` keeps only `version` and `requiredChecks`.
  What changes for an app: at the template merge, convert `gates`, `voorReview`, `altijdVragen`, `agentMerge.toegestaan`
  and `agentMerge.kritiek` into rows in `paden` (the old form is red in check-docs, hooks and scripts still read it),
  add CODEOWNERS lines for the floor paths that are now their own gates, and remove the records from `decisions.json`.

- CI runs `gate:fast`, `check:new-resource` and `gate:slow (ui:check)` in shards side by side (ADR 0076, spec
  `ci-in-delen`): the fast suite in `checks`, `test-1` and `test-2`, the e2e suite in two halves. Summary jobs keep the
  mandatory names, so the ruleset does not change. New: `pnpm gate:fast --deel <naam>`, `pnpm check:new-resource --deel
  <naam>` and `UI_DEEL` for `ui:check`; without a shard choice everything runs. What
  changes for an app: nothing in the ruleset; a red result shows up in the shard where it occurred.

- Agent merge has a byte limit next to the line limit (ADR 0069 point 3, spec `docs/specs/agent-merge-bytegrens.md`):
  above `agentMerge.maxBytes` changed bytes (40000) the verdict is `nee`, so that a few very long lines do not get
  around the size limit. The diff-guard counts with `git diff -U0`, `pnpm pr:merge` on the REST patch; both fail closed
  on an unreadable or truncated count. An app without `agentMerge.maxBytes` gets no agent merge (see When updating).

- One trial copy per PR (ADR 0073, spec `een-proefkopie`): in the template `check:new-resource` runs, in one copy, first
  `app:init`, then `new:resource` and the fast suite once; in an app only the generator and the suite. `check:app-init`
  is no longer a required check (`requiredChecks`, `scripts/github-ruleset.sh`), and the job and the script
  `pnpm check:app-init` are gone; `scripts/kit/check-app-init.mjs` only supplies `draaiProef` now. What changes for an
  app: `check:new-resource` now also fails on a missing `node_modules` or `.claude/gates.json`, instead of passing
  silently. See "When updating".

- The role gate fails closed on every failure (ADR 0045 point 3, spec `rolhek-dicht-bij-storing`): `onFailure: "block"`
  on its PreToolUse hook in `.claude/settings.json`, so a crash, a timeout or invalid output also stops the call.
  Requires Claude Code 2.1.295 or newer; `scripts/doctor.sh` and `werkstraat session-start` report an older version.
  What changes for an app: update Claude Code; if the role gate falters, writing, Bash and MCP stand still until it
  works again (`docs/operations/agent-doorloop.md`).

- Temporary test folders (lesson #396): every Vitest run gets one root folder `vitest-run-*` under the tmpdir of the
  caller (`test/setup/tmp-root.ts`); `os.tmpdir()` in tests and child processes points there and the folder is removed
  after the run. A test that forgets to clean up its own folder no longer fills up `/tmp`.

- The task mandate is withdrawn (ADR 0063 point 5, spec `docs/specs/compacte-kennisbasis-rails.md` AC-14/15/18): a
  record in `.claude/decisions.json` no longer gives write access or a status. `pnpm docs:decision` and
  `scripts/kit/document-decision.mjs` are gone; `pnpm docs:status` only sets `gebouwd` now; an owner status comes
  through a decision PR (without `.claude/decisions.json`) or the feature lane. Protected paths give per role the same
  outcome as before without a record; `check-document-status` no longer knows a mandate scope.
- The gate label `gate-wijziging` is withdrawn (ADR 0063 point 6, spec `docs/specs/compacte-kennisbasis-rails.md`
  AC-16/17): the diff-guard only asks for an approval by a non-author on the head SHA (or gives `overgang`),
  `pnpm pr:label-gate` and `scripts/kit/pr-gate-label.mjs` are gone, guard no longer runs on `labeled`/`unlabeled`
  (after an approval: Re-run), and the role gate refuses for every role every label on `gh pr create`/`new`/`edit` and
  `gh issue edit`, also with the option before the action (R-ROLE-08). Read filters such as `gh pr list --label x` and
  the lesson form of `gh issue create` stay.
- New work starts from a fresh main: the role gate refuses for every role a new branch (`git switch -c`, `checkout -b`,
  `git branch <naam>`, `worktree add -b`) unless the command has the form
  `git fetch origin main && git switch -c <naam> origin/main` (`rails/hooks/lib/verse-main.mjs`,
  `docs/operations/agent-doorloop.md`). This also applies in every app; an existing app gets it with the next template
  update. The SessionStart message on `main` names that start form, and the template update instruction in
  `docs/nieuwe-app.md` follows it.

- Starting a new app can also be followed without technical knowledge: `START-NIEUWE-APP.md` has a section Begeleiding
  (one owner task at a time, with what you see and how you report that it worked) and one-time Windows steps to install
  Ubuntu and Claude Code. The playbook (`docs/nieuwe-app.md`) makes new app repos public by default (for now; private
  requires Pro/Team and paid code scanning) and ends with an opening task for the new session in the app folder instead
  of feature work in the setup session.

- Subagents lose GraphQL and every writing gh call. The role gate lets them only read at GitHub:
  `gh pr view/diff/checks/list/status`, `gh run view/list/watch`, `gh issue view/list`, `gh repo view` and `gh api` REST
  GET with only `--jq`, `--paginate`, `--include`, `--silent` or an Accept header. It also refuses them
  `git credential`, curl/wget with a token, config file, header file or `$` argument, `pnpm lint --fix`, broad
  prettier/eslint write actions, `eval`, `source`/`.` and a shell without a script file. A coarse rule on the raw
  command text (heredocs included) allows, for text with `gh`, `api.github.com` or `git credential`, only one direct gh
  read command without shell tricks (`$(`, backtick, `eval`, `source`, brace expansion, pipe to a shell, heredoc). A
  deliberate false positive: `grep gh x`.
- The rule on the raw text works on a normalised text without `\`, `'` and `"`, so that `g\h`, `g""h` and `mer''ge`
  count, and now also looks at `api.github.com` and `graphql` (also `mergePullRequest`, `enablePullRequestAutoMerge` and
  `mergeBranch` through curl). A command word that is not literal (`$CMD …`, `${x}h …`, `$(echo ls)`, a glob such as
  `g[h]`, `{…}` or a leading `~`; after a keyword such as `!`/`if`/`while` or a wrapper such as
  `env`/`nice`/`time`/`sudo` every word of the segment must be literal (deliberate false positive: `time ls *.md`), and
  after xargs or find `-exec`). A glob at any position that can point to `gh` or `gh.exe` (`/usr/bin/g[h]`, `g?`), brace
  expansion (`g{h..h}`, `{g,x}h`) and POSIX classes (`[[:alpha:]]`, `[[=h=]]`) are closed regardless of any list of
  wrappers (deliberate false positive: `echo {a,b}`, `echo {1..3}`, a `--jq` or JS object with a comma), a variable word
  after the command word (`${G}h`, `$G`) in a command with a gh subcommand word such as `pr`, `api`, `run` or `merge`
  (deliberate false positive: `echo $HOME run`); with an expanded argument (`$X`, `$(…)`) only a program from a fixed
  list is allowed (`echo`, `cat`, `ls`, `cp`, `rm`, `grep`, …; not `sed`/`awk`, which can run a command themselves),
  otherwise deny for subagents and ask for the main session (`git diff
  $BASE`); and `eval`/`bash -c` with expansion are
  closed for every role; subagents use no xargs with a command and no find `-exec`. A deliberate false report: a PR
  title or body with the word `merge ` as an argument; use `--body-file` and a title without that word. The content of
  `$(…)` and backticks is checked recursively; `gh` only counts as a separate word (not in `gh-notes` or a test path). A
  deliberate false report: a commit message with `merge` next to `gh`, `graphql` or `/pulls/`; use
  `git commit -F <bestand>`. Scripts in the repo and interpreters stay open; the hard boundary is GitHub itself (ruleset
  and owner merge).
- The main session may still: create PRs, run read-only GraphQL queries (also with variables such as `query($n:Int!)`
  within single quotes), make REST calls, run `gh pr view --json state,mergedAt,mergeCommit` and `git merge` without gh.
  It may no longer: use `gh -R/--repo` to get around the merge and review rules, use `gh alias set/import` or an unknown
  gh group (possibly an alias), call `gh api` with a non-literal GraphQL query (`$(`, shell variable, `@file`,
  `--input`) or with a writing method to an unreadable endpoint (also through `-iX PUT`, `/graphql` or a full URL), and,
  in text with `gh` or `/pulls/`, use `merge` as a command or endpoint word, or `review --approve` or `/reviews` with
  `APPROVE`, also in `{ …; }`, `if` or `$(…)`. `pnpm format` also asks for approval after pnpm options. The role gate is
  a safety net: `node -e` and other interpreters stay open; the hard boundary stays CI, the diff-guard and the GitHub
  ruleset (`rails/hooks/lib/rolhek.mjs`, `rails/hooks/lib/shell.mjs`, `test/hooks/rolhek-gh-allowlist.test.ts`).
- The debounced search of `ListToolbar` uses the current callback. A parent change during the waiting time no longer
  lets the search write back an outdated filter or sort state; the existing 300 ms stay the same.

- A late-closing `EditableSection` no longer pulls focus away from another field or another button. The normal focus
  return to Edit and the cleanup of the deferred focus timer are kept.

- Success toasts from a mount effect also get a working countdown during the first render and in StrictMode. Existing
  countdowns keep running when a message is added; hover/focus pause, persistent errors and the existing period of five
  seconds do not change.

- Disabled `Button asChild` links now also block activation and pass on `aria-disabled`. The middle mouse button can no
  longer get past the block of a disabled or busy link button. Link, label and normal operation after recovery are kept;
  the existing component API does not change.

- The web entry sets zod to `jitless` before schema initialisation (`src/core/web/lib/zod-config.ts`, as the first
  import in `src/web/main.tsx`). `package.json` keeps that module as `sideEffects`, so that the production build does
  not optimise the configuration away. A real minified bundle test checks schema validation without an attempt at code
  generation; the existing CSP still applies. Found by the browser smoke test of the production SPA (PR #289).

- The light workflow applies only to limited bugs and very small changes within existing functionality and interaction,
  without a new ADR/spec/mini spec. A change or repair of behaviour first gets a separate tester and then a separate
  review agent; pure text/formatting without behaviour gets no fixed tester. New features, pages, interactions and risk
  work keep the full workflow. Full pre-push and CI stay mandatory (ADR 0058).
- Developer stop gives targeted type, lint and test feedback. The full local gate stays in pre-push and full CI stays on
  every PR; no old green results or test cache as a replacement.
- Task-focused facts and a compact handover in agent profiles and skills. Activation follows after the separate owner
  merge of ADR 0057; GitHub App, ruleset and build proof are still follow-up work.

- ADRs consolidated: 0001–0038 are `vervangen door` the current 0039–0051 (#249–#253, #255; references in code, docs and
  tests updated in #258–#260). Closed ADRs may move unchanged to `docs/adr/archief/` (ADR 0053, #269). When updating:
  refer in your own code and docs to the new numbers; `node scripts/kit/feiten.mjs adr` shows which ones apply.
- Sandbox: the root refusal on `*secret*` is `Read(/*secret*)` instead of `Read(./*secret*)` (`.claude/settings.json`).
  `./*secret*` matches as a bare file name at any depth and therefore still masked `node_modules` (better-auth
  `secret-utils.mjs`): typed lint and the pre-push hook failed only in the sandbox. `.claude` is from now on covered per
  tracked subfolder (`agents`, `hooks`, `rules`, `skills`) plus `Read(./.claude/*secret*)`, so that the node_modules in
  `.claude/worktrees/` are no longer masked. Untracked `.claude` content (the worktrees) therefore only falls under the
  `.env*` refusal. The other rules per tracked folder stay.
- `docs/roadmap.md` is slimmed down (55 → 31 KB): the checked items of the section Built and of Decisions are unchanged
  in `docs/roadmap-archief.md`; open items, also from a finished part, stay in the roadmap. The current ADR decisions
  come from `node scripts/kit/feiten.mjs adr`. The required headings of `check:roadmap` stay.
- `pnpm gate:fast` runs the fast gates from the registry in three lanes (`test:unit`, `lint`, the rest one after
  another) through `scripts/kit/gate-fast.mjs`, instead of an && chain: measured 92 → 61 s on 16 cores. First the output
  of the red gates, then the list in registry order; a red gate no longer stops the others, so that one round shows all
  errors. When updating: `gate:fast` in `package.json` is now `node scripts/kit/gate-fast.mjs`; an own fast gate goes in
  `scripts/kit/gates.mjs`.
- A4 (ADR 0046 point 2): an accepted ADR may be rewritten in a decision PR (with a revision line
  `Herzien: JJJJ-MM-DD (#NNN): wat`) and an ADR with an owner status may be deleted in a decision PR; locally only the
  architect and the main session may do that (`check-document-status`, role gate). The text of ADR 0046 point 2 follows
  in a decision PR. When updating: rewriting or cleaning up an own ADR from now on goes through a decision PR instead of
  a superseding ADR.
- `tsc -b` works incrementally (`incremental` in `tsconfig.base.json`, buildinfo in `node_modules/.tmp/`): a second
  typecheck without a change takes ~0.2 s instead of ~9 s, after a source change ~5 s. That applies to `pnpm typecheck`,
  `gate:fast`, `build` and the Stop and SubagentStop hooks. `tsc -b` does not see a changed `.d.ts` in `node_modules` as
  a reason to check again; after a dependency update you empty the cache with `rm -rf node_modules/.tmp` (CI always
  starts fresh).
- `"sideEffects": ["**/*.css"]` in `package.json`: Rolldown treats the barrel `src/web/ui/index.ts` as free of side
  effects, so that a screen only loads the components it uses. Measured on top of the entry (kB gzip): `/login` 72 → 36,
  `/` 58 → 2, `/admin` 75 → 19; the catalogue (`/design-system`, admins only) now carries the components that only occur
  there itself. Total JS 243 → 248 kB because of more small chunks. The bundle budget therefore measures per screen
  instead of the sum of all JS (which grows with every screen, ~15 kB per resource): entry ≤ 190, heaviest route ≤ 285,
  `/design-system` ≤ 310, `/login` above the entry ≤ 45 (locks in the gain), largest chunk 115 and CSS 15 (kB gzip). The
  numbers are in `src/web/bundle-budget.ts`, owned by the app; `test/ui/bundle-budget.test.ts` reads them. When
  updating: an app that had raised the old total budget in the test now puts its numbers in `src/web/bundle-budget.ts`;
  an own module with a side effect at import level (not CSS) must be listed explicitly in `sideEffects`.
  `/design-system` no longer uses `lazyRouteComponent`: `autoCodeSplitting` already splits.
- CI runs the three parts of `gate:slow` (`test:db`, `ui:check`, `check:snapshot`) as parallel jobs, each with its own
  fresh stack; the job `gate:slow` stays the required check and is only green when every part has passed
  (`.github/workflows/ci.yml`). Expected: ~6 to ~3.5 min waiting time per PR, at the cost of installing three times.
- `node scripts/kit/feiten.mjs` per role and more economical: components readable (`variant=a|b`, label
  `publiek`/`intern`, catalogue URL once in the header), `adr` by default shows only current and proposed ADRs (`--alle`
  for everything; the next number counts everything), new section `fase` with the open roadmap items and their phase for
  the reviewer (`docs/dod.md`). Every agent asks in step 1 only for its sections (`.claude/agents/*.md`); the reviewer
  may run the script (`rails/hooks/lib/rolhek.mjs`). When updating: `--json` of `componenten` is now
  `{ catalogus, lijst }` and `adr --json` is filtered by default with a field `overig` (`--alle` for the full list);
  `.claude/settings.json` allows `node scripts/kit/feiten.mjs` with sections.
- Unit tests run in parallel per file and Vitest uses at most four workers (`vitest.config.ts`); the integration tests
  (`int`) stay serial. When updating: own unit tests (`src/**/*.test.ts`) may not have shared state (fixed ports, fixed
  paths, the real database); see `docs/operations/testuitvoering.md`.
- Decision route (ADR 0038): the merge by the owner is the acceptance. The architect and the main session write the
  owner status in the proposal; `check-document-status` allows, without a record and without a web flow, a decision PR
  with several ADRs and specs, and guard and role gate refuse an ADR with an owner status going back to `voorgesteld` or
  with new content (`rails/hooks/lib/document-state.mjs`, `scripts/kit/lane.mjs`).


### Fixed

- `scripts/cloud-setup.sh` works in a cloud session (review of 3 November, P6): `mise install` failed there on pnpm,
  dbmate, betterleaks and osv-scanner, because the proxy refuses the GitHub API. A fallback fetches each missing tool at
  the exact version from `mise.toml` (node from nodejs.org with `SHASUMS256.txt`, pnpm and dbmate via npm, betterleaks
  and osv-scanner as a release download with the checksum file of the release) and registers it with `mise link`; the
  setup ends with the preflight check from `scripts/kit/toolchain.mjs`. See `docs/ENVIRONMENT.md`, Terugval. What
  changes for an app: nothing locally or in CI. What the owner must do: nothing; an existing cloud environment picks it
  up at the next setup.

- A list no longer returns a cursor that its own input refuses (lesson #411, spec `lijstpagina` AC-9 to AC-12). A name
  of 100 characters with control characters gave a cursor of 852 characters under name sorting, while the input allowed
  500: "Meer laden" got stuck. One limit `MAX_CURSOR_LENGTH` (4096, `src/core/shared/limits.ts`) now applies to
  `pageQuery`, `defineListSearch` and `encodeCursor`; `encodeCursor` throws an `AssertionError` (→ `INTERNAL_ERROR`) on
  a longer cursor. `maxCursorLength(maxLengths)` computes the longest possible cursor of a key; also new:
  `MAX_ID_LENGTH` (200, used by `brandedId`).

- `check:new-resource` is no longer red on a fresh app (lesson #363): the temporary copy from
  `scripts/kit/proef-kopie.mjs` sets `basis` to the HEAD of the source (objects via alternates, with the shallow
  boundary), so that `test/scripts/app-init-template.test.ts` finds the template state in the history. For this the CI
  jobs `check:new-resource` and `check:app-init` check out with `fetch-depth: 0`. When updating: an app gets this with
  the next template merge.

- `scripts/kit/ontwerp-meten.mjs` measures the right page after a redirect within the origin (e.g. `/docs` → `/docs/`):
  the script first follows the chain itself and navigates straight to the final URL (`startUrl`), so that relative
  stylesheets and images come from the right path. If the chain leaves the origin, measuring stops (exit code 1). A
  redirect loop of more than 20 steps is now listed under `geblokkeerd`, and WebRTC UDP outside the route is turned off
  (`--force-webrtc-ip-handling-policy`).

- `scripts/runner.sh` compares the host files with the merge base of `main` as the remote reports it
  (`git ls-remote origin refs/heads/main`), not with the local ref `origin/main`; a bent local ref no longer opens the
  runner. If that commit is missing locally, the script refuses with `git fetch origin main`. In CI the check stays
  against `HEAD`. The role gate also refuses `GIT_CONFIG_*`, `GIT_DIR` and `GIT_WORK_TREE` before git and a fetch of
  `origin` into `refs/remotes/origin/main` (`rails/hooks/lib/rolhek.mjs`). An untracked input file with more than
  one hardlink no longer goes along to the runner. The runner also defends itself: it clears every `GIT_*` variable and
  `XDG_CONFIG_HOME`, sets `HOME` to the home from the user database (`getent`/`dscl`; unreadable → stop),
  ignores replace objects, reads the sha at exactly `refs/heads/main` and stops if `remote.origin.url` does not come
  exactly once from the repo config or if `git ls-remote --get-url origin` differs from it (an `insteadOf` that
  redirects origin). The role gate now refuses those `GIT_*` variables for every program
  (also `export`/`declare -x`), `git replace` except `--list`, and config on `include.*`/`includeIf.*`. Temporary
  directories of the runner and the browser smoke test follow `TMPDIR`.
- `test-pgtap` fails when `db/tests` contains no tests, instead of reporting green.
- A Combobox that gets focus on mount keeps its option list open. `autoFocus` is no longer undone right away by the
  syncing of the initial value; a later value or form reset still closes it.

- The error summary also takes focus for server field errors that arrive later, after client validation. Ordinary
  field corrections keep their focus; the existing deferred focus after a failed submit attempt stays as it was.

- The back link and the breadcrumb in the component catalogue now open `/admin/accounts`. Their earlier target
  `/accounts` did not exist and showed the error page; the existing confirmation for unsaved changes still applies.

- Re-inviting deletes the old reset tokens and sends the mail only after commit of the route transaction
  (`reinviteUser(auth, userId, lifecycle?)`), and SMTP has timeouts (`SMTP_TIMEOUTS`), so that a hanging mail server
  holds no transaction. An app that calls `services.invitations.reinvite`: new signature `reinvite(userId, lifecycle?)`,
  pass `{ afterCommit }` from the route ctx.

- New app start: bootstrap checks the machine with `doctor --machine`, without reporting app services that have not
  started yet as an install error. The full doctor stays mandatory after starting. The port preflight also covers the
  API and web and keeps both origins equal to the chosen web port (`docs/nieuwe-app.md`, phase 7).
- Renaming with `app:init` no longer breaks the initialisation, maintenance and core safeguards tests; invitation tests
  follow `APP_NAME`. The setup stops on missing or unknown CodeQL availability before the first push: the ruleset flag
  alone is not a complete CI profile (`docs/nieuwe-app.md`, phase 6).
- Vite updated from 8.3.2 to 8.3.3 for GHSA-587h-7wmj-h5pm, GHSA-698v-4r3x-3vcv and GHSA-r825-w8mm-5pxw. The exact
  version is in `package.json`; `pnpm-lock.yaml` records the matching dependency tree.
- Direct authentication routes now also refuse blocked accounts and sessions older than seven days. Session lookups then
  return no data and the browser cookie is cleared, also when cleaning up the session rows fails. Valid sessions and
  signing in again keep working (`src/core/api/auth/hooks.ts`, `test/auth/session-policy.int.test.ts`).
- Losing the connection during an API handler stops the request in a controlled way instead of the whole process.
  Blocked accounts stay blocked when session cleanup fails; the invitation mail follows only after commit and a half
  auth account is cleaned up after a rollback (`src/core/api/db/with-user.ts`, `src/core/api/http/route-effects.ts`,
  `src/core/api/auth/invitations.ts`).
- Blocking or unblocking the same account at the same time writes only one audit row per status transition (migration
  `20261019070000_account_audit_idempotency.sql`).
- The session list also hides sessions whose idle period has expired. A 401 clears cached account data before the app
  navigates to sign-in (`src/core/api/auth/profile.ts`, `src/web/lib/session.ts`).
- Browser back navigation during a search cancels outdated input; a `readOnly` Combobox allows no changes. Invalid date
  cursors give a validation error, while microseconds are kept in valid cursors (`src/core/web/ui/list-toolbar.tsx`,
  `src/core/web/ui/combobox.tsx`, `src/api/routes/accounts.ts`).
- Forms no longer wrongly send unknown error codes such as `constructor` to a field; they show the general form message
  (`src/core/web/ui/form.tsx`).
- The file server also refuses directory indexes that point outside the build directory via a symlink. An unsafe root
  index is refused at startup; symlinks within the build directory keep working (`src/core/api/http/web.ts`).
- The server also clears the shutdown timer when closing resources fails synchronously or asynchronously
  (`src/core/api/http/serve.ts`).
- Navigation links respect `target` and `download`: opening in another window or downloading is no longer replaced by
  navigation in the current tab (`src/core/web/ui/nav-link.tsx`).
- Old retry timers of confirm dialogs can no longer lift the double-click protection too early after reopening or a
  quick retry. The timer is cleared when the dialog is removed (`src/core/web/ui/confirm-dialog.tsx`).
- Unknown permission names such as `constructor` and `__proto__` are refused without causing an error
  (`src/core/shared/can.ts`).
- Profile initials no longer cut Unicode letters in half (`src/core/web/ui/topbar.tsx`).
- Shared list links also keep filters and sort orders whose allowed text values look like numbers or booleans, such as
  `jaar=2026` or `actief=false`. The API still refuses real numbers and booleans (`src/core/shared/list-search.ts`).
- Dialogs skip hidden, disabled and inert fields when choosing the first focus. A usable `data-autofocus` target keeps
  priority (`src/core/web/ui/dialog.tsx`).
- A synchronous error when starting a readiness check now gives “not ready” and no longer blocks later checks for good
  (`src/core/api/http/readiness.ts`).
- Cursors with invalid UTF-8 are refused instead of being silently turned into another sort key
  (`src/core/shared/cursor.ts`).
- Unknown error codes such as `constructor`, `toString` and `__proto__` show the general error text. They were wrongly
  read as registered texts, which could cause an empty message or a render error (`src/core/web/ui/error-texts.tsx`).
- The session list recognises Firefox on iOS as Firefox instead of Safari (`src/core/api/auth/user-agent.ts`).
- Shared search links with `?q=true` or `?q=false` keep their literal search term. The router read them as booleans,
  after which the search schema dropped the term (`src/core/shared/list-search.ts`).
- The account forms give a Dutch length message with the maximum for a sign-in password, current password or new email
  address that is too long. The existing limits stay the same (`src/shared/schemas/auth.ts`).
- The API client leaves out optional query fields with the value `undefined` on GET and DELETE. They reached the server
  as the text `"undefined"`, so that an omitted filter could give an unintended validation error. Empty text, `0`,
  `false` and the literal search term `"undefined"` are kept (`src/core/web/lib/api-client.ts`).
- The sign-in form now also applies the existing `MAX_EMAIL_LENGTH` from `src/shared/limits.ts`, with a Dutch message
  for an address that is too long; the same limit already applies when inviting and changing the email address
  (`src/shared/schemas/login-email-length.test.ts`).
- **Toast: no more double announcement in NVDA.** In `src/core/web/ui/toast.tsx` a `role="status"`/`"alert"` sat inside
  an `aria-live` container; the role is itself already a live region, so NVDA read the message twice. The containers no
  longer have `aria-live`; the role stays on the card. What changes for an app: nothing in the API; screen readers read
  a toast once. Some screen readers read a `role=status` that is added together with its content less reliably than an
  existing live region. What the owner must do: nothing.
- **Toast: pause on hover and focus, an error stays (WCAG 2.2.1).** In `src/core/web/ui/toast.tsx` the timer of a
  success toast (5 s) does not run while the mouse is on a toast or the focus is in it; after that it continues with the
  remaining time. An error toast no longer disappears by itself (was 8 s) and stays until the user closes it (or until
  the maximum of three toasts at once pushes it out). What changes for an app: a `toast.error(…)` stays until closed;
  if you do not want that, leave out the call or use `toast.success`. What the owner must do: nothing.
- The tester stop (`subagent-stop`) reads the JSON report of vitest 5 again: vitest gets a fixed output file
  (`.vitest/json/tester-run.json`) and the hook reads that, instead of reporting "geen uitvoer van vitest". What changes
  for an app: nothing except that the tester stop works again. What the owner must do: nothing.
- The return path after sign-in is checked after URL normalisation. External targets with backslashes or tabs/line
  breaks and normalised paths to the sign-in page are refused; ordinary internal paths keep their search parameters and
  fragment (`src/web/lib/session.ts`, `src/web/lib/session-redirect.test.ts`).
- Tabs without an explicit value again show the first available panel when the items arrive later or come back after
  an empty or fully disabled state in between. The selection is kept on reordering; explicit values and focus outside
  the tabs are respected (`src/core/web/ui/tabs.tsx`).

### Documentation

- The setup playbook (`docs/nieuwe-app.md`) no longer has variants for another runtime or agent (lesson #575): one
  paragraph says that only Claude Code is supported and that another runtime is a stop and an owner decision. An app
  does not need to do anything.
- The README describes the current foundation, local installation and the available checks.
- A reading guide separates user documentation, development conventions and agent instructions.
- The light and full route are now only in `docs/framework.md` §8; instructions, agents and skills refer to it.
- The setup playbook (`docs/nieuwe-app.md`) is layered for non-technical owners: step 0 (progress first, read in
  blocks), the Begeleiding is now in the file itself, per phase a small block *Zeg tegen de gebruiker*, a table with an
  explanation in plain words and a short summary above the technical appendix in the done report. At the first push the
  owner no longer has to assess the git history. `START-NIEUWE-APP.md` refers to the playbook for the Begeleiding. An
  app does not need to do anything: the file comes along with a template update and stays unchanged in an app.
- Starting a new app has one route (lesson #572): `START-NIEUWE-APP.md` with the curl block and the instruction. The
  README and the head of `docs/nieuwe-app.md` only refer to it. An app does not need to do anything.

### When updating

Agent merge now also requires `agentMerge.maxBytes` in `.claude/gates.json` (changed bytes, whole number ≥ 1; the
template uses 40000), next to `maxRegels`. An app without `maxBytes` fails closed: no agent merge, the diff guard
reports "agentMerge ontbreekt of is onleesbaar" and `check-docs` is red until the key is there
(spec agent-merge-bytegrens (withdrawn)).

Account lifecycle requires the new migration before the new API code. Existing accounts get no made-up sign-in
history: the list shows "Onbekend" until the next fully successful sign-in. See
[the spec](template/specs/accountstatus-en-laatste-login.md) for behaviour and tests.

An app with its own list that sorts on a long text field: test with `maxCursorLength` that the key fits within
`MAX_CURSOR_LENGTH` (see `src/shared/contracts/accounts-cursor.test.ts`); otherwise that sort order gives
`INTERNAL_ERROR`.

The template has no release versions yet. When updating, check the changed migrations, architecture decisions and
settings. A full upgrade check is on the roadmap.

- **`check:app-init` no longer mandatory (ADR 0073).** What the owner must do: after this update run
  `scripts/github-ruleset.sh <owner>/<slug>` again (`docs/nieuwe-app.md`), otherwise the ruleset keeps requiring
  `check:app-init`; that job no longer exists, so then every PR is blocked. Conflicts: only if the app changed
  `requiredChecks` in `.claude/decisions.json` itself.
- **Task mandate removed.** Records in `.claude/decisions.json` are ignored; the owner empties `decisions` (`[]`)
  and removes the edit refusal on that file in `.claude/settings.json` if they want. The step in `guard.yml` is now
  called `Documentstatus`; the job `document-status` (and so the mandatory check) keeps its name.
- **Gate label removed.** `gateMarker` in `.claude/gates.json` and the label rule in `.claude/settings.json` are no
  longer read; the owner removes them. Do not set a `gate-wijziging` label any more; the diff guard does not look at it.
- **Compose test services without the runner fail closed.** The input mounts in `compose.yaml` are long bind mounts
  with `create_host_path: false`; without `scripts/runner.sh` the source points to the non-existent
  `./.runner-output/geen-invoer-start-via-runner` instead of the old `./.runner-output/empty-input`. What changes for an
  app: starting a test service (e.g. `test-pgtap`) directly fails on the missing input directory; use `pnpm test:db`,
  `pnpm ui:check` or `pnpm db:generate`. The dev stack (`pnpm dev`, postgres and mailpit) works unchanged. `test-pgtap`
  now fails on an empty `db/tests`. The runner compares with `main` at the remote: run `git fetch origin main` before a
  local run if the remote is ahead. Only an `insteadOf` or an extra `remote.origin.url` that redirects the origin URL
  itself makes the runner stop locally. What the owner must do: nothing. Conflicts: only if the app changed
  `compose.yaml` or `scripts/runner.sh` itself.
- **Sandbox: `*secret*` refusal per directory, `.env.example` readable.** `.claude/settings.json`:
  `Read(./**/*secret*)` becomes `Read(./*secret*)` plus one rule per tracked directory (`Read(./src/**/*secret*)` and so
  on), so that the sandbox no longer masks files in `node_modules` (better-auth `secret-utils.mjs`, jose
  `generate_secret.js`); because of that, typed lint, one unit test and the pre-push hook failed only in the sandbox.
  `sandbox.filesystem.allowRead` reopens only `./.env.example` (git failed on it). `test/rails/sandbox-settings.test.ts`
  fails when a tracked directory is not covered. What changes for an app: nothing in the protection of tracked files; a
  new directory in the repo needs its own rule (the test reports it). What the owner must do: start a new session after
  the merge. Conflicts: only if the app changed `permissions.deny` or `sandbox` in `.claude/settings.json` itself.
- **SessionStart fetches `origin/main` and reports a backlog.** `.claude/hooks/lib/werkstraat.mjs` (`mainLag`):
  `git fetch origin +refs/heads/main:refs/remotes/origin/main` with a hard timeout of 5 s and `GIT_TERMINAL_PROMPT=0`
  (the user's SSH command is left alone); after that the hook reports how many commits the branch is behind. A failed
  fetch is reported and blocks nothing; without a known `origin/main` the message is left out. What changes for an app:
  every session start makes one short network call to `origin`. What the owner must do: nothing. Conflicts: only if the
  app changed `.claude/hooks/` itself.
- **CI job `secrets` scans only the PR's own commits on a PR.** `.github/workflows/ci.yml`: on a `pull_request`
  `betterleaks git --log-opts origin/main..HEAD`, on a `push` to `main` (and any other event) all fetched refs, in both
  cases with `scripts/kit/betterleaks.toml` and without inline allows; the check is still called `secrets`. One false
  report on another branch used to turn every open PR red, and force-push is forbidden (#97, #99). What changes for an
  app: a secret on a branch without a PR no longer blocks other PRs, but only comes to light in the scan on `main`; a
  secret in a PR commit stays visible even after a fix commit. What the owner must do: nothing. Conflicts: only if the
  app changed the job `secrets` in `.github/workflows/ci.yml` itself.
- **Audit log: `withUser()` requires `requestId`; `createRouteKit` requires `audit` (spec `audit-log`).** `withUser`
  calls outside the template (own scripts, tests) now pass `requestId` in the options (`WithUserOptions`);
  `createRouteKit({ permissions, audit })` gets the actions from `src/shared/audit.ts` (`defineAuditActions({})` is
  enough). New migration `audit_log` with `app.request_id()` (`db/migrations/`); run `pnpm db:generate`. What changes
  for an app: admin actions leave an immutable row in `app.audit_log`; `ctx.audit` is available for own actions.
- **Roadmap checkboxes enforced (`check:roadmap`).** `pnpm check:roadmap` (also in `gate:fast` and so in pre-push and
  CI) reports, relative to the fork point with `origin/main`, a new or changed `[x]` in `docs/roadmap.md` without a PR
  number, test path or check name after it, a named file that does not exist, and a spec that goes to `gebouwd` without
  evidence (`scripts/kit/check-roadmap.mjs`, spec `docs/specs/roadmap-vinkjes.md`). Existing checkboxes are left alone.
  What changes for an app: an app with a roadmap fills in evidence for every new checkbox, and puts evidence after
  `status: gebouwd # …` in a spec; without a readable `origin/main` the check fails like `check:migrations`
  (`git fetch origin main`). What the owner must do: nothing. Conflicts: only if the app changed
  `scripts/kit/gates.mjs`, `scripts/kit/check-docs.mjs` (now with exports) or the `gate:fast` line in `package.json`
  itself.
- **Merging and force-push closed for every role; runner and migrations against `origin/main` (WS-04a).** The role gate
  now also refuses, for the main session too, `gh pr merge` (also `--auto`), `gh api` to `…/merge`, `…/merges` or
  `…/auto-merge` with any method (also GET on `…/pulls/<n>/merge`; read the status with `gh pr view --json merged`) and
  the GraphQL mutations `mergePullRequest`, `enablePullRequestAutoMerge` and `mergeBranch` (`ghForbidden`), and every
  force-push: `--force` (also abbreviated from `--forc`), `-f` (also `-fu`/`-uf`), `--force-with-lease[=…]`,
  `--force-if-includes` and a refspec with `+` (`gitForbidden` in `.claude/hooks/lib/rolhek.mjs`). A migration counts
  as committed if it is in the merge base with `origin/main`, like `check:migrations`; so the agent may change or rename
  its own migration that is not merged yet. Without a readable `origin/main` the role gate falls back to `HEAD` and the
  refusal names `git fetch origin` (`committedIn` in `.claude/hooks/rolhek.mjs`). `scripts/runner.sh`
  (`pnpm test:db`, `pnpm ui:check`, `pnpm db:generate`) also refuses locally committed changes to host files relative
  to the merge base with `origin/main`, and refuses if `origin/main` is unreadable; in CI (`CI=true`) it keeps the check
  against `HEAD` (ADR 0025 point 4, rule in ADR 0009). What changes for an app: only the owner merges, also from the
  main session; a branch that changes `scripts/`, `package.json` or another host file runs the runner locally only with
  `--sta-wijzigingen-toe`. What the owner must do: `git fetch origin` before `pnpm test:db` or `pnpm ui:check`; for an
  own PR on host files, read the change and use the flag. Conflicts: only if the app changed `.claude/hooks/`,
  `scripts/runner.sh` or `docs/adr/0009-…` itself.
- **Rail gates: test paths, configs and the docs role (WS-02).** `test/**` and the configs that determine checks
  (`vitest.config.ts`, `playwright.config.ts`, `vite.config.ts`, `.prettierrc.json`, `.prettierignore`, `Dockerfile`,
  `.dockerignore`, `db/test.env`, `docs/nieuwe-app.md`) are gate paths (`.claude/gates.json`, mirrored in CODEOWNERS
  and `ask`). The role gate treats existing helper files in test paths separately: changing or deleting fixtures
  (`test/rails/fixtures/`) and `test/setup/` is a gate, deleting other helper files is too, changing them gives a
  notice (`existingTest` in `.claude/hooks/lib/rolhek.mjs`). A fixture or setup file named like a test file
  (`*.test.*`) is locked just the same. The docs role now writes only `docs/reviews/`, `docs/operations/`,
  `docs/README.md`, `docs/gouden-pad.md`, `README.md` and `CHANGELOG.md`; `check-docs` fails when the `schrijfrecht` of
  a role overlaps with `gates` (`schrijfrechtViolations` in `scripts/kit/check-docs.mjs`); only the file name gates
  from `testpaden` (`**/*.test.*`, `**/*.spec.*`) do not count there, directory gates such as `test/**` and `e2e/**`
  do, with the tester as the exception. What changes for an app: changing these configs, fixtures and setup needs
  approval in the main session and is closed for subagents; in CI the diff guard asks for the label `gate-wijziging`.
  What the owner must do: nothing, unless the app has its own roles or `schrijfrecht`: run `pnpm ratchet` and resolve
  an overlap. Conflicts: only if the app changed `.claude/gates.json`, `.claude/settings.json`, `.github/CODEOWNERS`,
  `.claude/hooks/` or `.claude/agents/docs.md` itself.
- **MCP tools under the role gate (WS-06).** The role gate matcher now also catches `mcp__.*`
  (`.claude/settings.json:129`). An MCP tool that is not exactly in the new list `mcpLezen` in `.claude/gates.json`
  needs approval in the main session and is refused for every subagent (`.claude/hooks/lib/rolhek.mjs:115`); if the
  key is missing, the role gate fails closed. Architect, tester and docs also have `disallowedTools: mcp__*`. What
  changes for an app: connectors (e.g. Supabase, Vercel) are closed for subagents and need approval every time in the
  main session. What the owner must do: put read-only tools that may run freely, with their exact name, in `mcpLezen`
  (gate change). Conflicts: only if the app changed `.claude/gates.json`, `.claude/settings.json`, `.claude/hooks/` or
  `.claude/agents/` itself.
- **Workflow hooks in the right directory; excluded commands match `package.json` (WS-03).** The workflow hooks take
  their root, like the role gate, from the git root of `cwd` in the payload (fallback `CLAUDE_PROJECT_DIR`), so in a
  worktree Stop and "groen vóór klaar" run on the changed code (`.claude/hooks/lib/root.mjs`). `excludedCommands` and
  `ask`: `db:reset` and `db:types` (did not exist) removed, `db:generate` and `check:snapshot` added;
  `test/rails/excluded-commands.test.ts` guards that. Reviewer and security review diff against `origin/main`. What
  changes for an app: `pnpm db:generate` and `pnpm check:snapshot` now need approval and run outside the sandbox. What
  the owner must do: `git fetch origin` before a review. Conflicts: only if the app changed `.claude/settings.json`,
  `.claude/hooks/` or `.claude/agents/reviewer.md` itself.
- **`.claude/settings.json`: dead deny rules `Read(!.env.example)` and `Edit(!.env.example)` removed.** Claude Code
  read the `!` as a literal path name, not as an exception. What changes for an app: nothing in behaviour;
  `.env.example` was and stays unreadable for agents via `.env.*` (permission rule and sandbox). What the owner must
  do: nothing. Conflicts: only if the app changed these rules in `.claude/settings.json` itself.
- **ADR 0026 and drift corrections in docs and rules.** What changes for an app: nothing in the code; ADR 0010, 0013,
  0014, framework §6 and §11a, `.claude/rules/database.md` and `web.md` follow the built state. Conflicts: only if an
  app changed these texts itself. What the owner must do: nothing.
- **ADR 0025 (accepted): workflow up to the merge and model choice per spec.** What changes for an app: nothing yet.
  Only decision text; rails, hooks, settings and skills follow in separate PRs, each with its own note. What the owner
  must do: nothing on this update. Conflicts: none with app ADRs from `0100` (ADR 0006); `docs/adr/0009-…` got one
  line, and that only gives a conflict if the app changed that ADR itself.
- **`docs/nieuwe-app.md` brought up to date with the repo: bootstrap, `pnpm dev`, `pnpm db:migrate` and a ruleset with
  mandatory checks.** What changes for an app: nothing in the code; only the playbook. What the owner must do: an app
  set up before this version may have no git hooks (`scripts/doctor.sh` reports that; then `scripts/bootstrap.sh`) and
  a ruleset without mandatory checks (compare with phase 6.2). Conflicts: none, the app does not change
  `docs/nieuwe-app.md`.
- **`scripts/cloud-setup.sh` and README section Cloud.** Setup script for a cloud environment of Claude Code: mise
  (pinned, from github.com), `mise install`, `pnpm install --frozen-lockfile`, `lefthook install`. What changes for an
  app: nothing locally. What the owner must do: set up the environment only for cloud sessions (README, Cloud).
  Conflicts: only if the app changed the README section **Controles** directly above it.
- **`scripts/github-ruleset.sh`: ruleset `main` for an app repo.** Sets via `gh api` the PR requirement, no force push
  or delete, resolved conversations, merge and squash, and the mandatory checks from `.github/workflows/`
  (`--zonder-codeql` for a private repo without GHAS). What changes for an app: nothing by itself. What the owner must
  do: an existing app can run the script once (`scripts/github-ruleset.sh <owner>/<repo>`); running it again updates
  the ruleset. Conflicts: none.
- **`scripts/runner.sh`: pull images first, with timeout and retry.** `pnpm test:db`, `pnpm ui:check` and
  `pnpm db:generate` first run `docker compose pull` (300 s per attempt, three attempts) and stop with a clear error if
  the registry keeps hanging, instead of using up the 30 minutes of `gate:slow`. What changes for an app: nothing in
  the test behaviour. What the owner must do: nothing. Conflicts: only if the app changed `scripts/runner.sh` itself.
- **`pnpm pr:verify` ignores untracked local `.claude/` files (`werkmapNegeer`, ADR 0031 decision 5).**
  `.claude/gates.json` gets `werkmapNegeer` (`.claude/launch.json`, `loop.md`, `output-styles/`, `routines/`,
  `scheduled_tasks.json`, `workflows/`), read from `origin/main`; only untracked files under it do not count as a dirty
  worktree (`scripts/kit/pr-verify.mjs`). `check-docs` fails when a path in the list is tracked or does not fall under
  `.claude/`. `.vitest/` is now in `.gitignore`. What changes for an app: an app that has `.claude/routines/`,
  `workflows/` and the like in git gets a red `check-docs`; do not commit those files, or take the path out of
  `werkmapNegeer`. `.mcp.json` cannot go in the list: commit it or put it in `.gitignore`; `.claude/commands/` may go
  in. What the owner must do: nothing. Conflicts: only if the app changed `.claude/gates.json` or `.gitignore` itself.
