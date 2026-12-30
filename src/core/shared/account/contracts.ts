import { z } from 'zod';
import { createContracts, type Contract } from '../contract.ts';
import { pageSchema } from '../cursor.ts';
import { MAX_EMAIL_LENGTH, MAX_ID_LENGTH, MAX_NAME_LENGTH, MAX_TIMESTAMP_LENGTH } from '../limits.ts';
import { defineListSearch, type ListSearch } from '../list-search.ts';
import type { Roles } from '../roles.ts';
import { validationTexts as defaultValidationTexts, type ValidationTexts } from './validation-texts.ts';

// The contracts of the account module (ADR 0124): the /me routes and account management (spec accountbeheer). Only
// GET /me, the list and the invitation depend on the role registry of the app; the other contracts are constants.
export const STATUSES = ['active', 'invited', 'blocked', 'deactivated'] as const;
export const ACCOUNT_SORTS = ['newest', 'oldest', 'name-asc', 'name-desc'] as const;

const names = ['me:read', 'me:update', 'app.use', 'accounts:read', 'accounts:invite', 'accounts:manage'] as const;
// As with the contracts of an app, a contract is typed with the whole set, not with its own permission.
type AccountPermission = (typeof names)[number];
const { defineContract } = createContracts({ names });

const accountIdInput = z.object({ id: z.string().min(1).max(MAX_ID_LENGTH) }).strict();

export const reinviteContract = defineContract({
  method: 'POST',
  path: '/accounts/:id/reinvite',
  input: accountIdInput,
  output: z.null(),
  permission: 'accounts:invite',
  // Sends mail (spec rate-limit).
  rateLimit: 'expensive',
});

// Revoke an invitation (spec accountbeheer-uitbreiding, accounts/AC-15): only an account with status invited.
export const revokeInvitationContract = defineContract({
  method: 'DELETE',
  path: '/accounts/:id/invitation',
  input: accountIdInput,
  output: z.null(),
  permission: 'accounts:invite',
  // Same category as re-inviting: the same management action on an invitation.
  rateLimit: 'expensive',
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
  rateLimit: 'expensive',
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
// No rateLimit: the default category 'write' (no mail, no expensive computation), like blocking and deactivating.
export const deleteAccountContract = defineContract({
  method: 'DELETE',
  path: '/accounts/:id',
  input: accountIdInput,
  output: z.null(),
  permission: 'accounts:manage',
});

// Spec eigen-account: change the own name. The account comes from the session, never from the input. A function,
// because the messages are of the set the contracts are made with (spec ui-language).
const nameField = (texts: ValidationTexts) =>
  z.string().trim().min(1, texts.name).max(MAX_NAME_LENGTH, texts.maxLength(MAX_NAME_LENGTH));

function createRename(texts: ValidationTexts) {
  const renameInput = z.object({ name: nameField(texts) }).strict();
  const renameContract = defineContract({
    method: 'PATCH',
    path: '/me',
    input: renameInput,
    output: z.null(),
    permission: 'me:update',
  });
  return { renameInput, renameContract };
}

// With the messages of the default set.
export const { renameInput, renameContract } = createRename(defaultValidationTexts);

// Spec eigen-account: own sessions. Never tokens or IP to the browser; `id` is the session ID, not a token.
export const sessionItem = z
  .object({
    id: z.string(),
    device: z.string().nullable(),
    // ISO 8601 with time zone; display via format.dateTime.
    createdAt: z.string(),
    lastActiveAt: z.string(),
    current: z.boolean(),
  })
  .strict();

export const sessionsListContract = defineContract({
  method: 'GET',
  path: '/me/sessions',
  input: z.object({}).strict(),
  output: z.object({ items: z.array(sessionItem) }).strict(),
  permission: 'me:read',
});

// Ending the own current session is not possible here (VALIDATION): that is what "Uitloggen" is for.
export const revokeSessionContract = defineContract({
  method: 'DELETE',
  path: '/me/sessions/:id',
  input: z.object({ id: z.string().min(1).max(MAX_ID_LENGTH) }).strict(),
  output: z.null(),
  permission: 'me:update',
});

export const revokeOtherSessionsContract = defineContract({
  method: 'POST',
  path: '/me/sessions/revoke-others',
  input: z.object({}).strict(),
  output: z.null(),
  permission: 'me:update',
});

// Spec eigen-account: confirm step 1 (old address) or 2 (new address) of an email change with the token from the mail.
export const confirmEmailContract = defineContract({
  method: 'POST',
  path: '/me/email/confirm',
  input: z.object({ token: z.string().min(1).max(2000) }).strict(),
  output: z.object({ step: z.enum(['old', 'new']) }).strict(),
  permission: 'me:update',
  // Can send mail (step 1 sends mail 2).
  rateLimit: 'expensive',
});

// Spec privacy, parts B and D: everything the app stores about the own user. `core` has the shape of app.kit_export_me();
// `app` the output of every registered exporter under its name (createApp({ privacy })). Times ISO 8601 with time zone.
export const exportCore = z
  .object({
    account: z
      .object({
        id: z.string(),
        name: z.string(),
        email: z.string(),
        createdAt: z.string(),
        lastLoginAt: z.string().nullable(),
        role: z.string().nullable(),
      })
      .strict(),
    sessions: z.array(z.object({ createdAt: z.string(), userAgent: z.string().nullable() }).strict()),
    mails: z.array(z.object({ kind: z.string(), status: z.string(), createdAt: z.string() }).strict()),
    audit: z.array(
      z
        .object({
          at: z.string(),
          action: z.string(),
          targetType: z.string().nullable(),
          targetId: z.string().nullable(),
          actor: z.enum(['self', 'other', 'system']),
          details: z.record(z.string(), z.unknown()),
        })
        .strict(),
    ),
  })
  .strict();

export const exportOutput = z
  .object({
    format: z.literal(2),
    createdAt: z.string(),
    core: exportCore,
    app: z.record(z.string(), z.unknown()),
  })
  .strict();

export const exportContract = defineContract({
  method: 'GET',
  path: '/me/export',
  input: z.object({}).strict(),
  output: exportOutput,
  permission: 'app.use',
  // Reads all own data and runs every exporter.
  rateLimit: 'expensive',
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
    staySignedIn: z.ZodOptional<z.ZodBoolean>;
  },
  z.core.$strict
>;

type AccountItemSchema = z.ZodObject<
  {
    id: z.ZodString;
    name: z.ZodString;
    email: z.ZodString;
    role: RoleSchema;
    status: z.ZodEnum<{ [Status in (typeof STATUSES)[number]]: Status }>;
    createdAt: z.ZodString;
    lastLoginAt: z.ZodNullable<z.ZodISODateTime>;
    deactivated: z.ZodBoolean;
    blocked: z.ZodBoolean;
    invitation: z.ZodNullable<z.ZodEnum<{ queued: 'queued'; sent: 'sent'; failed: 'failed' }>>;
  },
  z.core.$strict
>;

type InviteInput = z.ZodObject<{ name: z.ZodString; email: z.ZodEmail; role: RoleSchema }, z.core.$strict>;

type AccountsSearch = ListSearch<{
  readonly sorts: typeof ACCOUNT_SORTS;
  readonly filters: { readonly role: Roles['names']; readonly status: typeof STATUSES };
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
    typeof renameContract,
    typeof sessionsListContract,
    typeof revokeSessionContract,
    typeof revokeOtherSessionsContract,
    typeof confirmEmailContract,
    typeof exportContract,
  ];
  // The role-dependent contracts and schemas by name; the same objects as in `all`.
  readonly meContract: MeContract;
  readonly meOutput: MeOutput;
  readonly accountsListContract: AccountsListContract;
  readonly accountItem: AccountItemSchema;
  readonly accountsSearch: AccountsSearch;
  readonly inviteContract: InviteContract;
  readonly inviteInput: InviteInput;
  readonly renameContract: typeof renameContract;
  readonly renameInput: typeof renameInput;
  // The set the messages of these contracts come from; the account screens make their form schemas from it.
  readonly validationTexts: ValidationTexts;
  readonly roles: Roles;
}

// GET /api/me (spec accountbeheer): who am I, with the role from the database (`role`). `twoFactor`: TOTP set up (spec
// accountbeheer-uitbreiding, AC-27). English field names without an alias for the old ones (spec eigen-account, AC-15).
function createMe(roles: Roles): Pick<AccountContracts, 'meContract' | 'meOutput'> {
  const meOutput = z
    .object({
      id: z.string(),
      name: z.string(),
      email: z.string(),
      role: z.enum(roles.names),
      twoFactor: z.boolean(),
      // The mark of the session (spec stay-signed-in). Optional: an old server during a deploy leaves it out.
      staySignedIn: z.boolean().optional(),
    })
    .strict();
  const meContract = defineContract({
    method: 'GET',
    path: '/me',
    input: z.object({}).strict(),
    output: meOutput,
    permission: 'me:read',
  });
  return { meContract, meOutput };
}

// Search, filter and sort (spec lijstpagina): one schema for the API (strict) and the web route (validateSearch).
// cursorKeys: the key after the sort is (createdAt, id) or (lower(name), id); lower() can lengthen a character
// (İ → i + U+0307).
function createList(roles: Roles): Pick<AccountContracts, 'accountsListContract' | 'accountItem' | 'accountsSearch'> {
  const timeKey = [MAX_TIMESTAMP_LENGTH, MAX_ID_LENGTH] as const;
  const nameKey = [2 * MAX_NAME_LENGTH, MAX_ID_LENGTH] as const;
  const accountsSearch = defineListSearch({
    sorts: ACCOUNT_SORTS,
    filters: { role: roles.names, status: STATUSES },
    cursorKeys: { newest: timeKey, oldest: timeKey, 'name-asc': nameKey, 'name-desc': nameKey },
  });
  const accountItem = z
    .object({
      id: z.string(),
      name: z.string(),
      email: z.string(),
      role: z.enum(roles.names),
      status: z.enum(STATUSES),
      // ISO 8601 with time zone; display via format.dateTime.
      createdAt: z.string(),
      lastLoginAt: z.iso.datetime({ offset: true }).nullable(),
      deactivated: z.boolean(),
      blocked: z.boolean(),
      // Status of the newest invitation mail (spec mail-outbox, part C); null for an account that was not invited.
      invitation: z.enum(['queued', 'sent', 'failed']).nullable(),
    })
    .strict();
  const accountsListContract = defineContract({
    method: 'GET',
    path: '/accounts',
    input: accountsSearch.api,
    output: pageSchema(accountItem),
    permission: 'accounts:read',
  });
  return { accountsListContract, accountItem, accountsSearch };
}

function createInvite(roles: Roles, texts: ValidationTexts): Pick<AccountContracts, 'inviteContract' | 'inviteInput'> {
  const inviteInput = z
    .object({
      name: nameField(texts),
      email: z.email(texts.email).max(MAX_EMAIL_LENGTH, texts.maxLength(MAX_EMAIL_LENGTH)),
      role: z.enum(roles.names),
    })
    .strict();
  const inviteContract = defineContract({
    method: 'POST',
    path: '/accounts/invite',
    input: inviteInput,
    output: z.object({ id: z.string() }).strict(),
    permission: 'accounts:invite',
    // Sends mail (spec rate-limit).
    rateLimit: 'expensive',
  });
  return { inviteContract, inviteInput };
}

export function createAccountContracts(
  roles: Roles,
  validationTexts: ValidationTexts = defaultValidationTexts,
): AccountContracts {
  const me = createMe(roles);
  const list = createList(roles);
  const invite = createInvite(roles, validationTexts);
  const rename = createRename(validationTexts);
  return {
    ...me,
    ...list,
    ...invite,
    ...rename,
    validationTexts,
    roles,
    all: [
      me.meContract,
      list.accountsListContract,
      invite.inviteContract,
      reinviteContract,
      revokeInvitationContract,
      resetLinkContract,
      blockContract,
      unblockContract,
      deactivateContract,
      activateContract,
      deleteAccountContract,
      rename.renameContract,
      sessionsListContract,
      revokeSessionContract,
      revokeOtherSessionsContract,
      confirmEmailContract,
      exportContract,
    ],
  };
}
