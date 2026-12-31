---
status: approved # proposed | approved | built | withdrawn — only the owner sets approved
namespace: accounts
---

# Account management: login, layout, invitations and dev role switcher

Leave out no heading; "n/a — reason" is allowed. If an answer is missing, the agent asks for it.

## Goal

Everyone with an account can log in (an admin always with TOTP) and lands in the right place per role; an admin invites new accounts,
and there is always a way in (locally seed accounts and a dev role switcher, elsewhere `pnpm admin:create`). Whoever lost their TOTP phone and has no
recovery code left gets back in through `pnpm account:recover`, without becoming admin.

## Roles and who sees what

| Role | After login | Main menu | May |
|---|---|---|---|
| anonymous (no database role) | `/login` | — (no sidebar or topbar) | log in, accept an invitation |
| `user` | `/` (empty home page) | Home | own session, log out |
| `admin` (always MFA) | `/admin` (dashboard) | Home, Dashboard | what `user` may + `accounts:read`, `accounts:invite` |

- Every account has exactly one role (`user_roles`, primary key `user_id`). The role comes from the database per request, never from the session.
- Every admin permission requires an MFA session (framework §6). An admin without TOTP first gets the enrolment screen after the password.
- **Always someone inside:** locally `scripts/seed` creates fixed accounts (`admin@template.test`, `gebruiker@template.test`, demo password,
  fixed TOTP secret for the admin; `docs/app-reference.md` gives the otpauth URI). The seed refuses outside `APP_ENV=local` or against a non-local database.
  Elsewhere `pnpm admin:create --email …` is the first admin and the emergency exit (runbook `docs/operations/first-admin.md`);
  on a database that is not local or test only a person in their own terminal (spec production-database-guard).
  What it does with an existing account: "Emergency recovery with `admin:create`" below.
- **The last admin** cannot be demoted, blocked or deleted (database rule; UI for it is out of scope).

## Data changes (with grants)

- **Better Auth tables** in schema `better_auth` (ADR 0010) via `auth generate` → migration; plugin two-factor. Session field
  `session_strength` (`input: false`, default `password`). Grants only to `auth_service`.
- **`public.user_roles`** (`user_id text primary key references better_auth."user"(id) on delete cascade`, `role text not null check (role in ('user','admin'))`,
  `created_at timestamptz not null default now()`). RLS enabled and forced. Grants: `select` to `app_authenticated`.
  Policies: `user_roles_select_own` (own row) and `user_roles_select_admin` (an admin with MFA sees everything).
  Writing only through `security definer` functions of `app_definer` (`app.invite_account`, `app.assign_role`) with policy `to app_definer`.
- **Last-admin rule:** constraint trigger on `user_roles` (and on deleting the user) that fails with `LAST_ADMIN` when no admin remains;
  `pg_advisory_xact_lock` against races.
- **`app.accounts`:** `security definer` view of `app_definer` over `better_auth."user"` + `user_roles` (id, name, email, role, status, created),
  visible only to an admin with MFA. Status: `active` (password set) or `invited`.
- Roles (`app_definer`, `auth_service`) already exist (`db/init`); no new roles.
- **`app.audit_second_factor_reset(p_user_id text) returns void`** (new migration, expand only; no table, no grant on a table):
  `security definer`, owner `app_definer`, `set search_path = ''`, `revoke all … from public` and no `grant`: `app_migrator` runs it as a
  member of `app_definer`, like `app.register_role`. Function catalog: class `intern`. In this order:
  1. not (`session_user = 'app_migrator'` and `app.current_user_id() is null`) → 42501 `FORBIDDEN`;
  2. no such row in `better_auth."user"` (also for null) → `NOT_FOUND`;
  3. insert `core.account.reset_mfa`, `target_type` `account`, `target_id` = `p_user_id`, `actor_id` null, `request_id` =
     `app.request_id()` (null in a script), `details` `{}`. `db_role` gets its default and shows the script (ADR 0051 points 1 and 2).

### Emergency recovery with `admin:create`

For an existing account, in this order. Every step commits before the next one starts.

| Step | When | What | Connection |
|---|---|---|---|
| 1 | always | `app.assign_role(…, 'admin')`, as today | migrator |
| 2 | both reset flags, and the account has a password | overwrite the password with the hash of a random one (32 random bytes) that is never shown or stored; then `auth.endOpenAccess(userId, null)` | auth |
| 3 | `--reset-mfa` | one transaction: lock the user row (`for no key update`; no row: stop); if step 2 overwrote a password, lock the credential row the same way and stop unless it still holds the hash that step 2 wrote; delete the row in `better_auth."twoFactor"`, set `twoFactorEnabled` to false, and call `app.audit_second_factor_reset` if TOTP was on or there was a row to delete | migrator |
| 4 | `--reset-mfa` | `auth.endOpenAccess(userId, null)`, after the commit of step 3 | auth |
| 5 | `--reset-password` | send the reset mail (1 hour), or the invitation (7 days) for an account without a password, as today | auth |

- **Overwrite, do not delete:** without its credential account the person would be "invited" again: a link of 7 days instead of 1 hour, and no
  longer a counted admin (`app.has_counted_beheer()`). The value is a real hash (`context.password.hash`, `internalAdapter.updatePassword`):
  on anything else Better Auth throws while verifying, so a login would give a 500 instead of the 401 of a wrong password.
- **Ending what was open** is the mechanism of spec [eigen-account](eigen-account.md): sessions, waiting logins and open links. It
  follows each change, so with both flags it runs twice: after step 2 the sessions, waiting logins and links from before are ended while the second
  factor is still on, and step 4 catches what started in between. It replaces `deleteUserSessions` here.
- **A password that was being set during step 2:** a request that is already running can write its own password over the random one, and
  clearing TOTP would then leave an account that opens with that password alone. Hence the comparison in step 3; a difference is the "stopped
  halfway" case, with TOTP still on, and the next run overwrites that password too.
  - A reset is caught completely: it consumes its link and writes the password in one transaction, and the ending in step 2 waits for that
    link row. After step 2 no link from before can write any more. This holds for an account with a password: an invited
    account skips step 2, so its invitation link stays usable until step 4 and a password set with it in that moment remains. Accepted: the link
    was in the mailbox that gets the new one.
  - **What is left:** `/change-password` reads the old hash, then computes two hashes and only then writes. A request that read before step 2 and
    writes after the commit of step 3 is not seen; that takes only a fraction of a second, but it is longer than steps 2 and 3 themselves. Its caller
    had a session (`mfa` with TOTP on) and the old password, and keeps the new password and a new session, now without TOTP. Using the
    mailed link ends both. If that request finished after the mail, it ended the link as well: a link that does not work is a reason to run
    the command again. Accepted: closing it means changing the endpoint of Better Auth.
  - **Lock order** user row, credential row, `twoFactor` row; step 3 takes no `verification` or `session` row. Better Auth writes the credential row
    after the sessions (`/change-password`) or after the link and the sessions (reset) and then needs at most a `key share` on the user row, for
    the new session. That does not conflict with `for no key update`, but it does with `for update`, which could deadlock here.
    `endOpenAccess`, revoking an invitation and `app.delete_account` take `verification` before the user row, and only the last two go on to the
    credential row, through the cascade: they wait for step 3 or step 3 waits for them, never both.
- **Step 4 waits for the commit of step 3:** it writes the same user row through another connection and would otherwise block on it.
- **Step 5 is last:** before step 4 its own link would be ended too.
- **`--reset-password` alone** changes nothing until the link is used: the old password, TOTP and the sessions stay, as today.
- **Step 3 is SQL on the migrator connection**, not the Better Auth adapter, so that clearing and its audit row succeed or fail together.
  `app_migrator` owns these tables; giving `app_definer` rights on `twoFactor` is not needed.

What a failure leaves, and what to do:

| Fails | State | Recovery |
|---|---|---|
| Step 1, or overwriting in step 2 | password and TOTP as before | run the same command again |
| Ending in step 2 | old password unusable, TOTP on; sessions, waiting logins and links as before | run the same command again |
| Step 3 | TOTP on, no audit row; with both flags the old password is unusable and the sessions, waiting logins and links from before are ended. After a different hash the password that someone else set works, with TOTP | run the same command again |
| Step 4 | TOTP off, audit row written. Both flags: what was open before step 2 is ended. `--reset-mfa` alone: sessions and open links from before stay | run the same command again: step 4 runs again, without a second audit row |
| Step 5 (mail) | everything before it is done; with both flags there is no way in until a link arrives | repair `SMTP_URL`, run with `--reset-password` |

A process that is killed leaves the state of the step it was in. Output, verbatim (`<email>` filled in); a `✓` appears only when its step is
complete, ending included:

- step 2: `✓ old password disabled; sessions, waiting logins and open password links ended.`
- step 4: `✓ 2FA cleared; sessions, waiting logins and open password links ended; at the next login the admin sets up TOTP again.`
- error in step 2, 3 or 4, on stderr, exit code 1:
  `✗ <email>: stopped halfway; the steps with ✓ are done. Fix the cause and run the same command again.`
  On the next line follows only the class and code of the error (such as `DatabaseError 55P03`), never its message, which can hold a host, user
  or row; or, for the two reasons of the script itself: `the account no longer exists` or `another password was set while this command ran`
- the texts of steps 1 and 5 stay as they are.

**Mail server check.** Right after the database guard, so before any connection, the command compares the target with the mail server:
a value that the shell does not set comes unseen from `.env.local`, and then the link of a real admin ends up in a local Mailpit.
`checkMailTarget({ script, origin, databaseUrls, smtpUrl })` in `scripts/db/database-guard.mjs` returns `null` or the refusal text; the script prints
`✗ <text>` and exits 1. It applies with every flag, also when no mail would go out.

- **Target is local** when the host of `APP_ORIGIN` is `127.0.0.1`, `localhost` or `[::1]` and every database host is one of those or `test-db`
  (the lists of that file). Any other host makes the target not local.
- **Mail server is local** when its host is one of those three, is an IPv4 address in `127.0.0.0/8` (`127.` and three more numbers, not a name such as `127.example.com`), is `0.0.0.0`, or is `mailpit` or `test-mailpit` (`compose.yaml`). Capitals
  and one dot at the end do not count. Only the host in the URL counts, not a parameter.
- Target not local and mail server local → refused. Every other combination passes, also a local target with a real mail server.
- **TLS** (ticket 35): to a mail server that is not local, `admin:create` always demands TLS, whatever the target. The command does not know `APP_ENV`,
  and only a local Mailpit has a reason to work without. `SMTP_URL` may then hold no `?` or `#`, and the mailer gets `requireTls: true` (spec
  [create-server](create-server.md), "Start-up checks for mail and environment"); for a local mail server both do not apply, except that `service` in the query is
  refused there too: nodemailer lets it replace the host, so the mail would leave the machine without TLS. `mailNeedsTls(smtpUrl)` next to
  `checkMailTarget` gives that answer from the same host list.
- **Sender:** `senderAddress` of that spec with `MAIL_FROM` from the environment, so the same address as the API. The script checks it right after `checkMailTarget`.

Order: first `APP_ORIGIN` (missing, then not usable), then `SMTP_URL` (the same, then the query), then the combination, then `MAIL_FROM`; the first problem is the only text. Texts,
verbatim; they never hold a URL, host, user or password. `<target>` is `APP_ORIGIN` when that is not local, otherwise `the database`:

- `admin:create refuses: <target> is not local, but SMTP_URL points to a local mail server; nothing was changed. A variable that the shell does not set can come from .env.local (docs/operations/first-admin.md)`
- `admin:create refuses: <NAME> is missing`, for `APP_ORIGIN` or `SMTP_URL` that is not set or empty; the same form as the database guard, and it
  replaces the uncaught error of today
- `admin:create refuses: APP_ORIGIN is not a usable URL`: not parseable, or another scheme than `http:` or `https:`
- `admin:create refuses: SMTP_URL is not a usable mail URL (smtp://user:password@host:port)`: not parseable, another scheme than `smtp:` or
  `smtps:`, or no host. Without a host nodemailer connects to `localhost` (`dist/esm/smtp-connection/index.js:138`), unless a parameter names one;
  both are refused
- `admin:create refuses: SMTP_URL has a query or fragment; a parameter can turn TLS off`
- `admin:create refuses: MAIL_FROM is not a plain email address`

### Recovery of any account with `account:recover`

`pnpm account:recover --email <address>` gives an existing account access again and leaves its role alone. It is a command of its own, not a flag
on `admin:create`: a forgotten flag would make someone admin.

- **Steps:** always 2, 3, 4 and 5 of the table above, in that order, as with both reset flags. Never step 1: the command does not call
  `app.assign_role` and creates no account. There is no option for the second factor alone: whoever knows the old password could then
  set up their own authenticator.
- **`--email`** is the address the account has now, trimmed and in lower case as in `admin:create`. It is the only option; a missing or empty
  value, a second `--email`, another option (also `--reset-mfa` or `--name`) or a loose argument gives the usage text and exit code 2, before the database guard.
- **Order of the checks:** arguments, database guard (`local-and-test`, person route), mail server check, `MAIL_FROM`, and only then a connection. All
  with `account:recover` as the script name; the other words of those texts stay the same.
- **Shared, not copied:** the steps, their errors and the set-up of sender, mailer and `createAuth` move from `scripts/admin-create.mjs` to
  `scripts/db/recovery-steps.mjs`, used by both commands. The caller passes its script name, the text of step 4 and the command to repeat after a
  failed mail. Role, new accounts and flags stay in `admin-create.mjs`.
  - Each command itself imports and calls `guardDatabase` and makes its own migrator pool; the module gets the pool and the URLs as
    values. It neither imports `pg` nor names a `DATABASE_URL` variable, so the scan of production-database-guard AC-8 keeps seeing every entry point.
  - Behaviour and every output text of `admin:create` stay the same.
- **Blocked or deactivated:** the command runs, does not lift it, and says so before step 2. It reads `blocked_at` and `deactivated_at` of the account it
  just looked up; with both set it says `blocked`, through `accountRejection` (`src/core/api/auth/session-policy.ts`), so the order is decided in one place.
- **Admin:** keeps the role, and has to set up TOTP again before any admin permission works. For a `user` TOTP stays optional.
- **`AUTH_SECRET`:** the steps read no stored TOTP secret, so the command also works when the secret that encrypted it is gone.

The failure table above holds, read as "both flags", with one difference: after a failed step 5 the same command runs again. Running it again always
starts over: it adds no second audit row when TOTP is already off, and it also disables a password that was set in the meantime.

Output, verbatim (`<email>` filled in). Step 2, "stopped halfway" with its reasons, and the success line of step 5 are the texts of
`admin:create`; the others:

- arguments, on stderr: `Usage: pnpm account:recover --email <address>`
- unknown address, on stderr, exit code 1: `✗ <email>: no account with this address; nothing was changed.`
- blocked or deactivated, on stdout: `! <email>: this account is blocked and stays blocked; signing in works only after an administrator lifts that.`, or
  twice `deactivated` instead of `blocked`
- step 4: `✓ 2FA cleared; sessions, waiting logins and open password links ended; after signing in the person can set up TOTP again.`
- failed mail, on stderr, exit code 1:
  `✗ <email>: the link could not be sent (SMTP). Check SMTP_URL and then run again: pnpm account:recover --email <email>`

**Abuse.** The command turns two factors into one: afterwards the mailbox alone opens the account.

| Abuse | What stops it, or what is left |
|---|---|
| Someone poses as the person (the main risk) | Only the operator can stop this, before the command: reach the person through a contact detail that was known before the request, never by answering the request or with a number from it (runbook) |
| The attacker already reads the mailbox | The operator asks whether the mailbox is still only theirs; in doubt do not run it. The operator also compares the current address with the known one: someone with a session may have changed it. Left: the command cannot see this |
| The attacker knows the old password, or has a session or an open link | Steps 2 and 4 end all of them; TOTP goes only after the password. Left: the accepted fraction of a second with `/change-password` above |
| An agent or a script runs it on a real database | The database guard: only a person in their own terminal, who types the host name |
| An operator misuses it | Whoever has `MIGRATOR_DATABASE_URL` can already do more. Left as a trace: the mail to the person and, only when a second factor was cleared, the row `core.account.reset_mfa` (without a name, OV-5) |

**Undo.** There is none for the account: the old password, TOTP secret and recovery codes are gone. After a run for the wrong address that person sets
a new password through the mail. If the request turns out to be false, the
attacker reads that mailbox, so a new link alone lets them in again:

1. Block the account on `/admin/accounts`; that ends its sessions. Then compare its address with the known one: with a session the attacker can have
   changed it, and a new link would go to them. Changed? Then the account stays blocked. The only administrator cannot be blocked
   (LAST_ADMIN): first make another one with `admin:create`, on a trusted address, who then blocks this one.
2. Reach the real person through the known contact detail. Run the command again only once they confirm that the mailbox is theirs alone again. Cannot
   they get it back? Then the account stays blocked: changing its address is out of scope.
3. Unblock only after the person confirms, through that same contact detail, that they set the new password themselves. Link expired? Run again,
   still blocked.

The feature itself has no migration; reverting the PR removes it.

## Routes and error codes

| Method | Path | Permission | Error codes |
|---|---|---|---|
| POST | `/api/auth/sign-in/email` (Better Auth) | public (§3) | `INVALID_CREDENTIALS`, `RATE_LIMITED` |
| POST | `/api/auth/two-factor/verify-totp` (Better Auth) | half logged in, or logged in while enrolling | `INVALID_TOTP`, `UNAUTHENTICATED` (web: back to the password form with the notice "Je sessie is verlopen. Log opnieuw in."), `RATE_LIMITED` (also after the attempt limit of one sign-in) |
| POST | `/api/auth/two-factor/enable` (Better Auth) | logged in | `INVALID_CREDENTIALS` (only a wrong password), `UNAUTHENTICATED`, `RATE_LIMITED`, `CSRF_REJECTED`; anything else `INTERNAL_ERROR` |
| POST | `/api/auth/two-factor/get-totp-uri` (Better Auth) | logged in; with TOTP on an `mfa` session (spec [eigen-account](eigen-account.md), AC-19) | `MFA_REQUIRED`; the rest: spec eigen-account |
| POST | `/api/auth/reset-password` (Better Auth; accepting an invitation) | public (§3), token | `INVITATION_INVALID`, `VALIDATION` |
| POST | `/api/auth/sign-out` (Better Auth) | logged in | — |
| GET | `/api/me` → `{ id, name, email, role, twoFactor, staySignedIn }` (`twoFactor` since spec accountbeheer-uitbreiding AC-27; `staySignedIn` since spec stay-signed-in; English names since spec eigen-account AC-15) | `me:read` (`user`, `admin`) | `UNAUTHENTICATED`, `MFA_REQUIRED` |
| GET | `/api/accounts?q=&role=&status=&sort=&page=&limit=` → `{ items, page, pageSize, total }` (since spec page-buttons) | `accounts:read` | `VALIDATION`, `FORBIDDEN`, `MFA_REQUIRED` |
| POST | `/api/accounts/invite` `{ name, email, role }` | `accounts:invite` | `ALREADY_EXISTS`, `VALIDATION`, `FORBIDDEN`, `MFA_REQUIRED` |
| POST | `/api/accounts/:id/reinvite` | `accounts:invite` | `NOT_FOUND`, `ALREADY_ACTIVE`, `FORBIDDEN`, `MFA_REQUIRED` |
| POST | `/api/dev/login-as` `{ role }` → 204 (until AC-61 `{ rol }`) | only `APP_ENV=local`, otherwise 404 | `NOT_FOUND`, `VALIDATION`, `CSRF_REJECTED` |

- **Invitation (owner decision):** `invite` creates the account right away (status `invited`, `emailVerified` only after setting) and sends
  through Better Auth a link to set the password (valid for 7 days). The public `/api/auth/request-password-reset` is closed
  (no "forgot password" in this series). Exact Better Auth configuration: ADR 0013.
  The admin fills in the name when inviting; the invitation screen asks only for the password (owner decision, 2026-10-09).
- **Roles (owner decision, 2026-10-10):** one account has one role. The role switcher shows every role from `ROLES`
  (`src/core/shared/can.ts`); every role has a seed account and a name (`Record<Role, …>`, so a new role without those two is
  a type error). A new role also needs a migration (CHECK on `user_roles.role`).
- **Dev route (owner decision):** exception (closed list) in framework §3 (ADR in PR 7). Really logs in as the seed account of the role;
  for the admin the server fills in the TOTP code with the fixed local secret. Not registered outside `local`.
- `/api/auth/sign-up/email`, magic link and `trustDevice` are off.

## Integration

n/a — no new external service; the invitation mail goes through Better Auth over the existing SMTP connection (locally Mailpit).

## Copy the shape of

The first screens and routes of the template had no existing shape to copy (see Reuse and UX). For the emergency recovery:

- `src/core/api/auth/end-open-access.ts` — begin, commit and rollback on one client, for step 3 in `scripts/db/recovery-steps.mjs`.
- `db/migrations/20261104160000_integration_switches.sql` — a definer function that lets `app_migrator` without an actor through and writes its audit row.
- `scripts/db/database-guard.mjs` — a pure check that returns `null` or the refusal text.

For `account:recover`:

- `scripts/admin-create.mjs` — the order of the checks; the steps and their errors are in `scripts/db/recovery-steps.mjs`.
- `test/auth/admin-create-recovery.int.test.ts` — running the real script, holding a lock, counting mails and audit rows.

## Reuse and UX

- **Existing components:** none yet (phase 1, part 3c delivers Button, Input, Field, Card, Dialog). New in the kit: `DropdownMenu`, `Table`, `Select`;
  layout blocks `AppShell`, `Sidebar` (items per role through registration), `Topbar`, `CenteredCard`.
- **States per screen:** login/TOTP/invitation: empty form, busy (button off, "Bezig…"), error (message above the form), success (redirect).
  Accounts: loading, empty, error through `<AsyncView>`; inviting: busy, success (message), error per field. Stale: n/a (no cache indication).
- **All visible text verbatim:**

| Place | Text |
|---|---|
| Login | title "Sign in"; fields "Email address", "Password"; button "Sign in"; error "Email address or password is incorrect." |
| TOTP | title "Verification code"; explanation "Enter the 6-digit code from your authenticator app."; field "Code"; button "Confirm"; error "This code is incorrect. Try again." |
| Set up TOTP | title "Set up two-step verification"; explanation "Scan the QR code with your authenticator app and then enter the code."; link "Cannot scan it? Show the key"; field "Code"; button "Activate" |
| Invitation | title "Set password"; fields "Password", "Repeat password"; help text "At least 12 characters."; button "Set password"; error "This invitation has expired or has already been used. Ask an administrator for a new one."; mismatch "The passwords do not match." |
| After setting | on `/login`: "Your password has been set. Sign in to continue." |
| Main menu | "Home", "Dashboard" |
| Topbar | theme switch (toggle, accessible name "Dark theme"; the choice is kept in the browser; owner decision 2026-10-10); profile button with initials (accessible name "Profile menu" plus the initials, e.g. "Profile menu AV": the visible text is in the name, WCAG 2.5.3; owner decision 2026-11-30); menu item "Sign out" |
| Home | title "Home" (otherwise empty) |
| Dashboard | title "Dashboard"; link "Accounts"; link "Design system" to `/design-system`, visible only to whoever has `design-system:read` (admin); no sidebar item (since #51; earlier only locally, owner decision 2026-10-10) |
| Accounts | title "Accounts"; columns "Name", "Email address", "Role", "Status"; roles "User", "Administrator"; status "Active", "Invited"; action "Invite again" (since spec accountbeheer-uitbreiding an item in the menu "Actions for {name}"); button "Invite account"; empty "No accounts yet."; the range and the page buttons of `PagedView` (spec page-buttons) |
| Invite (dialog) | title "Invite account"; fields "Name", "Email address", "Role"; buttons "Send invitation", "Cancel"; success "The invitation for {email} is ready to be sent." (since spec mail-outbox part C; earlier "Invitation sent to {email}."); exists "There is already an account with this email address." |
| Dev switcher (local only) | on every screen (also `/login` and logged in) a tab on the right (accessible name "Switch role (local only)"); a click slides in a panel with heading "Sign in locally as", one button per role ("User", "Administrator"; the current one marked) and "Close"; Esc closes. No longer on the login screen or in the profile menu (owner decision, 2026-10-10) |
| General | session expired: to `/login` with "Your session has expired. Sign in again."; no rights: "You do not have access to this page."; mail subject "Invitation to {appName}" |
| Additional (texts by the agent, owner approval 2026-10-10) | accessible names "QR code for your authenticator app", "Actions" (hidden column heading), "Main menu", "Open menu", "Close"; label "Key"; validation "Enter a valid email address.", "Enter your password.", "Enter the 6 digits.", "Enter a name."; after re-inviting "The invitation for {email} is ready to be sent." (since spec mail-outbox part C); `ALREADY_ACTIVE` "This account is already active. A new invitation is not needed."; `LAST_ADMIN` "At least one administrator must remain." |

- **Focus order and keyboard:** focus starts on the first field; Enter submits; after an error the focus goes to the message (`role="alert"`).
  Sidebar and profile menu fully by keyboard (Esc closes the menu, focus back on the button); the dialog traps the focus and Esc cancels.

## Acceptance criteria

- **accounts/AC-1** — Given an anonymous visitor, when he opens another route, then he lands on `/login` without a sidebar or topbar. Test: `e2e/accounts.spec.ts`
- **accounts/AC-2** — Given a `user`, when he logs in, then he sees `/` with "Home" in the main menu, and the profile menu. Test: `e2e/start-screens.spec.ts`
- **accounts/AC-3** — Given an admin with TOTP, when he enters his password and code, then he sees `/admin` with the link "Accounts". Test: `e2e/accounts.spec.ts`, `e2e/start-screens.spec.ts`
- **accounts/AC-4** — Given an admin without TOTP, when he logs in with his password, then he first gets "Tweestapsverificatie instellen"
  and his admin routes give `MFA_REQUIRED` until the code is correct. Test: `test/api/me.int.test.ts`
- **accounts/AC-5** — Given an admin with MFA, when he invites "Nieuwe Gebruiker" with `nieuw@template.test` as "Gebruiker", then there is a mail in Mailpit and
  the account with status "Uitgenodigd" is in the list. Test: `test/api/accounts.int.test.ts`
- **accounts/AC-6** — Given that invitation, when the invitee sets his password, then he lands on `/login` with the confirmation, he can
  log in and the status is "Actief". Test: `test/api/accounts.int.test.ts`
- **accounts/AC-7** — Given a `user`, when he opens `/admin` or `/api/accounts`, then he sees "Je hebt geen toegang tot deze pagina." / gets `FORBIDDEN`. Test: `test/api/accounts.int.test.ts`
- **accounts/AC-8** — Given `APP_ENV=local`, when someone clicks "Beheerder" in the dev switcher, then he is logged in as `admin@template.test`
  with an MFA session; given another `APP_ENV`, `/api/dev/login-as` gives 404 and the production bundle does not contain the switcher. Test: `test/ui/bundle.test.ts`
- **accounts/AC-9** — Given one admin, when something changes his role or deletes the account, then that fails with `LAST_ADMIN`. Test: `test/auth/roles.int.test.ts`
- **accounts/AC-10** — Given a logged-in user, when he chooses "Uitloggen", then the session is gone from the database and the next request gives 401. Test: `test/auth/auth.int.test.ts`

Emergency recovery with `admin:create` (AC-11 to AC-28: spec [accountbeheer-uitbreiding](accountbeheer-uitbreiding.md); the number 42 is skipped, a
fixture in `test/rails/check-docs-ac.test.ts` names it and would make it count as built):

- **accounts/AC-29** — Given an admin with a password and TOTP, a session, a login that waits for its second step and an open reset link, when
  `admin:create` runs with `--reset-mfa --reset-password`, then exit code 0; the old password gives the same 401 as a wrong one, the session gives 401, the
  waiting login gets no session with a correct code, the earlier link gives 400 `INVALID_TOKEN`, and TOTP is off. There is one new mail, the reset
  mail; its link expires within 1 hour, and after setting a password with it that password alone gives a session. The output has the verbatim lines
  of step 2 and step 4, in that order. Test: `test/auth/admin-create-recovery.int.test.ts`
- **accounts/AC-30** — Given the account of AC-29 and a transaction that holds its `twoFactor` row, when the command runs with both flags, then
  exit code 1 and the "stopped halfway" text; the old password gives the same 401 as a wrong one, the session and the earlier link are gone, TOTP is
  still on, the waiting login gets no session with a correct code, and there is no mail and no row `core.account.reset_mfa`. The output has the line of step 2 and not that of step 4. After the release the same command gives exit code 0, one such row and the reset mail.
  Test: `test/auth/admin-create-recovery.int.test.ts`
- **accounts/AC-31** — Given an admin with a password and TOTP, when the command runs with both flags and an unreachable mail server, then exit code 1 and
  the existing text that names `--reset-password`; the old password gives 401 and TOTP is off. Then `--reset-password` alone with a working mail
  server gives exit code 0 and the reset mail, not the invitation. Test: `test/auth/admin-create-recovery.int.test.ts`
- **accounts/AC-32** — Given an invited account without a password and with an open invitation link, when the command runs with both flags, then the
  old link gives 400 `INVALID_TOKEN`, there is one new invitation mail, and the account still has no credential account. Test: `test/auth/admin-create-recovery.int.test.ts`
- **accounts/AC-33** — Given the account of AC-29, when the command runs with `--reset-mfa` alone, then the session, the waiting login and the open link are
  ended as in AC-29, no mail goes out, and the existing password alone gives a session with strength `password`. Test: `test/auth/admin-create-recovery.int.test.ts`
- **accounts/AC-34** — Given an admin with TOTP, when the command runs with `--reset-mfa`, then there is exactly one row `core.account.reset_mfa` with `actor_id`
  null, `db_role` `app_migrator`, `target_type` `account`, `target_id` the account, `request_id` null and `details` `{}`. Running it again adds no row,
  and still ends a session that was opened in between. Test: `test/auth/admin-create-recovery.int.test.ts`
- **accounts/AC-35** — Given an admin with TOTP and a lock on `app.audit_log` that stops an insert, when the command runs with `--reset-mfa`, then exit code 1 and
  the "stopped halfway" text with code `55P03`, `twoFactorEnabled` and the `twoFactor` row are unchanged, and there is no row `core.account.reset_mfa`. Test: `test/auth/admin-create-recovery.int.test.ts`
- **accounts/AC-36** — Given an admin with a password, TOTP and a session, when the command runs with `--reset-password` alone, then the reset mail goes out, the
  session keeps working, TOTP stays on and the old password is still accepted, until the link is used. Test: `test/auth/admin-create-recovery.int.test.ts`
- **accounts/AC-37** — `app.audit_second_factor_reset`: as `app_migrator` without an actor it writes exactly the row of AC-34; with an actor, also an admin
  with MFA, it fails with 42501, and for an unknown or null ID with `NOT_FOUND`, without a row. `app_authenticated`, `api_user`, `auth_service`,
  `app_jobs` and `PUBLIC` may not execute it. Test: `db/tests/second_factor_reset.sql`
- **accounts/AC-38** — `checkMailTarget` gives the "is not local" text for a target with `https://app.example.invalid` or a database on `db.example.invalid`, together
  with a mail server on `127.0.0.1`, `127.0.0.2`, `0.0.0.0`, `localhost`, `LOCALHOST`, `localhost.`, `[::1]`, `mailpit` or `test-mailpit`. It gives `null` for a mail
  server on `smtp.example.invalid` or `localhost.example.invalid` with any target, and for a local mail server with `http://localhost:5173` and a database on
  `127.0.0.1` or `test-db`. Test: `test/scripts/mail-target.test.ts`
- **accounts/AC-39** — `checkMailTarget` gives the "not a usable" text for `SMTP_URL` or `APP_ORIGIN` with any target, for each case named with those texts,
  and the "is missing" text when one is undefined or empty. With both missing or unusable the text names `APP_ORIGIN`; an unusable `SMTP_URL` wins
  over the "is not local" text. No refusal contains the URL, the host, the user or the password. Test: `test/scripts/mail-target.test.ts`
- **accounts/AC-40** — Given `scripts/admin-create.mjs` with local database URLs on a closed port, `APP_ORIGIN=https://app.example.invalid` and a local `SMTP_URL`, then exit
  code 1 and stderr is only the refusal of AC-38, so no connection was tried; with a refused database URL the text of the database guard comes
  first. Test: `test/scripts/mail-target.test.ts`
- **accounts/AC-41** — Given an admin with a password, TOTP and an open reset link, and a second connection that holds the `verification` row of that
  link `for update`, when the command runs with `--reset-mfa` alone, then exit code 1 and the "stopped halfway" text without the line of step 4;
  TOTP is off, there is one row `core.account.reset_mfa` and the link still exists. After the release the same command gives exit code 0 and the
  line of step 4; the link is gone and there is still one such row. Test: `test/auth/admin-create-recovery.int.test.ts`
- **accounts/AC-43** — Given the account of AC-29 and a second connection that holds the `verification` row of its link `for update`, when the command
  runs with both flags, waits for that row, and another password is then written to the credential row before the release, then exit code 1 and the
  "stopped halfway" text with the reason `another password was set while this command ran`; TOTP is still on, there is no row `core.account.reset_mfa` and no mail, and that other password gives no session without
  a code. The same command again gives exit code 0, and that password then gives the same 401 as a wrong one. Test: `test/auth/admin-create-recovery.int.test.ts`

TLS and sender of `admin:create` (ticket 35):

- **accounts/AC-44** — `checkMailTarget` gives the "query or fragment" text for `smtp://smtp.example.invalid?requireTLS=false`,
  `smtps://smtp.example.invalid?tls.rejectUnauthorized=false` and `smtp://smtp.example.invalid#x`, with a local and with a remote target, and `null` for `smtp://127.0.0.1:1025?pool=true` with
  a local target, but the same text for `smtp://127.0.0.1:1025?service=gmail`. `mailNeedsTls` is `false` for every local mail server of AC-38 and `true` for `smtp.example.invalid`, `localhost.example.invalid`,
  `127.example.invalid` and `127.0.0.1%2eexample.invalid`. The text does not hold
  the URL, host, user, password or parameter. Test: `test/scripts/mail-target.test.ts`
- **accounts/AC-45** — Given an SMTP server in the test that offers no STARTTLS and is reached through the machine's own host name (so not a local name), when
  `admin:create` runs for a new address, then exit code 1 with the existing "could not be sent (SMTP)" text, and that server received no `AUTH`, `MAIL` or `DATA`.
  Test: `test/auth/admin-create-mail.int.test.ts`
- **accounts/AC-46** — Given `MAIL_FROM=sender@template.test`, when `admin:create` invites a new address, then the mail in Mailpit comes from that address; without the
  variable it comes from `no-reply@<host of APP_ORIGIN>`. With `MAIL_FROM=not-an-address` and database URLs on a closed port: exit code 1 and only the `MAIL_FROM`
  text, so no connection was tried. Test: `test/auth/admin-create-mail.int.test.ts`

Recovery of any account with `account:recover`:

- **accounts/AC-47** — Given a `user` with a password and TOTP, a session, a login that waits for its second step and an open reset link, when
  `account:recover` runs, then exit code 0; the old password gives the same 401 as a wrong one, the session gives 401, the waiting login gets no session
  with a correct code, the earlier link gives 400 `INVALID_TOKEN`, and TOTP is off. There is one new mail, the reset mail, and after
  setting a password with it that password alone gives a session. The output has the verbatim lines of steps 2, 4 and 5, in that order. Test: `test/auth/account-recover.int.test.ts`
- **accounts/AC-48** — Given the account of AC-47, when the command has run, then its role is still `user`, there is exactly one new audit row about the account,
  the `core.account.reset_mfa` of AC-34, and `/api/accounts` gives that person `FORBIDDEN`. Test: `test/auth/account-recover.int.test.ts`
- **accounts/AC-49** — Given an address without an account, when the command runs, then exit code 1 and stderr is only the "no account" text; there is still no
  account with that address and no mail to it. Test: `test/auth/account-recover.int.test.ts`
- **accounts/AC-50** — Given the account of AC-47 and a transaction that holds its `twoFactor` row, when the command runs, then exit code 1, the "stopped
  halfway" text and code `55P03`; the old password gives 401, the session, the open link and the waiting login are dead, TOTP is still on, and there is no mail and no row `core.account.reset_mfa`. After the release the same command
  gives exit code 0, one such row and the reset mail. Test: `test/auth/account-recover.int.test.ts`
- **accounts/AC-51** — Given a `user` with a password and TOTP, when the command runs with an unreachable mail server, then exit code 1 and the "failed mail" text
  that names `account:recover`; the old password gives 401 and TOTP is off. The same command with a working mail server then gives exit code 0
  and one reset mail, and there is still one row `core.account.reset_mfa`. Test: `test/auth/account-recover.int.test.ts`
- **accounts/AC-52** — Given an `admin` with a password and TOTP, when the command runs with that address in capitals and with spaces around it, then exit code 0, TOTP is off, the role is still `admin` and there is no new
  audit row about the role. Test: `test/auth/account-recover.int.test.ts`
- **accounts/AC-53** — Given a blocked `user` with a password and TOTP, when the command runs, then exit code 0 and the first line is the "blocked" text; the old password gives 401, TOTP is off, `blocked_at` is
  unchanged, setting a password through the new mail succeeds, and signing in with it gives 403 `ACCOUNT_BLOCKED`. With `deactivated_at` set as well the first line
  is the same. Test: `test/auth/account-recover.int.test.ts`
- **accounts/AC-54** — Given a deactivated `user` with a password and TOTP, when the command runs, then exit code 0 and the first line is the "deactivated" text; the old password gives 401, TOTP is off,
  `deactivated_at` is unchanged, setting a password through the new mail succeeds, and signing in with it gives 403 `ACCOUNT_DEACTIVATED`. Test: `test/auth/account-recover.int.test.ts`
- **accounts/AC-55** — Given an invited `user` without a password and with an open invitation link, when the command runs, then the old link gives 400 `INVALID_TOKEN`,
  there is one new invitation mail, the role is still `user`, and the account still has no credential account. Test: `test/auth/account-recover.int.test.ts`
- **accounts/AC-60** — Given a `user` whose TOTP secret was encrypted with another `AUTH_SECRET` than the command gets, when the command runs, then exit code 0, TOTP is
  off and the reset mail is there. Test: `test/auth/account-recover.int.test.ts`
- **accounts/AC-56** — Given `scripts/account-recover.mjs` without `--email`, with an empty one, with `--reset-mfa`, with `--name x`, with a loose argument or with a
  second `--email` next to a valid one, and a refused database URL, then exit code 2 and stderr is only the usage text. Test: `test/scripts/account-recover.test.ts`
- **accounts/AC-57** — Given that script without a terminal and database URLs on `db.example.invalid`, then exit code 1 and stderr is only
  the "not local or test" text of the database guard with `account:recover` as the name. Test: `test/scripts/account-recover.test.ts`
- **accounts/AC-58** — Given that script with local database URLs on a closed port, `APP_ORIGIN=https://app.example.invalid` and a local `SMTP_URL`, then exit code 1 and
  stderr is only the "is not local" text of the mail server check with `account:recover` as the name. Test: `test/scripts/account-recover.test.ts`
- **accounts/AC-59** — Given that script with local database URLs on a closed port, a local `APP_ORIGIN` and `SMTP_URL`, and `MAIL_FROM=not-an-address`, then exit code 1 and
  stderr is only the `MAIL_FROM` text with `account:recover` as the name. Test: `test/scripts/account-recover.test.ts`

English field of the dev login (ADR 0116; hard switch, as eigen-account OV-10):

- **accounts/AC-61** — Given an app with a dev login, when `POST /api/dev/login-as` gets `{ role: 'admin' }`, then it answers 204 with the cookies of the dev login,
  which was called with `admin`. Test: `src/core/api/http/dev-login.test.ts`
- **accounts/AC-62** — Given that app, when the body is `{ rol: 'admin' }` or `{ role: 'admin', rol: 'admin' }`, then 400 `VALIDATION`, no cookie, and the dev login
  is not called. Test: `src/core/api/http/dev-login.test.ts`
- **accounts/AC-63** — `devLoginAs('user')` of the API client sends exactly the body `{"role":"user"}` to `/api/dev/login-as`.
  Test: `src/core/web/lib/api-client-dev-login.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Unknown email address or wrong password | the same message, the same response time | `INVALID_CREDENTIALS` |
| Too many attempts (login, TOTP) | "Te veel pogingen. Probeer het over een paar minuten opnieuw." | `RATE_LIMITED` |
| Invitation expired, already used or unknown token | one message, no distinction | `INVITATION_INVALID` |
| Inviting an existing account (also `invited`) | error message; for `invited` there is "Opnieuw uitnodigen" | `ALREADY_EXISTS` |
| Re-inviting an active account | refused | `ALREADY_ACTIVE` |
| Re-inviting | the old link expires, the new one is valid for 7 days | — |
| Two admins invite the same address at the same time | exactly one succeeds | `ALREADY_EXISTS` |
| The last two admins demote each other at the same time | exactly one succeeds (spec [rollenregister](rollenregister.md), AC-10) | `FORBIDDEN` |
| Password shorter than 12 characters | field error "Minstens 12 tekens." | `VALIDATION` |
| Session expired (idle 12 h, absolute 7 d) | to `/login` with a message | `UNAUTHENTICATED` |
| Admin loses his TOTP phone and has no recovery code | `pnpm admin:create --email … --reset-mfa` (runbook); no UI | — |
| A `user` loses his TOTP phone and has no recovery code | `pnpm account:recover --email …` after the check of the person (runbook); no UI | — |
| `account:recover`, and the link expires unused or does not work | run the same command again; for an active account an admin can also send a reset link | — |
| `account:recover` on an account without TOTP | the password is disabled, everything open ended and the link mailed; no audit row | — |
| The account is removed or its address changes in the moment between the lookup and the mail | accepted, also for `admin:create`: Better Auth sends nothing and reports no error, so step 5 still prints its `✓`; no mail arrives, and running again gives the "no account" text | — |
| The mail step fails for another reason than SMTP (a database error, or the account got a password just then) | the same "failed mail" text and exit code 1; running again is the way out there too | — |
| `account:recover` for someone who no longer has the mailbox | not possible: the link goes only to the address of the account | — |
| Both flags, and the reset link expires unused | the old password stays unusable; run again with `--reset-password`, or another admin sends a reset link | — |
| `--reset-mfa` alone on an invited account | its open invitation link ends too; `--reset-password` sends a new one | — |
| `--reset-mfa` while TOTP is off and nothing is being set up | everything open is ended, no audit row | — |
| A blocked or deactivated account | the command does not lift that; the account still cannot log in (runbook) | — |
| Two people run the command at the same time | the later run can end the link of the earlier one; the newest mail counts | — |
| Real environment whose mail server listens on localhost (a relay on the machine, a tunnel) | refused; use the full host name of that server (OV-1) | — |
| Remote database through a tunnel on localhost | counts as local; a real `APP_ORIGIN` still makes the target not local | — |
| Seed or `admin:create` against a non-local database / outside `local` | the seed refuses; `admin:create` does work elsewhere, after a person types the host name (spec production-database-guard) | — |

## Also affects

- The mutations `invite` and `reinvite` invalidate the query `accounts`. After logging out the whole query cache is cleared.
- Framework §3 gets the exception for `/api/dev/login-as` (with an ADR); `src/shared/permissions.ts` gets `me:read`, `accounts:read`, `accounts:invite`.
- Error codes `INVALID_CREDENTIALS`, `INVALID_TOTP`, `INVITATION_INVALID`, `ALREADY_ACTIVE`, `LAST_ADMIN`, `MFA_REQUIRED`, `RATE_LIMITED` in the registry;
  texts in `src/web/copy/errors.ts`, and of the codes that moved to core (spec [account-module](account-module.md)) in `src/core/web/copy/errors.ts`. Limits in `src/shared/limits.ts`: password ≥ 12, page size 25, invitation 7 days.
- **Emergency recovery (AC-29 to AC-43)**, risk work and critical (auth, `security definer`, audit log); the owner lands it:
  - `scripts/admin-create.mjs`, `scripts/db/database-guard.mjs`, a new migration, `db/schema.snapshot.sql` (generated, from CI). `check:migrations`,
    `check:secdef` and the function catalog `db/tests/functions.sql` (one row, class `intern`) apply; no policy, permission, route, error code, UI text
    or row in `test/security/resources.ts`.
  - `docs/operations/first-admin.md`: the table under "Steps" and the paragraph after it (what each flag ends, and when), the output under
    "Verification", what to do after a failure, and the mail server check with its host name advice.
  - `docs/framework.md` R-DB-16 and its copy in `.claude/rules/api.md`: the 2FA reset of the emergency command through
    `app.audit_second_factor_reset`; the writers in `.claude/rules/database.md`.
  - Existing tests that change, because the migration adds a definer function (R-TEST-02): `test/rails/check-secdef.test.ts`, whose exact list of
    definer functions per migration gets one entry, and `db/tests/functions.sql`, one row in the catalog. No other assertion changes.
  - Ticket 33 (`docs/plans/backlog/framework-refactor-tickets/33-second-factor-and-recovery.md`): tick the three boxes of the second PR.
  - `.kit/starter.json`: `test/scripts/mail-target.test.ts`, next to `test/scripts/database-guard.test.ts`; so it imports no factory test helper.
  - Changelog fragment with "Bij een update": the migration, the new refusal, and that `--reset-mfa` also ends open links.
  - No action list or screen validates audit actions: the CHECK on `action` accepts the new one (it allows no digits, hence `reset_mfa`), and
    `GET /api/me/export` shows the row to the person with actor `system` (spec [privacy](privacy.md), part D).
  - No ADR: ADR 0051 point 2 and ADR 0043 point 5 already cover it.
- **TLS and sender (AC-44 to AC-46), risk work (recovery path):** `scripts/admin-create.mjs`, `scripts/db/database-guard.mjs`, and in `docs/operations/first-admin.md` the section "The mail server check" (TLS, no
  query) and the list of environment variables (`MAIL_FROM`, the same value as the API). No existing assertion changes. The changelog fragment of create-server names that
  `admin:create` now needs TLS and refuses a query for every mail server that is not local, also with a local target.
- **`account:recover` (AC-47 to AC-60)**, risk work (recovery path, R-WORK-04); no migration, route, permission, error code or UI text; the owner lands it:
  - Files: `scripts/account-recover.mjs`, `scripts/db/recovery-steps.mjs`, `test/auth/account-recover.int.test.ts`, `test/scripts/account-recover.test.ts`.
    Changed: `scripts/admin-create.mjs` (only the move) and the comment above `checkMailTarget` in `scripts/db/database-guard.mjs`.
  - `package.json` and `starter/package.json`: `"account:recover": "node --env-file-if-exists=.env.local scripts/account-recover.mjs"`. `.kit/starter.json`,
    `files`: both scripts and `test/scripts/account-recover.test.ts`, which therefore imports no factory test helper.
  - Existing tests that change, because each holds an exact list (R-TEST-02): `test/scripts/starter-started-scripts.test.ts` (AC-5, one entry) and
    `test/rails/database-guard-scripts.test.ts` (one entry, `helper`). `test/auth/admin-create-recovery-harness.ts` may get an optional role and script
    name. No assertion about `admin:create` changes.
  - `docs/operations/first-admin.md`, no new page: the refusals of both checks already point there, and it holds the prerequisites. A new section for an
    account that is not an admin: first a recovery code; the check of the person (see "Abuse"), noted with who asked, who ran it and how it was
    checked; the command; what the person does next (password, TOTP and new recovery codes on `/account`); a failure and a false request (see "Undo"). Its
    texts about `admin:create` in "A database that is not local or test" and "The mail server check" then name both commands.
  - `docs/operations/auth-key-rotation.md`: "The API refuses the value" and "The old secret is gone" name the command for an ordinary user with TOTP, one account at a
    time; "After a leak" uses it for ordinary users with TOTP and keeps the reset link for those without; "Not there yet" keeps only the
    re-encryption, and the sentences that point there for this gap go.
  - `docs/operations/incidents.md`: the row "One account is abused" gets the way back, with the conditions of "Undo" (mailbox theirs alone, unblock only after they confirm the new password). `docs/README.md`: the row of the administrator
    runbook also names recovering a user.
  - `docs/framework.md` R-DB-16, its copy in `.claude/rules/api.md`, the writers in `.claude/rules/database.md`, and the comment and reason in
    `db/tests/functions.sql`: `app.audit_second_factor_reset` is called by both commands.
  - `docs/framework.md` R-REL-01 and the same sentence in spec `production-database-guard`: `account:recover` joins the closed list of commands that accept
    another database. Spec `create-server` (TLS rule and shared sender) and ticket 44 name it too.
  - `docs/plans/backlog/second-factor-reencryption.md`: part B is decided (option 1) and points here; part A stays open. Changelog fragment with "Bij een
    update": the new command and its line in `package.json`.
  - Specs `production-database-guard`, `starter-hollow-scripts`, `audit-log`, `eigen-account` and `accountbeheer-uitbreiding`, and ADR 0043 and 0113, name the command
    (done with this spec). No new ADR: the decision to recover through a command and not a screen is ADR 0113 point 6.
- **English field of the dev login (AC-61 to AC-63)**, ultra (a login path and the text of a rule): `devLoginHandler` in `src/core/api/http/create-app.ts` and
  `devLoginAs` in `src/core/web/lib/api-client.ts`. `src/core/api/dev/` and the role switcher in `src/web/dev/` do not change: they pass a role, not the body.
  - `docs/framework.md` R-EXC-05: `{ rol: 'user' | 'admin' }` becomes `{ role: 'user' | 'admin' }` and nothing else (OV-6). ADR 0043 point 13 keeps the name of
    its time.
  - Existing tests that change, only the key in the body (R-TEST-02): `dev-login.test.ts` and `dev-login-roles.test.ts` in `src/core/api/http/`,
    `src/core/api/server/compose.test.ts`, `test/auth/dev-login.int.test.ts`, `test/auth/roles-register.int.test.ts` and `e2e/accounts.spec.ts`. Their
    refusal cases must take the new key too; with `rol` they would be refused for the wrong reason and prove nothing.
  - Update of an app: only an own script that calls the route locally sends `role`. In production the route does not exist, so no deploy step.
  - In the same PR two leftover Dutch words in comments and one in a test helper, without an effect on behavior: `src/core/api/auth/invitations.ts` (status `invited`) and
    `src/core/web/account/testing.tsx` ("login screen"; no test reads that text).

## Out of scope

Self-registration, magic link, "forgot password", backup codes for TOTP, changing a role or blocking/deleting an account through the UI,
editing a profile, session management per device, searching and filtering in the account list, changing an email address.
For the emergency recovery: an audit row for the other steps of `admin:create` (OV-3), a real environment with a local `APP_ORIGIN` (OV-4),
and the same mail server check in the API itself.
For `account:recover`: a button on `/admin/accounts`, more than one account per run, changing the address of the account, lifting a block or deactivation,
and re-encrypting TOTP secrets (`docs/plans/backlog/second-factor-reencryption.md`, part A).

## Test plan

- **Unit:** `can()` per permission × role × session strength; zod schemas (email, role, password length equal to `limits.ts`); copy word list.
- **pgTAP:** every policy by name (`user_roles_select_own`, `user_roles_select_admin`, policy `to app_definer`); `app.accounts` only for an admin with MFA;
  last-admin trigger; function catalog and RLS invariants.
- **Integration (`pnpm test:db`):** per route a test per forbidden role (`FORBIDDEN`) and for an admin without MFA (`MFA_REQUIRED`); invalid input;
  race tests "invite the same address twice" and "last two admins"; `/api/dev/login-as` 404 outside `local`; seed guard.
- **E2E (`pnpm ui:check`, real stack, CSP on):** AC-1 to AC-8 and AC-10, with the invitation mail from Mailpit; axe at 375 and 1280 px for
  login, TOTP, invitation, home, dashboard and accounts; a test that the production bundle contains no dev switcher.
- **Emergency recovery:** a separate tester writes AC-29 to AC-43 first; `checkMailTarget` exists as a stub before that.
  - Integration (CI for whoever has no Docker): start the script as `test/auth/roles.int.test.ts` does, accounts through `createAccountTestApp`. It hashes
    with the cheap test scrypt and also verifies the default hash that the script writes. AC-30 holds the `twoFactor` row `for update` and AC-35
    takes `lock table app.audit_log in share mode`, both on a second migrator connection; `app_migrator` gives up after 5 seconds
    (`lock_timeout` in `db/init/01-roles.sql`), so give these tests a longer timeout and release in a `finally`. The account in AC-35 is already admin,
    otherwise step 1 fails on the same lock.
  - AC-41 and AC-43 hold the link row on a second auth connection; `auth_service` gives up after 5 seconds (`statement_timeout`). AC-43 starts the
    script without blocking the test (`spawn`), waits until `pg_blocking_pids` shows that it waits for the holder (so step 2 has written its hash),
    writes a hash of a known password through `authDb` and releases within those 5 seconds. A write after step 3 has no test: it is accepted.
  - AC-36, the `null` cases of AC-38 and the second half of AC-40 are guards: they describe what holds today.
  - pgTAP: its own file, so `db/tests/audit_log.sql` and its plan stay as they are. Another `session_user` cannot be tested there (no superuser);
    the missing execute rights cover it.
- **`account:recover`:** a separate tester writes AC-47 to AC-60 first, with `scripts/account-recover.mjs` as a stub.
  - Integration (`pnpm test:db`) through `recoverySetup` of the existing harness, with the longer timeout and the release in a `finally` as above. AC-53 and AC-54 set the
    column on the migrator connection.
  - The unit file runs the script as a process with its own complete environment, like `test/scripts/mail-target.test.ts`, so it needs no database.
  - Proof of the move: AC-29 to AC-46 and `test/auth/roles.int.test.ts` stay green with unchanged assertions. The races of AC-41 and AC-43 are not repeated: it is the
    same code.
- **English field of the dev login (AC-61 to AC-63):** a separate tester writes them first; `test/auth/dev-login.int.test.ts` proves the login on the real database.

## Open questions

The owner's earlier decisions are under Routes and error codes and Reuse and UX. For the emergency recovery:

- **OV-1** — May the command run against a real environment whose mail server is on localhost? Recommendation: no, and no flag to skip the check: that is
  exactly the mix the check is for, and the full host name of the server is a way out. A flag can still be added later.
- **OV-2** — Does `--reset-mfa` alone also end open reset and invitation links? Recommendation: yes, like every change of the second factor
  (spec eigen-account, OV-11). A link that was still wanted is sent again with `--reset-password`.
- **OV-3** — Does the command also leave an audit row when it disables the old password or sends a link? Recommendation: not in this PR; ticket 33 asks for
  the second factor only. The reset link in `/admin/accounts` does leave a row, so it is a sensible next step.
- **OV-4** — Must it also refuse a real database together with a local `APP_ORIGIN` and a real mail server? The mailed link then points to
  localhost. Recommendation: not in this PR; the person sees the wrong link at once and runs the command again with the right `APP_ORIGIN`.
- **OV-5** — Must the audit row of `account:recover` say who ran it and why? The database only knows `app_migrator`, and a typed name proves nothing.
  Recommendation: no; the operator notes it outside the app (runbook). Built that way; adding it later needs a migration.
- **OV-6** — R-EXC-05 names only `user` and `admin`, while the dev login takes every role of the registry (rollenregister/AC-15). Correct that in the PR that
  renames the field, or only rename? Recommendation: only rename. The rest widens the text of an exception, so it deserves a change of its own.
