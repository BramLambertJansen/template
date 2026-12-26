import { createFileRoute } from '@tanstack/react-router';
import { IdleSignOut } from '#core/web/account/idle-sign-out.tsx';
import { IDLE_SIGN_OUT_SECONDS } from '#shared/limits.ts';
import { AppLayout } from '#web/features/layout/app-layout.tsx';
import { guard } from '#web/lib/session.ts';

// All logged-in screens: guard on app.use (every role), then the shell (AppLayout). Every child route also has its own
// guard. IdleSignOut wraps the shell, so everything of the signed-in screens is inside it (spec idle-sign-out).
export const Route = createFileRoute('/_app')({ beforeLoad: guard('app.use'), component: SignedInScreens });

function SignedInScreens() {
  return (
    <IdleSignOut idleSeconds={IDLE_SIGN_OUT_SECONDS}>
      <AppLayout />
    </IdleSignOut>
  );
}
