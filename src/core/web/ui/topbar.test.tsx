import { uiTexts } from '../copy/ui.ts';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { Topbar } from './topbar.tsx';

afterEach(cleanup);

// Spec accountbeheer (topbar): the accessible name of the profile button contains the visible initials (WCAG 2.5.3,
// label in name; axe rule label-content-name-mismatch), so voice control finds the button by what it shows.
test.each([
  ['Ada Admin', 'AA'],
  ['Grace', 'G'],
])('the profile button of %s is called "Profile menu %s" and shows those initials', (name, letters) => {
  render(<Topbar userName={name} menuItems={[]} />);

  const button = screen.getByRole('button', { name: uiTexts.profileMenuLabel(letters) });
  expect(button.textContent).toBe(letters);
});
