import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { account } from '#web/lib/account.ts';
import { actorFromMe, homeFor, meQuery } from '#web/lib/session.ts';

// After a successful step: reload the actor and go on to the return path or the start of the role. An admin without
// TOTP gets MFA_REQUIRED from /me here; the login screen catches that with the step "instellen".
export function useFinishLogin(redirect: string | undefined) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return async () => {
    queryClient.clear();
    const me = await queryClient.query(meQuery);
    await navigate({ href: account.safeRedirect(redirect) ?? homeFor(actorFromMe(me)) });
  };
}
