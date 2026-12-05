import {
  DEFAULT_PAGE_SIZE,
  MAX_EMAIL_LENGTH,
  MAX_PAGE_SIZE,
  type FileLimits,
  type RateLimits,
} from '#core/shared/limits.ts';

// Grenzen van de app (ADR 0040); nooit boven een harde grens uit core (test in limits.test.ts).
export const ACCOUNTS_PAGE_SIZE = 25;
export const APP_LIMITS = { ACCOUNTS_PAGE_SIZE } as const;
export { MAX_EMAIL_LENGTH, MAX_PAGE_SIZE };

// Accounts (spec accountbeheer): naam bij het uitnodigen; het e-mailadres heeft de harde grens uit core (spec e-maillengte).
export const MAX_NAME_LENGTH = 100;

// Rate limit per gebruiker per venster van 60 s (spec rate-limit, OV-1); per categorie hooguit de harde grens uit core.
export const RATE_LIMITS: RateLimits = { lezen: 300, schrijven: 60, duur: 10 };

// Bestandsopslag (spec bestandsopslag, "Grenzen"): de waarden van de app, nooit boven de harde grenzen uit core (createApp
// weigert dan bij opstart, AC-6). allowedTypes is één voorbeeld dat een app aanpast (OV-16).
// Lengte van content_type: gelijk aan de CHECK op public.files (test/datapad/files-limits.int.test.ts toetst 255 en 256).
export const MAX_FILE_CONTENT_TYPE_LENGTH = 255;

// `as const`: fileTypeLabels in src/web/copy/ui.ts is een volledige afbeelding van allowedTypes (TypeScript eist een naam per type).
export const FILE_LIMITS = {
  maxBytes: 10_485_760,
  allowedTypes: ['application/pdf'] as const,
  uploadUrlTtlSeconds: 300,
  downloadUrlTtlSeconds: 60,
  pendingTtlSeconds: 86_400,
  maxPerUser: 100,
  pageSize: DEFAULT_PAGE_SIZE,
} as const satisfies FileLimits;

// Opruimen van bestanden (spec bestandsopslag, deel C): de taak files.delete-blobs claimt per batch hooguit FILE_DELETION_BATCH
// sleutels en houdt ze FILE_DELETION_CLAIM_SECONDS vast; een sleutel waarvan de delete faalt, komt na die lease terug (files/AC-25).
// Dezelfde waarden staan vast in app.claim_file_deletions (db/migrations/20261202120000_file_deletion_jobs.sql; gelijkheidstest in
// test/jobs/files-delete-blobs-limits.int.test.ts). De lease is ruim langer dan één batch deletes duurt. Een sleutel wordt pas
// geclaimd als hij minstens uploadUrlTtlSeconds + FILE_DELETION_MARGIN_SECONDS in de wachtrij staat (files/AC-32).
export const FILE_DELETION_BATCH = 100;
export const FILE_DELETION_CLAIM_SECONDS = 600;

// Marge bovenop uploadUrlTtlSeconds voordat files.delete-blobs een sleutel oppakt (spec bestandsopslag, deel C, files/AC-32).
// Een provider controleert een upload-URL meestal alleen bij de start van de PUT: een upload die vlak vóór het verlopen begon,
// kan daarna nog lopen; de marge dekt dat en klokverschil tussen app, database en opslag. De som mag niet boven
// MAX_FILE_URL_TTL_SECONDS uit core (appJobs weigert dan bij opstart), dus uploadUrlTtlSeconds is met deze marge hooguit 600.
export const FILE_DELETION_MARGIN_SECONDS = 300;
