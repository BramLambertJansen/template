import { expect, test } from 'vitest';
import { vrijePoort } from './nieuwe-app-kit.ts';

// A released port can come straight back from the system. A test that asked for an occupied and a free port then got one
// number for both, and dev.mjs named API_PORT where the test expected WEB_PORT. This many draws from the ephemeral
// range always hold repeats when the helper does not filter them.
test('vrijePoort never hands out the same port twice in one test file', async () => {
  const ports: number[] = [];
  for (let i = 0; i < 2000; i++) ports.push(await vrijePoort());
  expect(new Set(ports).size).toBe(ports.length);
});
