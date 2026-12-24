---
status: approved # #525
namespace: netwerk-en-geheim-rails
---

# Network and secret rails

## Goal

Two lint rules (ST-15, ADR 0077) make network outside the outbound client (R-CODE-12) and a secret of an integration
outside `secret()` (R-SEC-05) fail.

## Roles and who sees what

n/a — lint rules for developers, no behaviour in the app.

## Data changes (with grants)

n/a — no migration or table.

## Routes and error codes

n/a — no route or error code.

## Integration

n/a — no external service; the lint rules only enforce the shape of an integration (ADR 0077).

## Copy the shape of

- `eslint.config.js` — rail `fetch` and `kooi`: `restrict(rule, files, ignores, message, selectors)`, name in
  `ruleNames`, `fromModule` for imports, `TESTS` as the exclusion.
- `test/rails/eslint-web.test.ts` — fixtures as `{ name, file, code, rule }` through `railsIn`.

## Reuse and UX

- Existing components, states, focus: n/a — no UI.
- Messages verbatim:
  - `rails/netwerk-api`: "Network from api and shared code only via the outbound client: use createOutboundClient
    from '#core/api/outbound' (R-CODE-12, ADR 0077). No node:http(s), net, tls, undici, nodemailer, child_process,
    worker_threads, vm, node:module, data: import, eval, global fetch/WebSocket or globalThis."
  - `rails/geheim`: "A secret of an integration only via secret(ctx, …) from '#core/api/env.ts' in readEnv((ctx) => …)
    (R-SEC-05, ADR 0077); no own secret, no other imports, no .partial/.or/.catch/z.union."

## Acceptance criteria

Fixtures in `test/rails/eslint-netwerk.test.ts`; per fixture the set of rail messages is exactly
`{'rails/netwerk-api'}`, `{'rails/geheim'}` or empty. File `src/api/x.ts`, unless stated otherwise; zone of
`rails/netwerk-api`: `src/api/**`, `src/core/api/**`, `src/shared/**`, `src/core/shared/**`, without `TESTS`.

- **netwerk-en-geheim-rails/AC-1** — Given a network module, then `rails/netwerk-api` reports: `import http from
'node:http'`, `import { request } from 'https'`, `'node:http2'`, `'net'`, `'node:tls'`, `'dgram'`, `'undici'`,
  `'undici/agent'` and `import nodemailer from 'nodemailer'`; `import { hc } from 'hono/client'` in `src/core/api/x.ts`.
  Since account-module/AC-8 `rails/hono` reports there too, so the fixture of this one stands in `src/core/api/http/`.
  Test: `test/rails/eslint-netwerk.test.ts`
- **netwerk-en-geheim-rails/AC-2** — Given a bypass through another import form or loading path, then the rail reports:
  `await import('node:https')`, `export * from 'node:net'`, `export { connect } from 'tls'`, `require('node:http')` (with
  `declare const require: (m: string) => unknown;`), `import { createRequire } from 'node:module'`,
  `import { spawn } from 'node:child_process'`, `import { Worker } from 'node:worker_threads'`, `import vm from 'vm'`,
  `await import('data:text/javascript,export default 1')`, `eval('1')`, `const e = eval;`, `import c from 'node:cluster'`,
  `import i from 'node:inspector'`, `import { Session } from 'node:inspector/promises'` and
  `import h = require('node:http')`. Test: `test/rails/eslint-netwerk.test.ts`
- **netwerk-en-geheim-rails/AC-3** — Given a global network API, then the rail reports: `await fetch('https://x')`,
  `const f = fetch;`, `use({ fetch })`, `new WebSocket('wss://x')`, `new EventSource('x')`, `new XMLHttpRequest()`, and
  `await fetch('x')` in `src/shared/x.ts` and `src/core/shared/x.ts`. Test: `test/rails/eslint-netwerk.test.ts`
- **netwerk-en-geheim-rails/AC-4** — Given the global object, then the rail reports: `globalThis.fetch('x')`,
  `globalThis['fetch']` as a call, `const g = globalThis;`, `self.fetch('x')`, `global.fetch('x')` and `obj['fetch']` as a
  call. Test: `test/rails/eslint-netwerk.test.ts`
- **netwerk-en-geheim-rails/AC-5** — Given a permitted form, then the rail reports nothing: `app.fetch(r); api.fetch(r);`,
  `const o = { fetch: async (r: Request) => app.fetch(r) };`, `interface F { readonly fetch: (r: Request) => Response }`,
  `class C { fetch() {} }`, `type F = typeof fetch;`, `const ok = re.global || x.self;`,
  `const o = { global: true, self: 1 };`, `import type { AddressInfo } from 'node:net'` and
  `export type { AddressInfo } from 'node:net'`, `type P = Parameters<typeof globalThis.fetch>;`,
  `abstract class A { abstract fetch(): void }`, `enum E { fetch = 1 }`, `type C = WebSocket;` and
  `interface W extends WebSocket {}`. Test: `test/rails/eslint-netwerk.test.ts`
- **netwerk-en-geheim-rails/AC-6** — Given `import { type AddressInfo } from 'node:net'`, then the rail reports: under
  `verbatimModuleSyntax` that import stays in place as a load statement. Test: `test/rails/eslint-netwerk.test.ts`
- **netwerk-en-geheim-rails/AC-7** — Given `import http from 'node:http'; await fetch('x');` in
  `src/core/api/outbound/client.ts`, `outbound/testing.ts`, `outbound/config.ts`, `src/core/api/mail/smtp.ts`,
  `src/core/api/http/serve.ts`, `src/api/x.test.ts` and `src/shared/x.int.test.ts`, then the rail reports nothing; in
  `src/core/api/outbound/retry.ts` it does. `import nodemailer from 'nodemailer'` in `smtp.ts` stays silent.
  Test: `test/rails/eslint-netwerk.test.ts`
- **netwerk-en-geheim-rails/AC-8** — Given in `src/api/env.ts` a key of an object literal that ends in `SECRET`, `TOKEN`,
  `PASSWORD`, `PASSPHRASE`, `API_KEY`, `PRIVATE_KEY`, `SIGNING_KEY`, `SECRET_KEY` or `ACCESS_KEY` (after `_` or as the whole
  name, in upper or lower case, or camelCase such as `apiToken`, `clientSecret`) with a value that is not a call
  `secret(…)`, then `rails/geheim` reports: `z.object({ PARTNER_TOKEN: z.string() })`, and likewise `HOOK_SECRET`,
  `DB_PASSWORD`, `X_PASSPHRASE`, `X_PRIVATE_KEY`, `X_SIGNING_KEY`, `AWS_SECRET_KEY`, `X_ACCESS_KEY`, `SECRET`,
  `api_token`, `apiToken` and `clientSecret`. Test: `test/rails/eslint-netwerk.test.ts`
- **netwerk-en-geheim-rails/AC-9** — Given a bypass of the key in `src/api/env.ts`, then `rails/geheim` reports:
  `{ 'X_SECRET': z.string() }`, `{ ['X_SECRET']: z.string() }`, `` { [`X_SECRET`]: z.string() } ``,
  `{ ...{ X_SECRET: z.string() } }`, `{ X_TOKEN: secret(ctx).optional() }` and `{ X_TOKEN: s(ctx) }`.
  Test: `test/rails/eslint-netwerk.test.ts`
- **netwerk-en-geheim-rails/AC-10** — Given an own `secret` in `src/api/env.ts`, then `rails/geheim` reports:
  `const secret = (c: unknown) => z.string();`, `function secret() {}`, `const f = (secret: unknown) => 1;`,
  `const { secret } = x;`, `import { secret } from './fake.ts'`, `import { readEnv as secret } from '#core/api/env.ts'`
  and `import * as secret from '#core/api/env.ts'`. Test: `test/rails/eslint-netwerk.test.ts`
- **netwerk-en-geheim-rails/AC-11** — Given in `src/api/env.ts` an import outside `zod` and `#core/api/env.ts`
  (`import { x } from '#shared/limits.ts'`, `import type { X } from './x.ts'`) or a widening of the schema
  (`z.object({}).partial()`, `.deepPartial()`, `.or(z.object({}))`, `z.union([a, b])`, `z.preprocess(f, s)`,
  `a.catch({})`, `.catchall(s)`, `.passthrough()`, `.loose()`, `.merge(s)`, `.and(s)`, `z.record(k, s)`,
  `z.looseObject({})`), then `rails/geheim` reports. Every fixture uses `secret` only as a call, so that only the tested
  form gives the message. Test: `test/rails/eslint-netwerk.test.ts`
- **netwerk-en-geheim-rails/AC-12** — Given in `src/api/env.ts` `import { z } from 'zod'; import { readEnv, secret }
from '#core/api/env.ts'; export const e = readEnv((ctx) => z.object({ PARTNER_API_KEY: secret(ctx, { minBytes: 48 }),
PORT: z.number().default(1), TOKEN_TTL: z.number(), tokenTtl: z.number() }));` or `const { API_TOKEN } = env;`, or
  `{ X_TOKEN: z.string() }` in `src/core/api/env.ts` and `src/api/x.ts`, then `rails/geheim` reports nothing.
  Test: `test/rails/eslint-netwerk.test.ts`
- **netwerk-en-geheim-rails/AC-13** — Given the current repo, then `pnpm lint` is green without new entries in
  `eslint-suppressions.json`. A trial with the selectors on all 82 non-test files of the zone gave no message;
  `src/core/api/env.ts` (with `pattern.global`) falls under `rails/netwerk-api` but outside `rails/geheim`.
  Test: `test/rails/eslint-netwerk.test.ts`
- **netwerk-en-geheim-rails/AC-14** — The messages contain verbatim `integrations.client` (since koppelingsregister;
  earlier `createOutboundClient`) and `R-CODE-12`, respectively `secret(ctx, …)` and `R-SEC-05`; `pnpm test:unit` is green.
  Test: `test/rails/eslint-netwerk.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| `import()` with a computed path, `process.getBuiltinModule` | already refused by `rails/import`, `rails/process-env` | n/a |
| `new Function(…)` | already refused by `@typescript-eslint/no-implied-eval` | n/a |
| `(async function () {}).constructor(…)` | not seen (known gap); review | n/a |
| secret under a name outside the list (`PARTNER_KEY`, `X_TOKEN_V2`, `X_CREDENTIALS`) | not seen; review and R-SEC-05 | n/a |
| key from an expression or constant (`` [`X_${t}`] ``, `[K]`, `Object.fromEntries`) | not seen (known gap); review | n/a |
| label or `export { a as fetch }` | refused; choose another name | n/a |
| `.optional()`, `.transform()` or `z.lazy` around the whole object | not seen (known gap); review | n/a |
| optional secret (integration off) | refused; registry and switch decide later | n/a |
| local binding `fetch` or `global` | refused; choose another name | n/a |

## Also affects

- `eslint.config.js`: two names in `ruleNames`, two `restrict()` blocks; a voorReview path, the main session writes it.
  A regex in a selector without `/` (esquery): `[/]` or `.`.
- `docs/framework.md` R-CODE-12: after "…and `deploy/<host>/`)" comes "; the lint rule `rails/netwerk-api` refuses outside
  it, also in `src/shared` and `src/core/shared`, network modules, `child_process`, `worker_threads`, `vm`, `node:module`,
  `eval` and global `fetch`/`WebSocket`/`globalThis` (own server: `src/core/api/http/serve.ts`)".
- `docs/framework.md` R-SEC-05: after "with `secret(ctx, opties)`" comes "(`rails/geheim` refuses there a key on `SECRET`,
  `TOKEN`, `PASSWORD`, `PASSPHRASE`, `API_KEY`, `PRIVATE_KEY`, `SIGNING_KEY`, `SECRET_KEY` or `ACCESS_KEY` without
  `secret(…)`, an own `secret` and imports outside `zod` and core env)".
- `docs/roadmap.md` ST-15: do not tick it off; from "Rulebook requirements" goes "een lintregel weigert netwerk buiten de
  uitgaande client (R-CODE-12) en een geheim van een koppeling buiten `secret()` (R-SEC-05); " (R-DOC-10); the requirement
  for `withJob` stays.
- `pnpm lint`, `pnpm test:unit`, `pnpm ratchet`, `pnpm check:docs-drift`.
- Not affected: `check:migrations`, `check:secdef`, `test:db`/policies, `test/security/resources.ts`, permission tests.

## Out of scope

Other HTTP libraries (first dependency approval, R-SEC-06, then in the list); `node:dns`; `deploy/<host>/` and storage
adapters (path at their ADR); the `withJob` requirement and the other work steps of ST-15.

## Test plan

- **Unit** (`test/rails/eslint-netwerk.test.ts`, shape of `eslint-web.test.ts`, but with deduplicated rule ids):
  AC-1 to AC-12 as `test.each`; AC-14 with a fixture that checks the message text.
- **Regression**: AC-13 with `pnpm lint` on the whole repo and a test that runs `eslint.lintFiles` over the zone
  (`test/rails/eslint-netwerk.test.ts`). No integration test.

## Open questions

- **OV-1** — Type imports of network modules? Recommendation: only `import type`/`export type`; inline `type` loads.
- **OV-2** — Which keys? Recommendation: the nine from AC-8 plus camelCase; a bare `_KEY` not (public keys).
- **OV-3** — Refuse `globalThis`, `global`, `self`, `window` as a bare name? Recommendation: yes; otherwise an alias cannot
  be followed. Properties and keys with that name stay free.
- **OV-4** — Which permitted places? Recommendation: only `outbound/client.ts`, `outbound/testing.ts`,
  `outbound/config.ts` (`isIP`), `mail/smtp.ts`, `http/serve.ts`; the rest of `outbound/` falls under the rail.
- **OV-5** — Schema widening in `src/api/env.ts`? Recommendation: refuse `.partial`, `.deepPartial`, `.or`, `.catch`,
  `z.union`, `z.discriminatedUnion`, `z.preprocess`; `.optional()`/`.transform()` around the whole object stays a known
  gap, because `.optional()` on a plain field is allowed.
