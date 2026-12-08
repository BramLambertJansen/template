// One source for the headers of the SPA (framework §6, Verharding): the Vite dev server and `vite preview`
// (vite.config.ts) and the production server (web.ts) set exactly these values. For /api, secureHeaders() in createApp
// sets its own set. connectOrigin: the uploadOrigin of the storage adapter (spec bestandsopslag, AC-5); only web.ts
// passes it, vite.config.ts never (the local adapter is on APP_ORIGIN, so 'self').

export function contentSecurityPolicy(nonce?: string, connectOrigin?: string | null): string {
  const extra = nonce === undefined ? '' : ` 'nonce-${nonce}'`;
  const connect = connectOrigin === undefined || connectOrigin === null ? '' : ` ${connectOrigin}`;
  return [
    "default-src 'self'",
    `script-src 'self'${extra}`,
    `style-src 'self'${extra}`,
    `connect-src 'self'${connect}`,
    "img-src 'self' data:",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join('; ');
}

// Only the dev server passes a nonce (Vite and the React preamble set inline tags); the build uses none.
export function securityHeaders(nonce?: string, connectOrigin?: string | null): Record<string, string> {
  return {
    'Content-Security-Policy': contentSecurityPolicy(nonce, connectOrigin),
    'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  };
}
