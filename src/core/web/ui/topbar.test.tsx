import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { Topbar } from './topbar.tsx';

afterEach(cleanup);

// Spec accountbeheer (topbar): de toegankelijke naam van de profielknop bevat de zichtbare initialen (WCAG 2.5.3, label in
// naam; axe-regel label-content-name-mismatch), zodat spraakbesturing de knop vindt met wat er staat.
test.each([
  ['Ada Admin', 'AA'],
  ['Grace', 'G'],
])('profielknop van %s heet "Profielmenu %s" en toont die initialen', (name, letters) => {
  render(<Topbar userName={name} menuItems={[]} />);

  const button = screen.getByRole('button', { name: `Profielmenu ${letters}` });
  expect(button.textContent).toBe(letters);
});
