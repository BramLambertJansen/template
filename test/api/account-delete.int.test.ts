import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, expectTypeOf, test, vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { buildApp } from '../../src/api/app.ts';
import { createServices } from '../../src/api/services.ts';
import { authGateway } from '../../src/core/api/auth/index.ts';
import { createWithUser } from '../../src/core/api/db/testing.ts';
import {
  createPrivacy,
  defineEraser,
  type PrivacyConfig,
  type PrivacyContext,
} from '../../src/core/api/privacy/index.ts';
import { UserId } from '../../src/core/shared/ids.ts';
import { MAX_ID_LENGTH } from '../../src/core/shared/limits.ts';
import { APP_ORIGIN, Browser, required } from '../auth/harness.ts';
import { createAccountTestApp, json } from './account-harness.ts';

// Account verwijderen (spec privacy, deel C: privacy/AC-11 t/m AC-16 en AC-19, en files/AC-28 voor de wachtrij) tegen de echte
// database en Better Auth (`pnpm test:db`). De databasefunctie app.delete_account bestaat pas na de bouw (nieuwe migratie): tot
// dan falen deze tests op een assertie of op de stub NOT_IMPLEMENTED. Rijen die de routes niet zelf kunnen maken (verificatierijen,
// mails, bestanden) zet de test als eigenaar of als de gebruiker zelf neer, zoals test/api/me-export.int.test.ts. Antwoorden worden
// met lokale zod-schema's gelezen: de test toetst het gedrag, niet de implementatie.
const t = createAccountTestApp();
const racePool = new pg.Pool({
  connectionString: required('DATABASE_URL'),
  max: 3,
  application_name: 'account-delete-race',
});
const raceWithUser = createWithUser(racePool);

// Een verwijderaar van de testfixture (spec privacy, "Registratie (core)"): een tabel zonder foreign key naar better_auth."user"
// en een definer-functie van app_definer die zelf app.is_mfa_admin() eist en weigert zolang het account nog bestaat. Schema app,
// want app_definer heeft daar CREATE (zoals de functies van de migraties); alles wordt in afterAll opgeruimd.
const FIXTURE_TABLE = 'app.privacy_erase_fixture';
const FIXTURE_FN = 'app.privacy_erase_fixture_rows';

async function dropFixture(): Promise<void> {
  await t.migrator.query(`drop function if exists ${FIXTURE_FN}(text)`);
  await t.migrator.query(`drop table if exists ${FIXTURE_TABLE}`);
}

async function createFixture(): Promise<void> {
  await dropFixture();
  await t.migrator.query(`create table ${FIXTURE_TABLE} (id bigserial primary key, subject text not null)`);
  await t.migrator.query(`alter table ${FIXTURE_TABLE} enable row level security`);
  await t.migrator.query(`grant select, delete on ${FIXTURE_TABLE} to app_definer`);
  await t.migrator.query(
    `create policy privacy_erase_fixture_definer_all on ${FIXTURE_TABLE} for all to app_definer using (true) with check (true)`,
  );
  await t.migrator.query(`create function ${FIXTURE_FN}(p_user_id text) returns void
    language plpgsql security definer set search_path = '' as $$
    begin
      if not app.is_mfa_admin() then
        raise exception 'FORBIDDEN' using errcode = '42501';
      end if;
      if exists (select 1 from better_auth."user" u where u.id = p_user_id) then
        raise exception 'ACCOUNT_EXISTS';
      end if;
      delete from ${FIXTURE_TABLE} where subject = p_user_id;
    end $$`);
  await t.migrator.query(`alter function ${FIXTURE_FN}(text) owner to app_definer`);
  await t.migrator.query(`revoke all on function ${FIXTURE_FN}(text) from public`);
  await t.migrator.query(`grant execute on function ${FIXTURE_FN}(text) to app_authenticated`);
}

beforeAll(createFixture);
afterAll(async () => {
  await dropFixture();
  await Promise.all([t.close(), racePool.end()]);
});
afterEach(() => vi.restoreAllMocks());

const count = z.object({ n: z.number() });

async function mfaAdmin(name = 'Beheerder') {
  const admin = await t.account('admin', name);
  await t.enableTotp(admin.browser);
  return admin;
}

const DELETE = (id: string) => `DELETE /api/accounts/${id}`;

async function userExists(id: string): Promise<boolean> {
  const { rows } = await t.migrator.query('select 1 from better_auth."user" where id = $1', [id]);
  return rows.length === 1;
}

// Rijen in een tabel onder (geforceerde) RLS als eigenaar tellen: binnen een transactie die terugdraait gaat FORCE tijdelijk uit.
async function countRows(table: string, column: string, value: string): Promise<number> {
  const client = await t.migrator.connect();
  try {
    await client.query('begin');
    await client.query(`alter table ${table} no force row level security`);
    const { rows } = await client.query(`select count(*)::int as n from ${table} where ${column} = $1`, [value]);
    return count.parse(rows[0]).n;
  } finally {
    await client.query('rollback').catch(() => undefined);
    client.release();
  }
}

// Alles wat bij een account hoort, per tabel geteld.
async function rowsOf(id: string) {
  const authCount = async (table: string, column: string) =>
    count.parse(
      (await t.migrator.query(`select count(*)::int as n from better_auth."${table}" where "${column}" = $1`, [id]))
        .rows[0],
    ).n;
  return {
    user: await authCount('user', 'id'),
    session: await authCount('session', 'userId'),
    account: await authCount('account', 'userId'),
    twoFactor: await authCount('twoFactor', 'userId'),
    verification: count.parse(
      (
        await t.migrator.query(
          `select count(*)::int as n from better_auth.verification
           where value = $1 or (value like '{%' and (value::jsonb ->> 'userId') = $1)`,
          [id],
        )
      ).rows[0],
    ).n,
    roles: await countRows('public.user_roles', 'user_id', id),
    files: await countRows('public.files', 'owner_id', id),
    mails: await countRows('app.mail_outbox', 'user_id', id),
    fixture: count.parse(
      (await t.migrator.query(`select count(*)::int as n from ${FIXTURE_TABLE} where subject = $1`, [id])).rows[0],
    ).n,
  };
}

const auditRow = z.object({
  action: z.string(),
  actor_id: z.string().nullable(),
  target_type: z.string().nullable(),
  target_id: z.string().nullable(),
  details: z.record(z.string(), z.unknown()),
});

// Als app_definer lezen (policy audit_log_definer_select), zoals test/api/account-revoke.int.test.ts.
async function asDefiner(query: string, params: unknown[]): Promise<Record<string, unknown>[]> {
  const client = await t.migrator.connect();
  try {
    await client.query('begin');
    await client.query('set local role app_definer');
    const { rows } = await client.query<Record<string, unknown>>(query, params);
    return rows;
  } finally {
    await client.query('rollback').catch(() => undefined);
    client.release();
  }
}

async function auditRowsFor(requestId: string) {
  const rows = await asDefiner(
    'select action, actor_id, target_type, target_id, details from app.audit_log where request_id = $1 order by action',
    [requestId],
  );
  return rows.map((row) => auditRow.parse(row));
}

async function deleteAuditRows(id: string) {
  const rows = await asDefiner(
    `select action, actor_id, target_type, target_id, details from app.audit_log
     where action = 'core.account.delete' and target_id = $1`,
    [id],
  );
  return rows.map((row) => auditRow.parse(row));
}

async function queuedKeys(keys: readonly string[]): Promise<string[]> {
  const rows = await asDefiner(
    'select storage_key from app.file_deletions where storage_key = any($1) order by storage_key',
    [keys],
  );
  return rows.map((row) => z.object({ storage_key: z.string() }).parse(row).storage_key);
}

function requestIdOf(response: Response): string {
  const id = response.headers.get('x-request-id');
  if (id === null) throw new Error('geen X-Request-Id in de response');
  return id;
}

interface Target {
  readonly userId: string;
  readonly email: string;
  readonly browser: Browser;
  readonly keys: readonly string[];
  readonly other: { readonly userId: string };
}

// Een actief account met meerdere sessies, TOTP, rol user, twee bestanden (ready), twee mails, en verificatierijen van elke vorm uit
// stap 5 van de spec; plus een ander account met drie rijen die moeten blijven (niet-JSON-waarde, JSON-array, lifecycle van een ander).
async function seededTarget(label: string): Promise<Target> {
  const account = await t.account('user', `Doel ${label}`);
  const other = await t.account('user', `Ander ${label}`);
  await t.signIn(account.email);
  await t.enableTotp(account.browser);
  const filenames = [`wis-${label}-1.pdf`, `wis-${label}-2.pdf`];
  const keys: string[] = [];
  await t.withUser({ userId: UserId.parse(account.userId), sessionStrength: 'password' }, async (tx) => {
    for (const filename of filenames) {
      await tx.execute(sql`insert into public.files (filename, content_type, size_bytes, upload_expires_at)
        values (${filename}, 'application/pdf', 2048, now() + interval '1 day')`);
      await tx.execute(sql`update public.files set status = 'ready', upload_expires_at = null, completed_at = now()
        where filename = ${filename}`);
      const result = await tx.execute(sql`select storage_key from public.files where filename = ${filename}`);
      keys.push(
        ...z
          .array(z.object({ storage_key: z.string() }))
          .parse(result.rows)
          .map((row) => row.storage_key),
      );
    }
  });
  await t.migrator.query(
    `insert into app.mail_outbox (kind, user_id, recipient) values ('core.invitation', $1, null), ('core.password_reset', $1, null)`,
    [account.userId],
  );
  await t.migrator.query(`insert into ${FIXTURE_TABLE} (subject) values ($1)`, [account.userId]);
  const suffix = randomUUID();
  const rows: readonly [string, string][] = [
    [`reset-password:tok-${suffix}`, account.userId],
    [`2fa-challenge-${suffix}`, account.userId],
    [`lifecycle:2fa-challenge-${suffix}`, JSON.stringify({ userId: account.userId, sessionVersion: 1 })],
    [`blijft-niet-json-${suffix}`, `niet-json-waarde-${other.userId}`],
    [`blijft-array-${suffix}`, JSON.stringify([account.userId, 'userId'])],
    [`lifecycle:2fa-ander-${suffix}`, JSON.stringify({ userId: other.userId, sessionVersion: 1 })],
  ];
  for (const [identifier, value] of rows) {
    await t.authDb.query(
      `insert into verification (id, identifier, value, "expiresAt") values ($1, $2, $3, now() + interval '1 hour')`,
      [randomUUID(), identifier, value],
    );
  }
  return { ...account, keys, other: { userId: other.userId } };
}

describe('privacy/AC-11: een admin met MFA verwijdert een volledig account', () => {
  test('privacy/AC-11 en files/AC-28: geen rij van het account meer, de opslagsleutels in app.file_deletions, de rijen van een ander blijven, één auditregel', async () => {
    const admin = await mfaAdmin();
    const target = await seededTarget('Alles');
    const before = await rowsOf(target.userId);
    expect(before.session).toBeGreaterThanOrEqual(2);
    expect(before).toMatchObject({ user: 1, twoFactor: 1, roles: 1, files: 2, mails: 2, verification: 3, fixture: 1 });
    expect(before.account).toBeGreaterThanOrEqual(1);
    expect(target.keys).toHaveLength(2);
    expect(await queuedKeys(target.keys)).toStrictEqual([]);

    const response = await t.call(admin.browser, DELETE(target.userId));

    expect([response.status, await json(response)]).toStrictEqual([200, null]);
    expect(await rowsOf(target.userId)).toMatchObject({
      user: 0,
      session: 0,
      account: 0,
      twoFactor: 0,
      verification: 0,
      roles: 0,
      files: 0,
      mails: 0,
    });
    // files/AC-28: de sleutels staan via app.delete_account in de wachtrij (het opruimen door de taak bestaat nog niet).
    expect(await queuedKeys(target.keys)).toStrictEqual([...target.keys].sort());
    // Het andere account en zijn drie rijen (niet-JSON, JSON-array, lifecycle van een ander) blijven staan.
    expect(await userExists(target.other.userId)).toBe(true);
    const { rows } = await t.migrator.query(
      `select identifier from better_auth.verification where value = $1 or value like '%' || $2 || '%' order by identifier`,
      [`niet-json-waarde-${target.other.userId}`, target.other.userId],
    );
    expect(rows.map((row) => z.object({ identifier: z.string() }).parse(row).identifier)).toStrictEqual(
      expect.arrayContaining([
        expect.stringMatching(/^blijft-niet-json-/),
        expect.stringMatching(/^lifecycle:2fa-ander-/),
      ]),
    );
    const blijft = await t.migrator.query(
      `select identifier from better_auth.verification where identifier like 'blijft-%'`,
    );
    expect(blijft.rows.length).toBeGreaterThanOrEqual(2);
    // Precies één auditregel, het oude ID als doel, details leeg, in dezelfde request.
    expect(await auditRowsFor(requestIdOf(response))).toStrictEqual([
      {
        action: 'core.account.delete',
        actor_id: admin.userId,
        target_type: 'account',
        target_id: target.userId,
        details: {},
      },
    ]);
    expect(await deleteAuditRows(target.userId)).toHaveLength(1);
  });

  test('privacy/AC-11: een geblokkeerd account en een uitgenodigd account zijn ook te verwijderen (randgevallen)', async () => {
    const admin = await mfaAdmin();
    const blocked = await t.account('user', 'Geblokkeerd Doel');
    expect((await t.call(admin.browser, `POST /api/accounts/${blocked.userId}/block`, {})).status).toBe(200);

    const response = await t.call(admin.browser, DELETE(blocked.userId));

    expect([response.status, await json(response)]).toStrictEqual([200, null]);
    expect(await userExists(blocked.userId)).toBe(false);
    expect(await deleteAuditRows(blocked.userId)).toHaveLength(1);
  });
});

describe('privacy/AC-12: een open sessie van een verwijderd account', () => {
  test('privacy/AC-12: de sessie van het verwijderde account krijgt 401 UNAUTHENTICATED', async () => {
    const admin = await mfaAdmin();
    const user = await t.account('user', 'Open Sessie');
    expect((await user.browser.get('/api/me')).status).toBe(200);

    expect((await t.call(admin.browser, DELETE(user.userId))).status).toBe(200);

    const response = await user.browser.get('/api/me');
    expect([response.status, await json(response)]).toMatchObject([401, { code: 'UNAUTHENTICATED' }]);
  });

  test('privacy/AC-12 en randgeval: een tweede verwijdering van hetzelfde account (dubbele klik): 404 NOT_FOUND', async () => {
    const admin = await mfaAdmin();
    const user = await t.account('user', 'Dubbele Klik');
    expect((await t.call(admin.browser, DELETE(user.userId))).status).toBe(200);

    const response = await t.call(admin.browser, DELETE(user.userId));

    expect([response.status, await json(response)]).toMatchObject([404, { code: 'NOT_FOUND' }]);
  });
});

describe('privacy/AC-13: rechten en invoer', () => {
  test('privacy/AC-13: niet ingelogd: 401 UNAUTHENTICATED', async () => {
    const response = await t.call(new Browser(t.app), DELETE('x'));

    expect([response.status, await json(response)]).toMatchObject([401, { code: 'UNAUTHENTICATED' }]);
  });

  test('privacy/AC-13: user met een geldig ID: 403 FORBIDDEN, ook met TOTP; het account bestaat nog', async () => {
    const victim = await t.account('user', 'Slachtoffer Een');
    const user = await t.account('user', 'Gewone Gebruiker');
    await t.enableTotp(user.browser);

    const response = await t.call(user.browser, DELETE(victim.userId));

    expect([response.status, await json(response)]).toMatchObject([403, { code: 'FORBIDDEN' }]);
    expect(await userExists(victim.userId)).toBe(true);
    expect(await deleteAuditRows(victim.userId)).toStrictEqual([]);
  });

  test('privacy/AC-13: admin zonder MFA: 403 MFA_REQUIRED; het account bestaat nog', async () => {
    const victim = await t.account('user', 'Slachtoffer Twee');
    const zonderMfa = await t.account('admin', 'Zonder MFA');

    const response = await t.call(zonderMfa.browser, DELETE(victim.userId));

    expect([response.status, await json(response)]).toMatchObject([403, { code: 'MFA_REQUIRED' }]);
    expect(await userExists(victim.userId)).toBe(true);
    expect(await deleteAuditRows(victim.userId)).toStrictEqual([]);
  });

  test.each(['user', 'admin zonder MFA', 'admin met MFA'])(
    'privacy/AC-13: een ID langer dan MAX_ID_LENGTH geeft voor %s 400 VALIDATION (kitvolgorde: vóór de rolcontrole)',
    async (kind) => {
      const caller =
        kind === 'user'
          ? await t.account('user', 'Lang Id User')
          : kind === 'admin zonder MFA'
            ? await t.account('admin', 'Lang Id Zonder MFA')
            : await mfaAdmin('Lang Id Met MFA');

      const response = await t.call(caller.browser, DELETE('x'.repeat(MAX_ID_LENGTH + 1)));

      expect([response.status, await json(response)]).toMatchObject([400, { code: 'VALIDATION' }]);
    },
  );

  test('privacy/AC-13: een extra veld in de query wordt geweigerd (input .strict()): 400 VALIDATION', async () => {
    const admin = await mfaAdmin();

    const response = await t.call(admin.browser, `${DELETE('iets')}?rol=admin`);

    expect([response.status, await json(response)]).toMatchObject([400, { code: 'VALIDATION' }]);
  });
});

// Zoals test/api/account-blocking.int.test.ts: andere int-tests committen ook admins, dus eerst terugzetten tot alleen a en b.
async function onlyAdmins(a: string, b: string): Promise<void> {
  const { rows } = await t.migrator.query<{ user_id: string }>(
    "select user_id from public.user_roles where role = 'admin' and user_id not in ($1, $2)",
    [a, b],
  );
  for (const row of rows) await t.migrator.query("select app.assign_role($1, 'user')", [row.user_id]);
}

describe('privacy/AC-14: weigeringen uit de database laten alles staan en schrijven geen auditregel', () => {
  test('privacy/AC-14: het eigen ID: 409 OWN_ACCOUNT; account, sessie en rol blijven, geen auditregel', async () => {
    const admin = await mfaAdmin();

    const response = await t.call(admin.browser, DELETE(admin.userId));

    expect([response.status, await json(response)]).toMatchObject([409, { code: 'OWN_ACCOUNT' }]);
    expect(await auditRowsFor(requestIdOf(response))).toStrictEqual([]);
    expect(await deleteAuditRows(admin.userId)).toStrictEqual([]);
    expect(await rowsOf(admin.userId)).toMatchObject({ user: 1, roles: 1 });
    expect((await admin.browser.get('/api/me')).status).toBe(200);
  });

  test('privacy/AC-14: een onbekend ID: 404 NOT_FOUND, geen auditregel', async () => {
    const admin = await mfaAdmin();

    const response = await t.call(admin.browser, DELETE('bestaat-niet'));

    expect([response.status, await json(response)]).toMatchObject([404, { code: 'NOT_FOUND' }]);
    expect(await auditRowsFor(requestIdOf(response))).toStrictEqual([]);
    expect(await deleteAuditRows('bestaat-niet')).toStrictEqual([]);
  });

  // De actor telt zelf niet mee (zijn credential-account is weg; zijn MFA-sessie en rol blijven), zodat het doel de laatste telbare
  // beheerder is (app.has_counted_beheer: blokkade, deactivering en een credential-account). Aanname voor de bouwer: de sessie van
  // de actor blijft geldig zonder credential-account.
  test('privacy/AC-14: de laatste telbare beheerder: 409 LAST_ADMIN; alles blijft staan, geen auditregel', async () => {
    const [actor, target] = [await mfaAdmin('Telt Niet Mee'), await mfaAdmin('Laatste Beheerder')];
    await onlyAdmins(actor.userId, target.userId);
    await t.migrator.query(`delete from better_auth.account where "userId" = $1 and "providerId" = 'credential'`, [
      actor.userId,
    ]);
    const before = await rowsOf(target.userId);

    const response = await t.call(actor.browser, DELETE(target.userId));

    expect([response.status, await json(response)]).toMatchObject([409, { code: 'LAST_ADMIN' }]);
    expect(await auditRowsFor(requestIdOf(response))).toStrictEqual([]);
    expect(await deleteAuditRows(target.userId)).toStrictEqual([]);
    expect(await rowsOf(target.userId)).toStrictEqual(before);
    expect((await target.browser.get('/api/me')).status).toBe(200);
  });
});

async function waitForBothLocks(): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const { rows } = await racePool.query<{ count: number }>(
      "select count(*)::int as count from pg_stat_activity where application_name = 'account-delete-race' and wait_event_type = 'Lock'",
    );
    if (rows[0]?.count === 2) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('de twee concurrerende verwijderingen wachten niet op de testlock');
}

describe('privacy/AC-15: twee admins verwijderen elkaar tegelijk', () => {
  test('privacy/AC-15: in de database: de lock houdt beide vast; precies één slaagt, de ander krijgt LAST_ADMIN en er blijft een beheerder', async () => {
    const [a, b] = [await mfaAdmin('Race A'), await mfaAdmin('Race B')];
    await onlyAdmins(a.userId, b.userId);
    const remove = (actor: string, target: string) =>
      raceWithUser({ userId: UserId.parse(actor), sessionStrength: 'mfa' }, async (tx) =>
        tx.execute(sql`select app.delete_account(${target})`),
      );
    const lock = await t.migrator.connect();
    const pending: Promise<unknown>[] = [];
    try {
      await lock.query('begin');
      await lock.query("select pg_advisory_xact_lock(hashtext('public.user_roles:last_admin'))");
      pending.push(remove(a.userId, b.userId), remove(b.userId, a.userId));
      await waitForBothLocks();
      await lock.query('commit');
    } finally {
      await lock.query('rollback').catch(() => undefined);
      lock.release();
    }
    const results = await Promise.allSettled(pending);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((result): result is PromiseRejectedResult => result.status === 'rejected');
    expect(rejected?.reason).toMatchObject({ code: 'LAST_ADMIN' });
    const left = [await userExists(a.userId), await userExists(b.userId)].filter(Boolean);
    expect(left).toHaveLength(1);
  }, 15000);

  test('privacy/AC-15: via de API: hooguit één 200; de ander krijgt LAST_ADMIN, UNAUTHENTICATED of FORBIDDEN en er blijft een beheerder', async () => {
    const [a, b] = [await mfaAdmin('Race C'), await mfaAdmin('Race D')];
    await onlyAdmins(a.userId, b.userId);

    const responses = await Promise.all([t.call(a.browser, DELETE(b.userId)), t.call(b.browser, DELETE(a.userId))]);

    expect(responses.filter((response) => response.status === 200).length).toBeLessThanOrEqual(1);
    for (const response of responses.filter((candidate) => candidate.status !== 200)) {
      expect(['LAST_ADMIN', 'UNAUTHENTICATED', 'FORBIDDEN']).toContain(
        z.object({ code: z.string() }).parse(await json(response)).code,
      );
    }
    const left = [await userExists(a.userId), await userExists(b.userId)].filter(Boolean);
    expect(left.length).toBeGreaterThanOrEqual(1);
  });
});

// Een eigen app over dezelfde auth, pool en database met verwijderaars (zoals privacy/AC-8 in me-export.int.test.ts).
const fixtureEraser = defineEraser({
  name: 'fixture-rij',
  run: async (tx, userId) => {
    await tx.execute(sql`select ${sql.raw(FIXTURE_FN)}(${userId})`);
  },
});
const GEHEIM = 'KAPOTTE-VERWIJDERAAR';
const kapotteEraser = defineEraser({
  name: 'kapot',
  run: () => Promise.reject(new Error(GEHEIM)),
});

function appWith(erasers: PrivacyConfig['erasers']) {
  return buildApp({
    appOrigin: APP_ORIGIN,
    auth: authGateway(t.auth),
    withUser: t.withUser,
    services: createServices(t.auth),
    privacy: { exporters: [], erasers },
  });
}

// DELETE tegen een eigen app, met de cookies van een bestaande browser (zoals callWith in account-harness.ts).
function deleteVia(app: ReturnType<typeof appWith>, browser: Browser, id: string): Promise<Response> {
  const headers = new Headers({ 'sec-fetch-site': 'same-origin', origin: APP_ORIGIN });
  headers.set(required('CLIENT_IP_HEADER'), browser.ip);
  headers.set('cookie', [...browser.cookies].map(([name, value]) => `${name}=${value}`).join('; '));
  return Promise.resolve(app.fetch(new Request(`${APP_ORIGIN}/api/accounts/${id}`, { method: 'DELETE', headers })));
}

describe('privacy/AC-16: geregistreerde verwijderaars', () => {
  test('privacy/AC-16: een verwijderaar ruimt een rij zonder foreign key op nadat het account weg is (zelfde transactie)', async () => {
    const admin = await mfaAdmin();
    const target = await seededTarget('Eraser');
    expect((await rowsOf(target.userId)).fixture).toBe(1);

    const response = await deleteVia(appWith([fixtureEraser]), admin.browser, target.userId);

    expect([response.status, await json(response)]).toStrictEqual([200, null]);
    expect(await rowsOf(target.userId)).toMatchObject({ user: 0, fixture: 0, files: 0 });
    expect(await deleteAuditRows(target.userId)).toHaveLength(1);
  });

  test('privacy/AC-16: gooit een verwijderaar, dan bestaat het account nog met al zijn rijen (ook de fixturerij) en is er geen auditregel', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const admin = await mfaAdmin();
    const target = await seededTarget('Kapot');
    const before = await rowsOf(target.userId);

    const response = await deleteVia(appWith([fixtureEraser, kapotteEraser]), admin.browser, target.userId);
    const text = await response.text();

    expect(response.status).toBe(500);
    expect(z.object({ code: z.string(), requestId: z.string() }).strict().parse(JSON.parse(text))).toMatchObject({
      code: 'INTERNAL_ERROR',
    });
    expect(text).not.toContain(GEHEIM);
    expect(await rowsOf(target.userId)).toStrictEqual(before);
    expect(before).toMatchObject({ user: 1, roles: 1, files: 2, mails: 2, twoFactor: 1, fixture: 1 });
    expect(await auditRowsFor(requestIdOf(response))).toStrictEqual([]);
    expect(await deleteAuditRows(target.userId)).toStrictEqual([]);
    expect(await queuedKeys(target.keys)).toStrictEqual([]);
  });
});

describe('privacy/AC-19: de verwijderaarfunctie van de fixture en ctx.privacy', () => {
  const adminActor = async (strength: 'password' | 'mfa') => {
    const admin = await t.account('admin', 'Fixture Admin');
    return { userId: UserId.parse(admin.userId), sessionStrength: strength } as const;
  };
  const call = (actor: Awaited<ReturnType<typeof adminActor>>, target: string) =>
    t.withUser(actor, async (tx) => tx.execute(sql`select ${sql.raw(FIXTURE_FN)}(${target})`));

  test('privacy/AC-19: zonder app.is_mfa_admin() (admin met een wachtwoordsessie) weigert de functie met FORBIDDEN; de rij blijft', async () => {
    const victim = await t.account('user', 'Fixture Slachtoffer Een');
    await t.migrator.query(`insert into ${FIXTURE_TABLE} (subject) values ($1)`, [victim.userId]);

    await expect(call(await adminActor('password'), victim.userId)).rejects.toMatchObject({ code: 'FORBIDDEN' });

    expect((await rowsOf(victim.userId)).fixture).toBe(1);
  });

  test('privacy/AC-19: een gewone user (geen beheerder) weigert de functie met FORBIDDEN; de rij blijft', async () => {
    const victim = await t.account('user', 'Fixture Slachtoffer Twee');
    const user = await t.account('user', 'Fixture Gewone Gebruiker');
    await t.migrator.query(`insert into ${FIXTURE_TABLE} (subject) values ($1)`, [victim.userId]);

    await expect(
      call({ userId: UserId.parse(user.userId), sessionStrength: 'mfa' }, victim.userId),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    expect((await rowsOf(victim.userId)).fixture).toBe(1);
  });

  test('privacy/AC-19: als MFA-admin weigert de functie zolang het account nog bestaat; rij en account blijven', async () => {
    const victim = await t.account('user', 'Fixture Slachtoffer Drie');
    await t.migrator.query(`insert into ${FIXTURE_TABLE} (subject) values ($1)`, [victim.userId]);

    const error = await call(await adminActor('mfa'), victim.userId).then(
      () => null,
      (caught: unknown) => caught,
    );

    expect(error).not.toBeNull();
    expect(await rowsOf(victim.userId)).toMatchObject({ user: 1, fixture: 1 });
  });

  test('privacy/AC-19: PrivacyContext heeft geen andere sleutel dan exportForActor en deleteAccount (geen eraseFor)', async () => {
    expectTypeOf<keyof PrivacyContext>().toEqualTypeOf<'exportForActor' | 'deleteAccount'>();
    const admin = await t.account('admin', 'Context Admin');

    const keys = await t.withUser({ userId: UserId.parse(admin.userId), sessionStrength: 'mfa' }, (tx) =>
      Promise.resolve(
        Object.keys(
          createPrivacy({ exporters: [], erasers: [fixtureEraser] }, { tx, userId: UserId.parse(admin.userId) }),
        ).sort(),
      ),
    );

    expect(keys).toStrictEqual(['deleteAccount', 'exportForActor']);
  });
});
