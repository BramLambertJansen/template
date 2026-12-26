import { createFileRoute, redirect } from '@tanstack/react-router';
import { z } from 'zod';
import { LoginPage } from '#web/features/login/login-page.tsx';
import { actorFromMe, homeFor, meQuery } from '#web/lib/session.ts';

// Public (framework §3): the login screen. Already logged in → on to the start of the role (spec accountbeheer).
const search = z.object({
  redirect: z.string().optional().catch(undefined),
  ingesteld: z.boolean().optional().catch(undefined),
  // After a new password through a reset link (spec accountbeheer-uitbreiding).
  gewijzigd: z.boolean().optional().catch(undefined),
  sessie: z.literal('verlopen').optional().catch(undefined),
});

export const Route = createFileRoute('/login')({
  validateSearch: search,
  beforeLoad: async ({ context, search }) => {
    // Always the sign-in form after an ended session: the server session can still live (spec idle-sign-out).
    if (search.sessie === 'verlopen') return;
    const me = await context.queryClient.query(meQuery).catch(() => null);
    if (me !== null) redirect({ href: homeFor(actorFromMe(me)), throw: true });
  },
  component: LoginRoute,
});

function LoginRoute() {
  const { redirect: target, ingesteld, gewijzigd, sessie } = Route.useSearch();
  const notice =
    ingesteld === true ? 'ingesteld' : gewijzigd === true ? 'gewijzigd' : sessie === 'verlopen' ? 'verlopen' : null;
  return <LoginPage notice={notice} redirect={target} />;
}
