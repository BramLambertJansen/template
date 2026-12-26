import type { CoreErrorCode } from '../shared/errors.ts';

// A known error with a code from the registry (framework §6): onError turns it into `{ code, requestId }`, with the
// status below. Everything else becomes INTERNAL_ERROR, without details to the outside.
// retryAfter (seconds) only with RATE_LIMITED: onError then sets the header Retry-After (spec rate-limit).
export interface AppErrorOptions extends ErrorOptions {
  readonly retryAfter?: number;
}

export class AppError extends Error {
  readonly code: string;
  readonly retryAfter: number | undefined;

  constructor(code: string, options?: AppErrorOptions) {
    super(code, options);
    this.name = 'AppError';
    this.code = code;
    this.retryAfter = options?.retryAfter;
  }
}

export type ErrorStatus = 400 | 401 | 403 | 404 | 409 | 413 | 429 | 500 | 501 | 502 | 503 | 504;

const STATUS = new Map<string, ErrorStatus>(
  Object.entries({
    INTERNAL_ERROR: 500,
    NOT_FOUND: 404,
    CSRF_REJECTED: 403,
    PAYLOAD_TOO_LARGE: 413,
    VALIDATION: 400,
    UNAUTHENTICATED: 401,
    FORBIDDEN: 403,
    MFA_REQUIRED: 403,
    ALREADY_EXISTS: 409,
    RATE_LIMITED: 429,
    NOT_IMPLEMENTED: 501,
    UPSTREAM_INVALID: 502,
    UPSTREAM_UNAVAILABLE: 503,
    UPSTREAM_TIMEOUT: 504,
    STORAGE_UNAVAILABLE: 503,
    ALREADY_ACTIVE: 409,
    LAST_ADMIN: 409,
    OWN_ACCOUNT: 409,
    ACCOUNT_INVITED: 409,
    ACCOUNT_BLOCKED: 409,
    ACCOUNT_DEACTIVATED: 409,
    INVITATION_INVALID: 409,
    RESET_LINK_INVALID: 409,
    AUTH_BUSY: 409,
    WRONG_PASSWORD: 409,
    SESSION_NOT_FRESH: 409,
    EMAIL_LINK_INVALID: 409,
    INVALID_CREDENTIALS: 409,
    INVALID_TOTP: 409,
    INVALID_BACKUP_CODE: 409,
  } satisfies Record<CoreErrorCode, ErrorStatus>),
);

// App codes (e.g. FILE_TOO_LARGE) are business rules: 409.
export function statusFor(code: string): ErrorStatus {
  return STATUS.get(code) ?? 409;
}

const RAISED_CODE = /^[A-Z][A-Z0-9_]*$/;

function pgError(error: unknown): { code: string; message: string } | null {
  for (
    let current: unknown = error, depth = 0;
    depth < 3 && typeof current === 'object' && current !== null;
    depth += 1
  ) {
    if (
      'code' in current &&
      typeof current.code === 'string' &&
      'message' in current &&
      typeof current.message === 'string'
    ) {
      return { code: current.code, message: current.message };
    }
    current = 'cause' in current ? current.cause : null;
  }
  return null;
}

// Database errors in one place (framework §6): 23505 → ALREADY_EXISTS, 23503 → NOT_FOUND, 42501 → FORBIDDEN, and a
// `raise exception '<CODE>'` (P0001) from a function or trigger → that code (e.g. LAST_ADMIN). All else stays as is.
export function translateDatabaseError(error: unknown): unknown {
  if (error instanceof AppError) return error;
  const pg = pgError(error);
  if (pg === null) return error;
  const translated: Readonly<Record<string, string>> = {
    '23505': 'ALREADY_EXISTS',
    '23503': 'NOT_FOUND',
    '42501': 'FORBIDDEN',
  };
  const code = translated[pg.code] ?? (pg.code === 'P0001' && RAISED_CODE.test(pg.message) ? pg.message : undefined);
  return code === undefined ? error : new AppError(code, { cause: error });
}
