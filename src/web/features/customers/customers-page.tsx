import type { z } from 'zod';
import { format } from '#core/web/lib/format.ts';
import { uniqueById } from '#core/web/lib/list-search.ts';
import type { customersItem } from '#shared/contracts/customers.ts';
import { copy } from '#web/copy/ui.ts';
import { AsyncView, DataTable, PageHeader, type DataTableColumn } from '#web/ui/index.ts';
import { useCustomers } from './queries.ts';

// Resource customers (spec docs/specs/customers.md). Minimal screen: list only; create, edit and delete dialogs follow after
// the tests.
type CustomersItem = z.output<typeof customersItem>;

const columns: readonly DataTableColumn<CustomersItem>[] = [
  { id: 'name', header: copy.customers.name, cell: (item) => item.name },
  { id: 'email', header: copy.customers.email, cell: (item) => item.email ?? copy.customers.noEmail },
  { id: 'createdAt', header: copy.customers.createdAt, cell: (item) => format.date(item.createdAt) },
];

export function CustomersPage() {
  const query = useCustomers({});
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={copy.customers.title} />
      <AsyncView
        query={query}
        isEmpty={(data) => data.pages.every((page) => page.items.length === 0)}
        emptyText={copy.customers.empty}
        refresh={{ refreshingLabel: copy.customers.refreshing, staleLabel: copy.customers.stale }}
      >
        {(data) => (
          <DataTable
            label={copy.customers.title}
            rows={uniqueById(data.pages.flatMap((page) => page.items))}
            getRowId={(item) => item.id}
            columns={columns}
            loadMore={{
              hasMore: query.hasNextPage,
              loading: query.isFetchingNextPage,
              onLoadMore: () => void query.fetchNextPage(),
              label: copy.customers.more,
              loadingLabel: copy.customers.loadingMore,
            }}
          />
        )}
      </AsyncView>
    </div>
  );
}
