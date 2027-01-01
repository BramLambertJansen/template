import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Download, Eye } from 'lucide-react';
import { createRef } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { RowActions } from './row-actions.tsx';

afterEach(cleanup);

// Spec tabs-and-row-actions: the actions of one table row, as icons or behind three dots.
const DOTS = 'Actions for Anna';

const dots = () => screen.getByRole('button', { name: DOTS });
const icon = (name: string) => screen.getByRole('button', { name });
const menuTexts = () => screen.getAllByRole('menuitem').map((item) => item.textContent);
const openWithEnter = () => fireEvent.keyDown(dots(), { key: 'Enter' });

function handlers() {
  return { view: vi.fn(), download: vi.fn(), rename: vi.fn(), remove: vi.fn() };
}

interface Show {
  readonly busy?: boolean;
  readonly viewBusy?: boolean;
}

function full(calls: ReturnType<typeof handlers>, { busy = false, viewBusy = false }: Show = {}) {
  return (
    <RowActions
      label={DOTS}
      busy={busy}
      shown={[
        { label: 'View', icon: Eye, onSelect: calls.view, busy: viewBusy },
        { label: 'Download', icon: Download, onSelect: calls.download },
      ]}
      menu={[
        { label: 'Rename', onSelect: calls.rename },
        { label: 'Delete', onSelect: calls.remove },
      ]}
    />
  );
}

test('tabs-and-row-actions/AC-21: the shown actions are named icon buttons, then the dots open exactly the menu', async () => {
  const calls = handlers();
  const ref = createRef<HTMLButtonElement>();
  render(
    <RowActions
      label={DOTS}
      menuButtonRef={ref}
      shown={[
        { label: 'View', icon: Eye, onSelect: calls.view },
        { label: 'Download', icon: Download, onSelect: calls.download },
      ]}
      menu={[
        { label: 'Rename', onSelect: calls.rename },
        { label: 'Delete', onSelect: calls.remove },
      ]}
    />,
  );

  const buttons = screen.getAllByRole('button');
  expect(buttons).toStrictEqual([icon('View'), icon('Download'), dots()]);
  expect(buttons.map((button) => button.textContent)).toStrictEqual(['', '', '']);
  expect(buttons.map((button) => button.querySelectorAll('svg[aria-hidden="true"]').length)).toStrictEqual([1, 1, 1]);
  expect(buttons.map((button) => button.getAttribute('aria-haspopup'))).toStrictEqual([null, null, 'menu']);
  expect(ref.current).toBe(dots());

  fireEvent.click(icon('View'));
  fireEvent.click(icon('Download'));
  expect([calls.view.mock.calls.length, calls.download.mock.calls.length]).toStrictEqual([1, 1]);

  openWithEnter();
  await screen.findByRole('menu');
  expect(menuTexts()).toStrictEqual(['Rename', 'Delete']);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
  await waitFor(() => {
    expect(screen.queryByRole('menu')).toBeNull();
  });
  expect([calls.rename.mock.calls.length, calls.remove.mock.calls.length]).toStrictEqual([0, 1]);
});

test('tabs-and-row-actions/AC-22: with only shown actions there are no dots', () => {
  const calls = handlers();
  const shown = [{ label: 'View', icon: Eye, onSelect: calls.view }];
  const { rerender } = render(<RowActions label={DOTS} shown={shown} />);
  expect(screen.getAllByRole('button')).toStrictEqual([icon('View')]);
  expect(screen.queryByRole('button', { name: DOTS })).toBeNull();

  rerender(<RowActions label={DOTS} shown={shown} menu={[]} />);
  expect(screen.getAllByRole('button')).toStrictEqual([icon('View')]);
  rerender(<RowActions label={DOTS} shown={shown} menu={[{ label: 'Delete', onSelect: calls.remove }]} />);
  expect(screen.getAllByRole('button')).toStrictEqual([icon('View'), dots()]);
});

test('tabs-and-row-actions/AC-23: one action in the menu stays behind the dots', async () => {
  render(<RowActions label={DOTS} menu={[{ label: 'Delete', onSelect: vi.fn() }]} />);
  expect(screen.getAllByRole('button')).toStrictEqual([dots()]);

  openWithEnter();
  await screen.findByRole('menu');
  expect(menuTexts()).toStrictEqual(['Delete']);
});

test('tabs-and-row-actions/AC-24: without any action nothing is rendered', () => {
  const { container, rerender } = render(<RowActions label={DOTS} />);
  expect(container.innerHTML).toBe('');
  rerender(<RowActions label={DOTS} shown={[]} menu={[]} />);
  expect(container.innerHTML).toBe('');

  rerender(<RowActions label={DOTS} shown={[{ label: 'View', icon: Eye, onSelect: vi.fn() }]} />);
  expect(container.innerHTML).not.toBe('');
});

// What opens the menu of Radix: a press of the main button, Enter, Space and the arrow down.
const OPENERS = [
  ['a pointer press', () => fireEvent.pointerDown(dots(), { button: 0, ctrlKey: false })],
  ['Enter', () => fireEvent.keyDown(dots(), { key: 'Enter' })],
  ['Space', () => fireEvent.keyDown(dots(), { key: ' ' })],
  ['ArrowDown', () => fireEvent.keyDown(dots(), { key: 'ArrowDown' })],
] as const;

test.each(OPENERS)('tabs-and-row-actions/AC-25: busy dots stay shut on %s', async (_, open) => {
  const calls = handlers();
  const { rerender } = render(full(calls, { busy: true }));
  open();
  expect(screen.queryByRole('menu')).toBeNull();

  // The same press does open them when the row is not busy.
  rerender(full(calls));
  open();
  expect(await screen.findByRole('menu')).toBeDefined();
});

test('tabs-and-row-actions/AC-25: a busy row has aria-disabled buttons that do nothing and keep the focus', () => {
  const calls = handlers();
  render(full(calls, { busy: true }));
  const buttons = screen.getAllByRole('button');

  expect(buttons.map((button) => button.getAttribute('aria-disabled'))).toStrictEqual(['true', 'true', 'true']);
  expect(buttons.map((button) => button.hasAttribute('disabled'))).toStrictEqual([false, false, false]);
  for (const button of [icon('View'), icon('Download')]) {
    button.focus();
    fireEvent.click(button);
    // A prevented key press gives no click in a browser.
    expect(fireEvent.keyDown(button, { key: 'Enter' })).toBe(false);
    expect(fireEvent.keyDown(button, { key: ' ' })).toBe(false);
    expect(document.activeElement).toBe(button);
  }
  expect([calls.view.mock.calls.length, calls.download.mock.calls.length]).toStrictEqual([0, 0]);
});

test('tabs-and-row-actions/AC-26: when busy comes while the menu is open, a click on an item does nothing', async () => {
  const calls = handlers();
  const { rerender } = render(full(calls));
  openWithEnter();
  await screen.findByRole('menu');

  rerender(full(calls, { busy: true }));
  const item = screen.getByRole('menuitem', { name: 'Delete' });
  expect(item.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(item);
  expect(calls.remove).not.toHaveBeenCalled();

  rerender(full(calls));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
  expect(calls.remove).toHaveBeenCalledTimes(1);
});

test('tabs-and-row-actions/AC-27: busy on one shown action holds for that button only, and the dots open', async () => {
  const calls = handlers();
  render(full(calls, { viewBusy: true }));

  expect([icon('View'), icon('Download'), dots()].map((button) => button.getAttribute('aria-disabled'))).toStrictEqual([
    'true',
    null,
    null,
  ]);
  fireEvent.click(icon('View'));
  fireEvent.click(icon('Download'));
  expect([calls.view.mock.calls.length, calls.download.mock.calls.length]).toStrictEqual([0, 1]);
  openWithEnter();
  await screen.findByRole('menu');
  fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }));
  expect(calls.rename).toHaveBeenCalledTimes(1);
});
