import { z } from 'zod';
import type { RouteSample } from '../fixtures.ts';
import type { FinishContext, ResourceRow, RouteClass } from '../resources.ts';

// The app part of the security suite (spec kit-and-app-parts): the class of every own route, one row per own table with
// an owner, and the samples that the suite cannot derive. Written by hand; the generator finds the constants by name.
// Only data and the steps a row needs; import types only from test/security/ (resources.ts imports this file).

// File storage (spec bestandsopslag, "Also affects"): a row is only visible in list and download once it is `ready`,
// and the API creates only `pending` rows (the insert grant gives no status, the update grant only via complete).
// `afronden` therefore takes the real path after every create: the file to the signed URL and POST complete. The sample
// is a PDF of BESTAND_BYTES bytes.
const FILE_BYTES = 1024;
const file = (name: string) => ({ filename: name, contentType: 'application/pdf', sizeBytes: FILE_BYTES });
const startAnswer = z.object({
  upload: z.object({ url: z.string(), method: z.string(), headers: z.record(z.string(), z.string()) }),
});

async function finishFile({ id, answer: antwoord, send: zend, fetch }: FinishContext): Promise<void> {
  const { upload } = startAnswer.parse(antwoord);
  const put = await fetch(
    new Request(upload.url, {
      method: upload.method,
      headers: upload.headers,
      body: new Uint8Array(FILE_BYTES).fill(1),
    }),
  );
  if (!put.ok) throw new Error(`files: uploading to the signed URL gave ${String(put.status)}`);
  const done = await zend({ method: 'POST', path: '/files/:id/complete', params: { id }, input: {} });
  if (done.status !== 200) throw new Error(`files: complete gave ${String(done.status)} ${done.text.slice(0, 160)}`);
}

export const APP_ROUTES: Readonly<Record<string, RouteClass>> = {
  // File storage (spec bestandsopslag, part B): own files per user; a foreign id gives NOT_FOUND.
  'POST /files': { scope: 'eigenaar', resource: 'files', action: 'create' },
  'GET /files': { scope: 'eigenaar', resource: 'files', action: 'list' },
  'GET /files/:id/download': { scope: 'eigenaar', resource: 'files', action: 'read' },
  'POST /files/:id/complete': { scope: 'eigenaar', resource: 'files', action: 'update' },
  'DELETE /files/:id': { scope: 'eigenaar', resource: 'files', action: 'delete' },
};

export const APP_RESOURCES: Readonly<Record<string, ResourceRow>> = {
  files: {
    table: 'public.files',
    sample: {
      create: file('securitytest-a.pdf'),
      createTweede: file('securitytest-b%_.pdf'),
      spoof: file('securitytest-spoof.pdf'),
      // complete has no body: the API input is empty (the id is in the path).
      update: {},
      // The direct update trial on the database: a text column with UPDATE privilege (the suite appends '-door-b' to it; B
      // touches 0 rows of A via RLS).
      updateRow: { status: 'ready' },
      // The direct insert as the user themselves: only the columns with insert privilege (status and completed_at have
      // none), so a pending row with an expiry in the future.
      row: {
        filename: 'securitytest-row.pdf',
        content_type: 'application/pdf',
        size_bytes: FILE_BYTES,
        upload_expires_at: '2999-01-01T00:00:00.000Z',
      },
    },
    list: 'GET /files',
    finish: finishFile,
  },
};

// A sample input that cannot be derived from the zod schema, per own route ('METHODE /pad').
// POST /files: sizeBytes is a positive integer; the derivation from the schema can make 0 of it.
export const APP_SAMPLES: Readonly<Record<string, RouteSample>> = {
  'POST /files': { params: {}, input: file('securitytest.pdf') },
};
