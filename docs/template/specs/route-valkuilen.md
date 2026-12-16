---
status: approved
namespace: route-valkuilen
---

# Route pitfalls closed at startup and typing

## Goal

Three errors in the route kit that now pass typecheck and unit tests will from now on fail at typing, when the contract loads or when `createApp` starts: a duplicate route or one that collides with core, GET or DELETE input that cannot travel as a query string, and `ctx.audit` in a GET handler (review 2026-12-01, WP8; findings `createapp-no-duplicate-or-reserved-path-check`, `get-input-serialization-unchecked`, `get-route-audit-runtime-500`).

## Roles and who sees what

No change for users: no route, permission, role or screen changes. It concerns developers and agents who add a contract or route; they get an error message instead of a route that silently does not work.

## Design

### Now

- `checkConfig` (`src/core/api/http/create-app.ts:216`) checks only whether a route comes from the kit and the partner step. Core first registers `/dev/files/:token` (`create-app.ts:277`, GET and PUT), `/health` (`:290`), `/auth/*` (`:291`, GET and POST), `/ready` (`:295`) and `/dev/login-as` (`:298`), then the app routes (`:300`). In Hono the first handler that answers wins, so an app route on such a path, or a second route with the same method and the same path, is never reachable. There is no startup error.
- `defineContract` (`src/core/shared/contract.ts:37`) checks `.strict()`, the path without `/api` and the permission. For GET and DELETE the client puts every field with `String(v)` in the query string (`src/core/web/lib/api-client.ts:106-109`); the server parses `c.req.query()`, strings only. A field such as `z.number()`, `z.boolean()`, an array, an object or `.nullable()` typechecks on both sides and always fails in the real app (VALIDATION), or worse: `z.coerce.boolean()` turns `'false'` into `true`.
- Every handler gets `audit` (`create-app.ts:178`, `prepare-route.ts:90`, `partner-route.ts:102`) and `RouteContext` always declares `audit` (`src/core/api/route/context.ts:37`). A GET route runs read-only (`create-app.ts:188`, `prepare-route.ts:99`, `partner-route.ts:112`), so `ctx.audit` in a GET handler always gives 25006 and with it `INTERNAL_ERROR`.

### Later

1. **Duplicate routes.** `checkConfig` normalizes every contract path by replacing every path parameter (`:naam`, also with a pattern) with `:`. An optional parameter at the end (`/x/:id?`) counts as two paths, with and without that segment (`/x/:` and `/x`), because with `/x/:id?` Hono also catches `/x`. Two routes with the same method and the same normalized path: `createApp` throws at startup
   `createApp: duplicate route <METHOD> <path> (same method and path as <METHOD> <path of the first>)`.
   The same method on another path, or another method on the same path, stays allowed.
2. **Reserved paths.** The first path segment of an app route may not be `health`, `ready`, `auth` or `dev`, and may not be a parameter or `*` (that also catches the core paths). The comparison is per segment: `/healthz`, `/devices` and `/authors` are allowed. The list always applies, also when `ready`, `devLogin` or `files.devRoute` is not passed, so that a route does not depend on the environment. Message:
   `createApp: route <METHOD> <path> clashes with a core path; the first segment may not be health, ready, auth, dev, a parameter or *`.
3. **GET and DELETE input.** For `method` GET or DELETE, `defineContract` checks every field of `input`. Allowed, also behind `.optional()`, `.default()` and `.prefault()`:
   - `z.string()` with checks and formats (e.g. `z.uuid()`, `z.email()`, `.trim()`, `.max()`), also `z.coerce.string()`;
   - `z.enum([...])` and `z.literal()` with string values only;
   - `z.coerce.number()` (with checks such as `.int()`, `.min()`);
   - a pipe or transform whose input side is allowed, such as `z.string().transform(...)` and `z.stringbool()`;
   - a `z.union()` of allowed options only.
   Everything else gives, when the contract loads,
   `<METHODE> <pad>: queryveld '<veld>' kan niet als querystring (<soort>); gebruik z.string(), z.enum(), z.coerce.number() of z.stringbool()`.
   `<soort>` is the `def.type` of the first refused node, after unwrapping `optional`, `default` and `prefault` and through the options of a union (in order) and the input side of a pipe. Exceptions: `coerce.boolean` for `z.coerce.boolean()`; `literal` for a literal with a value that is not a string. Examples: `z.number()` → `number`, `z.literal(1)` → `literal`, `z.union([z.string(), z.number()])` → `number`, `z.string().nullish()` → `nullable`, `z.preprocess(f, z.string())` → `transform`, `z.string().catch('')` → `catch`, `z.string().readonly()` → `readonly`. POST, PUT and PATCH stay unchanged.
4. **No `ctx.audit` in GET.** For a contract with method `GET` the handler gets a context without `audit`, in both overloads of `defineRoute` (with and without `prepare`) and in `definePartnerRoute`. `ctx.audit` in such a handler is a type error. At run time too the context of a GET handler has no key `audit`, in all three paths of `createApp` (plain, `prepare`, partner step), so that the type and the value are equal. If a read must be audited, it is a POST route. DELETE, POST, PUT and PATCH keep `ctx.audit`.

Type and execution of point 4:
- `src/core/api/route/context.ts` gets `HandlerContext<M extends Method, Input, Services, Audit>`: `Omit<RouteContext<…>, 'audit'>` if `[M] extends ['GET']`, otherwise `RouteContext<…>`. Not distributive: with a broad `M` (`Method`) `audit` stays, so that generic code in core keeps typechecking.
- The handlers in `defineRoute` (both overloads), `bindPrepare` and `definePartnerRoute` (`PartnerHandlerContext`) get that context.
- `RouteDef.handler` gets `HandlerContext<C['method'], …>`: with the broad `Contract` of `createApp` that is the full `RouteContext`, and the handler of a GET route stays reusable in another GET route (`test/security/search-literals.int.test.ts:44`). `PartnerDef.handler` keeps the full context. For a GET contract the kit wraps the app's handler and removes `audit` from the context before calling it. That way `createApp` keeps building one context type, without `unsafeCast`.

Before the tests the developer puts these signatures in place (stub) in `context.ts`, `kit.ts` and `partner.ts`. That way a test fails on an assertion, not on an import or type error.

## Data changes (with grants)

n/a — no table or migration; the spec touches only the route kit.

## Routes and error codes

n/a — no route or error code changes; the new refusals are startup and load errors (`Error`), not responses to a client.

## Integration

n/a — no external service.

## Copy the shape of

- `src/core/api/http/create-app.ts` — `checkConfig`: a startup check that throws with `createApp:` and the key involved in the message.
- `src/core/shared/contract.ts` — the existing refusals in `defineContract`, with `<METHODE> <pad>:` at the start of the message.
- `src/core/shared/list-search-cursor-keys.test.ts` — a type error as a test with `@ts-expect-error -- <namespace>/AC-n: …`.

## Reuse and UX

- Existing components: none; there is no UI.
- All visible text verbatim: the three messages above (developer messages, Dutch like the existing ones in `checkConfig`).

## Acceptance criteria

- **route-valkuilen/AC-1** — Given two routes `GET /x/:id` and `GET /x/:slug`, when `createApp` gets them, then it throws `createApp: duplicate route GET /x/:slug (same method and path as GET /x/:id)`. The same for two routes with exactly the same contract path, and for `GET /x/:id?` next to `GET /x`. Test: `src/core/api/http/create-app-routes.test.ts`
- **route-valkuilen/AC-2** — Given `GET /x/:id` and `DELETE /x/:id`, or `GET /x/:id` and `GET /x/:id/y`, when `createApp` gets them, then it starts without an error. Test: `src/core/api/http/create-app-routes.test.ts`
- **route-valkuilen/AC-3** — Given an app route with as its first segment `health`, `ready`, `auth` or `dev` (one test per case, among them `GET /health`, `GET /ready`, `POST /auth/x`, `POST /dev/login-as`, `GET /dev/files/:token`), when `createApp` gets it, also without `ready`, `devLogin` and `files`, then it throws the message from "Later" point 2. Test: `src/core/api/http/create-app-routes.test.ts`
- **route-valkuilen/AC-4** — Given an app route whose first segment is a parameter (`GET /:slug`) or `*`, when `createApp` gets it, then it throws the same message. Test: `src/core/api/http/create-app-routes.test.ts`
- **route-valkuilen/AC-5** — Given app routes `GET /healthz`, `GET /devices` and `GET /authors/:id`, when `createApp` gets them, then it starts without an error. Test: `src/core/api/http/create-app-routes.test.ts`
- **route-valkuilen/AC-6** — Given a GET or DELETE contract with an input field `z.number()`, `z.boolean()`, `z.coerce.boolean()`, `z.array(z.string())`, `z.object({})`, `z.string().nullable()`, `z.literal(1)` or `z.union([z.string(), z.number()])` (one test per kind), when `defineContract` gets it, then it throws the message from "Later" point 3 with as kind respectively `number`, `boolean`, `coerce.boolean`, `array`, `object`, `nullable`, `literal` and `number`. Test: `src/core/shared/contract-query.test.ts`
- **route-valkuilen/AC-7** — Given a GET contract with fields `z.string().trim().max(5)`, `z.uuid()`, `z.enum(['a', 'b'])`, `z.literal('a')`, `z.coerce.number().int().default(1)`, `z.stringbool().optional()`, `z.string().transform((v) => v)` and `z.union([z.literal('a'), z.literal('b')])`, when `defineContract` gets it, then it returns the contract; and a POST contract with `z.boolean()` and `z.array(z.string())` stays allowed. Test: `src/core/shared/contract-query.test.ts`
- **route-valkuilen/AC-8** — Given a GET contract, when a handler of `defineRoute` (with and without `prepare`) or `definePartnerRoute` uses `ctx.audit`, then that is a type error; for a POST or DELETE contract `ctx.audit` is there. Test: `src/core/api/route/get-audit.test.ts`
- **route-valkuilen/AC-9** — Given a GET route, when `createApp` calls the handler, plain, with `prepare` or with a partner step, then the context has no key `audit`; for a POST route it does. Test: `src/core/api/route/get-audit.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Path with a pattern parameter `/x/:id{[0-9]+}` next to `/x/:slug`, same method | duplicate (AC-1) | — (startup error) |
| Static segment next to a parameter (`GET /x/new` and `GET /x/:id`) | allowed; Hono picks the static route | — |
| Empty input `z.object({}).strict()` for GET | allowed (no fields) | — |
| Path parameter in the input of a GET (`id: z.uuid()`) | allowed; path values are strings | — |
| `z.string().optional().nullable()` | refused (`nullable`) | — |
| `GET /x/:id?` next to `GET /x` | duplicate (AC-1) | — (startup error) |
| `z.preprocess(f, z.string())`, `.catch()`, `.readonly()` for GET or DELETE | refused (`transform`, `catch`, `readonly`) | — |

## Also affects

- Existing contracts in `src/shared/contracts/` stay valid: their GET and DELETE fields are strings, enums or `z.coerce.number()` (via `defineListSearch` and `pageQuery`, `src/core/shared/list-search.ts:124`, `src/core/shared/cursor.ts:15`). The existing unit tests and `pnpm test:db` show that.
- No app route now uses `ctx.audit` in a GET handler (`src/api/routes/`).
- **App API, breaking for an app that got it wrong:** an app contract with GET or DELETE input outside the list throws from now on when it loads, a duplicate route or one that collides with core throws at startup, and `ctx.audit` in a GET handler no longer compiles. Such routes already did not work; the changelog fragment names it under "Bij een update".
- `docs/gouden-pad.md`, "Transaction boundary in the spec": one sentence that a GET runs read-only, without `ctx.audit` and without writing, and that an audited read is a POST. At the contract: one sentence with the allowed GET and DELETE fields (point 3) and the reserved first segments (point 2).
- `src/core/web/lib/api-client.test.ts:14-15` builds a contract with `z.number()` and `z.boolean()` bypassing `defineContract`; that test checks only `String(v)` in the client and stays unchanged.
- No migration, permission, `test/security/resources.ts` or `check:migrations`.

## Out of scope

- A check in `defineContract` on reserved paths: `createApp` already does it at startup.
- An order conflict between a static segment and a parameter (`/x/new` next to `/x/:id`): not a duplicate route.
- The serialisation in the client (`api-client.ts`) stays `String(v)`; the contract no longer allows another type.
- A route generator with a UUID id (WP7).

## Test plan

- The tester writes the tests from the acceptance criteria before the build; the developer first puts the stub with signatures in place.
- `pnpm typecheck` checks AC-8 (the `@ts-expect-error` lines); `pnpm test:unit` checks AC-1 to AC-9.
- CI (`pnpm pr:verify <nr>`) checks `pnpm test:db` and `pnpm ui:check`: existing routes and the real app still start.

## Open questions

- **OV-1 ✅ decided** — Refuse a first segment that is a parameter or `*`? Yes: such a route also catches `/health` or `/auth/x` and is then shadowed by core, or the other way round. No existing route does it.
- **OV-2 ✅ decided** — Apply the reserved list also when `ready`, `devLogin` or `files.devRoute` is missing? Yes: otherwise a route works differently locally than in production.
- **OV-3 ✅ decided** — Enforce `ctx.audit` in GET with the type, or with an error when the route is made? With the type, as the task asks as first choice; the context at run time follows the type (no key `audit`).
