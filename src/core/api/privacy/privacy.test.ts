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

// Spec privacy, deel B: privacy/AC-6 (elke exporter krijgt de tx van het request en het ID van ctx.actor, uitvoer onder zijn
// naam in `app`, een exporter die gooit geeft INTERNAL_ERROR) en privacy/AC-7 (createApp weigert dubbele of ongeldige namen bij
// opstart). Zonder database: een nep-sessie en een nep-withUser met een herkenbare tx, en een testroute die alleen
// `ctx.privacy.exportForActor()` aanroept (de echte route draait ook app.export_me(); dat staat in test/api/me-export.int.test.ts).
afterEach(() => vi.restoreAllMocks());

const permissions = definePermissions(baseRoles, { 'notes:read': { roles: ['user', 'admin'] } });
const { defineContract } = createContracts(permissions);
const { defineRoute } = createRouteKit({ permissions, audit: defineAuditActions({}) });

const ACTOR = 'u-actor';
const TX = unsafeCast<Tx>(
  { herkenbaar: 'de tx van het request' },
  'test: een herkenbare nep-tx, nooit gebruikt als database',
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
  value: unknown = { naam: name },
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

describe('privacy/AC-6: exporters krijgen de tx van het request en het ID van ctx.actor', () => {
  test('privacy/AC-6: elke run krijgt precies (tx, ID van ctx.actor), ook als de client een ander ID probeert mee te sturen', async () => {
    const eerste = exporter('eerste');
    const tweede = exporter('tweede');
    const app = appWith([eerste, tweede]);

    const response = await get(app, { 'x-user-id': 'iemand-anders', 'x-actor': 'iemand-anders' });

    expect(response.status).toBe(200);
    expect(eerste.run).toHaveBeenCalledTimes(1);
    expect(tweede.run).toHaveBeenCalledTimes(1);
    expect(eerste.run).toHaveBeenCalledWith(TX, ACTOR);
    expect(tweede.run).toHaveBeenCalledWith(TX, ACTOR);
  });

  test('privacy/AC-6: de uitvoer van elke exporter staat onder zijn naam in app', async () => {
    const app = appWith([exporter('bestanden', [{ naam: 'a.pdf' }]), exporter('notities-2', { aantal: 3 })]);

    const response = await get(app);

    expect(response.status).toBe(200);
    expect(await response.json()).toStrictEqual({ bestanden: [{ naam: 'a.pdf' }], 'notities-2': { aantal: 3 } });
  });

  test('privacy/AC-6: zonder exporters is app een leeg object', async () => {
    const response = await get(appWith([]));

    expect(response.status).toBe(200);
    expect(await response.json()).toStrictEqual({});
  });

  test('privacy/AC-6: een exporter die gooit geeft INTERNAL_ERROR met alleen code en requestId; de fout lekt niet', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const geheim = 'geheim alice@example.com select * from users';
    const goed = exporter('goed');
    const stuk = exporter('stuk');
    stuk.run.mockRejectedValue(new Error(geheim));
    const app = appWith([goed, stuk]);

    const response = await get(app);
    const text = await response.text();

    expect(stuk.run).toHaveBeenCalledWith(TX, ACTOR);
    expect(response.status).toBe(500);
    expect(parseErrorBody(JSON.parse(text)).code).toBe('INTERNAL_ERROR');
    expect(text).not.toContain('alice');
    expect(text).not.toContain('goed');
  });
});

describe('privacy/AC-7: createApp weigert ongeldige exporternamen bij opstart', () => {
  const start =
    (...namen: string[]) =>
    () =>
      appWith(namen.map((naam) => exporter(naam)));

  test('privacy/AC-7: controle op de test zelf: geldige en verschillende namen starten', () => {
    expect(start('bestanden', 'notities-2', 'a', 'z9-9')).not.toThrow();
    expect(start()).not.toThrow();
  });

  test('privacy/AC-7: twee exporters met dezelfde naam: createApp gooit, met de naam in de melding', () => {
    expect(start('bestanden', 'bestanden')).toThrow('bestanden');
    expect(start('a', 'b', 'a')).toThrow('a');
  });

  test.each([
    ['hoofdletter', 'Bestanden'],
    ['begint met een cijfer', '1bestanden'],
    ['begint met een streep', '-bestanden'],
    ['underscore', 'mijn_bestanden'],
    ['spatie', 'mijn bestanden'],
    ['punt', 'mijn.bestanden'],
    ['leeg', ''],
    ['padscheiding', 'a/b'],
  ])('privacy/AC-7: een naam buiten [a-z][a-z0-9-]* (%s): createApp gooit', (_geval, naam) => {
    expect(start(naam)).toThrow();
  });

  test('privacy/AC-7: een geldige naam naast een ongeldige weigert nog steeds', () => {
    expect(start('bestanden', 'Fout')).toThrow();
  });
});
