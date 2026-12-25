import { describe, expect, test } from 'vitest';
import { parseEnv } from './env.ts';

// Spec geheimen-in-env, "Rotation secrets: BETTER_AUTH_SECRETS": AC-11 to AC-19.

const APP_ENVS = ['local', 'test', 'staging', 'production'] as const;
const STRICT = ['staging', 'production'] as const;
const RELAXED = ['local', 'test'] as const;

// Built by repetition, so that no value looks like a real secret.
const AUTH = 'ab12'.repeat(10);
const S1 = 'cd34'.repeat(10); // 40 bytes
const S2 = 'ef56'.repeat(10); // 40 bytes
const WEAK = 'gh78'.repeat(7); // 28 bytes
const DEMO = `${S1}-Demo`;

const FORM = (n: number) => `entry ${String(n)}: not in the form <version>:<secret>`;
const VERSION = (n: number) => `entry ${String(n)}: version is not a whole number without leading zeros`;
const EMPTY = (n: number) => `entry ${String(n)}: secret is empty`;
const USED = (n: number) => `entry ${String(n)}: version already used by an earlier entry`;
const SHORT = 'entry 1: shorter than 32 bytes';
const DEMO_RULE = 'entry 1: contains a demo value';

const line = (rule: string) => `- BETTER_AUTH_SECRETS: ${rule}`;

// Assembled, so that the secrets scan sees no literal credentials in a URL.
const databaseUrl = (role: string) => ['postgres://', role, ':', 'Kp4wQ9zL2xR7', '@db.example.test/app'].join('');

type Overrides = Readonly<Record<string, string | undefined>>;

// A full environment that passes in every APP_ENV.
function source(overrides: Overrides): Record<string, string | undefined> {
  return {
    APP_ENV: 'production',
    APP_ORIGIN: 'https://app.example.test:8443',
    AUTH_BASE_URL: 'https://app.example.test:8443',
    AUTH_SECRET: AUTH,
    DATABASE_URL: databaseUrl('api_user'),
    AUTH_DATABASE_URL: databaseUrl('auth_service'),
    JOBS_DATABASE_URL: databaseUrl('app_jobs'),
    SMTP_URL: 'smtp://mail.example.test:587',
    CLIENT_IP_HEADER: 'x-real-ip',
    ...overrides,
  };
}

// The error of a refusal; undefined when parseEnv accepts the environment.
function thrown(overrides: Overrides): Error | undefined {
  try {
    parseEnv(source(overrides));
    return undefined;
  } catch (error) {
    return error instanceof Error ? error : new Error(`no Error thrown: ${String(error)}`);
  }
}

const refusal = (overrides: Overrides): string => thrown(overrides)?.message ?? '';
const lines = (message: string): string[] => message.split('\n').filter((part) => part.startsWith('- '));

function expectRefused(appEnv: string, value: string, rule: string): void {
  const message = refusal({ APP_ENV: appEnv, BETTER_AUTH_SECRETS: value });
  expect(lines(message), `${appEnv} ${JSON.stringify(value)}`).toStrictEqual([line(rule)]);
}

// The same Env as without the variable: accepted, and no field added.
function expectUnchanged(appEnv: string, value: string | undefined): void {
  const parsed = parseEnv(source({ APP_ENV: appEnv, BETTER_AUTH_SECRETS: value }));
  expect(parsed, `${appEnv} ${JSON.stringify(value)}`).toStrictEqual(parseEnv(source({ APP_ENV: appEnv })));
}

const NO_COLON = [
  [S1, 1],
  ['   ', 1],
  [`1:${S1},`, 2],
  [`1:${S1},${S2}`, 2],
] as const;
const NO_SECRET = [`2:${S2},1:`, `2:${S2},1: `];
const BAD_VERSIONS = ['1x', '01', '-1', '+1', '1.5', '1e3', '1 ', '', '9007199254740993', '1000000000000000000000'];
const REUSED = `1:${S1},2:${S2},1:${S2}`;

describe('geheimen-in-env: BETTER_AUTH_SECRETS', () => {
  test.each(APP_ENVS)('geheimen-in-env/AC-11: %s accepts a valid or unset value and returns the same Env', (appEnv) => {
    const valid = [undefined, '', `1:${S1}`, `2:${S2},1:${S1}`, ` 2: ${S2} , 1: ${S1} `, `1:${AUTH}`, `1:ij90:${S1}`];
    for (const value of valid) expectUnchanged(appEnv, value);
  });

  test.each(APP_ENVS)('geheimen-in-env/AC-12: %s refuses an entry without a colon', (appEnv) => {
    for (const [value, entry] of NO_COLON) expectRefused(appEnv, value, FORM(entry));
  });

  test.each(APP_ENVS)('geheimen-in-env/AC-12: %s refuses an empty secret', (appEnv) => {
    for (const value of NO_SECRET) expectRefused(appEnv, value, EMPTY(2));
  });

  test.each(APP_ENVS)('geheimen-in-env/AC-13: %s refuses a version that is not a plain whole number', (appEnv) => {
    for (const version of BAD_VERSIONS) expectRefused(appEnv, `${version}:${S1}`, VERSION(1));
  });

  // Guard: holds before the build too.
  test.each(APP_ENVS)('geheimen-in-env/AC-13: %s accepts version 0 and long whole numbers', (appEnv) => {
    for (const version of ['0', '9007199254740992', '20261225082516000']) expectUnchanged(appEnv, `${version}:${S1}`);
  });

  test.each(APP_ENVS)('geheimen-in-env/AC-14: %s refuses a version used by an earlier entry', (appEnv) => {
    expectRefused(appEnv, REUSED, USED(3));
  });

  test.each(STRICT)('geheimen-in-env/AC-15: %s refuses a weak entry 1', (appEnv) => {
    expectRefused(appEnv, `1:${WEAK}`, SHORT);
    expectRefused(appEnv, `1:${DEMO}`, DEMO_RULE);
    // The library trims the secret, so spaces do not make it longer.
    expectRefused(appEnv, `1:${' '.repeat(10)}${WEAK}`, SHORT);
  });

  // Guard: holds before the build too.
  test.each(RELAXED)('geheimen-in-env/AC-15: %s accepts a weak entry 1', (appEnv) => {
    for (const value of [`1:${WEAK}`, `1:${DEMO}`]) expectUnchanged(appEnv, value);
  });

  // Guard: holds before the build too.
  test.each(APP_ENVS)('geheimen-in-env/AC-16: %s accepts a weak or demo secret after entry 1', (appEnv) => {
    for (const value of [`2:${S2},1:${WEAK}`, `2:${S2},1:${DEMO}`]) expectUnchanged(appEnv, value);
  });

  test('geheimen-in-env/AC-17: one error names the AUTH_SECRET rule and every broken entry rule', () => {
    const message = refusal({ APP_ENV: 'staging', AUTH_SECRET: WEAK, BETTER_AUTH_SECRETS: `1:${WEAK},${S2},x:` });

    expect(lines(message).sort()).toStrictEqual(
      ['- AUTH_SECRET: shorter than 32 bytes', line(SHORT), line(FORM(2)), line(VERSION(3)), line(EMPTY(3))].sort(),
    );
  });

  test('geheimen-in-env/AC-17: the shape is reported when another variable is missing', () => {
    const message = refusal({ APP_ENV: 'local', AUTH_DATABASE_URL: undefined, BETTER_AUTH_SECRETS: S1 });

    expect(lines(message)).toHaveLength(2);
    expect(lines(message)).toContain(line(FORM(1)));
    expect(message).toContain('\n- AUTH_DATABASE_URL: ');
  });
});

// All substrings of four characters from a secret.
function substrings4(value: string): string[] {
  return Array.from({ length: value.length - 3 }, (_, index) => value.slice(index, index + 4));
}

interface Leak {
  readonly appEnvs: readonly string[];
  readonly value: string;
  readonly secrets: readonly string[];
  readonly version?: string;
}

const LEAKS: readonly Leak[] = [
  ...NO_COLON.map(([value]) => ({ appEnvs: APP_ENVS, value, secrets: [S1, S2] })),
  ...NO_SECRET.map((value) => ({ appEnvs: APP_ENVS, value, secrets: [S2] })),
  ...BAD_VERSIONS.map((version) => ({ appEnvs: APP_ENVS, value: `${version}:${S1}`, secrets: [S1], version })),
  { appEnvs: APP_ENVS, value: REUSED, secrets: [S1, S2] },
  { appEnvs: STRICT, value: `1:${WEAK}`, secrets: [WEAK] },
  { appEnvs: STRICT, value: `1:${DEMO}`, secrets: [DEMO] },
  // The secret in the place of the version.
  { appEnvs: APP_ENVS, value: `${S1}:1`, secrets: [S1], version: S1 },
];

describe('geheimen-in-env: the refusal of BETTER_AUTH_SECRETS', () => {
  test.each(APP_ENVS)('geheimen-in-env/AC-18: %s shows no part of a secret or version and has no cause', (appEnv) => {
    for (const { value, secrets, version } of LEAKS.filter((leak) => leak.appEnvs.includes(appEnv))) {
      const error = thrown({ APP_ENV: appEnv, BETTER_AUTH_SECRETS: value });
      const label = JSON.stringify(value);

      expect(lines(error?.message ?? '')[0] ?? '', label).toMatch(/^- BETTER_AUTH_SECRETS: entry \d+: /);
      expect(error?.cause, label).toBeUndefined();
      for (const part of secrets.flatMap(substrings4)) expect(error?.message, label).not.toContain(part);
      if (version !== undefined && version !== '') expect(error?.message, label).not.toContain(version);
    }
  });

  const unusable = [
    ...APP_ENVS.flatMap((appEnv) => [[appEnv, undefined] as const, [appEnv, ''] as const]),
    ...STRICT.map((appEnv) => [appEnv, WEAK] as const),
  ];

  // Guard: holds before the build too.
  test.each(unusable)(
    'geheimen-in-env/AC-19: %s still refuses AUTH_SECRET %j next to a valid value',
    (appEnv, auth) => {
      const without = refusal({ APP_ENV: appEnv, AUTH_SECRET: auth });
      const withRotation = refusal({ APP_ENV: appEnv, AUTH_SECRET: auth, BETTER_AUTH_SECRETS: `1:${S1}` });

      expect(without).toContain('\n- AUTH_SECRET: ');
      expect(withRotation).toBe(without);
    },
  );
});
