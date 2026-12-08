import { MAX_REQUEST_ID_LENGTH } from './limits.ts';

// Spec foutreferentie: only a short id from [A-Za-z0-9_-] may be shown to the user (as "Referentie: <id>"); everything else
// from an error body, including a strange requestId, stays out of the DOM. The server returns a UUID (createApp, hono/request-id).
const REQUEST_ID_SHAPE = /^[A-Za-z0-9_-]+$/;

export function safeRequestId(value: unknown): string | null {
  return typeof value === 'string' && value.length <= MAX_REQUEST_ID_LENGTH && REQUEST_ID_SHAPE.test(value)
    ? value
    : null;
}
