import type { MiddlewareHandler } from 'hono';

// CSRF check per ADR 0041: for every request except GET, HEAD and OPTIONS the media type must be application/json,
// at least one of Sec-Fetch-Site and Origin must be present, and every present header must match. A header that occurs
// twice or as a list (the Fetch standard joins duplicate headers with ", ") counts as not matching.
const SAFE_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS']);

function single(value: string | null): string | null | false {
  if (value === null) return null;
  return value.includes(',') ? false : value;
}

function isJson(contentType: string | null | false): boolean {
  if (typeof contentType !== 'string') return false;
  const mediaType = contentType.split(';', 1)[0] ?? '';
  return mediaType.trim().toLowerCase() === 'application/json';
}

export function isCsrfSafe(request: Request, appOrigin: string | undefined): boolean {
  if (SAFE_METHODS.has(request.method)) return true;
  const site = single(request.headers.get('sec-fetch-site'));
  const origin = single(request.headers.get('origin'));
  if (!isJson(single(request.headers.get('content-type')))) return false;
  if (site === null && origin === null) return false;
  if (site !== null && site !== 'same-origin') return false;
  return origin === null || (appOrigin !== undefined && origin === appOrigin);
}

// Without appOrigin every request with an Origin header is refused (safe default).
export function csrf(appOrigin: string | undefined): MiddlewareHandler {
  return async (c, next) => {
    if (!isCsrfSafe(c.req.raw, appOrigin)) {
      return c.json({ code: 'CSRF_REJECTED', requestId: c.get('requestId') }, 403);
    }
    await next();
  };
}
