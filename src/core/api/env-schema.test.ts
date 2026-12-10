import { afterEach, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { parseEnv, readEnv } from './env.ts';

// Secrets rules from framework §6: outside local/test the env schema refuses each rule separately at startup.
const production = {
  APP_ENV: 'production',
  APP_ORIGIN: 'https://app.example.com',
  AUTH_BASE_URL: 'https://app.example.com',
  // Test values built from repetition: long enough for the schema, without resembling a real secret (Betterleaks).
  AUTH_SECRET: 'ab12'.repeat(10),
  DATABASE_URL: 'postgres://api_user:Kp4wQ9zL2xR7@db.example.com:5432/app',
  AUTH_DATABASE_URL: 'postgres://auth_service:Vb8nM3cT6yH1@db.example.com:5432/app',
  JOBS_DATABASE_URL: 'postgres://app_jobs:Qw7zP2kL9xR4@db.example.com:5432/app',
  SMTP_URL: 'smtp://mail.example.com:587',
  CLIENT_IP_HEADER: 'x-real-ip',
};

const local = {
  APP_ENV: 'local',
  APP_ORIGIN: 'http://localhost:5173',
  AUTH_BASE_URL: 'http://localhost:5173',
  AUTH_SECRET: 'local-demo-secret-change-per-environment-000000',
  DATABASE_URL: 'postgres://api_user:api_user@127.0.0.1:54322/app',
  AUTH_DATABASE_URL: 'postgres://auth_service:auth_service@127.0.0.1:54322/app',
  JOBS_DATABASE_URL: 'postgres://app_jobs:app_jobs@127.0.0.1:54322/app',
  SMTP_URL: 'smtp://127.0.0.1:54325',
};

describe('env-schema', () => {
  test('a valid production environment is accepted', () => {
    expect(parseEnv(production)).toMatchObject({
      appEnv: 'production',
      apiPort: 8787,
      appOrigin: 'https://app.example.com',
    });
  });

  test.each(['local', 'test'])('%s accepts the demo values from .env.example', (appEnv) => {
    expect(parseEnv({ ...local, APP_ENV: appEnv }).appEnv).toBe(appEnv);
  });

  test.each([
    ['APP_ENV missing', { APP_ENV: undefined }, 'APP_ENV'],
    ['unknown APP_ENV', { APP_ENV: 'prod' }, 'APP_ENV'],
    ['AUTH_SECRET shorter than 32 bytes', { AUTH_SECRET: 'ab12'.repeat(7) }, 'AUTH_SECRET: shorter than 32 bytes'],
    [
      'AUTH_SECRET with a demo value',
      { AUTH_SECRET: `${production.AUTH_SECRET}-demo` },
      'AUTH_SECRET: contains a demo value',
    ],
    ['AUTH_SECRET from .env.example', { AUTH_SECRET: local.AUTH_SECRET }, 'AUTH_SECRET: contains a demo value'],
    [
      'DATABASE_URL with a demo password',
      { DATABASE_URL: 'postgres://api_user:api_user@db.example.com/app' },
      'DATABASE_URL: empty or demo password',
    ],
    [
      'DATABASE_URL without a password',
      { DATABASE_URL: 'postgres://api_user@db.example.com/app' },
      'DATABASE_URL: empty or demo password',
    ],
    [
      'AUTH_DATABASE_URL with a demo password (parsed, encoded too)',
      { AUTH_DATABASE_URL: 'postgres://svc:%70ostgres@db.example.com/app' },
      'AUTH_DATABASE_URL: empty or demo password',
    ],
    [
      'APP_ORIGIN without https',
      { APP_ORIGIN: 'http://app.example.com', AUTH_BASE_URL: 'http://app.example.com' },
      'APP_ORIGIN: must be https',
    ],
    ['AUTH_BASE_URL without https', { AUTH_BASE_URL: 'http://app.example.com' }, 'AUTH_BASE_URL: must be https'],
    [
      'AUTH_BASE_URL ≠ APP_ORIGIN',
      { AUTH_BASE_URL: 'https://auth.example.com' },
      'AUTH_BASE_URL: must equal APP_ORIGIN',
    ],
    ['APP_ORIGIN with a path', { APP_ORIGIN: 'https://app.example.com/' }, 'APP_ORIGIN: only scheme, host and port'],
    ['DATABASE_URL not postgres', { DATABASE_URL: 'mysql://a:b@db/app' }, 'DATABASE_URL: not a postgres URL'],
    ['invalid API_PORT', { API_PORT: '70000' }, 'API_PORT: invalid port'],
    ['CLIENT_IP_HEADER missing', { CLIENT_IP_HEADER: undefined }, 'CLIENT_IP_HEADER: mandatory'],
    ['CLIENT_IP_HEADER invalid', { CLIENT_IP_HEADER: 'X-Real-IP' }, 'CLIENT_IP_HEADER: lowercase letters'],
  ])('refuses in production: %s', (_, override, message) => {
    expect(() => parseEnv({ ...production, ...override })).toThrow(message);
  });

  test('reports all errors at once', () => {
    expect(() => parseEnv({ ...production, AUTH_SECRET: 'short', APP_ORIGIN: 'http://x.example.com' })).toThrow(
      /AUTH_SECRET: shorter[\s\S]*APP_ORIGIN: must be https/,
    );
  });
});

describe('API_HOST and SHUTDOWN_TIMEOUT_MS (running outside pnpm dev)', () => {
  test('by default only reachable locally and 10 s to stop', () => {
    expect(parseEnv(production)).toMatchObject({ apiHost: '127.0.0.1', shutdownTimeoutMs: 10_000 });
  });

  test('an empty value counts as not set', () => {
    expect(parseEnv({ ...production, API_HOST: '', SHUTDOWN_TIMEOUT_MS: '' })).toMatchObject({
      apiHost: '127.0.0.1',
      shutdownTimeoutMs: 10_000,
    });
  });

  test.each(['0.0.0.0', '::', 'api.internal'])('accepts API_HOST %s', (host) => {
    expect(parseEnv({ ...production, API_HOST: host }).apiHost).toBe(host);
  });

  test('reads SHUTDOWN_TIMEOUT_MS', () => {
    expect(parseEnv({ ...production, SHUTDOWN_TIMEOUT_MS: '25000' }).shutdownTimeoutMs).toBe(25_000);
  });

  test.each([
    ['API_HOST with a space', { API_HOST: 'a b' }, 'API_HOST'],
    ['API_HOST as a URL', { API_HOST: 'http://0.0.0.0' }, 'API_HOST'],
    ['SHUTDOWN_TIMEOUT_MS zero', { SHUTDOWN_TIMEOUT_MS: '0' }, 'SHUTDOWN_TIMEOUT_MS'],
    ['SHUTDOWN_TIMEOUT_MS not a number', { SHUTDOWN_TIMEOUT_MS: 'ten' }, 'SHUTDOWN_TIMEOUT_MS'],
    ['SHUTDOWN_TIMEOUT_MS above 120 s', { SHUTDOWN_TIMEOUT_MS: '120001' }, 'SHUTDOWN_TIMEOUT_MS'],
  ])('refuses %s', (_, override, message) => {
    expect(() => parseEnv({ ...local, ...override })).toThrow(message);
  });
});

describe('readEnv (extension point for the app, ADR 0040)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  test('an app reads its own variable without changing core', () => {
    vi.stubEnv('APP_FEATURE_LIMIT', '7');

    expect(readEnv(z.object({ APP_FEATURE_LIMIT: z.coerce.number().int() }))).toStrictEqual({ APP_FEATURE_LIMIT: 7 });
  });

  test('fails at startup on an invalid app variable', () => {
    vi.stubEnv('APP_FEATURE_LIMIT', 'many');

    expect(() => readEnv(z.object({ APP_FEATURE_LIMIT: z.coerce.number().int() }))).toThrow('APP_FEATURE_LIMIT');
  });

  // Finding readenv-empty-string-inconsistent: same rule as the core schema (`KEY=` in a .env file counts as not set).
  test('an empty value counts as not set, as in the core schema', () => {
    vi.stubEnv('FILES_LOCAL_DIR', '');

    expect(readEnv(z.object({ FILES_LOCAL_DIR: z.string().min(1).optional() }))).toStrictEqual({
      FILES_LOCAL_DIR: undefined,
    });
  });

  test('an empty mandatory app variable fails as missing, in the schema function too', () => {
    vi.stubEnv('APP_ENV', 'local');
    vi.stubEnv('APP_FEATURE_LIMIT', '');

    expect(() => readEnv(() => z.object({ APP_FEATURE_LIMIT: z.coerce.number().int() }))).toThrow(
      /APP_FEATURE_LIMIT: .*(?:expected number|NaN)/,
    );
  });
});

describe('WEB_DIR (production image, ADR 0049)', () => {
  test('not set or empty: no SPA from the API server', () => {
    expect(parseEnv(production).webDir).toBeUndefined();
    expect(parseEnv({ ...production, WEB_DIR: '' }).webDir).toBeUndefined();
  });

  test('set: the directory with the build', () => {
    expect(parseEnv({ ...production, WEB_DIR: '/app/dist/web' }).webDir).toBe('/app/dist/web');
  });
});
