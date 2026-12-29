import { afterEach, describe, expect, test, vi, type Mock } from 'vitest';
import { z } from 'zod';
import { definePermissions } from '../../shared/can.ts';
import { createContracts } from '../../shared/contract.ts';
import { UserId } from '../../shared/ids.ts';
import { baseRoles } from '../../shared/roles.ts';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import type { AuthGateway } from '../auth/auth.ts';
import type { Tx, WithUser } from '../db/types.ts';
import { createApp } from '../http/create-app.ts';
import { parseErrorBody } from '../http/error-body.test-helper.ts';
import { createRouteKit } from '../route/kit.ts';
import { defineAuditActions } from '../../shared/audit.ts';
import { defineExporter, type Exporter } from './index.ts';

// Spec privacy, part B: privacy/AC-6 (every exporter gets the request's tx and the ID of ctx.actor, output under its
// name in `app`, an exporter that throws gives INTERNAL_ERROR) and privacy/AC-7 (createApp refuses duplicate or invalid
// names at startup). Without database: a fake session and a fake withUser with a recognisable tx, and a test route that
// only calls `ctx.privacy.exportForActor()` (the real route also runs app.kit_export_me(): test/api/me-export.int.test.ts).
afterEach(() => vi.restoreAllMocks());

const permissions = definePermissions(baseRoles, { 'notes:read': { roles: ['user', 'admin'] } });
const { defineContract } = createContracts(permissions);
const { defineRoute } = createRouteKit({ permissions, audit: defineAuditActions({}) });

const ACTOR = 'u-actor';
const TX = unsafeCast<Tx>(
  { herkenbaar: 'the tx of the request' },
  'test: a recognisable fake tx, never used as a database',
);

const auth: AuthGateway = {
  handler: () => Promise.resolve(new Response(null, { status: 404 })),
  getSession: () =>
    Promise.resolve({
      session: {
        userId: UserId.parse(ACTOR),
        sessionId: 's1',
        sessionStrength: 'password',
        name: 'Test',
        email: 't@test.local',
      },
      setCookie: [],
    }),
};

const withUser: WithUser = (_actor, work) => work(TX, { role: 'user' });

const exportTest = defineRoute(
  defineContract({
    method: 'GET',
    path: '/export-test',
    input: z.object({}).strict(),
    output: z.record(z.string(), z.unknown()),
    permission: 'notes:read',
  }),
  ({ privacy }) => privacy.exportForActor(),
);

function exporter(
  name: string,
  value: unknown = { name: name },
): Exporter<unknown> & { readonly run: Mock<(tx: Tx, userId: string) => Promise<unknown>> } {
  const run = vi.fn<(tx: Tx, userId: string) => Promise<unknown>>(() => Promise.resolve(value));
  return { ...defineExporter({ name, output: z.unknown(), run }), run };
}

function appWith(exporters: readonly Exporter<unknown>[]) {
  return createApp({
    appOrigin: 'http://localhost:5173',
    auth,
    withUser,
    routes: [exportTest],
    privacy: { exporters, erasers: [] },
  });
}

const get = (app: ReturnType<typeof appWith>, headers: Record<string, string> = {}) =>
  app.fetch(new Request('http://localhost/api/export-test', { method: 'GET', headers }));

describe('privacy/AC-6: exporters get the tx of the request and the ID of ctx.actor', () => {
  test('privacy/AC-6: every run gets exactly (tx, ID of ctx.actor), even if the client tries to send another ID', async () => {
    const first = exporter('first');
    const second = exporter('second');
    const app = appWith([first, second]);

    const response = await get(app, { 'x-user-id': 'someone-else', 'x-actor': 'someone-else' });

    expect(response.status).toBe(200);
    expect(first.run).toHaveBeenCalledTimes(1);
    expect(second.run).toHaveBeenCalledTimes(1);
    expect(first.run).toHaveBeenCalledWith(TX, ACTOR);
    expect(second.run).toHaveBeenCalledWith(TX, ACTOR);
  });

  test('privacy/AC-6: the output of every exporter is under its name in app', async () => {
    const app = appWith([exporter('bestanden', [{ name: 'a.pdf' }]), exporter('notes-2', { aantal: 3 })]);

    const response = await get(app);

    expect(response.status).toBe(200);
    expect(await response.json()).toStrictEqual({ bestanden: [{ name: 'a.pdf' }], 'notes-2': { aantal: 3 } });
  });

  test('privacy/AC-6: without exporters app is an empty object', async () => {
    const response = await get(appWith([]));

    expect(response.status).toBe(200);
    expect(await response.json()).toStrictEqual({});
  });

  test('privacy/AC-6: an exporter that throws gives INTERNAL_ERROR with only code and requestId; the error does not leak', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const secret = 'secret alice@example.com select * from users';
    const good = exporter('good');
    const broken = exporter('broken');
    broken.run.mockRejectedValue(new Error(secret));
    const app = appWith([good, broken]);

    const response = await get(app);
    const text = await response.text();

    expect(broken.run).toHaveBeenCalledWith(TX, ACTOR);
    expect(response.status).toBe(500);
    expect(parseErrorBody(JSON.parse(text)).code).toBe('INTERNAL_ERROR');
    expect(text).not.toContain('alice');
    expect(text).not.toContain('good');
  });
});

describe('privacy/AC-7: createApp refuses invalid exporter names at startup', () => {
  const start =
    (...names: string[]) =>
    () =>
      appWith(names.map((name) => exporter(name)));

  test('privacy/AC-7: check on the test itself: valid and distinct names start', () => {
    expect(start('files', 'notes-2', 'a', 'z9-9')).not.toThrow();
    expect(start()).not.toThrow();
  });

  test('privacy/AC-7: two exporters with the same name: createApp throws, with the name in the message', () => {
    expect(start('files', 'files')).toThrow('files');
    expect(start('a', 'b', 'a')).toThrow('a');
  });

  test.each([
    ['capital letter', 'Files'],
    ['starts with a digit', '1files'],
    ['starts with a hyphen', '-files'],
    ['underscore', 'my_files'],
    ['space', 'my files'],
    ['dot', 'my.files'],
    ['empty', ''],
    ['path separator', 'a/b'],
  ])('privacy/AC-7: a name outside [a-z][a-z0-9-]* (%s): createApp throws', (_case, name) => {
    expect(start(name)).toThrow();
  });

  test('privacy/AC-7: a valid name next to an invalid one is still refused', () => {
    expect(start('files', 'Wrong')).toThrow();
  });
});
