import { describe, expectTypeOf, test } from 'vitest';
import type { AuthConfig } from './options.ts';

// Spec account-module, "Login policy required": a server that forgets the policy does not compile, instead of quietly
// counting every password sign-in as completed. The claim is a type, so `pnpm typecheck` is what turns red.
type Policy = (userId: string) => Promise<boolean>;

describe('AuthConfig', () => {
  test('account-module/AC-101: loginRequiresMfa is exactly a policy function, without undefined', () => {
    expectTypeOf<AuthConfig['loginRequiresMfa']>().toEqualTypeOf<Policy>();
    // The other way to say it: a configuration without the field is not a complete one.
    type WithoutPolicy = Omit<AuthConfig, 'loginRequiresMfa'>;
    expectTypeOf<WithoutPolicy extends AuthConfig ? 'optional' : 'required'>().toEqualTypeOf<'required'>();
  });
});
