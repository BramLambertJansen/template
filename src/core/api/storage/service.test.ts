import { describe, expect, test, vi } from 'vitest';
import { STORAGE_CALL_TIMEOUT_MS } from '../../shared/limits.ts';
import { AppError } from '../errors.ts';
import { defineFileStorage, type FileStorage } from './port.ts';
import { createFileService } from './service.ts';

// Spec files, AC-31 (key check): createFileService never calls the adapter with a key that does not match
// ^files/<uuid>$; that is a bug in the code (a plain Error), not a user error (no STORAGE_UNAVAILABLE).
// The route part of AC-31 (an :id that is not a uuid) is part B.

const UUID = '3f2b8c1e-5a4d-4e6f-9b7a-1c2d3e4f5a6b';
const GOED = `files/${UUID}`;

const FOUT = [
  ['a file name as key', 'report.pdf'],
  ['a path with ..', '../x'],
  ['a path with an escaped slash', `files/..%2Fx`],
  ['no uuid', 'files/abc'],
  ['an empty key', ''],
  ['only the prefix', 'files/'],
  ['another directory', `documents/${UUID}`],
  ['an extra path segment', `files/${UUID}/x`],
  ['a suffix', `files/${UUID}.pdf`],
  ['a prefix before the key', `x/files/${UUID}`],
  ['a leading slash', `/files/${UUID}`],
  ['a trailing newline', `files/${UUID}\n`],
  ['a uuid with a space', `files/${UUID} `],
] as const;

function adapter() {
  const spies = {
    createUploadUrl: vi.fn<FileStorage['createUploadUrl']>(() => ({
      url: 'https://opslag.test/up',
      method: 'PUT',
      headers: {},
    })),
    createDownloadUrl: vi.fn<FileStorage['createDownloadUrl']>(() => ({ url: 'https://opslag.test/down' })),
    stat: vi.fn<FileStorage['stat']>(() => Promise.resolve({ sizeBytes: 1, contentType: 'application/pdf' })),
    delete: vi.fn<FileStorage['delete']>(() => Promise.resolve()),
  };
  const storage = defineFileStorage({ ...spies, uploadOrigin: null });
  return { spies, service: createFileService(storage) };
}

// Every operation, called with a key; a synchronous throw also counts as a rejection (see `afgewezen`).
type Service = ReturnType<typeof adapter>['service'];
const BEWERKINGEN = [
  [
    'createUploadUrl',
    (s: Service, key: string) =>
      s.createUploadUrl({ key, contentType: 'application/pdf', sizeBytes: 1, ttlSeconds: 60 }),
  ],
  ['createDownloadUrl', (s: Service, key: string) => s.createDownloadUrl({ key, filename: 'a.pdf', ttlSeconds: 60 })],
  ['stat', (s: Service, key: string) => s.stat(key)],
  ['delete', (s: Service, key: string) => s.delete(key)],
] as const;

async function afgewezen(run: () => unknown): Promise<unknown> {
  try {
    await run();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe('files/AC-31: createFileService and a key outside ^files/<uuid>$', () => {
  describe.each(BEWERKINGEN)('%s', (naam, bewerking) => {
    test.each(FOUT)(
      `files/AC-31: ${naam} with %s throws a plain Error and does not call the adapter`,
      async (_, key) => {
        const { spies, service } = adapter();

        const error = await afgewezen(() => bewerking(service, key));

        expect(error).toBeInstanceOf(Error);
        expect(error).not.toBeInstanceOf(AppError);
        for (const spy of Object.values(spies)) expect(spy).not.toHaveBeenCalled();
      },
    );

    test(`files/AC-31: ${naam} with a valid key files/<uuid> does call the adapter (check on the test itself)`, async () => {
      const { spies, service } = adapter();

      const error = await afgewezen(() => bewerking(service, GOED));

      expect(error).toBeUndefined();
      expect(spies[naam]).toHaveBeenCalledTimes(1);
      expect(spies[naam].mock.calls[0]).toBeDefined();
    });
  });

  test('files/AC-31: the valid key goes unchanged to the adapter', async () => {
    const { spies, service } = adapter();

    await service.stat(GOED);
    await service.delete(GOED);

    expect(spies.stat).toHaveBeenCalledExactlyOnceWith(GOED);
    expect(spies.delete).toHaveBeenCalledExactlyOnceWith(GOED);
  });
});

// Every adapter error, a timeout and a missing adapter become STORAGE_UNAVAILABLE here, nowhere else.
function codeOf(error: unknown): string | undefined {
  return error instanceof AppError ? error.code : undefined;
}

function brokenService(options?: { timeoutMs?: number }) {
  const boom = () => {
    throw new Error('adapter broken');
  };
  const storage = defineFileStorage({
    createUploadUrl: boom,
    createDownloadUrl: boom,
    stat: () => Promise.reject(new Error('adapter broken')),
    delete: () => Promise.reject(new Error('adapter broken')),
    uploadOrigin: null,
  });
  return createFileService(storage, options);
}

describe('files/AC-31: every adapter error becomes STORAGE_UNAVAILABLE', () => {
  test.each(BEWERKINGEN)(
    'files/AC-31: %s with a failing adapter gives AppError STORAGE_UNAVAILABLE',
    async (_, bewerking) => {
      const error = await afgewezen(() => bewerking(brokenService(), GOED));

      expect(codeOf(error)).toBe('STORAGE_UNAVAILABLE');
    },
  );

  test('files/AC-31: the error message of the adapter does not leak into the error to the outside', async () => {
    const error = await afgewezen(() => brokenService().stat(GOED));

    expect(error).toBeInstanceOf(AppError);
    expect(error instanceof Error ? error.message : '').not.toContain('adapter broken');
  });
});

describe('files/AC-31: the time-out on stat', () => {
  const hangend = (options?: { timeoutMs?: number }) =>
    createFileService(
      defineFileStorage({
        createUploadUrl: () => ({ url: 'https://opslag.test/up', method: 'PUT', headers: {} }),
        createDownloadUrl: () => ({ url: 'https://opslag.test/down' }),
        stat: () => new Promise<never>(() => undefined),
        delete: () => Promise.resolve(),
        uploadOrigin: null,
      }),
      options,
    );

  test('files/AC-31: a stat that takes longer than timeoutMs gives STORAGE_UNAVAILABLE', async () => {
    const error = await afgewezen(() => hangend({ timeoutMs: 20 }).stat(GOED));

    expect(codeOf(error)).toBe('STORAGE_UNAVAILABLE');
  });

  test('files/AC-31: by default the time-out is STORAGE_CALL_TIMEOUT_MS (5000 ms)', async () => {
    vi.useFakeTimers();
    try {
      let result: unknown = 'pending';
      void afgewezen(() => hangend().stat(GOED)).then((error) => {
        result = error;
      });
      await vi.advanceTimersByTimeAsync(STORAGE_CALL_TIMEOUT_MS - 1);
      expect(result).toBe('pending');
      await vi.advanceTimersByTimeAsync(1);
      expect(codeOf(result)).toBe('STORAGE_UNAVAILABLE');
    } finally {
      vi.useRealTimers();
    }
  });

  test('files/AC-31: a stat within the time-out gives the result of the adapter', async () => {
    const { service } = adapter();

    await expect(service.stat(GOED)).resolves.toStrictEqual({ sizeBytes: 1, contentType: 'application/pdf' });
  });
});

describe('files/AC-31: without an adapter', () => {
  test('files/AC-31: available is false, ensureAvailable and every operation throw STORAGE_UNAVAILABLE', async () => {
    const service = createFileService(undefined);

    expect(service.available).toBe(false);
    expect(
      codeOf(
        await afgewezen(() => {
          service.ensureAvailable();
        }),
      ),
    ).toBe('STORAGE_UNAVAILABLE');
    for (const [, bewerking] of BEWERKINGEN) {
      expect(codeOf(await afgewezen(() => bewerking(service, GOED)))).toBe('STORAGE_UNAVAILABLE');
    }
  });

  test('files/AC-31: with an adapter available is true and ensureAvailable does not throw', () => {
    const { service } = adapter();

    expect(service.available).toBe(true);
    expect(() => {
      service.ensureAvailable();
    }).not.toThrow();
  });
});

test('files/AC-25: a hanging delete reports STORAGE_UNAVAILABLE at the storage deadline', async () => {
  vi.useFakeTimers();
  try {
    const { spies, service } = adapter();
    spies.delete.mockReturnValueOnce(new Promise<never>(() => undefined));
    const settled = vi.fn();
    void afgewezen(() => service.delete(GOED)).then(settled);
    await vi.advanceTimersByTimeAsync(STORAGE_CALL_TIMEOUT_MS - 1);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toHaveBeenCalledWith(expect.objectContaining({ code: 'STORAGE_UNAVAILABLE' }));
  } finally {
    vi.useRealTimers();
  }
});
