import { z } from 'zod';
import { pageSchema } from '#core/shared/cursor.ts';
import { MAX_ID_LENGTH, MAX_TIMESTAMP_LENGTH } from '#core/shared/limits.ts';
import { defineListSearch } from '#core/shared/list-search.ts';
import { MAX_EMAIL_LENGTH, MAX_NAME_LENGTH } from '../limits.ts';
import { roles } from '../roles.ts';
import { defineContract } from './kit.ts';

// Account management (spec accountbeheer): list with cursor, invite and re-invite; only an admin with MFA.
// The roles come from the registry of the app (src/shared/roles.ts); a new role appears here by itself.
export const ROLLEN = roles.names;

export const STATUSSEN = ['actief', 'uitgenodigd', 'geblokkeerd', 'gedeactiveerd'] as const;
export const ACCOUNT_SORTS = ['newest', 'oldest', 'name-asc', 'name-desc'] as const;

// Search, filter and sort (spec lijstpagina): one schema for the API (strict) and the web route (validateSearch).
// cursorKeys: the key after the sort is (aangemaakt, id) or (lower(naam), id); lower() can lengthen a character
// (İ → i + U+0307).
const timeKey = [MAX_TIMESTAMP_LENGTH, MAX_ID_LENGTH] as const;
const nameKey = [2 * MAX_NAME_LENGTH, MAX_ID_LENGTH] as const;
export const accountsSearch = defineListSearch({
  sorts: ACCOUNT_SORTS,
  filters: { rol: ROLLEN, status: STATUSSEN },
  cursorKeys: { newest: timeKey, oldest: timeKey, 'name-asc': nameKey, 'name-desc': nameKey },
});

export const accountItem = z
  .object({
    id: z.string(),
    naam: z.string(),
    email: z.string(),
    rol: z.enum(ROLLEN),
    status: z.enum(STATUSSEN),
    // ISO 8601 with time zone; display via format.dateTime.
    aangemaakt: z.string(),
    laatstIngelogd: z.iso.datetime({ offset: true }).nullable(),
    gedeactiveerd: z.boolean(),
    geblokkeerd: z.boolean(),
    // Status of the newest invitation mail (spec mail-outbox, part C); null for an account that was not invited.
    uitnodiging: z.enum(['wachtrij', 'verstuurd', 'mislukt']).nullable(),
  })
  .strict();

export const accountsListContract = defineContract({
  method: 'GET',
  path: '/accounts',
  input: accountsSearch.api,
  output: pageSchema(accountItem),
  permission: 'accounts:read',
});

export const inviteInput = z
  .object({
    naam: z
      .string()
      .trim()
      .min(1, 'Vul een naam in.')
      .max(MAX_NAME_LENGTH, `Hooguit ${String(MAX_NAME_LENGTH)} tekens.`),
    email: z.email('Vul een geldig e-mailadres in.').max(MAX_EMAIL_LENGTH),
    rol: z.enum(ROLLEN),
  })
  .strict();

export const inviteContract = defineContract({
  method: 'POST',
  path: '/accounts/invite',
  input: inviteInput,
  output: z.object({ id: z.string() }).strict(),
  permission: 'accounts:invite',
  // Sends mail (spec rate-limit).
  rateLimit: 'duur',
});

export const reinviteContract = defineContract({
  method: 'POST',
  path: '/accounts/:id/reinvite',
  input: z.object({ id: z.string().min(1).max(MAX_ID_LENGTH) }).strict(),
  output: z.null(),
  permission: 'accounts:invite',
  // Sends mail (spec rate-limit).
  rateLimit: 'duur',
});

const accountIdInput = z.object({ id: z.string().min(1).max(MAX_ID_LENGTH) }).strict();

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

// Delete an account (spec privacy, part C): app.delete_account and then every eraser, in the tx of an admin with MFA.
// No rateLimit: the default category 'schrijven' (no mail, no expensive computation), like blocking and deactivating.
export const deleteAccountContract = defineContract({
  method: 'DELETE',
  path: '/accounts/:id',
  input: accountIdInput,
  output: z.null(),
  permission: 'accounts:manage',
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
