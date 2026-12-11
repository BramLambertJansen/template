import { expect, test } from 'vitest';
import { checkEnv } from '../../rails/hooks/lib/check-env.mjs';

// ADR 0045: the anchor is for the hooks themselves and stays out of the environment of the checks that the workflow
// hook starts.
test('RAILS_ANKER disappears from the environment of the checks, the rest stays', () => {
  const env = checkEnv({ PATH: '/bin', RAILS_ANKER: 'abc' }, undefined);

  expect(env).toStrictEqual({ PATH: '/bin' });
});

test('extra variables of the caller win and cannot bring RAILS_ANKER back via the base', () => {
  const env = checkEnv({ RAILS_ANKER: 'abc', A: '1' }, { A: '2', B: '3' });

  expect(env).toStrictEqual({ A: '2', B: '3' });
});
