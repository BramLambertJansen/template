---
status: approved # #519
namespace: geheimen-in-env
---

# Integration secrets in env via `secret()`

Never omit a heading; "n/a — reason" is allowed. If an answer is missing, the agent asks for it.

## Goal

Core provides `secret()`, the only schema for an integration secret in the app env, with one rule set that also checks `AUTH_SECRET`
(ADR 0077 points 2 and 5; the work step "`secret()`" of ST-15).

## Roles and who sees what

No role sees anything new. With a wrong secret the administrator sees a startup message with key and rule, never the value; the app
reads the secret only with `reveal()` in the composition root.

## Data changes (with grants)

n/a — no migration, table or function.

## Routes and error codes

| Method | Path | Permission | Error codes |
|---|---|---|---|
| — | no route | — | none; a wrong secret stops the startup |

**API** (`src/core/api/env.ts`; no `any` or `as`, ≤ 3 parameters per function):

```ts
readEnv<T>(schema: z.ZodType<T> | ((ctx: EnvContext) => z.ZodType<T>)): T; // bestaande vorm blijft werken
secret(ctx: EnvContext, options?: { minBytes?: number; livePattern?: RegExp; testPattern?: RegExp }): z.ZodType<Secret>;
class Secret { #value; reveal(): string } // toString, toJSON en util.inspect geven '[geheim]'

// src/api/env.ts van een app (functie, niet op moduleniveau):
export function appEnv() {
  return readEnv((ctx) => z.object({ PARTNER_API_KEY: secret(ctx, { livePattern: /^partner_live_/ }) }));
}
// src/api/server.ts (compositie-root), naast env():
const partner = integrations.client('partner', { …, headers: { authorization: `Bearer ${appEnv().PARTNER_API_KEY.reveal()}` } });
```

`src/api/env.ts` does not exist now and does not come in this PR; it is a protected path (ADR 0040) and is shared with spec
[bestandsopslag](bestandsopslag.md) (`FILES_LOCAL_DIR`).

**Context.** If `readEnv` gets a function, it first parses `APP_ENV` with the enum from `baseSchema` (error: the same message
`Ongeldige omgeving (app-env)` with `- APP_ENV: …`) and calls the function with an `EnvContext`: a class with a `#` field, only
`export type { EnvContext }`. Only `readEnv` creates it, so an app cannot pass a fixed environment without `unsafeCast`. The getter
`ctx.appEnv` returns the environment, because the outbound client needs `appEnv`. A schema without a function (`readEnv(z.object(…))`)
parses as now, without reading `APP_ENV`.

**No value in the error.** `readEnv` throws a plain `Error` without `cause` and never parses with `reportInput`; `secretIssues` and the
`superRefine` put no `input` in an issue. `Secret` keeps the value in the ES private field `#value`.

**Rules**, in this order, each violated rule its own message (all at once, like `env()`):

| Rule | Applies in | Message |
|---|---|---|
| present and not empty (`z.string({ error: 'verplicht' }).min(1, { error: 'verplicht', abort: true })`) | everywhere | only `verplicht` |
| at least `minBytes` bytes (`Buffer.byteLength`) | `staging`, `production` | `korter dan <n> bytes` |
| contains no part from `DEMO_SECRET_PARTS` (case-insensitive) | `staging`, `production` | `bevat een demo-waarde` |
| does not match `livePattern` | everything except `production` | `live-sleutel buiten production` |
| does not match `testPattern` | `production` | `testsleutel in production` |

The live rule also applies in `local` and `test`: ADR 0077 point 5 says "buiten `production`", and a live key on a laptop is exactly
the risk. The messages contain only the key name (via the path) and the rule; never the value, a part of it or the pattern.

**Configuration error** (plain `Error` when building the schema, so at startup): `minBytes` not an integer or lower than
`MIN_SECRET_BYTES`; a pattern with flag `g` or `y` (`lastIndex` then makes `test` alternate). Message: `secret(): minBytes lager dan 32`
or `secret(): patroon met vlag g of y`.

**One rule set.** A pure function `secretIssues(value, appEnv, rules): string[]` returns the messages from the table except `verplicht`.
`secret()` calls it in a `superRefine`; `checkSecrets` calls it for `AUTH_SECRET` with `{ minBytes: MIN_SECRET_BYTES }`,
without patterns. `AUTH_SECRET` thus stays the same: `z.string().min(1)` everywhere, type `string`, the same two messages outside `local`
and `test`.

## Integration

n/a — no external service; the spec provides the schema for an integration secret, no call to a partner.

## Copy the shape of

- `src/core/api/env.ts` — `superRefine` with `ctx.addIssue({ code: 'custom', … })`, `describe()` for the message.
- `src/core/api/env-schema.test.ts` (style; the new tests are in `src/core/api/env-secret.test.ts`) — `vi.stubEnv` and `test.each` per rule with fixtures built by repetition (`'ab12'.repeat(n)`).

## Reuse and UX

n/a — no screen; the startup message follows the existing format of `readEnv`.

## Acceptance criteria

Fixtures via `vi.stubEnv` and `readEnv((ctx) => z.object({ PARTNER_API_KEY: secret(ctx, opties) }))`; `geldig` is `'ab12'.repeat(10)`.

- **geheimen-in-env/AC-1** — Given `PARTNER_API_KEY` is missing or empty, then `readEnv` fails in each of the four environments with exactly one
  message, `PARTNER_API_KEY: verplicht`. Test: `src/core/api/env-credentials.test.ts`
- **geheimen-in-env/AC-2** — Given `'ab12'.repeat(7)` (28 bytes), then `readEnv` fails in `staging` and `production` with
  `PARTNER_API_KEY: korter dan 32 bytes` and succeeds in `local` and `test`. With `minBytes: 64`, `geldig` (40 bytes) fails in `staging` with
  `korter dan 64 bytes`. Test: `src/core/api/env-credentials.test.ts`
- **geheimen-in-env/AC-3** — Given `geldig + '-Demo'`, then `readEnv` fails in `staging` and `production` with `bevat een demo-waarde`
  and succeeds in `local` and `test`. Test: `src/core/api/env-credentials.test.ts`
- **geheimen-in-env/AC-4** — Given `livePattern: /^partner_live_/` and `'partner_live_' + geldig`, then `readEnv` fails in `local`, `test`
  and `staging` with `live-sleutel buiten production` and succeeds in `production`.
  Test: `src/core/api/env-credentials.test.ts`
- **geheimen-in-env/AC-5** — Given `testPattern: /^partner_test_/` and `'partner_test_' + geldig`, then `readEnv` fails in `production`
  with `testsleutel in production` and succeeds in the other three. Test: `src/core/api/env-credentials.test.ts`
- **geheimen-in-env/AC-6** — Given one value that is at the same time too short, contains `demo` and matches `livePattern`, in `staging`, then
  the message names the three rules, the message contains no substring of four or more characters from the value and `error.cause` is `undefined`.
  Test: `src/core/api/env-credentials.test.ts`
- **geheimen-in-env/AC-7** — Given a valid value `k`, then `k.reveal()` returns it; `String(k)`, `` `${k}` ``,
  `JSON.stringify({ k })` and `util.inspect(k)` contain only `[geheim]`; `{ ...k }` equals `{}`; `structuredClone(k)` does not contain the
  value. Test: `src/core/api/env-credentials.test.ts`
- **geheimen-in-env/AC-8** — Given `minBytes: 16`, `minBytes: 32.5` or a pattern `/x/g`, then `readEnv` fails with the
  configuration error, also in `local`. Test: `src/core/api/env-credentials.test.ts`
- **geheimen-in-env/AC-9** — Given a missing or unknown `APP_ENV` and a schema function, then `readEnv` fails with `APP_ENV` in the
  message and the function is not called. Test: `src/core/api/env-credentials.test.ts`
- **geheimen-in-env/AC-10** — The existing tests in `src/core/api/env-schema.test.ts` and `src/core/api/env.test.ts` stay green unchanged,
  including the `readEnv` tests with a plain schema and the `AUTH_SECRET` messages.
  Test: `src/core/api/env-credentials.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Value with spaces or a blank line at the end | no trim; counts towards the bytes | — |
| `livePattern` and `testPattern` both match | outside `production` the live message, in `production` the test message | — |

## Also affects

- Changed: `src/core/api/env.ts` (`secret`, `Secret`, `EnvContext`, `secretIssues`, `readEnv`, header comment line 4) and
  `src/core/api/env-secret.test.ts` (new tests; existing ones unchanged). Core, so the full route with an owner merge.
- `docs/framework.md` §6 R-SEC-05, proposal (the owner merge is the approval): after "`AUTH_BASE_URL` ≠ `APP_ORIGIN`" comes "; an
  integration secret lives only in env, in `src/api/env.ts` via `readEnv((ctx) => …)` with `secret(ctx, opties)`: mandatory everywhere,
  outside `local`/`test` at least 32 bytes (higher per secret) without a demo value, outside `production` not matching the live pattern and
  in `production` not matching the test pattern from the app ADR; the length and demo rule also apply to `AUTH_SECRET`; the message names key and
  rule, never the value (0077)".
- `docs/roadmap.md` ST-15: do not tick off; from "Rulebook requirements" goes "geheimen alleen in env via `secret()`: buiten
  `local`/`test` geen lege, korte of demowaarde, buiten `production` geen live-sleutel (aanvulling R-SEC-05)" (R-DOC-10).
- `docs/gouden-pad.md`: n/a — no chapter on integrations yet; that comes with the skill `nieuwe-koppeling`.
- `.env.example`: not in this PR; an app integration puts a demo value in it for the fake partner, with the owner's approval.
- Not affected: `check:migrations`, `check:secdef`, policies, `test/security/resources.ts`, permission tests.

## Out of scope

An optional secret (integration off, no key): comes with the registry and the switch. A lint rule that refuses `z.string()` for a
secret; secrets in the database or via the UI (ADR 0077 point 5); rotation; the other work steps of ST-15. The readable
value stays in `process.env`; that is inherent to env and `Secret` does not solve it.

## Test plan

- **Unit** (`src/core/api/env-secret.test.ts`, `vi.stubEnv`): AC-1 through AC-5 as `test.each` over the four environments; AC-6 through
  AC-9 as separate tests, AC-6 with a helper function that searches all substrings of four characters.
- **Regression**: AC-10 by running the existing suites unchanged (`pnpm test`); the existing `readEnv` tests keep working without
  `APP_ENV`.
- No integration test: no database or network.

## Open questions

- **OV-1** — Shape of the environment context: schema function with `EnvContext` (chosen), a `superRefine` that reads `process.env.APP_ENV`, or
  a marker that `readEnv` checks after parsing. Recommendation: the schema function; pure and testable, the existing shape keeps
  working, and a marker silently drops away as soon as an app wraps the schema in `.optional()` or `.transform()`.
- **OV-2** — Allow empty locally. Recommendation: no; like `AUTH_SECRET` mandatory everywhere, with a demo value in `.env.example` that
  is refused automatically outside `local`/`test`; the type then stays `Secret` without `undefined`.
- **OV-3** — Include `testPattern`. Recommendation: yes; one rule catches a test key in production before the first call.
- **OV-4** — Type brand. Recommendation: the class `Secret` with `reveal()` instead of a brand on `string`; a brand does not stop `console.log`,
  the class does. `AUTH_SECRET` stays `string`, because the auth library expects a string.
