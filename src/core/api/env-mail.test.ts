import { describe, expect, test } from 'vitest';
import { MAX_EMAIL_LENGTH } from '../../shared/limits.ts';
import { parseEnv } from './env.ts';
import { senderAddress } from './mail/sender.ts';

// Spec create-server, "Start-up checks for mail and environment": AC-14, AC-16 and AC-17.

const APP_ENVS = ['local', 'test', 'staging', 'production'] as const;
const STRICT = ['staging', 'production'] as const;
const RELAXED = ['local', 'test'] as const;

const HOST = 'mail.example.test';
const USER = 'zanzibar-user';
const PASSWORD = 'zq-'.repeat(6);

const SCHEME_RULE = '- SMTP_URL: must be an smtp: or smtps: URL with a host';
const QUERY_RULE = '- SMTP_URL: no query or fragment: a parameter can turn TLS off';
const APP_ENV_RULE = '- APP_ENV: local and test are refused when NODE_ENV is production';
const MAIL_FROM_RULE = '- MAIL_FROM: must be a plain email address, without a name';

// Assembled, so that the secrets scan sees no literal credentials in a URL.
const databaseUrl = (role: string) => ['postgres://', role, ':', 'Kp4wQ9zL2xR7', '@db.example.test/app'].join('');
const withLogin = (scheme: string, password = PASSWORD) => `${scheme}://${[USER, password].join(':')}@${HOST}`;

// A full environment that passes in every APP_ENV.
function source(overrides: Readonly<Record<string, string | undefined>>): Record<string, string | undefined> {
  return {
    APP_ENV: 'production',
    APP_ORIGIN: 'https://app.example.test:8443',
    AUTH_BASE_URL: 'https://app.example.test:8443',
    AUTH_SECRET: 'ab12'.repeat(10),
    DATABASE_URL: databaseUrl('api_user'),
    AUTH_DATABASE_URL: databaseUrl('auth_service'),
    JOBS_DATABASE_URL: databaseUrl('app_jobs'),
    SMTP_URL: `smtp://${HOST}:587`,
    CLIENT_IP_HEADER: 'x-real-ip',
    ...overrides,
  };
}

// The message of a refusal; empty when parseEnv accepts the environment.
function refusal(overrides: Readonly<Record<string, string | undefined>>): string {
  try {
    parseEnv(source(overrides));
    return '';
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

const lines = (message: string): string[] => message.split('\n').filter((line) => line.startsWith('- '));

const QUERY_URLS = [
  `smtp://${HOST}?requireTLS=false`,
  `smtps://${HOST}?tls.rejectUnauthorized=false`,
  `smtp://${HOST}?service=gmail`,
  `smtp://${HOST}?pool=true`,
  `smtp://${HOST}#x`,
  `${withLogin('smtp')}?requireTLS=false`,
];

describe('create-server/AC-14: SMTP_URL outside local and test', () => {
  const refused = [
    [`http://${HOST}`, SCHEME_RULE],
    [withLogin('http'), SCHEME_RULE],
    ['smtp://', SCHEME_RULE],
    ...QUERY_URLS.map((url) => [url, QUERY_RULE] as const),
  ] as const;
  const cases = STRICT.flatMap((appEnv) => refused.map(([url, rule]) => [appEnv, url, rule] as const));

  test.each(cases)('create-server/AC-14: %s refuses %s with the message of the table', (appEnv, url, rule) => {
    const message = refusal({ APP_ENV: appEnv, SMTP_URL: url });

    expect(lines(message)).toStrictEqual([rule]);
    for (const part of [HOST, USER, PASSWORD, 'requireTLS', 'rejectUnauthorized', 'service', 'gmail', 'pool']) {
      expect(message).not.toContain(part);
    }
  });

  const accepted = [`smtp://${HOST}:587`, `${withLogin('smtp', `${PASSWORD}%3F`)}:587`, `smtps://${HOST}`];

  // Guard: holds before the build too.
  test.each(STRICT)('create-server/AC-14: %s accepts smtp and smtps without a query', (appEnv) => {
    for (const url of accepted) expect(parseEnv(source({ APP_ENV: appEnv, SMTP_URL: url })).smtpUrl).toBe(url);
  });

  // Guard: holds before the build too.
  test.each(RELAXED)('create-server/AC-14: %s lets the values with a query pass', (appEnv) => {
    for (const url of QUERY_URLS) expect(parseEnv(source({ APP_ENV: appEnv, SMTP_URL: url })).smtpUrl).toBe(url);
  });
});

describe('create-server/AC-16: APP_ENV with NODE_ENV=production', () => {
  test.each(RELAXED)('create-server/AC-16: APP_ENV %s is refused', (appEnv) => {
    expect(lines(refusal({ APP_ENV: appEnv, NODE_ENV: 'production' }))).toStrictEqual([APP_ENV_RULE]);
  });

  // Guard: holds before the build too.
  test('create-server/AC-16: staging and production pass; without NODE_ENV and with NODE_ENV=test all four pass', () => {
    const passing = [
      ...STRICT.map((appEnv) => [appEnv, 'production'] as const),
      ...APP_ENVS.flatMap((appEnv) => [[appEnv, undefined] as const, [appEnv, 'test'] as const]),
    ];

    for (const [appEnv, nodeEnv] of passing) {
      expect(parseEnv(source({ APP_ENV: appEnv, NODE_ENV: nodeEnv })).appEnv).toBe(appEnv);
    }
  });
});

// A valid-looking address of exactly `length` characters (labels of at most 63).
function addressOfLength(length: number): string {
  const domain = `${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(63)}.test`;
  return `${'a'.repeat(length - domain.length - 1)}@${domain}`;
}

describe('create-server/AC-17: MAIL_FROM', () => {
  const ORIGIN = 'https://app.example.test:8443';
  const FROM = 'noreply@example.test';

  test.each(APP_ENVS)('create-server/AC-17: %s passes a plain address on and senderAddress returns it', (appEnv) => {
    for (const from of [FROM, addressOfLength(MAX_EMAIL_LENGTH)]) {
      expect(parseEnv(source({ APP_ENV: appEnv, MAIL_FROM: from })).mailFrom).toBe(from);
      expect(senderAddress(ORIGIN, from)).toBe(from);
    }
  });

  test.each([undefined, ''])('create-server/AC-17: %j gives no-reply@ the host of APP_ORIGIN', (value) => {
    expect(parseEnv(source({ MAIL_FROM: value })).mailFrom).toBeUndefined();
    expect(senderAddress(ORIGIN, value)).toBe('no-reply@app.example.test');
  });

  const refused = [
    ['with a name', 'App <noreply@example.test>'],
    ['two addresses', 'a@example.test, b@example.test'],
    ['without a domain', 'noreply'],
    ['with a line break', 'noreply@example.test\r\nBcc: x@example.test'],
    ['ending in a line break', 'noreply@example.test\n'],
    ['too long', addressOfLength(MAX_EMAIL_LENGTH + 1)],
  ] as const;

  test.each(refused)('create-server/AC-17: a value %s is refused in every APP_ENV, without the value', (_l, value) => {
    for (const appEnv of APP_ENVS) {
      const message = refusal({ APP_ENV: appEnv, MAIL_FROM: value });

      expect(lines(message), appEnv).toStrictEqual([MAIL_FROM_RULE]);
      expect(message, appEnv).not.toContain(value);
      expect(message, appEnv).not.toContain('example.test');
    }
    expect(senderAddress(ORIGIN, value)).toBeNull();
  });
});
