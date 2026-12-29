import { afterAll, afterEach, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { buildApp } from '../../src/api/app.ts';
import { createServices } from '../../src/api/services.ts';
import { authGateway } from '../../src/core/api/auth/index.ts';
import { defineExporter } from '../../src/core/api/privacy/index.ts';
import { exportContract } from '../../src/core/shared/account/contracts.ts';
import { RATE_LIMIT_MAX } from '../../src/core/shared/limits.ts';
import { APP_ORIGIN, Browser } from '../auth/harness.ts';
import { createAccountTestApp, json } from './account-harness.ts';

// Export of one's own data (spec privacy, part B: privacy/AC-3, AC-4 and AC-8; format 2 of part D, AC-22), against the real database, Better Auth
// and Mailpit (`pnpm test:db`). Rows the routes cannot make themselves (mails, audit rows of another, an expired
// session) the test puts down as owner or as app_definer, like test/api/account-revoke.int.test.ts. Responses are read
// with local zod schemas: the test checks the behaviour, not the implementation.
const t = createAccountTestApp();
afterAll(async () => {
  await t.close();
});
afterEach(() => vi.restoreAllMocks());

const EXPORT = 'GET /api/me/export';

const exportBody = z.looseObject({
  format: z.literal(2),
  createdAt: z.string(),
  core: z.looseObject({
    account: z.looseObject({
      id: z.string(),
      name: z.string(),
      email: z.string(),
      createdAt: z.string(),
      role: z.string().nullable(),
    }),
    sessions: z.array(z.looseObject({ createdAt: z.string(), userAgent: z.string().nullable() })),
    mails: z.array(z.looseObject({ kind: z.string(), status: z.string(), createdAt: z.string() })),
    audit: z.array(
      z.looseObject({
        at: z.string(),
        action: z.string(),
        targetType: z.string(),
        targetId: z.string().nullable(),
        actor: z.enum(['self', 'other', 'system']),
        details: z.record(z.string(), z.unknown()),
      }),
    ),
  }),
  app: z.record(z.string(), z.unknown()),
});

const errorBody = z.object({ code: z.string(), requestId: z.string() }).strict();

interface Seeded {
  readonly userId: string;
  readonly email: string;
  readonly naam: string;
  readonly browser: Browser;
  readonly userAgents: readonly string[];
  readonly mailAddress: string;
}

// A user with an active and an expired session (with a recognisable raw user agent), two mails (one with another
// address in recipient) and an audit row of the system about this account.
async function seeded(label: string): Promise<Seeded> {
  const naam = `Export ${label}`;
  const account = await t.account('user', naam);
  const second = await t.signIn(account.email);
  expect(second.cookies.size).toBeGreaterThan(0);
  const sessions = await t.sessionsOf(account.userId);
  expect(sessions.length).toBeGreaterThanOrEqual(2);
  const userAgents = [`UA-${label}-actief/1.0`, `UA-${label}-verlopen/0.9`];
  const [actief, verlopen] = sessions;
  await t.authDb.query('update session set "userAgent" = $2 where token = $1', [actief?.token, userAgents[0]]);
  await t.authDb.query(
    `update session set "userAgent" = $2, "expiresAt" = now() - interval '30 days' where token = $1`,
    [verlopen?.token, userAgents[1]],
  );
  const mailAddress = `other-address-${label.toLowerCase()}@test.local`;
  await t.migrator.query(
    `insert into app.mail_outbox (kind, user_id, recipient) values ('core.invitation', $1, $2), ('core.password_reset', $1, null)`,
    [account.userId, mailAddress],
  );
  await auditAsDefiner([
    {
      actor: null,
      action: 'core.account.reinvite',
      target: account.userId,
      details: { sys: `secret-system-${label}` },
    },
  ]);
  return { ...account, naam, userAgents, mailAddress };
}

interface AuditSeed {
  readonly actor: string | null;
  readonly action: string;
  readonly target: string;
  readonly details: Record<string, unknown>;
}

// Like test/api/account-revoke.int.test.ts, but writing and with a commit (policy audit_log_definer_insert).
async function auditAsDefiner(rows: readonly AuditSeed[]): Promise<void> {
  const client = await t.migrator.connect();
  try {
    await client.query('begin');
    await client.query('set local role app_definer');
    for (const row of rows) {
      await client.query(
        `insert into app.audit_log (actor_id, action, target_type, target_id, details) values ($1, $2, 'account', $3, $4)`,
        [row.actor, row.action, row.target, JSON.stringify(row.details)],
      );
    }
    await client.query('commit');
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

async function exportOf(browser: Browser) {
  const response = await t.call(browser, EXPORT);
  expect(response.status).toBe(200);
  const text = await response.text();
  return { text, body: exportBody.parse(JSON.parse(text)) };
}

describe('GET /api/me/export: permissions (spec privacy, role matrix)', () => {
  test('privacy/AC-3: not signed in: 401 UNAUTHENTICATED', async () => {
    const response = await t.call(new Browser(t.app), EXPORT);

    expect([response.status, await json(response)]).toMatchObject([401, { code: 'UNAUTHENTICATED' }]);
  });

  test('privacy/AC-3: admin without MFA: 403 MFA_REQUIRED, even though app.use is a permission of the role', async () => {
    const admin = await t.account('admin', 'Admin Without MFA');

    const response = await t.call(admin.browser, EXPORT);

    expect([response.status, await json(response)]).toMatchObject([403, { code: 'MFA_REQUIRED' }]);
  });

  test('privacy/AC-3: admin with MFA: 200 with only the own data and role admin', async () => {
    const admin = await t.account('admin', 'Admin With MFA');
    await t.enableTotp(admin.browser);

    const { body } = await exportOf(admin.browser);

    expect(body.core.account).toMatchObject({ id: admin.userId, email: admin.email, role: 'admin' });
  });

  test('privacy/AC-3: an ID in the query is refused (input .strict()): 400 VALIDATION', async () => {
    const user = await t.account('user', 'Query User');

    const response = await t.call(user.browser, 'GET /api/me/export?userId=someone-else');

    expect([response.status, await json(response)]).toMatchObject([400, { code: 'VALIDATION' }]);
  });
});

describe('privacy/AC-3: the export of an ordinary user', () => {
  test('privacy/AC-3: account, role, every stored session (an expired one too) with time and user-agent, in the format of the contract', async () => {
    const a = await seeded('Ape');

    const { text, body } = await exportOf(a.browser);

    expect(exportContract.output.parse(JSON.parse(text))).toMatchObject({ format: 2 });
    expect(Number.isNaN(Date.parse(body.createdAt))).toBe(false);
    expect(body.core.account).toMatchObject({ id: a.userId, name: a.naam, email: a.email, role: 'user' });
    expect(Number.isNaN(Date.parse(body.core.account.createdAt))).toBe(false);
    expect(body.core.sessions.map((sessie) => sessie.userAgent).sort()).toStrictEqual([...a.userAgents].sort());
    for (const sessie of body.core.sessions) expect(Number.isNaN(Date.parse(sessie.createdAt))).toBe(false);
  });

  test('privacy/AC-3: no session token, password hash, TOTP secret, backup code or recipient in the response', async () => {
    const a = await seeded('Bear');
    const totpUri = await t.enableTotp(a.browser);
    const secret = new URL(totpUri).searchParams.get('secret') ?? '';
    const tokens = (await t.sessionsOf(a.userId)).map((sessie) => sessie.token);
    const stored = await t.authDb.query<{ password: string | null }>(
      `select password from account where "userId" = $1 and password is not null`,
      [a.userId],
    );
    const twoFactor = await t.authDb.query<{ secret: string; backupCodes: string }>(
      `select secret, "backupCodes" from "twoFactor" where "userId" = $1`,
      [a.userId],
    );
    expect(tokens.length).toBeGreaterThan(0);
    expect(stored.rows.length).toBeGreaterThan(0);
    expect(twoFactor.rows.length).toBe(1);

    const { text, body } = await exportOf(a.browser);

    const verboden = [
      ...tokens,
      ...stored.rows.map((row) => row.password ?? ''),
      ...twoFactor.rows.flatMap((row) => [row.secret, row.backupCodes]),
      secret,
      a.mailAddress,
    ].filter((waarde) => waarde !== '');
    for (const waarde of verboden) expect(text).not.toContain(waarde);
    for (const sleutel of ['token', 'password', 'secret', 'backupCodes', 'recipient', 'ipAddress']) {
      expect(text).not.toContain(`"${sleutel}"`);
    }
    expect(body.core.mails.map((mail) => mail.kind).sort()).toStrictEqual(['core.invitation', 'core.password_reset']);
  });

  test('privacy/AC-3: without mails and audit rows: empty lists, no error', async () => {
    const user = await t.account('user', 'New Account');

    const { body } = await exportOf(user.browser);

    expect(body.core.mails).toStrictEqual([]);
    // Only the role assignment at the creation of the account (core.role.assign, without actor).
    expect(body.core.audit.map((regel) => [regel.action, regel.actor])).toStrictEqual([['core.role.assign', 'system']]);
    expect(body.core.sessions.length).toBeGreaterThanOrEqual(1);
  });
});

describe('privacy/AC-4: two users, no row of the other', () => {
  test('privacy/AC-4: the export of A holds no session, mail or audit row of B', async () => {
    const a = await seeded('Dolphin');
    const b = await seeded('Squirrel');
    await auditAsDefiner([
      { actor: b.userId, action: 'core.account.block', target: a.userId, details: { door: b.userId } },
      { actor: a.userId, action: 'core.account.unblock', target: b.userId, details: {} },
      { actor: null, action: 'core.account.reset_link', target: b.userId, details: { sys: 'noise-about-b' } },
    ]);

    const exportA = await exportOf(a.browser);
    const exportB = await exportOf(b.browser);

    // The ID of B is in it only as targetId of A's own action (A unblocked B; privacy/AC-22), nowhere else.
    const metIdVanB = exportA.body.core.audit.filter((regel) => JSON.stringify(regel).includes(b.userId));
    expect(metIdVanB).toStrictEqual([
      expect.objectContaining({ action: 'core.account.unblock', actor: 'self', targetId: b.userId }),
    ]);
    expect(JSON.stringify({ ...exportA.body, core: { ...exportA.body.core, audit: [] } })).not.toContain(b.userId);
    for (const verboden of [b.email, b.naam, b.mailAddress, ...b.userAgents, 'secret-system-Squirrel']) {
      expect(exportA.text).not.toContain(verboden);
    }
    for (const verboden of [a.email, a.naam, a.mailAddress, ...a.userAgents, 'secret-system-Dolphin']) {
      expect(exportB.text).not.toContain(verboden);
    }
    expect(exportA.body.core.account.id).toBe(a.userId);
    expect(exportB.body.core.account.id).toBe(b.userId);
    expect(exportA.body.core.sessions).toHaveLength(2);
    expect(exportA.body.core.mails).toHaveLength(2);
  });

  test('privacy/AC-22 and privacy/AC-4: the row of B about A has actor other without the ID of B; the own action of A has actor self and its targetId', async () => {
    const a = await seeded('Pheasant');
    const b = await seeded('Chamois');
    await auditAsDefiner([
      { actor: b.userId, action: 'core.account.block', target: a.userId, details: { door: b.userId } },
      { actor: a.userId, action: 'core.account.unblock', target: b.userId, details: { why: 'own-reason' } },
    ]);

    const { body } = await exportOf(a.browser);

    const door = body.core.audit.find((regel) => regel.action === 'core.account.block');
    expect(door).toMatchObject({ actor: 'other', targetId: a.userId });
    // Exact: toMatchObject with an empty object accepts any details.
    expect(door?.details).toStrictEqual({});
    const zelf = body.core.audit.find((regel) => regel.action === 'core.account.unblock');
    expect(zelf).toMatchObject({ actor: 'self', targetId: b.userId });
    expect(zelf?.details).toStrictEqual({ why: 'own-reason' });
    const systeem = body.core.audit.find((regel) => regel.action === 'core.account.reinvite');
    expect(systeem).toMatchObject({ actor: 'system' });
    expect(systeem?.details).toStrictEqual({});
  });
});

describe('privacy/AC-8: an exporter with an output outside its schema', () => {
  // A separate app over the same auth, pool and database, with two exporters: a valid one and one that breaks its
  // schema.
  const GEHEIM = 'SECRET-OUTPUT-OF-EXPORTER';
  const geldig = defineExporter({
    name: 'geldig',
    output: z.object({ aantal: z.number() }).strict(),
    run: () => Promise.resolve({ aantal: 1 }),
  });
  const kapot = defineExporter({
    name: 'broken',
    output: z.object({ aantal: z.number() }).strict(),
    run: () => Promise.resolve(JSON.parse(`{"aantal": "${GEHEIM}"}`)),
  });
  const logged: unknown[] = [];

  function appWith(exporters: Parameters<typeof defineExporter>[0][]) {
    return buildApp({
      appOrigin: APP_ORIGIN,
      auth: authGateway(t.auth),
      withUser: t.withUser,
      services: createServices(t.auth),
      rateLimits: RATE_LIMIT_MAX,
      log: (entry) => logged.push(entry),
      privacy: { exporters, erasers: [] },
    });
  }

  async function asUser(app: ReturnType<typeof appWith>) {
    const user = await t.account('user', 'Broken Export');
    const browser = new Browser(app);
    for (const [name, value] of user.browser.cookies) browser.cookies.set(name, value);
    return browser;
  }

  test('privacy/AC-8: check of the setup: with only the valid exporter its output is under its name in app', async () => {
    const browser = await asUser(appWith([geldig]));

    const response = await browser.get('/api/me/export');

    expect(response.status).toBe(200);
    expect(exportBody.parse(await response.json()).app).toStrictEqual({ geldig: { aantal: 1 } });
  });

  test('privacy/AC-8: the route answers 500 INTERNAL_ERROR with only code and requestId, without the output in response or log', async () => {
    const spies = [
      vi.spyOn(console, 'error').mockImplementation(() => undefined),
      vi.spyOn(console, 'warn').mockImplementation(() => undefined),
      vi.spyOn(console, 'log').mockImplementation(() => undefined),
      vi.spyOn(console, 'info').mockImplementation(() => undefined),
    ];
    const browser = await asUser(appWith([geldig, kapot]));

    const response = await browser.get('/api/me/export');
    const text = await response.text();

    expect(response.status).toBe(500);
    expect(errorBody.parse(JSON.parse(text))).toMatchObject({ code: 'INTERNAL_ERROR' });
    expect(text).not.toContain(GEHEIM);
    expect(text).not.toContain('geldig');
    expect(JSON.stringify(logged)).not.toContain(GEHEIM);
    expect(JSON.stringify(spies.flatMap((spy) => spy.mock.calls))).not.toContain(GEHEIM);
  });
});
