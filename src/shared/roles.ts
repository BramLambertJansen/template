import { defineRoles, type RoleOf } from '#core/shared/roles.ts';

// The role registry of the app (spec rollenregister, ADR 0040). Core supplies `user` and `admin` (beheer); a role of
// the app is added here, for example `defineRoles({ planner: { beheer: false } })`. `beheer` demands an MFA session for
// every permission of the role and counts for the last-admin rule. The database keeps the same registry in app.roles
// (test/auth/roles-register.int.test.ts); all steps: docs/golden-path.md, "Adding or removing a role".
export const roles = defineRoles({});

// The names as a type, for `Record<Role, …>` (seed-accounts, roleLabels); from text to Role: `roles.parse`.
export type Role = RoleOf<typeof roles>;
