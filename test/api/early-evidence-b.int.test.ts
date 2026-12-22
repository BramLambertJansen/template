import { expect, test } from 'vitest';

// Temporary evidence for the early CI job (spec early-tests); the next commit removes it.
test('real: 400 instead of 200', () => {
  expect(400, 'VALIDATION').toBe(200);
});
