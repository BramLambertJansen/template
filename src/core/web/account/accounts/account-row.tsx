import type { AccountItem } from '../../../shared/account/contracts.ts';
import { accountTexts } from '../../copy/account.ts';
import { TableCell, TableRow } from '../../ui/table.tsx';
import { useFormat } from '../../ui/ui-language.tsx';
import type { AccountTexts } from '../types.ts';
import { useAccount } from '../provider.tsx';
import { AccountActions, type AccountMessage } from './row-actions.tsx';

type Account = AccountItem;

export function statusTextIn(texts: AccountTexts['accounts']): (account: Account) => string {
  return (account) => {
    const labels = [
      ...(account.blocked ? [texts.statuses.blocked] : []),
      ...(account.deactivated ? [texts.statuses.deactivated] : []),
    ];
    if (labels.length > 0) return labels.join(', ');
    if (account.status === 'invited' && account.invitation === 'queued') return texts.invitationQueued;
    if (account.status === 'invited' && account.invitation === 'failed') return texts.invitationFailed;
    return texts.statuses[account.status];
  };
}

// With the kit texts, for tests; the row uses the texts in force.
export const accountStatusText = statusTextIn(accountTexts.accounts);

export function AccountRow({
  account,
  myId,
  busy,
  onMessage,
}: {
  account: Account;
  myId: string | undefined;
  busy: boolean;
  onMessage: (message: AccountMessage) => void;
}) {
  const { texts, roleLabel } = useAccount();
  const format = useFormat();
  return (
    <TableRow>
      <TableCell>{account.name}</TableCell>
      <TableCell label={texts.accounts.email}>{account.email}</TableCell>
      <TableCell label={texts.accounts.role}>{roleLabel(account.role)}</TableCell>
      <TableCell label={texts.accounts.status}>{statusTextIn(texts.accounts)(account)}</TableCell>
      <TableCell label={texts.accounts.lastLogin}>
        {account.lastLoginAt === null ? texts.accounts.unknownLogin : format.dateTime(account.lastLoginAt)}
      </TableCell>
      <TableCell>
        {myId === undefined ? null : (
          <AccountActions account={account} isOwn={account.id === myId} busy={busy} onMessage={onMessage} />
        )}
      </TableCell>
    </TableRow>
  );
}
