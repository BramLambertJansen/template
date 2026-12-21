import { useEffect, useRef, useState } from 'react';
import { format } from '#core/web/lib/format.ts';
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
import { CustomerDialog, type CustomerItem } from './customer-dialog.tsx';
import { useCustomers, useDeleteCustomer } from './queries.ts';

const texts = copy.customers;

const columns: readonly DataTableColumn<CustomerItem>[] = [
  { id: 'naam', header: texts.name, cell: (customer) => customer.name },
  { id: 'email', header: texts.email, cell: (customer) => customer.email ?? texts.noEmail },
  { id: 'toegevoegd', header: texts.createdAt, cell: (customer) => format.date(customer.createdAt) },
];

interface RowActionsProps {
  readonly customer: CustomerItem;
  readonly onEdit: (customer: CustomerItem) => void;
  readonly onDelete: (customer: CustomerItem) => void;
}

function RowActions({ customer, onEdit, onDelete }: RowActionsProps) {
  return (
    <Inline gap="sm">
      <Button
        variant="ghost"
        onClick={() => {
          onEdit(customer);
        }}
      >
        {texts.edit}
      </Button>
      <Button
        variant="ghost"
        onClick={() => {
          onDelete(customer);
        }}
      >
        {texts.delete}
      </Button>
    </Inline>
  );
}

// Delete after confirmation (customers/AC-17). On success the focus goes to the table, or to the empty state if the
// list is empty.
function DeleteDialog(props: {
  readonly customer: CustomerItem | null;
  readonly onClose: () => void;
  readonly onDeleted: () => void;
}) {
  const { customer, onClose, onDeleted } = props;
  const remove = useDeleteCustomer();
  const toast = useToast();
  return (
    <ConfirmDialog
      open={customer !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={texts.deleteDialog.title}
      description={texts.deleteDialog.description(customer?.name ?? '')}
      confirmLabel={texts.delete}
      busy={remove.isPending}
      error={remove.error}
      onConfirm={() => {
        if (customer === null) return;
        remove.mutate(customer.id, {
          onSuccess: () => {
            toast.success(texts.deleted);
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

// The create/edit dialog target: undefined is closed, null is "create", a customer is "edit".
type DialogTarget = CustomerItem | null | undefined;

// /klanten (spec customers): own customers with loading, empty and error through AsyncView; create and edit in one
// dialog, delete after confirmation.
export function CustomersPage() {
  const customers = useCustomers();
  const [editing, setEditing] = useState<DialogTarget>(undefined);
  const [deleting, setDeleting] = useState<CustomerItem | null>(null);
  const rows = customers.data?.pages.flatMap((page) => page.items) ?? [];
  const focus = useFocusAfterDelete(customers.data !== undefined && rows.length === 0);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={texts.title}
        actions={
          <Button
            onClick={() => {
              setEditing(null);
            }}
          >
            {texts.add}
          </Button>
        }
      />
      <AsyncView
        query={customers}
        refresh={{ refreshingLabel: texts.refreshing, staleLabel: texts.stale }}
        isEmpty={(data) => data.pages.every((page) => page.items.length === 0)}
        emptyContent={
          <div ref={focus.emptyState} tabIndex={-1}>
            <EmptyState title={texts.empty} />
          </div>
        }
      >
        {(data) => (
          <div ref={focus.table} className="flex min-w-0 flex-col">
            <DataTable
              label={texts.title}
              rows={data.pages.flatMap((page) => page.items)}
              getRowId={(customer) => customer.id}
              columns={columns}
              actionsLabel={texts.actions}
              rowActions={(customer) => <RowActions customer={customer} onEdit={setEditing} onDelete={setDeleting} />}
              loadMore={{
                hasMore: customers.hasNextPage,
                loading: customers.isFetchingNextPage,
                onLoadMore: () => void customers.fetchNextPage(),
                label: texts.more,
                loadingLabel: texts.loadingMore,
              }}
            />
          </div>
        )}
      </AsyncView>
      <CustomerDialog
        open={editing !== undefined}
        customer={editing ?? null}
        onClose={() => {
          setEditing(undefined);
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
