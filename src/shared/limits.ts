import {
  DEFAULT_PAGE_SIZE,
  MAX_EMAIL_LENGTH,
  MAX_PAGE_SIZE,
  type FileLimits,
  type RateLimits,
} from '#core/shared/limits.ts';

// Limits of the app (ADR 0040); never above a hard limit from core (test in limits.test.ts).
export const ACCOUNTS_PAGE_SIZE = 25;
// customers (pnpm new:resource): fixed page size of the list (review table pattern, B4).
export const CUSTOMERS_PAGE_SIZE = 25;
// Customers (spec customers OV-2): equal to the CHECKs on public.customers (test in test/api/customers.int.test.ts).
export const MAX_CUSTOMER_NAME_LENGTH = 200;
export const MAX_CUSTOMER_NOTE_LENGTH = 2000;
export const APP_LIMITS = { ACCOUNTS_PAGE_SIZE, CUSTOMERS_PAGE_SIZE } as const;
export { MAX_EMAIL_LENGTH, MAX_PAGE_SIZE };

// Accounts (spec accountbeheer): name on inviting; the email address has the hard limit from core (spec e-maillengte).
export const MAX_NAME_LENGTH = 100;

// Rate limit per user per window of 60 s (spec rate-limit, OV-1); per category at most the hard limit from core.
export const RATE_LIMITS: RateLimits = { lezen: 300, schrijven: 60, duur: 10 };

// File storage (spec bestandsopslag, "Grenzen"): the values of the app, never above the hard limits from core
// (createApp then refuses at startup, AC-6). allowedTypes is one example that an app adapts (OV-16).
// Length of content_type: equal to the CHECK on public.files (test/datapad/files-limits.int.test.ts tests 255 and 256).
export const MAX_FILE_CONTENT_TYPE_LENGTH = 255;

// `as const`: fileTypeLabels in src/web/copy/ui.ts is a complete mapping of allowedTypes (TypeScript demands a name per
// type).
export const FILE_LIMITS = {
  maxBytes: 10_485_760,
  allowedTypes: ['application/pdf'] as const,
  uploadUrlTtlSeconds: 300,
  downloadUrlTtlSeconds: 60,
  pendingTtlSeconds: 86_400,
  maxPerUser: 100,
  pageSize: DEFAULT_PAGE_SIZE,
} as const satisfies FileLimits;

// Cleanup of files (spec bestandsopslag, part C): the job files.delete-blobs claims at most FILE_DELETION_BATCH keys
// per batch and holds them FILE_DELETION_CLAIM_SECONDS; a key whose delete fails comes back after that lease
// (files/AC-25). The same values are fixed in app.claim_file_deletions
// (db/migrations/20261202120000_file_deletion_jobs.sql; equality test in
// test/jobs/files-delete-blobs-limits.int.test.ts). The lease is well longer than one batch of deletes takes. A key is
// only claimed once it has been in the queue for at least uploadUrlTtlSeconds + FILE_DELETION_MARGIN_SECONDS
// (files/AC-32).
export const FILE_DELETION_BATCH = 100;
export const FILE_DELETION_CLAIM_SECONDS = 600;

// Margin on top of uploadUrlTtlSeconds before files.delete-blobs picks up a key
// (spec bestandsopslag, part C, files/AC-32). A provider usually checks an upload URL only at the start of the PUT: an
// upload that began just before expiry can still run afterwards; the margin covers that and clock skew between app,
// database and storage. The sum may not exceed MAX_FILE_URL_TTL_SECONDS from core (appJobs then refuses at startup), so
// with this margin uploadUrlTtlSeconds is at most 600.
export const FILE_DELETION_MARGIN_SECONDS = 300;
