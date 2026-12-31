import { Link, Outlet, useNavigate, useRouter, useRouterState } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { useLogout, useMe } from '#core/web/account/queries.ts';
import { ApiError } from '#core/web/lib/api-client.ts';
import { APP_NAME } from '#shared/app.ts';
import { can } from '#shared/permissions.ts';
import { copy } from '#web/copy/ui.ts';
import { itemsBeforeMore, menuPlace, navItems } from '#web/lib/nav.ts';
import { actorFromMe, expireSession, meQuery } from '#web/lib/session.ts';
import {
  Button,
  SidebarShell,
  ThemeToggle,
  TopbarShell,
  useToast,
  visibleNavItems,
  type MenuItem,
} from '#web/ui/index.ts';
import { useBuildInfo } from './queries.ts';
import { shellChoice, showsBuildInfo, exampleNav } from './shell-example.ts';

function useMenuItems(): MenuItem[] {
  const logout = useLogout();
  const navigate = useNavigate();
  return [
    {
      label: copy.menu.account,
      onSelect: () => {
        void navigate({ to: '/account' });
      },
    },
    {
      label: copy.menu.logout,
      onSelect: () => {
        logout.mutate();
      },
    },
  ];
}

// In the shell switch on /design-system: back to the ordinary navigation (no navigation item, spec schillen).
function exampleActions(): ReactNode {
  return (
    <>
      {/* exact: active only on precisely this URL, so never in the shell switch itself. */}
      <Button asChild variant="ghost">
        <Link to="/design-system" search={{ vak: 'schillen' }} activeOptions={{ exact: true }}>
          {copy.shells.normalNavigation}
        </Link>
      </Button>
      <ThemeToggle />
    </>
  );
}

// Another user (second tab): run the can() guards again for the new role and drop the messages of the previous one.
// Not at the first render. A layout effect, so a message from a mount effect of the new screen stays.
function useRecheckGuards(userId: string | undefined) {
  const router = useRouter();
  const { clear } = useToast();
  const previous = useRef(userId);
  useLayoutEffect(() => {
    if (userId === undefined) return;
    if (previous.current !== undefined && previous.current !== userId) {
      clear();
      void router.invalidate();
    }
    previous.current = userId;
  }, [userId, router, clear]);
}

// /me says that whoever is signed in now has not finished two-step verification.
const isUnfinished = (error: unknown): boolean => error instanceof ApiError && error.code === 'MFA_REQUIRED';

// Leaving the signed-in screens (sign-out, expired session) also drops the messages. The guard may leave for sign-in
// before this layout has rendered the MFA_REQUIRED of /me, so the session is cleared here too. Checked a tick later:
// StrictMode removes and runs effects again at mount, which is not leaving.
function useCleanUpOnLeave() {
  const queryClient = useQueryClient();
  const { clear } = useToast();
  const shown = useRef(false);
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
      queueMicrotask(() => {
        if (shown.current) return;
        clear();
        if (isUnfinished(queryClient.getQueryState(meQuery.queryKey)?.error)) expireSession(queryClient);
      });
    };
  }, [queryClient, clear]);
}

// MFA_REQUIRED from /me while the previous answer is still here. Clear the session and leave; the address keeps no path
// of the previous user.
function useLeaveWhenUnfinished(unfinished: boolean) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  useEffect(() => {
    if (!unfinished) return;
    expireSession(queryClient);
    void navigate({ to: '/login', search: { sessie: 'verlopen' }, replace: true });
  }, [unfinished, queryClient, navigate]);
}

// Layout for logged-in screens (spec accountbeheer): the main menu per role, on the side or on top (menuPlace in
// src/web/lib/nav.ts, spec schillen part C), theme switch and profile menu with
// "Mijn account" (spec eigen-account) above "Uitloggen". On /design-system ?schil=topbalk or ?schil=sidebar chooses the
// shell with example navigation (spec schillen), only with design-system:read; elsewhere or without that permission
// schil does not count.
export function AppLayout() {
  const me = useMe();
  const menuItems = useMenuItems();
  useRecheckGuards(me.data?.id);
  useCleanUpOnLeave();
  const unfinished = me.data !== undefined && isUnfinished(me.error);
  useLeaveWhenUnfinished(unfinished);
  // resolvedLocation: only when the new screen has rendered (also after a lazy route or loader), not at the start of
  // loading.
  const location = useRouterState({ select: (state) => state.resolvedLocation ?? state.location });
  // Version and build at the bottom of the shell (spec release-versie); without an answer and on /design-system no
  // footer.
  const withFooter = showsBuildInfo(location.pathname);
  const buildData = useBuildInfo(withFooter).data;
  const buildInfo = withFooter ? (buildData ?? undefined) : undefined;
  if (me.data === undefined || unfinished) return null;

  const actor = actorFromMe(me.data);
  const choice = shellChoice(location.pathname, location.search, can(actor, 'design-system:read'));
  // Keyed on the user, so no form keeps what the previous one typed.
  const content = <Outlet key={me.data.id} />;
  // The same props for both menus, so no screen knows which one the app has.
  const shellProps = {
    nav: choice === null ? visibleNavItems(navItems, actor, can) : exampleNav(choice),
    appName: APP_NAME,
    userName: me.data.name,
    menuItems,
    topbarActions: choice === null ? <ThemeToggle /> : exampleActions(),
    routeKey: location.pathname,
    buildInfo,
  };
  const onTop = choice === null ? menuPlace === 'top' : choice.schil === 'topbalk';
  return onTop ? (
    // The number is the app's own; an example shell keeps the default.
    <TopbarShell {...shellProps} {...(choice === null ? { inlineItems: itemsBeforeMore } : {})}>
      {content}
    </TopbarShell>
  ) : (
    <SidebarShell {...shellProps}>{content}</SidebarShell>
  );
}
