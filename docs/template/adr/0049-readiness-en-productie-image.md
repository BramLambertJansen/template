# 0049 — Production: readiness and production image on one origin

Status: accepted

Revised: 2026-11-15 (#724): point 1: `GET /api/health` also shows the template version and the build SHA (owner decision 2026-11-15, spec release-versie)

Revised: 2026-11-14 (#712): point 3 rewritten (owner decision 2026-11-11): readiness does not depend on the jobs connection
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Supersedes 0018 and 0019. Threshold: A4. Consolidation without a change in substance
(owner decision 2026-10-21, 0038 Consequences).

## Context

0018 and 0019 were accepted on 2026-10-10 by the agent under the owner's mandate, subject to revision; the owner chose
"same decisions, compact". A container host or load balancer must know whether an instance can handle traffic, without
a database outage making the process restart. In production the app must run on one origin: the session cookie is `__Host-`,
the CSRF check compares `Origin` with `APP_ORIGIN` (ADR 0007) and the CSP only allows `connect-src 'self'`. A
container host has no static host that sets the SPA headers.

## Decision

**Readiness**

1. **Two routes** (was 0018 point 1). `GET /api/health` is liveness and depends on nothing; the response is
   `{ ok: true, version, build? }` with the template version and, if `BUILD_SHA` is set, the build. Accepted risk: the address is
   public, so an outsider sees which version a host runs. `GET /api/ready` returns 200
   `{ ok: true }` or 503 `{ ok: false }`, with no further data; `createApp({ ready })` registers it, and without `ready` it does
   not exist. Both are an exception in framework §3 (public, no spec beforehand).
2. **Check on a separate connection** (was 0018 point 2). `pingDatabase()` from `src/core/api/db` runs `select 1` as
   `api_user`, without `withUser()`, over its own pool with max 1, not the pool of `withUser()`. Connecting and the query are each
   limited to 900 ms. After an error the connection is discarded; an idle connection that drops does not stop the process.
3. **Startup check instead of a jobs ping** (replaces the conditional point, owner decision 2026-11-11). Readiness does not depend on the jobs connection: an outage that only affects `app_jobs`
   would take all instances out of rotation, also for routes that need no job. Instead
   (spec achtergrondtaken OV-C4, option (b) and (c)): at startup, before `startServer`, one connection as `app_jobs` through
   `src/core/api/db`; if it fails, the process stops. A later failed round gives a log line.
4. **Cache and single-flight** (was 0018 point 3). `createReadiness` keeps the outcome for 1 s (monotonic clock), lets at most one
   check run at a time and counts a check as failed after 2 s.
5. **No rate limit** on health and ready (was 0018 point 4): health does nothing, ready hits the database at most once per
   second.

**Production image**

6. **One process, one origin** (was 0019 point 1). With `WEB_DIR` set, `src/api/server.ts` serves the SPA build through `createWebApp` next to `/api`.
   `/api` and `/api/*` go unchanged to the API app; a file from the build gets the SPA headers; a
   screen route without a file gets `index.html`; a missing file with an extension stays 404. `/assets/*` may be cached without
   limit, the rest is `no-cache`. No hidden files (except `/.well-known/`), no symlink to outside `WEB_DIR`. Locally
   `WEB_DIR` stays empty and Vite serves.
7. **Headers from one source** (was 0019 point 2). `src/core/api/http/security-headers.ts` supplies CSP, HSTS, nosniff and
   Referrer-Policy to Vite dev, `vite preview` and `createWebApp`; for `/api`, `secureHeaders()` in `createApp` stays.
8. **No build step for the API** (was 0019 point 3). Node runs the TypeScript directly (type stripping, enforced with
   `erasableSyntaxOnly`); `pnpm start` = `node src/api/server.ts`, with the host's environment, no `.env` file.
9. **Image** (was 0019 point 4). Base image pinned by digest (the same as the runner in `compose.yaml`), pnpm version equal to
   `packageManager`, `vite build` in a build stage, in the runtime only production dependencies and the server side of `src/`,
   `USER node`, `API_HOST=0.0.0.0`, port 8080, `HEALTHCHECK` on `/api/health`, `STOPSIGNAL SIGTERM`. `.dockerignore` keeps `.env*`, `.git` and
   `.claude` out of the context. Migrations do not run in the image, but as a separate step with dbmate.
10. **Evidence in CI** (was 0019 point 5): job `image` builds the image and checks it with `scripts/check-image.sh`.

## Alternatives

- **Ping through the pool of `withUser()`** (was 0018): under peak load instances drop out of rotation (cascade), and a hanging
  ping holds a slot in the pool.
- **Readiness in `/api/health`** (was 0018): a host that uses health as liveness then restarts on every database outage.
- **No cache or single-flight** (was 0018): every probe then opens a database connection.
- **SPA on a separate static host or CDN** (was 0019): two hosts must together form one origin, and the CSP sits in a place
  the template does not test. Still possible per app through `deploy/<host>/`, with `WEB_DIR` empty.
- **Reverse proxy in the image** (was 0019): a second process with its own configuration and CVEs; the same CSP in two places.
- **Compiling the API with `tsc` or a bundler** (was 0019): an extra build step while Node runs the files directly.

## Consequences

- Every API instance has one extra database connection, in use only during a probe; `closeDatabase()` closes it too
  (was 0018 Consequences).
- A host adapter or runbook uses `/api/health` for liveness and `/api/ready` for readiness (was 0018).
- The image contains the source code of the server side, no secrets; `AUTH_SECRET` and the database URLs always come from the host
  (was 0019).
- An app that serves the SPA through a CDN sets the same headers from `security-headers.ts` in `deploy/<host>/` (was 0019).
- pnpm gets into the build stages through `npm install --global` with a fixed version; `minimumReleaseAge` and `trustPolicy` only apply
  to the lockfile. pnpm is not in the runtime image (was 0019).
- The job `image` is only a hard boundary once the owner makes it mandatory in the ruleset (was 0019).
