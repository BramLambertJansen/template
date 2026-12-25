import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';

// kit-app-parts/AC-31: the split of the security suite into a kit part and an app part loses and changes no row. The
// rows of the template before the split, written out by hand. This file stays in the template: an app has other rows.
// Unit test: fixtures.ts reads APP_ORIGIN on load, so stub first and then import dynamically.

let fixtures: typeof import('./fixtures.ts');
let suite: typeof import('./resources.ts');
beforeAll(async () => {
  vi.stubEnv('APP_ORIGIN', 'http://localhost:5173');
  fixtures = await import('./fixtures.ts');
  suite = await import('./resources.ts');
});
afterAll(() => {
  vi.unstubAllEnvs();
});

const ownAccount = { scope: 'eigen-account' };
const admin = { scope: 'admin' };
const files = (actie: string) => ({ scope: 'eigenaar', resource: 'files', actie });
const pdf = (filename: string) => ({ filename, contentType: 'application/pdf', sizeBytes: 1024 });

const FILES = {
  tabel: 'public.files',
  sample: {
    create: pdf('securitytest-a.pdf'),
    createTweede: pdf('securitytest-b%_.pdf'),
    spoof: pdf('securitytest-spoof.pdf'),
    update: {},
    updateRij: { status: 'ready' },
    rij: {
      filename: 'securitytest-row.pdf',
      content_type: 'application/pdf',
      size_bytes: 1024,
      upload_expires_at: '2999-01-01T00:00:00.000Z',
    },
  },
  lijst: 'GET /files',
};

describe('the joined security suite of the template', () => {
  test('kit-app-parts/AC-31: the oracle and the MFA roles are those of before the split', () => {
    expect(fixtures.PERMISSIE_ORACLE).toStrictEqual({
      'app.use': ['user', 'admin'],
      'me:read': ['user', 'admin'],
      'me:update': ['user', 'admin'],
      'accounts:read': ['admin'],
      'accounts:invite': ['admin'],
      'accounts:manage': ['admin'],
      'design-system:read': ['admin'],
      'files:read': ['user', 'admin'],
      'files:write': ['user', 'admin'],
    });
    expect(fixtures.MFA_ROLLEN).toStrictEqual(['admin']);
  });

  test('kit-app-parts/AC-31: the route classes are those of before the split', () => {
    expect(suite.routeClassificatie).toStrictEqual({
      'GET /me': ownAccount,
      'PATCH /me': ownAccount,
      'GET /me/sessions': ownAccount,
      'DELETE /me/sessions/:id': ownAccount,
      'POST /me/sessions/revoke-others': ownAccount,
      'POST /me/email/bevestigen': ownAccount,
      'GET /me/export': ownAccount,
      'GET /accounts': admin,
      'POST /accounts/invite': admin,
      'POST /accounts/:id/reinvite': admin,
      'DELETE /accounts/:id/invitation': admin,
      'POST /accounts/:id/reset-link': admin,
      'POST /accounts/:id/block': admin,
      'POST /accounts/:id/unblock': admin,
      'POST /accounts/:id/deactivate': admin,
      'POST /accounts/:id/activate': admin,
      'DELETE /accounts/:id': admin,
      'POST /files': files('create'),
      'GET /files': files('list'),
      'GET /files/:id/download': files('read'),
      'POST /files/:id/complete': files('update'),
      'DELETE /files/:id': files('delete'),
    });
  });

  test('kit-app-parts/AC-31: the resources and the samples are those of before the split', () => {
    const anyFunction: unknown = expect.any(Function);
    const withAfterStep = { ...FILES, afronden: anyFunction };
    const probes = {
      tabel: 'public.security_probes',
      sample: {
        create: { label: 'securitytest-a' },
        createTweede: { label: 'securitytest-b%_' },
        spoof: { label: 'securitytest-spoof' },
        update: { label: 'securitytest-changed' },
      },
      lijst: 'GET /probes',
    };
    const generated = {
      tabel: 'public.security_probes_gen',
      sample: {
        create: { label: 'securitytest-gen-a' },
        createTweede: { label: 'securitytest-gen-b%_' },
        spoof: { label: 'securitytest-gen-spoof' },
      },
      lijst: 'GET /probes-gen',
    };

    expect(suite.resources).toStrictEqual({ files: withAfterStep, security_probes: probes });
    expect(suite.generatorProbeResources).toStrictEqual({ files: withAfterStep, security_probes_gen: generated });
    expect(suite.routeSamples).toStrictEqual({ 'POST /files': { params: {}, invoer: pdf('securitytest.pdf') } });
  });
});
