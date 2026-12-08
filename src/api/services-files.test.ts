import { describe, expect, test, vi } from 'vitest';
import type { Auth, AuthGateway } from '#core/api/auth/index.ts';
import type { Tx, WithUser } from '#core/api/db/types.ts';
import { AppError } from '#core/api/errors.ts';
import type { FileService } from '#core/api/storage/index.ts';
import { unsafeCast } from '#core/shared/unsafe-cast.ts';
import { UserId } from '#core/shared/ids.ts';
import { FILE_LIMITS } from '#shared/limits.ts';
import { buildApp } from './app.ts';
import { createServices, type AppServices } from './services.ts';

// create-server/AC-13 (docs/template/specs/create-server.md): createServices(auth, { files }) puts the given service in
// services.files; without files a service without an adapter (STORAGE_UNAVAILABLE); buildApp with services.files = A
// and files.service = B makes GET /api/files use A. Without a database: a fake withUser and a fake AuthGateway with a
// session.
const auth = unsafeCast<Auth>({}, 'test: createServices bewaart auth alleen in closures, geen aanroep in deze test');

// An available stub: ensureAvailable records the call and throws its own error, so that the route stops before the
// database.
function stubService(name: string) {
  const ensureAvailable = vi.fn<() => void>(() => {
    throw new AppError('STORAGE_UNAVAILABLE', { cause: new Error(name) });
  });
  const service: FileService = {
    available: true,
    ensureAvailable,
    uploadOrigin: null,
    createUploadUrl: () => {
      throw new Error(name);
    },
    createDownloadUrl: () => {
      throw new Error(name);
    },
    stat: () => Promise.resolve(null),
    delete: () => Promise.resolve(),
  };
  return { service, ensureAvailable };
}

describe('create-server/AC-13: createServices en buildApp gebruiken de bestandsservice van de config', () => {
  test('create-server/AC-13: createServices(auth, { files: A }) geeft services.files === A', () => {
    const a = stubService('A');

    expect(createServices(auth, { files: a.service }).files).toBe(a.service);
  });

  test('create-server/AC-13: createServices(auth) geeft een service zonder adapter: ensureAvailable gooit STORAGE_UNAVAILABLE', () => {
    const { files } = createServices(auth);

    expect(files.available).toBe(false);
    expect(() => {
      files.ensureAvailable();
    }).toThrow(expect.objectContaining({ code: 'STORAGE_UNAVAILABLE' }));
  });

  test('create-server/AC-13: buildApp met services.files = A en files.service = B: GET /api/files gebruikt A, niet B', async () => {
    const a = stubService('A');
    const b = stubService('B');
    const gateway: AuthGateway = {
      handler: () => Promise.resolve(new Response(null, { status: 404 })),
      getSession: () =>
        Promise.resolve({
          session: {
            userId: UserId.parse('u-actor'),
            sessionId: 's1',
            sessionStrength: 'password',
            name: 'Test',
            email: 't@test.local',
          },
          setCookie: [],
        }),
    };
    const tx = unsafeCast<Tx>({}, 'test: de handler stopt in ensureAvailable, vóór elk gebruik van de tx');
    const withUser: WithUser = (_actor, work) => work(tx, { role: 'user' });
    const services: AppServices = createServices(auth, { files: a.service });
    const app = buildApp({
      appOrigin: 'https://app.example.test',
      auth: gateway,
      withUser,
      services,
      files: { service: b.service, limits: FILE_LIMITS },
    });

    const response = await app.fetch(new Request('http://localhost/api/files'));

    await response.body?.cancel();
    expect(a.ensureAvailable).toHaveBeenCalledTimes(1);
    expect(b.ensureAvailable).not.toHaveBeenCalled();
  });
});
