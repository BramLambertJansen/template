import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { actorFromMe, homeFor, meQuery, safeRedirect } from '#web/lib/session.ts';

// After a successful step: reload the actor and go on to the return path or the start of the role. An admin without
// TOTP gets MFA_REQUIRED from /me here; the login screen catches that with the step "instellen".
export function useFinishLogin(redirect: string | undefined) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return async () => {
    queryClient.clear();
    const me = await queryClient.query(meQuery);
    const target = safeRedirect(redirect);
    await (target === null ? navigate({ to: homeFor(actorFromMe(me)) }) : navigate({ href: target }));
  };
}
