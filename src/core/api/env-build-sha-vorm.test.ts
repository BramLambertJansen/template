import { expect, test } from 'vitest';
import { parseEnv } from './env.ts';

// Spec release-versie (docs/template/specs/release-versie.md), AC-7: BUILD_SHA is optional, 7 to 40 lowercase
// hexadecimal characters; empty counts as not set; any other shape refuses the environment with the name in the message
// and without the value.
const local = {
  APP_ENV: 'local',
  APP_ORIGIN: 'http://localhost:5173',
  AUTH_BASE_URL: 'http://localhost:5173',
  AUTH_SECRET: 'ab12'.repeat(10),
  DATABASE_URL: 'postgres://db.example.test:5432/app',
  AUTH_DATABASE_URL: 'postgres://db.example.test:5432/app',
  JOBS_DATABASE_URL: 'postgres://db.example.test:5432/app',
  SMTP_URL: 'smtp://mail.example.test:2525',
};

const SEVEN = 'abc1234';
const FORTY = '0123456789abcdef'.repeat(2) + '01234567';

test('release-versie/AC-7: without BUILD_SHA the environment is valid and buildSha undefined', () => {
  expect(parseEnv(local).buildSha).toBeUndefined();
});

test('release-versie/AC-7: an empty BUILD_SHA counts as not set', () => {
  expect(parseEnv({ ...local, BUILD_SHA: '' }).buildSha).toBeUndefined();
});

test.each([
  ['seven characters', SEVEN],
  ['forty characters', FORTY],
])('release-versie/AC-7: %s: valid', (_case, value) => {
  expect(value).toHaveLength(_case === 'seven characters' ? 7 : 40);
  expect(parseEnv({ ...local, BUILD_SHA: value }).buildSha).toBe(value);
});

test.each([
  ['six characters', 'abc123'],
  ['41 characters', `${FORTY}a`],
  ['a capital letter', 'ABC1234'],
  ['one capital letter among lowercase letters', 'abC1234'],
  ['a character outside hexadecimal', 'abc123g'],
  ['a hyphen', 'abc-1234'],
  ['a trailing space', 'abc1234 '],
  ['a trailing line break', 'abc1234\n'],
])('release-versie/AC-7: %s: refused with the name BUILD_SHA and without the value', (_case, value) => {
  let message = '';
  try {
    parseEnv({ ...local, BUILD_SHA: value });
  } catch (error) {
    message = error instanceof Error ? error.message : String(error);
  }
  expect(message).toContain('Invalid environment (env)');
  expect(message).toContain('BUILD_SHA');
  expect(message).not.toContain(value);
});
