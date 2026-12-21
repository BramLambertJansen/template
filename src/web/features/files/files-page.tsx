import { useSearch } from '@tanstack/react-router';
import { useEffect, useRef, useState, type RefObject } from 'react';
import type { z } from 'zod';
import { format } from '#core/web/lib/format.ts';
import { uniqueById, useListSearch } from '#core/web/lib/list-search.ts';
import { FILE_SORTS, filesSearch, type fileItem } from '#shared/contracts/files.ts';
import { copy } from '#web/copy/ui.ts';
import {
  AsyncView,
  Button,
  ConfirmDialog,
  DataTable,
  EmptyState,
  Inline,
  ListToolbar,
  PageHeader,
  useErrorText,
  Text,
  useToast,
  type DataTableColumn,
  type SelectOption,
} from '#web/ui/index.ts';
import { useDeleteFile, useDownloadFile, useFiles } from './queries.ts';
import { UploadDialog } from './upload-dialog.tsx';

type FileItem = z.output<typeof fileItem>;

const columns: readonly DataTableColumn<FileItem>[] = [
  { id: 'naam', header: copy.files.name, cell: (file) => file.filename },
  { id: 'grootte', header: copy.files.size, cell: (file) => format.bytes(file.sizeBytes) },
  { id: 'geupload', header: copy.files.uploadedAt, cell: (file) => format.date(file.createdAt) },
];

function RowActions({ file, onDelete }: { readonly file: FileItem; readonly onDelete: (file: FileItem) => void }) {
  const download = useDownloadFile();
  const toast = useToast();
  const errorText = useErrorText();
  return (
    <Inline gap="sm">
      <Button
        variant="ghost"
        busy={download.isPending}
        onClick={() => {
          download.mutate(file.id, {
            onError: (error) => {
              toast.error(errorText(error));
            },
          });
        }}
      >
        {copy.files.download}
      </Button>
      <Button
        variant="ghost"
        onClick={() => {
          onDelete(file);
        }}
      >
        {copy.files.delete}
      </Button>
    </Inline>
  );
}

// Delete after confirmation (files/AC-17). On success the focus goes to the table, or to the empty state if the list is
// empty.
function DeleteDialog({
  file,
  onClose,
  onDeleted,
}: {
  readonly file: FileItem | null;
  readonly onClose: () => void;
  readonly onDeleted: () => void;
}) {
  const remove = useDeleteFile();
  const toast = useToast();
  return (
    <ConfirmDialog
      open={file !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={copy.files.deleteDialog.title}
      description={copy.files.deleteDialog.description(file?.filename ?? '')}
      confirmLabel={copy.files.delete}
      busy={remove.isPending}
      error={remove.error}
      onConfirm={() => {
        if (file === null) return;
        remove.mutate(file.id, {
          onSuccess: () => {
            toast.success(copy.files.deleted);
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

const sortOptions: readonly SelectOption[] = FILE_SORTS.map((sort) => ({
  value: sort,
  label: copy.files.sorts[sort],
}));

// The table with its live line (spec bestandsopslag, part D): while the previous rows stand in for a new search or sort,
// the line says so and the table is busy; otherwise it gives the count, so a screen reader hears that the results
// changed (WCAG 2.2 SC 4.1.3). Keyset paging can bring a row back on a later page: first occurrence wins.
function FilesList({
  files,
  onDelete,
  tableRef,
}: {
  readonly files: ReturnType<typeof useFiles>;
  readonly onDelete: (file: FileItem) => void;
  readonly tableRef: RefObject<HTMLDivElement | null>;
}) {
  const rows = uniqueById(files.data?.pages.flatMap((page) => page.items) ?? []);
  return (
    <div ref={tableRef} className="flex min-w-0 flex-col gap-4">
      <Text size="sm" tone="muted" aria-live="polite">
        {files.isPlaceholderData ? copy.files.loading : copy.files.shown(rows.length, files.hasNextPage)}
      </Text>
      <DataTable
        label={copy.files.title}
        rows={rows}
        busy={files.isPlaceholderData}
        getRowId={(file) => file.id}
        columns={columns}
        actionsLabel={copy.files.actions}
        rowActions={(file) => <RowActions file={file} onDelete={onDelete} />}
        loadMore={{
          hasMore: files.hasNextPage,
          loading: files.isFetchingNextPage,
          onLoadMore: () => void files.fetchNextPage(),
          label: copy.files.more,
          loadingLabel: copy.files.loadingMore,
        }}
      />
    </div>
  );
}

// /bestanden (spec bestandsopslag): own files with loading, empty and error through AsyncView; upload in a dialog; search
// and sort in the URL like the accounts list (part D).
export function FilesPage() {
  const list = useListSearch();
  // The router leaves invalid keys from the URL in place (it merges the search of the parent): clean again before use.
  const route = filesSearch.web.parse(useSearch({ from: '/_app/bestanden' }));
  const files = useFiles(route);
  const [uploading, setUploading] = useState(false);
  const [deleting, setDeleting] = useState<FileItem | null>(null);
  const empty =
    files.data !== undefined && !files.isPlaceholderData && files.data.pages.every((page) => page.items.length === 0);
  const focus = useFocusAfterDelete(empty);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={copy.files.title}
        actions={
          <Button
            onClick={() => {
              setUploading(true);
            }}
          >
            {copy.files.upload}
          </Button>
        }
      />
      <ListToolbar
        searchLabel={copy.files.search}
        searchHint={copy.files.searchHint}
        query={route.q ?? ''}
        onQueryChange={list.setQuery}
        sortLabel={copy.files.sort}
        sort={route.sort ?? filesSearch.defaultSort}
        sortOptions={sortOptions}
        onSortChange={list.setSort}
        onClear={list.clear}
      />
      <AsyncView
        query={files}
        isEmpty={(data) => data.pages.every((page) => page.items.length === 0)}
        emptyContent={
          <div ref={focus.emptyState} tabIndex={-1}>
            <EmptyState title={route.q === undefined ? copy.files.empty : copy.files.emptyFiltered} />
          </div>
        }
      >
        {() => <FilesList files={files} onDelete={setDeleting} tableRef={focus.table} />}
      </AsyncView>
      <UploadDialog open={uploading} onOpenChange={setUploading} />
      <DeleteDialog
        file={deleting}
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
