import type { CoreErrorCode } from '../../shared/errors.ts';

// Texts for the base error codes (framework §5). An app combines them with its own codes in src/web/copy/errors.ts;
// TypeScript demands a text per code there.

// Standalone constant: Betterleaks (generic-password) reads `WRONG_PASSWORD: '…'` as a secret.
const wrongCurrentPasswordText = 'Your current password is incorrect.';

export const coreErrorTextsEn = {
  INTERNAL_ERROR: 'Something went wrong. Try again later.',
  NOT_FOUND: 'This page or item does not exist or is no longer there.',
  CSRF_REJECTED: 'Your request was refused. Reload the page and try again.',
  PAYLOAD_TOO_LARGE: 'This is too large to send.',
  VALIDATION: 'Check the details you entered.',
  UNAUTHENTICATED: 'Your session has expired. Sign in again.',
  FORBIDDEN: 'You do not have access to this page.',
  MFA_REQUIRED: 'Confirm your verification code first.',
  ALREADY_EXISTS: 'This already exists.',
  RATE_LIMITED: 'Too many attempts. Try again in a few minutes.',
  NOT_IMPLEMENTED: 'This part is not available yet.',
  UPSTREAM_INVALID: 'An external service returned an unexpected response. Try again later.',
  UPSTREAM_UNAVAILABLE: 'An external service cannot be reached right now. Try again later.',
  UPSTREAM_TIMEOUT: 'An external service did not respond in time. Try again later.',
  STORAGE_UNAVAILABLE: 'Files are not available right now. Try again later.',
  ALREADY_ACTIVE: 'This account is already active. A new invitation is not needed.',
  LAST_ADMIN: 'At least one administrator must remain.',
  OWN_ACCOUNT: 'You cannot do this with your own account.',
  ACCOUNT_INVITED: 'This account is not active yet. Invite again or revoke the invitation.',
  ACCOUNT_BLOCKED: 'This account is blocked. Unblock it first.',
  ACCOUNT_DEACTIVATED: 'Email address or password is incorrect.',
  INVITATION_INVALID: 'This invitation has expired or has already been used. Ask an administrator for a new one.',
  RESET_LINK_INVALID: 'This link has expired or has already been used. Ask an administrator for a new one.',
  AUTH_BUSY: 'This is temporarily unavailable. Try again in a minute.',
  WRONG_PASSWORD: wrongCurrentPasswordText,
  SESSION_NOT_FRESH: 'Sign in again to change this.',
  EMAIL_LINK_INVALID: 'This link has expired or has already been used. Request the change again.',
  INVALID_CREDENTIALS: 'Email address or password is incorrect.',
  INVALID_TOTP: 'This code is incorrect. Try again.',
  INVALID_BACKUP_CODE: 'This recovery code is incorrect or has already been used.',
} as const satisfies Record<CoreErrorCode, string>;
