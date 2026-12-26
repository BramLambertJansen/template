import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { beforeAll, describe, expect, test } from 'vitest';
import { bronVan } from '../../scripts/kit/feiten-secties.mjs';
import { accountContracts } from '../../src/shared/account.ts';

// Spec account-module, "Facts script": the handler folder follows from the routes that the module has.
const REPO = path.join(import.meta.dirname, '../..');
const IN_CORE = 'src/core/api/account/';
const IN_APP = 'src/api/routes/';

const MODULE_ROUTES = [
  'GET /api/me',
  'GET /api/accounts',
  'POST /api/accounts/invite',
  'POST /api/accounts/:id/reinvite',
  'DELETE /api/accounts/:id/invitation',
  'POST /api/accounts/:id/reset-link',
  'POST /api/accounts/:id/block',
  'POST /api/accounts/:id/unblock',
  'POST /api/accounts/:id/deactivate',
  'POST /api/accounts/:id/activate',
  'DELETE /api/accounts/:id',
  // The six other routes under /me (spec account-module, PR 5).
  'PATCH /api/me',
  'GET /api/me/sessions',
  'DELETE /api/me/sessions/:id',
  'POST /api/me/sessions/revoke-others',
  'POST /api/me/email/bevestigen',
  'GET /api/me/export',
];

const APP_ROUTES = [
  // The five of files.
  'POST /api/files',
  'POST /api/files/:id/complete',
  'GET /api/files',
  'GET /api/files/:id/download',
  'DELETE /api/files/:id',
];

const handlers = new Map<string, string>();

beforeAll(() => {
  const run = spawnSync(process.execPath, ['scripts/kit/feiten.mjs', 'routes'], { cwd: REPO, encoding: 'utf8' });
  if (run.status !== 0) throw new Error(`feiten.mjs routes: ${run.stderr}`);
  for (const [, route = '', folder = ''] of run.stdout.matchAll(/^- (\S+ \S+) · .*\(handler: ([^)]+)\)$/gm)) {
    handlers.set(route, folder);
  }
});

const listed = (routes: readonly string[]) => Object.fromEntries(routes.map((route) => [route, handlers.get(route)]));
const all = (routes: readonly string[], folder: string) => Object.fromEntries(routes.map((route) => [route, folder]));

describe('feiten.mjs routes', () => {
  test('account-module/AC-40: the seventeen routes of the module have their handler in core', () => {
    expect(listed(MODULE_ROUTES)).toStrictEqual(all(MODULE_ROUTES, IN_CORE));
  });

  test('account-module/AC-40: the routes of files have their handler in the app', () => {
    expect(listed(APP_ROUTES)).toStrictEqual(all(APP_ROUTES, IN_APP));
  });

  test('account-module/AC-40: a contract of the module without its route in core gets the app folder', () => {
    const source = (folder: string) => `src/core/shared/account/ (handler: ${folder})`;
    const none = { account: accountContracts, handled: new Set<object>() };
    const every = { account: accountContracts, handled: new Set<object>(accountContracts.all) };

    expect(accountContracts.all.map((contract) => bronVan(contract, every))).toStrictEqual(
      accountContracts.all.map(() => source(IN_CORE)),
    );
    expect(accountContracts.all.map((contract) => bronVan(contract, none))).toStrictEqual(
      accountContracts.all.map(() => source(IN_APP)),
    );
  });
});
