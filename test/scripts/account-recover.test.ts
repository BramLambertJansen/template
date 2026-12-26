import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';

// Spec accountbeheer, "Recovery of any account with `account:recover`" (accounts/AC-56 to AC-59), written before the
// build. No test reaches a database or a mail server: the spawned script gets only a closed local port or a host that
// ends in `.invalid`, a full explicit environment and a temporary cwd. This file goes to the starter: no factory helper.

const SCRIPT = path.join(import.meta.dirname, '../..', 'scripts/account-recover.mjs');
const REMOTE_ORIGIN = 'https://app.example.invalid';
const LOCAL_ORIGIN = 'http://localhost:5173';
const REMOTE_DB = 'db.example.invalid';
const VALID = ['--email', 'nobody@template.test'];
const USAGE = 'Usage: pnpm account:recover --email <address>\n';

const cwd = mkdtempSync(path.join(tmpdir(), 'account-recover-'));
afterAll(() => {
  rmSync(cwd, { recursive: true, force: true });
});

interface Env {
  databaseHost: string;
  origin?: string;
  mailFrom?: string;
}

// The script with a full explicit environment: no terminal, no agent variable, nothing from the shell or .env.local.
function accountRecover(args: readonly string[], { databaseHost, origin = REMOTE_ORIGIN, mailFrom }: Env) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd,
    env: {
      PATH: process.env['PATH'] ?? '',
      APP_ORIGIN: origin,
      SMTP_URL: 'smtp://127.0.0.1:1',
      AUTH_SECRET: 'test-only-'.repeat(4),
      AUTH_DATABASE_URL: `postgres://auth_service:x@${databaseHost}:1/app`,
      MIGRATOR_DATABASE_URL: `postgres://app_migrator:x@${databaseHost}:1/app`,
      ...(mailFrom === undefined ? {} : { MAIL_FROM: mailFrom }),
    },
    encoding: 'utf8',
    timeout: 25_000,
  });
}

function expectOnly(run: ReturnType<typeof accountRecover>, stderr: string, status: number): void {
  expect(run.stderr).toBe(stderr);
  expect(run.status).toBe(status);
}

const BAD_ARGUMENTS = [
  { label: 'no --email', args: [] },
  { label: 'an empty --email', args: ['--email', ''] },
  { label: '--reset-mfa', args: [...VALID, '--reset-mfa'] },
  { label: '--name', args: [...VALID, '--name', 'x'] },
  { label: 'a loose argument', args: [...VALID, 'loose'] },
  { label: 'a second --email', args: [...VALID, '--email', 'other@template.test'] },
];

describe('account:recover before any connection', { timeout: 30_000 }, () => {
  // The refused database URL shows that the arguments are checked before the database guard.
  test.each(BAD_ARGUMENTS)('accounts/AC-56: with $label it gives only the usage text', ({ args }) => {
    expectOnly(accountRecover(args, { databaseHost: REMOTE_DB }), USAGE, 2);
  });

  test('accounts/AC-57: a database that is not local or test is refused without a terminal', () => {
    expectOnly(
      accountRecover(VALID, { databaseHost: REMOTE_DB }),
      `✗ account:recover refuses: database on '${REMOTE_DB}' is not local or test; a person can run this in their own terminal, outside an agent session (docs/operations/eerste-admin.md)\n`,
      1,
    );
  });

  test('accounts/AC-58: a remote APP_ORIGIN with a local mail server is refused', () => {
    expectOnly(
      accountRecover(VALID, { databaseHost: '127.0.0.1' }),
      '✗ account:recover refuses: APP_ORIGIN is not local, but SMTP_URL points to a local mail server; nothing was changed. A variable that the shell does not set can come from .env.local (docs/operations/eerste-admin.md)\n',
      1,
    );
  });

  test('accounts/AC-59: a MAIL_FROM that is not a plain address is refused', () => {
    expectOnly(
      accountRecover(VALID, { databaseHost: '127.0.0.1', origin: LOCAL_ORIGIN, mailFrom: 'not-an-address' }),
      '✗ account:recover refuses: MAIL_FROM is not a plain email address\n',
      1,
    );
  });
});
