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
off; the choice per device to stay signed in is spec [stay-signed-in](stay-signed-in.md). The sign-in, invitation and reset screens have no clock: there is no signed-in screen to leave.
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
| `src/core/api/auth/options.ts` | `AuthConfig.sessionIdleSeconds?: number`, optional with `SESSION_IDLE_SECONDS` as the default, so the seed, `admin:create`, `account:recover` and the test helpers do not change. `session.expiresIn` = that value, `session.updateAge` = `sessionRefreshSeconds(value)`. The cookie follows: Better Auth sets its `Max-Age` to `expiresIn`, and `authGateway` already passes the `Set-Cookie` of an extension on (`src/core/api/auth/auth.ts:94`) |

Message of the refusal at startup: `sessionIdleSeconds must be a whole number from 300 to 43200`.

**Sessions that exist when an app lowers its time.** Better Auth extends only when `expiresAt - I + R <= now`. A session written under 12 hours
therefore stays valid up to 12 hours after the app went to 30 minutes, also with the browser closed. `createPurgeExpired(pool, idleSeconds)`, which `createAuth` calls with its own `sessionIdleSeconds`,
the second argument optional with `SESSION_IDLE_SECONDS` as the default, gets one extra statement for this. It runs inside the transaction of the session batch
of `core.purge_auth` (every 60 s), after the lock and before the delete: at most `MAX_PURGE_BATCH` sessions with `expiresAt > now() + I + 60 s` get
`expiresAt = now() + I`. So there is no extra transaction or commit (jobs/AC-37 counts them), and what is over the batch waits for the next round.
A session with the mark of spec [stay-signed-in](stay-signed-in.md) is not shortened.
The 60 s absorbs a clock difference between the server and the database. From then on the normal rules hold and an active user is not thrown
out. `PurgeReport` does not count these rows. A step at startup alone would miss what an old instance still writes during a rolling deploy.
Raising the time needs nothing: every session is then due at its next request.

The statement also shortens a session made with `rememberMe: false`, at every idle time, 12 hours included: Better Auth gives that one a fixed 24 hours
(`internal-adapter.mjs:341`) and never extends it (`session.mjs:172`). It then ends at most `I` after the cleanup, also for an active user. No screen
sends that option; only a direct call of the sign-in endpoint can.

**In the browser.** One `localStorage` key, `app-last-input`, with the text `<A in epoch ms>:<I in seconds>`. No token, no user id, no
address, so R-AUTH-02 holds. A user can edit it: text of another shape, or an `I` outside the limits, counts as no key, and an `A` in the
future counts as now. Changing it only stretches the browser clock; the server keeps its own end. The fixed text `stay` also occurs
(spec [stay-signed-in](stay-signed-in.md)): it counts as no key.

`localStorage` and not `BroadcastChannel`: the value has to survive a reload, a closed browser and a tab that was asleep, and a channel
remembers nothing. The `storage` event tells the other tabs. Without usable storage (private window) each tab
runs on its own memory. That memory belongs to the mounted clock and not to the module: it is gone when the signed-in screens close, so it
can never keep a user out after signing in again.

## Routes and error codes

No new route, contract or error code.

| Method | Path | Permission | Error codes |
|---|---|---|---|
| GET | `/api/me` (exists) | `me:read` | `UNAUTHENTICATED` (401) when the session has ended, `MFA_REQUIRED` (403) unchanged |
| POST | `/api/auth/sign-out` (Better Auth, exists) | none | unchanged |

`GET /api/me` is the activity report, sent by the browser as its own request. It extends the session on the server, renews the cookie, notices another user
in this browser, and a 401 already leads to the sign-in screen. It counts in the category `lezen` (300 per minute); the report is at most one
per `R` per tab, so at most 2.4 per minute per tab at the minimum of 5 minutes; only after an answer to the warning failed reports repeat every 5 s, for at most 2 minutes (AC-62). No path parameters.

## Integration

n/a — no external service.

## Copy the shape of

- `src/core/shared/limits.ts` — `invalidRateLimits`: a pure check in core, a test in the app, and a refusal at startup
- `src/core/web/account/session.ts` — `expireSession`: what leaving a session clears
- `src/web/lib/router.ts` — `leaveExpiredSession`: return path and message of an expired session
- `src/core/api/auth/purge.ts` — `purgeBatch`: one batch under the lock of the job
- `src/core/web/lib/theme.ts` — reading and writing `localStorage` that may refuse

## Reuse and UX

**New modules**, all in core (class `kit`):

| File | What |
|---|---|
| `src/core/web/lib/idle-clock.ts` | The clock without React: phase, the stored key, when a report is due. Small, because `meQuery` pulls it into the entry |
| `src/core/web/account/idle-leave.ts` | The one way out and its state per `QueryClient`, in a `WeakMap`: `meQuery` and `expireSession` both get the client, so no module singleton is needed and every test starts clean with its own client |
| `src/core/web/account/sign-out.ts` | The sign-out request, taken out of `useLogout`. Its own file, because `queries.ts` imports `idle-leave.ts` and a cycle would follow |
| `src/core/web/account/idle-sign-out.tsx` | `<IdleSignOut idleSeconds={IDLE_SIGN_OUT_SECONDS}>`: listeners, warning, the text while leaving. It wraps `AppLayout` in `src/web/routes/_app.tsx`, so everything of the signed-in screens is inside it. The route gets a named component in that file: `check:schillen` follows only a name in `component:`, not an inline function |
| `src/core/web/account/queries.ts` | `meQuery` refuses after the end (below); the report. `useLogout` and `useWarningSignOut` remove the key after a successful answer, so the other windows notice the sign-out (#1657) |
| `src/core/web/account/other-window.ts` | Whether the question of another window is still open ("The report") |
| `src/core/web/account/session.ts` | `expireSession` returns false while the tab is leaving, so `leaveExpiredSession` of the app does nothing then |
| `src/core/web/account/login/skip-sign-in.ts` | the `beforeLoad` of the login screen (in core since account-module) does not look for a session with `sessie=verlopen` in the address: that address always shows the sign-in form |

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
device that wakes up leaves within 5 s when the tab is visible, and at the first key or click at the latest. A browser slows the timers of a hidden tab down to
about once a minute, or stops them; there the check at `visibilitychange` counts.

**On mount.** No key, or a key older than `2 × I`: write `A` = now. Otherwise keep the stored `A`; opening a tab is no input. A key that disappears while a
tab is active changes nothing on its clock: the tab goes on with its own `A`, and the next input writes the key again. It does make the tab ask who is signed in ("The report").

**The report.** Due while the last successful report was sent before `A + R`, and at least `R` after the previous attempt. "Ingelogd blijven"
sends one at once, and at `online` a due report does not wait for `R`. If the report of that answer fails, the tab tries again at a check at least 5 s after the
last attempt, for at most 2 minutes after the answer and until one gets through: the server session can be about to end, and waiting `R` could lose the text of someone who just chose to stay. All reports use the shared `A`, so a tab that closes does not take its report with it
when another tab is open.

A report is its own `GET /api/me` through the API client, outside the query machinery. `meQuery` does not fit: `queryClient.query` answers from the cache within the
30 s `staleTime` of `src/core/web/lib/query.ts`, a fetch can join one that already runs, and `refetchQueries` resolves without an error while the fetch is paused
offline. A report counts only when its answer has arrived, with the moment of **sending** as its time. The answer goes into the cache of `meQuery` through the
same step as an ordinary answer, so another user is noticed (`forgetPreviousUser`). That happens only while the clock that sent the report is still mounted, the tab is not leaving and `me` is
still in the cache; otherwise the answer is dropped, or it would put the user back into the cache after a sign-out from the menu. After a 401 or 403 `meQuery` is invalidated, and the existing ways out
do the rest; any other failure only means that the report did not count.

**Another window signed out or signed in** (#1657). Both remove the key. A `storage` event that says so sends a report at once, also when none is due and also in a tab that stays visible. That question
stays open, and every check sends another report, until a report sent after the latest signal is answered: with a 200, or with a 401 or 403 after which `meQuery` got an answer too.
Clearing all of `localStorage` counts as removing the key.

Why until `A + R` and not one trailing report: at a report at time `t` the server either extends (`E = t`) or it did so less than `R` ago
(`E > t - R`). Only with `t >= A + R` does `E >= A` follow. A report shortly after the last input can fall within `R` of an extension by
an ordinary fetch, and then the server would end up to `R` before the browser. With this rule:

- if the reports after the last input got through, the server session never ends before `A + I`, so not during the warning either;
- by reports alone it ends at most `2R` plus one check later than the browser clock;
- at the warning the last extension by a report is at least `I - 120 s - 2R` old, more than `R` for every `I` from 300, so "Ingelogd blijven" extends;
  only an ordinary fetch less than `R` ago can prevent that, and then the report at `A + R` does it.

If the browser closes or the device goes to sleep right after the last input, those reports do not go out, and the server may end the session up to
`R` before `A + I`. That is the safe side.

**Leaving at the end of the time.** One way out, once per document. Three can notice the end first: the check of the clock, an input, and
`meQuery` (on waking, its refetch at `focus` can come before the check; with a mounted clock its `queryFn` asks that clock). Whoever is first starts it; for the others
it has already started. The start is synchronous:

1. Read the key again. Newer input from another tab: back to active, nothing happens.
2. Take the return path from the router, before anything navigates, and mark the tab as leaving.
3. `IdleSignOut` renders only the text "Je sessie is verlopen. Log opnieuw in." All signed-in screens, their dialogs and their queries unmount; the messages go
   through the existing `useCleanUpOnLeave`. Right after that, when nothing reads it any more, `queryClient.clear()`.
4. If `navigator.onLine` is false: wait for `online`. The text stays.
5. Load the sign-in client, then read the key **again**, right before sending. Send the sign-out only if the key still says ended (or storage does not
   work). A removed or newer key means a sign-out, a new sign-in or new input in another tab: then no sign-out, because the session is already gone or it would end the new one.
6. When the sign-out has answered or failed, and at the latest 5 s after step 5 began, a **full page load** of the sign-in screen with the return path and `sessie=verlopen`:
   `navigate({ href, reloadDocument: true, replace: true, ignoreBlocker: true })`. The router then skips the unsaved-changes guard and its `beforeunload`. If the network is
   gone by then, this waits for `online` too.

Whatever goes wrong in steps 4 and 5, step 6 follows: nobody is left with only the text. The code uses nothing that the oldest browser of `browserslist` in `package.json` lacks.

Steps 4 to 6 do not belong to the component: they go on when `IdleSignOut` unmounts, for example through a guard that was still running.

While leaving, `meQuery` refuses without a request, `expireSession` returns false, and a late answer to a report, to "Ingelogd blijven" or to "Uitloggen" does
nothing. A page that the browser brings back from its memory after leaving (`pageshow` with `persisted`) still shows only the text and loads itself again.

**The text while leaving** is the `PageTitle` (the h1) in a `main`, and nothing else. It also replaces the title of the tab, which can hold a name from the old
screen. The focus moves to that heading as soon as it is there (`tabIndex` -1, as the shell does after a change of screen), so it does not fall back to the page when the
field or the warning disappears, and a screen reader reads the text once. No live region next to it, or it would be read twice.

Why a full page load and not only `queryClient.clear()` with a navigation inside the app: the load empties all memory at once, running uploads, changes and late
answers included; `clear()` lets running changes go on. A navigation inside the app would also need `networkMode: 'always'` on `meQuery` (the sign-in route waits for `/me`,
and offline that fetch is paused), `refetchOnReconnect` next to it, and the chunk of the sign-in screen loaded beforehand, which fails after a sleep. That network mode
also changes every guard: moving to another screen offline would give an error screen instead of waiting. What is left: when the browser says it is
online and the load still fails, the user sees the error page of the browser. Nothing of the app is on it, and its address is the sign-in screen.

**After the end the browser refuses by itself.** Without a mounted clock (a fresh page) the `queryFn` of `meQuery` throws `ApiError('UNAUTHENTICATED', 401)` without a request
while the key is between `I` and `2I` old. So a guard sends every address to the sign-in screen while the server session still lives, and a reload
changes nothing. A successful `signIn`, `verifyTotp`, `verifyBackupCode` (`src/core/web/lib/auth.ts`) or `devLoginAs` (`src/core/web/lib/api-client.ts`) removes the key. The answer `'totp'` of `signIn` does not: there is no session yet, and the code step removes it. A sign-out from the menu or the warning removes it too. After `2I` the
server has ended the session itself, so the refusal stops there; a way of signing in that does not remove the key can never lock a user out
for longer. Without usable storage there is no key; then the rule for `sessie=verlopen` in `src/core/web/account/login/skip-sign-in.ts` keeps the user on the sign-in screen.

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
| While leaving, the only text on the screen | `Je sessie is verlopen. Log opnieuw in.` (a kit text with the same words) |
| Sign-in screen after the end | `Je sessie is verlopen. Log opnieuw in.` (exists) |

The time is `A + I` in hours and minutes, through a new `format.time` in `src/core/web/lib/format.ts` (same time zone as the other formats). A fixed
time and no countdown: it stays right when the warning opens late, and a screen reader reads it once.

- **States:** closed; open; busy (after "Uitloggen": both buttons and closing are off); error (the text above, or the text of the error code, as
  a `Notice` inside the warning, no toast behind it). Loading, empty and stale do not occur.
- **"Uitloggen"** sends the same sign-out as the menu (accounts/AC-10). After success: the same full page load, to the sign-in screen without a return path or message (the
  warning shows "Bezig…" until then). Without network at that moment the screens make way for the text of leaving, and the page loads at `online`. Then
  unsaved text is lost without a second question. On an error the warning stays, and the clock goes on: at `I` the tab leaves anyway.
- **Focus and keyboard:** on opening the focus is on "Ingelogd blijven", then "Uitloggen", then "Sluiten"; the focus stays inside. Enter and
  space press the button. Escape and "Sluiten" mean staying signed in: someone is there. `Dialog` calls
  `onOpenChange(false)` also when the code closes it (`src/core/web/ui/dialog.tsx`, `onClose`), so that call is an answer only in the phase warning and not after a
  newer `A` closed the warning. A click next to the warning does nothing. After
  staying, the focus is back where it was, with the text still in the field.
- **WCAG 2.2.1:** 2 minutes to answer, with one simple action, as often as needed within the 7 days.

## Acceptance criteria

**Setting and server**

- **idle-sign-out/AC-1** — `isValidSessionIdle` accepts 300, 1800 and 43200 and refuses 299, 43201, 600.5, 0 and `NaN`. Test: `src/core/shared/session-idle.test.ts`
- **idle-sign-out/AC-2** — `sessionRefreshSeconds` gives 3600 for 43200 (equal to `SESSION_REFRESH_SECONDS`), 150 for 1800 and 25 for 300. Test: `src/core/shared/session-idle.test.ts`
- **idle-sign-out/AC-3** — The `IDLE_SIGN_OUT_SECONDS` of the app is valid. Test: `src/shared/limits.test.ts`
- **idle-sign-out/AC-4** — With `sessionIdleSeconds` 299 or 43201 `composeServer` throws the message above and `createAuth` was not called. Test: `src/core/api/server/compose-session-idle.test.ts`
- **idle-sign-out/AC-5** — With 1800 `composeServer` passes `sessionIdleSeconds: 1800` to `createAuth`. Test: `src/core/api/server/compose-session-idle.test.ts`
- **idle-sign-out/AC-6** — At 1800, a session last extended 160 s ago: `GET /api/me` moves `expiresAt` to 1800 s from now and the answer sets the session cookie with `Max-Age=1800`. Test: `test/auth/session-idle.int.test.ts`
- **idle-sign-out/AC-7** — At 1800, a session last extended 100 s ago: `GET /api/me` leaves `expiresAt` as it was. Test: `test/auth/session-idle.int.test.ts`
- **idle-sign-out/AC-8** — At 1800, a session last extended 1801 s ago: `GET /api/me` gives 401 `UNAUTHENTICATED`. Test: `test/auth/session-idle.int.test.ts`
- **idle-sign-out/AC-9** — At 1800, a session extended each time it is due stays usable with `createdAt` 6 days ago. (The end after 7 days has its test in `test/auth/session-policy.int.test.ts`.) Test: `test/auth/session-idle.int.test.ts`
- **idle-sign-out/AC-10** — `purgeExpired` of an auth made by `createAuth` with `sessionIdleSeconds` 1800 sets a session that would end in 11 hours to 1800 s from now. Test: `test/jobs/purge-auth-idle.int.test.ts`
- **idle-sign-out/AC-11** — The same cleanup leaves a session that ends in 1700 s, and one that ends in 1830 s, unchanged. Test: `test/jobs/purge-auth-idle.int.test.ts`
- **idle-sign-out/AC-51** — With the default idle time the cleanup sets a session of 24 hours (`rememberMe: false`) to 12 hours from now. Test: `test/jobs/purge-auth-idle.int.test.ts`
- **idle-sign-out/AC-52** — With 1001 sessions that end too late, the first call shortens 1000 and the second the last one. Test: `test/jobs/purge-auth-idle.int.test.ts`

**The clock**

- **idle-sign-out/AC-12** — At 1800 the phase is active at 1679 s, warning at 1680 s and 1799 s, and ended at 1800 s. Test: `src/core/web/lib/idle-clock.test.ts`
- **idle-sign-out/AC-13** — Input in the phase warning or ended does not move `A`. Test: `src/core/web/lib/idle-clock.test.ts`
- **idle-sign-out/AC-14** — The wall clock jumps past `I` while the monotonic clock stands still (sleep): ended. Test: `src/core/web/lib/idle-clock.test.ts`
- **idle-sign-out/AC-15** — The wall clock goes back 1 hour while the monotonic clock passes `I`: ended. Test: `src/core/web/lib/idle-clock.test.ts`
- **idle-sign-out/AC-16** — A stored `A` in the future counts as now; a key of another shape, or with an `I` outside the limits, counts as no key. Test: `src/core/web/lib/idle-clock.test.ts`
- **idle-sign-out/AC-17** — Against a model of the server that extends only when `R` has passed, with generated input times and extra fetches at `I` = 300, 1800 and 43200, the server session never ends before `A + I`. A variant with a single trailing report fails the same check. Every report gets an answer here. Test: `src/core/web/lib/idle-clock-report.test.ts`
- **idle-sign-out/AC-18** — During continuous input reports are at least `R` apart. Test: `src/core/web/lib/idle-clock-report.test.ts`
- **idle-sign-out/AC-19** — A failed report is tried again after `R`, until one succeeds that was sent at or after `A + R`. Test: `src/core/web/lib/idle-clock-report.test.ts`
- **idle-sign-out/AC-62** — After an answer to the warning, a failed report is due again 5 s after the attempt and not sooner, until one gets through; from 2 minutes after the answer AC-19 holds again. Test: `src/core/web/lib/idle-clock-report.test.ts`
- **idle-sign-out/AC-55** — A key that disappears during the phase active does not change `A` or the phase; the next input writes the key again. Test: `src/core/web/lib/idle-clock.test.ts`
- **idle-sign-out/AC-49** — With a `localStorage` that throws on every call, a clock that ended and is mounted again after signing in starts active with a full idle time. Test: `src/core/web/lib/idle-clock.test.ts`

**The report**

- **idle-sign-out/AC-42** — `/me` was fetched 1 s earlier: a due report still sends its own `GET /api/me`. Test: `src/core/web/account/idle-report.test.tsx`
- **idle-sign-out/AC-43** — `/me` was fetched 1 s earlier: "Ingelogd blijven" still sends its own `GET /api/me`. Test: `src/core/web/account/idle-report.test.tsx`
- **idle-sign-out/AC-44** — A `meQuery` fetch is still running: a due report sends a second request and does not wait for the first. Test: `src/core/web/account/idle-report.test.tsx`
- **idle-sign-out/AC-45** — A report while offline does not count; at `online` one goes out at once, although `R` has not passed since the attempt. Test: `src/core/web/account/idle-report.test.tsx`
- **idle-sign-out/AC-57** — A report is still waiting when the user signs out from the menu; its answer comes after that, once while the screens are still there and once after they are gone: `me` is not in the cache. Test: `src/core/web/account/idle-report.test.tsx`

**The warning and leaving**

- **idle-sign-out/AC-20** — `keydown`, `input`, `pointerdown`, `click` and `wheel` each count as input; `mousemove`, `focus`, a repeated `keydown` and a refetch do not. Test: `src/core/web/account/idle-sign-out.test.tsx`
- **idle-sign-out/AC-21** — The warning is an `alertdialog` with the texts above and the time of `A + I`, the focus is on "Ingelogd blijven", and its text does not change while it is open. Test: `src/core/web/account/idle-sign-out.test.tsx`
- **idle-sign-out/AC-22** — "Ingelogd blijven" closes the warning, sends `GET /api/me` at once and starts a full idle time. Test: `src/core/web/account/idle-sign-out.test.tsx`
- **idle-sign-out/AC-23** — Escape does the same as "Ingelogd blijven" (AC-22). Test: `src/core/web/account/idle-sign-out.test.tsx`
- **idle-sign-out/AC-37** — "Sluiten" does the same as "Ingelogd blijven" (AC-22). Test: `src/core/web/account/idle-sign-out.test.tsx`
- **idle-sign-out/AC-24** — A newer `A` from a `storage` event closes the warning; the tab then writes no `A` of its own and sends no report because of the closing. Test: `src/core/web/account/idle-sign-out.test.tsx`
- **idle-sign-out/AC-25** — "Uitloggen" with a refusal of the server keeps the warning open with the error text inside it. Test: `src/core/web/account/idle-sign-out.test.tsx`
- **idle-sign-out/AC-38** — After that refusal the tab leaves at `I` like any other. Test: `src/core/web/account/idle-sign-out.test.tsx`
- **idle-sign-out/AC-54** — An answer to "Uitloggen" that arrives after the tab started leaving causes no second page load and no other address. Test: `src/core/web/account/idle-sign-out.test.tsx`
- **idle-sign-out/AC-63** — "Uitloggen" in the warning succeeds: one sign-out, and after its answer one page load of the sign-in screen without a return path or `sessie`; until then and after it "Bezig…" shows, both buttons are off and Escape does nothing. Test: `src/core/web/account/idle-sign-out.test.tsx`
- **idle-sign-out/AC-64** — After that success `navigator.onLine` is false: only the text of leaving is in the document and the caches are empty; the page load of AC-63 follows once at `online`. Test: `src/core/web/account/idle-sign-out.test.tsx`
- **idle-sign-out/AC-67** — "Uitloggen" in the warning while the browser is already offline: the error text shows in the warning at once, and no sign-out goes out later, at `online`. Test: `src/core/web/account/idle-sign-out.test.tsx`
- **idle-sign-out/AC-68** — "Ingelogd blijven" whose report gets a 500: the next `GET /api/me` goes out within 10 s, and after its answer no more until `R` has passed. Test: `src/core/web/account/idle-report.test.tsx`
- **idle-sign-out/AC-26** — At the end the tab sends one sign-out, and after its answer does one page load, with `replace`, of the sign-in screen with the return path and `sessie=verlopen`. Test: `src/core/web/account/idle-sign-out-leave.test.tsx`
- **idle-sign-out/AC-46** — The page load does not happen (the function does nothing): the only text in the document is "Je sessie is verlopen. Log opnieuw in.", the query and mutation caches are empty, and after a `focus` event no request has gone out except the sign-out of AC-26. Test: `src/core/web/account/idle-sign-out-leave.test.tsx`
- **idle-sign-out/AC-60** — While leaving, the focus is on the heading with that text, also when it was in the warning before. Test: `src/core/web/account/idle-sign-out-leave.test.tsx`
- **idle-sign-out/AC-47** — On waking the refetch of `meQuery` at `focus` comes before the check of the clock: exactly one sign-out, one page load, and the return path is the screen the user was on. Test: `src/core/web/account/idle-sign-out-leave.test.tsx`
- **idle-sign-out/AC-48** — A 401 of another query arrives while the tab is leaving: no navigation by `leaveExpiredSession`, and the counts and the return path of AC-47. Test: `src/core/web/account/idle-sign-out-leave.test.tsx`
- **idle-sign-out/AC-27** — The sign-in client does not load: the page load of AC-26 still happens. Test: `src/core/web/account/idle-sign-out-leave.test.tsx`
- **idle-sign-out/AC-39** — The server refuses the sign-out with a 500: the page load of AC-26 still happens, and no second sign-out goes out. Test: `src/core/web/account/idle-sign-out-leave.test.tsx`
- **idle-sign-out/AC-40** — The sign-out gets no answer: the page load of AC-26 happens after 5 s. Test: `src/core/web/account/idle-sign-out-leave.test.tsx`
- **idle-sign-out/AC-65** — In a browser without `Promise.withResolvers` the tab leaves as in AC-26, with one sign-out and one page load. Test: `src/core/web/account/idle-sign-out-leave.test.tsx`
- **idle-sign-out/AC-66** — The sign-out step throws at once instead of rejecting: the page load of AC-26 still happens. Test: `src/core/web/account/idle-sign-out-leave.test.tsx`
- **idle-sign-out/AC-61** — `navigator.onLine` is false at the end: no sign-out and no page load; after `online` one of each. Test: `src/core/web/account/idle-sign-out-leave.test.tsx`
- **idle-sign-out/AC-58** — `IdleSignOut` unmounts while the sign-out is waiting: the page load of AC-26 still happens, once. Test: `src/core/web/account/idle-sign-out-leave.test.tsx`
- **idle-sign-out/AC-59** — The key is removed while the sign-in client is loading: no sign-out goes out, and the page load of AC-26 still happens. Test: `src/core/web/account/idle-sign-out-leave.test.tsx`
- **idle-sign-out/AC-56** — `pageshow` with `persisted` in a tab that had left: the page loads itself again, also after AC-63, and then only the text shows. Test: `src/core/web/account/idle-sign-out-leave.test.tsx`
- **idle-sign-out/AC-28** — The key was removed by a new sign-in in another tab: a tab that ends late leaves without sending a sign-out. Test: `src/core/web/account/idle-sign-out-leave.test.tsx`
- **idle-sign-out/AC-29** — Without a mounted clock, `meQuery` with a key between `I` and `2I` old throws `UNAUTHENTICATED` without a request; with no key, a fresh key, or one older than `2I` it sends the request. Test: `src/core/web/account/me-query-idle.test.ts`
- **idle-sign-out/AC-30** — `signIn`, `verifyTotp`, `verifyBackupCode` and `devLoginAs` remove the key on success and leave it on an error; the answer `'totp'` leaves it. Test: `src/core/web/lib/sign-in-idle-key.test.ts`

**In the browser, on the real stack**

- **idle-sign-out/AC-31** — A form with unsaved text, no input until the end: the sign-in screen with "Je sessie is verlopen. Log opnieuw in.", no question about unsaved changes, and the text and data of the screen are gone. Test: `e2e/login-idle-sign-out.spec.ts`
- **idle-sign-out/AC-32** — The sign-out request is blocked and the server session lives: a reload, the back button and typing the address of the screen all end at the sign-in screen. Test: `e2e/login-idle-sign-out.spec.ts`
- **idle-sign-out/AC-33** — After signing in again the user is on the screen of the return path. Test: `e2e/login-idle-sign-out.spec.ts`
- **idle-sign-out/AC-34** — Typing in one tab keeps a second tab from the warning. Test: `e2e/login-idle-sign-out.spec.ts`
- **idle-sign-out/AC-41** — An answer to the warning in one tab closes it in the other. Test: `e2e/login-idle-sign-out.spec.ts`
- **idle-sign-out/AC-35** — After "Ingelogd blijven" the focus and the typed text are back in the field. Test: `e2e/login-idle-sign-out.spec.ts`
- **idle-sign-out/AC-36** — In the open warning Tab stays inside, and axe finds no violation. Test: `e2e/login-idle-sign-out.spec.ts`
- **idle-sign-out/AC-53** — Offline at the end, after a reload on another screen than the one after signing in: only "Je sessie is verlopen. Log opnieuw in." is on the screen. Back online, the sign-in screen loads by itself. Test: `e2e/login-idle-sign-out.spec.ts`
- **idle-sign-out/AC-50** — `localStorage` throws and the sign-out is blocked: the user stays on the sign-in screen, and can sign in there and use the app. Test: `e2e/login-idle-sign-out.spec.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Sign-out fails, or the sign-in client does not load, and the server session lives | The browser refuses by itself (AC-27, AC-29, AC-32, AC-39). There is no second try: the server ends the session itself. Left over: until the server ends the session, someone with developer tools on this device can still use the cookie | none shown |
| Offline | The clock and the warning go on. "Ingelogd blijven" keeps the screen; the report goes out when the network is back (AC-45). If the server ended the session meanwhile, the 401 leads to the sign-in screen | `UNAUTHENTICATED` |
| Offline at the end | Only the text stays on the screen; the sign-out and the sign-in screen follow when the network is back (AC-53, AC-61). Closing or reloading the page meanwhile changes nothing: the key refuses | none shown |
| The browser says it is online, and the page load fails | The error page of the browser, with the address of the sign-in screen and nothing of the app | that of the browser |
| The user goes back to an address with `sessie=verlopen` after signing in again | The sign-in form shows, although the user is signed in. Accepted: signing in again works, and so does any other address of the app | none |
| An upload or a change runs longer than the idle time | It is no input and does not hold off the end (OV-2). The page load stops it: a change the server already has is carried out, an upload stays unfinished and is cleaned up after `pendingTtlSeconds` | none shown |
| Input while the warning is open | Only an answer counts (AC-13). In a background tab that opens late, the warning is shown before the input counts | none |
| `localStorage` refuses (private window) and the sign-out fails | The user stays on the sign-in screen (AC-50). Whoever opens another address of the app gets in until the server ends the session: there is nothing to remember the end in | none shown |
| `localStorage` refuses and two tabs are open | The tabs do not know of each other's input: the tab without input signs out at its own end, and with it the tab in use, whose next request leads to the sign-in screen. Accepted: it needs a browser that blocks storage | `UNAUTHENTICATED` |
| "Uitloggen" is still on its way when input in another tab closes the warning, and the sign-out then fails | The user stays signed in and sees the app, without an error text. Accepted: it needs both within the seconds of one request | none shown |
| A device wakes up in the last 2 minutes | The warning opens with the time that is left. If the device fell asleep right after the last input, the reports that follow that input are missing: the server may have ended the session up to `R` before `A + I`, and the first request leads to the sign-in screen | `UNAUTHENTICATED` |
| Another user signed in from another tab | The key is new, so this tab does not sign that user out (AC-28); a tab that ends late shows the sign-in form. Signing in removes the key, and the `storage` event makes this tab send a `GET /api/me` at once, also while it stays visible: another user, a 401 or `MFA_REQUIRED` then clears the data of the previous one (#1657). It repeats at every check until there is an answer. A password without the two-step code leaves the key (AC-30), and without usable storage there is no event: there `meQuery` on return to the tab or the next report notices | none |
| Someone signs out in another tab from the menu or the warning | The key goes and this tab asks in the same way; the 401 leads to the sign-in screen with the return path | `UNAUTHENTICATED` |
| A sign-out is still on its way when the user signs in again, in another tab or after the 5 s | Its answer can remove the new cookie; the next request then leads to the sign-in screen once more. Accepted: it needs a sign-out that takes longer than signing in | `UNAUTHENTICATED` |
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
  field is required. `test/api/second-factor-strength.int.test.ts` and `src/core/api/auth/purge.test.ts` keep their constants and their outcome. create-server/AC-4
  (`src/core/api/server/compose.test.ts`) names exactly what `createAuth` gets, so its text and expected object gain `sessionIdleSeconds`. Unchanged stays `test/jobs/purge-auth.int.test.ts`
  (`createPurgeExpired(pool)`, four commits). The harness in
  `test/auth/harness.ts` gets an option to pass the idle time.
- **`Dialog`:** a new option `closeLast` in `src/core/web/ui/dialog.tsx`: the close button comes last in the Tab order, for the focus order above. Default off, so other dialogs do not change; no new variant.
- **Comment:** `src/core/api/auth/auth.ts:94` says "idle 12 hours"; that becomes the idle time of the app.
- **Starter:** new files in `src/core/**`, `test/auth/**` and `test/jobs/purge*.ts` are class `kit`, `e2e/login-*.spec.ts` is `seed`, so `.kit/starter.json` does not change.
  `src/shared/limits.ts`, `src/api/server.ts` and `src/web/routes/_app.tsx` are `seed`: an existing app makes those three edits itself (the fourth, in `src/web/routes/login.tsx`, moved to core with account-module).
- **Changelog:** a file in `docs/template-changelog.d/` with "When updating": those three edits, the choice of a time, and that an own way of signing in must
  remove the key `app-last-input`.
- **Docs:** `docs/app-naslag.md`, a short part on picking the idle time and what a user sees. The plan `docs/plans/backlog/idle-sign-out.md`: piece 1 done.
- **Bundle:** only `idle-clock.ts` and the texts join it; the warning goes into the chunk of the signed-in screens. The budget is not raised.
- **Checks:** `pnpm typecheck`, `lint`, `ratchet`, `check:schillen`, `test:db`, `ui:check`, `test/ui/bundle-budget.test.ts`. No migration, `security definer`, policy or permission, so
  `check:migrations`, `check:secdef`, `test/security/app/resources.ts` and a test per forbidden role are not touched.

## Out of scope

- "Stay signed in on this device", and with it any difference per role or device: spec [stay-signed-in](stay-signed-in.md).
- A warning before the end of the 7 days.
- Files the user already downloaded, and the theme choice in `localStorage`: neither is session data in the page.

## Test plan

- **Order:** after the spec review the developer makes the stubs below with these signatures; the tester writes the tests; then the build.

  ```ts
  // src/core/shared/limits.ts
  export const SESSION_IDLE_MIN_SECONDS: number;
  export const SESSION_IDLE_WARNING_SECONDS: number;
  export function isValidSessionIdle(seconds: number): boolean;
  export function sessionRefreshSeconds(idleSeconds: number): number;
  // src/shared/limits.ts
  export const IDLE_SIGN_OUT_SECONDS: number;
  // src/core/api/server/compose.ts: field of ServerConfig
  readonly sessionIdleSeconds: number;
  // src/core/api/auth/options.ts: field of AuthConfig, also an option of the harness in test/auth/harness.ts
  readonly sessionIdleSeconds?: number;
  // src/core/api/auth/purge.ts
  export function createPurgeExpired(pool: Pool, idleSeconds?: number): (signal?: AbortSignal) => Promise<PurgeReport>;

  // src/core/web/lib/idle-clock.ts
  export type IdlePhase = 'active' | 'warning' | 'ended';
  export interface IdleClockOptions {
    readonly idleSeconds: number;
    readonly wallNow?: () => number; // Date.now
    readonly monotonicNow?: () => number; // performance.now
  }
  export interface IdleClock {
    readonly phase: () => IdlePhase; // reads the key first
    readonly endsAt: () => number; // A + I in epoch ms
    readonly input: () => void; // counts only in the phase active
    readonly stay: () => void; // the answer; counts only in the phase warning
    readonly mustSignOut: () => boolean; // the key still says ended, or storage does not work
    readonly reportDue: (backOnline?: boolean) => boolean; // backOnline: without waiting for R
    readonly reportSent: () => number; // notes the attempt; gives the moment of sending
    readonly reportAnswered: (sentAt: number) => void;
  }
  export function createIdleClock(options: IdleClockOptions): IdleClock;
  export function idleKeyRefuses(now?: number): boolean; // the key is between I and 2I old
  export function clearIdleKey(): void;

  // src/core/web/account/sign-out.ts
  export class SignInClientNotLoadedError extends Error {}
  export function sendSignOut(stillNeeded?: () => boolean): Promise<void>; // asked after the client has loaded

  // src/core/web/account/idle-leave.ts
  export interface IdleExit {
    readonly clock: IdleClock;
    readonly signInHref: () => string; // with the return path of this moment
    readonly loadPage: (href: string) => void;
    readonly onLeaving: () => void; // the component shows the text
  }
  export function mountIdleExit(client: QueryClient, exit: IdleExit): () => void; // undo; does nothing while leaving
  export function isMountedClock(client: QueryClient, clock: IdleClock): boolean; // false while leaving
  export function isLeaving(client: QueryClient): boolean;
  export function leaveIfEnded(client: QueryClient): boolean; // starts the way out; true if it has started
  export function leaveSignedOut(client: QueryClient, href: string): void; // after "Uitloggen"
  export function refusesMe(client: QueryClient): boolean; // for meQuery, with or without a mounted clock

  // src/core/web/account/queries.ts
  export function sendIdleReport(client: QueryClient, clock: IdleClock): Promise<boolean>; // never rejects; whether it was answered
  // src/core/web/account/idle-sign-out.tsx
  export interface IdleSignOutProps {
    readonly idleSeconds: number;
    readonly children: ReactNode;
    readonly loadPage?: (href: string) => void; // a test replaces the full page load
  }
  export function IdleSignOut(props: IdleSignOutProps): ReactNode;
  // src/core/web/lib/format.ts: format.time
  time: (iso: string) => string;
  // src/core/web/copy/account.ts: accountTexts.idleSignOut
  { title: string; description: (time: string) => string; stay: string; signOut: string; ended: string }
  ```

- **Clock and warning (unit):** both clocks go in as arguments, or through the fake timers of vitest; the storage is the `localStorage` of jsdom, made to throw for AC-49. No real waiting.
- **Leaving (unit):** `loadPage` replaces the full page load, since jsdom cannot load a page. The state of leaving hangs on the `QueryClient`, so a new client is a clean start.
- **Cleanup (integration), AC-52:** first run the cleanup with 1800 until no session has `expiresAt > now() + 1860 s`, and only then make the 1001 rows. Otherwise sessions of
  other tests with 12 hours count in the batch.
- **Server (integration):** set `"updatedAt"` and `"expiresAt"` through `authDb`, as `makeDue` in `test/api/second-factor-strength.int.test.ts` does; `ageSession` alone does
  not change `expiresAt`.
- **e2e without waiting:** `context.clock.install()` before the first page, then `fastForward` to just before the warning, into it, and past the end, computed from
  `IDLE_SIGN_OUT_SECONDS`, so an app with another time can run it too. The server clock does not move, so its session really lives: that is
  AC-32. After the page load the fake clock has to hold in the new page too. Block the sign-out with `context.route`. Headless tabs do not change visibility: dispatch the event, as `e2e/login-user-switch.spec.ts` does.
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
