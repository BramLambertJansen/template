import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

// The only axe scan (framework §7): WCAG 2.0/2.1/2.2 A and AA. A violation names rule and element.
export async function scanAxe(page: Page): Promise<void> {
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const violations = result.violations.map(
    (violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`,
  );
  expect(violations).toStrictEqual([]);
}

// CSP violations appear as a console message; the e2e runs with CSP on (framework §6).
export function collectCspViolations(page: Page): string[] {
  const violations: string[] = [];
  page.on('console', (message) => {
    if (message.text().includes('Content Security Policy')) violations.push(message.text());
  });
  return violations;
}
