import { spawn } from 'node:child_process';
import { hostname } from 'node:os';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { startFakeSmtp } from '../support/fake-smtp.ts';
import { APP_ORIGIN, required, uniqueEmail } from './harness.ts';

// TLS and sender of `admin:create` (spec accountbeheer, accounts/AC-45 and AC-46): the script runs as a real process
// against the database and Mailpit of the runner (`pnpm test:db`).

const TEST_TIMEOUT = 60_000;
const RUN_TIMEOUT = 25_000;

interface Run {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

// Not spawnSync: the fake mail server of this process must be able to answer while the script runs.
function adminCreate(email: string, overrides: Readonly<Record<string, string | undefined>>): Promise<Run> {
  const env = { ...process.env, MAIL_FROM: undefined, ...overrides };
  const child = spawn(process.execPath, ['scripts/admin-create.mjs', '--email', email], { env, timeout: RUN_TIMEOUT });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk));
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk));
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (status) => {
      resolve({ status, stdout, stderr });
    });
  });
}

// The From address of the mail to this address in Mailpit.
async function senderOfMailTo(email: string): Promise<string> {
  const base = required('MAILPIT_URL');
  const found = z.object({ messages: z.array(z.object({ From: z.object({ Address: z.string() }) })) });
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const search = await fetch(`${base}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`);
    const [message] = found.parse(await search.json()).messages;
    if (message !== undefined) return message.From.Address;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`no mail to ${email}`);
}

describe('admin:create and a mail server that is not local', { timeout: TEST_TIMEOUT }, () => {
  test('accounts/AC-45: without STARTTLS the invitation fails and the server gets no AUTH, MAIL or DATA', async () => {
    // The machine's own host name is not on the list of local mail servers.
    const host = hostname();
    expect(['localhost', 'mailpit', 'test-mailpit']).not.toContain(host.toLowerCase());
    const server = await startFakeSmtp();
    try {
      const email = uniqueEmail('admin-mail-tls');
      const login = ['mail-user', 'pw-'.repeat(4)].join(':');

      const run = await adminCreate(email, { SMTP_URL: `smtp://${login}@${host}:${String(server.port)}` });

      expect(run.status, run.stdout).toBe(1);
      expect(run.stderr).toContain(
        `✗ ${email}: admin account created, but the invitation could not be sent (SMTP). Check SMTP_URL and then run: pnpm admin:create --email ${email} --reset-password`,
      );
      expect(server.commands.some((line) => line.startsWith('EHLO'))).toBe(true);
      expect(server.commands.filter((line) => /^(AUTH|MAIL|DATA)\b/i.test(line))).toStrictEqual([]);
    } finally {
      await server.close();
    }
  });
});

describe('the sender of admin:create', { timeout: TEST_TIMEOUT }, () => {
  test('accounts/AC-46: with MAIL_FROM the invitation comes from that address', async () => {
    const email = uniqueEmail('admin-mail-from');

    const run = await adminCreate(email, { MAIL_FROM: 'sender@template.test' });

    expect(run.status, run.stderr).toBe(0);
    expect(await senderOfMailTo(email)).toBe('sender@template.test');
  });

  // Guard: holds before the build too.
  test('accounts/AC-46: without MAIL_FROM it comes from no-reply@ the host of APP_ORIGIN', async () => {
    const email = uniqueEmail('admin-mail-default');

    const run = await adminCreate(email, {});

    expect(run.status, run.stderr).toBe(0);
    expect(await senderOfMailTo(email)).toBe(`no-reply@${new URL(APP_ORIGIN).hostname}`);
  });

  test('accounts/AC-46: an unusable MAIL_FROM is the only text, before any connection', async () => {
    // Database URLs on a closed port: a connection attempt would give another error.
    const closed = (role: string) => ['postgres://', role, ':', 'x', '@127.0.0.1:1/app'].join('');

    const run = await adminCreate(uniqueEmail('admin-mail-bad'), {
      MAIL_FROM: 'not-an-address',
      AUTH_DATABASE_URL: closed('auth_service'),
      MIGRATOR_DATABASE_URL: closed('app_migrator'),
    });

    expect(run.stderr).toBe('✗ admin:create refuses: MAIL_FROM is not a plain email address\n');
    expect(run.status).toBe(1);
  });
});
