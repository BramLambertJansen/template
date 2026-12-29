import { randomUUID } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import type { FileStorage } from './port.ts';

// Only for test files: the contract test suite of the port (spec bestandsopslag, AC-1; ADR 0060 point 2). Every adapter
// from defineFileStorage runs it (pnpm check:storage-adapters demands that). The setup supplies the adapter, a fetch
// that executes a signed URL (locally: devRoute; with a provider the real HTTP call) and a clock that the suite can
// move. A refused request is a non-ok response or a fetch that throws (the local devRoute throws an AppError).

export interface ContractSetup {
  readonly storage: FileStorage;
  readonly fetch: (request: Request) => Promise<Response>;
  readonly advance: (ms: number) => void;
  readonly cleanup?: () => Promise<void>;
}

export interface ContractCase {
  readonly name: string;
  readonly run: () => Promise<void>;
}

const TYPE = 'application/pdf';
const TTL = 60;
const SIZE = 32;
const NAME = 'report café.pdf';

const content = (fill: number) => new Uint8Array(SIZE).fill(fill);
const newKey = () => `files/${randomUUID()}`;

// The outcome of a request: the response if it is ok, otherwise null (also if fetch throws).
async function attempt(setup: ContractSetup, request: Request): Promise<Response | null> {
  try {
    const response = await setup.fetch(request);
    return response.ok ? response : null;
  } catch {
    return null;
  }
}

function putRequest(setup: ContractSetup, key: string, body: Uint8Array): Request {
  const signed = setup.storage.createUploadUrl({ key, contentType: TYPE, sizeBytes: body.byteLength, ttlSeconds: TTL });
  return new Request(signed.url, { method: signed.method, headers: signed.headers, body });
}

function getRequest(setup: ContractSetup, key: string): Request {
  return new Request(setup.storage.createDownloadUrl({ key, filename: NAME, ttlSeconds: TTL }).url);
}

async function upload(setup: ContractSetup, key: string, fill = 1): Promise<void> {
  expect(await attempt(setup, putRequest(setup, key, content(fill))), 'upload within the time limit').not.toBeNull();
}

async function download(setup: ContractSetup, key: string): Promise<Uint8Array> {
  const response = await attempt(setup, getRequest(setup, key));
  expect(response, 'download within the time limit').not.toBeNull();
  return new Uint8Array((await response?.arrayBuffer()) ?? new ArrayBuffer(0));
}

const CASES: readonly (readonly [string, (setup: ContractSetup) => Promise<void>])[] = [
  [
    'upload and stat: the object has the signed size and the type',
    async (setup) => {
      const key = newKey();
      await upload(setup, key);
      expect(await setup.storage.stat(key)).toStrictEqual({ sizeBytes: SIZE, contentType: TYPE });
    },
  ],
  [
    'download: the content, Content-Disposition attachment with filename* and Content-Type application/octet-stream',
    async (setup) => {
      const key = newKey();
      await upload(setup, key, 3);
      const response = await attempt(setup, getRequest(setup, key));
      expect(response).not.toBeNull();
      const disposition = response?.headers.get('content-disposition') ?? '';
      expect(disposition.toLowerCase().startsWith('attachment')).toBe(true);
      expect(disposition).toContain(`filename*=UTF-8''${encodeURIComponent(NAME)}`);
      expect(response?.headers.get('content-type')).toBe('application/octet-stream');
      expect(new Uint8Array((await response?.arrayBuffer()) ?? new ArrayBuffer(0))).toStrictEqual(content(3));
    },
  ],
  [
    'delete is idempotent: afterwards stat gives null, a second delete and a delete without an object succeed',
    async (setup) => {
      const key = newKey();
      await upload(setup, key);
      await setup.storage.delete(key);
      expect(await setup.storage.stat(key)).toBeNull();
      await setup.storage.delete(key);
      await setup.storage.delete(newKey());
    },
  ],
  [
    'an expired upload URL is refused and writes nothing',
    async (setup) => {
      const key = newKey();
      const request = putRequest(setup, key, content(1));
      setup.advance((TTL + 1) * 1000);
      expect(await attempt(setup, request)).toBeNull();
      expect(await setup.storage.stat(key)).toBeNull();
    },
  ],
  [
    'an expired download URL is refused',
    async (setup) => {
      const key = newKey();
      await upload(setup, key);
      const request = getRequest(setup, key);
      setup.advance((TTL + 1) * 1000);
      expect(await attempt(setup, request)).toBeNull();
    },
  ],
  [
    'a second upload to the same key is refused and the content stays the same',
    async (setup) => {
      const key = newKey();
      await upload(setup, key, 1);
      expect(await attempt(setup, putRequest(setup, key, content(2)))).toBeNull();
      expect(await download(setup, key)).toStrictEqual(content(1));
    },
  ],
];

// The same cases as separate functions (like shellContractCases), so a test can prove that a broken adapter fails.
export function fileStorageContractCases(setup: () => Promise<ContractSetup>): readonly ContractCase[] {
  return CASES.map(([name, body]) => ({
    name,
    run: async () => {
      const ready = await setup();
      try {
        await body(ready);
      } finally {
        await ready.cleanup?.();
      }
    },
  }));
}

export function fileStorageContract(name: string, setup: () => Promise<ContractSetup>): void {
  describe(`fileStorageContract: ${name}`, () => {
    for (const testCase of fileStorageContractCases(setup)) test(testCase.name, testCase.run);
  });
}
