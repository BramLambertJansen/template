import { expect, test } from 'vitest';
import { driftWaarschuwing } from '../../scripts/kit/check-docs-drift.mjs';

// Spec release-versie (docs/template/specs/release-versie.md), AC-10: the change list of the template is in
// docs/template-changelog.md and therefore counts as a doc; check-docs-drift itself does not change.
test('release-versie/AC-10: docs/template-changelog.md bij een wijziging in src/ is stil', () => {
  expect(driftWaarschuwing(['src/api/routes/notes.ts', 'docs/template-changelog.md'])).toBeNull();
});

test('release-versie/AC-10: dezelfde codewijziging zonder de wijzigingenlijst geeft de waarschuwing wel', () => {
  expect(driftWaarschuwing(['src/api/routes/notes.ts'])).toContain('src/ wijzigt (1 bestand)');
});
