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

// Spec eigen-account: de eigen naam wijzigen. Het account komt uit de sessie, nooit uit de invoer.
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

// Spec eigen-account: eigen sessies. Nooit tokens of IP naar de browser; `id` is het sessie-ID, geen token.
export const sessionItem = z
  .object({
    id: z.string(),
    device: z.string(),
    // ISO 8601 met tijdzone; tonen via format.dateTime.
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

// De eigen huidige sessie beëindigen kan hier niet (VALIDATION): daarvoor is "Uitloggen".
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

// Spec eigen-account: stap 1 (oud adres) of 2 (nieuw adres) van een e-mailwijziging bevestigen met het token uit de mail.
export const confirmEmailContract = defineContract({
  method: 'POST',
  path: '/me/email/bevestigen',
  input: z.object({ token: z.string().min(1).max(2000) }).strict(),
  output: z.object({ stap: z.enum(['oud', 'nieuw']) }).strict(),
  permission: 'me:update',
  // Kan mail versturen (stap 1 stuurt mail 2).
  rateLimit: 'duur',
});

// Spec privacy, deel B: alles wat de app over de eigen gebruiker bewaart. `kern` heeft de vorm van app.export_me(); `app` de
// uitvoer van elke geregistreerde exporter onder zijn naam (createApp({ privacy })). Tijden ISO 8601 met tijdzone.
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
  // Leest alle eigen data en draait elke exporter.
  rateLimit: 'duur',
});
