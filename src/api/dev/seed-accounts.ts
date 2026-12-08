import type { SeedAccounts } from '#core/api/dev/seed-accounts.ts';
import type { Role } from '#shared/roles.ts';

// The fixed local accounts of the app (spec accountbeheer, spec rollenregister): one per role of the registry.
// SeedAccounts<Role>: a new role in src/shared/roles.ts without a seed account is a type error, so the dev role
// switcher can show every role. Password and TOTP key are in core (src/core/api/dev/seed-accounts.ts); only for
// APP_ENV=local.
export const SEED_ACCOUNTS = {
  user: { email: 'gebruiker@template.test', name: 'Lokale Gebruiker' },
  admin: { email: 'admin@template.test', name: 'Lokale Beheerder' },
} as const satisfies SeedAccounts<Role>;
