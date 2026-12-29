import { afterEach, describe, expect, test, vi } from 'vitest';
import { ApiError, uploadFile } from './api-client.ts';

// Spec files ("Upload in de browser"): uploadFile(upload, file) sends the file to the signed URL with exactly the
// method and headers from the response of POST /api/files, without cookies (credentials: 'omit'); a non-ok response throws
// ApiError with the code from the response, otherwise INTERNAL_ERROR. No AC of part A; AC-7 (part B) covers the whole
// chain in the UI.

afterEach(() => vi.unstubAllGlobals());

const SIGNED = {
  url: 'http://localhost:5173/api/dev/files/token-abc',
  method: 'PUT',
  headers: { 'Content-Type': 'application/pdf', 'X-Storage-Test': 'yes' },
} as const;

function stubFetch(response: Response) {
  const transport = vi.fn<(input: string, init: RequestInit) => Promise<Response>>(() => Promise.resolve(response));
  vi.stubGlobal('fetch', transport);
  return transport;
}

function callOf(transport: ReturnType<typeof stubFetch>): { url: string; init: RequestInit } {
  expect(transport).toHaveBeenCalledTimes(1);
  const [url, init] = transport.mock.calls[0] ?? [];
  if (typeof url !== 'string' || init === undefined) throw new Error('fetch was not called with a URL and options');
  return { url, init };
}

function headerEntries(init: RequestInit): [string, string][] {
  return [...new Headers(init.headers).entries()].sort(([a], [b]) => a.localeCompare(b));
}

describe('uploadFile', () => {
  const file = new Blob(['%PDF-1.4 content'], { type: 'application/pdf' });

  test('sends the file to the URL from the signed upload, unchanged (no /api prefix)', async () => {
    const transport = stubFetch(new Response(null, { status: 200 }));

    await uploadFile(SIGNED, file);

    const { url, init } = callOf(transport);
    expect(url).toBe(SIGNED.url);
    expect(init.body).toBe(file);
  });

  test('uses exactly the method from the signed upload', async () => {
    const transport = stubFetch(new Response(null, { status: 200 }));

    await uploadFile(SIGNED, file);

    expect(callOf(transport).init.method).toBe('PUT');
  });

  test('sends exactly the headers from the signed upload, no more and no less', async () => {
    const transport = stubFetch(new Response(null, { status: 200 }));

    await uploadFile(SIGNED, file);

    expect(headerEntries(callOf(transport).init)).toStrictEqual([
      ['content-type', 'application/pdf'],
      ['x-storage-test', 'yes'],
    ]);
  });

  test("sends no cookies: credentials is 'omit', not 'same-origin'", async () => {
    const transport = stubFetch(new Response(null, { status: 200 }));

    await uploadFile(SIGNED, file);

    expect(callOf(transport).init.credentials).toBe('omit');
  });

  test('an ok response (200 or 204) returns undefined', async () => {
    stubFetch(new Response(null, { status: 204 }));

    await expect(uploadFile(SIGNED, file)).resolves.toBeUndefined();
  });

  test('a non-ok response with { code, requestId } throws ApiError with that code, status and requestId', async () => {
    stubFetch(Response.json({ code: 'ALREADY_EXISTS', requestId: 'req-1' }, { status: 409 }));

    const error = await uploadFile(SIGNED, file).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ code: 'ALREADY_EXISTS', status: 409, requestId: 'req-1' });
  });

  test.each([
    ['a response without JSON (HTML from a proxy)', () => new Response('<html>wrong</html>', { status: 502 }), 502],
    ['JSON without code', () => Response.json({ fout: 'x' }, { status: 500 }), 500],
    [
      'an XML error body from a provider',
      () => new Response('<Error><Code>AccessDenied</Code></Error>', { status: 403 }),
      403,
    ],
  ])('%s throws ApiError with code INTERNAL_ERROR and the HTTP status', async (_, build, status) => {
    stubFetch(build());

    const error = await uploadFile(SIGNED, file).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ code: 'INTERNAL_ERROR', status });
  });
});
