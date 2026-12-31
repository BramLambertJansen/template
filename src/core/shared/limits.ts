// Hard limits of the template (framework §6). App limits live in src/shared/limits.ts (ADR 0040).
export const MAX_BODY_BYTES = 100 * 1024;

// Accounts and sessions (ADR 0041, ADR 0043, spec accountbeheer).
export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 128;
// Name of an account (spec accountbeheer): on inviting and on changing the own name.
export const MAX_NAME_LENGTH = 100;
// Email address (RFC 5321); also the limit of /change-email in the before hook (spec e-maillengte).
export const MAX_EMAIL_LENGTH = 254;
export const INVITATION_TTL_SECONDS = 7 * 24 * 60 * 60;
// Reset link from an admin for an active account (spec accountbeheer-uitbreiding, OV-4): 1 hour; sendResetPassword shortens
// the token row (Better Auth creates it with INVITATION_TTL_SECONDS) before the mail.
export const RESET_LINK_TTL_SECONDS = 60 * 60;
export const SESSION_IDLE_SECONDS = 12 * 60 * 60;
export const SESSION_REFRESH_SECONDS = sessionRefreshSeconds(SESSION_IDLE_SECONDS);
export const SESSION_ABSOLUTE_SECONDS = 7 * 24 * 60 * 60;
export const SESSION_FRESH_SECONDS = 10 * 60;
// Automatic sign-out on inactivity (spec idle-sign-out): the shortest idle time an app may pick (the longest is
// SESSION_IDLE_SECONDS) and how long before the end the warning comes.
export const SESSION_IDLE_MIN_SECONDS = 300;
export const SESSION_IDLE_WARNING_SECONDS = 120;

export function isValidSessionIdle(seconds: number): boolean {
  return Number.isInteger(seconds) && seconds >= SESSION_IDLE_MIN_SECONDS && seconds <= SESSION_IDLE_SECONDS;
}

// The server extends a session at most once per this time: 1 hour at the default of 12 hours.
export function sessionRefreshSeconds(idleSeconds: number): number {
  return Math.floor(idleSeconds / 12);
}

// Validity of the two links of an email change (spec eigen-account, OV-5): stateless JWTs, so short.
export const EMAIL_CHANGE_TTL_SECONDS = 60 * 60;
// How long a used TOTP code stays refused (ADR 0075): Better Auth accepts a code in a window of ±1 step of
// 30 s, so about 90 s; with margin 120 s.
export const TOTP_REUSE_BLOCK_SECONDS = 120;

// Audit log (ADR 0051, spec audit-log): the same values as the CHECKs on `app.audit_log` (pgTAP tests that they are equal).
export const MAX_AUDIT_DETAILS_BYTES = 2048;
export const MAX_AUDIT_TARGET_ID_LENGTH = 128;

// Pagination (framework §5): an app may go smaller, never larger than MAX_PAGE_SIZE.
export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;
// A table counts at most this many rows and pages no further (spec table-pages): also the highest `page`.
export const MAX_TABLE_ROWS = 10_000;
// Page size of the account list (spec accountbeheer).
export const ACCOUNTS_PAGE_SIZE = 25;
// A cursor is never longer (spec lijstpagina, cursor budget, lesson #411): the input refuses a longer one and `encodeCursor`
// enforces it on emission. Well above any key of the template, far below Node's header limit (16 KiB).
export const MAX_CURSOR_LENGTH = 4096;

// Branded IDs (`brandedId`) and id fields in contracts; also a key part of a cursor.
export const MAX_ID_LENGTH = 200;

// The requestId from an error body that the web client shows (spec foutreferentie, `safeRequestId`); the server returns a UUID (36).
export const MAX_REQUEST_ID_LENGTH = 64;

// A timestamp as a key part of a cursor: the ISO text of a `timestamptz` from Postgres (`to_json(…) #>> '{}'`). Worst case
// ~40 characters (6-digit year, microseconds, offset with seconds, " BC"); 48 with margin (spec lijstpagina, lesson #444).
export const MAX_TIMESTAMP_LENGTH = 48;

// Rate limit of app routes (spec rate-limit, framework §6 Verharding): fixed window per user per category. An app
// picks a category per contract (`rateLimit` in defineContract; without one: GET → read, otherwise write) and may
// set the maxima in src/shared/limits.ts lower, never higher (createApp then refuses at startup; test in limits.test.ts).
export const RATE_LIMIT_WINDOW_SECONDS = 60;
export const RATE_LIMIT_CATEGORIES = ['read', 'write', 'expensive'] as const;
export type RateLimitCategory = (typeof RATE_LIMIT_CATEGORIES)[number];
export type RateLimits = Readonly<Record<RateLimitCategory, number>>;
export const RATE_LIMIT_MAX: RateLimits = { read: 300, write: 60, expensive: 10 };

// The categories whose maximum is not an integer ≥ 1 or lies above the hard limit; empty = fine.
export function invalidRateLimits(limits: RateLimits): RateLimitCategory[] {
  return RATE_LIMIT_CATEGORIES.filter((category) => {
    const max = limits[category];
    return !Number.isInteger(max) || max < 1 || max > RATE_LIMIT_MAX[category];
  });
}

// Search in list pages (spec lijstpagina).
export const MAX_SEARCH_LENGTH = 100;

// Outbound client (spec uitgaande-client, ADR 0077): default and hard limit. An app may go lower per client, never higher
// (createOutboundClient then refuses at startup). Backoff and response size are fixed.
export const OUTBOUND_TIMEOUT_MS = 3000;
export const OUTBOUND_TIMEOUT_MAX_MS = 10_000;
export const OUTBOUND_BUDGET_MS = 8000;
export const OUTBOUND_BUDGET_MAX_MS = 20_000;
export const OUTBOUND_MAX_ATTEMPTS = 3;
export const OUTBOUND_MAX_ATTEMPTS_MAX = 5;
export const OUTBOUND_BACKOFF_BASE_MS = 200;
export const OUTBOUND_BACKOFF_MAX_MS = 2000;
// Counted on decoded bytes; also the hard limit.
export const OUTBOUND_MAX_RESPONSE_BYTES = 1_048_576;

// Integration registry (spec koppelingsregister): the name of an integration, equal to the CHECK on
// app.integration_switches.name (test in src/core/api/integrations/register.test.ts), and how long a reading of the
// switch holds (OV-3: longer than one call, OUTBOUND_BUDGET_MAX_MS).
export const INTEGRATION_NAME_MAX_LENGTH = 63;
export const INTEGRATION_SWITCH_MAX_AGE_MS = 30_000;

// Role registry (spec rollenregister): the name of a role, equal to the CHECK on app.roles.name (test in
// test/auth/role-name-limit.test.ts).
export const ROLE_NAME_MAX_LENGTH = 32;

// Background jobs (ADR 0050, spec achtergrondtaken): default interval per job, and purging in bounded batches. The
// batch limit is also the limit in app.purge_expired (equality test in test/jobs/purge.int.test.ts).
export const JOBS_INTERVAL_SECONDS = 60;
export const MAX_PURGE_BATCH = 1000;
export const MAX_PURGE_BATCHES_PER_ROUND = 100;
// Mail outbox (spec mail-outbox, OV-3): attempts per row; equal to the limit 'attempts < 5' in app.enqueue_mail
// (equality test in test/jobs/mail-claim.int.test.ts). A change needs a migration that replaces that function.
export const MAIL_MAX_ATTEMPTS = 5;
// Wait time after a failed attempt 1 to 4 (spec mail-outbox, OV-3); the worker picks MAIL_BACKOFF_SECONDS[min(attempts, 4) - 1].
export const MAIL_BACKOFF_SECONDS: readonly number[] = [60, 300, 900, 3600];
// Lease per claimed row (5 min) and at most this many claims per round, each with one row (spec mail-outbox, part B).
export const MAIL_LEASE_SECONDS = 300;
export const MAIL_CLAIM_BATCH = 10;
// Interval of the core.mail job (OV-10): an invitation goes out within a few seconds.
export const MAIL_JOBS_INTERVAL_SECONDS = 5;
// Better Auth 1.7.31 (spec achtergrondtaken, OV-A4): the default rate limit window, set explicitly in
// src/core/api/auth/options.ts, and the purge period of better_auth."rateLimit" = the longest fixed window of Better Auth
// (60 s for /forget-password* and /email-otp/*). Equal to the row in app.retention (test/data-path/retention-limits.int.test.ts).
export const AUTH_RATE_LIMIT_WINDOW_SECONDS = 10;
export const AUTH_RATE_LIMIT_KEEP_SECONDS = 60;
// File storage (spec bestandsopslag, ADR 0060): hard limits. The same values as the CHECKs on public.files (part B).
// An app picks its values in FILE_LIMITS (src/shared/limits.ts); createApp refuses one above these limits.
export const MAX_FILE_BYTES = 26_214_400;
export const MAX_FILE_URL_TTL_SECONDS = 900;
export const MAX_FILENAME_LENGTH = 255;
// Timeout on stat and delete in createFileService (OV-22): after that STORAGE_UNAVAILABLE.
export const STORAGE_CALL_TIMEOUT_MS = 5000;

export interface FileLimits {
  readonly maxBytes: number;
  readonly allowedTypes: readonly string[];
  readonly uploadUrlTtlSeconds: number;
  readonly downloadUrlTtlSeconds: number;
  // How long an unfinished upload stays; always longer than uploadUrlTtlSeconds.
  readonly pendingTtlSeconds: number;
  readonly maxPerUser: number;
  readonly pageSize: number;
}

const positiveUpTo = (value: number, max: number) => Number.isInteger(value) && value >= 1 && value <= max;

// The names in the limits of an app that are wrong; empty = fine. Wrong is an entry of APP_LIMITS that is no integer from
// 1 to MAX_PAGE_SIZE or has the name of a kit limit, and an export with the name of a kit limit and another value (a
// re-export passes). Both arguments are the module (`import * as …`).
export function invalidAppLimits(
  kit: Readonly<Record<string, unknown>>,
  own: Readonly<Record<string, unknown>> & { readonly APP_LIMITS: Readonly<Record<string, number>> },
): string[] {
  const entries = Object.entries(own.APP_LIMITS)
    .filter(([name, value]) => !positiveUpTo(value, MAX_PAGE_SIZE) || Object.hasOwn(kit, name))
    .map(([name]) => name);
  const redefined = Object.keys(own).filter((name) => Object.hasOwn(kit, name) && own[name] !== kit[name]);
  return [...new Set([...entries, ...redefined])];
}

// The names of the invalid keys (empty = fine): above a hard limit, not a positive integer, pendingTtlSeconds
// not greater than uploadUrlTtlSeconds, or an empty allowedTypes with a configured adapter.
export function invalidFileLimits(limits: FileLimits, options: { readonly hasStorage: boolean }): string[] {
  const checks: readonly (readonly [keyof FileLimits, boolean])[] = [
    ['maxBytes', positiveUpTo(limits.maxBytes, MAX_FILE_BYTES)],
    ['allowedTypes', !options.hasStorage || limits.allowedTypes.length > 0],
    ['uploadUrlTtlSeconds', positiveUpTo(limits.uploadUrlTtlSeconds, MAX_FILE_URL_TTL_SECONDS)],
    ['downloadUrlTtlSeconds', positiveUpTo(limits.downloadUrlTtlSeconds, MAX_FILE_URL_TTL_SECONDS)],
    [
      'pendingTtlSeconds',
      positiveUpTo(limits.pendingTtlSeconds, Number.MAX_SAFE_INTEGER) &&
        limits.pendingTtlSeconds > limits.uploadUrlTtlSeconds,
    ],
    ['maxPerUser', positiveUpTo(limits.maxPerUser, Number.MAX_SAFE_INTEGER)],
    ['pageSize', positiveUpTo(limits.pageSize, MAX_PAGE_SIZE)],
  ];
  return checks.filter(([, ok]) => !ok).map(([name]) => name);
}
