import { betterAuth, type BetterAuthPlugin } from 'better-auth';
import { createAuthEndpoint } from 'better-auth/api';
import pg from 'pg';
import { afterAll, describe, expect, test } from 'vitest';
import { defineAccountPaths } from '../../shared/account/paths.ts';
import { type AuthEndpoint, createAuthOptions, DISABLED_PATHS, DISABLED_PREFIXES, OPEN_ENDPOINTS } from './options.ts';

// Spec eigen-account, "Open and closed endpoints of Better Auth". No database: the pool never connects.
const pool = new pg.Pool({ connectionString: 'postgres://127.0.0.1:1/none' });
afterAll(async () => {
  await pool.end();
});

// Verbatim from the spec, not read from options.ts: otherwise the code is compared with itself.
const SPEC_OPEN = [
  'GET /get-session',
  'POST /get-session',
  'POST /sign-out',
  'POST /sign-in/email',
  'POST /reset-password',
  'POST /change-email',
  'POST /change-password',
  'POST /two-factor/enable',
  'POST /two-factor/disable',
  'POST /two-factor/get-totp-uri',
  'POST /two-factor/verify-totp',
  'POST /two-factor/verify-backup-code',
  'POST /two-factor/generate-backup-codes',
];
const SPEC_NEWLY_CLOSED = [
  '/sign-in/social',
  '/link-social',
  '/unlink-account',
  '/list-accounts',
  '/account-info',
  '/refresh-token',
  '/get-access-token',
  '/verify-password',
  '/delete-user/callback',
  '/ok',
  '/error',
];
// Stays listed although better-auth 1.7.30 registers it without a path (ADR 0113).
const SERVER_ONLY = '/two-factor/view-backup-codes';

interface Registered {
  readonly method: string;
  readonly path: string;
}

const name = ({ method, path }: Registered | AuthEndpoint): string => `${method} ${path}`;

function options() {
  const config = {
    origin: 'https://app.example.test',
    secret: 'x'.repeat(32),
    paths: defineAccountPaths({}),
    sendInvitation: async () => {},
    sendMail: async () => {},
    // This test signs nobody in, so the policy is never asked.
    loginRequiresMfa: () => Promise.resolve(false),
  };
  return createAuthOptions(config, pool, pool);
}

// Every entry of auth.api with a path, once per method.
function registeredEndpoints(plugins: readonly BetterAuthPlugin[] = []): Registered[] {
  const base = options();
  const { api } = betterAuth({ ...base, plugins: [...base.plugins, ...plugins] });
  return Object.values(api).flatMap((endpoint) => {
    const path: unknown = Reflect.get(endpoint, 'path');
    if (typeof path !== 'string') return [];
    const endpointOptions: unknown = Reflect.get(endpoint, 'options');
    const method: unknown =
      typeof endpointOptions === 'object' && endpointOptions !== null
        ? Reflect.get(endpointOptions, 'method')
        : undefined;
    const methods: readonly unknown[] = Array.isArray(method) ? method : [method];
    return methods.map((one) => ({ method: String(one), path }));
  });
}

// One line per difference between what is registered and the three lists of options.ts; empty when they agree.
function differences(registered: readonly Registered[]): string[] {
  const open = new Set(OPEN_ENDPOINTS.map(name));
  const present = new Set(registered.map(name));
  const paths = registered.map((endpoint) => endpoint.path);
  const perEndpoint = registered.flatMap((endpoint) => {
    const isOpen = open.has(name(endpoint));
    const isClosed =
      DISABLED_PATHS.includes(endpoint.path) || DISABLED_PREFIXES.some((prefix) => endpoint.path.startsWith(prefix));
    if (isOpen && isClosed) return [`open and closed: ${name(endpoint)}`];
    return isOpen || isClosed ? [] : [`on no list: ${name(endpoint)}`];
  });
  const goneOpen = [...open].filter((entry) => !present.has(entry));
  const gonePaths = DISABLED_PATHS.filter((path) => path !== SERVER_ONLY && !paths.includes(path));
  const gonePrefixes = DISABLED_PREFIXES.filter((prefix) => !paths.some((path) => path.startsWith(prefix)));
  const gone = [...goneOpen, ...gonePaths, ...gonePrefixes].map((entry) => `listed, not registered: ${entry}`);
  return [...perEndpoint, ...gone].sort();
}

function pluginWith(method: 'GET' | 'POST', path: string): BetterAuthPlugin {
  return {
    id: 'endpoints-test',
    endpoints: { endpointsTest: createAuthEndpoint(path, { method }, (ctx) => Promise.resolve(ctx.json({}))) },
  };
}

describe('open and closed endpoints of Better Auth', () => {
  test('eigen-account/AC-31: OPEN_ENDPOINTS is exactly the open list of the spec', () => {
    expect(OPEN_ENDPOINTS.map(name).sort()).toStrictEqual([...SPEC_OPEN].sort());
  });

  test('eigen-account/AC-31: the newly closed paths are in DISABLED_PATHS, the OAuth callback in DISABLED_PREFIXES', () => {
    expect(SPEC_NEWLY_CLOSED.filter((path) => !DISABLED_PATHS.includes(path))).toStrictEqual([]);
    expect(DISABLED_PREFIXES).toContain('/callback/');
    expect(DISABLED_PATHS).toContain(SERVER_ONLY);
  });

  test('eigen-account/AC-31: every registered method and path is open or closed, never both, and no list entry is stale', () => {
    expect(differences(registeredEndpoints())).toStrictEqual([]);
  });

  test('eigen-account/AC-31: an endpoint that a plugin adds is named', () => {
    const registered = registeredEndpoints([pluginWith('POST', '/added-by-plugin')]);

    expect(differences(registered)).toStrictEqual(['on no list: POST /added-by-plugin']);
  });

  test('eigen-account/AC-31: a listed path that is no longer registered is named', () => {
    const removed = ['/sign-out', '/update-user', '/callback/:id'];
    const registered = registeredEndpoints().filter((endpoint) => !removed.includes(endpoint.path));

    expect(differences(registered)).toStrictEqual([
      'listed, not registered: /callback/',
      'listed, not registered: /update-user',
      'listed, not registered: POST /sign-out',
    ]);
  });

  test('eigen-account/AC-31: a second method on an open path is named', () => {
    const registered = registeredEndpoints([pluginWith('GET', '/sign-out')]);

    expect(differences(registered)).toStrictEqual(['on no list: GET /sign-out']);
  });
});
