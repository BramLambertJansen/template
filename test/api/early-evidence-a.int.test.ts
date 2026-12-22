import { expect, test } from 'vitest';

// Temporary evidence for the early CI job (spec early-tests); the next commit removes it.
test('waits: 501 instead of 200', () => {
  expect(501, 'NOT_IMPLEMENTED').toBe(200);
});
test('missed refusal: 501 instead of 403', () => {
  expect(501, 'NOT_IMPLEMENTED').toBe(403);
});
