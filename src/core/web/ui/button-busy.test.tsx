import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { Button } from './button.tsx';

afterEach(cleanup);

// ui-kit-basics/AC-8
test('AC-8: busy keeps focus, blocks click/Enter/Space and recovers after an error', () => {
  const action = vi.fn();
  const key = vi.fn();
  const view = render(
    <Button onClick={action} onKeyDown={key}>
      Versturen
    </Button>,
  );
  const button = screen.getByRole('button', { name: 'Send' });
  button.focus();
  fireEvent.click(button);
  expect(action).toHaveBeenCalledTimes(1);
  view.rerender(
    <Button busy busyLabel="Busy…" onClick={action} onKeyDown={key}>
      Versturen
    </Button>,
  );
  expect(screen.getByRole('button', { name: 'Busy…' })).toBe(button);
  expect(document.activeElement).toBe(button);
  expect(button.hasAttribute('disabled')).toBe(false);
  expect(button.getAttribute('aria-disabled')).toBe('true');
  expect(button.getAttribute('aria-busy')).toBe('true');
  expect(fireEvent.click(button)).toBe(false);
  expect(fireEvent.click(button)).toBe(false);
  expect(fireEvent.keyDown(button, { key: 'Enter' })).toBe(false);
  expect(fireEvent.keyDown(button, { key: ' ' })).toBe(false);
  expect(action).toHaveBeenCalledTimes(1);
  expect(key).not.toHaveBeenCalled();
  view.rerender(<Button onClick={action}>Versturen</Button>);
  expect(document.activeElement).toBe(button);
  fireEvent.click(button);
  expect(action).toHaveBeenCalledTimes(2);
});

// ui-kit-basics/AC-8
test('AC-8: busy asChild keeps the link element and refuses the child action and navigation', () => {
  const childAction = vi.fn();
  const parentAction = vi.fn();
  const view = render(
    <Button asChild onClick={parentAction}>
      <a href="/accounts" onClick={childAction}>
        Accounts
      </a>
    </Button>,
  );
  const link = screen.getByRole('link', { name: 'Accounts' });
  link.focus();
  view.rerender(
    <Button asChild busy busyLabel="Busy…" onClick={parentAction}>
      <a href="/accounts" onClick={childAction}>
        Accounts
      </a>
    </Button>,
  );
  expect(screen.getByRole('link', { name: 'Busy…' })).toBe(link);
  expect(link.textContent).toBe('Busy…');
  expect(document.activeElement).toBe(link);
  expect(fireEvent.click(link)).toBe(false);
  expect(childAction).not.toHaveBeenCalled();
  expect(parentAction).not.toHaveBeenCalled();
  expect(link.getAttribute('type')).toBeNull();
});

test('a busy icon button gets the supplied name, native disabled stays', () => {
  render(
    <Button size="icon" busy busyLabel="Busy…" aria-label="Notifications" disabled>
      <span aria-hidden>!</span>
    </Button>,
  );
  expect(screen.getByRole('button', { name: 'Busy…' }).hasAttribute('disabled')).toBe(true);
});

test('busy submit prevents native submit, after recovery it works again', () => {
  const submit = vi.fn((event: React.SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
  });
  const view = render(
    <form onSubmit={submit}>
      <Button type="submit" busy busyLabel="Busy…">
        Versturen
      </Button>
    </form>,
  );
  fireEvent.click(screen.getByRole('button'));
  expect(submit).not.toHaveBeenCalled();
  view.rerender(
    <form onSubmit={submit}>
      <Button type="submit">Versturen</Button>
    </form>,
  );
  fireEvent.click(screen.getByRole('button'));
  expect(submit).toHaveBeenCalledTimes(1);
});

test('busy asChild also blocks capture handlers and protects the busy name over child props', () => {
  const capture = vi.fn();
  render(
    <Button asChild busy busyLabel="Busy…">
      <a
        href="/accounts"
        onClickCapture={capture}
        onKeyDownCapture={capture}
        aria-label="Accounts"
        aria-disabled={false}
        aria-busy={false}
      >
        Accounts
      </a>
    </Button>,
  );
  const link = screen.getByRole('link', { name: 'Busy…' });
  expect(fireEvent.click(link)).toBe(false);
  expect(fireEvent.keyDown(link, { key: 'Enter' })).toBe(false);
  expect(capture).not.toHaveBeenCalled();
  expect(link.getAttribute('aria-disabled')).toBe('true');
  expect(link.getAttribute('aria-busy')).toBe('true');
});
