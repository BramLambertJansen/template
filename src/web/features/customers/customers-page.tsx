import { useEffect, useRef, useState } from 'react';
import type { z } from 'zod';
import { format } from '#core/web/lib/format.ts';
import type { customerItem } from '#shared/contracts/customers.ts';
import { copy } from '#web/copy/ui.ts';
import { AsyncView, Button, DataTable, EmptyState, Inline, PageHeader, type DataTableColumn } from '#web/ui/index.ts';
import { CustomerDialog } from './customer-dialog.tsx';
import { DeleteCustomerDialog } from './delete-customer-dialog.tsx';
import { useCustomers } from './queries.ts';

type CustomerItem = z.output<typeof customerItem>;

const columns: readonly DataTableColumn<CustomerItem>[] = [
  { id: 'naam', header: copy.customers.name, cell: (customer) => customer.name },
  { id: 'email', header: copy.customers.email, cell: (customer) => customer.email ?? '' },
  { id: 'aangemaakt', header: copy.customers.createdAt, cell: (customer) => format.date(customer.createdAt) },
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

// The dialog state: closed, adding, or editing one customer.
type DialogState =
  { readonly mode: 'closed' } | { readonly mode: 'add' } | { readonly mode: 'edit'; readonly customer: CustomerItem };

// /klanten (spec customers): own customers with loading, empty and error through AsyncView; add and edit in one dialog.
export function CustomersPage() {
  const customers = useCustomers();
  const [dialog, setDialog] = useState<DialogState>({ mode: 'closed' });
  const [deleting, setDeleting] = useState<CustomerItem | null>(null);
  const rows = customers.data?.pages.flatMap((page) => page.items) ?? [];
  const focus = useFocusAfterDelete(customers.data !== undefined && rows.length === 0);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={copy.customers.title}
        actions={
          <Button
            onClick={() => {
              setDialog({ mode: 'add' });
            }}
          >
            {copy.customers.add}
          </Button>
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
              actionsLabel={copy.customers.actions}
              rowActions={(customer) => (
                <RowActions
                  customer={customer}
                  onEdit={(row) => {
                    setDialog({ mode: 'edit', customer: row });
                  }}
                  onDelete={setDeleting}
                />
              )}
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
        open={dialog.mode !== 'closed'}
        onOpenChange={(open) => {
          if (!open) setDialog({ mode: 'closed' });
        }}
        customer={dialog.mode === 'edit' ? dialog.customer : null}
      />
      <DeleteCustomerDialog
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
