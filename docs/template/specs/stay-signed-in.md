---
status: approved
namespace: stay-signed-in
---

# Stay signed in on this device

Route **ultra**: it changes how long a session lasts and who gets it (auth, R-WORK-05), with a migration on `better_auth.session`. Piece 2 of
`docs/plans/backlog/idle-sign-out.md`, which holds the owner's decisions of 25 December 2026, as handed over by the main session. It extends
`docs/template/specs/idle-sign-out.md` ("piece 1"). The tester writes the tests before the build, a claude-security scan runs before the PR, and
the owner merges.

## Goal

Someone on their own device ticks a box at sign-in and is not signed out on inactivity there, up to the hard end after 7 days.

| Term | Meaning |
|---|---|
| `I`, `R` | The idle time and the refresh time of piece 1; `R` = `floor(I / 12)` |
| the choice | The ticked box, sent with the request that completes the sign-in |
| the mark | `kit_stay_signed_in` = true on one row of `better_auth.session` |
| long session | A session with the mark; it ends at `createdAt` + 7 days |
| the switch | `STAY_SIGNED_IN` of the app |
| admin role | A role with `beheer` in the role registry |

## Roles and who sees what

| Who | What |
|---|---|
| Everyone on the sign-in screen | The box, when the switch is on. Before sign-in the server does not know the role, and a box that comes or goes per address would tell who is an admin. So the hint says that it does not hold for admins |
| An account without an admin role | With the choice: a long session on this device. Without it: piece 1 |
| An account with an admin role | Never a long session, also with the choice. The sign-in succeeds, piece 1 holds, and nothing on the screen says so afterwards |
| Someone who gets an admin role | A long session is refused from the next request on, and they sign in again. Their other sessions, and people who never ticked the box, notice nothing |

The mark is on one session, so on one browser. Another device of the same user has its own session and its own choice. No permission changes:
`src/shared/permissions.ts` stays as it is.

## Data changes (with grants)

**Migration** `db/migrations/<timestamp ending in 60 to 99>_kit_stay_signed_in.sql`, later than every existing one, with one statement:

```sql
alter table better_auth.session add column kit_stay_signed_in boolean not null default false;
```

No new grant: `auth_service` has DML on the whole table, and `app_definer` gets no right on this column. No function, trigger, table or policy, so
no row in `app.retention`.

**The mark in Better Auth.** `session.additionalFields.staySignedIn` in `src/core/api/auth/options.ts`: `boolean`, `input: false`, `required: true`,
`defaultValue: false`, `fieldName: 'kit_stay_signed_in'`. Better Auth puts the default on every session it makes, after the values it copies from an older one
(`createSession` in its `internal-adapter.mjs`), so the mark never carries over by itself.

**One switch.** The app sets it once; the server and the browser both read it.

| Where | What |
|---|---|
| `src/shared/account.ts` | `export const STAY_SIGNED_IN = true;` |
| `src/api/server.ts` | `staySignedIn: STAY_SIGNED_IN` in the argument of `runServer` |
| `src/core/api/server/compose.ts` | `ServerConfig.staySignedIn: boolean`, **required**: an app that updates has to choose. Passed to `createAuth` |
| `src/core/api/auth/options.ts` | `AuthConfig.staySignedIn?: boolean`; without it **off**, so the seed, the recovery commands and test helpers never make a long session |
| `src/core/api/auth/auth.ts` | `createAuth` adds the field `longSessions: { enabled, refreshSeconds }` to what it returns, from `staySignedIn` and `R`. The gateway and `listOwnSessions` read it only for a session with the mark (`session.staySignedIn === true && auth.longSessions.enabled`), so a fake auth object in a test needs nothing |
| `src/web/lib/account.ts` | `staySignedIn: STAY_SIGNED_IN` in `createAccountWeb` |
| `src/core/web/account/create-account-web.ts` | `staySignedIn?: boolean`, on `AccountWeb` a plain boolean; without it the box is not shown. It decides only that; the server decides the rest |

**Switch off means no long session at all.** `sessionRejection` in `src/core/api/auth/session-policy.ts`, the one rule behind the gateway, `/api/auth/*` and the list of sessions, gets the switch as an argument: a session with the mark while the switch is off is
`revoked`, so refused and deleted at its next use. Whoever leaves the argument out gets off, the strict side. Those users sign in again once. A long session never turns into an ordinary one: that would give a session that was idle for days, perhaps one that
is refused for an admin role, a new life of `I`.

**Setting the mark.** A new file `src/core/api/auth/stay-signed-in.ts` with the only code that sets it. One step, `makeLong`, for the session in
`ctx.context.newSession`, when that is ready to use:

1. Switch off: stop. `loginRequiresMfa(userId)` true: stop. (The role comes from the database, whether it has `beheer` from the role registry in the code.)
2. Update the session through the internal adapter: the mark, and `expiresAt` = `createdAt` + `SESSION_ABSOLUTE_SECONDS`. The answer is null (the session is gone): stop.
3. Set the session cookie again with `setSessionCookie(ctx, { session, user }, false, { maxAge })` of `better-auth/cookies`: the updated session, the user of `newSession` (the two-factor plugin reads that user after this
   hook), and the whole seconds until `expiresAt`. The answer then has two `Set-Cookie` lines with the same token; the browser keeps the last. The `false` also clears a `dont_remember` cookie.

An error in a step is a warning in the log without address or token, and the request goes on. The role is asked before anything is written, so an error there leaves a normal session.

**When.**

- *Sign-in.* The before hook notes the choice from the raw body, in a `WeakMap` per call like `recordStart`: only the value `true` counts, and only on `/sign-in/email`,
  `/two-factor/verify-totp` and `/two-factor/verify-backup-code`. Better Auth drops the unknown field when it reads the body for itself, after the before hooks
  (`dispatch.mjs`). `makeLong` runs after `recordLogin`, so only when the sign-in is complete: `completeLogin` in `src/core/api/auth/account-lifecycle.ts` returns whether it was.
  A password step that still needs a code returns false.
- *Two steps.* The choice travels with the request that completes the sign-in; the browser keeps it in the memory of the page between the steps. It is not bound to the
  challenge: whoever sends the right code is the user, so they decide, and there is nothing to store.
- *Replaced sessions.* A change of the password and turning two-step verification on or off make a new session. If the session at the start of the request had the mark, `makeLong` runs for the new one with the
  **old** `createdAt`. So the choice carries over, the end stays where it was, and the role is asked again. `sessionFacts` in `src/core/api/auth/hooks.ts` gets the mark for this, or zod drops it.
- *Order in the after hook:* strength and `createdAt`, the login registration, `makeLong`, and `endOpenAccess` last, as now. `makeLong` never rejects, so that one always runs.
- *`rememberMe: false` with the choice in one request* (only a direct call can): the choice does not count, the shorter one wins.
- *Verifying a code with a session that already is complete* changes nothing: the choice is made at sign-in only.

**An admin role is judged at every use.** Not when the role changes: there are many ways to an admin role, and a check at that moment can be raced by a sign-in or by another change of roles. A long session of someone with an admin role is refused, in two places:

| Path | Check | Cost |
|---|---|---|
| Every route of the app, also with `prepare` or a partner step | `authorize` in `src/core/api/http/partner-route.ts`, which all four callers use: the mark, and `route.roles.isBeheer(role)`, gives `UNAUTHENTICATED`, before `MFA_REQUIRED` and `FORBIDDEN` | None: the role is already read in that transaction |
| `/api/auth/*` | `dropRejectedSession` in `src/core/api/auth/session-guard.ts`: with the mark it also asks `loginRequiresMfa(userId)`; true deletes the session and refuses as for any other rejected session | One read, only for a session with the mark |

- **Not on two calls the server makes itself.** The role is not asked when `ctx.request` is absent and the path is `/get-session` or `/verify-email`, and nowhere else. `authGateway.getSession` makes the first for every request of the app; `confirmEmail` in `src/core/api/auth/profile.ts` makes the second inside `withUser`, where a second connection
  of the same small pool could make a few of those requests wait for each other. `authorize` judges that same request. The other rules of `sessionRejection` hold there too. Over HTTP `/get-session` has a `ctx.request` and is checked; `/verify-email` is closed.
- **The check fails** (no database): the error goes on, so the request is refused with a 500 and the session stays. A refusal with a sign-out would throw ordinary users out at every hiccup. A marked session without a check passed in counts as refused. When reading the session itself fails, this check does what the existing ones do.
- `/sign-in/email`, `/reset-password` and `/sign-out` (`SESSION_RECOVERY_PATHS`) do not use the old session as a right, so they stay as they are.
- A promotion in the middle of `makeLong` leaves a mark, and the next request refuses it. The same goes for a new release that makes a role an admin role: the new server knows it from its first request.
- **Back to an ordinary role:** then the refused session is an ordinary user's again and works up to its 7 days, unless a call to `/api/auth/*` deleted it meanwhile or the browser signed in again.

**Staying alive.** Better Auth extends a session when `expiresAt - I + R <= now`. A long session has its end at 7 days, so nothing touches it until the last `I - R`. An
extension then moves `expiresAt` and gives the cookie `Max-Age` = `I`; both can lie past the 7 days, which does no harm: `sessionRejection` refuses on `createdAt`, and the
cleanup deletes on `createdAt`. No change to that part.

**"Laatst actief".** The list of sessions shows `updatedAt`, which only an extension moves. For a long session that would stand still for days, in the list
that is there to notice a strange device. So `authGateway.getSession` sets `updatedAt` to now on a long session when it is more than `R` old. A failure there does not fail the request.

**Cleanup.** `createPurgeExpired(pool, idleSeconds?, staySignedIn?)`, the third argument false by default and passed by `createAuth`:

- The statement of piece 1 that shortens sessions gets `and not kit_stay_signed_in`, with the switch on and off.
- With the switch off the delete of the session batch gets `or kit_stay_signed_in`. So sessions nobody uses any more go too. Two fixed texts, no input in the SQL; the number of commits stays the same (jobs/AC-37).

## Routes and error codes

No new route, permission or error code.

| Method | Path | Permission | Error codes |
|---|---|---|---|
| GET | `/api/me` (exists) | `me:read` | unchanged |
| all | every route of the app | unchanged | `UNAUTHENTICATED` (401) also for a long session of someone with an admin role, and for every long session when the switch is off |
| POST | `/api/auth/sign-in/email`, `/api/auth/two-factor/verify-totp`, `/api/auth/two-factor/verify-backup-code` (exist) | none | unchanged |

- `meOutput` gets `staySignedIn: z.boolean().optional()`. The server always sends it. Optional, because the browser does not check answers, and an old server during a deploy leaves it out: absent
  counts as false.
- It is the mark of the session: the gateway passes it on as `SessionInfo.staySignedIn`, and `authorize` as `RouteActor.staySignedIn` (both optional, absent is false). With the switch off the gateway refuses the session first, and for an admin `authorize` does.
- Order of refusals on a route: 401 without a session, 429, `VALIDATION`, and then in `authorize` the long session of an admin (401) before `MFA_REQUIRED` and `FORBIDDEN`. A route with `prepare` runs that step before `authorize`, as now for everyone.
- The three sign-in requests take an extra body field `staySignedIn`. A value other than `true` counts as not chosen and is no error. The answer has no field about it. No path parameters.

## Integration

n/a — no external service.

## Copy the shape of

- `src/core/api/auth/hooks.ts` — `recordStart`: a fact from before the endpoint, in a `WeakMap` per call; `isFlagRequested`: reading a flag from the raw body
- `src/core/api/auth/purge.ts` — `SHORTEN`: one extra condition in the same statement
- `src/core/web/lib/idle-clock.ts` — the one place that knows the key
- `src/core/web/ui/form-checkbox-field.tsx` — a box with a hint in a form

## Reuse and UX

**No new component.** `FormCheckboxField` in the password form of `src/core/web/account/login/login-page.tsx`, below the password and above the button. The form gets its own schema,
`signInInput` = `loginInput` with `staySignedIn: z.boolean()`, in `src/core/shared/account/schemas.ts`; `loginInput` stays.

All visible text verbatim (kit texts in `src/core/web/copy/account.ts`, group `login`; an app can override them):

| Key | Text |
|---|---|
| `staySignedIn` | `Ingelogd blijven op dit apparaat` |
| `staySignedInHint` | `Je blijft hooguit 7 dagen ingelogd. Kies dit alleen op een apparaat dat je met niemand deelt. Voor beheerders geldt dit niet.` |

"Ingelogd", because every other text of the kit says it that way ("Inloggen", "Ingelogd blijven").

- **States:** unticked at every opening of the form, also after "Je sessie is verlopen"; ticked; busy as the form is now. After a wrong password the box keeps its value. Loading, empty and stale do not occur.
- **After the password step:** the page remembers the choice for the TOTP code and the recovery code, also when the user switches between those two. Going back to the password form forgets it.
- **Focus and keyboard:** e-mail, password, "Wachtwoord tonen", the box, "Inloggen". Space toggles the box; Enter in it sends the form, as in every form.
- **Setting up two-step verification** at sign-in is for admins only, so it does not send the choice.

**The browser clock.** The browser learns it from `GET /api/me`, never from something it stored.

- **One clock that can stand still.** `createDeviceClock({ idleSeconds, stays })` in the new file `src/core/web/account/stay-clock.ts` is an `IdleClock`, and `IdleSignOut` mounts it instead of `createIdleClock`. It asks `stays()` at every call.
  True: the phase is `active`, `reportDue` and `mustSignOut` are false, input does nothing, and the idle clock inside is gone. False: it passes everything on to an idle clock, made at that moment. So with the choice there is no warning, no sign-out and no activity report, and everything
  else of piece 1 goes on: the listeners, the 5 s check and the question to `/me`.
- **`stays`** reads `me` in the cache without making a query; while `me` is not there (signing out) the last known value holds. So the caches stay empty while leaving (idle-sign-out/AC-46). `IdleSignOutProps` do not change, so neither does the route of an app.
- **A change takes effect at the next check,** within 5 s and without a reload or a new mount; an open warning closes.
- **The question of another window outlives the change** (#1657). The clock object, `createOtherWindow()` and the listeners stay the same as long as `IdleSignOut` is mounted. So a question that was open stays open, and an answer to a report sent before the change still counts: `isMountedClock` sees the same clock.
- **The key.** Another window only gets a `storage` event when the key was there. So every answer of `/me` with `staySignedIn` true writes the fixed text `stay` in `app-last-input`, unless it is already there; the place is
  `noticeUser` in `src/core/web/account/queries.ts`. Piece 1 counts a text of another shape as no key: `idleKeyRefuses` never refuses on it, a normal clock starts fresh on it, and removing it is still the
  signal. It holds no time, user or token, nobody decides anything on it, and editing it does nothing.

What happens with two kinds of sign-in in one browser:

| Situation | Behaviour |
|---|---|
| A normal tab is open; another window signs in with the choice | The sign-in removes the key, the normal tab asks `/me`, hears true and changes clock |
| A tab with the choice is open; another window signs in without it | The same, the other way round: the tab starts a full idle time |
| A normal tab wrote its time over `stay` just before its question was answered | That same answer writes `stay` back |
| A normal tab slept through all this and wakes up after `I` | It leaves to the sign-in screen, and sends no sign-out: the key does not say ended (idle-sign-out/AC-28). The long session lives on |

## Acceptance criteria

**Setting the mark**

- **stay-signed-in/AC-1** — A user signs in with `staySignedIn: true`: `expiresAt` is `createdAt` + 7 days, the last session cookie in the answer has a `Max-Age` between 604790 and 604800, and `GET /api/me` gives `staySignedIn: true`. Test: `test/auth/stay-signed-in.int.test.ts` (new)
- **stay-signed-in/AC-2** — A sign-in without the field, and with `false`, `"true"`, `1` or `null`: 200, `expiresAt` is `I` from now, the cookie has `Max-Age` = `I`, and `/me` gives `staySignedIn: false`. Test: `test/auth/stay-signed-in.int.test.ts` (new)
- **stay-signed-in/AC-3** — A long session without a request for `I` + 1 hour: `/me` gives 200. Test: `test/auth/stay-signed-in.int.test.ts` (new)
- **stay-signed-in/AC-4** — A long session made 7 days minus 1 hour ago: `/me` gives 200 and leaves `createdAt` as it was; with `createdAt` 7 days and 1 minute ago and the `expiresAt` of that extension, `/me` gives 401 `UNAUTHENTICATED`. Test: `test/auth/stay-signed-in.int.test.ts` (new)
- **stay-signed-in/AC-5** — The same user signs in on a second browser without the choice: that session is a normal one, and the first stays long. Test: `test/auth/stay-signed-in.int.test.ts` (new)
- **stay-signed-in/AC-6** — A user with two-step verification sends the choice with the TOTP code: a long session, as in AC-1. Test: `test/auth/stay-signed-in.int.test.ts` (new)
- **stay-signed-in/AC-7** — The same with a recovery code. Test: `test/auth/stay-signed-in.int.test.ts` (new)
- **stay-signed-in/AC-8** — That user sends the choice with the password only and not with the code: no session has the mark after the password step, and the completed one is normal. Test: `test/auth/stay-signed-in.int.test.ts` (new)
- **stay-signed-in/AC-9** — `rememberMe: false` with the choice in one request: no mark, and the session ends within 24 hours. Test: `test/auth/stay-signed-in.int.test.ts` (new)
- **stay-signed-in/AC-10** — `rememberMe: false` with the password and the choice with the code: a long session, and the answer clears the `dont_remember` cookie. Test: `test/auth/stay-signed-in.int.test.ts` (new)
- **stay-signed-in/AC-11** — A user with a normal session turns two-step verification on with `staySignedIn: true` in the body of `verify-totp`: the new session is normal. Test: `test/auth/stay-signed-in.int.test.ts` (new)
- **stay-signed-in/AC-12** — A long session with `updatedAt` more than `R` ago: after `GET /api/me` the list of sessions shows a `lastActiveAt` of now, and `expiresAt` did not change. Test: `test/auth/stay-signed-in.int.test.ts` (new)
- **stay-signed-in/AC-13** — Writing that `updatedAt` fails: the gateway still gives the session. Test: `src/core/api/auth/stay-signed-in.test.ts` (new)
- **stay-signed-in/AC-14** — `loginRequiresMfa` fails when `makeLong` asks it: no update and no cookie, `makeLong` does not reject, and the warning in the log holds no address and no token. Test: `src/core/api/auth/stay-signed-in.test.ts` (new)
- **stay-signed-in/AC-15** — `loginRequiresMfa` says true when `makeLong` asks it: no update and no cookie. Test: `src/core/api/auth/stay-signed-in.test.ts` (new)
- **stay-signed-in/AC-16** — The update answers null: no cookie, and `newSession` stays as it was. Test: `src/core/api/auth/stay-signed-in.test.ts` (new)

**Admins and a change of role**

- **stay-signed-in/AC-17** — An admin with two-step verification sends the choice with the password and with the code: the sign-in succeeds, the session has no mark and ends at `I`, and `/me` gives `staySignedIn: false`. Test: `test/auth/stay-signed-in-role.int.test.ts` (new)
- **stay-signed-in/AC-18** — An admin without two-step verification sends it with the password and with the first code: the same outcome. Test: `test/auth/stay-signed-in-role.int.test.ts` (new)
- **stay-signed-in/AC-19** — A user with a long session gets the role `admin`: `GET /api/me` gives 401 `UNAUTHENTICATED`, also when the session has the strength `mfa`. Test: `test/auth/stay-signed-in-role.int.test.ts` (new)
- **stay-signed-in/AC-20** — A user with two-step verification and a normal session gets the role `admin`: `GET /api/me` gives 200. Test: `test/auth/stay-signed-in-role.int.test.ts` (new)
- **stay-signed-in/AC-21** — After the change of AC-19 `POST /api/auth/change-password` as the first request gives 401, the old password still works, and the session is gone. Test: `test/auth/stay-signed-in-role.int.test.ts` (new)
- **stay-signed-in/AC-22** — After the same change `GET /api/auth/get-session` as the first request answers null, and the session is gone. Test: `test/auth/stay-signed-in-role.int.test.ts` (new)
- **stay-signed-in/AC-23** — The role changes to `admin` after `makeLong` asked for it and before it writes the mark: `GET /api/me` gives 401. Test: `test/auth/stay-signed-in-role.int.test.ts` (new)
- **stay-signed-in/AC-24** — A user with a long session becomes an admin, is refused once on `GET /api/me`, and becomes a user again: `/me` gives 200 with `staySignedIn: true`. Test: `test/auth/stay-signed-in-role.int.test.ts` (new)
- **stay-signed-in/AC-25** — `GET /api/me` with a long session asks `loginRequiresMfa` no time. Test: `test/auth/stay-signed-in-role.int.test.ts` (new)
- **stay-signed-in/AC-26** — `POST /api/auth/change-password` with a normal session asks it no time. Test: `test/auth/stay-signed-in-role.int.test.ts` (new)
- **stay-signed-in/AC-27** — A user with a long session confirms both steps of a change of the e-mail address with `POST /api/me/email/bevestigen`: it succeeds, and `loginRequiresMfa` is not asked. Test: `test/auth/stay-signed-in-role.int.test.ts` (new)
- **stay-signed-in/AC-28** — `loginRequiresMfa` fails on `POST /api/auth/change-password` with a long session: 500, the password did not change, and the session is still there. Test: `test/auth/stay-signed-in-role.int.test.ts` (new)
- **stay-signed-in/AC-29** — `authorize` with the mark and an admin role without `mfa` gives `UNAUTHENTICATED` and not `MFA_REQUIRED`; without the mark it gives `MFA_REQUIRED`. Test: `src/core/api/http/authorize-stay.test.ts` (new)
- **stay-signed-in/AC-30** — A partner route with that session: 401, and the partner is not called. Test: `src/core/api/http/authorize-stay.test.ts` (new)
- **stay-signed-in/AC-31** — A route with `prepare` and that session: 401, and the handler does not run. Test: `src/core/api/http/authorize-stay.test.ts` (new)
- **stay-signed-in/AC-32** — `dropRejectedSession` for a session with the mark, without its third argument: refused. Test: `src/core/api/auth/stay-signed-in.test.ts` (new)

**Replaced sessions**

- **stay-signed-in/AC-33** — A user with a long session made 3 days ago changes the password: the new session has the mark and ends 7 days after the original sign-in, and the cookie has a `Max-Age` of the 4 days that are left. Test: `test/auth/stay-signed-in-replace.int.test.ts` (new)
- **stay-signed-in/AC-34** — The same for turning two-step verification on. Test: `test/auth/stay-signed-in-replace.int.test.ts` (new)
- **stay-signed-in/AC-35** — The same for turning it off. Test: `test/auth/stay-signed-in-replace.int.test.ts` (new)
- **stay-signed-in/AC-36** — The role is no admin role at the start of that change of the password and is one when `makeLong` asks: the new session is normal. Test: `test/auth/stay-signed-in-replace.int.test.ts` (new)
- **stay-signed-in/AC-37** — A user with a normal session changes the password with `staySignedIn: true` in the body: the new session is normal. Test: `test/auth/stay-signed-in-replace.int.test.ts` (new)
- **stay-signed-in/AC-38** — After a change of the password on a long session every other session of the user is gone, also when `makeLong` failed. Test: `test/auth/stay-signed-in-replace.int.test.ts` (new)

**The switch and the cleanup**

- **stay-signed-in/AC-39** — `composeServer` passes `staySignedIn` to `createAuth`, true and false. Test: `src/core/api/server/compose-stay-signed-in.test.ts` (new)
- **stay-signed-in/AC-40** — With the switch off a sign-in with the choice gives a normal session. Test: `test/auth/stay-signed-in-off.int.test.ts` (new)
- **stay-signed-in/AC-41** — With the switch off `GET /api/me` with a session that already had the mark gives 401, and the session is gone. Test: `test/auth/stay-signed-in-off.int.test.ts` (new)
- **stay-signed-in/AC-42** — With the switch off `POST /api/auth/change-password` as the first request with such a session gives 401, the password did not change, and the session is gone. Test: `test/auth/stay-signed-in-off.int.test.ts` (new)
- **stay-signed-in/AC-43** — A session with the mark and the strength `mfa` of someone who became an admin, idle for longer than `I`, with the switch off: `GET /api/me` gives 401, as first request before a cleanup and also after one. Test: `test/auth/stay-signed-in-off.int.test.ts` (new)
- **stay-signed-in/AC-44** — Cleanup with the switch on: a marked session that ends in 5 days stays as it is, and a normal one that ends in 5 days goes to `I`. Test: `test/jobs/purge-stay-signed-in.int.test.ts` (new)
- **stay-signed-in/AC-45** — Cleanup with the switch off deletes a marked session that ends in 5 days, and leaves a normal one that ends within `I`. Test: `test/jobs/purge-stay-signed-in.int.test.ts` (new)
- **stay-signed-in/AC-46** — Cleanup with the switch off, `I` = 1800, deletes a marked session that ends in 1700 s too. Test: `test/jobs/purge-stay-signed-in.int.test.ts` (new)
- **stay-signed-in/AC-47** — Cleanup with the switch on deletes a marked session with `createdAt` more than 7 days ago. Test: `test/jobs/purge-stay-signed-in.int.test.ts` (new)
- **stay-signed-in/AC-48** — `meOutput` accepts an answer with `staySignedIn` and one without, and refuses `"true"`. Test: `src/core/shared/account/me-stay-signed-in.test.ts` (new)

**The sign-in screen**

- **stay-signed-in/AC-49** — With the switch on, the box is there with the two texts above, unticked, and the hint is its description for a screen reader. Test: `src/core/web/account/login/stay-signed-in.test.tsx` (new)
- **stay-signed-in/AC-50** — Without `staySignedIn` in `createAccountWeb` neither the box nor the hint is there. Test: `src/core/web/account/login/stay-signed-in.test.tsx` (new)
- **stay-signed-in/AC-51** — Ticked: the sign-in request has `staySignedIn: true`; not ticked: the field is not in the body. Test: `src/core/web/account/login/stay-signed-in.test.tsx` (new)
- **stay-signed-in/AC-52** — Ticked, then a TOTP code: that request has the field too. Test: `src/core/web/account/login/stay-signed-in.test.tsx` (new)
- **stay-signed-in/AC-53** — Ticked, then from the TOTP code to the recovery code: that request has the field too. Test: `src/core/web/account/login/stay-signed-in.test.tsx` (new)
- **stay-signed-in/AC-54** — Ticked, the waiting sign-in lapses at the code and the password form is back: the box is unticked, and the next sign-in does not send the field. Test: `src/core/web/account/login/stay-signed-in.test.tsx` (new)
- **stay-signed-in/AC-55** — After a wrong password the box is still ticked. Test: `src/core/web/account/login/stay-signed-in.test.tsx` (new)

**The browser clock**

- **stay-signed-in/AC-56** — `/me` says true and there is no input for 2 × `I`: no warning, no sign-out and no page load. Test: `src/core/web/account/stay-signed-in.test.tsx` (new)
- **stay-signed-in/AC-57** — In that time no `GET /api/me` goes out by itself, except the question of AC-60. Test: `src/core/web/account/stay-signed-in.test.tsx` (new)
- **stay-signed-in/AC-58** — An answer of `/me` with true writes `stay` in `app-last-input`; one with false or without the field does not. Test: `src/core/web/account/stay-key.test.ts` (new)
- **stay-signed-in/AC-59** — With the key `stay` and no mounted clock `meQuery` sends its request, at any time. Test: `src/core/web/account/stay-key.test.ts` (new)
- **stay-signed-in/AC-60** — A window with the choice gets the event that the key was removed: it asks `/me` at once, and drops the data of the previous user when it is someone else. Test: `src/core/web/account/stay-signed-in.test.tsx` (new)
- **stay-signed-in/AC-61** — A normal window hears that the key was removed and sends report 1; the key is removed again and it sends report 2; report 1 answers `staySignedIn: true`, and then report 2 answers 401: the window fetches `/me` again and follows the 401 as an expired session. Test: `src/core/web/account/stay-signed-in.test.tsx` (new)
- **stay-signed-in/AC-62** — The same, but report 2 gets no answer: the window asks again at the next check, although it has no idle time any more. Test: `src/core/web/account/stay-signed-in.test.tsx` (new)
- **stay-signed-in/AC-63** — A normal tab with the warning open gets a `/me` with true: the warning closes within 5 s, and after 2 × `I` the tab is still there. Test: `src/core/web/account/stay-signed-in.test.tsx` (new)
- **stay-signed-in/AC-64** — A tab with the choice gets a `/me` with false: the warning comes `I` - 120 s after that answer, at most 10 s later. Test: `src/core/web/account/stay-signed-in.test.tsx` (new)
- **stay-signed-in/AC-65** — A normal tab ends while the key says `stay`: it goes to the sign-in screen without a sign-out request. Test: `src/core/web/account/stay-signed-in.test.tsx` (new)
- **stay-signed-in/AC-66** — Signing out from the menu on a device with the choice: afterwards the caches are empty and the key is gone. Test: `src/core/web/account/stay-signed-in.test.tsx` (new)

**In the browser, on the real stack**

- **stay-signed-in/AC-67** — A user ticks the box and signs in; the browser clock goes past `I`: the screen is still there with the unsaved text in it, and a reload stays signed in. Test: `e2e/login-stay-signed-in.spec.ts` (new)
- **stay-signed-in/AC-68** — Two tabs of that session, one signs out: the other shows the sign-in screen without a click. Test: `e2e/login-stay-signed-in.spec.ts` (new)
- **stay-signed-in/AC-69** — An admin ticks the box and signs in with the code: the warning comes at its normal time. Test: `e2e/login-stay-signed-in.spec.ts` (new)
- **stay-signed-in/AC-70** — With the keyboard only: Tab reaches the box between "Wachtwoord tonen" and "Inloggen", space ticks it, and axe finds no violation at both widths. Test: `e2e/login-stay-signed-in.spec.ts` (new)

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| The tab stays open past the 7 days, or its user becomes an admin | The screen stays until the next request or return to the tab, and then goes to the sign-in screen, as for any session that ended on the server | `UNAUTHENTICATED` |
| Someone signs in again on this device without signing out first | The old long session stays valid on the server up to its 7 days, but no browser has its cookie any more; the user can end it in the list of sessions. As now, only longer | none |
| Someone became an admin and looks at the list of sessions | An old long session still stands there, although it is refused; it can be ended there. The cleanup removes it at 7 days | none |
| The app turns the switch off | Every long session is refused and deleted at its next use, and otherwise by the cleanup (every 60 s). Those users sign in again once; unsaved text in an open tab can be lost then | `UNAUTHENTICATED` |
| An old version of the server runs: the overlap of a deploy, or going back to it | It does not know the mark. Its cleanup shortens a long session to `I` and leaves the mark, so with the new version an open tab shows no warning, and when nobody used it for `I` the next action leads to the sign-in screen, with unsaved text lost. Known limit: it also accepts a long session of someone who became an admin, until its cleanup and the idle time end it | `UNAUTHENTICATED` |
| An answer of `/me` arrives after signing out | It can write `stay` again. Harmless: it counts as no key, and the next sign-in removes it | none |
| Private window, or `localStorage` refuses | The choice works. Other windows notice a sign-out on return to the tab, as in piece 1 | none |
| The update of the mark succeeds and the cookie does not follow | The browser drops the cookie after `I`: signed out early, the safe side | `UNAUTHENTICATED` |

**What can go wrong.**

| Threat | Who | What stops it | Undo |
|---|---|---|---|
| A lost or borrowed unlocked device stays signed in, up to 7 days instead of `I` | Whoever holds the device | The user chooses it, unticked by default, with the hint; never for admins; changing the e-mail address still asks a sign-in of at most 10 minutes ago, and changing the password asks the old one | The user ends that session from another device; an admin blocks the account; the app turns the switch off |
| A stolen cookie works longer | Malware on the device | Unchanged: `__Host-`, `httpOnly`, `Secure`; the hard 7 days | The same |
| An admin gets a long session by calling the endpoint directly | An admin | The server asks the role before it writes (AC-15, AC-17) | — |
| A long session survives a promotion, or races with it | Someone who becomes an admin | The check at every use (AC-19, AC-21, AC-22, AC-23, AC-29) | — |
| A new way to use a session skips that check | A later change in core | Every route goes through `authorize`, every endpoint of Better Auth through the hooks in `src/core/api/auth/hooks.ts`; a mark without a check is refused | — |
| The 7 days start again by changing the password or two-step verification | A user | The old `createdAt` (AC-33 to AC-35) | — |
| Someone learns who is an admin | A stranger | The box and the hint are the same for everyone, and the server looks at the choice only after a completed sign-in | — |
| The browser believes in a long session and the server does not | An edited `localStorage` | The browser reads only `/me`; the server keeps its own end | — |

## Also affects

- **Rules:** R-AUTH-02 in `docs/framework.md` and its verbatim copy in `.claude/rules/api.md`: after `with a warning 2 minutes before` comes `; no idle end for a session with the choice "stay signed in on this device"
  (refused for an admin role at every use, an app can switch it off)`. R-AUTH-08 stays as it is.
- **ADR 0041** gets in its header `Revised: 2026-12-27: point 4: own session field staySignedIn (column kit_stay_signed_in): no idle end for a session with the choice "stay signed in on this device", never for an admin role (spec stay-signed-in)`, and point 4 the same words. That is also
  the record ADR 0040 point 10 asks for an extra field. No new ADR: the auth model stays, and ADR 0052 does not change.
- **Living specs:** `create-server/AC-4` names what `createAuth` gets: `staySignedIn` joins its text, and its expected object in `src/core/api/server/compose.test.ts`. In `idle-sign-out.md`: "Nobody can switch it off (piece 2 adds the choice per device)" names this
  spec; the paragraph on the key says that `stay` also occurs; the paragraph on the cleanup says that it does not shorten marked sessions; "Out of scope" points here. No criterion of piece 1 changes.
- **Existing tests that change:** every config for `composeServer` in `src/core/api/server/compose*.test.ts` gets the required field.
  Tests of `GET /me` that compare the whole answer gain `staySignedIn: false` (`test/api/me.int.test.ts`, `test/api/me-english-fields.int.test.ts`, `test/datapad/testkit.int.test.ts`; the developer checks which).
- **Changelog:** a file in `docs/template-changelog.d/` with, for an existing app: add `STAY_SIGNED_IN` to `src/shared/account.ts` and choose; pass it in `src/api/server.ts` (does not compile without it) and `src/web/lib/account.ts`; turning the switch off later signs out everyone who chose to stay signed in; going back to an older version: that one
  accepts a long session of someone who became an admin until its cleanup and the idle time end it.
- **Docs:** `docs/app-naslag.md`, "Automatic sign-out": "in every role" gets the exception, and a line on the switch: turning it off signs out everyone who chose to stay signed in. The plan `docs/plans/backlog/idle-sign-out.md`: piece 2 done.
- **Starter:** the new `e2e/login-stay-signed-in.spec.ts` gets the same class as `e2e/login-idle-sign-out.spec.ts` in `.kit/starter.json`. `src/shared/account.ts`, `src/api/server.ts` and `src/web/lib/account.ts` are files of the app.
- **Bundle:** the entry gets the write of the key, the switch and two texts; `stay-clock.ts` goes with `idle-sign-out.tsx`. The budget of 175 kB is not raised; if it does not fit, stop and ask.
- **Checks:** `pnpm db:generate`, `check:migrations`, `check:snapshot`, `test:db` (the test that Better Auth has nothing left to migrate is in `test/auth/auth.int.test.ts`), `typecheck`, `lint`, `ratchet`, `ui:check`, `test/ui/bundle-budget.test.ts`. No permission and no
  resource, so `test/security/app/resources.ts` and a test per forbidden role are not touched.

## Out of scope

- Recognising a device by itself.
- An end later than 7 days, or a number of days per app.
- Turning the choice on or off after sign-in, and showing it in the list of sessions.
- The dev login: it never makes a long session.
- Ending the screen by itself at 7 days.

## Test plan

- **Order:** after the spec review the developer makes the migration and the stubs below; the tester writes the tests; then the build.

  ```ts
  // src/shared/account.ts
  export const STAY_SIGNED_IN: boolean;
  // src/core/api/server/compose.ts: field of ServerConfig
  readonly staySignedIn: boolean;
  // src/core/api/auth/options.ts: field of AuthConfig, also an option of createTestApp in test/auth/harness.ts, which
  // gets a second option loginRequiresMfa to replace the login policy
  readonly staySignedIn?: boolean;
  // src/core/api/auth/auth.ts: field of SessionInfo; the same on RouteActor in src/core/api/route/context.ts
  readonly staySignedIn?: boolean;
  // src/core/api/auth/auth.ts: added by createAuth
  readonly longSessions: { readonly enabled: boolean; readonly refreshSeconds: number };
  // src/core/api/auth/purge.ts
  export function createPurgeExpired(
    pool: Pool, idleSeconds?: number, staySignedIn?: boolean,
  ): (signal?: AbortSignal) => Promise<PurgeReport>;
  // src/core/api/auth/session-policy.ts: staySignedIn is the switch; without it off, so a marked session is refused
  export function sessionRejection(
    facts: SessionFacts, now: number, staySignedIn?: boolean,
  ): 'expired' | 'blocked' | 'deactivated' | 'revoked' | null;
  // src/core/api/auth/session-guard.ts: a marked session without the third argument is refused
  export function dropRejectedSession(ctx: HookContext, now: number, rules?: LongSessionRules): Promise<boolean>;

  // src/core/api/auth/stay-signed-in.ts
  export interface LongSessionRules {
    readonly enabled: boolean; // the switch
    readonly loginRequiresMfa: (userId: string) => Promise<boolean>;
  }
  export interface StaySignedIn {
    readonly noteChoice: (ctx: HookContext) => void; // before hook, from the raw body
    readonly chosen: (ctx: HookContext) => boolean;
    // For ctx.context.newSession; createdAt: of the original sign-in, when it replaces a session. Never rejects.
    readonly makeLong: (ctx: HookContext, now: number, createdAt?: Date) => Promise<void>;
  }
  export function createStaySignedIn(rules: LongSessionRules): StaySignedIn;
  // src/core/api/auth/account-lifecycle.ts: true when this request completed a sign-in
  afterEndpoint: (ctx: HookContext, now: number) => Promise<boolean>;

  // src/core/shared/account/schemas.ts
  export const signInInput; // loginInput with staySignedIn: z.boolean()
  // src/core/web/account/create-account-web.ts: option; on AccountWeb without the question mark
  readonly staySignedIn?: boolean;
  // src/core/web/lib/auth.ts
  signIn(email: string, password: string, staySignedIn?: boolean): Promise<SignInResult>;
  verifyTotp(code: string, staySignedIn?: boolean): Promise<void>;
  verifyBackupCode(code: string, staySignedIn?: boolean): Promise<void>;
  // src/core/web/lib/idle-clock.ts
  export function writeStayKey(): void; // writes `stay` unless it is there; storage that refuses is no error
  // src/core/web/account/stay-clock.ts
  export function createDeviceClock(options: {
    readonly idleSeconds: number;
    readonly stays: () => boolean; // asked at every call
  }): IdleClock;
  // src/core/web/copy/account.ts: accountTexts.login
  staySignedIn: string; staySignedInHint: string;
  ```

- **Times on the server:** shift `"createdAt"`, `"updatedAt"` and `"expiresAt"` through `authDb`, as `test/auth/session-idle.int.test.ts` does. No waiting.
- **Two-step verification for an ordinary user:** `enableTotp` of `test/api/account-harness.ts`, and for the next code `freshTotp`, because a code works once.
- **AC-23:** `createTestApp` with an own `loginRequiresMfa`: at the second call of a password sign-in, the one of `makeLong`, it commits the change of role and then answers false.
- **AC-36:** the same option: the first call, the one of `dropRejectedSession`, commits the change of role and answers false; the second asks the real policy.
- **AC-25 to AC-27:** the same option, counting the calls. For AC-27 only around the two confirmations: the request that starts the change comes over HTTP and does ask the role.
- **Roles:** a test that makes an admin puts the role back or removes the account, since other integration tests count admins.
- **AC-29 to AC-31:** routes and a fake `withUser` as in `src/core/api/http/partner-route.test.ts`.
- **Cleanup:** the shape of `test/jobs/purge-auth-idle.int.test.ts`, with its `drain` first.
- **Browser:** `renderIdle` and `createServer` of `src/core/web/account/testing.tsx`, with an option for `me`. The e2e test installs the fake clock as `e2e/login-idle-sign-out.spec.ts` does.
- **Before the PR:** the claude-security scan on the diff, with the outcome in the PR; then the reviewer, then the owner. Measure the size of the entry and put it in the PR.

## Open questions

- **OV-1** — Does the choice stay after changing the password or two-step verification? Recommendation: yes, with the original end. Otherwise the user is signed out after the next break and does not know why.
- **OV-2** — Say in the hint that it does not hold for admins? Recommendation: yes. Hiding the box per account would tell a stranger who is an admin, and saying nothing makes an admin think it is broken.
- **OV-3** — The switch in the template: on or off? Recommendation: on, because the box is unticked and the user decides. An app with sensitive data turns it off, at any time: that ends the long sessions at once.
- **OV-4** — Close the screen by itself after 7 days? Recommendation: no. The server refuses every request by then, and it needs a second clock in the browser.
