import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Button } from './button.tsx';
import { EditableSection } from './editable-section.tsx';
import { Input } from './input.tsx';

function ControlledSection({ editing }: { readonly editing: boolean }) {
  return (
    <>
      <EditableSection
        title="Gegevens"
        editing={editing}
        editLabel="Edit"
        onEdit={vi.fn()}
        summary={<p>Samenvatting</p>}
      >
        <Input aria-label="Editorveld" />
        <Button>Opslaan</Button>
        <Button>Annuleren</Button>
      </EditableSection>
      <Input aria-label="Other field" />
      <Button>Andere actie</Button>
    </>
  );
}

function openSection() {
  const view = render(<ControlledSection editing={false} />);
  view.rerender(<ControlledSection editing />);
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Gegevens' }));
  return view;
}

function flushFocusTimer() {
  act(() => {
    vi.runOnlyPendingTimers();
  });
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

test.each(['heading', 'Save', 'Cancel', 'lost editor focus'])(
  'closing normally restores the Edit focus from %s',
  (origin) => {
    const view = openSection();
    if (origin === 'Save' || origin === 'Cancel') {
      screen.getByRole('button', { name: origin }).focus();
    }
    if (origin === 'lost editor focus') {
      const editor = screen.getByRole('textbox', { name: 'Editorveld' });
      editor.focus();
      editor.blur();
      expect(document.activeElement).toBe(document.body);
    }
    view.rerender(<ControlledSection editing={false} />);
    flushFocusTimer();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit' }));
  },
);

const otherControls = [
  { role: 'textbox', name: 'Other field' },
  { role: 'button', name: 'Other action' },
];

test.each(otherControls)('a late controlled close transition keeps focus on $name', ({ role, name }) => {
  const view = openSection();
  const chosenControl = screen.getByRole(role, { name });
  chosenControl.focus();
  expect(document.activeElement).toBe(chosenControl);
  view.rerender(<ControlledSection editing={false} />);
  flushFocusTimer();
  expect(document.activeElement).toBe(chosenControl);
});

test.each(otherControls)('focus moved to $name before the close timer is kept', ({ role, name }) => {
  const view = openSection();
  view.rerender(<ControlledSection editing={false} />);
  const chosenControl = screen.getByRole(role, { name });
  chosenControl.focus();
  expect(document.activeElement).toBe(chosenControl);
  flushFocusTimer();
  expect(document.activeElement).toBe(chosenControl);
});

test('reopening cleans up a close timer that is still waiting and keeps the heading focus', () => {
  const view = openSection();
  const baseline = vi.getTimerCount();
  view.rerender(<ControlledSection editing={false} />);
  expect(vi.getTimerCount()).toBe(baseline + 1);
  view.rerender(<ControlledSection editing />);
  expect(vi.getTimerCount()).toBe(baseline);
  flushFocusTimer();
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Gegevens' }));
});

test('unmount cleans up a close timer that is still waiting', () => {
  const view = openSection();
  const baseline = vi.getTimerCount();
  view.rerender(<ControlledSection editing={false} />);
  expect(vi.getTimerCount()).toBe(baseline + 1);
  view.unmount();
  expect(vi.getTimerCount()).toBe(baseline);
  flushFocusTimer();
  expect(document.activeElement).toBe(document.body);
});
