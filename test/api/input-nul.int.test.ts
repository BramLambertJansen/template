import { afterAll, expect, test } from 'vitest';
import { uniqueEmail } from '../auth/harness.ts';
import { createAccountTestApp, json } from './account-harness.ts';

const t = createAccountTestApp();
afterAll(() => t.close());

test('inviting, renaming and blocking answer VALIDATION, not 500, for a NUL', async () => {
  const { browser } = await t.account('admin');
  await t.enableTotp(browser);
  const name = 'a\u0000b';
  const responses = [
    await t.call(browser, 'POST /api/accounts/invite', { name, email: uniqueEmail('nul'), role: 'user' }),
    await t.call(browser, 'PATCH /api/me', { name }),
    await t.call(browser, 'POST /api/accounts/a%00b/block', {}),
  ];

  for (const response of responses) {
    expect([response.status, await json(response)]).toMatchObject([400, { code: 'VALIDATION' }]);
  }
});
