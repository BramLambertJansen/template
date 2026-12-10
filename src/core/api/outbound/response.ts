// Reading the response (spec uitgaande-client, Limits): at most maxBytes decoded bytes; a body that the client does not
// read, it closes with `response.body?.cancel()`.

export function cancelBody(response: Response): void {
  void response.body?.cancel().catch(() => undefined);
}

// A Content-Length above the limit without Content-Encoding is not read; otherwise reading stops at the limit.
// null: too large. An error during reading (signal or broken connection) goes to the caller.
export async function readLimited(response: Response, maxBytes: number): Promise<Uint8Array | null> {
  // Without a body (HEAD, 204) the Content-Length does not count: for HEAD that is the length of the GET body.
  if (response.body === null) return new Uint8Array();
  const length = response.headers.get('content-length');
  if (length !== null && response.headers.get('content-encoding') === null && Number(length) > maxBytes) {
    cancelBody(response);
    return null;
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  // Stopping at the limit: leaving the loop aborts the stream.
  for await (const chunk of response.body) {
    const value: unknown = chunk;
    if (!(value instanceof Uint8Array)) throw new TypeError('outbound client: unexpected chunk in the body');
    total += value.byteLength;
    if (total > maxBytes) return null;
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

const decoder = new TextDecoder('utf-8', { fatal: true });

// Empty body → undefined (also for 204); otherwise JSON. Invalid UTF-8 or JSON: `invalid`.
export function parseJson(bytes: Uint8Array): { readonly ok: true; readonly value: unknown } | { readonly ok: false } {
  if (bytes.byteLength === 0) return { ok: true, value: undefined };
  try {
    const value: unknown = JSON.parse(decoder.decode(bytes));
    return { ok: true, value };
  } catch {
    return { ok: false };
  }
}
