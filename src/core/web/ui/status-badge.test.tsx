import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { unsafeCast } from '#core/shared/unsafe-cast.ts';
import { StatusBadge, type StatusBadgeProps } from './status-badge.tsx';

afterEach(cleanup);

// semantische-tokens/AC-11: the status tones of StatusBadge on the new tokens. The tones exist only after the build
// (3b); until then the type would refuse them, hence unsafeCast.
const tone = (value: string) =>
  unsafeCast<StatusBadgeProps['tone']>(value, 'the tones success/warning exist only after the build of 3b');

test.each([
  ['success', 'Finished', ['bg-success', 'text-success-foreground']],
  ['warning', 'Expires soon', ['bg-warning', 'text-warning-foreground']],
] as const)('semantische-tokens/AC-11: StatusBadge tone=%s has %s', (value, label, classes) => {
  render(<StatusBadge tone={tone(value)}>{label}</StatusBadge>);
  const badge = screen.getByText(label);
  expect([...badge.classList]).toEqual(expect.arrayContaining([...classes]));
  for (const neutral of ['bg-muted', 'text-muted-foreground']) expect(badge.classList.contains(neutral)).toBe(false);
});
