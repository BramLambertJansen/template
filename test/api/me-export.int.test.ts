import { afterAll, afterEach, describe, expect, test, vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { buildApp } from '../../src/api/app.ts';
import { createServices } from '../../src/api/services.ts';
import { authGateway } from '../../src/core/api/auth/index.ts';
import { defineExporter } from '../../src/core/api/privacy/index.ts';
import { UserId } from '../../src/core/shared/ids.ts';
import { exportContract } from '../../src/shared/contracts/me.ts';
import { APP_ORIGIN, Browser } from '../auth/harness.ts';
import { createAccountTestApp, json } from './account-harness.ts';

// Export van de eigen gegevens (spec privacy, deel B: privacy/AC-3, AC-4 en AC-8), tegen de echte database, Better Auth en
// Mailpit (`pnpm test:db`). Rijen die de routes niet zelf kunnen maken (mails, auditregels van een ander, bestanden, een verlopen
// sessie) zet de test als eigenaar of als app_definer neer, zoals test/api/account-revoke.int.test.ts. Antwoorden worden met
// lokale zod-schema's gelezen: de test toetst het gedrag, niet de implementatie.
const t = createAccountTestApp();
afterAll(async () => {
  await t.close();
});
afterEach(() => vi.restoreAllMocks());

const EXPORT = 'GET /api/me/export';

const exportBody = z.looseObject({
  formaat: z.literal(1),
  gemaakt: z.string(),
  kern: z.looseObject({
    account: z.looseObject({
      id: z.string(),
      naam: z.string(),
      email: z.string(),
      aangemaakt: z.string(),
      rol: z.string().nullable(),
    }),
    sessies: z.array(z.looseObject({ aangemaakt: z.string(), userAgent: z.string().nullable() })),
    mails: z.array(z.looseObject({ soort: z.string(), status: z.string(), aangemaakt: z.string() })),
    audit: z.array(
      z.looseObject({
        tijd: z.string(),
        actie: z.string(),
        doeltype: z.string(),
        doelId: z.string().nullable(),
        actor: z.enum(['zelf', 'ander', 'systeem']),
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
  readonly filename: string;
  readonly mailAddress: string;
}

// Een gebruiker met een actieve en een verlopen sessie (met een herkenbare ruwe user-agent), twee mails (één met een ander
// adres in recipient), een bestand en een auditregel van het systeem over dit account.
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
  const mailAddress = `ander-adres-${label.toLowerCase()}@test.local`;
  await t.migrator.query(
    `insert into app.mail_outbox (kind, user_id, recipient) values ('core.invitation', $1, $2), ('core.password_reset', $1, null)`,
    [account.userId, mailAddress],
  );
  const filename = `export-${label.toLowerCase()}.pdf`;
  // Als de gebruiker zelf, met dezelfde kolommen als files.int.test.ts: public.files staat onder FORCE RLS en
  // app_authenticated mag alleen deze kolommen invoegen; daarna zet een update het bestand op ready.
  await t.withUser({ userId: UserId.parse(account.userId), sessionStrength: 'password' }, async (tx) => {
    await tx.execute(sql`insert into public.files (filename, content_type, size_bytes, upload_expires_at)
      values (${filename}, 'application/pdf', 2048, now() + interval '1 day')`);
    await tx.execute(sql`update public.files set status = 'ready', upload_expires_at = null, completed_at = now()
      where filename = ${filename}`);
  });
  await auditAsDefiner([
    {
      actor: null,
      action: 'core.account.reinvite',
      target: account.userId,
      details: { sys: `geheim-systeem-${label}` },
    },
  ]);
  return { ...account, naam, userAgents, filename, mailAddress };
}

interface AuditSeed {
  readonly actor: string | null;
  readonly action: string;
  readonly target: string;
  readonly details: Record<string, unknown>;
}

// Zoals test/api/account-revoke.int.test.ts, maar dan schrijvend en met commit (policy audit_log_definer_insert).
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

describe('GET /api/me/export: rechten (spec privacy, rollenmatrix)', () => {
  test('privacy/AC-3: niet ingelogd: 401 UNAUTHENTICATED', async () => {
    const response = await t.call(new Browser(t.app), EXPORT);

    expect([response.status, await json(response)]).toMatchObject([401, { code: 'UNAUTHENTICATED' }]);
  });

  test('privacy/AC-3: admin zonder MFA: 403 MFA_REQUIRED, ook al is app.use een permissie van de rol', async () => {
    const admin = await t.account('admin', 'Admin Zonder MFA');

    const response = await t.call(admin.browser, EXPORT);

    expect([response.status, await json(response)]).toMatchObject([403, { code: 'MFA_REQUIRED' }]);
  });

  test('privacy/AC-3: admin met MFA: 200 met alleen de eigen gegevens en rol admin', async () => {
    const admin = await t.account('admin', 'Admin Met MFA');
    await t.enableTotp(admin.browser);

    const { body } = await exportOf(admin.browser);

    expect(body.kern.account).toMatchObject({ id: admin.userId, email: admin.email, rol: 'admin' });
  });

  test('privacy/AC-3: een ID in de query wordt geweigerd (input .strict()): 400 VALIDATION', async () => {
    const user = await t.account('user', 'Query Gebruiker');

    const response = await t.call(user.browser, 'GET /api/me/export?userId=iemand-anders');

    expect([response.status, await json(response)]).toMatchObject([400, { code: 'VALIDATION' }]);
  });
});

describe('privacy/AC-3: de export van een gewone gebruiker', () => {
  test('privacy/AC-3: account, rol, elke bewaarde sessie (ook een verlopen) met tijd en user-agent, in het formaat van het contract', async () => {
    const a = await seeded('Aap');

    const { text, body } = await exportOf(a.browser);

    expect(exportContract.output.parse(JSON.parse(text))).toMatchObject({ formaat: 1 });
    expect(Number.isNaN(Date.parse(body.gemaakt))).toBe(false);
    expect(body.kern.account).toMatchObject({ id: a.userId, naam: a.naam, email: a.email, rol: 'user' });
    expect(Number.isNaN(Date.parse(body.kern.account.aangemaakt))).toBe(false);
    expect(body.kern.sessies.map((sessie) => sessie.userAgent).sort()).toStrictEqual([...a.userAgents].sort());
    for (const sessie of body.kern.sessies) expect(Number.isNaN(Date.parse(sessie.aangemaakt))).toBe(false);
  });

  test('privacy/AC-3: geen sessietoken, wachtwoordhash, TOTP-geheim, herstelcode of recipient in het antwoord', async () => {
    const a = await seeded('Beer');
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
    expect(body.kern.mails.map((mail) => mail.soort).sort()).toStrictEqual(['core.invitation', 'core.password_reset']);
  });

  test('privacy/AC-3: zonder mails, bestanden en auditregels: lege lijsten, geen fout', async () => {
    const user = await t.account('user', 'Nieuw Account');

    const { body } = await exportOf(user.browser);

    expect(body.kern.mails).toStrictEqual([]);
    // Alleen de rolkoppeling bij het aanmaken van het account (core.role.assign, zonder actor).
    expect(body.kern.audit.map((regel) => [regel.actie, regel.actor])).toStrictEqual([['core.role.assign', 'systeem']]);
    expect(body.kern.sessies.length).toBeGreaterThanOrEqual(1);
    expect(body.app['bestanden']).toStrictEqual([]);
  });

  test('privacy/AC-3: de template-exporter bestanden: naam, type, grootte, status en aangemaakt van het eigen bestand', async () => {
    const a = await seeded('Chimp');

    const { body } = await exportOf(a.browser);

    const bestanden = z
      .array(
        z.looseObject({
          naam: z.string(),
          type: z.string(),
          grootte: z.number(),
          status: z.string(),
          aangemaakt: z.string(),
        }),
      )
      .parse(body.app['bestanden']);
    expect(bestanden).toHaveLength(1);
    expect(bestanden[0]).toMatchObject({ naam: a.filename, type: 'application/pdf', grootte: 2048, status: 'ready' });
  });
});

describe('privacy/AC-4: twee gebruikers, geen rij van de ander', () => {
  test('privacy/AC-4: de export van A bevat geen sessie, mail, bestand of auditregel van B, ook niet in app.bestanden', async () => {
    const a = await seeded('Dolfijn');
    const b = await seeded('Eekhoorn');
    await auditAsDefiner([
      { actor: b.userId, action: 'core.account.block', target: a.userId, details: { door: b.userId } },
      { actor: a.userId, action: 'core.account.unblock', target: b.userId, details: {} },
      { actor: null, action: 'core.account.reset_link', target: b.userId, details: { sys: 'ruis-over-b' } },
    ]);

    const exportA = await exportOf(a.browser);
    const exportB = await exportOf(b.browser);

    // Het ID van B staat er alleen in als doelId van de eigen actie van A (A deblokkeerde B; privacy/AC-5), nergens anders.
    const metIdVanB = exportA.body.kern.audit.filter((regel) => JSON.stringify(regel).includes(b.userId));
    expect(metIdVanB).toStrictEqual([
      expect.objectContaining({ actie: 'core.account.unblock', actor: 'zelf', doelId: b.userId }),
    ]);
    expect(JSON.stringify({ ...exportA.body, kern: { ...exportA.body.kern, audit: [] } })).not.toContain(b.userId);
    for (const verboden of [b.email, b.naam, b.filename, b.mailAddress, ...b.userAgents, 'geheim-systeem-Eekhoorn']) {
      expect(exportA.text).not.toContain(verboden);
    }
    for (const verboden of [a.email, a.naam, a.filename, a.mailAddress, ...a.userAgents, 'geheim-systeem-Dolfijn']) {
      expect(exportB.text).not.toContain(verboden);
    }
    expect(exportA.body.kern.account.id).toBe(a.userId);
    expect(exportB.body.kern.account.id).toBe(b.userId);
    expect(exportA.body.kern.sessies).toHaveLength(2);
    expect(exportA.body.kern.mails).toHaveLength(2);
    const bestandenA = z.array(z.looseObject({ naam: z.string() })).parse(exportA.body.app['bestanden']);
    const bestandenB = z.array(z.looseObject({ naam: z.string() })).parse(exportB.body.app['bestanden']);
    expect(bestandenA.map((bestand) => bestand.naam)).toStrictEqual([a.filename]);
    expect(bestandenB.map((bestand) => bestand.naam)).toStrictEqual([b.filename]);
  });

  test('privacy/AC-4 en privacy/AC-5: de regel van B over A heeft actor ander zonder het ID van B; de eigen actie van A heeft actor zelf en zijn doelId', async () => {
    const a = await seeded('Fazant');
    const b = await seeded('Gems');
    await auditAsDefiner([
      { actor: b.userId, action: 'core.account.block', target: a.userId, details: { door: b.userId } },
      { actor: a.userId, action: 'core.account.unblock', target: b.userId, details: {} },
    ]);

    const { body } = await exportOf(a.browser);

    const door = body.kern.audit.find((regel) => regel.actie === 'core.account.block');
    expect(door).toMatchObject({ actor: 'ander', doelId: a.userId, details: {} });
    const zelf = body.kern.audit.find((regel) => regel.actie === 'core.account.unblock');
    expect(zelf).toMatchObject({ actor: 'zelf', doelId: b.userId });
    const systeem = body.kern.audit.find((regel) => regel.actie === 'core.account.reinvite');
    expect(systeem).toMatchObject({ actor: 'systeem', details: {} });
  });
});

describe('privacy/AC-8: een exporter met een uitvoer buiten zijn schema', () => {
  // Een eigen app over dezelfde auth, pool en database, met twee exporters: een geldige en een die tegen zijn schema ingaat.
  const GEHEIM = 'GEHEIME-UITVOER-VAN-EXPORTER';
  const geldig = defineExporter({
    name: 'geldig',
    output: z.object({ aantal: z.number() }).strict(),
    run: () => Promise.resolve({ aantal: 1 }),
  });
  const kapot = defineExporter({
    name: 'kapot',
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
      log: (entry) => logged.push(entry),
      privacy: { exporters, erasers: [] },
    });
  }

  async function asUser(app: ReturnType<typeof appWith>) {
    const user = await t.account('user', 'Kapotte Export');
    const browser = new Browser(app);
    for (const [name, value] of user.browser.cookies) browser.cookies.set(name, value);
    return browser;
  }

  test('privacy/AC-8: controle op de opzet: met alleen de geldige exporter staat zijn uitvoer onder zijn naam in app', async () => {
    const browser = await asUser(appWith([geldig]));

    const response = await browser.get('/api/me/export');

    expect(response.status).toBe(200);
    expect(exportBody.parse(await response.json()).app).toStrictEqual({ geldig: { aantal: 1 } });
  });

  test('privacy/AC-8: de route antwoordt 500 INTERNAL_ERROR met alleen code en requestId, zonder de uitvoer in antwoord of log', async () => {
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
