import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { z } from 'zod';
import { ApiError } from '#core/web/lib/api-client.ts';
import { format } from '#core/web/lib/format.ts';
import type { customerItem } from '#shared/contracts/customers.ts';
import { can } from '#shared/permissions.ts';
import { copy } from '#web/copy/ui.ts';
import { actorFromMe } from '#web/lib/session.ts';
import {
  AsyncView,
  Button,
  ConfirmDialog,
  DataTable,
  EmptyState,
  Inline,
  PageHeader,
  useErrorText,
  useToast,
  type DataTableColumn,
} from '#web/ui/index.ts';
import { useMe } from '../session/queries.ts';
import { CustomerDialog } from './customer-dialog.tsx';
import { useCustomers, useDeleteCustomer } from './queries.ts';

type CustomerItem = z.output<typeof customerItem>;

const columns: readonly DataTableColumn<CustomerItem>[] = [
  { id: 'name', header: copy.customers.name, cell: (customer) => customer.name },
  { id: 'email', header: copy.customers.email, cell: (customer) => customer.email ?? copy.customers.noEmail },
  { id: 'createdAt', header: copy.customers.createdAt, cell: (customer) => format.date(customer.createdAt) },
];

function RowActions({
  customer,
  onEdit,
  onDelete,
}: {
  readonly customer: CustomerItem;
  readonly onEdit: (customer: CustomerItem) => void;
  readonly onDelete: (customer: CustomerItem) => void;
}) {
  return (
    <Inline gap="sm">
      <Button
        variant="ghost"
        onClick={() => {
          onEdit(customer);
        }}
      >
        {copy.customers.edit}
      </Button>
      <Button
        variant="ghost"
        onClick={() => {
          onDelete(customer);
        }}
      >
        {copy.customers.delete}
      </Button>
    </Inline>
  );
}

// Delete after confirmation. A customer deleted in the meantime: the text of NOT_FOUND as a toast, the list reloads.
function DeleteDialog({
  customer,
  onClose,
  onDeleted,
}: {
  readonly customer: CustomerItem | null;
  readonly onClose: () => void;
  readonly onDeleted: () => void;
}) {
  const remove = useDeleteCustomer();
  const toast = useToast();
  const errorText = useErrorText();
  return (
    <ConfirmDialog
      open={customer !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={copy.customers.deleteDialog.title}
      description={copy.customers.deleteDialog.description(customer?.name ?? '')}
      confirmLabel={copy.customers.delete}
      busy={remove.isPending}
      error={remove.error instanceof ApiError && remove.error.code === 'NOT_FOUND' ? null : remove.error}
      onConfirm={() => {
        if (customer === null) return;
        remove.mutate(customer.id, {
          onSuccess: () => {
            toast.success(copy.customers.deleted);
            onDeleted();
          },
          onError: (error) => {
            if (!(error instanceof ApiError) || error.code !== 'NOT_FOUND') return;
            toast.error(errorText(error));
            onClose();
          },
        });
      }}
    />
  );
}

// The native <dialog> should return the focus to its opener, but in CI (Playwright 1.65 Chromium) it did not after Esc
// (customers/AC-13). As focusAfterDialog on /accounts: the element that had the focus at opening gets it back in the
// next frame, when the dialog is closed and the page no longer inert; an opener that left the DOM does nothing.
function useReturnFocus() {
  const opener = useRef<HTMLElement | null>(null);
  return {
    remember: () => {
      opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    },
    restore: () => {
      requestAnimationFrame(() => {
        if (opener.current?.isConnected === true) opener.current.focus();
      });
    },
  };
}

// After a delete: when the dialog is closed and the list updated, the focus goes to the table or the empty state.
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

// The actions column of DataTable: both props or neither (its props are a union).
type RowActionProps =
  | { readonly rowActions: (customer: CustomerItem) => ReactNode; readonly actionsLabel: string }
  | { readonly rowActions?: never; readonly actionsLabel?: never };

interface DialogState {
  readonly open: boolean;
  readonly customer: CustomerItem | null;
}

// /klanten (spec customers): own customers with loading, empty and error through AsyncView; create and edit in one
// dialog; delete after confirmation. Create, edit and delete only with customers:write (spec, "Screen").
export function CustomersPage() {
  const customers = useCustomers();
  const me = useMe();
  const returnFocus = useReturnFocus();
  const canWrite = me.data !== undefined && can(actorFromMe(me.data), 'customers:write');
  const writeActions: RowActionProps = canWrite
    ? {
        actionsLabel: copy.customers.actions,
        rowActions: (customer) => (
          <RowActions
            customer={customer}
            onEdit={(picked) => {
              returnFocus.remember();
              setForm({ open: true, customer: picked });
            }}
            onDelete={setDeleting}
          />
        ),
      }
    : {};
  const [form, setForm] = useState<DialogState>({ open: false, customer: null });
  const [deleting, setDeleting] = useState<CustomerItem | null>(null);
  const rows = customers.data?.pages.flatMap((page) => page.items) ?? [];
  const focus = useFocusAfterDelete(customers.data !== undefined && rows.length === 0);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={copy.customers.title}
        actions={
          canWrite ? (
            <Button
              onClick={() => {
                returnFocus.remember();
                setForm({ open: true, customer: null });
              }}
            >
              {copy.customers.add}
            </Button>
          ) : null
        }
      />
      <AsyncView
        query={customers}
        isEmpty={(data) => data.pages.every((page) => page.items.length === 0)}
        emptyContent={
          <div ref={focus.emptyState} tabIndex={-1}>
            <EmptyState title={copy.customers.empty} />
          </div>
        }
      >
        {(data) => (
          <div ref={focus.table} className="flex min-w-0 flex-col">
            <DataTable
              label={copy.customers.title}
              rows={data.pages.flatMap((page) => page.items)}
              getRowId={(customer) => customer.id}
              columns={columns}
              {...writeActions}
              loadMore={{
                hasMore: customers.hasNextPage,
                loading: customers.isFetchingNextPage,
                onLoadMore: () => void customers.fetchNextPage(),
                label: copy.customers.more,
                loadingLabel: copy.customers.loadingMore,
              }}
            />
          </div>
        )}
      </AsyncView>
      <CustomerDialog
        open={form.open}
        customer={form.customer}
        onOpenChange={(open) => {
          setForm((current) => ({ ...current, open }));
          if (!open) returnFocus.restore();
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
