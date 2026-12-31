import { cleanup, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, expect, test } from 'vitest';
import { unsafeCast } from '#core/shared/unsafe-cast.ts';
import { Notice } from './notice.tsx';

afterEach(cleanup);

// semantische-tokens/AC-12 (OV-7): success and warning are a status (role="status"), only error interrupts
// (role="alert"). The tones success/warning exist only after the build (3b); until then the type would refuse them.
const tone = (value: string) =>
  unsafeCast<NonNullable<ComponentProps<typeof Notice>['tone']>>(
    value,
    'the tones success/warning exist only after the build of 3b',
  );

test.each([
  ['success', 'Changes saved.', ['border-success', 'soft-success']],
  ['warning', 'Your session expires in 5 minutes.', ['border-warning', 'soft-warning']],
] as const)('semantische-tokens/AC-12: Notice tone=%s renders role="status" with %s', (value, text, classes) => {
  render(<Notice tone={tone(value)}>{text}</Notice>);
  const notice = screen.getByRole('status');
  expect(notice.textContent).toBe(text);
  expect([...notice.classList]).toEqual(expect.arrayContaining([...classes]));
  expect(notice.classList.contains('bg-secondary')).toBe(false);
});

test('semantische-tokens/AC-12: error stays role="alert" and without tone the classes stay the same as info', () => {
  render(<Notice tone="error">Something went wrong.</Notice>);
  expect(screen.getByRole('alert').textContent).toBe('Something went wrong.');
  cleanup();

  render(<Notice>Invitation sent.</Notice>);
  expect([...screen.getByRole('status').classList].sort()).toStrictEqual(
    [
      'rounded-notice',
      'border-notice',
      'p-4',
      'text-sm',
      'border-border',
      'bg-secondary',
      'text-secondary-foreground',
    ].sort(),
  );
});
