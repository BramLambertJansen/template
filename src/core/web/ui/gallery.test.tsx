import { uiTexts } from '../copy/ui.ts';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, expect, test } from 'vitest';
import { Gallery } from './gallery.tsx';

const show = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
const close = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close');
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});
afterAll(() => {
  for (const [key, descriptor] of [
    ['showModal', show],
    ['close', close],
  ] satisfies readonly (readonly [string, PropertyDescriptor | undefined])[]) {
    if (descriptor === undefined) Reflect.deleteProperty(HTMLDialogElement.prototype, key);
    else Object.defineProperty(HTMLDialogElement.prototype, key, descriptor);
  }
});
afterEach(cleanup);
const item = { id: '__proto__', src: '/land.svg', alt: 'Mountains', caption: 'Landscape' };
const base = { label: 'Photos', items: [item], unavailableText: 'Not available' };
const preview = { previewLabel: () => 'View', closeLabel: uiTexts.close };

// ui-data-display/AC-5
test('an error keeps the caption and a new src tries again; empty content is configurable', () => {
  const { rerender } = render(<Gallery {...base} />);
  expect(screen.getByRole('list', { name: 'Photos' })).toBeTruthy();
  expect(screen.getByRole('img', { name: 'Mountains' }).getAttribute('loading')).toBe('lazy');
  fireEvent.error(screen.getByRole('img', { name: 'Mountains' }));
  expect(screen.queryByRole('img')).toBeNull();
  expect(screen.getByText('Not available')).toBeTruthy();
  expect(screen.getByText('Landscape')).toBeTruthy();
  rerender(<Gallery {...base} items={[{ ...item, src: '/new.svg' }]} />);
  expect(screen.getByRole('img', { name: 'Mountains' }).getAttribute('src')).toBe('/new.svg');
  rerender(<Gallery {...base} items={[]} emptyContent="Empty gallery" />);
  expect(screen.getByText('Empty gallery')).toBeTruthy();
});

// ui-data-display/AC-5, ui-data-display/AC-8
test('the preview closes with cancel and restores the opener; removal focuses the gallery', () => {
  const { rerender } = render(<Gallery {...base} preview={preview} />);
  const opener = screen.getByRole('button', { name: 'View' });
  opener.focus();
  fireEvent.click(opener);
  fireEvent(
    screen.getByRole('dialog', { name: 'Landscape' }),
    new Event('cancel', { bubbles: true, cancelable: true }),
  );
  // The browser follows a non-cancelled cancel event with close.
  fireEvent(screen.getByRole('dialog'), new Event('close'));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(document.activeElement).toBe(opener);
  fireEvent.click(opener);
  rerender(<Gallery {...base} items={[]} preview={preview} />);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(document.activeElement?.getAttribute('aria-label')).toBe('Photos');
});

// ui-data-display/AC-5, ui-data-display/AC-8
test('a decorative preview without a caption has a name and invalid ids fail', () => {
  const { unmount } = render(
    <Gallery {...base} items={[{ id: 'decor', src: '/decor.svg', alt: '' }]} preview={preview} />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'View' }));
  expect(screen.getByRole('dialog', { name: 'View' })).toBeTruthy();
  unmount();
  expect(() => render(<Gallery {...base} items={[item, item]} />)).toThrow();
  expect(() => render(<Gallery {...base} items={[{ ...item, id: '' }]} />)).toThrow();
});
