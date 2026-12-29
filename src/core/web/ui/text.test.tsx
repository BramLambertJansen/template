import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { Text } from './text.tsx';

afterEach(cleanup);

function classesOf(element: HTMLElement) {
  return [...element.classList];
}

// typografie-en-layout/AC-1
test('typografie-en-layout/AC-1: Text without props is a p with text-base, text-foreground and font-normal', () => {
  render(<Text>Default text</Text>);
  const element = screen.getByText('Default text');
  expect(element.tagName).toBe('P');
  expect(classesOf(element)).toEqual(expect.arrayContaining(['text-base', 'text-foreground', 'font-normal']));
});

// typografie-en-layout/AC-1
test.each([
  ['span', 'SPAN'],
  ['div', 'DIV'],
] as const)('typografie-en-layout/AC-1: Text as="%s" renders exactly that element', (as, tag) => {
  const view = render(<Text as={as}>Content</Text>);
  expect(screen.getByText('Content').tagName).toBe(tag);
  expect(view.container.querySelector('p')).toBeNull();
});

// typografie-en-layout/AC-2
test('typografie-en-layout/AC-2: size="sm" gives text-sm and no text-base', () => {
  render(<Text size="sm">Small text</Text>);
  const classes = classesOf(screen.getByText('Small text'));
  expect(classes).toContain('text-sm');
  expect(classes).not.toContain('text-base');
});

// typografie-en-layout/AC-2
test('typografie-en-layout/AC-2: size="base" gives text-base and no text-sm', () => {
  render(<Text size="base">Base text</Text>);
  const classes = classesOf(screen.getByText('Base text'));
  expect(classes).toContain('text-base');
  expect(classes).not.toContain('text-sm');
});

// typografie-en-layout/AC-2
test('typografie-en-layout/AC-2: tone="muted" gives text-muted-foreground and no text-foreground', () => {
  render(<Text tone="muted">Muted text</Text>);
  const classes = classesOf(screen.getByText('Muted text'));
  expect(classes).toContain('text-muted-foreground');
  expect(classes).not.toContain('text-foreground');
});

// typografie-en-layout/AC-2
test('typografie-en-layout/AC-2: weight="medium" gives font-medium and no font-normal', () => {
  render(<Text weight="medium">Emphasis</Text>);
  const classes = classesOf(screen.getByText('Emphasis'));
  expect(classes).toContain('font-medium');
  expect(classes).not.toContain('font-normal');
});

// typografie-en-layout/AC-3
test('typografie-en-layout/AC-3: aria-live and id pass through; className comes next to the recipe classes', () => {
  render(
    <Text aria-live="polite" id="status-line" className="truncate" size="sm" tone="muted">
      3 accounts getoond.
    </Text>,
  );
  const element = screen.getByText('3 accounts getoond.');
  expect(element.getAttribute('aria-live')).toBe('polite');
  expect(element.id).toBe('status-line');
  expect(classesOf(element)).toEqual(
    expect.arrayContaining(['truncate', 'text-sm', 'text-muted-foreground', 'font-normal']),
  );
});
