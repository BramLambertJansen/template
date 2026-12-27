# Automatic sign-out on inactivity

Agreed with the owner on 25 December 2026: two pieces, this order. Each piece starts with its own plan card. How a piece is built is decided in its spec.

```text
Goal: whoever walks away from an open screen is signed out by itself and the data leaves the browser; each app picks its own time.
Open decisions: none
Not known yet: none
Left out: recognising a phone by itself, because that cannot be done reliably; the choice of piece 2 takes its place.
Assumptions: the warning comes 2 minutes beforehand (piece 1); 12 hours stays the default and the maximum (piece 1); an app can switch the choice off (piece 2).
```

## Pieces

Piece 1 is on `main` (#1799): [idle-sign-out](../../template/specs/idle-sign-out.md). Piece 2 is on `main` too (#1844):
[stay-signed-in](../../template/specs/stay-signed-in.md).

```text
1. Be signed out after the time the app picks, with a warning beforehand
Gives: an app with sensitive data picks for example 30 minutes; other apps notice no shorter time.
Blocked by: PR #1757, otherwise a form with unsaved changes stays on the screen
Done when:
- a warning with "stay signed in" shows 2 minutes beforehand
- typing and clicking count as activity, also in a long form and in another tab
- without an answer the user is on the sign-in screen and the data is gone from the browser
- the server refuses the expired session too, also when the browser was closed
- someone who keeps working is not signed out within the 7 days, whatever time the app picks
Route: ultra: changes how long a session lasts (auth)
Lands: the owner

2. Choose "stay signed in on this device" when signing in
Gives: no new sign-in after each break on your own phone.
Blocked by: piece 1, and ticket 54, piece 6 (login to core); built before that move, it is built twice
Done when:
- the choice holds only on the device where it was made
- after 7 days everyone signs in again
- an account with an admin role never gets it, also when the box was ticked: the server decides
- an app can switch the choice off
Route: ultra: changes how long a session lasts and who gets it (auth)
Lands: the owner
```

## What was decided

- **Not for admins** (owner, 25 December 2026): they reach every account, so a lost device does the most harm there. The price: an admin signs in again after the
  picked time on a phone too, with the code.
- **7 days stays the hard end.** That period is also in the database (`app.retention`) and in the cleanup job.

## What the code says today

Read on `main` at b789d3b, with Better Auth 1.7.30.

- The times are fixed in `src/core/shared/limits.ts:15`: idle 12 hours, refresh 1 hour, absolute 7 days. R-AUTH-02 and ADR 0041 record the 12 hours
  and the 7 days. Both texts, and the copy of R-AUTH-02 in `.claude/rules/api.md`, change in the PR of piece 1, and again with piece 2.
- **The idle time alone cannot go down.** Better Auth extends a session only once the refresh time has passed since the last extension. With 30 minutes idle and 1
  hour refresh that moment never comes, so an active user is out after 30 minutes. The refresh time has to follow from the idle time.
- **The refresh time also shortens the real idle time.** With 30 minutes idle and 5 minutes refresh the server can end a session 25 minutes after the last
  activity. The warning has to allow for that, otherwise it comes too late.
- **The server only sees requests.** Someone who types in a long form for half an hour looks idle, so the browser has to report activity.
- **There is no clock in the browser.** An open screen keeps its data until the app fetches something or the user comes back to the tab.
- **`rememberMe` of Better Auth does not fit piece 2.** Switched off, it gives a fixed 24 hours without extension, not the idle time of the app. The choice
  probably needs its own field on the session, so a migration.
  The cookie gets its lifetime from the same single setting, so that has to follow the choice too.
- Pieces 4 and 5 of ticket 54 also change `src/core/api/auth/options.ts`: land one before the other is pushed.

## For the spec of piece 2

Settled in [stay-signed-in](../../template/specs/stay-signed-in.md): no warning on such a device, and the admin role is judged at every use instead of when it
changes. The recommendations before that spec were:

- The warning of piece 1 on a device where the choice was made: do not show it.
- Someone with a long session becomes an admin: end that session. A check at sign-in alone misses it, and R-AUTH-08 does not list a role change.
