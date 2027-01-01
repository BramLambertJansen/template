import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { Skeleton, type SkeletonProps } from './skeleton.tsx';

// Spec loading-and-messages: the gray rows. Every bar (also the round of a list) carries data-skeleton-bar.
afterEach(cleanup);

const bars = (root: ParentNode) => [...root.querySelectorAll('[data-skeleton-bar]')];

function draw(props: SkeletonProps): Element {
  const { container } = render(<Skeleton {...props} />);
  expect(container.children).toHaveLength(1);
  const root = container.firstElementChild;
  if (root === null) throw new Error('nothing drawn');
  return root;
}

describe('loading-and-messages/AC-1: the number of rows and columns', () => {
  test('loading-and-messages/AC-1: without props it draws three lines', () => {
    const root = draw({});
    expect(bars(root)).toHaveLength(3);
    expect(root.querySelectorAll('table, ul, li')).toHaveLength(0);
  });

  test.each([1, 5])('loading-and-messages/AC-1: lines draws %i lines', (rows) => {
    expect(bars(draw({ shape: 'lines', rows }))).toHaveLength(rows);
  });

  test.each([1, 5])('loading-and-messages/AC-1: a list draws %i items with a round, two lines and a bar', (rows) => {
    const items = [...draw({ shape: 'list', rows }).querySelectorAll('ul > li')];
    expect(items).toHaveLength(rows);
    for (const item of items) expect(bars(item)).toHaveLength(4);
  });

  test.each([1, 5])('loading-and-messages/AC-1: a card draws a title bar and %i lines', (rows) => {
    expect(bars(draw({ shape: 'card', rows }))).toHaveLength(rows + 1);
  });

  test.each([
    { columns: 2, rows: 4 },
    { columns: 6, rows: 1 },
  ])('loading-and-messages/AC-1: a table of $columns columns draws a heading and $rows rows', ({ columns, rows }) => {
    const root = draw({ shape: 'table', columns, rows });
    const heads = [...root.querySelectorAll('thead tr > th')];
    const lines = [...root.querySelectorAll('tbody > tr')];

    expect(root.querySelectorAll('thead tr')).toHaveLength(1);
    expect(heads).toHaveLength(columns);
    expect(lines).toHaveLength(rows);
    for (const line of lines) expect(line.querySelectorAll(':scope > td')).toHaveLength(columns);
    for (const cell of [...heads, ...root.querySelectorAll('td')]) expect(bars(cell).length).toBeGreaterThan(0);
    // The heading shows bars, no words.
    expect(root.textContent).toBe('');
  });

  test('loading-and-messages/AC-1: a table without rows given has three', () => {
    expect(draw({ shape: 'table', columns: 2 }).querySelectorAll('tbody > tr')).toHaveLength(3);
  });
});

const SHAPES: readonly SkeletonProps[] = [
  { shape: 'lines' },
  { shape: 'list' },
  { shape: 'card' },
  { shape: 'table', columns: 3 },
];

describe('loading-and-messages/AC-2: only a picture', () => {
  test.each(SHAPES)(
    'loading-and-messages/AC-2: the shape $shape is hidden and holds nothing that takes focus',
    (props) => {
      const root = draw(props);

      expect(root.getAttribute('aria-hidden')).toBe('true');
      expect(bars(root).length).toBeGreaterThan(0);
      const focusable = 'a[href], area[href], button, input, select, textarea, iframe, summary, audio, video';
      expect([
        ...root.querySelectorAll(`${focusable}, [tabindex], [contenteditable]:not([contenteditable="false"])`),
      ]).toStrictEqual([]);
      expect(root.getAttribute('tabindex')).toBeNull();
      expect(root.querySelectorAll('[role="region"]')).toHaveLength(0);
    },
  );
});
