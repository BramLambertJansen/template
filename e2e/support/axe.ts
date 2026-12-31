import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

export interface Violation {
  readonly rule: string;
  readonly elements: readonly string[];
}

// The only axe scan (framework §7): WCAG 2.0/2.1/2.2 A and AA. A violation names rule and element.
export async function axeViolations(page: Page): Promise<Violation[]> {
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  return result.violations.map((violation) => ({
    rule: violation.id,
    elements: violation.nodes.map((node) => node.target.join(' ')),
  }));
}

export async function scanAxe(page: Page): Promise<void> {
  const violations = await axeViolations(page);
  expect(violations.map(({ rule, elements }) => `${rule}: ${elements.join(', ')}`)).toStrictEqual([]);
}

// CSP violations appear as a console message; the e2e runs with CSP on (framework §6).
export function collectCspViolations(page: Page): string[] {
  const violations: string[] = [];
  page.on('console', (message) => {
    if (message.text().includes('Content Security Policy')) violations.push(message.text());
  });
  return violations;
}
