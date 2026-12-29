import { describe, expect, test } from 'vitest';
import { showsBuildInfo } from './schil-voorbeeld.ts';

// Spec release-versie, addendum: /design-system makes no call outside /api/me (design-system/AC-10, R-WEB-08), so there
// AppLayout fetches no buildInfo and there is no footer.
describe('release-versie/AC-14: no buildInfo on /design-system', () => {
  test('release-versie/AC-14: all paths show the footer, except /design-system (also with a slash)', () => {
    const paths = ['/', '/accounts', '/account', '/design-systemen', '/design-system', '/design-system/'];
    expect(paths.filter(showsBuildInfo)).toStrictEqual(['/', '/accounts', '/account', '/design-systemen']);
  });
});
