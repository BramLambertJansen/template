import { accountTexts } from '../copy/account.ts';
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, test } from 'vitest';
import { CenteredCard } from './centered-card.tsx';
import { ErrorTextsProvider } from './error-texts.tsx';
import { NotFound } from './route-error.tsx';
import { ShellFrame } from './shell-frame.tsx';

// Spec web-kit-correctheid: inside a ShellFrame the frame renders the only main; RouteError, NotFound and CenteredCard
// render a div there. Without a frame (login, invitation) it stays a main.
afterEach(cleanup);

function inFrame(children: ReactNode) {
  render(
    <ErrorTextsProvider texts={{}}>
      <ShellFrame header={null} nav={null}>
        {children}
      </ShellFrame>
    </ErrorTextsProvider>,
  );
}

describe('one main inside a shell', () => {
  test('web-kit-correctheid/AC-2: NotFound and CenteredCard inside a frame: exactly one main, without a full-screen background', () => {
    inFrame(
      <>
        <NotFound />
        <CenteredCard title={accountTexts.account.confirmEmail.title}>content</CenteredCard>
      </>,
    );

    expect(screen.getAllByRole('main')).toHaveLength(1);
    const card = screen.getByText('content').closest('main > div');
    expect(card?.className).not.toContain('min-h-dvh');
    expect(card?.className).not.toContain('bg-background');
  });

  test('web-kit-correctheid/AC-2: without a frame NotFound and CenteredCard keep their own main', () => {
    render(<NotFound />);
    expect(screen.getAllByRole('main')).toHaveLength(1);
    cleanup();
    render(<CenteredCard title="Sign in here">content</CenteredCard>);
    expect(screen.getAllByRole('main')).toHaveLength(1);
  });
});
