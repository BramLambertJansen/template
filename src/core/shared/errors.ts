// Error code registry (framework §6: to the outside only `{ code, requestId }`; ADR 0040). Core supplies the base codes; an
// app adds its own codes with defineErrorCodes in src/shared/errors.ts, without changing core.
export const coreErrorCodes = [
  'INTERNAL_ERROR',
  'NOT_FOUND',
  'CSRF_REJECTED',
  'PAYLOAD_TOO_LARGE',
  'VALIDATION',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'MFA_REQUIRED',
  'ALREADY_EXISTS',
  'RATE_LIMITED',
  'NOT_IMPLEMENTED',
  // Partner errors of the outbound client (spec uitgaande-client, ADR 0077).
  'UPSTREAM_INVALID',
  'UPSTREAM_UNAVAILABLE',
  'UPSTREAM_TIMEOUT',
  // File storage (spec bestandsopslag, OV-18): only createFileService (src/core/api/storage) throws it.
  'STORAGE_UNAVAILABLE',
  // Account management (spec accountbeheer).
  'ALREADY_ACTIVE',
  'LAST_ADMIN',
  // Spec accountbeheer-uitbreiding, ADR 0043.
  'OWN_ACCOUNT',
  'ACCOUNT_INVITED',
  'ACCOUNT_BLOCKED',
  'ACCOUNT_DEACTIVATED',
  // Invitation screen (spec account-module, PR 4): made by the web from the answers of Better Auth.
  'INVITATION_INVALID',
  // Reset link from an administrator: expired or already used (web, step resetPassword of authErrorCode).
  'RESET_LINK_INVALID',
  'AUTH_BUSY',
  // Own account (spec eigen-account): the web makes the first two from the answers of Better Auth.
  'WRONG_PASSWORD',
  'SESSION_NOT_FRESH',
  'EMAIL_LINK_INVALID',
  // Login (spec accountbeheer, ADR 0113): the web makes them from the answers of Better Auth.
  'INVALID_CREDENTIALS',
  'INVALID_TOTP',
  'INVALID_BACKUP_CODE',
] as const;

export type CoreErrorCode = (typeof coreErrorCodes)[number];

export interface ErrorBody {
  readonly code: string;
  readonly requestId: string;
}

const CODE_FORMAT = /^[A-Z][A-Z0-9_]*$/;

export interface ErrorRegistry<Code extends string> {
  readonly codes: readonly Code[];
  readonly is: (value: unknown) => value is Code;
}

// An app code may not override a base code and follows SCREAMING_SNAKE_CASE; errors surface at startup (and in the test).
export function defineErrorCodes<const AppCode extends string>(
  appCodes: readonly AppCode[],
): ErrorRegistry<CoreErrorCode | AppCode> {
  const core: readonly string[] = coreErrorCodes;
  for (const code of appCodes) {
    if (!CODE_FORMAT.test(code)) throw new Error(`Error code '${code}' must be SCREAMING_SNAKE_CASE`);
    if (core.includes(code)) throw new Error(`Error code '${code}' already exists in core`);
  }
  if (new Set(appCodes).size !== appCodes.length) throw new Error('Duplicate error code in the app');
  const codes: readonly (CoreErrorCode | AppCode)[] = [...coreErrorCodes, ...appCodes];
  const known: ReadonlySet<unknown> = new Set(codes);
  return { codes, is: (value): value is CoreErrorCode | AppCode => known.has(value) };
}

export type ErrorCodeOf<Registry> = Registry extends ErrorRegistry<infer Code> ? Code : never;
