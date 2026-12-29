import { useSearch } from '@tanstack/react-router';
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { ACCOUNT_SORTS, STATUSSEN, type AccountItem } from '../../../shared/account/contracts.ts';
import { uniqueById, useListSearch } from '../../lib/list-search.ts';
import { AsyncView } from '../../ui/async-view.tsx';
import { Button } from '../../ui/button.tsx';
import { ListToolbar } from '../../ui/list-toolbar.tsx';
import { Notice } from '../../ui/notice.tsx';
import { PageHeader } from '../../ui/page-header.tsx';
import type { SelectOption } from '../../ui/select.tsx';
import { Table, TableBody, TableHead, TableHeader, TableRow } from '../../ui/table.tsx';
import { Text } from '../../ui/text.tsx';
import { useAccount } from '../provider.tsx';
import { useMe } from '../queries.ts';
import { InviteDialog } from './invite-dialog.tsx';
import { useAccounts, type AccountsSearch } from './queries.ts';
import type { AccountMessage } from './row-actions.tsx';
import { AccountRow } from './account-row.tsx';
import { RevokeInvitationHost } from './revoke-invitation-dialog.tsx';
import { AccountStatusHost } from './account-status-dialog.tsx';
import { DeleteAccountHost } from './delete-account-dialog.tsx';
import { focusAfterDialog } from './focus-after-dialog.ts';

type Account = AccountItem;
type Message = AccountMessage;

function AccountsTable({
  items,
  busy,
  onMessage,
  regionRef,
}: {
  items: readonly Account[];
  busy: boolean;
  onMessage: (message: Message) => void;
  regionRef: RefObject<HTMLDivElement | null>;
}) {
  // As long as the own id is unknown, we offer no menu: the own row must never show "Blokkeren" even for a moment.
  const myId = useMe().data?.id;
  const { texts } = useAccount();
  return (
    <>
      <Table regionRef={regionRef} label={texts.accounts.title} aria-busy={busy}>
        <TableHeader>
          <TableRow>
            <TableHead>{texts.accounts.name}</TableHead>
            <TableHead>{texts.accounts.email}</TableHead>
            <TableHead>{texts.accounts.role}</TableHead>
            <TableHead>{texts.accounts.status}</TableHead>
            <TableHead>{texts.accounts.lastLogin}</TableHead>
            <TableHead>
              <span className="sr-only">{texts.accounts.actions}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((account) => (
            <AccountRow key={account.id} account={account} myId={myId} busy={busy} onMessage={onMessage} />
          ))}
        </TableBody>
      </Table>
    </>
  );
}

// A row action whose row may leave the list. `opener`: its menu button, to focus if the row stays. `always`: move the
// focus even if it is somewhere else by then (revoking).
interface RowChange {
  readonly id: string;
  readonly since: number;
  readonly opener: RefObject<HTMLElement | null> | null;
  readonly always: boolean;
}

const focusLost = () => document.activeElement === null || document.activeElement === document.body;

// Focus after a row action (spec accountbeheer-uitbreiding, focus order). We wait until the list is updated after the
// action (data or error, no placeholder of a previous filter key). If the row is then still there, the focus goes to its
// menu button, if there is one to give (after revoking we move nothing); if it is gone, then to the focusable region
// "Accounts" (src/core/web/ui/table.tsx), and if the list is empty (AsyncView shows the empty state without a table) to
// the button "Account uitnodigen". The focus moves only in the next frame (focusAfterDialog), once the dialog is out of
// the DOM and the page no longer inert. If the list then becomes empty while the region had the focus (e.g. a search
// term that ends up in the URL after the revoke), the region disappears under the focus and we put it on the button.
function useFocusAfterRowChange(accounts: ReturnType<typeof useAccounts>) {
  const region = useRef<HTMLDivElement>(null);
  const invite = useRef<HTMLButtonElement>(null);
  const toRegion = useRef(false);
  const [change, setChange] = useState<RowChange | null>(null);
  const { data, dataUpdatedAt, errorUpdatedAt, isPlaceholderData } = accounts;
  const rows = data?.pages.flatMap((page) => page.items);
  const empty = rows !== undefined && rows.length === 0 && !isPlaceholderData;
  useEffect(() => {
    if (change === null || isPlaceholderData) return;
    const current = data?.pages.flatMap((page) => page.items) ?? [];
    const present = current.some((account) => account.id === change.id);
    if (present && Math.max(dataUpdatedAt, errorUpdatedAt) < change.since) return;
    setChange(null);
    if (!change.always && !focusLost()) return;
    if (present) {
      if (change.opener !== null) focusAfterDialog(change.opener);
      return;
    }
    toRegion.current = current.length > 0;
    focusAfterDialog(current.length === 0 ? invite : region);
  }, [data, dataUpdatedAt, errorUpdatedAt, isPlaceholderData, change]);
  useEffect(() => {
    if (!empty || !toRegion.current) return;
    toRegion.current = false;
    if (focusLost()) focusAfterDialog(invite);
  }, [empty]);
  return {
    region,
    invite,
    changed: (next: RowChange) => {
      toRegion.current = false;
      setChange(next);
    },
    // Closing a dialog: the menu button of the row, otherwise (row gone) the region or the invite button.
    closed: (opener: RefObject<HTMLElement | null>) => {
      toRegion.current = true;
      focusAfterDialog({
        get current() {
          return opener.current ?? region.current ?? invite.current;
        },
      });
    },
  };
}

// Focus after deleting (spec privacy, part C): on the status line with the message. Only in an effect after the commit
// that removes the dialog and shows the message (the confirmation comes from a promise), and then in the next frame
// (focusAfterDialog).
function useFocusAfterDelete() {
  const status = useRef<HTMLParagraphElement>(null);
  const [deletions, setDeletions] = useState(0);
  useEffect(() => {
    if (deletions > 0) focusAfterDialog(status);
  }, [deletions]);
  return {
    status,
    deleted: () => {
      setDeletions((count) => count + 1);
    },
  };
}

// The dialogs of the row actions live above the table, so they outlive their row.
function RowActionHosts({
  children,
  focus,
  onMessage,
  onDeleted,
}: {
  children: ReactNode;
  focus: ReturnType<typeof useFocusAfterRowChange>;
  onMessage: (message: Message) => void;
  onDeleted: () => void;
}) {
  return (
    <RevokeInvitationHost
      onRevoked={(account, text) => {
        onMessage({ tone: 'info', text });
        focus.changed({ id: account.id, since: Date.now(), opener: null, always: true });
      }}
    >
      <DeleteAccountHost
        onDeleted={(_account, text) => {
          onMessage({ tone: 'info', text });
          onDeleted();
        }}
      >
        <AccountStatusHost
          onChanged={({ text, ...change }) => {
            onMessage({ tone: 'info', text });
            focus.changed({ ...change, always: false });
          }}
          onClosed={focus.closed}
          onRowChanged={(id, since) => {
            focus.changed({ id, since, opener: null, always: false });
          }}
        >
          {children}
        </AccountStatusHost>
      </DeleteAccountHost>
    </RevokeInvitationHost>
  );
}

// The options follow the roles and the texts in force, so they are made in the component.
function useFilterOptions() {
  const { texts, contracts, roleLabel } = useAccount();
  const roles: readonly SelectOption[] = [
    { value: '', label: texts.accounts.allRoles },
    ...contracts.roles.names.map((role) => ({ value: role, label: roleLabel(role) })),
  ];
  const statuses: readonly SelectOption[] = [
    { value: '', label: texts.accounts.allStatuses },
    ...STATUSSEN.map((status) => ({ value: status, label: texts.accounts.statuses[status] })),
  ];
  const sorts: readonly SelectOption[] = ACCOUNT_SORTS.map((sort) => ({
    value: sort,
    label: texts.accounts.sorts[sort],
  }));
  return { roles, statuses, sorts };
}

function AccountsToolbar({ route }: { route: AccountsSearch }) {
  const { texts, contracts } = useAccount();
  const list = useListSearch();
  const options = useFilterOptions();
  return (
    <ListToolbar
      searchLabel={texts.accounts.search}
      searchHint={texts.accounts.searchHint}
      query={route.q ?? ''}
      onQueryChange={list.setQuery}
      filters={[
        {
          id: 'role',
          label: texts.accounts.role,
          value: route.role ?? '',
          options: options.roles,
          onChange: (value) => {
            list.setFilter('role', value);
          },
        },
        {
          id: 'status',
          label: texts.accounts.status,
          value: route.status ?? '',
          options: options.statuses,
          onChange: (value) => {
            list.setFilter('status', value);
          },
        },
      ]}
      sortLabel={texts.accounts.sort}
      sort={route.sort ?? contracts.accountsSearch.defaultSort}
      sortOptions={options.sorts}
      onSortChange={list.setSort}
      onClear={list.clear}
    />
  );
}

// Account list (spec accountbeheer): loading, empty and error through AsyncView; "Meer laden" with the cursor; inviting
// in a dialog.
export function AccountsPage() {
  const { texts, contracts } = useAccount();
  // The router leaves invalid keys from the URL in place (it merges the search of the parent): clean again before use.
  // Not typed on a route: core does not know the app's route ids.
  const route = contracts.accountsSearch.web.parse(useSearch({ strict: false }));
  const accounts = useAccounts(route);
  const filtered = route.q !== undefined || route.role !== undefined || route.status !== undefined;
  const [inviting, setInviting] = useState(false);
  const [message, setMessage] = useState<Message>(null);
  const focus = useFocusAfterRowChange(accounts);
  const deleteFocus = useFocusAfterDelete();

  return (
    <RowActionHosts focus={focus} onMessage={setMessage} onDeleted={deleteFocus.deleted}>
      <div className="flex flex-col gap-6">
        <PageHeader
          title={texts.accounts.title}
          actions={
            <Button
              ref={focus.invite}
              onClick={() => {
                setMessage(null);
                setInviting(true);
              }}
            >
              {texts.accounts.invite}
            </Button>
          }
        />
        {message === null ? null : (
          <Notice tone={message.tone} focusRef={deleteFocus.status}>
            {message.text}
          </Notice>
        )}
        <AccountsToolbar route={route} />
        <AsyncView
          query={accounts}
          isEmpty={(data) => data.pages.every((page) => page.items.length === 0)}
          emptyText={filtered ? texts.accounts.emptyFiltered : texts.accounts.empty}
        >
          {(data) => {
            const rows = uniqueById(data.pages.flatMap((page) => page.items));
            return (
              <div className="flex min-w-0 flex-col gap-4">
                <Text size="sm" tone="muted" aria-live="polite">
                  {accounts.isPlaceholderData
                    ? texts.accounts.loading
                    : texts.accounts.shown(rows.length, accounts.hasNextPage)}
                </Text>
                <AccountsTable
                  items={rows}
                  busy={accounts.isPlaceholderData}
                  onMessage={setMessage}
                  regionRef={focus.region}
                />
                {accounts.hasNextPage ? (
                  <div>
                    <Button
                      variant="outline"
                      busy={accounts.isFetchingNextPage}
                      onClick={() => void accounts.fetchNextPage()}
                    >
                      {texts.accounts.more}
                    </Button>
                  </div>
                ) : null}
              </div>
            );
          }}
        </AsyncView>
        <InviteDialog
          open={inviting}
          onOpenChange={setInviting}
          onInvited={(email) => {
            setMessage({ tone: 'info', text: texts.inviteDialog.sent(email) });
          }}
        />
      </div>
    </RowActionHosts>
  );
}
