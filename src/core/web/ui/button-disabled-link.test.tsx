import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { Button } from './button.tsx';

afterEach(cleanup);

function activate(link: HTMLElement, activation: string) {
  if (activation === 'click') return fireEvent.click(link);
  if (activation === 'auxclick') {
    return fireEvent(link, new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }));
  }
  return fireEvent.keyDown(link, { key: activation });
}

describe('Button disabled asChild', () => {
  test.each(['click', 'auxclick', 'Enter', ' '])(
    'disabled refuses %s before parent and child handlers',
    (activation) => {
      const parentCapture = vi.fn();
      const parentAction = vi.fn();
      const childCapture = vi.fn();
      const childAction = vi.fn();
      render(
        <Button
          asChild
          disabled
          onClick={parentAction}
          onClickCapture={parentCapture}
          onKeyDown={parentAction}
          onKeyDownCapture={parentCapture}
          onAuxClick={parentAction}
          onAuxClickCapture={parentCapture}
        >
          <a
            href="#accounts"
            onClick={childAction}
            onClickCapture={childCapture}
            onKeyDown={childAction}
            onKeyDownCapture={childCapture}
            onAuxClick={childAction}
            onAuxClickCapture={childCapture}
          >
            Accounts
          </a>
        </Button>,
      );
      const link = screen.getByRole('link', { name: 'Accounts' });
      const allowed = activate(link, activation);

      expect.soft(allowed).toBe(false);
      expect.soft(parentCapture).not.toHaveBeenCalled();
      expect.soft(parentAction).not.toHaveBeenCalled();
      expect.soft(childCapture).not.toHaveBeenCalled();
      expect.soft(childAction).not.toHaveBeenCalled();
    },
  );

  test('disabled is accessibly recognizable, also when the child passes aria-disabled=false', () => {
    render(
      <Button asChild disabled>
        <a href="#accounts" aria-disabled={false} aria-label="Manage accounts">
          Accounts
        </a>
      </Button>,
    );
    const link = screen.getByRole('link', { name: 'Manage accounts' });

    expect(link.getAttribute('aria-disabled')).toBe('true');
    expect(link.getAttribute('href')).toBe('#accounts');
    expect(link.textContent).toBe('Accounts');
  });

  test.each(['disabled', 'busy'])('%s keeps the name on Button for an icon link', (state) => {
    render(
      <Button asChild disabled={state === 'disabled'} busy={state === 'busy'} aria-label="Manage accounts">
        <a href="#accounts">
          <span aria-hidden>icoon</span>
        </a>
      </Button>,
    );

    const link = screen.getByRole('link', { name: 'Manage accounts' });
    expect(link.getAttribute('href')).toBe('#accounts');
    expect(link.getAttribute('aria-disabled')).toBe('true');
    expect(fireEvent.click(link)).toBe(false);
  });

  test.each(['disabled', 'busy'])('%s keeps the normal precedence of the child name over the Button name', (state) => {
    render(
      <Button asChild disabled={state === 'disabled'} busy={state === 'busy'} aria-label="Manage accounts">
        <a href="#accounts" aria-label="Open account">
          <span aria-hidden>icoon</span>
        </a>
      </Button>,
    );

    const link = screen.getByRole('link', { name: 'Open account' });
    expect(link.getAttribute('href')).toBe('#accounts');
    expect(link.getAttribute('aria-disabled')).toBe('true');
    expect(fireEvent.click(link)).toBe(false);
  });

  test('an explicit busyLabel goes before the name on Button and child', () => {
    render(
      <Button asChild disabled busy busyLabel="Busy…" aria-label="Manage accounts">
        <a href="#accounts" aria-label="Open account">
          <span aria-hidden>icoon</span>
        </a>
      </Button>,
    );

    const link = screen.getByRole('link', { name: 'Busy…' });
    expect(link.textContent).toBe('Busy…');
    expect(link.getAttribute('href')).toBe('#accounts');
    expect(link.getAttribute('aria-busy')).toBe('true');
    expect(fireEvent.click(link)).toBe(false);
  });

  test('disabled keeps an aria-busy state supplied on Button', () => {
    render(
      <Button asChild disabled aria-busy>
        <a href="#accounts">Accounts</a>
      </Button>,
    );

    const link = screen.getByRole('link', { name: 'Accounts' });
    expect(link.getAttribute('aria-busy')).toBe('true');
    expect(link.getAttribute('aria-disabled')).toBe('true');
    expect(link.textContent).toBe('Accounts');
  });

  test('disabled keeps the normal precedence of aria-busy on the child', () => {
    render(
      <Button asChild disabled aria-busy>
        <a href="#accounts" aria-busy={false}>
          Accounts
        </a>
      </Button>,
    );

    const link = screen.getByRole('link', { name: 'Accounts' });
    expect(link.getAttribute('aria-busy')).toBe('false');
    expect(link.getAttribute('aria-disabled')).toBe('true');
    expect(link.textContent).toBe('Accounts');
  });

  test('after disabled, parent and child handlers work again, keeping link and label', () => {
    const parentCapture = vi.fn();
    const parentAction = vi.fn();
    const childCapture = vi.fn();
    const childAction = vi.fn();
    const content = (
      <a
        href="#accounts"
        aria-label="Manage accounts"
        onClick={childAction}
        onClickCapture={childCapture}
        onKeyDown={childAction}
        onKeyDownCapture={childCapture}
        onAuxClick={childAction}
        onAuxClickCapture={childCapture}
      >
        Accounts
      </a>
    );
    const view = render(
      <Button asChild disabled>
        {content}
      </Button>,
    );
    const link = screen.getByRole('link', { name: 'Manage accounts' });
    view.rerender(
      <Button
        asChild
        disabled={false}
        onClick={parentAction}
        onClickCapture={parentCapture}
        onKeyDown={parentAction}
        onKeyDownCapture={parentCapture}
        onAuxClick={parentAction}
        onAuxClickCapture={parentCapture}
      >
        {content}
      </Button>,
    );

    expect(screen.getByRole('link', { name: 'Manage accounts' })).toBe(link);
    expect(link.getAttribute('href')).toBe('#accounts');
    expect(link.textContent).toBe('Accounts');
    expect(link.getAttribute('type')).toBeNull();
    expect(link.getAttribute('aria-disabled')).not.toBe('true');
    expect(fireEvent.click(link)).toBe(true);
    expect(fireEvent.keyDown(link, { key: 'Enter' })).toBe(true);
    expect(fireEvent.keyDown(link, { key: ' ' })).toBe(true);
    expect(activate(link, 'auxclick')).toBe(true);
    expect(parentCapture).toHaveBeenCalledTimes(4);
    expect(parentAction).toHaveBeenCalledTimes(4);
    expect(childCapture).toHaveBeenCalledTimes(4);
    expect(childAction).toHaveBeenCalledTimes(4);
  });

  test('busy asChild refuses the middle mouse button before parent and child handlers', () => {
    const parentCapture = vi.fn();
    const parentAction = vi.fn();
    const childCapture = vi.fn();
    const childAction = vi.fn();
    render(
      <Button asChild busy onAuxClick={parentAction} onAuxClickCapture={parentCapture}>
        <a href="#accounts" onAuxClick={childAction} onAuxClickCapture={childCapture}>
          Accounts
        </a>
      </Button>,
    );
    const link = screen.getByRole('link', { name: 'Accounts' });

    expect.soft(activate(link, 'auxclick')).toBe(false);
    expect.soft(parentCapture).not.toHaveBeenCalled();
    expect.soft(parentAction).not.toHaveBeenCalled();
    expect.soft(childCapture).not.toHaveBeenCalled();
    expect.soft(childAction).not.toHaveBeenCalled();
  });

  test('busy keeps blocking after disabled is lifted and then restores the original name', () => {
    const action = vi.fn();
    const content = (
      <a href="#accounts" onClick={action} aria-label="Manage accounts">
        Accounts
      </a>
    );
    const view = render(
      <Button asChild disabled busy busyLabel="Busy…">
        {content}
      </Button>,
    );
    const link = screen.getByRole('link', { name: 'Busy…' });
    view.rerender(
      <Button asChild disabled={false} busy busyLabel="Busy…">
        {content}
      </Button>,
    );

    expect(screen.getByRole('link', { name: 'Busy…' })).toBe(link);
    expect(link.getAttribute('aria-disabled')).toBe('true');
    expect(link.getAttribute('aria-busy')).toBe('true');
    expect(fireEvent.click(link)).toBe(false);
    expect(fireEvent.keyDown(link, { key: 'Enter' })).toBe(false);
    expect(fireEvent.keyDown(link, { key: ' ' })).toBe(false);
    expect(action).not.toHaveBeenCalled();
    view.rerender(<Button asChild>{content}</Button>);
    expect(screen.getByRole('link', { name: 'Manage accounts' })).toBe(link);
    expect(link.textContent).toBe('Accounts');
    expect(link.getAttribute('href')).toBe('#accounts');
    expect(link.getAttribute('aria-disabled')).not.toBe('true');
    expect(link.getAttribute('aria-busy')).not.toBe('true');
    expect(fireEvent.click(link)).toBe(true);
    expect(action).toHaveBeenCalledTimes(1);
  });
});
