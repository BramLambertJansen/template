import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import * as guard from '../../scripts/db/database-guard.mjs';
import { expectNegativeTable } from '../support/negative-table.ts';

// Spec accountbeheer, "Mail server check" (accounts/AC-38 to AC-40), written before the build. No test reaches a
// database or a mail server: the check is pure, and the spawned script gets only a closed local port or a host that ends
// in `.invalid`, a full explicit environment and a temporary cwd. This file goes to the starter: no factory test helper.

const ROOT = path.join(import.meta.dirname, '../..');
const ORIGIN = 'http://localhost:5173';
const REMOTE_ORIGIN = 'https://app.example.invalid';
const REMOTE_DB = 'db.example.invalid';
const USER = 'zanzibar-owner';
const PASSWORD = 'zq-'.repeat(6);

const notLocal = (target: 'APP_ORIGIN' | 'the database') =>
  `admin:create refuses: ${target} is not local, but SMTP_URL points to a local mail server; nothing was changed. A variable that the shell does not set can come from .env.local (docs/operations/eerste-admin.md)`;
const missing = (name: string) => `admin:create refuses: ${name} is missing`;
const BAD_ORIGIN = 'admin:create refuses: APP_ORIGIN is not a usable URL';
const BAD_SMTP = 'admin:create refuses: SMTP_URL is not a usable mail URL (smtp://user:password@host:port)';

const dbUrl = (host: string) => `postgres://${USER}:${PASSWORD}@${host}:5432/app`;
const smtpUrl = (host: string) => `smtp://${USER}:${PASSWORD}@${host}:1025`;

interface Target {
  origin?: string | undefined;
  dbHosts?: string[];
  smtp?: string | undefined;
}

// Looked up by name, so that the missing function fails on an assertion and not on the import.
function check(target: Target = {}): unknown {
  const checkMailTarget: unknown = Reflect.get(guard, 'checkMailTarget');
  if (typeof checkMailTarget !== 'function') expect.fail('database-guard.mjs exports no checkMailTarget');
  const [auth = '127.0.0.1', migrator = auth] = target.dbHosts ?? [];
  const request = {
    script: 'admin:create',
    origin: 'origin' in target ? target.origin : ORIGIN,
    databaseUrls: { AUTH_DATABASE_URL: dbUrl(auth), MIGRATOR_DATABASE_URL: dbUrl(migrator) },
    smtpUrl: 'smtp' in target ? target.smtp : smtpUrl('127.0.0.1'),
  };
  return Reflect.apply(checkMailTarget, undefined, [request]);
}

const LOCAL_MAIL = [
  '127.0.0.1',
  '127.0.0.2',
  '0.0.0.0',
  'localhost',
  'LOCALHOST',
  'localhost.',
  '[::1]',
  'mailpit',
  'test-mailpit',
];

const REMOTE_TARGETS = [
  { label: 'a remote APP_ORIGIN', target: { origin: REMOTE_ORIGIN }, named: 'APP_ORIGIN' as const },
  { label: 'a remote database', target: { dbHosts: [REMOTE_DB] }, named: 'the database' as const },
  {
    label: 'one remote database URL of two',
    target: { dbHosts: ['127.0.0.1', REMOTE_DB] },
    named: 'the database' as const,
  },
  {
    label: 'both remote',
    target: { origin: REMOTE_ORIGIN, dbHosts: [REMOTE_DB] },
    named: 'APP_ORIGIN' as const,
  },
];

describe('accounts/AC-38: a local mail server with a target that is not local', () => {
  test.each(LOCAL_MAIL)('accounts/AC-38: mail server %s is refused for every remote target', (host) => {
    for (const { label, target, named } of REMOTE_TARGETS) {
      expect(check({ ...target, smtp: smtpUrl(host) }), label).toBe(notLocal(named));
    }
  });

  test.each(['smtp.example.invalid', 'localhost.example.invalid'])(
    'accounts/AC-38: mail server %s passes with any target',
    (host) => {
      const smtp = smtpUrl(host);
      expect(check({ smtp })).toBeNull();
      for (const { label, target } of REMOTE_TARGETS) expect(check({ ...target, smtp }), label).toBeNull();
    },
  );

  test.each(['127.0.0.1', 'test-db'])('accounts/AC-38: a local target with database %s passes', (dbHost) => {
    for (const host of LOCAL_MAIL) expect(check({ dbHosts: [dbHost], smtp: smtpUrl(host) }), host).toBeNull();
  });
});

const BAD_SMTP_URLS = [
  { label: 'not parseable', value: 'not a url' },
  { label: 'another scheme', value: `http://${USER}:${PASSWORD}@mail.example.invalid:1025` },
  { label: 'a host and port without a scheme', value: 'localhost:1025' },
  { label: 'no host', value: 'smtp://' },
  { label: 'no host with smtps', value: 'smtps:///' },
  { label: 'no host, one in a parameter', value: 'smtp://?host=mail.example.invalid' },
];
const BAD_ORIGINS = [
  { label: 'not parseable', value: 'not a url' },
  { label: 'no scheme', value: 'app.example.invalid' },
  { label: 'another scheme', value: 'ftp://app.example.invalid' },
];
const ANY_TARGET = [
  { label: 'local', dbHosts: ['127.0.0.1'] },
  { label: 'remote database', dbHosts: [REMOTE_DB] },
];

describe('accounts/AC-39: unusable and missing values', () => {
  test.each(BAD_SMTP_URLS)('accounts/AC-39: SMTP_URL with $label is not usable, with any target', ({ value }) => {
    for (const origin of [ORIGIN, REMOTE_ORIGIN]) {
      for (const { label, dbHosts } of ANY_TARGET) {
        expect(check({ origin, dbHosts, smtp: value }), `${origin}, ${label}`).toBe(BAD_SMTP);
      }
    }
  });

  test.each(BAD_ORIGINS)('accounts/AC-39: APP_ORIGIN with $label is not usable, with any target', ({ value }) => {
    for (const smtp of [smtpUrl('127.0.0.1'), smtpUrl('mail.example.invalid')]) {
      for (const { label, dbHosts } of ANY_TARGET) {
        expect(check({ origin: value, dbHosts, smtp }), label).toBe(BAD_ORIGIN);
      }
    }
  });

  test.each([undefined, ''])('accounts/AC-39: the value %j is reported as missing', (value) => {
    expect(check({ origin: value })).toBe(missing('APP_ORIGIN'));
    expect(check({ smtp: value })).toBe(missing('SMTP_URL'));
  });

  test.each([
    { label: 'both missing', origin: undefined, smtp: undefined, expected: missing('APP_ORIGIN') },
    { label: 'both unusable', origin: 'not a url', smtp: 'not a url', expected: BAD_ORIGIN },
    { label: 'APP_ORIGIN missing, SMTP_URL unusable', origin: '', smtp: 'not a url', expected: missing('APP_ORIGIN') },
    { label: 'APP_ORIGIN unusable, SMTP_URL missing', origin: 'not a url', smtp: '', expected: BAD_ORIGIN },
  ])('accounts/AC-39: with $label the text names APP_ORIGIN', ({ origin, smtp, expected }) => {
    expect(check({ origin, smtp })).toBe(expected);
  });

  test('accounts/AC-39: an unusable SMTP_URL wins over "is not local"', () => {
    expect(check({ origin: REMOTE_ORIGIN, smtp: 'http://127.0.0.1:1025' })).toBe(BAD_SMTP);
  });

  test('accounts/AC-39: no refusal holds a URL, host, user or password', () => {
    const secret = `${USER}:${PASSWORD}`;
    const refusals = [
      check({ origin: REMOTE_ORIGIN, smtp: smtpUrl('mailpit') }),
      check({ dbHosts: [REMOTE_DB], smtp: smtpUrl('mailpit') }),
      check({ smtp: `http://${secret}@mail.example.invalid:1025` }),
      check({ origin: `ftp://${secret}@app.example.invalid` }),
    ];

    for (const refusal of refusals) {
      expect(refusal).toEqual(expect.any(String));
      for (const part of [USER, PASSWORD, 'example.invalid', 'mailpit', 'postgres://', 'https://', 'ftp://']) {
        expect(refusal).not.toContain(part);
      }
    }
  });
});

const cwd = mkdtempSync(path.join(tmpdir(), 'mail-target-'));
afterAll(() => {
  rmSync(cwd, { recursive: true, force: true });
});

// The script with a full explicit environment: no terminal, no agent variable, nothing from the shell or .env.local.
function adminCreate(databaseHost: string) {
  return spawnSync(process.execPath, [path.join(ROOT, 'scripts/admin-create.mjs'), '--email', 'nobody@template.test'], {
    cwd,
    env: {
      PATH: process.env['PATH'] ?? '',
      APP_ORIGIN: REMOTE_ORIGIN,
      SMTP_URL: 'smtp://127.0.0.1:1',
      AUTH_SECRET: 'test-only-'.repeat(4),
      AUTH_DATABASE_URL: `postgres://auth_service:x@${databaseHost}:1/app`,
      MIGRATOR_DATABASE_URL: `postgres://app_migrator:x@${databaseHost}:1/app`,
    },
    encoding: 'utf8',
    timeout: 25_000,
  });
}

describe('accounts/AC-40: admin:create checks the mail server before any connection', () => {
  test(
    'accounts/AC-40: a remote APP_ORIGIN with a local mail server is the only text on stderr',
    { timeout: 30_000 },
    () => {
      const result = adminCreate('127.0.0.1');

      expect(result.stderr).toBe(`✗ ${notLocal('APP_ORIGIN')}\n`);
      expect(result.status).toBe(1);
    },
  );

  // Guard: holds before the build too.
  test('accounts/AC-40: a refused database URL gives the text of the database guard first', { timeout: 30_000 }, () => {
    const result = adminCreate(REMOTE_DB);

    expect(result.stderr).toBe(
      `✗ admin:create refuses: database on '${REMOTE_DB}' is not local or test; a person can run this in their own terminal, outside an agent session (docs/operations/eerste-admin.md)\n`,
    );
    expect(result.status).toBe(1);
  });
});

// Spec accountbeheer, "Mail server check", TLS (accounts/AC-44), written before the build.
const QUERY = 'admin:create refuses: SMTP_URL has a query or fragment; a parameter can turn TLS off';
const TARGETS = [{ label: 'a local target', target: {} }, ...REMOTE_TARGETS];

describe('accounts/AC-44: TLS to a mail server that is not local', () => {
  test.each([
    `${smtpUrl('smtp.example.invalid')}?requireTLS=false`,
    `smtps://${[USER, PASSWORD].join(':')}@smtp.example.invalid?tls.rejectUnauthorized=false`,
    `${smtpUrl('smtp.example.invalid')}#x`,
  ])('accounts/AC-44: a query or fragment is refused with any target, without the value (%#)', (smtp) => {
    for (const { label, target } of TARGETS) {
      const refusal = check({ ...target, smtp });

      expect(refusal, label).toBe(QUERY);
      for (const part of [USER, PASSWORD, 'example.invalid', 'requireTLS', 'rejectUnauthorized', 'smtp://']) {
        expect(refusal, label).not.toContain(part);
      }
    }
  });

  test('accounts/AC-44: a local mail server may have a query, but not the parameter service', () => {
    expect(check({ smtp: `${smtpUrl('127.0.0.1')}?pool=true` })).toBeNull();
    expect(check({ smtp: `${smtpUrl('127.0.0.1')}?service=gmail` })).toBe(QUERY);
  });

  test('accounts/AC-44: mailNeedsTls is false for every local mail server of AC-38', () => {
    expectNegativeTable({
      base: smtpUrl('smtp.example.invalid'),
      check: guard.mailNeedsTls,
      cases: LOCAL_MAIL.map((host) => ({ name: host, change: () => smtpUrl(host) })),
    });
  });

  test.each([
    'smtp.example.invalid',
    'localhost.example.invalid',
    '127.example.invalid',
    '127.0.0.1%2eexample.invalid',
  ])('accounts/AC-44: mailNeedsTls is true for %s', (host) => {
    expect(guard.mailNeedsTls(smtpUrl(host))).toBe(true);
  });
});
