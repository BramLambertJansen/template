import { randomUUID } from 'node:crypto';
import { afterAll, expect, test } from 'vitest';
import { z } from 'zod';
import { encodeCursor } from '../../src/core/shared/cursor.ts';
import { createAccountTestApp } from './account-harness.ts';

// The account list has page numbers (spec page-buttons): it takes no cursor at all. What a cursor's content gives is
// proven on the helper (src/core/api/route/list-query.test.ts).
const answerSchema = z.object({
  items: z.array(z.object({ id: z.string() })),
  page: z.number(),
  total: z.object({ count: z.number() }),
});

const t = createAccountTestApp();
afterAll(() => t.close());

test('any cursor gives 400 VALIDATION, also with a date, an invalid date or none', async () => {
  const admin = await t.account('admin');
  await t.enableTotp(admin.browser);
  for (const sort of ['newest', 'oldest']) {
    for (const date of ['2026-01-02T03:04:05Z', 'not-a-timestamp', '2026-02-30T12:00:00Z', '']) {
      const cursor = encodeCursor([sort, date, 'id']);
      const response = await t.call(admin.browser, `GET /api/accounts?sort=${sort}&cursor=${cursor}`);
      expect(response.status, `${sort} ${date}`).toBe(400);
      expect(await response.json()).toMatchObject({ code: 'VALIDATION' });
    }
  }
});

test.each(['newest', 'oldest'])('pages with %s keep the order of microseconds without losing rows', async (sort) => {
  const admin = await t.account('admin');
  await t.enableTotp(admin.browser);
  const prefix = `micro-${randomUUID()}`;
  await t.migrator.query(
    `with inserted as (
    insert into better_auth."user" (id, name, email, "emailVerified", "createdAt")
    select $1 || '-' || n, $1 || n, $1 || n || '@template.test', true,
      '2026-01-01T12:00:00Z'::timestamptz + n * interval '1 microsecond'
    from generate_series(1, 26) as n returning id
  ) select app.assign_role(id, 'user') from inserted`,
    [prefix],
  );
  const page = async (number: number) => {
    const query = `q=${prefix}&sort=${sort}&page=${String(number)}`;
    const response = await t.call(admin.browser, `GET /api/accounts?${query}`);
    expect(response.status).toBe(200);
    return answerSchema.parse(await response.json());
  };

  const first = await page(1);
  const second = await page(2);

  const oldest = Array.from({ length: 26 }, (_, index) => `${prefix}-${String(index + 1)}`);
  const expected = sort === 'oldest' ? oldest : oldest.toReversed();
  expect(first.items.map((row) => row.id)).toStrictEqual(expected.slice(0, 25));
  expect(second.items.map((row) => row.id)).toStrictEqual(expected.slice(25));
  expect([first.total.count, second.total.count]).toStrictEqual([26, 26]);
});

test('the accounts list answers VALIDATION, not 500, for a NUL in q and in a cursor (lijstpagina/AC-25)', async () => {
  const admin = await t.account('admin');
  await t.enableTotp(admin.browser);

  for (const query of [
    'q=a%00da',
    `sort=name-asc&cursor=${encodeCursor(['name-asc', 'a\u0000da', admin.userId])}`,
    `sort=newest&cursor=${encodeCursor(['newest', '2026-01-02T03:04:05+16:00', admin.userId])}`,
  ]) {
    const response = await t.call(admin.browser, `GET /api/accounts?${query}`);
    expect.soft(response.status, query).toBe(400);
    expect.soft(await response.json(), query).toMatchObject({ code: 'VALIDATION' });
  }
});
