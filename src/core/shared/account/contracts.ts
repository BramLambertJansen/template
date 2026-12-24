import { z } from 'zod';
import { createContracts, type Contract } from '../contract.ts';
import type { pageSchema } from '../cursor.ts';
import { MAX_ID_LENGTH } from '../limits.ts';
import type { ListSearch } from '../list-search.ts';
import type { Roles } from '../roles.ts';

// The contracts of the account module (ADR 0124): GET /me and account management (spec accountbeheer). Only GET /me, the
// list and the invitation depend on the role registry of the app; the other contracts are constants.
export const STATUSSEN = ['actief', 'uitgenodigd', 'geblokkeerd', 'gedeactiveerd'] as const;
export const ACCOUNT_SORTS = ['newest', 'oldest', 'name-asc', 'name-desc'] as const;

const names = ['me:read', 'accounts:read', 'accounts:invite', 'accounts:manage'] as const;
// As with the contracts of an app, a contract is typed with the whole set, not with its own permission.
type AccountPermission = (typeof names)[number];
const { defineContract } = createContracts({ names });

const accountIdInput = z.object({ id: z.string().min(1).max(MAX_ID_LENGTH) }).strict();

export const reinviteContract = defineContract({
  method: 'POST',
  path: '/accounts/:id/reinvite',
  input: z.object({ id: z.string().min(1).max(MAX_ID_LENGTH) }).strict(),
  output: z.null(),
  permission: 'accounts:invite',
  // Sends mail (spec rate-limit).
  rateLimit: 'duur',
});

// Revoke an invitation (spec accountbeheer-uitbreiding, accounts/AC-15): only an account with status invited.
export const revokeInvitationContract = defineContract({
  method: 'DELETE',
  path: '/accounts/:id/invitation',
  input: accountIdInput,
  output: z.null(),
  permission: 'accounts:invite',
  // Same category as re-inviting: the same management action on an invitation.
  rateLimit: 'duur',
});

// Send a reset link (spec accountbeheer-uitbreiding, accounts/AC-16): only an active account; the mail goes via the
// mail outbox (spec mail-outbox, part D).
export const resetLinkContract = defineContract({
  method: 'POST',
  path: '/accounts/:id/reset-link',
  input: accountIdInput,
  output: z.null(),
  permission: 'accounts:manage',
  // Sends mail (spec rate-limit).
  rateLimit: 'duur',
});

// Block and unblock (spec accountbeheer-uitbreiding, ADR 0043); idempotent.
export const blockContract = defineContract({
  method: 'POST',
  path: '/accounts/:id/block',
  input: accountIdInput,
  output: z.null(),
  permission: 'accounts:manage',
});

export const unblockContract = defineContract({
  method: 'POST',
  path: '/accounts/:id/unblock',
  input: accountIdInput,
  output: z.null(),
  permission: 'accounts:manage',
});

export const deactivateContract = defineContract({
  method: 'POST',
  path: '/accounts/:id/deactivate',
  input: accountIdInput,
  output: z.null(),
  permission: 'accounts:manage',
});

export const activateContract = defineContract({
  method: 'POST',
  path: '/accounts/:id/activate',
  input: accountIdInput,
  output: z.null(),
  permission: 'accounts:manage',
});

// Delete an account (spec privacy, part C): app.delete_account and then every eraser, in the tx of an admin with MFA.
// No rateLimit: the default category 'schrijven' (no mail, no expensive computation), like blocking and deactivating.
export const deleteAccountContract = defineContract({
  method: 'DELETE',
  path: '/accounts/:id',
  input: accountIdInput,
  output: z.null(),
  permission: 'accounts:manage',
});

// `Roles.names` is text, so the types below do not depend on the registry; only the accepted values do.
type RoleSchema = z.ZodEnum<Readonly<Record<string, string>>>;
type EmptyInput = z.ZodObject<Record<string, never>, z.core.$strict>;

type MeOutput = z.ZodObject<
  {
    id: z.ZodString;
    name: z.ZodString;
    email: z.ZodString;
    role: RoleSchema;
    twoFactor: z.ZodBoolean;
  },
  z.core.$strict
>;

type AccountItemSchema = z.ZodObject<
  {
    id: z.ZodString;
    naam: z.ZodString;
    email: z.ZodString;
    rol: RoleSchema;
    status: z.ZodEnum<{ [Status in (typeof STATUSSEN)[number]]: Status }>;
    aangemaakt: z.ZodString;
    laatstIngelogd: z.ZodNullable<z.ZodISODateTime>;
    gedeactiveerd: z.ZodBoolean;
    geblokkeerd: z.ZodBoolean;
    uitnodiging: z.ZodNullable<z.ZodEnum<{ wachtrij: 'wachtrij'; verstuurd: 'verstuurd'; mislukt: 'mislukt' }>>;
  },
  z.core.$strict
>;

type InviteInput = z.ZodObject<{ naam: z.ZodString; email: z.ZodEmail; rol: RoleSchema }, z.core.$strict>;

type AccountsSearch = ListSearch<{
  readonly sorts: typeof ACCOUNT_SORTS;
  readonly filters: { readonly rol: Roles['names']; readonly status: typeof STATUSSEN };
  readonly cursorKeys: Readonly<Record<(typeof ACCOUNT_SORTS)[number], readonly [number, number]>>;
}>;

type MeContract = Contract<'GET', '/me', EmptyInput, MeOutput, AccountPermission>;
type AccountsListContract = Contract<
  'GET',
  '/accounts',
  AccountsSearch['api'],
  ReturnType<typeof pageSchema<AccountItemSchema>>,
  AccountPermission
>;
type InviteContract = Contract<
  'POST',
  '/accounts/invite',
  InviteInput,
  z.ZodObject<{ id: z.ZodString }, z.core.$strict>,
  AccountPermission
>;

export type Me = z.output<MeOutput>;
export type AccountItem = z.output<AccountItemSchema>;

export interface AccountContracts {
  readonly all: readonly [
    MeContract,
    AccountsListContract,
    InviteContract,
    typeof reinviteContract,
    typeof revokeInvitationContract,
    typeof resetLinkContract,
    typeof blockContract,
    typeof unblockContract,
    typeof deactivateContract,
    typeof activateContract,
    typeof deleteAccountContract,
  ];
  // The role-dependent contracts and schemas by name; the same objects as in `all`.
  readonly meContract: MeContract;
  readonly meOutput: MeOutput;
  readonly accountsListContract: AccountsListContract;
  readonly accountItem: AccountItemSchema;
  readonly accountsSearch: AccountsSearch;
  readonly inviteContract: InviteContract;
  readonly inviteInput: InviteInput;
  readonly roles: Roles;
}

export function createAccountContracts(roles: Roles): AccountContracts {
  throw new Error('not implemented', { cause: roles });
}
