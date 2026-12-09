import { describe, expect, test, vi } from 'vitest';
import type { Tx, WithUser } from '#core/api/db/types.ts';
import { unsafeCast } from '#core/shared/unsafe-cast.ts';
import { createLoginPolicy } from './login-policy.ts';

// The login policy (spec rollenregister, AC-6): login demands MFA for every admin role of the app's registry, not
// only for `admin`. Here with the spec's test registry; withUser is mocked (the role comes from user_roles).
vi.mock('#shared/roles.ts', async () => {
  const { defineRoles } = await import('#core/shared/roles.ts');
  return { roles: defineRoles({ planner: { beheer: false }, eigenaar: { beheer: true }, toezicht: { beheer: true } }) };
});

function withRole(role: string | null): { withUser: WithUser; calls: { strength: string; readOnly: boolean }[] } {
  const calls: { strength: string; readOnly: boolean }[] = [];
  const withUser: WithUser = (actor, work, options) => {
    calls.push({ strength: actor.sessionStrength, readOnly: options.readOnly === true });
    return work(unsafeCast<Tx>({}, 'test: the policy does not use tx'), { role });
  };
  return { withUser, calls };
}

async function requiresMfa(role: string | null): Promise<boolean> {
  return createLoginPolicy(withRole(role).withUser)('u1');
}

describe('createLoginPolicy', () => {
  test('rollenregister/AC-6: logging in as eigenaar, toezicht or admin requires MFA', async () => {
    expect(await Promise.all(['eigenaar', 'toezicht', 'admin'].map(requiresMfa))).toStrictEqual([true, true, true]);
  });

  test('rollenregister/AC-6: logging in as planner, user, a role outside the register or without a role requires no MFA', async () => {
    const outcomes = await Promise.all(['planner', 'user', 'spook', null].map(requiresMfa));

    expect(outcomes.filter(Boolean)).toStrictEqual([]);
    expect(outcomes).toHaveLength(4);
  });

  test('rollenregister/AC-6: the policy reads the role as a password session, read only, for the given user', async () => {
    const { withUser, calls } = withRole('eigenaar');
    await createLoginPolicy(withUser)('u1');

    expect(calls).toStrictEqual([{ strength: 'password', readOnly: true }]);
  });
});
