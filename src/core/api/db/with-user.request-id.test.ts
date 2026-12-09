import type { Pool } from 'pg';
import { describe, expect, expectTypeOf, test, vi } from 'vitest';
import { UserId } from '../../shared/ids.ts';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import type { WithUserOptions } from './types.ts';
import { createWithUser } from './with-user.ts';

// requestId in withUser (spec audit-log AC-4, OV-A2): mandatory in the type, and an empty value throws before a connection
// is taken (just like an empty userId).
const actor = { userId: UserId.parse('u1'), sessionStrength: 'mfa' } as const;

describe('withUser: requestId (audit/AC-4)', () => {
  test('an empty requestId throws and takes no connection', async () => {
    const connect = vi.fn();
    const pool = unsafeCast<Pool>({ connect }, 'test: only connect is touched, and that must not happen');
    const withUser = createWithUser(pool);

    await expect(withUser(actor, () => Promise.resolve(null), { requestId: '' })).rejects.toThrow('empty requestId');
    expect(connect).not.toHaveBeenCalled();
  });

  test('an empty requestId throws with readOnly and rateLimit too', async () => {
    const connect = vi.fn();
    const pool = unsafeCast<Pool>({ connect }, 'test: only connect is touched, and that must not happen');
    const withUser = createWithUser(pool);

    await expect(
      withUser(actor, () => Promise.resolve(null), {
        requestId: '',
        readOnly: true,
        rateLimit: { bucket: 'lezen', windowSeconds: 60, max: 1 },
      }),
    ).rejects.toThrow('empty requestId');
    expect(connect).not.toHaveBeenCalled();
  });

  test('the type demands a requestId of type string (without requestId the call does not compile)', () => {
    expectTypeOf<WithUserOptions['requestId']>().toEqualTypeOf<string>();
    expectTypeOf<{ readonly readOnly: true }>().not.toExtend<WithUserOptions>();
    expectTypeOf<{ readonly requestId: string }>().toExtend<WithUserOptions>();
  });
});
