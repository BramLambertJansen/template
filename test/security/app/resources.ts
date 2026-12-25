import { z } from 'zod';
import type { RouteSample } from '../fixtures.ts';
import type { AfrondContext, ResourceRegel, RouteKlasse } from '../resources.ts';

// The app part of the security suite (spec kit-and-app-parts): the class of every own route, one row per own table with
// an owner, and the samples that the suite cannot derive. Written by hand; the generator finds the constants by name.
// Only data and the steps a row needs; import types only from test/security/ (resources.ts imports this file).

// File storage (spec bestandsopslag, "Also affects"): a row is only visible in list and download once it is `ready`,
// and the API creates only `pending` rows (the insert grant gives no status, the update grant only via complete).
// `afronden` therefore takes the real path after every create: the file to the signed URL and POST complete. The sample
// is a PDF of BESTAND_BYTES bytes.
const BESTAND_BYTES = 1024;
const bestand = (naam: string) => ({ filename: naam, contentType: 'application/pdf', sizeBytes: BESTAND_BYTES });
const startAntwoord = z.object({
  upload: z.object({ url: z.string(), method: z.string(), headers: z.record(z.string(), z.string()) }),
});

async function bestandAfronden({ id, antwoord, zend, fetch }: AfrondContext): Promise<void> {
  const { upload } = startAntwoord.parse(antwoord);
  const put = await fetch(
    new Request(upload.url, {
      method: upload.method,
      headers: upload.headers,
      body: new Uint8Array(BESTAND_BYTES).fill(1),
    }),
  );
  if (!put.ok) throw new Error(`files: uploading to the signed URL gave ${String(put.status)}`);
  const klaar = await zend({ method: 'POST', pad: '/files/:id/complete', params: { id }, invoer: {} });
  if (klaar.status !== 200)
    throw new Error(`files: complete gave ${String(klaar.status)} ${klaar.tekst.slice(0, 160)}`);
}

export const APP_ROUTES: Readonly<Record<string, RouteKlasse>> = {
  // File storage (spec bestandsopslag, part B): own files per user; a foreign id gives NOT_FOUND.
  'POST /files': { scope: 'eigenaar', resource: 'files', actie: 'create' },
  'GET /files': { scope: 'eigenaar', resource: 'files', actie: 'list' },
  'GET /files/:id/download': { scope: 'eigenaar', resource: 'files', actie: 'read' },
  'POST /files/:id/complete': { scope: 'eigenaar', resource: 'files', actie: 'update' },
  'DELETE /files/:id': { scope: 'eigenaar', resource: 'files', actie: 'delete' },
};

export const APP_RESOURCES: Readonly<Record<string, ResourceRegel>> = {
  files: {
    tabel: 'public.files',
    sample: {
      create: bestand('securitytest-a.pdf'),
      createTweede: bestand('securitytest-b%_.pdf'),
      spoof: bestand('securitytest-spoof.pdf'),
      // complete has no body: the API input is empty (the id is in the path).
      update: {},
      // The direct update trial on the database: a text column with UPDATE privilege (the suite appends '-door-b' to it; B
      // touches 0 rows of A via RLS).
      updateRij: { status: 'ready' },
      // The direct insert as the user themselves: only the columns with insert privilege (status and completed_at have
      // none), so a pending row with an expiry in the future.
      rij: {
        filename: 'securitytest-row.pdf',
        content_type: 'application/pdf',
        size_bytes: BESTAND_BYTES,
        upload_expires_at: '2999-01-01T00:00:00.000Z',
      },
    },
    lijst: 'GET /files',
    afronden: bestandAfronden,
  },
};

// A sample input that cannot be derived from the zod schema, per own route ('METHODE /pad').
// POST /files: sizeBytes is a positive integer; the derivation from the schema can make 0 of it.
export const APP_SAMPLES: Readonly<Record<string, RouteSample>> = {
  'POST /files': { params: {}, invoer: bestand('securitytest.pdf') },
};
