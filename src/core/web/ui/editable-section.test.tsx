import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { EditableSection } from './editable-section.tsx';
import { Button } from './button.tsx';

afterEach(cleanup);
function Example() {
  const [editing, setEditing] = useState(false);
  return (
    <EditableSection
      title="Gegevens"
      editing={editing}
      editLabel="Edit"
      onEdit={() => {
        setEditing(true);
      }}
      summary={<p>Samenvatting</p>}
    >
      <Button
        onClick={() => {
          setEditing(false);
        }}
      >
        Annuleren
      </Button>
    </EditableSection>
  );
}
test('switches between viewing and editing with focus on the heading and then the edit button', async () => {
  render(<Example />);
  expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  expect(screen.queryByText('Summary')).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Gegevens' }));
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.getByText('Summary')).toBeDefined();
  await waitFor(() => {
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit' }));
  });
});
test('controlled: without a parent change the summary stays', () => {
  const onEdit = vi.fn();
  render(
    <EditableSection title="Gegevens" editing={false} editLabel="Edit" onEdit={onEdit} summary="Summary">
      Editor
    </EditableSection>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  expect(onEdit).toHaveBeenCalledOnce();
  expect(screen.queryByText('Editor')).toBeNull();
});
