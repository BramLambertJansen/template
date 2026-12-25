import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { isDev, readWebEnv } from './env.ts';

describe('readWebEnv', () => {
  test('reads and validates the VITE_ variables of the app', () => {
    const schema = z.object({ VITE_APP_NAME: z.string().min(1) });

    expect(readWebEnv(schema, { VITE_APP_NAME: 'Template', SECRET: 'x' })).toStrictEqual({ VITE_APP_NAME: 'Template' });
    expect(() => readWebEnv(schema, {})).toThrow();
  });

  test('a key without VITE_ in the schema is refused: it does not belong in the browser', () => {
    expect(() => readWebEnv(z.object({ AUTH_SECRET: z.string() }), {})).toThrow('not AUTH_SECRET');
  });

  test('isDev follows Vite (in Vitest: true)', () => {
    expect(isDev).toBe(true);
  });
});
