# 0040 — Template, app and the core/app boundary

Status: accepted

Revised: 2026-12-22: changed by [0124](0124-account-module-in-core.md) points 1 to 5 and 7, points 10 to 14: the account code is a module in core that the app registers; core also holds permissions, error codes, limits, contracts and texts of that module, its screens use their own API client from the core factory, an app may give its own roles a kit permission, and `createApp` returns the role registry next to `fetch`

Revised: 2026-11-18 (#801): changed by [0094](0094-templaterelease-als-eenheid-van-een-update.md) points 1 and 2, in point 1: after the connection an app merges a `template-v` release tag instead of `template/main`; the connection itself (`ours` merge of `template/main`) stays

Revised: 2026-11-16 (#747): point 16, no fixed template URL any more; `check-core` fetches `template/main` from `template.repository` in `.claude/gates.json`; the recognition of the template in point 17 stays `onderhoud.repository`

Revised: 2026-11-15 (#722): point 11 extended: the app zone holds configuration and registrations, no wiring between core parts; `runServer` in core does that (spec create-server)

Revised: 2026-11-15 (#715): by ADR 0092 points 1 and 2, points 10 and 11: roles are an extension point (`src/shared/roles.ts`, `defineRoles`); core names no role names any more

Revised: 2026-11-12 (#696): by ADR 0089 points 1, 4, 5 and 6, point 4 lapses (every folder numbers itself, no series 0001–0099 and 0100+); points 8 and 16, `docs/template` is a second template zone next to `src/core`, which `check-core` guards per zone; point 17, `check-core` stays and becomes mandatory in the ruleset through `requiredChecks`, `check-document-status` disappears
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision
Revised: 2026-12-27: by [0133](0133-apps-only-from-the-starter.md) points 1 and 2: points 1 and 3 lapse, and in point 2 the merge commit for the link and the update; an app starts from the starter and updates with `kit:update`

Supersedes 0006, 0008 and 0037.
Threshold: A4. Consolidation without a change in substance (owner decision 2026-10-21, 0038 Consequences).

## Context

An app starts with **Use this template**: new history, no settings or rulesets carried over. Updates come in with
`git merge template/main`. If framework code and app code sit in the same files, every update conflicts, and an app that
changes `withUser()`, the CSRF middleware or the error code registry no longer gets security fixes in cleanly.

## Decision

**Linking and start**

1. **Linking** (was 0005 Consequences). The app links once with an `ours` merge of `template/main`; after that, ordinary merges.
2. **Merge commit for the template** (was 0006). The link and every template update land as a merge commit; ordinary PRs
   stay squash. The ruleset allows merge and squash, not rebase.
3. **First push by the owner** (was 0006). The link and the rename go to `main` before the ruleset exists;
   after that, everything goes via PR.
4. **ADR numbers** (was 0006). `0001`–`0099` belong to the template; app ADRs start at `0100`.
5. **Interim ruleset** (was 0006). Until the GitHub App for the agent exists: PR required, no force push or delete,
   0 approvals, no code owner review. With the App, code owner review and 1 approval are turned on.
6. **Setup as a playbook** (was 0006). `docs/nieuwe-app.md` is the instruction from machine to running stack. The agent does not start
   the app stack with Docker; the owner does that.
7. **Hosting ADR at the first release** (was 0006), not at the start of an app.

**Two zones**

8. **Core and app** (was 0008). `src/core/{api,web,shared}` belongs to the template: protected, and in an app changed only by
   a template merge. App code lives in `src/{api,web,shared}`. The same layers apply in both zones (`docs/framework.md` §2).
9. **Direction** (was 0008). App may import core; core never imports app. What core needs from the app (permissions,
   error codes, routes, contracts, env extension), it gets as an argument from a composition root in the app. No global
   registration, no mutable singleton.
10. **Place per part** (was 0008, table). Paths under `src/`; "—" means: the app does not extend this.

    | Part | Core (template) | App (extension, without changing core) |
    |---|---|---|
    | `defineRoute`, `ctx.actor` | `core/api/route/` (`createRouteKit({ permissions })`) | `api/kit.ts`; routes in `api/routes/<resource>.ts` |
    | `withUser`, pool, error translation | `core/api/db/` (exports: [0042](0042-database-en-datapad.md) point 9) | — (generated Drizzle schema and `ids.ts` in `api/db/`) |
    | Auth (Better Auth, session, `session_strength`) | `core/api/auth/` | Only via ADR: extra plugin or field |
    | CSRF, `bodyLimit`, `secureHeaders`, `onError` | `core/api/http/` (`createApp(config)`, fixed order) | `api/app.ts` passes config, within the hard limit from core |
    | Logging | `core/api/obs/` | Fields via `createApp` config |
    | Env | `core/api/env.ts` (the only `process.env`), `core/web/lib/env.ts` (the only `import.meta.env`) | `api/env.ts`, `web/lib/env.ts`: only the own schema |
    | API client | `core/web/lib/api-client.ts` (the only `fetch(`) | `web/lib/api.ts`: creates the client |
    | Auth client | `core/web/lib/auth.ts` (the only `better-auth/react`) | — |
    | `AsyncView`, `Form`, `format`, `assert`, `unsafeCast`, `Cents`, cursor | `core/web/ui/`, `core/web/lib/format.ts`, `core/shared/` | — |
    | UI kit, tokens | `core/web/ui/` (base and variant cards), `core/web/styles/` | `web/ui/` (own components and barrel), `web/styles/theme.css` |
    | Branded IDs | `core/shared/ids.ts` (`brand()`, `UserId`) | `shared/ids.ts` |
    | Error codes | `core/shared/errors.ts`, `core/web/copy/errors.ts` | `shared/errors.ts`, `web/copy/errors.ts` |
    | Permissions, `can()` | `core/shared/can.ts` (engine, MFA requirement for `admin`, permission `app.use`) | `shared/permissions.ts` (table) |
    | Limits | `core/shared/limits.ts` (hard limits) | `shared/limits.ts` |

11. **Extending without editing** (was 0008). Permissions via `definePermissions` and `createRouteKit({ permissions })`; every
    permission that the role `admin` has requires `mfa`, and the app cannot turn that off; the RLS helper looks at the same role.
    Error codes via `defineErrorCodes`, with texts that TypeScript keeps complete; overriding a base text is allowed. An
    app limit above a hard limit from core makes `createApp` refuse at startup.
    The app builds component variants from the exported base of core; `src/web/ui/index.ts` is the only import source for
    `features/`. A base component for every app comes via the template in `src/core/web/ui`.
    The app zone holds configuration and registrations, no wiring between core parts: `runServer` in `src/core/api/server.ts`
    ties together environment, mail, auth, readiness, dev login, the SPA, and start and stop, and `src/api/server.ts`
    passes only what belongs to the app. So a change to that wiring does not clash in every app at a template update.
12. **Contracts** (was 0008 Addendum). The API client is typed on `src/shared/contracts`; web imports nothing from
    `src/api`, not even types. Server and client read the same zod schema.
13. **Starting content** (was 0008). Composition roots, the reference feature and the app tables in `permissions.ts`/`errors.ts`
    are in the template in app paths; after creation the app manages them. A conflict there is expected.
14. **Composition roots do not bypass the rails** (was 0008). `createApp(config)` accepts only routes from `defineRoute`
    and returns only `{ fetch }`; `hono` only in `src/core`; config that touches security only within a hard
    limit of core.
15. **Protected is not the same as core** (was 0008). Protected changes only with the owner's approval
    (`docs/framework.md` §10); an app does not change core at all. Protected app paths: the composition roots
    `src/api/kit.ts` and `server.ts`, `src/api/env.ts` and `deploy/`. `src/api/app.ts` and `src/shared/permissions.ts` are
    no longer a gate (0029 point 18, kept by 0038 point 8).

**Enforcement** (was 0008, with the corrections of 0037)

16. Dependency-cruiser (core → app forbidden), CODEOWNERS and `ask` on `src/core/`, and the job `check-core` in `guard.yml`, with
    the scripts of main. An app PR that changes `src/core/` fails, unless it is a trusted merge: the second parent is an
    ancestor of `template/main` (from `template.repository` in `.claude/gates.json`) or of main (was 0037 point 2), and core in the merge equals
    that parent (was 0008 point 2). Only commits the app adds count, not those from `template/main` (was 0037 point 1).
17. Orphan and octopus merges with a core change fail (was 0037 point 3). The check fails closed; the template must be fetchable without credentials
    (was 0037 point 4). In the template itself (`onderhoud.repository` in `.claude/gates.json` of main) it is
    always green (was 0037 point 5). It is a required check in the app ruleset (was 0037 point 6).
18. A bug in core that affects an app is fixed in the template, not in the app (was 0008).

## Alternatives

- **Squash everything, updates via cherry-pick or `git apply`** (was 0006): every update manual and error-prone.
- **Fork** (was 0006): not possible within the same account.
- **Core as an npm package or generator** (was 0006, 0008): clean versions, but a release process and work in both directions; only
  sensible once core is stable. This boundary makes that step mechanical later.
- **Only an agreement "do not touch framework files"** (was 0008): cannot be enforced per directory.
- **Module augmentation or a global registry** (was 0008): hides the dependency, tests become order-dependent.
- **Downgrade tightening in `check-core`** (was 0037): core of head equal to base or to a not-older
  `template/main` commit. Not now; follow-up item on the roadmap.

## Consequences

- Renaming in an app touches `package.json`, README, CHANGELOG and possibly CODEOWNERS; conflicts there are expected at a
  template update (was 0006).
- A private repo on a free account has no ruleset; the owner picks Pro, an organization with Team, or public (was 0006).
- Every extension point has a test in core that proves an app uses it without changing core (was 0008).
- Accepted gaps in `check-core` (was 0037 point 7): a merge with an older trusted commit can bring back an older core
  (downgrade), and a very old template commit without `src/core/` can even delete core; a side branch that itself merges `template/main` gives a false alarm.
