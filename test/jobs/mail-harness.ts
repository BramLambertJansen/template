import type pg from 'pg';
import { z } from 'zod';
import type { Actor, SessionStrength } from '../../src/core/api/db/types.ts';
import { UserId } from '../../src/core/shared/ids.ts';
import { addAccount, uniqueId } from '../auth/role-register-harness.ts';

// Hulpen voor de integratietests van de mail-outbox (spec mail-outbox, deel A: test/jobs/mail-enqueue.int.test.ts en
// test/jobs/mail-claim.int.test.ts). Echte database (`pnpm test:db`, ADR 0044): rijen en accounts worden gecommit door
// app_migrator (de eigenaar; voor app.mail_outbox via de policies van app_definer, waarvan hij lid is) en na afloop opgeruimd
// door de accounts te verwijderen, want de outbox-rijen gaan mee (cascade) en een delete-policy op recente rijen bestaat niet.

// De vaste, telbare admin van de rollentests: zolang hij er is, kan een testadmin weg zonder LAST_ADMIN.
const KEEPER = 'roles-keeper';

// De eerste sleutel van de advisory lock in app.enqueue_mail: 'mail' als ASCII (spec mail-outbox, stap 4).
export const MAIL_LOCK_NAMESPACE = 0x6d_61_69_6c;

export async function ensureKeeper(pool: pg.Pool): Promise<void> {
  await addAccount(pool, KEEPER, { role: 'admin' });
}

export function actorOf(userId: string, sessionStrength: SessionStrength): Actor {
  return { userId: UserId.parse(userId), sessionStrength };
}

// Een account (standaard zonder wachtwoord, dus uitgenodigd) met het voorvoegsel, en een admin met MFA-sessie.
export async function seedAccount(
  pool: pg.Pool,
  prefix: string,
  options: { readonly role?: string; readonly credential?: boolean } = {},
): Promise<string> {
  const id = uniqueId(prefix);
  await addAccount(pool, id, {
    credential: options.credential ?? false,
    ...(options.role === undefined ? {} : { role: options.role }),
  });
  return id;
}

export async function seedAdmin(pool: pg.Pool, prefix: string): Promise<Actor> {
  const id = await seedAccount(pool, prefix, { role: 'admin', credential: true });
  return actorOf(id, 'mfa');
}

// Alle accounts met het voorvoegsel weg; de outbox-rijen gaan mee.
export async function cleanupAccounts(pool: pg.Pool, prefix: string): Promise<void> {
  await pool.query(`delete from better_auth."user" where id like $1`, [`${prefix}-%`]);
}

const outboxRow = z.object({
  id: z.string(),
  kind: z.string(),
  user_id: z.string(),
  recipient: z.string().nullable(),
  attempts: z.number(),
  last_error: z.string().nullable(),
  sent_at: z.date().nullable(),
  failed_at: z.date().nullable(),
  // Seconden tot send_after en tot locked_until volgens de klok van de database (negatief: verleden).
  send_in: z.number(),
  lease_in: z.number().nullable(),
});
export type OutboxRow = z.infer<typeof outboxRow>;

export async function outboxRows(pool: pg.Pool, userId: string): Promise<OutboxRow[]> {
  const { rows } = await pool.query(
    `select id::text as id, kind, user_id, recipient, attempts, last_error, sent_at, failed_at,
            extract(epoch from (send_after - now()))::float8 as send_in,
            extract(epoch from (locked_until - now()))::float8 as lease_in
     from app.mail_outbox where user_id = $1 order by id`,
    [userId],
  );
  return rows.map((row: unknown) => outboxRow.parse(row));
}

// De rij als tekst, om "exact gelijk gebleven" te vergelijken.
export async function outboxSnapshot(pool: pg.Pool, id: string): Promise<string | undefined> {
  const { rows } = await pool.query('select to_jsonb(m)::text as snapshot from app.mail_outbox m where m.id = $1', [
    id,
  ]);
  return z.array(z.object({ snapshot: z.string() })).parse(rows)[0]?.snapshot;
}

export interface SeedRow {
  readonly kind?: string;
  readonly recipient?: string | null;
  readonly attempts?: number;
  // Seconden vanaf nu (negatief: verleden).
  readonly sendAfterIn?: number;
  readonly lockedUntilIn?: number | null;
}

// Een rij erin zetten als eigenaar; geeft het id.
export async function seedRow(pool: pg.Pool, userId: string, row: SeedRow = {}): Promise<string> {
  const recipient = row.recipient ?? null;
  const { rows } = await pool.query(
    `insert into app.mail_outbox (kind, user_id, recipient, attempts, send_after, locked_until)
     values ($1, $2, $3, $4, now() + make_interval(secs => $5::float8),
             case when $6::float8 is null then null else now() + make_interval(secs => $6::float8) end)
     returning id::text as id`,
    [
      row.kind ?? (recipient === null ? 'core.invitation' : 'app.note'),
      userId,
      recipient,
      row.attempts ?? 0,
      row.sendAfterIn ?? 0,
      row.lockedUntilIn ?? null,
    ],
  );
  const id = z.array(z.object({ id: z.string() })).parse(rows)[0]?.id;
  if (id === undefined) throw new Error('seedRow: geen id teruggekregen');
  return id;
}

// Een lease laten verlopen of lopen: locked_until op nu + seconden (negatief: verleden), null haalt hem weg.
export async function setLease(pool: pg.Pool, id: string, secondsFromNow: number | null): Promise<void> {
  await pool.query(
    `update app.mail_outbox set locked_until = case when $2::float8 is null then null else now() + make_interval(secs => $2::float8) end
     where id = $1`,
    [id, secondsFromNow],
  );
}

export async function setSendAfter(pool: pg.Pool, id: string, secondsFromNow: number): Promise<void> {
  await pool.query('update app.mail_outbox set send_after = now() + make_interval(secs => $2::float8) where id = $1', [
    id,
    secondsFromNow,
  ]);
}

export async function setAttempts(pool: pg.Pool, id: string, attempts: number): Promise<void> {
  await pool.query('update app.mail_outbox set attempts = $2 where id = $1', [id, attempts]);
}

// De SQLSTATE of de AppError-code van een fout, ook als drizzle of withUser hem inpakt (`cause`).
export function errorCode(error: unknown): string | undefined {
  const direct = z.object({ code: z.string() }).safeParse(error);
  if (direct.success) return direct.data.code;
  const wrapped = z.object({ cause: z.unknown() }).safeParse(error);
  return wrapped.success ? errorCode(wrapped.data.cause) : undefined;
}

// De fout van een belofte, of undefined als hij slaagde: zo faalt een test op de assertie en niet op een gegooide fout.
export async function rejection(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => undefined,
    (error: unknown) => error,
  );
}

// De enige rij van een lijst, of undefined (de test controleert de lengte zelf).
export function only<T>(rows: readonly T[]): T | undefined {
  return rows.length === 1 ? rows[0] : undefined;
}
