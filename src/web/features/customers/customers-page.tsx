import { useEffect, useRef, useState } from 'react';
import type { z } from 'zod';
import { format } from '#core/web/lib/format.ts';
import { uniqueById } from '#core/web/lib/list-search.ts';
import type { customersItem } from '#shared/contracts/customers.ts';
import { copy } from '#web/copy/ui.ts';
import {
  AsyncView,
  Button,
  ConfirmDialog,
  DataTable,
  EmptyState,
  Inline,
  PageHeader,
  useToast,
  type DataTableColumn,
} from '#web/ui/index.ts';
import { CustomerDialog } from './customer-dialog.tsx';
import { useCustomers, useDeleteCustomers } from './queries.ts';

// Resource customers (spec docs/specs/customers.md): list with create, edit and delete.
type CustomersItem = z.output<typeof customersItem>;

const columns: readonly DataTableColumn<CustomersItem>[] = [
  { id: 'name', header: copy.customers.name, cell: (item) => item.name },
  { id: 'email', header: copy.customers.email, cell: (item) => item.email ?? copy.customers.noEmail },
  { id: 'createdAt', header: copy.customers.createdAt, cell: (item) => format.date(item.createdAt) },
];

// Delete after confirmation (customers/AC-14).
function DeleteDialog({
  customer,
  onClose,
  onDeleted,
}: {
  readonly customer: CustomersItem | null;
  readonly onClose: () => void;
  readonly onDeleted: () => void;
}) {
  const remove = useDeleteCustomers();
  const toast = useToast();
  // Keep the last customer's name for the text while the dialog closes (customer is already null then).
  const lastName = useRef('');
  if (customer !== null) lastName.current = customer.name;
  return (
    <ConfirmDialog
      open={customer !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={copy.customers.deleteDialog.title}
      description={copy.customers.deleteDialog.description(lastName.current)}
      confirmLabel={copy.customers.delete}
      busy={remove.isPending}
      error={remove.error}
      onConfirm={() => {
        if (customer === null) return;
        remove.mutate(customer.id, {
          onSuccess: () => {
            toast.success(copy.customers.deleted);
            onDeleted();
          },
        });
      }}
    />
  );
}

// After a delete: only when the dialog is closed and the list updated, the focus to the table or the empty state.
function useFocusAfterDelete(empty: boolean) {
  const table = useRef<HTMLDivElement>(null);
  const emptyState = useRef<HTMLDivElement>(null);
  const [pending, setPending] = useState(false);
  useEffect(() => {
    if (!pending) return;
    setPending(false);
    requestAnimationFrame(() => {
      const region = table.current?.querySelector<HTMLElement>('[role="region"]');
      (empty ? emptyState.current : region)?.focus();
    });
  }, [pending, empty]);
  return {
    table,
    emptyState,
    deleted: () => {
      setPending(true);
    },
  };
}

// Gives the focus back to the button that opened the create/edit dialog; the native restore is not reliable
// when the dialog was opened with the keyboard (spec customers, "Reuse and UX").
function useRestoreOpenerFocus() {
  const opener = useRef<HTMLElement | null>(null);
  return {
    remember: (element: HTMLElement) => {
      opener.current = element;
    },
    restore: () => {
      requestAnimationFrame(() => {
        if (opener.current?.isConnected === true) opener.current.focus();
      });
    },
  };
}

interface DialogState {
  readonly open: boolean;
  readonly customer: CustomersItem | null;
}

export function CustomersPage() {
  const query = useCustomers({});
  const [editing, setEditing] = useState<DialogState>({ open: false, customer: null });
  const [deleting, setDeleting] = useState<CustomersItem | null>(null);
  const rows = query.data?.pages.flatMap((page) => page.items) ?? [];
  const focus = useFocusAfterDelete(query.data !== undefined && rows.length === 0);
  const opener = useRestoreOpenerFocus();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={copy.customers.title}
        actions={
          <Button
            onClick={(event) => {
              opener.remember(event.currentTarget);
              setEditing({ open: true, customer: null });
            }}
          >
            {copy.customers.add}
          </Button>
        }
      />
      <AsyncView
        query={query}
        isEmpty={(data) => data.pages.every((page) => page.items.length === 0)}
        emptyContent={
          <div ref={focus.emptyState} tabIndex={-1}>
            <EmptyState title={copy.customers.empty} />
          </div>
        }
        refresh={{ refreshingLabel: copy.customers.refreshing, staleLabel: copy.customers.stale }}
      >
        {(data) => (
          <div ref={focus.table} className="flex min-w-0 flex-col">
            <DataTable
              label={copy.customers.title}
              rows={uniqueById(data.pages.flatMap((page) => page.items))}
              getRowId={(item) => item.id}
              columns={columns}
              actionsLabel={copy.customers.actions}
              rowActions={(item) => (
                <Inline gap="sm">
                  <Button
                    variant="ghost"
                    onClick={(event) => {
                      opener.remember(event.currentTarget);
                      setEditing({ open: true, customer: item });
                    }}
                  >
                    {copy.customers.edit}
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setDeleting(item);
                    }}
                  >
                    {copy.customers.delete}
                  </Button>
                </Inline>
              )}
              loadMore={{
                hasMore: query.hasNextPage,
                loading: query.isFetchingNextPage,
                onLoadMore: () => void query.fetchNextPage(),
                label: copy.customers.more,
                loadingLabel: copy.customers.loadingMore,
              }}
            />
          </div>
        )}
      </AsyncView>
      <CustomerDialog
        open={editing.open}
        customer={editing.customer}
        onOpenChange={(open) => {
          setEditing((state) => ({ ...state, open }));
          if (!open) opener.restore();
        }}
      />
      <DeleteDialog
        customer={deleting}
        onClose={() => {
          setDeleting(null);
        }}
        onDeleted={() => {
          setDeleting(null);
          focus.deleted();
        }}
      />
    </div>
  );
}
