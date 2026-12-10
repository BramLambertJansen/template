import { inspect } from 'node:util';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { parseEnv, readEnv, Secret, secret, type SecretOptions } from './env.ts';

// Spec geheimen-in-env: secret() as the only schema for a secret of an integration.
// Test values built from repetition with a fictitious prefix, so Betterleaks does not see them as a real key.
const geldig = 'ab12'.repeat(10); // 40 bytes
const KEY = 'PARTNER_API_KEY';
const ENVS = ['local', 'test', 'staging', 'production'] as const;
type AppEnvName = (typeof ENVS)[number];

function stub(appEnv: string | undefined, value: string | undefined): void {
  vi.stubEnv('APP_ENV', appEnv);
  vi.stubEnv(KEY, value);
}

function readPartner(options?: SecretOptions): { PARTNER_API_KEY: Secret } {
  return readEnv((ctx) => z.object({ PARTNER_API_KEY: secret(ctx, options) }));
}

// Returns the thrown error; fails the test if readEnv does not throw.
function caught(run: () => unknown): Error {
  try {
    run();
  } catch (error) {
    if (error instanceof Error) return error;
    return new Error(`no Error thrown: ${String(error)}`);
  }
  throw new Error('readEnv did not throw');
}

// The message lines in the format of readEnv: '- <pad>: <regel>'.
function issueLines(error: Error): string[] {
  return error.message.split('\n').filter((line) => line.startsWith('- '));
}

// All substrings of four characters from the value (AC-6).
function substrings4(value: string): string[] {
  return Array.from({ length: value.length - 3 }, (_, index) => value.slice(index, index + 4));
}

function expectAccepted(value: string, options?: SecretOptions): void {
  const parsed = readPartner(options).PARTNER_API_KEY;
  expect(parsed).toBeInstanceOf(Secret);
  expect(parsed.reveal()).toBe(value);
}

function expectRejected(rule: string, options?: SecretOptions): void {
  const error = caught(() => readPartner(options));
  expect(error.message).toContain('Invalid environment (app-env)');
  expect(issueLines(error)).toContain(`- ${KEY}: ${rule}`);
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('secret(): rules per environment', () => {
  const missing = ENVS.flatMap(
    (appEnv) =>
      [
        [appEnv, 'missing', undefined],
        [appEnv, 'empty', ''],
      ] as const,
  );

  test.each(missing)(
    'geheimen-in-env/AC-1: %s, %s → exactly one message mandatory',
    (appEnv: AppEnvName, _label: string, value: string | undefined) => {
      stub(appEnv, value);

      const error = caught(() => readPartner({ livePattern: /^partner_live_/, testPattern: /^partner_test_/ }));

      expect(issueLines(error)).toStrictEqual([`- ${KEY}: mandatory`]);
    },
  );

  test.each([
    ['local', null],
    ['test', null],
    ['staging', 'shorter than 32 bytes'],
    ['production', 'shorter than 32 bytes'],
  ] as const)('geheimen-in-env/AC-2: 28 bytes in %s → %s', (appEnv: AppEnvName, rule: string | null) => {
    const short = 'ab12'.repeat(7);
    stub(appEnv, short);

    if (rule === null) expectAccepted(short);
    else expectRejected(rule);
  });

  test('geheimen-in-env/AC-2: minBytes 64 refuses 40 bytes in staging', () => {
    stub('staging', geldig);

    expectRejected('shorter than 64 bytes', { minBytes: 64 });
  });

  test.each([
    ['local', null],
    ['test', null],
    ['staging', 'contains a demo value'],
    ['production', 'contains a demo value'],
  ] as const)('geheimen-in-env/AC-3: demo value in %s → %s', (appEnv: AppEnvName, rule: string | null) => {
    const demo = `${geldig}-Demo`;
    stub(appEnv, demo);

    if (rule === null) expectAccepted(demo);
    else expectRejected(rule);
  });

  test.each([
    ['local', 'live key outside production'],
    ['test', 'live key outside production'],
    ['staging', 'live key outside production'],
    ['production', null],
  ] as const)('geheimen-in-env/AC-4: live key in %s → %s', (appEnv: AppEnvName, rule: string | null) => {
    const live = `partner_live_${geldig}`;
    const options = { livePattern: /^partner_live_/ };
    stub(appEnv, live);

    if (rule === null) expectAccepted(live, options);
    else expectRejected(rule, options);
  });

  test.each([
    ['local', null],
    ['test', null],
    ['staging', null],
    ['production', 'test key in production'],
  ] as const)('geheimen-in-env/AC-5: test key in %s → %s', (appEnv: AppEnvName, rule: string | null) => {
    const testKey = `partner_test_${geldig}`;
    const options = { testPattern: /^partner_test_/ };
    stub(appEnv, testKey);

    if (rule === null) expectAccepted(testKey, options);
    else expectRejected(rule, options);
  });
});

describe('secret(): message without the value', () => {
  test('geheimen-in-env/AC-6: three broken rules in staging, no part of the value, no cause', () => {
    // Too short (20 bytes), contains 'demo' (case-insensitive) and matches livePattern. Capitals in the value so that
    // the fixed rule text ('live-sleutel', 'demo-waarde') is itself no substring of the value.
    const value = 'partner_LIVE_Demo_q7';
    stub('staging', value);

    const error = caught(() => readPartner({ livePattern: /^partner_LIVE_/ }));

    expect(issueLines(error)).toStrictEqual([
      `- ${KEY}: shorter than 32 bytes`,
      `- ${KEY}: contains a demo value`,
      `- ${KEY}: live key outside production`,
    ]);
    const leaked = substrings4(value).filter((part) => error.message.includes(part));
    expect(leaked).toStrictEqual([]);
    expect(error.cause).toBeUndefined();
  });
});

describe('Secret: does not leak when serialised', () => {
  test('geheimen-in-env/AC-7: only reveal() gives the value', () => {
    stub('local', geldig);
    const k = readPartner().PARTNER_API_KEY;
    // As unknown: this way the test checks the runtime, not what the type promises. String() and a template literal
    // both go through ToPrimitive with hint 'string', so String() also covers `${k}`.
    const loose: unknown = k;

    expect(k.reveal()).toBe(geldig);
    expect(String(loose)).toBe('[secret]');
    expect(JSON.stringify({ k })).toBe('{"k":"[secret]"}');
    expect(inspect(k)).toBe('[secret]');
    // { ...k } copies exactly the own enumerable keys; there may be none.
    expect(Reflect.ownKeys(k)).toStrictEqual([]);
    const clone: unknown = structuredClone(k);
    expect(JSON.stringify(clone)).not.toContain(geldig);
    expect(inspect(clone)).not.toContain(geldig);
  });
});

describe('secret(): configuration error at startup', () => {
  test.each([
    ['minBytes 16', { minBytes: 16 }, 'secret(): minBytes lower than 32'],
    ['minBytes 32.5', { minBytes: 32.5 }, 'secret(): minBytes'],
    ['livePattern with flag g', { livePattern: /x/g }, 'secret(): pattern with flag g or y'],
    ['testPattern with flag g', { testPattern: /x/g }, 'secret(): pattern with flag g or y'],
    ['livePattern with flag y', { livePattern: /x/y }, 'secret(): pattern with flag g or y'],
  ] as const)(
    'geheimen-in-env/AC-8: %s fails in local too',
    (_label: string, options: SecretOptions, message: string) => {
      stub('local', geldig);

      const error = caught(() => readPartner(options));

      expect(error.message).toContain(message);
      expect(error.message).not.toContain('not yet built');
      expect(error.message).not.toContain('Invalid environment');
    },
  );
});

describe('readEnv with a schema function: APP_ENV first', () => {
  test.each([
    ['missing', undefined],
    ['unknown', 'prod'],
  ] as const)(
    'geheimen-in-env/AC-9: APP_ENV %s → error and function not called',
    (_label: string, appEnv: string | undefined) => {
      stub(appEnv, geldig);
      const build = vi.fn(() => z.object({ [KEY]: z.string() }));

      const error = caught(() => readEnv(build));

      expect(error.message).toContain('Invalid environment (app-env)');
      expect(issueLines(error).some((line) => line.startsWith('- APP_ENV: '))).toBe(true);
      expect(build).not.toHaveBeenCalled();
    },
  );

  test.each(ENVS)('geheimen-in-env/AC-9: APP_ENV %s arrives as ctx.appEnv', (appEnv: AppEnvName) => {
    stub(appEnv, geldig);
    const seen: string[] = [];

    readEnv((ctx) => {
      seen.push(ctx.appEnv);
      return z.object({ [KEY]: z.string() });
    });

    expect(seen).toStrictEqual([appEnv]);
  });
});

describe('regression: the existing form keeps working', () => {
  test.each([
    ['missing', undefined],
    ['unknown', 'prod'],
  ] as const)(
    'geheimen-in-env/AC-10: a plain schema does not read APP_ENV (APP_ENV %s)',
    (_label: string, appEnv: string | undefined) => {
      stub(appEnv, geldig);

      expect(readEnv(z.object({ [KEY]: z.string() }))).toStrictEqual({ [KEY]: geldig });
    },
  );

  test('geheimen-in-env/AC-10: AUTH_SECRET stays a string with the same messages', () => {
    const production = {
      APP_ENV: 'production',
      APP_ORIGIN: 'https://app.example.com',
      AUTH_BASE_URL: 'https://app.example.com',
      AUTH_SECRET: geldig,
      DATABASE_URL: 'postgres://api_user:Kp4wQ9zL2xR7@db.example.com:5432/app',
      AUTH_DATABASE_URL: 'postgres://auth_service:Vb8nM3cT6yH1@db.example.com:5432/app',
      JOBS_DATABASE_URL: 'postgres://app_jobs:Qw7zP2kL9xR4@db.example.com:5432/app',
      SMTP_URL: 'smtp://mail.example.com:587',
      CLIENT_IP_HEADER: 'x-real-ip',
    };

    expect(parseEnv(production).authSecret).toBe(geldig);
    const error = caught(() => parseEnv({ ...production, AUTH_SECRET: 'ab12-Demo' }));
    expect(issueLines(error)).toStrictEqual([
      '- AUTH_SECRET: shorter than 32 bytes',
      '- AUTH_SECRET: contains a demo value',
    ]);
  });
});
