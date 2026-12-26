import { redirect } from '@tanstack/react-router';
import { meQuery } from '../queries.ts';
import type { AccountWeb, LoginBeforeLoad } from '../types.ts';

// The beforeLoad of the login screen (spec accountbeheer): already signed in → on to the start of the role. It is no
// guard: the screen is public.
export function skipSignIn(session: Pick<AccountWeb, 'homeFor' | 'actorFromMe'>): LoginBeforeLoad {
  return async ({ context, search }) => {
    // Always the sign-in form after an ended session: the server session can still live (spec idle-sign-out).
    if (search.sessie === 'verlopen') return;
    const me = await context.queryClient.query(meQuery).catch(() => null);
    if (me !== null) redirect({ href: session.homeFor(session.actorFromMe(me)), throw: true });
  };
}
