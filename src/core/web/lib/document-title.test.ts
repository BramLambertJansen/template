import { expect, test } from 'vitest';
import { formatDocumentTitle } from './document-title.ts';

// Page title per screen (WCAG 2.4.2): screen first, then the app name from index.html.
test.each([
  ['Accounts', 'My App', 'Accounts · My App'],
  ['My App', 'My App', 'My App'],
  ['Accounts', '', 'Accounts'],
])('%s in %s → %s', (title, app, expected) => {
  expect(formatDocumentTitle(title, app)).toBe(expected);
});
