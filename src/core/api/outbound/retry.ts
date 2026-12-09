import { OUTBOUND_BACKOFF_BASE_MS, OUTBOUND_BACKOFF_MAX_MS } from '../../shared/limits.ts';

// Retry (spec uitgaande-client, Retry): which statuses, how long to wait, and whether that fits in the budget.

const RETRYABLE_STATUSES: ReadonlySet<number> = new Set([429, 502, 503, 504]);

export function retryableStatus(status: number): boolean {
  return RETRYABLE_STATUSES.has(status);
}

// A minimal attempt: if the wait plus this no longer fits in the remaining budget, the client stops.
const MIN_ATTEMPT_MS = 250;

export function minimalAttemptMs(timeoutMs: number): number {
  return Math.min(timeoutMs, MIN_ATTEMPT_MS);
}

// Full jitter: random between 0 and min(max, base × 2^(n−1)); n is the attempt that just ended (from 1).
export function backoffMs(attempt: number): number {
  const ceiling = Math.min(OUTBOUND_BACKOFF_MAX_MS, OUTBOUND_BACKOFF_BASE_MS * 2 ** (attempt - 1));
  return Math.random() * ceiling;
}

const DELAY_SECONDS = /^\d+$/;
// IMF-fixdate, RFC 850 and asctime all three start with the day of the week (RFC 9110 §5.6.7).
const HTTP_DATE = /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*,? /;
const SECOND_MS = 1000;

// Retry-After in milliseconds: whole seconds, or an HTTP date rounded up to seconds (in the past: 0).
// Invalid or absent: null, then the backoff applies.
export function retryAfterMs(value: string | null, now: number): number | null {
  if (value === null) return null;
  const trimmed = value.trim();
  if (DELAY_SECONDS.test(trimmed)) return Number(trimmed) * SECOND_MS;
  if (!HTTP_DATE.test(trimmed)) return null;
  const date = Date.parse(trimmed);
  if (Number.isNaN(date)) return null;
  return Math.max(0, Math.ceil((date - now) / SECOND_MS) * SECOND_MS);
}
