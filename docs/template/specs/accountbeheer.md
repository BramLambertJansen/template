---
status: approved # voorstel | goedgekeurd | gebouwd | vervallen — alleen de eigenaar zet goedgekeurd
namespace: accounts
---

# Account management: login, layout, invitations and dev role switcher

Leave out no heading; "n/a — reason" is allowed. If an answer is missing, the agent asks for it.

## Goal

Everyone with an account can log in (an admin always with TOTP) and lands in the right place per role; an admin invites new accounts,
and there is always a way in (locally seed accounts and a dev role switcher, elsewhere `pnpm admin:create`).

## Roles and who sees what

| Role | After login | Sidebar | May |
|---|---|---|---|
| anonymous (no database role) | `/login` | — (no sidebar or topbar) | log in, accept an invitation |
| `user` | `/` (empty home page) | Home | own session, log out |
| `admin` (always MFA) | `/admin` (dashboard) | Home, Dashboard | what `user` may + `accounts:read`, `accounts:invite` |

- Every account has exactly one role (`user_roles`, primary key `user_id`). The role comes from the database per request, never from the session.
- Every admin permission requires an MFA session (framework §6). An admin without TOTP first gets the enrolment screen after the password.
- **Always someone inside:** locally `scripts/seed` creates fixed accounts (`admin@template.test`, `gebruiker@template.test`, demo password,
  fixed TOTP secret for the admin; the README gives the otpauth URI). The seed refuses outside `APP_ENV=local` or against a non-local database.
  Elsewhere `pnpm admin:create --email …` is the first admin and the emergency exit (runbook `docs/operations/eerste-admin.md`);
  on a database that is not local or test only a person in their own terminal (spec production-database-guard).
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
  visible only to an admin with MFA. Status: `actief` (password set) or `uitgenodigd`.
- Roles (`app_definer`, `auth_service`) already exist (`db/init`); no new roles.

## Routes and error codes

| Method | Path | Permission | Error codes |
|---|---|---|---|
| POST | `/api/auth/sign-in/email` (Better Auth) | public (§3) | `INVALID_CREDENTIALS`, `RATE_LIMITED` |
| POST | `/api/auth/two-factor/verify-totp` (Better Auth) | half logged in | `INVALID_TOTP`, `RATE_LIMITED` |
| POST | `/api/auth/two-factor/enable` (Better Auth) | logged in | `INVALID_TOTP` |
| POST | `/api/auth/two-factor/get-totp-uri` (Better Auth) | logged in; with TOTP on an `mfa` session (spec [eigen-account](eigen-account.md), AC-19) | `MFA_REQUIRED`; the rest: spec eigen-account |
| POST | `/api/auth/reset-password` (Better Auth; accepting an invitation) | public (§3), token | `INVITATION_INVALID`, `VALIDATION` |
| POST | `/api/auth/sign-out` (Better Auth) | logged in | — |
| GET | `/api/me` → `{ id, name, email, role, twoFactor }` (`twoFactor` since spec accountbeheer-uitbreiding AC-27; English names since spec eigen-account AC-15) | `me:read` (`user`, `admin`) | `UNAUTHENTICATED`, `MFA_REQUIRED` |
| GET | `/api/accounts?cursor=` → `{ items, nextCursor }` | `accounts:read` | `FORBIDDEN`, `MFA_REQUIRED` |
| POST | `/api/accounts/invite` `{ naam, email, rol }` | `accounts:invite` | `ALREADY_EXISTS`, `VALIDATION`, `FORBIDDEN`, `MFA_REQUIRED` |
| POST | `/api/accounts/:id/reinvite` | `accounts:invite` | `NOT_FOUND`, `ALREADY_ACTIVE`, `FORBIDDEN`, `MFA_REQUIRED` |
| POST | `/api/dev/login-as` `{ rol }` | only `APP_ENV=local`, otherwise 404 | `NOT_FOUND` |

- **Invitation (owner decision):** `invite` creates the account right away (status `uitgenodigd`, `emailVerified` only after setting) and sends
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

n/a — these are the first screens and routes of the template; there was no existing shape to copy yet (see Reuse and
UX: no existing components yet).

## Reuse and UX

- **Existing components:** none yet (phase 1, part 3c delivers Button, Input, Field, Card, Dialog). New in the kit: `DropdownMenu`, `Table`, `Select`;
  layout blocks `AppShell`, `Sidebar` (items per role through registration), `Topbar`, `CenteredCard`.
- **States per screen:** login/TOTP/invitation: empty form, busy (button off, "Bezig…"), error (message above the form), success (redirect).
  Accounts: loading, empty, error through `<AsyncView>`; inviting: busy, success (message), error per field. Stale: n/a (no cache indication).
- **All visible text verbatim:**

| Place | Text |
|---|---|
| Login | title "Inloggen"; fields "E-mailadres", "Wachtwoord"; button "Inloggen"; error "E-mailadres of wachtwoord klopt niet." |
| TOTP | title "Verificatiecode"; explanation "Voer de 6-cijferige code uit je authenticator-app in."; field "Code"; button "Bevestigen"; error "Deze code klopt niet. Probeer het opnieuw." |
| Set up TOTP | title "Tweestapsverificatie instellen"; explanation "Scan de QR-code met je authenticator-app en voer daarna de code in."; link "Kan je niet scannen? Toon de sleutel"; field "Code"; button "Activeren" |
| Invitation | title "Wachtwoord instellen"; fields "Wachtwoord", "Wachtwoord herhalen"; help text "Minstens 12 tekens."; button "Wachtwoord instellen"; error "Deze uitnodiging is verlopen of al gebruikt. Vraag een nieuwe aan."; mismatch "De wachtwoorden zijn niet gelijk." |
| After setting | on `/login`: "Je wachtwoord is ingesteld. Log in om verder te gaan." |
| Sidebar | "Home", "Dashboard" |
| Topbar | theme switch (toggle, accessible name "Donker thema"; the choice is kept in the browser; owner decision 2026-10-10); profile button with initials (accessible name "Profielmenu" plus the initials, e.g. "Profielmenu AV": the visible text is in the name, WCAG 2.5.3; owner decision 2026-11-30); menu item "Uitloggen" |
| Home | title "Home" (otherwise empty) |
| Dashboard | title "Dashboard"; link "Accounts"; link "Design system" to `/design-system`, visible only to whoever has `design-system:read` (admin); no sidebar item (since #51; earlier only locally, owner decision 2026-10-10) |
| Accounts | title "Accounts"; columns "Naam", "E-mailadres", "Rol", "Status"; roles "Gebruiker", "Beheerder"; status "Actief", "Uitgenodigd"; action "Opnieuw uitnodigen" (since spec accountbeheer-uitbreiding an item in the menu "Acties voor {naam}"); button "Account uitnodigen"; empty "Nog geen accounts."; more "Meer laden" |
| Invite (dialog) | title "Account uitnodigen"; fields "Naam", "E-mailadres", "Rol"; buttons "Uitnodiging versturen", "Annuleren"; success "Uitnodiging voor {email} staat klaar om te versturen." (since spec mail-outbox part C; earlier "Uitnodiging verstuurd naar {email}."); exists "Er bestaat al een account met dit e-mailadres." |
| Dev switcher (local only) | on every screen (also `/login` and logged in) a tab on the right (accessible name "Rol wisselen (alleen lokaal)"); a click slides in a panel with heading "Lokaal inloggen als", one button per role ("Gebruiker", "Beheerder"; the current one marked) and "Sluiten"; Esc closes. No longer on the login screen or in the profile menu (owner decision, 2026-10-10) |
| General | session expired: to `/login` with "Je sessie is verlopen. Log opnieuw in."; no rights: "Je hebt geen toegang tot deze pagina."; mail subject "Uitnodiging voor {appnaam}" |
| Additional (texts by the agent, owner approval 2026-10-10) | accessible names "QR-code voor je authenticator-app", "Acties" (hidden column heading), "Hoofdmenu", "Menu openen", "Sluiten"; label "Sleutel"; validation "Vul een geldig e-mailadres in.", "Vul je wachtwoord in.", "Vul de 6 cijfers in.", "Vul een naam in."; after re-inviting "Uitnodiging voor {email} staat klaar om te versturen." (since spec mail-outbox part C); `ALREADY_ACTIVE` "Dit account is al actief. Een nieuwe uitnodiging is niet nodig."; `LAST_ADMIN` "Er moet minstens één beheerder overblijven." |

- **Focus order and keyboard:** focus starts on the first field; Enter submits; after an error the focus goes to the message (`role="alert"`).
  Sidebar and profile menu fully by keyboard (Esc closes the menu, focus back on the button); the dialog traps the focus and Esc cancels.

## Acceptance criteria

- **accounts/AC-1** — Given an anonymous visitor, when he opens another route, then he lands on `/login` without a sidebar or topbar. Test: `e2e/accounts.spec.ts`
- **accounts/AC-2** — Given a `user`, when he logs in, then he sees `/` with the sidebar "Home" and the profile menu on the right in the topbar. Test: `e2e/accounts.spec.ts`
- **accounts/AC-3** — Given an admin with TOTP, when he enters his password and code, then he sees `/admin` with the link "Accounts". Test: `e2e/accounts.spec.ts`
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

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Unknown email address or wrong password | the same message, the same response time | `INVALID_CREDENTIALS` |
| Too many attempts (login, TOTP) | "Te veel pogingen. Probeer het over een paar minuten opnieuw." | `RATE_LIMITED` |
| Invitation expired, already used or unknown token | one message, no distinction | `INVITATION_INVALID` |
| Inviting an existing account (also `uitgenodigd`) | error message; for `uitgenodigd` there is "Opnieuw uitnodigen" | `ALREADY_EXISTS` |
| Re-inviting an active account | refused | `ALREADY_ACTIVE` |
| Re-inviting | the old link expires, the new one is valid for 7 days | — |
| Two admins invite the same address at the same time | exactly one succeeds | `ALREADY_EXISTS` |
| The last two admins demote each other at the same time | exactly one succeeds | `LAST_ADMIN` |
| Password shorter than 12 characters | field error "Minstens 12 tekens." | `VALIDATION` |
| Session expired (idle 12 h, absolute 7 d) | to `/login` with a message | `UNAUTHENTICATED` |
| Admin loses his TOTP phone | `pnpm admin:create --email …` (runbook); no UI | — |
| Seed or `admin:create` against a non-local database / outside `local` | the seed refuses; `admin:create` does work elsewhere, after a person types the host name (spec production-database-guard) | — |

## Also affects

- The mutations `invite` and `reinvite` invalidate the query `accounts`. After logging out the whole query cache is cleared.
- Framework §3 gets the exception for `/api/dev/login-as` (with an ADR); `src/shared/permissions.ts` gets `me:read`, `accounts:read`, `accounts:invite`.
- Error codes `INVALID_CREDENTIALS`, `INVALID_TOTP`, `INVITATION_INVALID`, `ALREADY_ACTIVE`, `LAST_ADMIN`, `MFA_REQUIRED`, `RATE_LIMITED` in the registry;
  texts in `src/web/copy/errors.ts`. Limits in `src/shared/limits.ts`: password ≥ 12, page size 25, invitation 7 days.

## Out of scope

Self-registration, magic link, "forgot password", backup codes for TOTP, changing a role or blocking/deleting an account through the UI,
editing a profile, session management per device, searching and filtering in the account list, changing an email address.

## Test plan

- **Unit:** `can()` per permission × role × session strength; zod schemas (email, role, password length equal to `limits.ts`); copy word list.
- **pgTAP:** every policy by name (`user_roles_select_own`, `user_roles_select_admin`, policy `to app_definer`); `app.accounts` only for an admin with MFA;
  last-admin trigger; function catalog and RLS invariants.
- **Integration (`pnpm test:db`):** per route a test per forbidden role (`FORBIDDEN`) and for an admin without MFA (`MFA_REQUIRED`); invalid input;
  race tests "invite the same address twice" and "last two admins"; `/api/dev/login-as` 404 outside `local`; seed guard.
- **E2E (`pnpm ui:check`, real stack, CSP on):** AC-1 to AC-8 and AC-10, with the invitation mail from Mailpit; axe at 375 and 1280 px for
  login, TOTP, invitation, home, dashboard and accounts; a test that the production bundle contains no dev switcher.

## Open questions

n/a — no open questions; the owner's decisions are under Routes and error codes and Reuse and UX.
