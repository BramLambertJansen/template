import type { ReactNode } from 'react';
import { useAccount } from '../provider.tsx';
import { useMe } from '../queries.ts';
import { AsyncView } from '../../ui/async-view.tsx';
import { PageHeader } from '../../ui/page-header.tsx';
import { EmailSection } from './email-section.tsx';
import { ExportSection } from './export-section.tsx';
import { NameSection } from './name-section.tsx';
import { PasswordSection } from './password-section.tsx';
import { BackupCodesSection } from './backup-codes-section.tsx';
import { useSessions } from './queries.ts';
import { SessionsSection } from './sessions-section.tsx';

// My account (spec eigen-account): sections in the order of the spec; each form submits only itself on Enter.
export function AccountPage(): ReactNode {
  const { texts } = useAccount();
  const me = useMe();
  // Started alongside `me`. While the list is still coming in, the page shows one loading message instead of sections
  // with their own loader; an error then stays limited to the Sessies section (AsyncView with retry). One AsyncView for
  // both loads, so its status stays the same element: heard once, and the delay starts once.
  const sessions = useSessions();
  const data = me.data;
  return (
    <div className="flex flex-col gap-8">
      <PageHeader title={texts.account.title} />
      <AsyncView<unknown> query={data !== undefined && sessions.isPending ? sessions : me}>
        {() =>
          data === undefined ? null : (
            <div className="flex flex-col gap-8">
              <NameSection name={data.name} />
              <PasswordSection />
              {/* Herstelcodes section only with TOTP, regardless of role (spec accountbeheer-uitbreiding, AC-27). */}
              {data.twoFactor ? <BackupCodesSection /> : null}
              <SessionsSection sessions={sessions} />
              <EmailSection email={data.email} />
              <ExportSection />
            </div>
          )
        }
      </AsyncView>
    </div>
  );
}
