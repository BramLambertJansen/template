import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { Section } from './section.tsx';

afterEach(cleanup);

// typografie-en-layout/AC-7: Section renders its title via Heading level 2; the visible behaviour stays the same.
// The source requirement (Section uses Heading) is in test/ui/typography-and-layout.test.ts.
test('typografie-en-layout/AC-7: h2 with text-xl font-semibold, region by name and aria-labelledby to the h2', () => {
  render(
    <Section title="Dialog">
      <p>Content</p>
    </Section>,
  );
  const heading = screen.getByRole('heading', { level: 2, name: 'Dialog' });
  expect(heading.tagName).toBe('H2');
  expect([...heading.classList]).toEqual(expect.arrayContaining(['text-xl', 'font-semibold']));
  const region = screen.getByRole('region', { name: 'Dialog' });
  expect(heading.id).not.toBe('');
  expect(region.getAttribute('aria-labelledby')).toBe(heading.id);
});

// typografie-en-layout/AC-7
test('typografie-en-layout/AC-7: with landmark={false} aria-labelledby is absent and the h2 stays', () => {
  const view = render(
    <Section title="Dialog" landmark={false}>
      <p>Content</p>
    </Section>,
  );
  expect(screen.queryByRole('region')).toBeNull();
  expect(view.container.querySelector('section')?.hasAttribute('aria-labelledby')).toBe(false);
  expect(screen.getByRole('heading', { level: 2, name: 'Dialog' }).tagName).toBe('H2');
});
