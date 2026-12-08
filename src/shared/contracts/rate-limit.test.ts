import { expect, test } from 'vitest';
import { rateLimitCategory } from '#core/shared/contract.ts';
import { contracts } from './index.ts';

// Spec rate-limit: routes that send mail are `duur`; the rest follows the default per method. An app (or
// pnpm new:resource) adds routes; those fall under the default and do not break this test.
const categories = Object.fromEntries(contracts.map((c) => [`${c.method} ${c.path}`, rateLimitCategory(c)]));

test('rate limit per contract: uitnodigen en opnieuw uitnodigen zijn duur, lezen is lezen', () => {
  expect(categories).toMatchObject({
    'GET /me': 'lezen',
    'GET /accounts': 'lezen',
    'POST /accounts/invite': 'duur',
    'POST /accounts/:id/reinvite': 'duur',
  });
});

test('elke route heeft een geldige categorie', () => {
  for (const [route, category] of Object.entries(categories)) {
    expect(['lezen', 'schrijven', 'duur'], route).toContain(category);
  }
});
