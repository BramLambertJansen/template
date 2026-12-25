import { Link } from '@tanstack/react-router';
import { useMe } from '#core/web/account/queries.ts';
import { can } from '#shared/permissions.ts';
import { copy } from '#web/copy/ui.ts';
import { actorFromMe } from '#web/lib/session.ts';
import { Button, PageHeader } from '#web/ui/index.ts';

// Dashboard of an admin (spec accounts/AC-3): title and the link to the accounts; the link to the catalogue only for
// whoever has design-system:read (spec design-system/AC-8).
export function DashboardPage() {
  const me = useMe();
  const showDesignSystem = me.data !== undefined && can(actorFromMe(me.data), 'design-system:read');
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={copy.dashboard.title} />
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline">
          <Link to="/admin/accounts">{copy.dashboard.accounts}</Link>
        </Button>
        {showDesignSystem ? (
          <Button asChild variant="outline">
            <Link to="/design-system">{copy.dashboard.designSystem}</Link>
          </Button>
        ) : null}
      </div>
    </div>
  );
}
