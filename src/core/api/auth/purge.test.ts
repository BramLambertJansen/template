import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Pool } from 'pg';
import { describe, expect, test } from 'vitest';
import { AUTH_RATE_LIMIT_WINDOW_SECONDS } from '../../shared/limits.ts';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import { defineAccountPaths } from '../../shared/account/paths.ts';
import { createAuthOptions } from './options.ts';

// Spec achtergrondtaken (namespace jobs), jobs/AC-36 (unit part): Better Auth uses AUTH_RATE_LIMIT_WINDOW_SECONDS as
// rateLimit.window, and the installed better-auth is exactly 1.7.30. The int test (test/jobs/purge-auth.int.test.ts) tests
// the fourth 429.
const pool = unsafeCast<Pool>({}, 'test: createAuthOptions uses the pool only on a call of Better Auth');

function installedBetterAuthVersion(): string {
  const file = path.join(import.meta.dirname, '../../../../node_modules/better-auth/package.json');
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
  const version: unknown = typeof parsed === 'object' && parsed !== null ? Reflect.get(parsed, 'version') : undefined;
  return String(version);
}

describe('rate limit of Better Auth', () => {
  // Why exactly: in better-auth/dist/api/rate-limiter/index.mjs getDefaultSpecialRules gives /forget-password* (among others) its
  // own window of 60 s. AUTH_RATE_LIMIT_KEEP_SECONDS (60) in the purge job is tuned to that;
  // another version can have a longer window, and then the purge deletes rows that still count.
  test('jobs/AC-36: the installed better-auth is exactly 1.7.30 (getDefaultSpecialRules: 60 s)', () => {
    expect(installedBetterAuthVersion()).toBe('1.7.30');
  });

  test('jobs/AC-36: package.json pins better-auth to exactly 1.7.30 (no ^ or ~)', () => {
    const file = path.join(import.meta.dirname, '../../../../package.json');
    const manifest = readFileSync(file, 'utf8');

    expect(manifest).toMatch(/"better-auth":\s*"1\.7\.30"/);
  });

  test('jobs/AC-36: AUTH_RATE_LIMIT_WINDOW_SECONDS is 10 and stays below the longest window (60 s)', () => {
    expect(AUTH_RATE_LIMIT_WINDOW_SECONDS).toBe(10);
  });

  test('jobs/AC-36: createAuthOptions sets rateLimit.window = AUTH_RATE_LIMIT_WINDOW_SECONDS, in the database', () => {
    const options = createAuthOptions(
      {
        origin: 'https://app.example.test',
        secret: 'x'.repeat(32),
        paths: defineAccountPaths({}),
        sendInvitation: () => Promise.resolve(),
        appName: 'Example',
        // This test signs nobody in, so the policy is never asked.
        loginRequiresMfa: () => Promise.resolve(false),
      },
      pool,
      pool,
    );

    expect(options.rateLimit).toMatchObject({
      enabled: true,
      storage: 'database',
      window: AUTH_RATE_LIMIT_WINDOW_SECONDS,
    });
  });
});
