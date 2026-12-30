---
status: approved # by the agent under a mandate of the owner (2026-10-11), open questions according to the recommendation; confirmed by the owner (2026-11-23)
namespace: rate-limit
---

# Rate limit for app routes in `defineRoute`

> Approved by the agent under the owner's mandate (2026-10-11). Each open question is decided following the recommendation
> with it; see the removed review `2026-10-11-keuzes-agent` (git history). The owner has confirmed this (2026-11-23).

Do not omit a heading; "n/a — reason" is allowed. If an answer is missing, the agent asks for it.

## Goal

Every route created via `defineRoute` automatically has a rate limit per user, stored in Postgres, with limits from `limits.ts` and
error code `RATE_LIMITED`, so an app cannot forget one (framework §6, Hardening; roadmap phase 1, part 3f).

## Roles and who sees what

| Role | Sees | May |
|---|---|---|
| anonymous | n/a: a route from `defineRoute` demands login (401 before the rate limit) | — |
| `user`, `admin` | on exceeding, the text of `RATE_LIMITED` | within the limit, every route their permission allows |
| app developer | chooses a category per contract (`lezen`, `schrijven`, `duur`) or the default per method | limits only via `src/shared/limits.ts`, never above the hard limit from core |

- The counter is per user (`app.current_user_id()`), not per session: more tabs or devices share the same limit.
- Better Auth (`/api/auth/*`) keeps its own rate limit (`better_auth."rateLimit"`, ADR 0013); this spec changes nothing there.

## Data changes (with grants)

- **`app.rate_limits`** (`key text primary key`, `window_start timestamptz not null`, `hits integer not null check (hits > 0)`); `unlogged` (OV-3).
  RLS enabled and forced. Grants: none to `app_authenticated`; `select, insert, update, delete` to `app_definer`.
  Policy `rate_limits_definer_all` (`for all to app_definer using (true) with check (true)`); no other policy.
- **`app.consume_rate_limit(p_bucket text, p_window_seconds integer, p_max integer) returns integer`** — `security definer`, owner `app_definer`,
  `search_path = ''`, fully qualified; execute to `app_authenticated`; class `client` in the function catalog. Actor check: without
  `app.current_user_id()` 42501. Key `p_bucket || ':' || app.current_user_id()` (so the caller never chooses the user). One statement
  `insert … on conflict (key) do update`: an expired window starts again at 1, otherwise `hits + 1`. Returns 0 (allowed) or the number of seconds until
  the window ends, rounded up and at least 1 (`greatest(1, ceil(…))`; never `Retry-After: 0`). Fixed window, like Better Auth (OV-4).
  `p_window_seconds` and `p_max` > 0, otherwise 22023.
- **Cleanup:** one row per user per category; an expired row is reused on the next request, so the table grows at most to
  users × categories. Periodic cleanup of rows of inactive users depends on ADR 0020 (background jobs, `voorgesteld`, PR #69); not until that decision.
- No new role. The pgTAP invariant (RLS forced, no TRUNCATE/REFERENCES/TRIGGER) covers the table automatically.

## Routes and error codes

| Method | Path | Permission | Error codes |
|---|---|---|---|
| all | every route from `defineRoute` (now `/api/me`, `/api/accounts*`) | unchanged | added: `RATE_LIMITED` (HTTP 429, header `Retry-After` in seconds) |

- **Place:** `createApp` calls `withUser(actor, …, { rateLimit })`; `withUser` does the count in its **own short transaction**
  (same connection, `begin; enterActor; select app.consume_rate_limit(…); commit`) and only after that the route's transaction. Two reasons:
  a GET runs `read only` (no insert possible), and a route that fails and rolls back must still count. `withUser` stays the only entry;
  there is no new export from `src/core/api/db` (OV-2).
- **Count directly after `getSession`, before input validation.** Now `routeHandler` validates the input before `withUser`, so a `VALIDATION` would not
  count and a script with invalid input would bypass the limit. Therefore `routeHandler` still reads the body before the count (no connection held
  while reading), but JSON parse and zod run only in the callback of `withUser`, as the first step before the role check (the order
  `VALIDATION` before `FORBIDDEN` stays). Price: an invalid request now also opens the route transaction. Only 401, CSRF and a too large body
  do not count (they come before the actor).
- **Category per contract:** `defineContract({ …, rateLimit?: 'lezen' | 'schrijven' | 'duur' })`; without the field: GET → `lezen`, otherwise `schrijven`.
  `inviteContract`, `reinviteContract` and (spec accountbeheer-uitbreiding) `reset-link` get `duur` (they send mail). Switching it off is not possible.
- **Limits** (OV-1): hard limit in `src/core/shared/limits.ts` (`RATE_LIMIT_WINDOW_SECONDS = 60`; per category the maximum per window:
  `lezen` 300, `schrijven` 60, `duur` 10); an app may go lower in `src/shared/limits.ts`, never higher (test in `limits.test.ts`, like `MAX_PAGE_SIZE`).
- **IP:** routes from `defineRoute` always have an actor, so the key is the user. An IP key (only from `CLIENT_IP_HEADER`, ADR 0013)
  is for routes without an actor, such as the client error route (framework §3); this spec does not build it, but the function gets a variant for it in that spec (OV-5).
- `AppError('RATE_LIMITED', { retryAfter })`; `onError` sets `Retry-After` and returns only `{ code, requestId }`.

## Integration

n/a — no external service.

## Copy the shape of

n/a — the existing shapes this spec follows are in "Routes and error codes" (the limit in `limits.ts` like `MAX_PAGE_SIZE`, `AppError` and `onError`) and in "Reuse and UX".

## Reuse and UX

- **Existing components:** no new screen. The existing error display (`AsyncView` when loading, `Notice` or field error on a mutation) shows the
  text from `src/core/web/copy/errors.ts`. Retrying already does not happen: `shouldRetry` in `src/core/web/lib/query.ts` does not repeat a 4xx and
  mutations have `retry: false` (existing behavior, no change).
- **States per screen:** only "error" is added; after `Retry-After` the next action works again. Loading, empty, busy, success, stale: unchanged.
- **All visible text verbatim:**

| Place | Text |
|---|---|
| Every error message on `RATE_LIMITED` | "Te veel pogingen. Probeer het over een paar minuten opnieuw." (existing text; no new one) |

- **Focus order and keyboard:** unchanged; the message has `role="alert"` and gets the focus, like every error message.

## Acceptance criteria

- **rate-limit/AC-1** — Given a `user` who has made the `schrijven` maximum of POST requests within one window, when he makes one
  more, then he gets 429 with `{ code: 'RATE_LIMITED', requestId }` and a header `Retry-After` with an integer between 1 and 60. Test: `src/core/api/http/rate-limit.test.ts`
- **rate-limit/AC-2** — Given that blocked `user`, when another user calls the same route, then it succeeds. Test: `test/api/rate-limit.int.test.ts`
- **rate-limit/AC-3** — Given an ended window, when the `user` makes a request again, then it succeeds and the count starts at 1. Test: `test/api/rate-limit.int.test.ts`
- **rate-limit/AC-4** — Given a route that fails (`VALIDATION` by zod or invalid JSON, `FORBIDDEN`, or an error in the handler), when a
  user repeats it, then every attempt counts. Test: `src/core/api/http/rate-limit.test.ts`
- **rate-limit/AC-5** — Given a GET route, when the `lezen` limit is reached, then the next GET gives `RATE_LIMITED`, while the route
  itself still runs read only. Test: `test/api/rate-limit.int.test.ts`
- **rate-limit/AC-6** — Given an admin on `/admin/accounts` and an invited account, when he chooses "Opnieuw
  uitnodigen" 11 times within one window (limit `duur` 10), then after the 11th time he sees "Te veel pogingen. Probeer het over een paar minuten opnieuw." and there are
  exactly 10 invitations in Mailpit. Test: `e2e/rate-limit.spec.ts`
- **rate-limit/AC-7** — Given an app limit in `src/shared/limits.ts` above the hard limit from core, then `limits.test.ts` fails. Test: `src/shared/limits.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Two concurrent requests on the last free slot | exactly one succeeds (row lock of the upsert) | `RATE_LIMITED` |
| Request without a session | 401 before the count; does not count, but does cost a session query (no limit; Better Auth and CSRF before it) | `UNAUTHENTICATED` |
| Request with invalid JSON or input | counts (count before the validation) | `VALIDATION` |
| CSRF or too large body | refused before the count; does not count | `CSRF_REJECTED`, `PAYLOAD_TOO_LARGE` |
| Database unreachable during the count | request fails, no passing without a count (fail closed) | `INTERNAL_ERROR` |
| Clock of the API is off | no effect: the window uses `pg_catalog.now()` of the database | — |
| Direct call of the function with a negative or zero maximum | refused | — (22023) |
| Direct `select` on `app.rate_limits` as `app_authenticated` | refused (no grant) | — (42501) |
| Crash or failover of the database | counters lost (`unlogged`); the limit starts again | — |
| Dev login locally | outside `defineRoute`, no count | — |

## Also affects

- `src/core/api/db` (`WithUserOptions.rateLimit`, second transaction), `src/core/api/http/create-app.ts`, `src/core/api/route/kit.ts` and
  `src/shared/contracts/kit.ts` (field `rateLimit`), `src/core/api/errors.ts` (`retryAfter`, header in `onError`), `src/core/shared/limits.ts`, `src/shared/limits.ts`.
- `src/core/api/http/create-app.ts`: input validation moves into the `withUser` callback. The request log counts `RATE_LIMITED` (existing field `code`).
- **Known gap (follow-up):** `/api/auth/change-password`, `/change-email` (spec eigen-account) and `/two-factor/generate-backup-codes` (spec
  accountbeheer-uitbreiding) fall outside `defineRoute` and have only the limit of Better Auth (3 per 10 s per IP and path), not per user.
- Framework §6 (Hardening) names the rate limit of app routes and the second transaction; `.claude/rules/api.md` names the contract field.
- The generator (`scripts/kit/templates/contract.ts.tmpl`) omits `rateLimit` (default per method); that is a comment in the template.

## Out of scope

Rate limit per IP for routes without an actor (client error route, own spec), CAPTCHA, sliding window or token bucket, an external store (Redis),
cleanup of old rows (ADR 0020), headers `RateLimit-*` next to `Retry-After`, the limits of Better Auth.

## Test plan

- **Unit:** default category per method; `limits.ts`: every app limit ≤ hard limit; `onError` sets `Retry-After` and leaks nothing; the existing
  test of `shouldRetry` (no retry on 4xx) stays green.
- **pgTAP:** policy `rate_limits_definer_all` by name; no grant to `app_authenticated` on the table; `app.consume_rate_limit`: without an actor 42501,
  counts per user, window expires, limit exact (max allowed, max + 1 not), remaining duration rounded up and ≥ 1, invalid parameters 22023; function catalog (`client`, reason: actor from
  `app.current_user_id()`); invariants (RLS forced).
- **Integration (`pnpm test:db`):** AC-1 to AC-5 with a lowered test limit (limit as a parameter of `createApp` in the test kit, not via env);
  race test "two requests on the last slot"; a failed route counts, also `VALIDATION` and invalid JSON; GET stays read only; per forbidden
  role the refused request counts (`user` on `/api/accounts` → `FORBIDDEN`, then `RATE_LIMITED`).
- **E2E (`pnpm ui:check`, real stack, CSP on):** AC-6 with the real limit (11 clicks, no test button or separate e2e limit; count of the mails in
  Mailpit); axe at 375 and 1280 px for `/admin/accounts` with the message of `RATE_LIMITED` visible.

## Open questions

- **OV-1** — Limits: window 60 s; `lezen` 300, `schrijven` 60, `duur` 10 per user per window? Recommendation: these values; wide enough for
  normal use with several tabs, low enough against a script.
- **OV-2** — Count in `withUser` (own transaction, no new export) or a separate export `consumeRateLimit()` from `src/core/api/db`? Recommendation:
  in `withUser`; the export list in AGENTS.md and framework §2 then stays the same. Costs in both cases: two transactions per request (extra
  round trips) and one hot row per user per category (concurrent requests of one user briefly wait for each other's row lock).
- **OV-3** — Table `unlogged` (no WAL per request; counters gone after a crash and not on a replica) or regular? Recommendation: `unlogged`; a lost
  counter costs at most one extra window. Check at the provider choice (ADR per app) that `unlogged` is allowed there.
- **OV-4** — Fixed window (like Better Auth) or sliding? Recommendation: fixed; simple, one row, and at the edge at most twice the limit.
- **OV-5** — Also count per IP for logged-in routes? Recommendation: no; with an actor the user is the better key, and behind a NAT many
  users share one IP. IP only for routes without an actor, in their own spec.
