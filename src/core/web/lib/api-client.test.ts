import { afterEach, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { createApiClient } from './api-client.ts';

afterEach(() => vi.unstubAllGlobals());

describe.each(['GET', 'DELETE'] as const)('API client: %s query parameters', (method) => {
  const contract = {
    method,
    path: '/items/:id',
    input: z.object({
      id: z.string(),
      q: z.string().optional(),
      page: z.number().optional(),
      active: z.boolean().optional(),
    }),
    output: z.null(),
  } as const;
  const client = createApiClient<readonly [typeof contract]>();

  function captureRequest() {
    const transport = vi.fn(() => Promise.resolve(Response.json(null)));
    vi.stubGlobal('fetch', transport);
    return transport;
  }

  test('leaves out an explicit undefined and adds no empty query string', async () => {
    const transport = captureRequest();
    await client.call(`${contract.method} ${contract.path}`, {
      id: 'a/b',
      q: undefined,
      page: undefined,
      active: undefined,
    });
    expect(transport).toHaveBeenCalledWith('/api/items/a%2Fb', {
      method,
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
    });
  });

  test('keeps empty text, zero and false', async () => {
    const transport = captureRequest();
    await client.call(`${contract.method} ${contract.path}`, { id: 'one', q: '', page: 0, active: false });
    expect(transport).toHaveBeenCalledWith('/api/items/one?q=&page=0&active=false', expect.any(Object));
  });

  test('keeps the literal search term undefined', async () => {
    const transport = captureRequest();
    await client.call(`${contract.method} ${contract.path}`, { id: 'one', q: 'undefined', page: undefined });
    expect(transport).toHaveBeenCalledWith('/api/items/one?q=undefined', expect.any(Object));
  });
});
