import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useAccount } from '../provider.tsx';
import { meQuery } from '../queries.ts';

// After a successful step: reload the actor and go on to the return path or the start of the role. An admin without
// TOTP gets MFA_REQUIRED from /me here; the login screen catches that with the step "instellen".
export function useFinishLogin(redirect: string | undefined): () => Promise<void> {
  const { safeRedirect, homeFor, actorFromMe } = useAccount();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return async () => {
    queryClient.clear();
    const me = await queryClient.query(meQuery);
    // href instead of to: core does not know the app's typed routes.
    await navigate({ href: safeRedirect(redirect) ?? homeFor(actorFromMe(me)) });
  };
}
