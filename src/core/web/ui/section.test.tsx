import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { Section } from './section.tsx';

afterEach(cleanup);

// Every section of the catalogue is named after its title, also with spaces and commas in the title.
test('a section gets its title as accessible name', () => {
  render(
    <>
      <Section title="Form, Field and Input">
        <p>Content</p>
      </Section>
      <Section title="Dialog">
        <p>Content</p>
      </Section>
    </>,
  );

  expect(screen.getAllByRole('region').map((region) => region.getAttribute('aria-labelledby') !== null)).toStrictEqual([
    true,
    true,
  ]);
  expect(screen.getByRole('region', { name: 'Form, Field and Input' })).toBeDefined();
  expect(screen.getByRole('region', { name: 'Dialog' })).toBeDefined();
});

// Spec designsystem-toolbox: description and framed are optional; without both the section stays as it was.
test('without description and framed the heading is directly in the section and the content has no surface', () => {
  render(
    <Section title="Gewoon" id="gewoon">
      <p>Content</p>
    </Section>,
  );
  const region = screen.getByRole('region', { name: 'Gewoon' });
  expect(region.firstElementChild?.tagName).toBe('H2');
  expect(screen.getByText('Content').parentElement).toBe(region);
});

test('description is under the title and framed puts the content on its own surface', () => {
  render(
    <Section title="Voorbeeld" description="What you use this for." framed>
      <p>Content</p>
    </Section>,
  );
  const region = screen.getByRole('region', { name: 'Voorbeeld' });
  const heading = screen.getByRole('heading', { level: 2, name: 'Voorbeeld' });
  const description = screen.getByText('What you use this for.');
  expect(heading.compareDocumentPosition(description) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  const frame = screen.getByText('Content').parentElement;
  expect(frame).not.toBe(region);
  expect(frame?.parentElement).toBe(region);
});
