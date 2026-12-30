import { defaultParseSearch } from '@tanstack/react-router';
import type { Browser, Page } from '@playwright/test';
import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { screens } from '../../e2e/screens.ts';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

// Spec screen-check: the entry of /admin/accounts searches for a mark of its own. The router reads a search value as
// JSON, so a mark that looks like a number (1234e567) would be searched as other text. Factory only.
const state = vi.hoisted(() => ({ named: new Array<string>() }));

vi.mock('node:crypto', async (original) => ({
  ...(await original<typeof import('node:crypto')>()),
  randomUUID: () => '1234e567-0000-4000-8000-000000000000',
}));
// Both need the stack at import.
vi.mock('../../e2e/support/accounts.ts', () => ({
  createAccount: (_role: string, { name }: { name: string }) => {
    state.named.push(name);
    return Promise.resolve({ email: 'blocked@e2e.test' });
  },
  invitationLink: vi.fn(),
}));
vi.mock('../../e2e/support/own-account.ts', () => ({ signInAs: vi.fn(), MAIL: {} }));

describe('screen-check/AC-24: the entry of /admin/accounts', () => {
  test('screen-check/AC-24: searches the mark its accounts carry, also when the uuid reads as a number', async () => {
    let visited = '';
    const answer = { ok: () => true, json: () => Promise.resolve({ items: [{ id: 'blocked' }] }) };
    const page = {
      url: () => 'http://app.test/',
      request: { post: () => Promise.resolve(answer), get: () => Promise.resolve(answer) },
      goto: (address: string) => Promise.resolve((visited = address)),
      getByRole: () => ({ filter: () => 'row' }),
    };

    await screens['/admin/accounts']({
      page: unsafeCast<Page>(page, 'only what this entry calls'),
      browser: unsafeCast<Browser>({}, 'not used by this entry'),
    });

    const { q: searched } = z.object({ q: z.unknown() }).parse(defaultParseSearch(new URL(visited, page.url()).search));
    expect(typeof searched).toBe('string');
    expect(state.named).toHaveLength(2);
    for (const name of state.named) expect(name).toContain(searched);
  });
});
