import type { ReactNode } from 'react';
import { Card, CardContent, CardDescription, CardHeader } from './card.tsx';
import { PageTitle } from './page-title.tsx';
import { useInsideFrame, useMarkScreenShown } from './shell-frame.tsx';

interface CenteredCardProps {
  readonly title: string;
  readonly description?: string;
  readonly children: ReactNode;
  readonly preview?: boolean;
}

// For screens without the app layout: sign-in, verification code, invitation (spec accountbeheer). Marks that a screen
// has been shown, so the shell moves the focus to the h1 after sign-in (spec schillen); not as a preview or inside a
// shell. Inside a shell (e.g. /email-bevestigen) a div without a full-screen background: the frame renders the only
// main.
/** @purpose Screen without menu: a narrow box in the middle of the window. Also: login, sign in, auth page, invitation. */
export function CenteredCard({ title, description, children, preview = false }: CenteredCardProps) {
  useMarkScreenShown(!preview);
  const inside = useInsideFrame();
  const Container = preview || inside ? 'div' : 'main';
  return (
    <Container
      className={
        inside
          ? 'flex items-center justify-center'
          : preview
            ? 'flex items-center justify-center bg-background p-4'
            : 'flex min-h-dvh items-center justify-center bg-background p-4'
      }
    >
      <Card className="w-full max-w-sm">
        <CardHeader>
          {/* The only h1 of the screen. */}
          <PageTitle title={title} preview={preview} className="text-2xl font-semibold tracking-title" />
          {description === undefined ? null : <CardDescription>{description}</CardDescription>}
        </CardHeader>
        <CardContent>{children}</CardContent>
      </Card>
    </Container>
  );
}
