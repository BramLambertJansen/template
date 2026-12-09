import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { MAX_BODY_BYTES, type FileLimits } from '../../shared/limits.ts';
import { AppError } from '../errors.ts';
import { createApp, type App } from '../http/create-app.ts';
import { parseErrorBody } from '../http/error-body.test-helper.ts';
import { createLocalFileStorage, type LocalFileStorage } from './local.ts';
import type { SignedUpload } from './port.ts';
import { createFileService } from './service.ts';
import { fileStorageContract, fileStorageContractCases, type ContractSetup } from './testing.ts';

// Spec files, part A: the local adapter with its dev route (AC-1, AC-3, AC-4). The adapter gets a temporary directory
// and an injectable clock in milliseconds (`now`); a new createLocalFileStorage is a "restart" (new HMAC key).
// AC-3 and AC-4 run via createApp, so the error body has the shape { code, requestId }; AC-1 runs the suite itself.
// Choices the integration note does not settle: a successful PUT gives an ok status (no fixed code); a too small body
// gives a non-ok response and leaves no object behind; the token is opaque (the last path segments of the URL).

const APP_ORIGIN = 'http://localhost:5173';
const START = 1_800_000_000_000;
const PDF = 'application/pdf';
const KEY_X = 'files/3f2b8c1e-5a4d-4e6f-9b7a-1c2d3e4f5a6b';
const KEY_Y = 'files/9a8b7c6d-1e2f-4a3b-8c4d-5e6f7a8b9c0d';
const UPLOAD_TTL = 300;
const DOWNLOAD_TTL = 60;
const SIZE = 16;
const LIMITS: FileLimits = {
  maxBytes: 1024,
  allowedTypes: [PDF],
  uploadUrlTtlSeconds: UPLOAD_TTL,
  downloadUrlTtlSeconds: DOWNLOAD_TTL,
  pendingTtlSeconds: 86_400,
  maxPerUser: 100,
  pageSize: 25,
};

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'files-local-'));
  dirs.push(dir);
  return dir;
}

interface Rig {
  readonly dir: string;
  readonly storage: LocalFileStorage;
  readonly app: App;
  readonly advance: (ms: number) => void;
}

function appFor(storage: LocalFileStorage): App {
  return createApp({ files: { service: createFileService(storage), limits: LIMITS, devRoute: storage.devRoute } });
}

function rig(dir = tempDir(), clock = { now: START }): Rig {
  const storage = createLocalFileStorage({ dir, appOrigin: APP_ORIGIN, now: () => clock.now });
  return {
    dir,
    storage,
    app: appFor(storage),
    advance: (ms) => {
      clock.now += ms;
    },
  };
}

// A new process on the same directory and clock: new signing key, so outstanding tokens expire.
function restarted(old: Rig, clock: { now: number }): Rig {
  return rig(old.dir, clock);
}

function filesIn(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name));
}

function upload(key: string, sizeBytes = SIZE) {
  return { key, contentType: PDF, sizeBytes, ttlSeconds: UPLOAD_TTL };
}

function putRequest(signed: SignedUpload, body: Uint8Array, headers?: Record<string, string>): Request {
  const merged = new Headers(signed.headers);
  if (!merged.has('content-type')) merged.set('content-type', PDF);
  for (const [name, value] of Object.entries(headers ?? {})) merged.set(name, value);
  return new Request(signed.url, { method: signed.method, headers: merged, body });
}

const bytes = (size: number, fill = 7) => new Uint8Array(size).fill(fill);

async function expectError(response: Response, status: number, code: string): Promise<void> {
  expect(response.status).toBe(status);
  // parseErrorBody is strict: an extra field or an empty requestId makes it fail.
  const body = parseErrorBody(await response.json());
  expect(body.code).toBe(code);
  expect(Object.keys(body).toSorted()).toStrictEqual(['code', 'requestId']);
}

// Changes the character at `index` into another character of the same alphabet.
function tamper(token: string, index: number): string {
  const teken = token[index] === 'A' ? 'B' : 'A';
  return token.slice(0, index) + teken + token.slice(index + 1);
}

function withToken(url: string, token: string): string {
  return url.slice(0, url.lastIndexOf('/') + 1) + token;
}

function tokenOf(url: string): string {
  return url.slice(url.lastIndexOf('/') + 1);
}

// --- AC-1: the contract test suite ---------------------------------------------------------------------------------------

interface Parts {
  readonly dir: string;
  readonly storage: LocalFileStorage;
  readonly setup: ContractSetup;
}

function localParts(): Parts {
  const dir = tempDir();
  const clock = { now: START };
  const storage = createLocalFileStorage({ dir, appOrigin: APP_ORIGIN, now: () => clock.now });
  const setup: ContractSetup = {
    storage,
    fetch: (request) => storage.devRoute(request),
    advance: (ms) => {
      clock.now += ms;
    },
  };
  return { dir, storage, setup };
}

// The real suite against the local adapter: the cases of AC-1 end up here as tests.
fileStorageContract('files/AC-1: local adapter', () => {
  const dir = tempDir();
  let now = START;
  const storage = createLocalFileStorage({ dir, appOrigin: APP_ORIGIN, now: () => now });
  return Promise.resolve({
    storage,
    fetch: (request: Request) => storage.devRoute(request),
    advance: (ms: number) => {
      now += ms;
    },
  });
});

// Runs each case and returns the names of the cases that fail.
async function failingCases(build: () => Promise<ContractSetup>): Promise<{ total: number; failed: string[] }> {
  const cases = fileStorageContractCases(build);
  const failed: string[] = [];
  for (const geval of cases) {
    try {
      await geval.run();
    } catch {
      failed.push(geval.name);
    }
  }
  return { total: cases.length, failed };
}

const healthy = () => Promise.resolve(localParts().setup);

// An adapter that keeps accepting an expired URL: the clock the suite moves never reaches it.
const acceptsExpired = () => {
  const { setup } = localParts();
  return Promise.resolve({ ...setup, advance: () => undefined });
};

// An adapter that allows a second upload on the same key: the existing object disappears just before a PUT.
const allowsSecondUpload = () => {
  const { storage, setup } = localParts();
  const keys = new Map<string, string>();
  return Promise.resolve<ContractSetup>({
    ...setup,
    storage: {
      createUploadUrl: (request) => {
        const signed = storage.createUploadUrl(request);
        keys.set(signed.url, request.key);
        return signed;
      },
      createDownloadUrl: (request) => storage.createDownloadUrl(request),
      stat: (key) => storage.stat(key),
      delete: (key) => storage.delete(key),
      uploadOrigin: storage.uploadOrigin,
    },
    fetch: async (request) => {
      const key = keys.get(request.url);
      if (request.method === 'PUT' && key !== undefined) await storage.delete(key);
      return storage.devRoute(request);
    },
  });
};

// An adapter whose download lacks the headers of the port: `change` adjusts the headers of a GET response.
function brokenDownload(change: (headers: Headers) => void) {
  return () => {
    const { storage, setup } = localParts();
    return Promise.resolve<ContractSetup>({
      ...setup,
      fetch: async (request) => {
        const response = await storage.devRoute(request);
        if (request.method !== 'GET' || !response.ok) return response;
        const headers = new Headers(response.headers);
        change(headers);
        return new Response(response.body, { status: response.status, headers });
      },
    });
  };
}

describe('files/AC-1: the suite makes a broken adapter fail', () => {
  test('files/AC-1: the suite has at least the six cases of the spec and the local adapter passes all of them', async () => {
    const { total, failed } = await failingCases(healthy);

    expect(total).toBeGreaterThanOrEqual(6);
    expect(failed).toStrictEqual([]);
  });

  test.each([
    ['accepts an expired URL', acceptsExpired],
    ['allows a second upload to the same key', allowsSecondUpload],
    [
      'leaves out Content-Disposition: attachment',
      brokenDownload((headers) => {
        headers.delete('content-disposition');
      }),
    ],
    [
      'gives a download without attachment (inline)',
      brokenDownload((headers) => {
        headers.set('content-disposition', 'inline');
      }),
    ],
    [
      'leaves out Content-Type: application/octet-stream',
      brokenDownload((headers) => {
        headers.delete('content-type');
      }),
    ],
    [
      'gives the download the stored type instead of application/octet-stream',
      brokenDownload((headers) => {
        headers.set('content-type', PDF);
      }),
    ],
  ])('files/AC-1: an adapter that %s makes at least one case fail', async (_, build) => {
    const { failed } = await failingCases(build);

    expect(failed.length).toBeGreaterThanOrEqual(1);
  });
});

// --- AC-3: a token applies only to what was signed -------------------------------------------------------------------------

describe('files/AC-3: an invalid token gives 403 FORBIDDEN and nothing is written or read', () => {
  const secret = bytes(SIZE, 42);

  async function stored(r: Rig, key: string): Promise<void> {
    const signed = r.storage.createUploadUrl(upload(key));
    const response = await r.app.fetch(putRequest(signed, secret));
    expect(response.ok).toBe(true);
  }

  async function notRead(response: Response): Promise<void> {
    await expectError(response, 403, 'FORBIDDEN');
  }

  test('files/AC-3: a token for key X, combined with that of key Y, gives 403 and writes nothing', async () => {
    const r = rig();
    const x = r.storage.createUploadUrl(upload(KEY_X));
    const y = r.storage.createUploadUrl(upload(KEY_Y));
    const [tx, ty] = [tokenOf(x.url), tokenOf(y.url)];
    const half = Math.floor(tx.length / 2);
    const mixed = tx.slice(0, half) + ty.slice(half);
    expect(mixed).not.toBe(tx);
    expect(mixed).not.toBe(ty);

    const response = await r.app.fetch(putRequest({ ...x, url: withToken(x.url, mixed) }, bytes(SIZE)));

    await expectError(response, 403, 'FORBIDDEN');
    expect(filesIn(r.dir)).toStrictEqual([]);
    expect(await r.storage.stat(KEY_X)).toBeNull();
    expect(await r.storage.stat(KEY_Y)).toBeNull();
  });

  test('files/AC-3: an upload token gives access to its own key and to no other (check on the test itself)', async () => {
    const r = rig();
    const signed = r.storage.createUploadUrl(upload(KEY_X));

    const response = await r.app.fetch(putRequest(signed, bytes(SIZE)));

    expect(response.ok).toBe(true);
    expect(await r.storage.stat(KEY_X)).toStrictEqual({ sizeBytes: SIZE, contentType: PDF });
    expect(await r.storage.stat(KEY_Y)).toBeNull();
  });

  test('files/AC-3: an upload token used with GET gives 403 and not 404, even if the object exists', async () => {
    const r = rig();
    await stored(r, KEY_X);
    const signed = r.storage.createUploadUrl(upload(KEY_X, SIZE));

    const response = await r.app.fetch(new Request(signed.url, { method: 'GET' }));

    await notRead(response);
  });

  test('files/AC-3: a download token used with PUT gives 403 and writes nothing', async () => {
    const r = rig();
    const download = r.storage.createDownloadUrl({ key: KEY_X, filename: 'a.pdf', ttlSeconds: DOWNLOAD_TTL });
    const headers = new Headers({ 'content-type': PDF });

    const response = await r.app.fetch(new Request(download.url, { method: 'PUT', headers, body: bytes(SIZE) }));

    await expectError(response, 403, 'FORBIDDEN');
    expect(filesIn(r.dir)).toStrictEqual([]);
  });

  test('files/AC-3: a download token for a missing object gives 404, an invalid token 403 (order of the checks)', async () => {
    const r = rig();
    const download = r.storage.createDownloadUrl({ key: KEY_X, filename: 'a.pdf', ttlSeconds: DOWNLOAD_TTL });
    const bad = withToken(download.url, tamper(tokenOf(download.url), Math.floor(tokenOf(download.url).length / 2)));

    await expectError(await r.app.fetch(new Request(download.url)), 404, 'NOT_FOUND');
    await expectError(await r.app.fetch(new Request(bad)), 403, 'FORBIDDEN');
  });

  test('files/AC-3: a Content-Type other than in the token gives 403 and writes nothing', async () => {
    const r = rig();
    const signed = r.storage.createUploadUrl(upload(KEY_X));

    const response = await r.app.fetch(putRequest(signed, bytes(SIZE), { 'content-type': 'text/plain' }));

    await expectError(response, 403, 'FORBIDDEN');
    expect(filesIn(r.dir)).toStrictEqual([]);
    expect(await r.storage.stat(KEY_X)).toBeNull();
  });

  test('files/AC-3: after the upload URL expires PUT gives 403 and writes nothing', async () => {
    const r = rig();
    const signed = r.storage.createUploadUrl(upload(KEY_X));
    r.advance((UPLOAD_TTL + 1) * 1000);

    const response = await r.app.fetch(putRequest(signed, bytes(SIZE)));

    await expectError(response, 403, 'FORBIDDEN');
    expect(filesIn(r.dir)).toStrictEqual([]);
  });

  test('files/AC-3: after the download URL expires GET gives 403 and does not leak the content', async () => {
    const r = rig();
    await stored(r, KEY_X);
    const download = r.storage.createDownloadUrl({ key: KEY_X, filename: 'a.pdf', ttlSeconds: DOWNLOAD_TTL });
    r.advance((DOWNLOAD_TTL + 1) * 1000);

    const response = await r.app.fetch(new Request(download.url));

    await expectError(response, 403, 'FORBIDDEN');
  });

  test('files/AC-3: after a restart of the process (new key) an old upload URL gives 403 and writes nothing', async () => {
    const clock = { now: START };
    const before = rig(undefined, clock);
    const signed = before.storage.createUploadUrl(upload(KEY_X));
    const after = restarted(before, clock);

    const response = await after.app.fetch(putRequest(signed, bytes(SIZE)));

    await expectError(response, 403, 'FORBIDDEN');
    expect(filesIn(after.dir)).toStrictEqual([]);
    // A new URL from the new process does work.
    const fresh = after.storage.createUploadUrl(upload(KEY_X));
    expect((await after.app.fetch(putRequest(fresh, bytes(SIZE)))).ok).toBe(true);
  });

  test('files/AC-3: after a restart an old download URL gives 403 and does not leak the content', async () => {
    const clock = { now: START };
    const before = rig(undefined, clock);
    await stored(before, KEY_X);
    const download = before.storage.createDownloadUrl({ key: KEY_X, filename: 'a.pdf', ttlSeconds: DOWNLOAD_TTL });
    const after = restarted(before, clock);

    const response = await after.app.fetch(new Request(download.url));

    await expectError(response, 403, 'FORBIDDEN');
  });

  test.each([0, 0.5, 0.9, -5])(
    'files/AC-3: a changed token (character at position %s of the length) gives 403 and writes nothing',
    async (positie) => {
      const r = rig();
      const signed = r.storage.createUploadUrl(upload(KEY_X));
      const token = tokenOf(signed.url);
      const index = positie < 0 ? token.length + positie : Math.floor(token.length * positie);

      const response = await r.app.fetch(
        putRequest({ ...signed, url: withToken(signed.url, tamper(token, index)) }, bytes(SIZE)),
      );

      await expectError(response, 403, 'FORBIDDEN');
      expect(filesIn(r.dir)).toStrictEqual([]);
    },
  );

  test('files/AC-3: a changed or truncated download token does not leak the content', async () => {
    const r = rig();
    await stored(r, KEY_X);
    const download = r.storage.createDownloadUrl({ key: KEY_X, filename: 'a.pdf', ttlSeconds: DOWNLOAD_TTL });
    const token = tokenOf(download.url);

    for (const bad of [tamper(token, Math.floor(token.length / 2)), token.slice(0, -4), 'nonsense']) {
      const response = await r.app.fetch(new Request(withToken(download.url, bad)));
      expect(response.headers.get('content-disposition')).toBeNull();
      await expectError(response, 403, 'FORBIDDEN');
    }
  });
});

// --- AC-4: size and write-once ---------------------------------------------------------------------------------------------

describe('files/AC-4: the size from the token and write-once', () => {
  test('files/AC-4: a body larger than N gives 413 PAYLOAD_TOO_LARGE and the object does not exist', async () => {
    const r = rig();
    const signed = r.storage.createUploadUrl(upload(KEY_X, SIZE));

    const response = await r.app.fetch(putRequest(signed, bytes(SIZE + 1)));

    await expectError(response, 413, 'PAYLOAD_TOO_LARGE');
    expect(await r.storage.stat(KEY_X)).toBeNull();
    expect(filesIn(r.dir)).toStrictEqual([]);
  });

  test('files/AC-4: a much larger body (a kilobyte at N = 16) also gives 413 and leaves nothing behind', async () => {
    const r = rig();
    const signed = r.storage.createUploadUrl(upload(KEY_X, SIZE));

    const response = await r.app.fetch(putRequest(signed, bytes(1024)));

    await expectError(response, 413, 'PAYLOAD_TOO_LARGE');
    expect(filesIn(r.dir)).toStrictEqual([]);
  });

  test('files/AC-4: a body of exactly N bytes succeeds and the object has that size and that type', async () => {
    const r = rig();
    const signed = r.storage.createUploadUrl(upload(KEY_X, SIZE));

    const response = await r.app.fetch(putRequest(signed, bytes(SIZE)));

    expect(response.ok).toBe(true);
    expect(await r.storage.stat(KEY_X)).toStrictEqual({ sizeBytes: SIZE, contentType: PDF });
  });

  test('files/AC-4: a body smaller than N does not make the object (rename only at the exact size)', async () => {
    const r = rig();
    const signed = r.storage.createUploadUrl(upload(KEY_X, SIZE));

    const response = await r.app.fetch(putRequest(signed, bytes(SIZE - 1)));

    expect(response.ok).toBe(false);
    expect(await r.storage.stat(KEY_X)).toBeNull();
    expect(filesIn(r.dir)).toStrictEqual([]);
  });

  test('files/AC-4: a second upload to an existing object gives 409 ALREADY_EXISTS and the content stays the same', async () => {
    const r = rig();
    const first = r.storage.createUploadUrl(upload(KEY_X, SIZE));
    expect((await r.app.fetch(putRequest(first, bytes(SIZE, 1)))).ok).toBe(true);
    const second = r.storage.createUploadUrl(upload(KEY_X, SIZE));

    const response = await r.app.fetch(putRequest(second, bytes(SIZE, 2)));

    await expectError(response, 409, 'ALREADY_EXISTS');
    const download = r.storage.createDownloadUrl({ key: KEY_X, filename: 'a.pdf', ttlSeconds: DOWNLOAD_TTL });
    const content = new Uint8Array(await (await r.app.fetch(new Request(download.url))).arrayBuffer());
    expect(content).toStrictEqual(bytes(SIZE, 1));
  });

  test('files/AC-4: using the same URL a second time gives 409 and leaves the content unchanged', async () => {
    const r = rig();
    const signed = r.storage.createUploadUrl(upload(KEY_X, SIZE));
    expect((await r.app.fetch(putRequest(signed, bytes(SIZE, 1)))).ok).toBe(true);

    const response = await r.app.fetch(putRequest(signed, bytes(SIZE, 2)));

    await expectError(response, 409, 'ALREADY_EXISTS');
    expect(await r.storage.stat(KEY_X)).toStrictEqual({ sizeBytes: SIZE, contentType: PDF });
  });

  test('files/AC-4: after delete the key is free again and a new upload succeeds (write-once applies per object)', async () => {
    const r = rig();
    expect((await r.app.fetch(putRequest(r.storage.createUploadUrl(upload(KEY_X)), bytes(SIZE)))).ok).toBe(true);
    await r.storage.delete(KEY_X);

    const response = await r.app.fetch(putRequest(r.storage.createUploadUrl(upload(KEY_X)), bytes(SIZE)));

    expect(response.ok).toBe(true);
  });

  test('files/AC-4: race test, two concurrent PUTs on one key give exactly one 201 and one 409 and the content is that of the winner', async () => {
    const r = rig();
    const eerste = putRequest(r.storage.createUploadUrl(upload(KEY_X)), bytes(SIZE, 1));
    const tweede = putRequest(r.storage.createUploadUrl(upload(KEY_X)), bytes(SIZE, 2));

    const [a, b] = await Promise.all([r.app.fetch(eerste), r.app.fetch(tweede)]);

    expect([a.status, b.status].toSorted((x, y) => x - y)).toStrictEqual([201, 409]);
    const winnaar = a.status === 201 ? 1 : 2;
    const verliezer = a.status === 201 ? b : a;
    await expectError(verliezer, 409, 'ALREADY_EXISTS');
    const download = r.storage.createDownloadUrl({ key: KEY_X, filename: 'a.pdf', ttlSeconds: DOWNLOAD_TTL });
    const content = new Uint8Array(await (await r.app.fetch(new Request(download.url))).arrayBuffer());
    expect(content).toStrictEqual(bytes(SIZE, winnaar));
    // No temporary file from the loser: as many files as after one ordinary upload.
    const basis = rig();
    await basis.app.fetch(putRequest(basis.storage.createUploadUrl(upload(KEY_X)), bytes(SIZE)));
    expect(filesIn(r.dir)).toHaveLength(filesIn(basis.dir).length);
  });

  test('files/AC-4: an upload larger than MAX_BODY_BYTES succeeds via createApp (R-EXC-06: bodyLimit does not apply to the dev route)', async () => {
    const r = rig();
    const size = MAX_BODY_BYTES + 1;
    const signed = r.storage.createUploadUrl(upload(KEY_X, size));

    const response = await r.app.fetch(putRequest(signed, bytes(size, 5)));

    expect(response.status).toBe(201);
    expect(await r.storage.stat(KEY_X)).toStrictEqual({ sizeBytes: size, contentType: PDF });
  });
});

// --- AC-33: a token that expires while the body comes in ----------------------------------------------------------------------

describe('files/AC-33: a token that expires while the body comes in', () => {
  // A body that delivers one full chunk (exactly the signed size) and then, just before the end of the stream, moves
  // the clock past the end of the token: at the start of the PUT the token was still valid.
  function expiringBody(r: Rig): ReadableStream<Uint8Array> {
    let step = 0;
    return new ReadableStream<Uint8Array>({
      pull(controller) {
        step += 1;
        if (step === 1) {
          controller.enqueue(bytes(SIZE));
          return;
        }
        r.advance((UPLOAD_TTL + 1) * 1000);
        controller.close();
      },
    });
  }

  test('files/AC-33: if the token expires during the body, then 403 FORBIDDEN, no object and an empty temporary directory', async () => {
    const r = rig();
    const signed = r.storage.createUploadUrl(upload(KEY_X, SIZE));
    const headers = new Headers({ 'content-type': PDF });

    const response = await r.app.fetch(
      new Request(signed.url, { method: signed.method, headers, body: expiringBody(r), duplex: 'half' }),
    );

    await expectError(response, 403, 'FORBIDDEN');
    expect(await r.storage.stat(KEY_X)).toBeNull();
    expect(readdirSync(path.join(r.dir, '.tmp'))).toStrictEqual([]);
    expect(filesIn(r.dir)).toStrictEqual([]);
  });

  test('files/AC-33: if the token stays valid until the end of the body, the same PUT succeeds (check on the test itself)', async () => {
    const r = rig();
    const signed = r.storage.createUploadUrl(upload(KEY_X, SIZE));
    const headers = new Headers({ 'content-type': PDF });
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes(SIZE));
        controller.close();
      },
    });

    const response = await r.app.fetch(
      new Request(signed.url, { method: signed.method, headers, body, duplex: 'half' }),
    );

    expect(response.status).toBe(201);
    expect(await r.storage.stat(KEY_X)).toStrictEqual({ sizeBytes: SIZE, contentType: PDF });
  });
});

// --- stat: read errors are not "missing" ------------------------------------------------------------------------------------

describe('files/AC-1: stat on the local adapter', () => {
  async function storedObject(r: Rig): Promise<{ typeFile: string; objectDir: string }> {
    expect((await r.app.fetch(putRequest(r.storage.createUploadUrl(upload(KEY_X)), bytes(SIZE)))).ok).toBe(true);
    const typeFile = filesIn(r.dir).find((file) => readFileSync(file, 'utf8') === PDF);
    if (typeFile === undefined) throw new Error('the type file of the object was not found');
    return { typeFile, objectDir: path.dirname(typeFile) };
  }

  async function rejection(run: () => Promise<unknown>): Promise<unknown> {
    try {
      await run();
    } catch (error) {
      return error;
    }
    return undefined;
  }

  test('files/AC-1: a missing object gives null, also via createFileService', async () => {
    const r = rig();

    expect(await r.storage.stat(KEY_X)).toBeNull();
    expect(await createFileService(r.storage).stat(KEY_X)).toBeNull();
  });

  test('files/AC-1: a missing type file gives application/octet-stream with the size of the object', async () => {
    const r = rig();
    const { typeFile } = await storedObject(r);
    rmSync(typeFile);

    expect(await r.storage.stat(KEY_X)).toStrictEqual({ sizeBytes: SIZE, contentType: 'application/octet-stream' });
  });

  test('files/AC-1: a type file that is a directory (EISDIR) makes stat fail, and via createFileService that is STORAGE_UNAVAILABLE', async () => {
    const r = rig();
    const { typeFile } = await storedObject(r);
    rmSync(typeFile);
    mkdirSync(typeFile);

    expect(await rejection(() => r.storage.stat(KEY_X))).toBeInstanceOf(Error);
    const error = await rejection(() => createFileService(r.storage).stat(KEY_X));
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'STORAGE_UNAVAILABLE' });
  });

  test.skipIf(userInfo().uid === 0)(
    'files/AC-1: an unreadable object directory (chmod 000) makes stat fail and becomes STORAGE_UNAVAILABLE via createFileService',
    async () => {
      const r = rig();
      const { objectDir } = await storedObject(r);
      chmodSync(objectDir, 0o000);
      try {
        expect(await rejection(() => r.storage.stat(KEY_X))).toBeInstanceOf(Error);
        expect(await rejection(() => createFileService(r.storage).stat(KEY_X))).toMatchObject({
          code: 'STORAGE_UNAVAILABLE',
        });
      } finally {
        chmodSync(objectDir, 0o700);
      }
    },
  );
});
