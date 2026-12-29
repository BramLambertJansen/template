import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { Heading } from './heading.tsx';

afterEach(cleanup);

// typografie-en-layout/AC-4
test.each([
  [2, 'H2', 'text-xl'],
  [3, 'H3', 'text-lg'],
  [4, 'H4', 'text-base'],
] as const)('typografie-en-layout/AC-4: Heading level %i renders %s with %s and font-semibold', (level, tag, size) => {
  render(
    <Heading level={level} id={`heading-${String(level)}`}>
      Heading
    </Heading>,
  );
  const heading = screen.getByRole('heading', { level, name: 'Heading' });
  expect(heading.tagName).toBe(tag);
  expect(heading.id).toBe(`heading-${String(level)}`);
  expect([...heading.classList]).toEqual(expect.arrayContaining([size, 'font-semibold']));
  for (const other of ['text-xl', 'text-lg', 'text-base'].filter((name) => name !== size))
    expect(heading.classList.contains(other)).toBe(false);
});

// Only for the typecheck (`pnpm typecheck`): h1 stays reserved for PageTitle and level is required.
function invalidHeadings() {
  return [
    // @ts-expect-error -- typografie-en-layout/AC-4: level 1 does not exist (h1 only via PageTitle)
    <Heading key="one" level={1}>
      Too high
    </Heading>,
    // @ts-expect-error -- typografie-en-layout/AC-4: level is required
    <Heading key="none">Without level</Heading>,
  ];
}

// typografie-en-layout/AC-4
test('typografie-en-layout/AC-4: without id there is no empty id on the heading', () => {
  render(<Heading level={2}>Without id</Heading>);
  expect(screen.getByRole('heading', { level: 2, name: 'Without id' }).hasAttribute('id')).toBe(false);
  expect(invalidHeadings()).toHaveLength(2);
});
