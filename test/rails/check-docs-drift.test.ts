import { expect, test } from 'vitest';
import { driftVanRepo, driftWaarschuwing } from '../../scripts/kit/check-docs-drift.mjs';

// check:docs-drift (AGENTS.md "Docs in dezelfde PR"): warns on src/ without docs/ or CHANGELOG.md, never on tests or
// generated files, and stays silent when the doc changes along.
test('src/ without a doc gives a warning', () => {
  expect(driftWaarschuwing(['src/api/routes/notes.ts'])).toContain('src/ changes (1 file)');
});

test.each([['docs/specs/notes.md'], ['CHANGELOG.md']])('%s with a change in src/ is silent', (doc) => {
  expect(driftWaarschuwing(['src/api/routes/notes.ts', doc])).toBeNull();
});

test('only tests, generated files or non-src are silent', () => {
  expect(
    driftWaarschuwing(['src/api/notes.test.ts', 'src/web/routeTree.gen.ts', 'src/api/db/schema.ts', 'package.json']),
  ).toBeNull();
});

test('an unreadable base is a warning, not an error', () => {
  expect(driftVanRepo('.', 'does-not-exist-ref')).toContain('cannot be read');
});
