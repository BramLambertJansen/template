import { z } from 'zod';
import { MAX_ID_LENGTH } from '#core/shared/limits.ts';
import { MAX_NAME_LENGTH } from '../limits.ts';
import { roles } from '../roles.ts';
import { defineContract } from './kit.ts';

// GET /api/me (spec accountbeheer): who am I, with the role from the database (`role`). `twoFactor`: TOTP set up (spec
// accountbeheer-uitbreiding, AC-27). English field names without an alias for the old ones (spec eigen-account, AC-15).
export const meOutput = z
  .object({ id: z.string(), name: z.string(), email: z.string(), role: z.enum(roles.names), twoFactor: z.boolean() })
  .strict();

export const meContract = defineContract({
  method: 'GET',
  path: '/me',
  input: z.object({}).strict(),
  output: meOutput,
  permission: 'me:read',
});

// Spec eigen-account: change the own name. The account comes from the session, never from the input.
export const renameInput = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Vul een naam in.')
      .max(MAX_NAME_LENGTH, `Hooguit ${String(MAX_NAME_LENGTH)} tekens.`),
  })
  .strict();

export const renameContract = defineContract({
  method: 'PATCH',
  path: '/me',
  input: renameInput,
  output: z.null(),
  permission: 'me:update',
});

// Spec eigen-account: own sessions. Never tokens or IP to the browser; `id` is the session ID, not a token.
export const sessionItem = z
  .object({
    id: z.string(),
    device: z.string(),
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
  path: '/me/email/bevestigen',
  input: z.object({ token: z.string().min(1).max(2000) }).strict(),
  output: z.object({ stap: z.enum(['oud', 'nieuw']) }).strict(),
  permission: 'me:update',
  // Can send mail (step 1 sends mail 2).
  rateLimit: 'duur',
});

// Spec privacy, part B: everything the app stores about the own user. `kern` has the shape of app.export_me(); `app`
// the output of every registered exporter under its name (createApp({ privacy })). Times ISO 8601 with time zone.
export const exportKern = z
  .object({
    account: z
      .object({
        id: z.string(),
        naam: z.string(),
        email: z.string(),
        aangemaakt: z.string(),
        laatsteLogin: z.string().nullable(),
        rol: z.string().nullable(),
      })
      .strict(),
    sessies: z.array(z.object({ aangemaakt: z.string(), userAgent: z.string().nullable() }).strict()),
    mails: z.array(z.object({ soort: z.string(), status: z.string(), aangemaakt: z.string() }).strict()),
    audit: z.array(
      z
        .object({
          tijd: z.string(),
          actie: z.string(),
          doeltype: z.string().nullable(),
          doelId: z.string().nullable(),
          actor: z.enum(['zelf', 'ander', 'systeem']),
          details: z.record(z.string(), z.unknown()),
        })
        .strict(),
    ),
  })
  .strict();

export const exportOutput = z
  .object({
    formaat: z.literal(1),
    gemaakt: z.string(),
    kern: exportKern,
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
  rateLimit: 'duur',
});
