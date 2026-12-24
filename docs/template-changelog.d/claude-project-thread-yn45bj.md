---
kind: changed
---

- The shared registers have a kit part and an app part (spec kit-and-app-parts, ticket 51): `design-system:read` is in `src/core/shared/permissions.ts`, the texts of `/design-system` in `src/core/web/copy/design-system.ts`, the kit id columns in `scripts/db/kit-ids.json`. Behaviour, texts and permissions stay the same.

### When updating

- In `src/shared/permissions.ts` put your own rows in `const ownPermissions = { … } as const`, add `const kitGrants = {} as const` and call `definePermissions(roles, ownPermissions, kitGrants)`; remove the row `design-system:read` and give an own role a kit permission through `kitGrants`.
- In `src/shared/permissions.test.ts` keep your rows in `own`, add `ownRoles` and `mfaRoles` and join with `joinExpected(kitExpected, own, ownRoles)` from `#core/shared/permissions.test-helper.ts`.
- In `src/web/copy/ui.ts` replace the groups `designSystem` and `schillen` with `...overrideTexts(designSystemTexts, {})` as the first entry of `copy` (own texts go in the second argument); in `src/web/copy/errors.ts` spread `...overrideTexts(coreErrorTexts, {})`. An old group that stays below the spread wins without an error, so new kit texts never arrive.
- In `src/shared/limits.test.ts` add the test on `invalidAppLimits(kitLimits, appLimits)` from the starter: an own limit with the name of a kit limit then fails.
- Remove the six `app.*` rows from `db/ids.json`; `pnpm db:generate` refuses a column that is in both files.
