import { useMe } from '#core/web/account/queries.ts';
import { copy } from '#web/copy/ui.ts';
import { AsyncView, PageHeader } from '#web/ui/index.ts';
import { EmailSection } from './email-section.tsx';
import { ExportSection } from './export-section.tsx';
import { NameSection } from './name-section.tsx';
import { PasswordSection } from './password-section.tsx';
import { BackupCodesSection } from './backup-codes-section.tsx';
import { useSessions } from './queries.ts';
import { SessionsSection } from './sessions-section.tsx';

// My account (spec eigen-account): sections in the order of the spec; each form submits only itself on Enter.
export function AccountPage() {
  const me = useMe();
  // Started alongside `me`. While the list is still coming in, the page shows one loading message instead of sections
  // with their own loader; an error then stays limited to the Sessies section (AsyncView with retry).
  const sessions = useSessions();
  return (
    <div className="flex flex-col gap-8">
      <PageHeader title={copy.account.title} />
      <AsyncView query={me}>
        {(data) =>
          sessions.isPending ? (
            <AsyncView query={sessions}>{() => null}</AsyncView>
          ) : (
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
