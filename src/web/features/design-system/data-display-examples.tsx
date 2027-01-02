import { Eye } from 'lucide-react';
import { useState } from 'react';
import {
  Checkbox,
  DataTable,
  DownloadJsonButton,
  ExportCsvButton,
  Gallery,
  Input,
  ListToolbar,
  RowActions,
  Section,
  Tabs,
  type CsvColumn,
  type DataTableColumn,
  type DataTableSort,
} from '#web/ui/kit.ts';

const rows = [
  { id: 'anna', name: 'Anna Vaughan', role: 'user', roleLabel: 'User' },
  { id: 'bert', name: 'Bert Johnson', role: 'admin', roleLabel: 'Administrator' },
  {
    id: 'clara',
    name: 'Clara with a long example name for responsive data tables',
    role: 'user',
    roleLabel: 'User',
  },
];
const columns: readonly DataTableColumn<(typeof rows)[number]>[] = [
  { id: 'name', header: 'Name', cell: (row) => row.name, sortable: true },
  { id: 'role', header: 'Role', cell: (row) => row.roleLabel, sortable: true },
];
const csvColumns: readonly CsvColumn<(typeof rows)[number]>[] = [
  { header: 'Name', value: (row) => row.name },
  { header: 'Role', value: (row) => row.roleLabel },
];
const media = [
  { id: 'landscape', src: '/gallery-landscape.svg', alt: 'Green mountains with a yellow sun', caption: 'Landscape' },
  {
    id: 'architecture',
    src: '/gallery-architecture.svg',
    alt: 'Geometric facade with three floors',
    caption: 'Architecture',
  },
  {
    id: 'detail',
    src: '/gallery-landscape.svg',
    alt: '',
    caption: 'Detail with a long description that also stays within the card on a narrow screen',
  },
];
const roleOptions = [
  { value: '', label: 'All roles' },
  { value: 'user', label: 'User' },
  { value: 'admin', label: 'Administrator' },
  { value: 'disabled', label: 'Disabled', disabled: true },
];

// Columns that people compare: the table keeps its columns on a phone and scrolls sideways.
const months = ['January', 'February', 'March', 'April', 'May', 'June'];
const compared: readonly DataTableColumn<(typeof rows)[number]>[] = [
  { id: 'name', header: 'Name', cell: (row) => row.name },
  ...months.map((month, index) => ({
    id: month,
    header: month,
    cell: (row: (typeof rows)[number]) => `${String((row.id.length + index) * 3)} hours`,
  })),
];

function useExampleTable() {
  const [query, setQuery] = useState('');
  const [role, setRole] = useState('');
  const [sort, setSort] = useState<DataTableSort>({ columnId: 'name', direction: 'asc' });
  const [selected, setSelected] = useState<readonly string[]>([]);
  const [limit, setLimit] = useState(2);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const filtered = rows.filter(
    (row) =>
      row.name.toLocaleLowerCase('en').includes(query.trim().toLocaleLowerCase('en')) &&
      (role === '' || row.role === role),
  );
  const ordered = filtered.toSorted(
    (left, right) =>
      (sort.columnId === 'name'
        ? left.name.localeCompare(right.name, 'en')
        : left.roleLabel.localeCompare(right.roleLabel, 'en')) * (sort.direction === 'asc' ? 1 : -1),
  );
  const resetSelection = () => {
    setSelected([]);
    setLimit(2);
  };
  return {
    query,
    setQuery,
    role,
    setRole,
    sort,
    setSort,
    selected,
    setSelected,
    limit,
    setLimit,
    busy,
    setBusy,
    message,
    setMessage,
    filtered,
    ordered,
    resetSelection,
  };
}

function DataTableExample() {
  const model = useExampleTable();
  const {
    sort,
    setSort,
    selected,
    setSelected,
    limit,
    setLimit,
    busy,
    setBusy,
    message,
    setMessage,
    filtered,
    ordered,
  } = model;
  return (
    <>
      <Section
        id="example-data-table"
        title="DataTable"
        description="A table with search, filtering, sorting, selection and load more. A table with pages uses PagedView."
        framed
      >
        <p>
          Search, filter and sort the local example data. Select rows or load more; the same filters change the gallery.
        </p>
        <ExampleToolbar model={model} />
        <ExportCsvButton rows={ordered.slice(0, limit)} columns={csvColumns} filename="example-data" disabled={busy} />
        <Checkbox
          label="Table busy"
          checked={busy}
          onChange={(event) => {
            setBusy(event.target.checked);
          }}
        />
        <p role="status" aria-label="Table result">
          {String(Math.min(limit, ordered.length))} results; {String(selected.length)} selected
        </p>
        <DataTable
          label="Example data"
          rows={ordered.slice(0, limit)}
          getRowId={(row) => row.id}
          columns={columns}
          sort={sort}
          onSortChange={setSort}
          busy={busy}
          selection={{
            selectedIds: selected,
            onSelectionChange: setSelected,
            selectionLabel: (row) => `Select ${row.name}`,
            selectAllLabel: 'Select all visible rows',
          }}
          rowActions={(row) => (
            <RowActions
              label={`Actions for ${row.name}`}
              busy={busy}
              shown={[
                {
                  label: 'View',
                  icon: Eye,
                  onSelect: () => {
                    setMessage(row.name);
                  },
                },
              ]}
            />
          )}
          actionsLabel="Actions"
          loadMore={{
            hasMore: limit < ordered.length,
            loading: false,
            onLoadMore: () => {
              setLimit(rows.length);
            },
            label: 'Load more',
            loadingLabel: 'Loading…',
          }}
        />
        <p role="status" aria-label="Row action">
          {message}
        </p>
        <DataTable
          label="Empty table"
          rows={[]}
          columns={columns}
          getRowId={(row) => row.id}
          emptyContent="No results."
        />
        <DataTable label="Compared data" rows={rows} columns={compared} getRowId={(row) => row.id} cards={false} />
        <Gallery
          label="Filtered images"
          items={media.filter((_, index) => filtered.some((row) => row.id === rows[index]?.id))}
          unavailableText="Image not available."
        />
      </Section>
    </>
  );
}

function TabsExamples() {
  const [value, setValue] = useState('overview');
  const items = [
    { id: 'overview', label: 'Overview', content: <p>Example content.</p> },
    {
      id: 'details',
      label: 'Details',
      content: <Input aria-label="Kept input" placeholder="Type here and switch tab" />,
    },
    { id: 'disabled', label: 'Disabled', content: <p>Not reachable.</p>, disabled: true },
  ];
  return (
    <Section id="example-tabs" title="Tabs" description="Split related content within one page." framed>
      <p>Arrow keys move the focus; Enter or Space activates. The input is kept when you switch.</p>
      <Tabs label="Example tabs" items={items} />
      <Tabs label="Controlled tabs" items={items} value={value} onValueChange={setValue} />
      <Tabs label="Empty tabs" items={[]} />
    </Section>
  );
}

function RowActionsExamples() {
  const [busy, setBusy] = useState(false);
  const [chosen, setChosen] = useState('');
  const view = {
    label: 'View',
    icon: Eye,
    onSelect: () => {
      setChosen('View');
    },
  };
  const menu = ['Rename', 'Delete'].map((label) => ({
    label,
    onSelect: () => {
      setChosen(label);
    },
  }));
  return (
    <Section id="example-row-actions" title="RowActions" description="The actions of one table row." framed>
      <p>The most used action is an icon with a tip; the rest and delete stand behind three dots.</p>
      <Checkbox
        label="Row busy"
        checked={busy}
        onChange={(event) => {
          setBusy(event.target.checked);
        }}
      />
      <RowActions label="Actions for the first example" busy={busy} shown={[view]} menu={menu} />
      <RowActions label="Actions for the second example" busy={busy} menu={menu} />
      <p role="status" aria-label="Chosen action">
        {chosen}
      </p>
    </Section>
  );
}

function GalleryExamples() {
  return (
    <>
      <Section id="example-gallery" title="Gallery" description="Images in a grid, with preview." framed>
        <Gallery
          label="Example images"
          items={media}
          unavailableText="Image not available."
          preview={{ previewLabel: (item) => `View image: ${item.caption ?? item.id}`, closeLabel: 'Close' }}
        />
        <Gallery
          label="Missing image"
          items={[{ id: 'missing', src: '/gallery-missing.svg', alt: 'Missing example', caption: 'Image error' }]}
          unavailableText="Image not available."
        />
        <Gallery label="Empty gallery" items={[]} unavailableText="Image not available." emptyContent="No results." />
      </Section>
    </>
  );
}

// Sample data only (R-WEB-08): the button loads a fixed value and downloads it as JSON.
function DownloadJsonExample() {
  return (
    <Section
      id="example-download-json-button"
      title="DownloadJsonButton"
      description="Fetch data only on a click and download it as a JSON file."
      framed
    >
      <DownloadJsonButton
        load={() => Promise.resolve({ example: rows.map((row) => row.name) })}
        filename="example-data.json"
        label="Download example"
        busyLabel="Fetching example…"
        doneLabel="Example downloaded."
      />
    </Section>
  );
}

export function DataDisplayExamples() {
  return (
    <>
      <DataTableExample />
      <DownloadJsonExample />
      <TabsExamples />
      <RowActionsExamples />
      <GalleryExamples />
    </>
  );
}

function ExampleToolbar({ model }: { readonly model: ReturnType<typeof useExampleTable> }) {
  const { query, setQuery, role, setRole, sort, setSort, resetSelection } = model;
  return (
    <ListToolbar
      searchLabel="Search"
      query={query}
      onQueryChange={(value) => {
        setQuery(value);
        resetSelection();
      }}
      showActiveFilters
      filters={[
        {
          id: 'role',
          label: 'Role',
          value: role,
          options: roleOptions,
          searchable: true,
          onChange: (value) => {
            setRole(value);
            resetSelection();
          },
        },
      ]}
      sortLabel="Sort"
      sort={sort.direction}
      sortOptions={[
        { value: 'asc', label: 'Ascending' },
        { value: 'desc', label: 'Descending' },
      ]}
      onSortChange={(value) => {
        setSort({ columnId: sort.columnId, direction: value === 'desc' ? 'desc' : 'asc' });
      }}
      onClear={() => {
        setQuery('');
        setRole('');
        setSort({ columnId: 'name', direction: 'asc' });
        resetSelection();
      }}
    />
  );
}
