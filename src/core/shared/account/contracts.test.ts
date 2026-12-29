import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { rateLimitCategory } from '../contract.ts';
import { baseRoles, defineRoles } from '../roles.ts';
import { createAccountContracts, exportContract } from './contracts.ts';

// Spec account-module, "Routes and error codes": method, path, permission and rate limit category stay as in
// accountbeheer, accountbeheer-uitbreiding, privacy and rate-limit. Written out by hand.
const EXPECTED = [
  'DELETE /accounts/:id accounts:manage schrijven',
  'DELETE /accounts/:id/invitation accounts:invite duur',
  'DELETE /me/sessions/:id me:update schrijven',
  'GET /accounts accounts:read lezen',
  'GET /me me:read lezen',
  'GET /me/export app.use duur',
  'GET /me/sessions me:read lezen',
  'PATCH /me me:update schrijven',
  'POST /accounts/:id/activate accounts:manage schrijven',
  'POST /accounts/:id/block accounts:manage schrijven',
  'POST /accounts/:id/deactivate accounts:manage schrijven',
  'POST /accounts/:id/reinvite accounts:invite duur',
  'POST /accounts/:id/reset-link accounts:manage duur',
  'POST /accounts/:id/unblock accounts:manage schrijven',
  'POST /accounts/invite accounts:invite duur',
  'POST /me/email/bevestigen me:update duur',
  'POST /me/sessions/revoke-others me:update schrijven',
];

const INVITE = { name: 'Anna', email: 'anna@example.test' };
const WITH_PLANNER = defineRoles({ planner: { beheer: false } });

describe('createAccountContracts', () => {
  test('account-module/AC-13: all holds exactly the seventeen moved contracts', () => {
    const { all } = createAccountContracts(baseRoles);

    const listed = all.map(
      (contract) => `${contract.method} ${contract.path} ${contract.permission} ${rateLimitCategory(contract)}`,
    );

    expect(listed.sort()).toStrictEqual(EXPECTED);
  });

  test.each([
    { registry: 'with planner', roles: WITH_PLANNER, accepted: true },
    { registry: 'without planner', roles: baseRoles, accepted: false },
  ])(
    'account-module/AC-14: $registry the role filter and the invitation answer planner with $accepted',
    ({ roles, accepted }) => {
      const { accountsListContract, inviteContract, accountsSearch, inviteInput } = createAccountContracts(roles);
      const schemas = [
        { schema: accountsListContract.input, value: { role: 'planner' }, neighbour: { role: 'user' } },
        { schema: accountsSearch.api, value: { role: 'planner' }, neighbour: { role: 'user' } },
        { schema: inviteContract.input, value: { ...INVITE, role: 'planner' }, neighbour: { ...INVITE, role: 'user' } },
        { schema: inviteInput, value: { ...INVITE, role: 'planner' }, neighbour: { ...INVITE, role: 'user' } },
      ];

      for (const { schema, value, neighbour } of schemas) {
        expect(schema.safeParse(neighbour).success).toBe(true);
        expect(schema.safeParse(value).success).toBe(accepted);
      }
    },
  );
});

// Spec privacy, part D: a complete answer of format 2, written out by hand from "Data changes".
const EXPORT_AT = '2026-05-01T08:00:00+00:00';
const AUDIT_ROW = { at: EXPORT_AT, action: 'note.write', targetType: 'note', targetId: 'n1', details: {} };
const EXPORT_V2 = {
  format: 2,
  createdAt: EXPORT_AT,
  core: {
    account: {
      id: 'u1',
      name: 'Anna',
      email: 'anna@example.test',
      createdAt: EXPORT_AT,
      lastLoginAt: null,
      role: 'user',
    },
    sessions: [{ createdAt: EXPORT_AT, userAgent: null }],
    mails: [{ kind: 'core.invitation', status: 'queued', createdAt: EXPORT_AT }],
    audit: [
      { ...AUDIT_ROW, actor: 'self' },
      { ...AUDIT_ROW, actor: 'other' },
      { ...AUDIT_ROW, actor: 'system' },
    ],
  },
  app: {},
};

type Path = readonly (string | number)[];
const node = z.record(z.string(), z.unknown());

// A copy of the value with one change at the end of the path: a key renamed, or another value under it.
function changed(value: unknown, path: Path, change: { rename: string } | { value: unknown }): unknown {
  const [head, ...rest] = path;
  if (Array.isArray(value)) {
    return value.map((item: unknown, index) => (index === head ? changed(item, rest, change) : item));
  }
  const entries = Object.entries(node.parse(value)).map(([key, item]): [string, unknown] => {
    if (key !== head) return [key, item];
    if (rest.length > 0) return [key, changed(item, rest, change)];
    return 'rename' in change ? [change.rename, item] : [key, change.value];
  });
  return Object.fromEntries(entries);
}

// The names of format 1 by the path of the name of format 2 that replaced them.
const FORMAT1_NAMES: readonly (readonly [Path, string])[] = [
  [['format'], 'formaat'],
  [['createdAt'], 'gemaakt'],
  [['core'], 'kern'],
  [['core', 'account', 'name'], 'naam'],
  [['core', 'account', 'createdAt'], 'aangemaakt'],
  [['core', 'account', 'lastLoginAt'], 'laatsteLogin'],
  [['core', 'account', 'role'], 'rol'],
  [['core', 'sessions'], 'sessies'],
  [['core', 'sessions', 0, 'createdAt'], 'aangemaakt'],
  [['core', 'mails', 0, 'kind'], 'soort'],
  [['core', 'mails', 0, 'createdAt'], 'aangemaakt'],
  [['core', 'audit', 0, 'at'], 'tijd'],
  [['core', 'audit', 0, 'action'], 'actie'],
  [['core', 'audit', 0, 'targetType'], 'doeltype'],
  [['core', 'audit', 0, 'targetId'], 'doelId'],
];

// One key too many per level: a renamed key is refused as missing too, so only these rows prove .strict().
const [EXPORT_SESSION, EXPORT_MAIL] = [EXPORT_V2.core.sessions[0], EXPORT_V2.core.mails[0]];
const EXTRA_KEYS: readonly (readonly [string, unknown])[] = [
  ['envelope with an extra key', { ...EXPORT_V2, formaat: 1 }],
  ['core with an extra key', changed(EXPORT_V2, ['core'], { value: { ...EXPORT_V2.core, sessies: [] } })],
  [
    'core.account with an extra key',
    changed(EXPORT_V2, ['core', 'account'], { value: { ...EXPORT_V2.core.account, rol: 'user' } }),
  ],
  [
    'core.sessions.0 with an extra key',
    changed(EXPORT_V2, ['core', 'sessions'], { value: [{ ...EXPORT_SESSION, token: 'x' }] }),
  ],
  [
    'core.mails.0 with an extra key',
    changed(EXPORT_V2, ['core', 'mails'], { value: [{ ...EXPORT_MAIL, recipient: 'x' }] }),
  ],
  [
    'core.audit.0 with an extra key',
    changed(EXPORT_V2, ['core', 'audit'], { value: [{ ...AUDIT_ROW, actor: 'other', actorId: 'u2' }] }),
  ],
];

describe('exportContract.output', () => {
  const accepts = (value: unknown) => exportContract.output.safeParse(value).success;

  test('privacy/AC-28: a complete format 2 answer is accepted', () => {
    expect(accepts(EXPORT_V2)).toBe(true);
  });

  // Negative table in the shape of expectNegativeTable (lesson #401): first prove that the base holds, then change
  // exactly one thing per row. test/support/negative-table.ts uses node:util and does not fit this tsconfig.
  test('privacy/AC-28: one key too many is refused on every level', () => {
    expect(accepts(EXPORT_V2)).toBe(true);
    expect(EXTRA_KEYS.filter(([, value]) => accepts(value)).map(([name]) => name)).toStrictEqual([]);
  });

  test('privacy/AC-28: format 1, each name of format 1 and each actor of format 1 is refused', () => {
    expect(accepts(EXPORT_V2)).toBe(true);
    const cases: readonly (readonly [string, unknown])[] = [
      ['format 1', changed(EXPORT_V2, ['format'], { value: 1 })],
      ...FORMAT1_NAMES.map(
        ([path, rename]) => [`${path.join('.')} named ${rename}`, changed(EXPORT_V2, path, { rename })] as const,
      ),
      ...['zelf', 'ander', 'systeem'].map(
        (actor) => [`actor ${actor}`, changed(EXPORT_V2, ['core', 'audit', 0, 'actor'], { value: actor })] as const,
      ),
    ];
    for (const [, value] of cases) expect(value).not.toStrictEqual(EXPORT_V2);
    expect(cases.filter(([, value]) => accepts(value)).map(([name]) => name)).toStrictEqual([]);
  });
});
