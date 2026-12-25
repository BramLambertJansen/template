---
status: approved
namespace: idle-sign-out
---

# Automatic sign-out on inactivity

Route **ultra**: it changes how long a session lasts (auth, R-WORK-05). Piece 1 of `docs/plans/backlog/idle-sign-out.md`; that plan holds
the owner's decisions of 25 December 2026, as handed over by the main session. The tester writes the tests before the build, a
claude-security scan runs before the PR, and the owner merges.

## Goal

Whoever walks away from an open screen is signed out after the idle time the app picks, with a warning 2 minutes before, and the data
leaves the browser.

Terms used below:

| Term | Meaning |
|---|---|
| `I` | The idle time of the app in seconds, `IDLE_SIGN_OUT_SECONDS` |
| `R` | The refresh time of the server, `floor(I / 12)`: 1 hour at 12 hours, 150 s at 30 minutes, 25 s at 5 minutes |
| `A` | The moment of the last input, in any tab of this browser |
| `E` | The moment the server last extended the session; the server ends it at `E + I` |

## Roles and who sees what

Every signed-in user of every role gets the same idle time and the same warning, also in an app that keeps 12 hours. Nobody can switch it
off (piece 2 adds the choice per device). The sign-in, invitation and reset screens have no clock: there is no signed-in screen to leave.
No permission changes; `src/shared/permissions.ts` stays as it is.

## Data changes (with grants)

No migration, no new column, no new grant. `auth_service` already updates and deletes rows of `better_auth.session`.

**One setting.** The app sets one number; the server and the browser both read it.

| Where | What |
|---|---|
| `src/core/shared/limits.ts` | `SESSION_IDLE_SECONDS` (12 hours) stays: the default and now also the maximum. New: `SESSION_IDLE_MIN_SECONDS = 300`, `SESSION_IDLE_WARNING_SECONDS = 120`, `isValidSessionIdle(seconds): boolean` (a whole number from the minimum to the maximum), `sessionRefreshSeconds(idle): number` = `floor(idle / 12)`. `SESSION_REFRESH_SECONDS` stays, equal to `sessionRefreshSeconds(SESSION_IDLE_SECONDS)` |
| `src/shared/limits.ts` | `export const IDLE_SIGN_OUT_SECONDS = 12 * 60 * 60;` An own name, because `invalidAppLimits` refuses an app export with the name of a kit limit and another value; not in `APP_LIMITS`, which stops at 100 |
| `src/api/server.ts` | `sessionIdleSeconds: IDLE_SIGN_OUT_SECONDS` in the argument of `runServer` |
| `src/core/api/server/compose.ts` | `ServerConfig.sessionIdleSeconds: number`, **required**: an app that forgets it does not compile, instead of running a server at 12 hours behind a browser at 30 minutes. `composeServer` throws on an invalid value before it creates anything, and passes it to `createAuth` |
| `src/core/api/auth/options.ts` | `AuthConfig.sessionIdleSeconds?: number`, optional with `SESSION_IDLE_SECONDS` as the default, so the seed, `admin:create` and the test helpers do not change. `session.expiresIn` = that value, `session.updateAge` = `sessionRefreshSeconds(value)`. The cookie follows: Better Auth sets its `Max-Age` to `expiresIn`, and `authGateway` already passes the `Set-Cookie` of an extension on (`src/core/api/auth/auth.ts:94`) |

Message of the refusal at startup: `sessionIdleSeconds must be a whole number from 300 to 43200`.

**Sessions that exist when an app lowers its time.** Better Auth extends only when `expiresAt - I + R <= now`. A session written under 12 hours
therefore stays valid up to 12 hours after the app went to 30 minutes, also with the browser closed. `createPurgeExpired(pool, idleSeconds)`
gets one extra step for this, in the same job (`core.purge_auth`, every 60 s), lock and batch size: every session with
`expiresAt > now() + I + 60 s` gets `expiresAt = now() + I`. The 60 s absorbs a clock difference between the server and the database.
From then on the normal rules hold and an active user is not thrown out. The step is not in `PurgeReport`. A step at startup alone would
miss what an old instance still writes during a rolling deploy. Raising the time needs nothing: every session is then due at its next request.

**In the browser.** One `localStorage` key, `app-last-input`, with the text `<A in epoch ms>:<I in seconds>`. No token, no user id, no
address, so R-AUTH-02 holds. A user can edit it: text of another shape, or an `I` outside the limits, counts as no key, and an `A` in the
future counts as now. Changing it only stretches the browser clock; the server keeps its own end.

`localStorage` and not `BroadcastChannel`: the value has to survive a reload, a closed browser and a tab that was asleep, and a channel
remembers nothing. The `storage` event tells the other tabs. Without usable storage (private window) each tab runs on its own memory.

## Routes and error codes

No new route, contract or error code.

| Method | Path | Permission | Error codes |
|---|---|---|---|
| GET | `/api/me` (exists) | `me:read` | `UNAUTHENTICATED` (401) when the session has ended, `MFA_REQUIRED` (403) unchanged |
| POST | `/api/auth/sign-out` (Better Auth, exists) | none | unchanged |

`GET /api/me` is the activity report, sent through `meQuery`. It extends the session on the server, renews the cookie, notices another user
in this browser, and a 401 already leads to the sign-in screen. It counts in the category `lezen` (300 per minute); the report is at most one
per `R` per tab, so at most 2.4 per minute per tab at the minimum of 5 minutes. No path parameters.

## Integration

n/a — no external service.

## Copy the shape of

- `src/core/shared/limits.ts` — `invalidRateLimits`: a pure check in core, a test in the app, and a refusal at startup
- `src/core/web/account/session.ts` — `expireSession`: what leaving a session clears
- `src/web/lib/router.ts` — `leaveExpiredSession`: return path, message and `ignoreBlocker`
- `src/core/api/auth/purge.ts` — `purgeBatch`: one batch under the lock of the job
- `src/core/web/lib/theme.ts` — reading and writing `localStorage` that may refuse

## Reuse and UX

**New modules**, all in core (class `kit`):

| File | What |
|---|---|
| `src/core/web/lib/idle-clock.ts` | The clock without React: phase, the stored key, when a report is due. Small, because `meQuery` pulls it into the entry |
| `src/core/web/account/idle-sign-out.tsx` | `<IdleSignOut idleSeconds={IDLE_SIGN_OUT_SECONDS} />`: listeners, warning, sign-out. `AppLayout` renders it next to both shells, once `me.data` is there |
| `src/core/web/account/queries.ts` | `meQuery` refuses after the end (below); `useLogout` gets an option to ignore the blocker and to leave the error to the caller |

**What counts as input.** `keydown` (not a held key, `event.repeat`), `input`, `pointerdown`, `click` and `wheel` (OV-1), on `window` in the
capture phase, passive. `click` and `input` are there for a screen reader, voice control and dictation, which do not always send a key or
pointer event. Mouse movement, focus, background fetches, polling and a running upload do not count.

**Phases.** Elapsed time is the larger of the wall clock (`Date.now()`) since `A` and the monotonic clock (`performance.now()`) since this tab
learned of `A`. The phase is worked out again every 5 s and on `visibilitychange`, `focus`, `pageshow`, `online` and `storage`, and **before any input is counted**.

| Phase | When | Input |
|---|---|---|
| active | elapsed < `I - 120 s` | sets `A` to now; the key is written at most once per second |
| warning | from `I - 120 s` to `I` | does not count, only an answer to the warning does |
| ended | elapsed >= `I` | does not count; the tab leaves |

A single long timer would not do: a sleeping device pauses it, so it fires long after waking. With the check of 5 s and the check before input, a
device that wakes up leaves within 5 s, and at the first key or click at the latest.

**On mount.** No key, or a key older than `2 × I`: write `A` = now. Otherwise keep the stored `A`; opening a tab is no input.

**The report.** Due while the last successful report was sent before `A + R`, and at least `R` after the previous attempt. "Ingelogd blijven"
sends one at once. All reports use the shared `A`, so a tab that closes does not take its report with it when another tab is open.

Why until `A + R` and not one trailing report: at a report at time `t` the server either extends (`E = t`) or it did so less than `R` ago
(`E > t - R`). Only with `t >= A + R` does `E >= A` follow. A report shortly after the last input can fall within `R` of an extension by
an ordinary fetch, and then the server would end up to `R` before the browser. With this rule:

- the server session never ends before `A + I`, so not during the warning either;
- by reports alone it ends at most `2R` plus one check later than the browser clock;
- at the warning the last extension by a report is at least `I - 120 s - 2R` old, more than `R` for every `I` from 300, so "Ingelogd blijven" extends;
  only an ordinary fetch less than `R` ago can prevent that, and then the report at `A + R` does it.

If the browser closes right after the last input, the server may end the session up to `R` before `A + I`. That is the safe side.

**Leaving at the end of the time**, in this order:

1. Read the key again. Newer input from another tab: back to active.
2. `queryClient.clear()` (queries and mutations), then navigate with `replace` and `ignoreBlocker` to the sign-in screen with the return path and
   `sessie=verlopen`. The screen is clean before any request answers; messages go through the existing `useCleanUpOnLeave`.
3. Send the sign-out, only if the key still says ended (or storage does not work). The sign-in client is loaded when the warning opens, so it
   is there at the end. After a failure: one more try at the next `online` event, again only if the key still says ended.

**After the end the browser refuses by itself.** Between `A + I` and `A + 2I` the `queryFn` of `meQuery` throws `ApiError('UNAUTHENTICATED', 401)` without a
request. So `/login` does not send the user back into the app while the server session still lives, a guard sends every other address
to the sign-in screen, and a reload changes nothing. A successful `signIn`, `verifyTotp`, `verifyBackupCode` (`src/core/web/lib/auth.ts`) or `devLoginAs`
(`src/core/web/lib/api-client.ts`) removes the key. After `2I` the server has ended the session itself, so the refusal stops there; a way of signing in that
does not remove the key can never lock a user out for longer.

**The warning.** `Dialog` with `role="alertdialog"`, not `ConfirmDialog`: that one has a fixed "Annuleren" and puts the focus on it.

All visible text verbatim (kit texts in `src/core/web/copy/account.ts`, group `idleSignOut`; an app can override them):

| Place | Text |
|---|---|
| Title | `Ben je er nog?` |
| Description | `Je wordt om 14:32 automatisch uitgelogd, omdat je een tijd niets hebt gedaan. Wat je nog niet hebt opgeslagen, gaat dan verloren.` |
| First button (primary) | `Ingelogd blijven` |
| Second button (outline) | `Uitloggen` |
| While signing out | `Bezig…` (exists, `uiTexts.busy`) |
| Close button, for a screen reader | `Sluiten` (exists) |
| Sign-out failed, client not loaded | `Uitloggen is niet gelukt. Vernieuw de pagina en probeer het opnieuw.` (exists) |
| Sign-in screen after the end | `Je sessie is verlopen. Log opnieuw in.` (exists) |

The time is `A + I` in hours and minutes, through a new `format.time` in `src/core/web/lib/format.ts` (same time zone as the other formats). A fixed
time and no countdown: it stays right when the warning opens late, and a screen reader reads it once.

- **States:** closed; open; busy (after "Uitloggen": both buttons and closing are off); error (the text above, or the text of the error code, as
  a `Notice` inside the warning, no toast behind it). Loading, empty and stale do not occur.
- **"Uitloggen"** is the ordinary sign-out (accounts/AC-10): no return path, no message, unsaved text lost without a second question. On an error the
  warning stays, and the clock goes on: at `I` the tab leaves anyway.
- **Focus and keyboard:** on opening the focus is on "Ingelogd blijven", then "Uitloggen", then "Sluiten"; the focus stays inside. Enter and
  space press the button. Escape and "Sluiten" mean staying signed in: someone is there. A click next to the warning does nothing. After
  staying, the focus is back where it was, with the text still in the field.
- **WCAG 2.2.1:** 2 minutes to answer, with one simple action, as often as needed within the 7 days.

## Acceptance criteria

**Setting and server**

- **idle-sign-out/AC-1** — `isValidSessionIdle` accepts 300, 1800 and 43200 and refuses 299, 43201, 600.5, 0 and `NaN`. Test: `src/core/shared/session-idle.test.ts` (new)
- **idle-sign-out/AC-2** — `sessionRefreshSeconds` gives 3600 for 43200 (equal to `SESSION_REFRESH_SECONDS`), 150 for 1800 and 25 for 300. Test: `src/core/shared/session-idle.test.ts` (new)
- **idle-sign-out/AC-3** — The `IDLE_SIGN_OUT_SECONDS` of the app is valid. Test: `src/shared/limits.test.ts`
- **idle-sign-out/AC-4** — With `sessionIdleSeconds` 299 or 43201 `composeServer` throws the message above and `createAuth` was not called. Test: `src/core/api/server/compose-session-idle.test.ts` (new)
- **idle-sign-out/AC-5** — With 1800 `composeServer` passes `sessionIdleSeconds: 1800` to `createAuth`. Test: `src/core/api/server/compose-session-idle.test.ts` (new)
- **idle-sign-out/AC-6** — At 1800, a session last extended 160 s ago: `GET /api/me` moves `expiresAt` to 1800 s from now and the answer sets the session cookie with `Max-Age=1800`. Test: `test/auth/session-idle.int.test.ts` (new)
- **idle-sign-out/AC-7** — At 1800, a session last extended 100 s ago: `GET /api/me` leaves `expiresAt` as it was. Test: `test/auth/session-idle.int.test.ts` (new)
- **idle-sign-out/AC-8** — At 1800, a session last extended 1801 s ago: `GET /api/me` gives 401 `UNAUTHENTICATED`. Test: `test/auth/session-idle.int.test.ts` (new)
- **idle-sign-out/AC-9** — At 1800, a session extended each time it is due stays usable with `createdAt` 6 days ago. (The end after 7 days has its test in `test/auth/session-policy.int.test.ts`.) Test: `test/auth/session-idle.int.test.ts` (new)
- **idle-sign-out/AC-10** — The cleanup with 1800 sets a session that would end in 11 hours to 1800 s from now. Test: `test/jobs/purge-auth-idle.int.test.ts` (new)
- **idle-sign-out/AC-11** — The same cleanup leaves a session that ends in 1700 s, and one that ends in 1830 s, unchanged. Test: `test/jobs/purge-auth-idle.int.test.ts` (new)

**The clock**

- **idle-sign-out/AC-12** — At 1800 the phase is active at 1679 s, warning at 1680 s and 1799 s, and ended at 1800 s. Test: `src/core/web/lib/idle-clock.test.ts` (new)
- **idle-sign-out/AC-13** — Input in the phase warning or ended does not move `A`. Test: `src/core/web/lib/idle-clock.test.ts` (new)
- **idle-sign-out/AC-14** — The wall clock jumps past `I` while the monotonic clock stands still (sleep): ended. Test: `src/core/web/lib/idle-clock.test.ts` (new)
- **idle-sign-out/AC-15** — The wall clock goes back 1 hour while the monotonic clock passes `I`: ended. Test: `src/core/web/lib/idle-clock.test.ts` (new)
- **idle-sign-out/AC-16** — A stored `A` in the future counts as now; a key of another shape, or with an `I` outside the limits, counts as no key. Test: `src/core/web/lib/idle-clock.test.ts` (new)
- **idle-sign-out/AC-17** — Against a model of the server that extends only when `R` has passed, with generated input times and extra fetches at `I` = 300, 1800 and 43200, the server session never ends before `A + I`. A variant with a single trailing report fails the same check. Test: `src/core/web/lib/idle-clock-report.test.ts` (new)
- **idle-sign-out/AC-18** — During continuous input reports are at least `R` apart. Test: `src/core/web/lib/idle-clock-report.test.ts` (new)
- **idle-sign-out/AC-19** — A failed report is tried again after `R`, until one succeeds that was sent at or after `A + R`. Test: `src/core/web/lib/idle-clock-report.test.ts` (new)

**The warning and leaving**

- **idle-sign-out/AC-20** — `keydown`, `input`, `pointerdown`, `click` and `wheel` each count as input; `mousemove`, `focus`, a repeated `keydown` and a refetch do not. Test: `src/core/web/account/idle-sign-out.test.tsx` (new)
- **idle-sign-out/AC-21** — The warning is an `alertdialog` with the texts above and the time of `A + I`, the focus is on "Ingelogd blijven", and its text does not change while it is open. Test: `src/core/web/account/idle-sign-out.test.tsx` (new)
- **idle-sign-out/AC-22** — "Ingelogd blijven" closes the warning, sends `GET /api/me` at once and starts a full idle time. Test: `src/core/web/account/idle-sign-out.test.tsx` (new)
- **idle-sign-out/AC-23** — Escape does the same as "Ingelogd blijven", and so does "Sluiten". Test: `src/core/web/account/idle-sign-out.test.tsx` (new)
- **idle-sign-out/AC-24** — A newer `A` from a `storage` event closes the warning. Test: `src/core/web/account/idle-sign-out.test.tsx` (new)
- **idle-sign-out/AC-25** — "Uitloggen" with a refusal of the server keeps the warning open with the error text inside it; at `I` the tab leaves. Test: `src/core/web/account/idle-sign-out.test.tsx` (new)
- **idle-sign-out/AC-26** — At the end the query and mutation caches are empty and the address is the sign-in screen with the return path and `sessie=verlopen`, while the sign-out request is still waiting. Test: `src/core/web/account/idle-sign-out-leave.test.tsx` (new)
- **idle-sign-out/AC-27** — The sign-in client does not load, or the sign-out fails: the tab still leaves; at the next `online` event one new sign-out goes out. Test: `src/core/web/account/idle-sign-out-leave.test.tsx` (new)
- **idle-sign-out/AC-28** — The key was removed by a new sign-in in another tab: a tab that ends late leaves without sending a sign-out. Test: `src/core/web/account/idle-sign-out-leave.test.tsx` (new)
- **idle-sign-out/AC-29** — `meQuery` with a key between `I` and `2I` old throws `UNAUTHENTICATED` without a request; with no key, a fresh key, or one older than `2I` it sends the request. Test: `src/core/web/account/me-query-idle.test.ts` (new)
- **idle-sign-out/AC-30** — `signIn`, `verifyTotp`, `verifyBackupCode` and `devLoginAs` remove the key on success and leave it on an error. Test: `src/core/web/lib/sign-in-idle-key.test.ts` (new)

**In the browser, on the real stack**

- **idle-sign-out/AC-31** — A form with unsaved text, no input until the end: the sign-in screen with "Je sessie is verlopen. Log opnieuw in.", no question about unsaved changes, and the text and data of the screen are gone. Test: `e2e/login-idle-sign-out.spec.ts` (new)
- **idle-sign-out/AC-32** — The sign-out request is blocked and the server session lives: a reload, the back button and typing the address of the screen all end at the sign-in screen. Test: `e2e/login-idle-sign-out.spec.ts` (new)
- **idle-sign-out/AC-33** — After signing in again the user is on the screen of the return path. Test: `e2e/login-idle-sign-out.spec.ts` (new)
- **idle-sign-out/AC-34** — Typing in one tab keeps a second tab from the warning; an answer in one tab closes the warning in the other. Test: `e2e/login-idle-sign-out.spec.ts` (new)
- **idle-sign-out/AC-35** — After "Ingelogd blijven" the focus and the typed text are back in the field. Test: `e2e/login-idle-sign-out.spec.ts` (new)
- **idle-sign-out/AC-36** — In the open warning Tab stays inside, and axe finds no violation. Test: `e2e/login-idle-sign-out.spec.ts` (new)

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Sign-out fails, or the sign-in client does not load, and the server session lives | The browser refuses by itself (AC-27, AC-29, AC-32). Left over: until the server ends the session, someone with developer tools on this device can still use the cookie | none shown |
| Offline | The clock and the warning go on. "Ingelogd blijven" keeps the screen; the report goes out when the network is back. If the server ended the session meanwhile, the 401 leads to the sign-in screen | `UNAUTHENTICATED` |
| Offline at the end | The tab leaves and shows the sign-in screen; the sign-out goes out at `online` (AC-27) | none shown |
| An upload or a change runs longer than the idle time | It is no input and does not hold off the end (OV-2). A change the server already has is carried out; an upload stays unfinished and is cleaned up after `pendingTtlSeconds` | none shown |
| Input while the warning is open | Only an answer counts (AC-13). In a background tab that opens late, the warning is shown before the input counts | none |
| `localStorage` refuses (private window) and the sign-out fails | The tab refuses from memory; after a reload only the server decides, until it ends the session | none shown |
| A device wakes up in the last 2 minutes | The warning opens with the time that is left | none |
| Another user signed in from another tab | The key is new, so this tab does not sign that user out (AC-28). Data of the previous user goes as today: `meQuery` on return to the tab | none |
| A sign-out is still on its way when the user signs in again | Its answer can remove the new cookie; the next request then leads to the sign-in screen once more. Accepted: it needs a sign-out that takes longer than signing in | `UNAUTHENTICATED` |
| The clock of the device goes forward past the idle time | Signed out too early, the safe side | none |
| The clock goes back | The monotonic clock still ends it (AC-15); the server has its own clock | none |
| Browser closed, opened again after the idle time | The server or the key refuses; the sign-in screen has no message, as on a first visit | `UNAUTHENTICATED` |
| The return path belongs to the previous user | As with an expired session today: the path is kept, the guard and the server decide what the new user may see | `FORBIDDEN` or `NOT_FOUND` |
| A tab still runs the old version when an app lowers its time | Its clock keeps the old time until a reload; the server ends the session at the new one, and the next request leads to the sign-in screen | `UNAUTHENTICATED` |
| 7 days after signing in | Ends without a warning, as today | `UNAUTHENTICATED` |

## Also affects

- **Rules:** `docs/framework.md` R-AUTH-02 and its verbatim copy in `.claude/rules/api.md`: `7 days absolute, 12 hours idle` becomes `7 days absolute,
  idle time per app from 5 minutes to 12 hours (default 12 hours) with a warning 2 minutes before`. Same change, same PR.
- **ADR 0041:** point 4 gets the same idle time, with a revision line in the header in the form that file already uses (R-CI-05):
  `Revised: 2026-12-25: point 4: idle time per app, at most and by default 12 hours, with a warning (spec idle-sign-out)`. No new ADR: the auth model stays.
- **Ticket 54, piece 4** lands first and touches `options.ts`, `compose.ts` and `src/api/server.ts`. The change there is one field, one check and two
  values; rebase on it before the push.
- **Existing tests:** every config that a test passes to `composeServer` gets `sessionIdleSeconds` (`src/core/api/server/compose*.test.ts`), because the
  field is required. `test/api/second-factor-strength.int.test.ts` and `src/core/api/auth/purge.test.ts` keep their constants and their outcome. The harness in
  `test/auth/harness.ts` gets an option to pass the idle time.
- **Starter:** new files in `src/core/**`, `test/auth/**` and `test/jobs/purge*.ts` are class `kit`, `e2e/login-*.spec.ts` is `seed`, so `.kit/starter.json` does not change.
  `src/shared/limits.ts`, `src/api/server.ts` and `src/web/features/layout/app-layout.tsx` are `seed`: an existing app makes those three edits itself.
- **Changelog:** a file in `docs/template-changelog.d/` with "Bij een update": those three edits, the choice of a time, and that an own way of signing in must
  remove the key `app-last-input`.
- **Docs:** `docs/app-naslag.md`, a short part on picking the idle time and what a user sees. The plan `docs/plans/backlog/idle-sign-out.md`: piece 1 done.
- **Bundle:** the entry is 169.0 kB of 175. Only `idle-clock.ts` and the texts join it; the warning goes into the chunk of the layout. The budget is not raised.
- **Checks:** `pnpm typecheck`, `lint`, `ratchet`, `test:db`, `ui:check`, `test/ui/bundle-budget.test.ts`. No migration, `security definer`, policy or permission, so
  `check:migrations`, `check:secdef`, `test/security/app/resources.ts` and a test per forbidden role are not touched.

## Out of scope

- "Stay signed in on this device" (piece 2), and with it any difference per role or device.
- A warning before the end of the 7 days.
- Telling other tabs at once about an ordinary sign-out from the menu.
- Files the user already downloaded, and the theme choice in `localStorage`: neither is session data in the page.

## Test plan

- **Order:** after the spec review the developer stubs `idle-clock.ts`, `idle-sign-out.tsx` and the new limits with final signatures; the tester writes
  the tests; then the build.
- **Clock and warning (unit):** both clocks and the storage go in as arguments, or through the fake timers of vitest. No real waiting.
- **Server (integration):** set `"updatedAt"` and `"expiresAt"` through `authDb`, as `makeDue` in `test/api/second-factor-strength.int.test.ts` does; `ageSession` alone does
  not change `expiresAt`.
- **e2e without waiting:** `context.clock.install()` before the first page, then `fastForward` to just before the warning, into it, and past the end, computed from
  `IDLE_SIGN_OUT_SECONDS`, so an app with another time can run it too. The server clock does not move, so its session really lives: that is
  AC-32. Block the sign-out with `context.route`. Headless tabs do not change visibility: dispatch the event, as `e2e/login-user-switch.spec.ts` does.
- **Before the PR:** the claude-security scan on the diff, with the outcome in the PR; then the reviewer, then the owner.

## Open questions

- **OV-1** — Does scrolling with a mouse wheel count, next to typing and clicking? Recommendation: yes. On a phone scrolling starts with a touch and counts
  already, and someone reading a long page is there. Moving the mouse does not count: a bump against the desk would keep the screen open.
- **OV-2** — May a running upload hold off the sign-out? Recommendation: no. The screen would stay open with nobody there; the user gets the
  warning and can stay. At 12 hours it hardly occurs; an app with a short time and large files notices it.
- **OV-3** — What is the shortest time an app may pick? Recommendation: 5 minutes. With the warning of 2 minutes that leaves 3 quiet minutes;
  shorter gets in the way of reading.
- **OV-4** — Are the title "Ben je er nog?" and the description of the warning right? Recommendation: yes, as in the table; the two buttons
  are the owner's own words.
