import { expect, test } from 'vitest';
import { driftWaarschuwing } from '../../scripts/kit/check-docs-drift.mjs';

// Spec release-versie (docs/template/specs/release-versie.md), AC-10: the change list of the template is in
// docs/template-changelog.md and therefore counts as a doc; check-docs-drift itself does not change.
test('release-versie/AC-10: docs/template-changelog.md with a change in src/ is silent', () => {
  expect(driftWaarschuwing(['src/api/routes/notes.ts', 'docs/template-changelog.md'])).toBeNull();
});

test('release-versie/AC-10: the same code change without the change list does give the warning', () => {
  expect(driftWaarschuwing(['src/api/routes/notes.ts'])).toContain('src/ changes (1 file)');
});
