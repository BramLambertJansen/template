import { Link, Outlet, useNavigate, useRouter, useRouterState } from '@tanstack/react-router';
import { useEffect, useRef, type ReactNode } from 'react';
import { can } from '#shared/permissions.ts';
import { copy } from '#web/copy/ui.ts';
import { navItems } from '#web/lib/nav.ts';
import { actorFromMe } from '#web/lib/session.ts';
import { Button, SidebarShell, ThemeToggle, TopbarShell, visibleNavItems, type MenuItem } from '#web/ui/index.ts';
import { useLeaveOnMissingSecondStep, useLogout, useMe } from '../session/queries.ts';
import { useBuildInfo } from './queries.ts';
import { schilKeuze, toontBuildInfo, voorbeeldNav } from './schil-voorbeeld.ts';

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
function voorbeeldActions(): ReactNode {
  return (
    <>
      {/* exact: active only on precisely this URL, so never in the shell switch itself. */}
      <Button asChild variant="ghost">
        <Link to="/design-system" search={{ vak: 'schillen' }} activeOptions={{ exact: true }}>
          {copy.schillen.gewoneNavigatie}
        </Link>
      </Button>
      <ThemeToggle />
    </>
  );
}

// Another user (second tab): run the can() guards again for the new role. Not at the first render.
function useRecheckGuards(userId: string | undefined) {
  const router = useRouter();
  const previous = useRef(userId);
  useEffect(() => {
    if (userId === undefined) return;
    if (previous.current !== undefined && previous.current !== userId) void router.invalidate();
    previous.current = userId;
  }, [userId, router]);
}

// Layout for logged-in screens (spec accountbeheer): sidebar per role, theme switch and profile menu with
// "Mijn account" (spec eigen-account) above "Uitloggen". On /design-system ?schil=topbalk or ?schil=sidebar chooses the
// shell with example navigation (spec schillen), only with design-system:read; elsewhere or without that permission
// schil does not count.
export function AppLayout() {
  const me = useMe();
  const menuItems = useMenuItems();
  useRecheckGuards(me.data?.id);
  useLeaveOnMissingSecondStep(me.error);
  // resolvedLocation: only when the new screen has rendered (also after a lazy route or loader), not at the start of
  // loading.
  const location = useRouterState({ select: (state) => state.resolvedLocation ?? state.location });
  // Version and build at the bottom of the shell (spec release-versie); without an answer and on /design-system no
  // footer.
  const metVoet = toontBuildInfo(location.pathname);
  const buildData = useBuildInfo(metVoet).data;
  const buildInfo = metVoet ? (buildData ?? undefined) : undefined;
  if (me.data === undefined) return null;

  const actor = actorFromMe(me.data);
  const keuze = schilKeuze(location.pathname, location.search, can(actor, 'design-system:read'));
  // Keyed on the user, so no form keeps what the previous one typed.
  const content = <Outlet key={me.data.id} />;
  if (keuze?.schil === 'topbalk') {
    return (
      <TopbarShell
        nav={voorbeeldNav(keuze)}
        userName={me.data.name}
        menuItems={menuItems}
        topbarActions={voorbeeldActions()}
        routeKey={location.pathname}
        buildInfo={buildInfo}
      >
        {content}
      </TopbarShell>
    );
  }
  return (
    <SidebarShell
      nav={keuze === null ? visibleNavItems(navItems, actor, can) : voorbeeldNav(keuze)}
      userName={me.data.name}
      menuItems={menuItems}
      topbarActions={keuze === null ? <ThemeToggle /> : voorbeeldActions()}
      routeKey={location.pathname}
      buildInfo={buildInfo}
    >
      {content}
    </SidebarShell>
  );
}
