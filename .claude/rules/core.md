---
paths:
  - "src/core/**"
---

# Rules for `src/core`

Verbatim from `docs/framework.md`; on a difference the rulebook wins.

- **R-LAYER-01** Zones: `src/core/{api,web,shared}` is template (in an app only through a template merge), including the account module in `account/` of each; app code in `src/{api,web,shared}` (0040, 0124)
- **R-ARCH-07** `check-core` makes a change of `src/core/` in an app fail except a trusted template merge; mandatory in the app ruleset. Known gap: a merge with an older template commit can revert or erase core (0040)
- **R-REPO-03** The path table `paden` (`.claude/gates.json`, in an app extended with the optional app file gates.app.json next to it, which only adds or tightens) has two separate axes, each with its own term: a **gate path** has write `gate` or higher, the role gate reports or refuses the write per role (R-ROLE-01, R-ROLE-02, R-WORK-10); on an **owner path** the owner merges, `pnpm pr:merge` refuses (R-REPO-01); so `src/shared/permissions.ts` is no gate path but in the template it is an owner path; "protected path" is no longer a term; per path: `feiten.mjs pad <pad>` (write, decision, merge); do not edit generated files or `.env*` (0046, 0093)
- **R-LAYER-02** App imports core, core never app; core gets app input as an argument from the composition root (`src/api/app.ts`, `src/api/kit.ts`, `src/api/server.ts`, `src/shared/account.ts`, `src/web/lib/api.ts`, `src/web/lib/account.ts`); the app zone holds configuration and registrations, no coupling between core parts (`runServer` in `src/core/api/server.ts` does that); no global registration or singleton (0040, 0124)
- **R-ARCH-02** Every extension point has a core test showing that an app uses it without a core change (place and use: ADR 0040 point 10); core/app table through `src/shared/{permissions,roles,errors,limits,ids,audit}.ts`; a duplicate key is an error except for a text; the account module through `src/shared/account.ts` and `src/web/lib/account.ts` (0040, 0092, 0124)
- **R-ARCH-01** App extends by registering, never by changing core; if something does not fit: propose an extension point in the template; fix a core error in the template (0040)
- **R-ARCH-03** New role: register in `src/shared/roles.ts` (`defineRoles`, flag `beheer`; `user` and `admin` are fixed), migration with `app.register_role`, seed account in `src/api/dev/seed-accounts.ts`, name in `roleLabels`; remove through `app.unregister_role`; kit permissions for it through the grants of `definePermissions`, never for `user` or `admin`, and one that only `beheer` roles have only for a role with `beheer`; core names no role names but the two fixed ones (0092, 0124)

How (not a norm):

- Core updates in an app through the merge of a `template-v` tag (R-LAYER-01); `check-core` is a job in `guard.yml` (`scripts/kit/check-core.mjs`) and is off in the template itself. In the template `src/core/**` is a gate path and an owner path: the owner merges (R-REPO-03).
- `src/shared` is app code, so core does not import from it (R-LAYER-02). Extension points: permissions, error codes, limits, env, component variants.
- `roleLabels` is in `src/web/copy/ui.ts`; TypeScript enforces the seed account and the name, the dev role switcher then shows the role by itself.

## Built: where everything is

`src/core/api/{env.ts,db,http,auth,mail}`, and in `src/core/shared`: `errors.ts` (`defineErrorCodes`), `can.ts` (`definePermissions`,
MFA requirement for every admin role), `limits.ts`, `assert.ts`, `unsafe-cast.ts`, `ids.ts` (`brandedId`), `money.ts` (`Cents`), `cursor.ts`; the API client (with `uploadFile`);
the dependency-cruiser rule core → app; `check-core`. File storage (spec bestandsopslag): the port in `src/core/api/storage/`
(`defineFileStorage`, `createFileService`, the local adapter, `fileStorageContract` in `testing.ts`), limits `FileLimits` in `limits.ts`.
Background jobs: the runner `src/core/api/jobs` and the mail outbox (job `core.mail`, `sendCoreMail`; R-JOB-05). A job
uses of Drizzle only the query builder with the tx from `withJob`, like a route with `withUser`.
Privacy: the mechanism `src/core/api/privacy` (`defineExporter`, `createApp({ privacy })`,
`ctx.privacy.exportForActor()`). Deletion: `ctx.privacy.deleteAccount(id)` and the erasers (`defineEraser`,
`src/core/api/privacy/index.ts`; R-PRIV-02).

## Decided, not yet built

ST-22 beheeroverzichten (spec `beheeroverzichten`, approved); the requirements are at that roadmap item (R-DOC-10).
Build a core part only in the section of the roadmap where it belongs.
