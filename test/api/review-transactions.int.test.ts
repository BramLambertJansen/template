import { afterAll, expect, test } from 'vitest';
import { countMails, createAccountTestApp, NEW_PASSWORD } from './account-harness.ts';
import { Browser, latestMailTo, tokenFrom, uniqueEmail } from '../auth/harness.ts';
import { outboxRows } from '../jobs/mail-harness.ts';
import { deliverQueued } from '../jobs/mail-worker-harness.ts';

// De fouten worden met echte database-locks opgewekt; app, Better Auth en Mailpit zijn de echte teststack.
// Every test here holds a lock: a 250 ms lock_timeout gives 55P03 instead of waiting 5 s for statement_timeout (int runs
// serially, so no other request waits on a lock).
const t = createAccountTestApp({ lockTimeoutMs: 250 });
afterAll(() => t.close());

async function admin() {
  const account = await t.account('admin');
  await t.enableTotp(account.browser);
  return account;
}

test('mislukte rol/audit-transactie ruimt de nieuwe auth-user pas na rollback op', async () => {
  const owner = await admin();
  const email = uniqueEmail('rollback-invitation');
  const lock = await t.migrator.connect();
  try {
    await lock.query('begin');
    await lock.query('lock table app.audit_log in access exclusive mode');
    const response = await t.call(owner.browser, 'POST /api/accounts/invite', { naam: 'Rollback', email, rol: 'user' });
    expect(response.status).toBe(500);
  } finally {
    await lock.query('rollback');
    lock.release();
  }
  const { rows } = await t.authDb.query('select id from "user" where email = $1', [email]);
  expect(rows).toHaveLength(0);
  const retry = await t.call(owner.browser, 'POST /api/accounts/invite', { naam: 'Retry', email, rol: 'user' });
  expect(retry.status).toBe(200);
}, 20000);

// Gewijzigd door spec mail-outbox (deel B): uitnodigen schrijft geen token meer in de route; de route zet alleen een rij in de
// outbox. Een geblokkeerde better_auth.verification laat uitnodigen dus slagen, en het account blijft opnieuw uitnodigbaar.
test('outbox/AC-15: uitnodigen raakt better_auth.verification niet meer: met die tabel op slot slaagt de route en blijft het account opnieuw uitnodigbaar', async () => {
  const owner = await admin();
  const email = uniqueEmail('committed-invitation');
  const lock = await t.migrator.connect();
  try {
    await lock.query('begin');
    await lock.query('lock table better_auth.verification in access exclusive mode');
    const response = await t.call(owner.browser, 'POST /api/accounts/invite', {
      naam: 'Committed',
      email,
      rol: 'user',
    });
    expect(response.status).toBe(200);
  } finally {
    await lock.query('rollback');
    lock.release();
  }
  const stored = await t.migrator.query<{ id: string }>(
    'select u.id from better_auth."user" u join public.user_roles r on r.user_id = u.id where u.email = $1',
    [email],
  );
  expect(stored.rows).toHaveLength(1);
  const id = stored.rows[0]?.id ?? '';
  const queued = await t.migrator.query('select 1 from app.mail_outbox where user_id = $1 and kind = $2', [
    id,
    'core.invitation',
  ]);
  expect(queued.rows).toHaveLength(1);
  const list = await t.call(owner.browser, `GET /api/accounts?q=${encodeURIComponent(email)}`);
  expect(list.status).toBe(200);
  expect(await list.json()).toMatchObject({ items: [{ id, status: 'uitgenodigd' }] });
  expect((await t.call(owner.browser, `POST /api/accounts/${id}/reinvite`, {})).status).toBe(200);
}, 20000);

test('een fout bij het verwijderen van sessies draait de gecommitteerde blokkade niet terug', async () => {
  const owner = await admin();
  const victim = await t.account('user');
  const lock = await t.migrator.connect();
  try {
    await lock.query('begin');
    await lock.query('select id from better_auth.session where "userId" = $1 for update', [victim.userId]);
    expect((await t.call(owner.browser, `POST /api/accounts/${victim.userId}/block`, {})).status).toBe(500);
    const { rows } = await lock.query<{ blocked: boolean }>(
      'select blocked_at is not null as blocked from better_auth."user" where id = $1',
      [victim.userId],
    );
    expect(rows[0]?.blocked).toBe(true);
  } finally {
    await lock.query('rollback');
    lock.release();
  }
  expect((await victim.browser.get('/api/me')).status).toBe(401);
}, 20000);

test('een door de idle-termijn verlopen sessie staat niet meer bij actieve apparaten', async () => {
  const account = await t.account('user');
  const oldSessions = await t.sessionsOf(account.userId);
  const current = await t.signIn(account.email);
  await t.authDb.query('update session set "expiresAt" = now() - interval \'1 second\' where token = $1', [
    oldSessions[0]?.token,
  ]);
  const response = await t.call(current, 'GET /api/me/sessions');
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ items: [{ huidig: true }] });
  const stored = await t.sessionsOf(account.userId);
  expect(stored).toHaveLength(2);
});

// Gewijzigd door spec mail-outbox (deel B): de oude tokens gaan vóór de commit weg, en de mail gaat via de outbox. Faalt het
// verwijderen, dan faalt de route (500) en rolt de transactie terug: geen auditregel, geen rij, oude link werkt nog.
test('outbox/AC-21: mislukt verwijderen van tokens vóór de commit: 500, geen nieuwe rij en geen auditregel, de oude link werkt nog', async () => {
  const owner = await admin();
  const email = uniqueEmail('reinvite-failure');
  const invite = await t.call(owner.browser, 'POST /api/accounts/invite', { naam: 'Opnieuw', email, rol: 'user' });
  expect(invite.status).toBe(200);
  const id = (await t.migrator.query<{ id: string }>('select id from better_auth."user" where email = $1', [email]))
    .rows[0]?.id;
  await deliverQueued(t.auth, id ?? '');
  const oldToken = tokenFrom((await latestMailTo(email)).text);
  const mailsBefore = await countMails(email);
  const rowsBefore = await outboxRows(t.migrator, id ?? '');
  const lock = await t.migrator.connect();
  const failed = await (async () => {
    try {
      await lock.query('begin');
      await lock.query('lock table better_auth.verification in access exclusive mode');
      return await t.call(owner.browser, `POST /api/accounts/${id ?? ''}/reinvite`, {});
    } finally {
      await lock.query('rollback');
      lock.release();
    }
  })();
  expect(failed.status).toBe(500);
  const requestId = failed.headers.get('x-request-id');
  await deliverQueued(t.auth, id ?? '');
  expect(await countMails(email)).toBe(mailsBefore);
  expect(tokenFrom((await latestMailTo(email)).text)).toBe(oldToken);
  expect(await outboxRows(t.migrator, id ?? '')).toHaveLength(rowsBefore.length);
  // De transactie is teruggedraaid: er is geen auditregel van dit verzoek.
  const audit = await t.migrator.connect();
  try {
    await audit.query('begin');
    await audit.query('set local role app_definer');
    const { rows } = await audit.query('select action from app.audit_log where request_id = $1 and target_id = $2', [
      requestId,
      id,
    ]);
    expect(rows).toStrictEqual([]);
  } finally {
    await audit.query('rollback');
    audit.release();
  }
  const reset = await new Browser(t.app).post('/api/auth/reset-password', {
    token: oldToken,
    newPassword: NEW_PASSWORD,
  });
  expect(reset.status).toBe(200);
}, 20000);

// Nieuw (randgeval "Opnieuw uitnodigen: tokens gewist, daarna faalt de transactie van de route"): faalt de enqueue na het
// wissen, dan is de oude link bewust al ongeldig en is er geen nieuwe rij; de admin nodigt opnieuw uit.
test('outbox/AC-21: faalt de enqueue na het wissen van de tokens: 500, oude link ongeldig, geen nieuwe rij, opnieuw uitnodigen herstelt', async () => {
  const owner = await admin();
  const email = uniqueEmail('reinvite-enqueue-failure');
  const invite = await t.call(owner.browser, 'POST /api/accounts/invite', { naam: 'Opnieuw', email, rol: 'user' });
  expect(invite.status).toBe(200);
  const id = (await t.migrator.query<{ id: string }>('select id from better_auth."user" where email = $1', [email]))
    .rows[0]?.id;
  await deliverQueued(t.auth, id ?? '');
  const oldToken = tokenFrom((await latestMailTo(email)).text);
  const rowsBefore = await outboxRows(t.migrator, id ?? '');
  const lock = await t.migrator.connect();
  const failed = await (async () => {
    try {
      await lock.query('begin');
      await lock.query('lock table app.mail_outbox in access exclusive mode');
      return await t.call(owner.browser, `POST /api/accounts/${id ?? ''}/reinvite`, {});
    } finally {
      await lock.query('rollback');
      lock.release();
    }
  })();
  expect(failed.status).toBe(500);
  expect(await outboxRows(t.migrator, id ?? '')).toHaveLength(rowsBefore.length);
  const reset = await new Browser(t.app).post('/api/auth/reset-password', {
    token: oldToken,
    newPassword: NEW_PASSWORD,
  });
  expect(reset.status).toBe(400);
  expect((await t.call(owner.browser, `POST /api/accounts/${id ?? ''}/reinvite`, {})).status).toBe(200);
  await deliverQueued(t.auth, id ?? '');
  expect(tokenFrom((await latestMailTo(email)).text)).not.toBe(oldToken);
}, 20000);
