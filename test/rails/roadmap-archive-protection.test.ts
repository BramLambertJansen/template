import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

test('CODEOWNERS mirrors the protection of the roadmap archive', () => {
  expect(readFileSync('.github/CODEOWNERS', 'utf8')).toMatch(/^\/docs\/roadmap-archief\.md\s+@\S+/m);
});
