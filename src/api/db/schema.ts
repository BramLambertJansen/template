// GEGENEREERD door `pnpm db:generate` (scripts/db-introspect.mjs) uit de gemigreerde database. Niet bewerken.
import {
  bigint,
  boolean,
  integer,
  interval,
  jsonb,
  pgSchema,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import type { UserId } from '#core/shared/ids.ts';
import type { FileId } from '#shared/ids.ts';

const appSchema = pgSchema('app');

export const appAccounts = appSchema
  .view('accounts', {
    id: text('id').$type<UserId>(),
    name: text('name'),
    email: text('email'),
    role: text('role'),
    status: text('status'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true, mode: 'string' }),
    deactivatedAt: timestamp('deactivated_at', { withTimezone: true, mode: 'string' }),
    blockedAt: timestamp('blocked_at', { withTimezone: true, mode: 'string' }),
    invitation: text('invitation'),
  })
  .existing();

export const appAuditLog = appSchema.table('audit_log', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  at: timestamp('at', { withTimezone: true, mode: 'string' })
    .notNull()
    .default(sql`now()`),
  actorId: text('actor_id').$type<UserId>(),
  dbRole: text('db_role')
    .notNull()
    .default(sql`SESSION_USER`),
  action: text('action').notNull(),
  targetType: text('target_type'),
  targetId: text('target_id'),
  requestId: text('request_id'),
  details: jsonb('details')
    .notNull()
    .default(sql`'{}'::jsonb`),
});

export const appFileDeletions = appSchema.table('file_deletions', {
  storageKey: text('storage_key').primaryKey(),
  queuedAt: timestamp('queued_at', { withTimezone: true, mode: 'string' })
    .notNull()
    .default(sql`now()`),
  claimedUntil: timestamp('claimed_until', { withTimezone: true, mode: 'string' }),
  attempts: integer('attempts')
    .notNull()
    .default(sql`0`),
});

export const appIntegrationSwitches = appSchema.table('integration_switches', {
  name: text('name').primaryKey(),
  enabled: boolean('enabled').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' })
    .notNull()
    .default(sql`now()`),
});

export const appMailOutbox = appSchema.table('mail_outbox', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  kind: text('kind').notNull(),
  userId: text('user_id').$type<UserId>().notNull(),
  recipient: text('recipient'),
  sendAfter: timestamp('send_after', { withTimezone: true, mode: 'string' })
    .notNull()
    .default(sql`now()`),
  attempts: integer('attempts')
    .notNull()
    .default(sql`0`),
  lockedUntil: timestamp('locked_until', { withTimezone: true, mode: 'string' }),
  sentAt: timestamp('sent_at', { withTimezone: true, mode: 'string' }),
  failedAt: timestamp('failed_at', { withTimezone: true, mode: 'string' }),
  lastError: text('last_error'),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
    .notNull()
    .default(sql`now()`),
});

export const appOneTimeUse = appSchema.table('one_time_use', {
  key: text('key').primaryKey(),
  expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'string' }).notNull(),
});

export const appRateLimits = appSchema.table('rate_limits', {
  key: text('key').primaryKey(),
  windowStart: timestamp('window_start', { withTimezone: true, mode: 'string' }).notNull(),
  hits: integer('hits').notNull(),
});

export const appRetention = appSchema.table('retention', {
  tableName: text('table_name').primaryKey(),
  timeColumn: text('time_column'),
  keep: interval('keep'),
  purger: text('purger').notNull(),
  reason: text('reason').notNull(),
});

export const appRoles = appSchema.table('roles', {
  name: text('name').primaryKey(),
  beheer: boolean('beheer').notNull(),
});

export const files = pgTable('files', {
  id: uuid('id')
    .$type<FileId>()
    .primaryKey()
    .default(sql`gen_random_uuid()`),
  ownerId: text('owner_id')
    .$type<UserId>()
    .notNull()
    .default(sql`app.current_user_id()`),
  storageKey: text('storage_key').generatedAlwaysAs(sql`('files/'::text || (id)::text)`),
  filename: text('filename').notNull(),
  contentType: text('content_type').notNull(),
  sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
  status: text('status')
    .notNull()
    .default(sql`'pending'::text`),
  uploadExpiresAt: timestamp('upload_expires_at', { withTimezone: true, mode: 'string' }),
  completedAt: timestamp('completed_at', { withTimezone: true, mode: 'string' }),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
    .notNull()
    .default(sql`now()`),
});

export const userRoles = pgTable('user_roles', {
  userId: text('user_id').$type<UserId>().primaryKey(),
  role: text('role').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
    .notNull()
    .default(sql`now()`),
});
