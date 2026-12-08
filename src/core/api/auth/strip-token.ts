// No session token in a JSON answer of /api/auth/* (ADR 0075, spec inloggat-dichten). The token is already in the
// httpOnly cookie; in the body script in the page can read it. In one place and at every depth, so that an endpoint
// that an update of Better Auth adds is covered too (fail-closed). Status and headers (also Set-Cookie) stay the same.

function withoutToken(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutToken);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => key !== 'token')
      .map(([key, inner]) => [key, withoutToken(inner)]),
  );
}

function isJson(response: Response): boolean {
  const type = response.headers.get('content-type') ?? '';
  return /^application\/(?:[\w.+-]+\+)?json\b/i.test(type.trim());
}

export async function stripTokens(response: Response): Promise<Response> {
  if (!isJson(response) || response.body === null) return response;
  const text = await response.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    // No valid JSON: pass on unchanged (the body has already been read, so rebuild it).
    return new Response(text, { status: response.status, statusText: response.statusText, headers: response.headers });
  }
  const body = JSON.stringify(withoutToken(parsed));
  const headers = new Headers(response.headers);
  if (headers.has('content-length')) headers.set('content-length', String(Buffer.byteLength(body, 'utf8')));
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
