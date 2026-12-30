import { expect, test } from 'vitest';
import { rateLimitCategory } from '#core/shared/contract.ts';
import { contracts } from './index.ts';

// Spec rate-limit: routes that send mail are `expensive`; the rest follows the default per method. An app (or
// pnpm new:resource) adds routes; those fall under the default and do not break this test.
const categories = Object.fromEntries(contracts.map((c) => [`${c.method} ${c.path}`, rateLimitCategory(c)]));

test('rate limit per contract: invite and reinvite are expensive, reads are read', () => {
  expect(categories).toMatchObject({
    'GET /me': 'read',
    'GET /accounts': 'read',
    'POST /accounts/invite': 'expensive',
    'POST /accounts/:id/reinvite': 'expensive',
  });
});

test('every route has a valid category', () => {
  for (const [route, category] of Object.entries(categories)) {
    expect(['read', 'write', 'expensive'], route).toContain(category);
  }
});
