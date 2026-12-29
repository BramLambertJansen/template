// Fixed local values for the seed accounts (spec accountbeheer: "Always someone inside"). Only for APP_ENV=local:
// scripts/seed.mjs refuses elsewhere, and the dev role switcher does not exist outside local. Demo values, deliberately
// in the repo; valid nowhere else. The app supplies the accounts themselves (one per role of the registry):
// src/api/dev/seed-accounts.ts (spec rollenregister).
export const SEED_DEMO_WACHTWOORD = 'lokaal-demo-wachtwoord';

// Fixed TOTP secret (32 characters, as Better Auth creates them) of the seed account of every admin role; the otpauth
// URI is in docs/app-naslag.md in the template.
export const SEED_ADMIN_TOTP_SLEUTEL = 'lokaal-demo-totp-sleutel-0000000';

export interface SeedAccount {
  readonly email: string;
  readonly name: string;
}

// One account per role (spec accountbeheer: one account has one role). The app types its table as SeedAccounts<Role>: a
// role in the registry without a seed account is a type error, so the dev role switcher can show every role.
export type SeedAccounts<Name extends string> = Readonly<Record<Name, SeedAccount>>;
