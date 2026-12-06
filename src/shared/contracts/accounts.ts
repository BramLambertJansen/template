import { z } from 'zod';
import { pageSchema } from '#core/shared/cursor.ts';
import { MAX_ID_LENGTH, MAX_TIMESTAMP_LENGTH } from '#core/shared/limits.ts';
import { defineListSearch } from '#core/shared/list-search.ts';
import { MAX_EMAIL_LENGTH, MAX_NAME_LENGTH } from '../limits.ts';
import { roles } from '../roles.ts';
import { defineContract } from './kit.ts';

// Accountbeheer (spec accountbeheer): lijst met cursor, uitnodigen en opnieuw uitnodigen; alleen een admin met MFA.
// De rollen komen uit het register van de app (src/shared/roles.ts); een nieuwe rol verschijnt hier vanzelf.
export const ROLLEN = roles.names;

export const STATUSSEN = ['actief', 'uitgenodigd', 'geblokkeerd', 'gedeactiveerd'] as const;
export const ACCOUNT_SORTS = ['newest', 'oldest', 'name-asc', 'name-desc'] as const;

// Zoeken, filteren en sorteren (spec lijstpagina): één schema voor de API (strict) en de webroute (validateSearch).
// cursorKeys: de sleutel na de sortering is (aangemaakt, id) of (lower(naam), id); lower() kan een teken verlengen (İ → i + U+0307).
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
    // ISO 8601 met tijdzone; tonen via format.dateTime.
    aangemaakt: z.string(),
    laatstIngelogd: z.iso.datetime({ offset: true }).nullable(),
    gedeactiveerd: z.boolean(),
    geblokkeerd: z.boolean(),
    // Status van de nieuwste uitnodigingsmail (spec mail-outbox, deel C); null voor een account dat niet uitgenodigd is.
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
  // Verstuurt mail (spec rate-limit).
  rateLimit: 'duur',
});

export const reinviteContract = defineContract({
  method: 'POST',
  path: '/accounts/:id/reinvite',
  input: z.object({ id: z.string().min(1).max(MAX_ID_LENGTH) }).strict(),
  output: z.null(),
  permission: 'accounts:invite',
  // Verstuurt mail (spec rate-limit).
  rateLimit: 'duur',
});

const accountIdInput = z.object({ id: z.string().min(1).max(MAX_ID_LENGTH) }).strict();

// Blokkeren en deblokkeren (spec accountbeheer-uitbreiding, ADR 0043); idempotent.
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

// Uitnodiging intrekken (spec accountbeheer-uitbreiding, accounts/AC-15): alleen een account met status uitgenodigd.
export const revokeInvitationContract = defineContract({
  method: 'DELETE',
  path: '/accounts/:id/invitation',
  input: accountIdInput,
  output: z.null(),
  permission: 'accounts:invite',
  // Zelfde categorie als opnieuw uitnodigen: dezelfde beheerhandeling op een uitnodiging.
  rateLimit: 'duur',
});

// Account verwijderen (spec privacy, deel C): app.delete_account en daarna elke verwijderaar, in de tx van een admin met MFA.
// Geen rateLimit: de standaardcategorie 'schrijven' (geen mail, geen duur rekenwerk), zoals blokkeren en deactiveren.
export const deleteAccountContract = defineContract({
  method: 'DELETE',
  path: '/accounts/:id',
  input: accountIdInput,
  output: z.null(),
  permission: 'accounts:manage',
});

// Resetlink sturen (spec accountbeheer-uitbreiding, accounts/AC-16): alleen een actief account; de mail gaat via de mail-outbox (spec mail-outbox, deel D).
export const resetLinkContract = defineContract({
  method: 'POST',
  path: '/accounts/:id/reset-link',
  input: accountIdInput,
  output: z.null(),
  permission: 'accounts:manage',
  // Verstuurt mail (spec rate-limit).
  rateLimit: 'duur',
});
