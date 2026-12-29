---
status: approved # #519
namespace: geheimen-in-env
---

# Integration secrets in env via `secret()`

Never omit a heading; "n/a — reason" is allowed. If an answer is missing, the agent asks for it.

## Goal

Core provides `secret()`, the only schema for an integration secret in the app env, with one rule set that also checks `AUTH_SECRET`
(ADR 0077 points 2 and 5; the work step "`secret()`" of ST-15).

`env()` also checks the optional `BETTER_AUTH_SECRETS` (the versioned secrets for [rotating `AUTH_SECRET`](../../operations/auth-key-rotation.md)):
a wrong shape or a weak new secret stops the startup with one clear message, instead of only a warning in the log.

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
class Secret { #value; reveal(): string } // toString, toJSON en util.inspect geven '[secret]'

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
`Invalid environment (app-env)` with `- APP_ENV: …`) and calls the function with an `EnvContext`: a class with a `#` field, only
`export type { EnvContext }`. Only `readEnv` creates it, so an app cannot pass a fixed environment without `unsafeCast`. The getter
`ctx.appEnv` returns the environment, because the outbound client needs `appEnv`. A schema without a function (`readEnv(z.object(…))`)
parses as now, without reading `APP_ENV`.

**No value in the error.** `readEnv` throws a plain `Error` without `cause` and never parses with `reportInput`; `secretIssues` and the
`superRefine` put no `input` in an issue. `Secret` keeps the value in the ES private field `#value`.

**Rules**, in this order, each violated rule its own message (all at once, like `env()`):

| Rule | Applies in | Message |
|---|---|---|
| present and not empty (`z.string({ error: 'mandatory' }).min(1, { error: 'mandatory', abort: true })`) | everywhere | only `mandatory` |
| at least `minBytes` bytes (`Buffer.byteLength`) | `staging`, `production` | `shorter than <n> bytes` |
| contains no part from `DEMO_SECRET_PARTS` (case-insensitive) | `staging`, `production` | `contains a demo value` |
| does not match `livePattern` | everything except `production` | `live key outside production` |
| does not match `testPattern` | `production` | `test key in production` |

The live rule also applies in `local` and `test`: ADR 0077 point 5 says "buiten `production`", and a live key on a laptop is exactly
the risk. The messages contain only the key name (via the path) and the rule; never the value, a part of it or the pattern.

**Configuration error** (plain `Error` when building the schema, so at startup): `minBytes` not an integer or lower than
`MIN_SECRET_BYTES`; a pattern with flag `g` or `y` (`lastIndex` then makes `test` alternate). Message: `secret(): minBytes lower than 32`
or `secret(): pattern with flag g or y`.

**One rule set.** A pure function `secretIssues(value, appEnv, rules): string[]` returns the messages from the table except `mandatory`.
`secret()` calls it in a `superRefine`; `checkSecrets` calls it for `AUTH_SECRET` with `{ minBytes: MIN_SECRET_BYTES }`,
without patterns. `AUTH_SECRET` thus stays the same: `z.string().min(1)` everywhere, type `string`, the same two messages outside `local`
and `test`.

**Rotation secrets: `BETTER_AUTH_SECRETS`.** Optional in every environment; empty counts as not set, as in the library. The value is
split on commas; each entry is trimmed and split on its first colon into version and secret, and the secret is trimmed. Better Auth
keeps reading the variable itself: `Env` and `AuthConfig` get no field. Messages, all at once, `<n>` = position from 1:

| Rule | Applies in | Message |
|---|---|---|
| the entry has a colon (if not, no other rule for this entry) | everywhere | `entry <n>: not in the form <version>:<secret>` |
| the version `v` has only digits and `String(Number(v)) === v` | everywhere | `entry <n>: version is not a whole number without leading zeros` |
| the secret is not empty | everywhere | `entry <n>: secret is empty` |
| no earlier entry has the same valid version | everywhere | `entry <n>: version already used by an earlier entry` |
| entry 1, if it has a secret: `secretIssues` with `{ minBytes: MIN_SECRET_BYTES }` | `staging`, `production` | `entry 1: shorter than 32 bytes`, `entry 1: contains a demo value` |

- `<version>:<secret>` in the first message is literal text. No message holds the value, a part of it or the version text: in a wrong
  shape that text can be the secret.
- The first four rules sit on the field in `baseSchema`, so they also report when another variable is missing; the last one needs
  `APP_ENV` and sits in `checkSecrets`.
- Only entry 1 signs and encrypts; the others only decrypt. Refusing a weak later entry would force the administrator to drop it, and
  that locks out everyone whose TOTP secret still needs it.
- The version rule is stricter than the library, which keeps only the leading digits: `1x` and `01` are 1, `1e3` is 1, `2026-12-25` is 2026.
  It refuses exactly the spellings the library reads as another number, so writing that number keeps every stored row readable. There is no
  other upper limit: a long version that works today has no other spelling.

## Integration

n/a — no external service; the spec provides the schema for an integration secret, no call to a partner.

## Copy the shape of

- `src/core/api/env.ts` — `superRefine` with `ctx.addIssue({ code: 'custom', … })`, `describe()` for the message.
- `src/core/api/env-schema.test.ts` (style; the new tests are in `src/core/api/env-credentials.test.ts`) — `vi.stubEnv` and `test.each` per rule with fixtures built by repetition (`'ab12'.repeat(n)`).
- `src/core/api/env-mail.test.ts` — for `BETTER_AUTH_SECRETS`: a full valid environment with overrides through `parseEnv`, and the refusal compared line by line.

## Reuse and UX

n/a — no screen; the startup message follows the existing format of `readEnv`.

## Acceptance criteria

Fixtures via `vi.stubEnv` and `readEnv((ctx) => z.object({ PARTNER_API_KEY: secret(ctx, opties) }))`; `geldig` is `'ab12'.repeat(10)`.

- **geheimen-in-env/AC-1** — Given `PARTNER_API_KEY` is missing or empty, then `readEnv` fails in each of the four environments with exactly one
  message, `PARTNER_API_KEY: mandatory`. Test: `src/core/api/env-credentials.test.ts`
- **geheimen-in-env/AC-2** — Given `'ab12'.repeat(7)` (28 bytes), then `readEnv` fails in `staging` and `production` with
  `PARTNER_API_KEY: shorter than 32 bytes` and succeeds in `local` and `test`. With `minBytes: 64`, `geldig` (40 bytes) fails in `staging` with
  `shorter than 64 bytes`. Test: `src/core/api/env-credentials.test.ts`
- **geheimen-in-env/AC-3** — Given `geldig + '-Demo'`, then `readEnv` fails in `staging` and `production` with `contains a demo value`
  and succeeds in `local` and `test`. Test: `src/core/api/env-credentials.test.ts`
- **geheimen-in-env/AC-4** — Given `livePattern: /^partner_live_/` and `'partner_live_' + geldig`, then `readEnv` fails in `local`, `test`
  and `staging` with `live key outside production` and succeeds in `production`.
  Test: `src/core/api/env-credentials.test.ts`
- **geheimen-in-env/AC-5** — Given `testPattern: /^partner_test_/` and `'partner_test_' + geldig`, then `readEnv` fails in `production`
  with `test key in production` and succeeds in the other three. Test: `src/core/api/env-credentials.test.ts`
- **geheimen-in-env/AC-6** — Given one value that is at the same time too short, contains `demo` and matches `livePattern`, in `staging`, then
  the message names the three rules, the message contains no substring of four or more characters from the value and `error.cause` is `undefined`.
  Test: `src/core/api/env-credentials.test.ts`
- **geheimen-in-env/AC-7** — Given a valid value `k`, then `k.reveal()` returns it; `String(k)`, `` `${k}` ``,
  `JSON.stringify({ k })` and `util.inspect(k)` contain only `[secret]`; `{ ...k }` equals `{}`; `structuredClone(k)` does not contain the
  value. Test: `src/core/api/env-credentials.test.ts`
- **geheimen-in-env/AC-8** — Given `minBytes: 16`, `minBytes: 32.5` or a pattern `/x/g`, then `readEnv` fails with the
  configuration error, also in `local`. Test: `src/core/api/env-credentials.test.ts`
- **geheimen-in-env/AC-9** — Given a missing or unknown `APP_ENV` and a schema function, then `readEnv` fails with `APP_ENV` in the
  message and the function is not called. Test: `src/core/api/env-credentials.test.ts`
- **geheimen-in-env/AC-10** — The existing tests in `src/core/api/env-schema.test.ts` and `src/core/api/env.test.ts` stay green unchanged,
  including the `readEnv` tests with a plain schema and the `AUTH_SECRET` messages.
  Test: `src/core/api/env-credentials.test.ts`

For `BETTER_AUTH_SECRETS`: `parseEnv` with an otherwise valid environment. `S1`, `S2` are different valid secrets of 40 bytes, `weak` is 28
bytes. "Refuses with" means: exactly these lines, each after `- BETTER_AUTH_SECRETS: `; "everywhere" means each of the four environments.

- **geheimen-in-env/AC-11** — Given the variable is not set, empty, `1:S1`, `2:S2,1:S1` or the same with spaces around the entries and
  after the colon, then `parseEnv` succeeds everywhere and returns the same `Env` as without the variable, without a new field. So does an
  entry 1 with the value of `AUTH_SECRET`, and one whose secret is a short part, a colon and a long part (only the first colon splits).
  Test: `src/core/api/env-rotation.test.ts`
- **geheimen-in-env/AC-12** — Given `S1`, only spaces, `1:S1,` or `1:S1,S2`, then `parseEnv` refuses everywhere with
  `entry <n>: not in the form <version>:<secret>` for the entry without a colon (1, 1, 2, 2). Given `2:S2,1:`, with or without a space after it, it
  refuses with `entry 2: secret is empty`. Test: `src/core/api/env-rotation.test.ts`
- **geheimen-in-env/AC-13** — Given entry 1 with version `1x`, `01`, `-1`, `+1`, `1.5`, `1e3`, `1 ` (space before the colon), nothing, or
  `9007199254740993` or `1000000000000000000000`, then `parseEnv` refuses everywhere with
  `entry 1: version is not a whole number without leading zeros`; `0`, `9007199254740992` and `20261225082516000` pass. Test: `src/core/api/env-rotation.test.ts`
- **geheimen-in-env/AC-14** — Given `1:S1,2:S2,1:S2`, then `parseEnv` refuses everywhere with
  `entry 3: version already used by an earlier entry`. Test: `src/core/api/env-rotation.test.ts`
- **geheimen-in-env/AC-15** — Given `1:weak`, then `staging` and `production` refuse with `entry 1: shorter than 32 bytes`; given `1:` and
  `S1` followed by `-Demo`, with `entry 1: contains a demo value`. Spaces between the colon and `weak` do not count towards the bytes. `local` and `test` accept both.
  Test: `src/core/api/env-rotation.test.ts`
- **geheimen-in-env/AC-16** — Given `2:S2,1:weak`, or a later entry with a demo value, then `parseEnv` succeeds everywhere: the way out for
  an environment that AC-15 refuses. Test: `src/core/api/env-rotation.test.ts`
- **geheimen-in-env/AC-17** — Given `1:weak,S2,x:` in `staging` with an `AUTH_SECRET` of 28 bytes, then one error names the `AUTH_SECRET` rule and
  the four broken rules (entry 1 length, entry 2 form, entry 3 version and empty secret). Given `S1` in `local` and no
  `AUTH_DATABASE_URL`, it names both variables. Test: `src/core/api/env-rotation.test.ts`
- **geheimen-in-env/AC-18** — Given each refused value of AC-12 through AC-15, and `S1:1` (the secret in the place of the version), then the
  message contains no four consecutive characters of a secret and not the refused version text (if not empty), and `error.cause` is `undefined`; the literal
  `<version>:<secret>` and the position from AC-12 are allowed. Test: `src/core/api/env-rotation.test.ts`
- **geheimen-in-env/AC-19** — Given a valid `BETTER_AUTH_SECRETS`, then a missing or empty `AUTH_SECRET` is still refused everywhere and one of
  28 bytes in `staging` and `production`, with the same message as without the variable. Test: `src/core/api/env-rotation.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Value with spaces or a blank line at the end | no trim; counts towards the bytes | — |
| `livePattern` and `testPattern` both match | outside `production` the live message, in `production` the test message | — |
| A secret in `BETTER_AUTH_SECRETS` with a comma | the library splits there too; usually the next entry fails (AC-12). `openssl rand -base64` gives none | — |
| A secret with a colon | belongs to the secret: only the first colon splits | — |
| `BETTER_AUTH_SECRETS=` after an instance ran with a value | starts, as if removed; the runbook warns against it ("Going back") | — |
| Entry 1 holds the value of `AUTH_SECRET` | allowed: the runbook uses it to go back | — |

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
- `docs/golden-path.md`: n/a — no chapter on integrations yet; that comes with the skill `new-integration`.
- `.env.example`: not in this PR; an app integration puts a demo value in it for the fake partner, with the owner's approval.
- Not affected: `check:migrations`, `check:secdef`, policies, `test/security/resources.ts`, permission tests.

For `BETTER_AUTH_SECRETS` (ultra: secrets of sign-in; owner path, so the owner merges):

- `src/core/api/env.ts` (field in `baseSchema`, a pure function for the shape, `checkSecrets`) and
  `src/core/api/env-rotation.test.ts`. `env-schema.test.ts` and `test/auth/key-rotation.int.test.ts` stay unchanged.
- `docs/operations/auth-key-rotation.md`: the last item of "Not there yet" goes, and the two paragraphs after the steps say what `env()` checks,
  what the message looks like, that a wrong **name** still goes unnoticed (so the check stays), and the safe correction per case:
  - No instance ran with this **entry** yet: correct or drop that entry freely. Remove the whole variable only if no instance ever ran
    with it: rows of an earlier version need it.
  - Weak entry 1 that an instance ran with: never replace it under its own version. Put a new secret with a new version in front and keep
    the weak one behind it. No second factor is lost; everyone signs in again.
  - Odd version, in any entry, that an instance ran with: keep the digits before the first other character, without leading zeros. Another
    number makes the rows of that version unreadable. In doubt, use the number the stored rows carry: `$ba$<number>$`.
  - A wrong correction can be undone as long as the old secret is known, but not by putting the old value back: `env()` refuses that. The
    secret comes back through the right case above.
- `docs/operations/incidents.md`, row "`health` fails": `env()` now names this variable too, so the part about `BetterAuthError` goes; the
  link to the runbook stays.
- `docs/plans/backlog/framework-refactor-tickets/44-before-production-data.md`, row about the runbooks: only the second factor stays open.
- `docs/template-changelog.d/claude-project-thread-bwe6qk-2.md` (new): an app that already runs with the variable checks entry 1 and the version
  numbers before it updates, otherwise the API does not start; the fragment points to the safe corrections in the runbook.
- `docs/framework.md` R-SEC-05: no change. Nothing in it becomes untrue, and the rule for the administrator is in the runbook.
- `.env.example`: no change; the variable is optional and only for a rotation.

What can go wrong, and undo:

- An environment that runs today on a weak or oddly numbered entry 1 stops at the next deploy. The message names the entry; the way out
  loses no second factor (AC-16, and the version rule above), but a new entry 1 signs everyone out. The obvious correction (a new secret
  under the same version, or another number) does lock people out: the runbook says so.
- The library changes its format in an update: it still checks the variable itself after `env()`, and
  `test/auth/key-rotation.int.test.ts` pins the form the runbook uses.
- Abuse: only whoever sets the env of the host reaches this; what could leak is a secret in the startup log, and AC-18 covers that.
- Undo: a revert brings the old behaviour back; no data changes.
- Smaller way: only the strength rule, with the shape left to the library. Rejected: `env()` must split the value anyway, and the library
  stops at the first error.

## Out of scope

An optional secret (integration off, no key): comes with the registry and the switch. A lint rule that refuses `z.string()` for a
secret; secrets in the database or via the UI (ADR 0077 point 5); rotation; the other work steps of ST-15. The readable
value stays in `process.env`; that is inherent to env and `Secret` does not solve it.

For `BETTER_AUTH_SECRETS`: a typing error in the **name** of the variable (the check in the runbook stays); re-encrypting stored TOTP
secrets; `scripts/admin-create.mjs`, `scripts/account-recover.mjs` and `scripts/seed.mjs`, which do not call `env()` (the library checks the shape there).

## Test plan

- **Unit** (`src/core/api/env-secret.test.ts`, `vi.stubEnv`): AC-1 through AC-5 as `test.each` over the four environments; AC-6 through
  AC-9 as separate tests, AC-6 with a helper function that searches all substrings of four characters.
- **Regression**: AC-10 by running the existing suites unchanged (`pnpm test`); the existing `readEnv` tests keep working without
  `APP_ENV`.
- No integration test: no database or network.
- **Unit** (`src/core/api/env-rotation.test.ts`, `parseEnv`): AC-11 through AC-19, `test.each` over the four environments. The existing
  `test/auth/key-rotation.int.test.ts` runs unchanged as regression (`pnpm test:db`).

## Open questions

- **OV-1** — Shape of the environment context: schema function with `EnvContext` (chosen), a `superRefine` that reads `process.env.APP_ENV`, or
  a marker that `readEnv` checks after parsing. Recommendation: the schema function; pure and testable, the existing shape keeps
  working, and a marker silently drops away as soon as an app wraps the schema in `.optional()` or `.transform()`.
- **OV-2** — Allow empty locally. Recommendation: no; like `AUTH_SECRET` mandatory everywhere, with a demo value in `.env.example` that
  is refused automatically outside `local`/`test`; the type then stays `Secret` without `undefined`.
- **OV-3** — Include `testPattern`. Recommendation: yes; one rule catches a test key in production before the first call.
- **OV-4** — Type brand. Recommendation: the class `Secret` with `reveal()` instead of a brand on `string`; a brand does not stop `console.log`,
  the class does. `AUTH_SECRET` stays `string`, because the auth library expects a string.
- **OV-5** — `BETTER_AUTH_SECRETS`: strength for entry 1 only (chosen), or for every entry. Recommendation: entry 1 only; refusing an old
  weak entry locks out everyone whose TOTP secret still needs it.
- **OV-6** — `BETTER_AUTH_SECRETS`: refuse a version the library would silently read as another number (`1x`, `01`). Recommendation: yes; two
  spellings of one version are easy to miss, and correcting the spelling loses nothing.
